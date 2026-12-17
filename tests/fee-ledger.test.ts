/**
 * The public fee ledger, executed rather than described.
 *
 * The committed DDL in `db/public-fee-ledger.sql` is applied to PGlite and its
 * catalog is compared with the live `public.fee_ledger` columns, constraints,
 * indexes, sequence, RLS, trigger and trigger function read from Supabase
 * project cgahfflzotplqsanetbb on 17 December 2026. Then the real write path
 * posts the rows built from a complete successful trade, and the rows must
 * exist in the table while the committed trigger function fires on each
 * insert. A write path that reports success without inserting a row fails
 * here. A third guard pins that only the manual supabase sync calls the
 * writer, never the keeper send path.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { buildPublicFeeLedgerRows, readRollData } from '../src/roll.js';
import { writePublicFeeLedger, type FetchLike, type SupabaseConfig } from '../src/supabase.js';

const DDL_PATH = 'db/public-fee-ledger.sql';
const normalize = (text: string): string => text.replace(/public\./g, '').replace(/\s+/g, ' ').trim();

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

test('the committed public.fee_ledger DDL matches the live table catalog', async () => {
  const db = new PGlite();
  // Shared Honeycomb notify_push is outside this repo; stub it so the DDL
  // recreates the live trigger and the committed trigger function can run.
  await db.exec(
    `create or replace function public.notify_push(p_title text, p_body text, p_priority text default 'default')
     returns bigint language plpgsql as $$ begin return 1; end $$;`,
  );
  const ddl = readFileSync(DDL_PATH, 'utf8');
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

test('the fee-ledger write path inserts one row per fee into public.fee_ledger', async () => {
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
  await db.exec(`
    create table public.notify_log (
      title text not null,
      body text not null,
      priority text not null
    );
    create or replace function public.notify_push(p_title text, p_body text, p_priority text default 'default')
    returns bigint
    language plpgsql
    as $$
    begin
      insert into public.notify_log (title, body, priority) values (p_title, p_body, p_priority);
      return 1;
    end $$;
  `);
  await db.exec(readFileSync(DDL_PATH, 'utf8'));

  const cfg: SupabaseConfig = { url: 'https://example.supabase.co', key: 'test-key', profile: 'keeper' };
  const posted: string[] = [];
  const insertFetch: FetchLike = async (url, init) => {
    posted.push(url);
    const body = JSON.parse(init.body ?? '[]') as typeof rows;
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

  const result = await writePublicFeeLedger(cfg, rows, { fetchImpl: insertFetch });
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

  const notified = await db.query<{ title: string; body: string; priority: string }>(
    `select title, body, priority from public.notify_log order by body`,
  );
  assert.deepEqual(
    notified.rows,
    [
      {
        title: 'Cost ledger row written',
        body: `Project block_recovery | flash_loan_fee | 0.05000000 USD | tx ${txHash.slice(0, 10)}`,
        priority: 'high',
      },
      {
        title: 'Cost ledger row written',
        body: `Project block_recovery | gas | 3.00000000 USD | tx ${txHash.slice(0, 10)}`,
        priority: 'high',
      },
    ],
    'each inserted fee row must fire notify_fee_ins through the committed tg_notify_fee function',
  );
  assert.deepEqual(posted, ['https://example.supabase.co/rest/v1/fee_ledger']);

  await db.close();
});

test('the keeper send path does not write public.fee_ledger; only the manual supabase sync calls it', () => {
  for (const file of ['src/keeper.ts', 'src/ledger.ts', 'src/payout.ts', 'src/db.ts']) {
    const source = readFileSync(file, 'utf8');
    for (const needle of ['fee_ledger', 'writePublicFeeLedger', 'supabase.js', 'postRows']) {
      assert.equal(source.includes(needle), false, `${file} is on the send path and must not contain "${needle}"`);
    }
  }
  const sync = readFileSync('scripts/supabase-sync.ts', 'utf8');
  assert.match(
    sync,
    /await writePublicFeeLedger\(cfg, feeLedger\);/,
    'the manual supabase sync must actually call writePublicFeeLedger',
  );
  const production = [
    ...readdirSync('src').filter((name) => name.endsWith('.ts')).map((name) => `src/${name}`),
    ...readdirSync('scripts').filter((name) => name.endsWith('.ts')).map((name) => `scripts/${name}`),
  ];
  const callers = production.filter((file) => readFileSync(file, 'utf8').includes('writePublicFeeLedger')).sort();
  assert.deepEqual(
    callers,
    ['scripts/supabase-sync.ts', 'src/supabase.ts'],
    'the manual supabase sync is the only production caller of writePublicFeeLedger',
  );
});
