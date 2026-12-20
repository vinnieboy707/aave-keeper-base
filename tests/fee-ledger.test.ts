/**
 * The public fee ledger, executed rather than described.
 *
 * The committed DDL in `db/public-notify-push.sql` and
 * `db/public-fee-ledger.sql` is applied to PGlite and its catalog is compared
 * with the live `public.notify_push` and `public.fee_ledger` read from Supabase
 * project cgahfflzotplqsanetbb on 17 December 2026. A database without the
 * shared notify function must fail loudly, not rebuild the table with no
 * trigger. Then the real write path posts the rows built from a complete
 * successful trade, and the rows must exist in the table while the committed
 * trigger fires `tg_notify_fee`, `notify_push` and `net.http_post`.
 *
 * The last test proves the keeper send path calls the automatic fee-ledger
 * writer for a confirmed trade, and that the manual supabase sync remains the
 * idempotent retry. A write path that reports success without inserting a row,
 * or a keeper that never calls the writer, fails here.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { writeAttemptFeeLedger, writeSendFeeLedger } from '../src/fee-ledger.js';
import {
  buildPublicAttemptFeeLedgerRow,
  buildPublicFeeLedgerRows,
  buildPublicFeeLedgerRowsForTrade,
  readRollData,
  type AttemptFeeLedgerRow,
  type PublicFeeLedgerRow,
  type RollSend,
  type RollTrade,
} from '../src/roll.js';
import { writePublicFeeLedger, type FetchLike, type SupabaseConfig } from '../src/supabase.js';

const DDL_PATH = 'db/public-fee-ledger.sql';
const NOTIFY_PUSH_PATH = 'db/public-notify-push.sql';
const normalize = (text: string): string => text.replace(/public\./g, '').replace(/\s+/g, ' ').trim();

const NET_STUB_SQL = `
  create schema if not exists net;
  create table if not exists net.http_log (
    url text not null,
    headers jsonb,
    body jsonb,
    timeout_ms integer
  );
  create or replace function net.http_post(
    url text,
    headers jsonb,
    body jsonb,
    timeout_milliseconds integer
  ) returns bigint language plpgsql as $$
  begin
    insert into net.http_log (url, headers, body, timeout_ms)
    values (url, headers, body, timeout_milliseconds);
    return 1::bigint;
  end $$;
`;

const LIVE_COLUMNS = [
  { name: 'id', type: 'bigint', not_null: true, default_expr: "nextval('fee_ledger_id_seq'::regclass)" },
  { name: 'project', type: 'text', not_null: true, default_expr: '' },
  { name: 'chain', type: 'text', not_null: true, default_expr: '' },
  { name: 'kind', type: 'text', not_null: true, default_expr: '' },
  { name: 'tx_hash', type: 'text', not_null: false, default_expr: '' },
  { name: 'trade_hash', type: 'text', not_null: false, default_expr: '' },
  { name: 'native_amount', type: 'numeric', not_null: true, default_expr: '' },
  { name: 'native_symbol', type: 'text', not_null: true, default_expr: '' },
  { name: 'usd_at_time', type: 'numeric', not_null: false, default_expr: '' },
  { name: 'price_source', type: 'text', not_null: false, default_expr: '' },
  { name: 'tax_year', type: 'integer', not_null: false, default_expr: '' },
  { name: 'deductible', type: 'boolean', not_null: true, default_expr: 'true' },
  { name: 'detail', type: 'jsonb', not_null: true, default_expr: "'{}'::jsonb" },
  { name: 'ts', type: 'timestamp with time zone', not_null: true, default_expr: 'now()' },
];

const LIVE_CONSTRAINTS = [
  {
    name: 'fee_ledger_kind_check',
    type: 'c',
    definition:
      "CHECK ((kind = ANY (ARRAY['gas'::text, 'swap_fee'::text, 'flash_loan_fee'::text, 'bridge_fee'::text, 'withdrawal_fee'::text, 'slippage'::text, 'other'::text])))",
  },
  { name: 'fee_ledger_pkey', type: 'p', definition: 'PRIMARY KEY (id)' },
  {
    name: 'fee_ledger_project_check',
    type: 'c',
    definition:
      "CHECK ((project = ANY (ARRAY['chronos'::text, 'block_recovery'::text, 'honeycomb'::text, 'relay'::text])))",
  },
  { name: 'fee_ledger_tx_hash_kind_key', type: 'u', definition: 'UNIQUE (tx_hash, kind)' },
];

const LIVE_INDEXES = [
  { name: 'fee_ledger_pkey', definition: 'CREATE UNIQUE INDEX fee_ledger_pkey ON public.fee_ledger USING btree (id)' },
  {
    name: 'fee_ledger_project_ts_idx',
    definition: 'CREATE INDEX fee_ledger_project_ts_idx ON public.fee_ledger USING btree (project, ts DESC)',
  },
  {
    name: 'fee_ledger_tx_hash_kind_key',
    definition: 'CREATE UNIQUE INDEX fee_ledger_tx_hash_kind_key ON public.fee_ledger USING btree (tx_hash, kind)',
  },
  {
    name: 'fee_ledger_year_idx',
    definition: 'CREATE INDEX fee_ledger_year_idx ON public.fee_ledger USING btree (tax_year, kind)',
  },
];

const LIVE_SEQUENCE = {
  data_type: 'bigint',
  start_value: '1',
  min_value: '1',
  max_value: '9223372036854775807',
  increment_by: '1',
  cycle: false,
  cache_size: '1',
};

const LIVE_NOTIFY_FEE_FUNCTION = `CREATE OR REPLACE FUNCTION public.tg_notify_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin perform public.notify_push('Cost ledger row written', 'Project ' || coalesce(new.project,'?') || ' | ' || coalesce(new.kind,'?') || ' | ' || coalesce(new.native_amount::text,'?') || ' ' || coalesce(new.native_symbol,'?') || ' | tx ' || left(coalesce(new.tx_hash,'none'),10), 'high'); return new; end; $function$`;

const LIVE_NOTIFY_PUSH_FUNCTION = `CREATE OR REPLACE FUNCTION public.notify_push(p_title text, p_body text, p_priority text DEFAULT 'default'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net'
AS $function$ declare req_id bigint; prio int; begin prio := case p_priority when 'urgent' then 5 when 'high' then 4 when 'low' then 2 else 3 end; req_id := net.http_post( url := 'https://ntfy.sh', headers := jsonb_build_object('Content-Type', 'application/json'), body := jsonb_build_object('topic', 'chenzo-keeper-7f3a91bd', 'title', p_title, 'message', p_body, 'priority', prio, 'tags', jsonb_build_array('moneybag')), timeout_milliseconds := 5000 ); return req_id; end; $function$`;

let seq = 0;
const START = Date.parse('2026-12-09T10:00:00.000Z');
const hex = (tag: string, length: number): string =>
  createHash('sha256').update(tag).digest('hex').slice(0, length);

function line(event: string, fields: Record<string, unknown>, at = START): string {
  seq += 1;
  return `${JSON.stringify({
    seq,
    ts: new Date(at).toISOString(),
    prev: '0'.repeat(64),
    event,
    ...fields,
    hash: 'a'.repeat(64),
  })}`;
}

function ledgerInsertFetch(db: PGlite, posted?: string[]): FetchLike {
  return async (url, init) => {
    posted?.push(url);
    const body = JSON.parse(init.body ?? '[]') as PublicFeeLedgerRow[];
    for (const row of body) {
      await db.query(
        `insert into public.fee_ledger
           (project, chain, kind, tx_hash, trade_hash, native_amount, native_symbol,
            usd_at_time, price_source, deductible, detail, ts)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
        [
          row.project,
          row.chain,
          row.kind,
          row.tx_hash,
          row.trade_hash,
          row.native_amount,
          row.native_symbol,
          row.usd_at_time,
          row.price_source,
          row.deductible,
          JSON.stringify(row.detail),
          row.ts,
        ],
      );
    }
    return { status: 201, text: async () => '' };
  };
}

const ATTEMPT_FAKE_URL = 'https://example.supabase.co/rest/v1/fee_ledger';

interface StoredAttemptRow {
  project: string;
  chain: string;
  kind: string;
  tx_hash: string;
  trade_hash: string;
  native_amount: string;
  native_symbol: string;
  usd_at_time: string;
  price_source: string;
  deductible: boolean;
  detail: AttemptFeeLedgerRow['detail'];
  ts: string | Date;
}

/**
 * Local PostgREST stand-in for the attempt-row tests. It refuses any URL other
 * than the fake example.supabase.co table, so the test can never reach the live
 * Supabase project.
 */
function attemptLedgerFetch(db: PGlite, posted: string[]): FetchLike {
  return async (url, init) => {
    if (url !== ATTEMPT_FAKE_URL) {
      throw new Error(
        `local fake client refused ${url}: this test writes only to PGlite and never to the live Supabase project`,
      );
    }
    posted.push(url);
    const body = JSON.parse(init.body ?? '[]') as AttemptFeeLedgerRow[];
    for (const row of body) {
      await db.query(
        `insert into public.fee_ledger
           (project, chain, kind, tx_hash, trade_hash, native_amount, native_symbol,
            usd_at_time, price_source, deductible, detail, ts)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
        [
          row.project,
          row.chain,
          row.kind,
          row.tx_hash,
          row.trade_hash,
          row.native_amount,
          row.native_symbol,
          row.usd_at_time,
          row.price_source,
          row.deductible,
          JSON.stringify(row.detail),
          row.ts,
        ],
      );
    }
    return { status: 201, text: async () => '' };
  };
}

/** Runs one attempt test against a throwaway in-memory PGlite table with global fetch blocked. */
async function withAttemptStore(
  run: (db: PGlite, posted: string[], cfg: SupabaseConfig) => Promise<void>,
): Promise<void> {
  const db = new PGlite();
  await db.exec(NET_STUB_SQL);
  await db.exec(readFileSync(NOTIFY_PUSH_PATH, 'utf8'));
  await db.exec(readFileSync(DDL_PATH, 'utf8'));
  const cfg: SupabaseConfig = { url: 'https://example.supabase.co', key: 'test-key', profile: 'keeper' };
  const posted: string[] = [];
  const realFetch = globalThis.fetch;
  const liveCalls: string[] = [];
  globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
    liveCalls.push(String(input));
    throw new Error('this test never touches the network or the live Supabase project');
  };
  try {
    await run(db, posted, cfg);
    assert.deepEqual(liveCalls, [], 'the test must never call global fetch or the live Supabase project');
  } finally {
    globalThis.fetch = realFetch;
    await db.close();
  }
}

async function readAttemptRow(db: PGlite, txHash: string): Promise<StoredAttemptRow[]> {
  const stored = await db.query<StoredAttemptRow>(
    `select project, chain, kind, tx_hash, trade_hash, native_amount::text as native_amount,
            native_symbol, usd_at_time::text as usd_at_time, price_source, deductible, detail, ts
     from public.fee_ledger where tx_hash = $1`,
    [txHash],
  );
  return stored.rows;
}

function rowTs(row: StoredAttemptRow): string {
  return row.ts instanceof Date ? row.ts.toISOString() : new Date(row.ts).toISOString();
}

test('the committed public.notify_push SQL matches the live function and fails loudly without net.http_post', async () => {
  const sql = readFileSync(NOTIFY_PUSH_PATH, 'utf8');
  const db = new PGlite();
  await assert.rejects(
    db.exec(sql),
    /net\.http_post is missing; enable the pg_net extension before applying db\/public-notify-push\.sql/,
    'applying the notify function without net.http_post must fail loudly',
  );
  await db.exec(NET_STUB_SQL);
  await db.exec(sql);
  await db.exec(sql); // idempotent: a rebuild may run twice

  const fn = await db.query<{ definition: string; prosecdef: boolean }>(
    `select pg_get_functiondef(p.oid) as definition, p.prosecdef
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'notify_push'`,
  );
  assert.equal(fn.rows.length, 1, 'the committed notify_push function is created');
  assert.equal(fn.rows[0]?.prosecdef, true, 'notify_push must stay SECURITY DEFINER as on the live database');
  assert.equal(
    normalize(fn.rows[0]?.definition ?? ''),
    normalize(LIVE_NOTIFY_PUSH_FUNCTION),
    'the committed notify_push function must match the live definition',
  );

  await db.close();
});

test('the committed public.fee_ledger DDL matches the live catalog and fails loudly when public.notify_push is missing', async () => {
  const ddl = readFileSync(DDL_PATH, 'utf8');
  const db = new PGlite();
  await assert.rejects(
    db.exec(ddl),
    /public\.notify_push\(text, text, text\) is missing; apply db\/public-notify-push\.sql before db\/public-fee-ledger\.sql/,
    'missing public.notify_push must fail loudly instead of rebuilding the table with no trigger',
  );
  await db.exec(NET_STUB_SQL);
  await db.exec(readFileSync(NOTIFY_PUSH_PATH, 'utf8'));
  await db.exec(ddl);
  await db.exec(ddl); // idempotent: a rebuild may run twice

  const columns = await db.query<{
    name: string;
    type: string;
    not_null: boolean;
    default_expr: string;
  }>(
    `select a.attname as name,
            format_type(a.atttypid, a.atttypmod) as type,
            a.attnotnull as not_null,
            coalesce(pg_get_expr(d.adbin, d.adrelid), '') as default_expr
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
     left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where n.nspname = 'public' and c.relname = 'fee_ledger' and a.attnum > 0 and not a.attisdropped
     order by a.attnum`,
  );
  assert.deepEqual(
    columns.rows.map((row) => ({
      name: row.name,
      type: row.type,
      not_null: row.not_null,
      default_expr: normalize(row.default_expr),
    })),
    LIVE_COLUMNS,
  );

  const constraints = await db.query<{ name: string; type: string; definition: string }>(
    `select con.conname as name, con.contype as type, pg_get_constraintdef(con.oid) as definition
     from pg_constraint con
     join pg_class c on c.oid = con.conrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'fee_ledger' and con.contype in ('c', 'p', 'u')
     order by con.conname`,
  );
  assert.deepEqual(
    constraints.rows.map((row) => ({ name: row.name, type: row.type, definition: normalize(row.definition) })),
    LIVE_CONSTRAINTS.map((row) => ({ ...row, definition: normalize(row.definition) })),
  );

  const indexes = await db.query<{ name: string; definition: string }>(
    `select indexname as name, indexdef as definition
     from pg_indexes
     where schemaname = 'public' and tablename = 'fee_ledger'
     order by indexname`,
  );
  assert.deepEqual(
    indexes.rows.map((row) => ({ name: row.name, definition: normalize(row.definition) })),
    LIVE_INDEXES.map((row) => ({ ...row, definition: normalize(row.definition) })),
  );

  const sequence = await db.query<{
    data_type: string;
    start_value: string;
    min_value: string;
    max_value: string;
    increment_by: string;
    cycle: boolean;
    cache_size: string;
  }>(
    `select data_type, start_value::text as start_value, min_value::text as min_value,
            max_value::text as max_value, increment_by::text as increment_by, cycle, cache_size::text as cache_size
     from pg_sequences
     where schemaname = 'public' and sequencename = 'fee_ledger_id_seq'`,
  );
  assert.deepEqual(sequence.rows, [LIVE_SEQUENCE]);

  const security = await db.query<{ rls: boolean }>(
    `select c.relrowsecurity as rls
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'fee_ledger'`,
  );
  assert.equal(security.rows[0]?.rls, true, 'row level security must be enabled as on the live table');

  const notifyFunction = await db.query<{ definition: string; prosecdef: boolean }>(
    `select pg_get_functiondef(p.oid) as definition, p.prosecdef
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'tg_notify_fee'`,
  );
  assert.equal(notifyFunction.rows.length, 1, 'the committed tg_notify_fee function is created');
  assert.equal(notifyFunction.rows[0]?.prosecdef, true, 'tg_notify_fee must stay SECURITY DEFINER as on the live table');
  assert.equal(
    normalize(notifyFunction.rows[0]?.definition ?? ''),
    normalize(LIVE_NOTIFY_FEE_FUNCTION),
    'the committed tg_notify_fee function must match the live definition',
  );

  const triggers = await db.query<{ name: string; definition: string }>(
    `select t.tgname as name, pg_get_triggerdef(t.oid) as definition
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'fee_ledger' and not t.tgisinternal`,
  );
  assert.equal(triggers.rows.length, 1, 'the live notification trigger is recreated');
  assert.match(triggers.rows[0]?.definition ?? '', /CREATE TRIGGER notify_fee_ins AFTER INSERT ON public\.fee_ledger/);

  await db.close();
});

test('the fee-ledger write path inserts one row per fee and fires the committed trigger and notify_push', async () => {
  const txHash = `0x${hex('fee-ledger-write', 64)}`;
  const user = `0x${hex('fee-ledger-write', 40)}`;
  const records = [
    line('sent', { txHash, user }),
    line('trade', {
      txHash,
      user,
      route: `${user}:0xdebt:0xcoll`,
      status: 'success',
      block: 100,
      gasUsed: '400000',
      gasCostWei: '1000000000000000',
      profitRaw: '10000000',
      flashFeeRaw: '50000',
      debtCoveredRaw: '100000000',
      debtUsd8: '10000000000',
      ethUsd8: '300000000000',
      floorBps: 500,
    }),
  ];
  const rows = buildPublicFeeLedgerRows(readRollData(records));
  assert.equal(rows.length, 2, 'a complete success builds one gas row and one flash-loan-fee row');

  const db = new PGlite();
  await db.exec(NET_STUB_SQL);
  await db.exec(readFileSync(NOTIFY_PUSH_PATH, 'utf8'));
  await db.exec(readFileSync(DDL_PATH, 'utf8'));

  const cfg: SupabaseConfig = { url: 'https://example.supabase.co', key: 'test-key', profile: 'keeper' };
  const posted: string[] = [];
  const result = await writePublicFeeLedger(cfg, rows, { fetchImpl: ledgerInsertFetch(db, posted) });
  assert.deepEqual(result, { ok: true, inserted: 2, status: 201 });

  const stored = await db.query<{ kind: string; native_amount: string; detail: { route: string } }>(
    `select kind, native_amount::text as native_amount, detail
     from public.fee_ledger
     order by kind`,
  );
  assert.deepEqual(
    stored.rows.map((row) => ({ kind: row.kind, native_amount: row.native_amount, route: row.detail.route })),
    [
      { kind: 'flash_loan_fee', native_amount: '0.05000000', route: `${user}:0xdebt:0xcoll` },
      { kind: 'gas', native_amount: '3.00000000', route: `${user}:0xdebt:0xcoll` },
    ],
    'the write path must insert every fee row into the committed table, not report success with zero rows',
  );

  const pushed = await db.query<{
    url: string;
    headers: { 'Content-Type'?: string };
    body: { topic: string; title: string; message: string; priority: number; tags: string[] };
    timeout_ms: number;
  }>(`select url, headers, body, timeout_ms from net.http_log order by body->>'message'`);
  assert.deepEqual(
    pushed.rows,
    [
      {
        url: 'https://ntfy.sh',
        headers: { 'Content-Type': 'application/json' },
        body: {
          topic: 'chenzo-keeper-7f3a91bd',
          title: 'Cost ledger row written',
          message: `Project block_recovery | flash_loan_fee | 0.05000000 USD | tx ${txHash.slice(0, 10)}`,
          priority: 4,
          tags: ['moneybag'],
        },
        timeout_ms: 5000,
      },
      {
        url: 'https://ntfy.sh',
        headers: { 'Content-Type': 'application/json' },
        body: {
          topic: 'chenzo-keeper-7f3a91bd',
          title: 'Cost ledger row written',
          message: `Project block_recovery | gas | 3.00000000 USD | tx ${txHash.slice(0, 10)}`,
          priority: 4,
          tags: ['moneybag'],
        },
        timeout_ms: 5000,
      },
    ],
    'each inserted fee row must fire notify_fee_ins through tg_notify_fee and the committed notify_push function',
  );
  assert.deepEqual(posted, ['https://example.supabase.co/rest/v1/fee_ledger']);

  await db.close();
});

test('the keeper send path writes the fee ledger automatically after a confirmed trade and reports a failed write', async () => {
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.match(
    keeper,
    /import \{ writeAttemptFeeLedger, writeSendFeeLedger \} from '\.\/fee-ledger\.js';/,
    'the keeper send path must import the automatic attempt and confirmed fee-ledger writers',
  );
  assert.match(
    keeper,
    /writeSendFeeLedger\(send, trade, \{ chain: chainEntry\(cfg\.chainId\)\.name \}\)/,
    'the keeper send path must call writeSendFeeLedger with the configured chain for a confirmed trade',
  );
  const successAt = keeper.indexOf("status: 'success',");
  const callAt = keeper.indexOf('fileFeeLedger(', successAt);
  assert.ok(
    successAt >= 0 && callAt > successAt,
    'the keeper must file the fee ledger after the confirmed trade line, not only on a manual sync',
  );
  for (const file of ['src/keeper.ts', 'src/ledger.ts', 'src/payout.ts', 'src/db.ts']) {
    const source = readFileSync(file, 'utf8');
    for (const needle of ['fee_ledger', 'writePublicFeeLedger', 'supabase.js', 'postRows']) {
      assert.equal(
        source.includes(needle),
        false,
        `${file} must reach public.fee_ledger only through src/fee-ledger.ts (found "${needle}")`,
      );
    }
  }
  const writer = readFileSync('src/fee-ledger.ts', 'utf8');
  assert.match(writer, /await writePublicFeeLedger\(/, 'src/fee-ledger.ts must call writePublicFeeLedger');
  assert.match(
    writer,
    /buildPublicFeeLedgerRowsForTrade\(send, trade, options\.chain\)/,
    'src/fee-ledger.ts must build rows for the confirmed trade with the configured chain',
  );
  const sync = readFileSync('scripts/supabase-sync.ts', 'utf8');
  assert.match(
    sync,
    /await writePublicFeeLedger\(cfg, feeLedger\);/,
    'the manual supabase sync must still call writePublicFeeLedger as the idempotent retry',
  );
  const production = [
    ...readdirSync('src').filter((name) => name.endsWith('.ts')).map((name) => `src/${name}`),
    ...readdirSync('scripts').filter((name) => name.endsWith('.ts')).map((name) => `scripts/${name}`),
  ];
  const callers = production.filter((file) => readFileSync(file, 'utf8').includes('writePublicFeeLedger')).sort();
  assert.deepEqual(
    callers,
    ['scripts/supabase-sync.ts', 'src/fee-ledger.ts', 'src/supabase.ts'],
    'the keeper writer and the manual supabase sync are the only production callers of writePublicFeeLedger',
  );

  const txHash = `0x${hex('auto-send-fee', 64)}`;
  const user = `0x${hex('auto-send-fee', 40)}`;
  const route = `${user}:0xdebt:0xcoll`;
  const send: RollSend = { seq: 1, ts: new Date(START).toISOString(), hash: txHash, user };
  const trade: RollTrade = {
    route,
    status: 'success',
    block: 100,
    gasUsed: '400000',
    gasCostWei: '1000000000000000',
    profitRaw: '10000000',
    flashFeeRaw: '50000',
    debtCoveredRaw: '100000000',
    debtUsd8: '10000000000',
    ethUsd8: '300000000000',
    floorBps: 500,
  };
  assert.equal(buildPublicFeeLedgerRowsForTrade(send, trade).length, 2, 'one confirmed trade builds two fee rows');
  assert.equal(
    buildPublicFeeLedgerRowsForTrade(send, trade, 'ethereum')[0]?.chain,
    'ethereum',
    'the fee row carries the configured chain name, not a hardcoded base',
  );

  const db = new PGlite();
  await db.exec(NET_STUB_SQL);
  await db.exec(readFileSync(NOTIFY_PUSH_PATH, 'utf8'));
  await db.exec(readFileSync(DDL_PATH, 'utf8'));
  const cfg: SupabaseConfig = { url: 'https://example.supabase.co', key: 'test-key', profile: 'keeper' };

  const ok = await writeSendFeeLedger(send, trade, {
    config: () => cfg,
    fetchImpl: ledgerInsertFetch(db),
  });
  assert.deepEqual(ok, { ok: true, rows: 2, inserted: 2 });
  const stored = await db.query<{ kind: string; tx_hash: string }>(
    `select kind, tx_hash from public.fee_ledger where tx_hash = $1 order by kind`,
    [txHash],
  );
  assert.deepEqual(stored.rows, [
    { kind: 'flash_loan_fee', tx_hash: txHash },
    { kind: 'gas', tx_hash: txHash },
  ]);

  const failing: FetchLike = async () => ({ status: 400, text: async () => 'fee write refused' });
  const failed = await writeSendFeeLedger(send, trade, {
    config: () => cfg,
    fetchImpl: failing,
  });
  assert.equal(failed.ok, false, 'a refused write must report failure, not success');
  assert.equal(failed.rows, 2);
  assert.equal(failed.inserted, 0);
  assert.match(failed.error ?? '', /fee_ledger insert failed \(0\/2, http 400\): fee write refused/);

  const unconfigured = await writeSendFeeLedger(send, trade, { env: {} });
  assert.equal(unconfigured.ok, false, 'missing Supabase credentials must be a loud failure result');
  assert.match(unconfigured.error ?? '', /SUPABASE_URL is not set/);

  const incomplete = await writeSendFeeLedger(send, { ...trade, status: 'revert' }, { env: {} });
  assert.equal(incomplete.ok, false);
  assert.equal(incomplete.rows, 0);
  assert.match(incomplete.error ?? '', /not a complete success/);

  await db.close();
});

test('buildPublicAttemptFeeLedgerRow marks a below-floor attempt FAILED and a clearing one SUCCESS', () => {
  const base = {
    id: `0x${hex('m233-builder', 64)}`,
    route: `0x${hex('m233-builder', 40)}:0xdebt:0xcoll`,
    sizeUsd: 100_00000000n,
    gasUsd: 2_00000000n,
    l1FeeUsd: 50_000000n,
    flashFeeUsd: 20_000000n,
    ts: new Date(START).toISOString(),
  };
  const below = buildPublicAttemptFeeLedgerRow({ ...base, netUsd: 150_000000n, reason: 'net below the floor' }, 'ethereum');
  assert.ok(below !== undefined, 'a below-floor attempt with a reason builds one row');
  assert.equal(below.chain, 'ethereum');
  assert.equal(below.kind, 'other');
  assert.equal(below.detail.outcome, 'FAILED');
  assert.equal(below.detail.profitable, false);
  assert.equal(below.detail.reason, 'net below the floor');
  assert.equal(below.detail.floor_usd, '251000000');
  assert.equal(
    buildPublicAttemptFeeLedgerRow({ ...base, netUsd: 150_000000n }),
    undefined,
    'a below-floor attempt with no reason builds no row',
  );
  const clear = buildPublicAttemptFeeLedgerRow({ ...base, netUsd: 500_000000n });
  assert.ok(clear !== undefined, 'a clearing attempt builds one row');
  assert.equal(clear.detail.outcome, 'SUCCESS');
  assert.equal(clear.detail.profitable, true);
  assert.equal(clear.detail.reason, 'cleared the profit floor');
});

test('a below-floor attempt writes one public.fee_ledger row with its reason, route, size, net and time', async () => {
  const txHash = `0x${hex('m226-below-floor', 64)}`;
  const user = `0x${hex('m226-below-floor', 40)}`;
  const route = `${user}:0xdebt:0xcoll`;
  const ts = new Date(START).toISOString();
  const reason =
    'net $1.50 is below the profit floor $2.51 (gas $2.00 + L1 $0.50 + minProfitOverGasUsd $0.01)';

  await withAttemptStore(async (db, posted, cfg) => {
    const result = await writeAttemptFeeLedger(
      {
        id: txHash,
        route,
        sizeUsd: 100_00000000n,
        gasUsd: 2_00000000n,
        l1FeeUsd: 50_000000n,
        flashFeeUsd: 20_000000n,
        netUsd: 150_000000n,
        reason,
        ts,
      },
      { chain: 'ethereum', config: () => cfg, fetchImpl: attemptLedgerFetch(db, posted) },
    );
    assert.deepEqual(
      result,
      { ok: true, rows: 1, inserted: 1 },
      'the below-floor attempt writer must insert one row, not report success with no insert',
    );
    assert.deepEqual(posted, [ATTEMPT_FAKE_URL], 'the writer must post once to the local fake table only');

    const rows = await readAttemptRow(db, txHash);
    assert.equal(rows.length, 1, 'a below-floor attempt must leave exactly one fee_ledger row');
    const row = rows[0];
    assert.ok(row !== undefined, 'the stored below-floor row must be readable');
    assert.equal(row.project, 'block_recovery');
    assert.equal(row.chain, 'ethereum');
    assert.equal(row.kind, 'other');
    assert.equal(row.tx_hash, txHash);
    assert.equal(row.trade_hash, txHash);
    assert.equal(row.native_amount, '1.50000000');
    assert.equal(row.native_symbol, 'USD');
    assert.equal(row.price_source, 'attempt_record');
    assert.equal(row.deductible, true);
    assert.equal(row.detail.outcome, 'FAILED');
    assert.equal(row.detail.profitable, false);
    assert.equal(row.detail.reason, reason, 'the row must carry the failure reason');
    assert.equal(row.detail.route, route, 'the row must carry the route');
    assert.equal(row.detail.size_usd, '10000000000', 'the row must carry the size in 8-decimal USD');
    assert.equal(row.detail.net_usd, '150000000', 'the row must carry the net in 8-decimal USD');
    assert.equal(row.detail.floor_usd, '251000000', 'the row must carry the floor in 8-decimal USD');
    assert.equal(rowTs(row), ts, 'the row must carry the attempt time');

    const missingReason = await writeAttemptFeeLedger(
      {
        id: `0x${hex('m226-no-reason', 64)}`,
        route,
        sizeUsd: 100_00000000n,
        gasUsd: 2_00000000n,
        l1FeeUsd: 50_000000n,
        flashFeeUsd: 20_000000n,
        netUsd: 150_000000n,
        ts,
      },
      { chain: 'ethereum', config: () => cfg, fetchImpl: attemptLedgerFetch(db, posted) },
    );
    assert.equal(missingReason.ok, false, 'a below-floor attempt with no reason must be refused loudly');
    assert.equal(missingReason.rows, 0);
    assert.match(missingReason.error ?? '', /below the profit floor and needs a reason/);
    const counted = await db.query<{ count: string }>('select count(*)::text as count from public.fee_ledger');
    assert.equal(counted.rows[0]?.count, '1', 'the refused attempt must not insert a row');
  });
});

test('an attempt that clears the profit floor writes one row marked profitable', async () => {
  const txHash = `0x${hex('m226-clears-floor', 64)}`;
  const user = `0x${hex('m226-clears-floor', 40)}`;
  const route = `${user}:0xdebt:0xcoll`;
  const ts = new Date(START).toISOString();

  await withAttemptStore(async (db, posted, cfg) => {
    const result = await writeAttemptFeeLedger(
      {
        id: txHash,
        route,
        sizeUsd: 100_00000000n,
        gasUsd: 2_00000000n,
        l1FeeUsd: 50_000000n,
        flashFeeUsd: 20_000000n,
        netUsd: 500_000000n,
        ts,
      },
      { chain: 'ethereum', config: () => cfg, fetchImpl: attemptLedgerFetch(db, posted) },
    );
    assert.deepEqual(
      result,
      { ok: true, rows: 1, inserted: 1 },
      'the profitable attempt writer must insert one row and report it',
    );

    const rows = await readAttemptRow(db, txHash);
    assert.equal(rows.length, 1, 'a clearing attempt must leave exactly one fee_ledger row');
    const row = rows[0];
    assert.ok(row !== undefined, 'the stored profitable row must be readable');
    assert.equal(row.kind, 'other');
    assert.equal(row.chain, 'ethereum');
    assert.equal(row.native_amount, '5.00000000');
    assert.equal(row.detail.outcome, 'SUCCESS');
    assert.equal(row.detail.profitable, true, 'a clearing attempt must be marked profitable');
    assert.equal(row.detail.reason, 'cleared the profit floor');
    assert.equal(row.detail.route, route);
    assert.equal(row.detail.size_usd, '10000000000');
    assert.equal(row.detail.net_usd, '500000000');
    assert.equal(row.detail.floor_usd, '251000000');
    assert.equal(rowTs(row), ts, 'the row must carry the attempt time');
  });
});
