// PURPOSE: Test file that checks audit m307 m309.test for aave-keeper-base.
/**
 * Guard for the m307 close-approach ladder and the m309 table-writer comments
 * (m310 audit).
 *
 * The m310 audit found no fault in either commit: the ladder thresholds and raw
 * words match docs/CLOSE-APPROACH.md, and the three live COMMENT ON TABLE
 * strings, triggers, row counts and queue rows match the m309 audit page and
 * live Supabase. This one test pins both so a silent change to a threshold, the
 * doc table, a comment string, or the repo reader/refusal facts fails.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  CLOSE_APPROACH_POOL,
  CLOSE_APPROACH_RESET_MARGIN_RAW,
  CLOSE_APPROACH_THRESHOLD_RAWS,
  CLOSE_APPROACH_THRESHOLDS,
} from '../src/close-approach.js';

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const readUrl = (url: URL): string => readFileSync(url, 'utf8');

/** The exact 16-step ladder as [threshold, raw 18-decimal word], highest first. */
const LADDER: readonly (readonly [string, string])[] = [
  ['1.01', '1010000000000000000'],
  ['1.005', '1005000000000000000'],
  ['1.002', '1002000000000000000'],
  ['1.001', '1001000000000000000'],
  ['1.0005', '1000500000000000000'],
  ['1.0001', '1000100000000000000'],
  ['1.00009', '1000090000000000000'],
  ['1.00008', '1000080000000000000'],
  ['1.00007', '1000070000000000000'],
  ['1.00006', '1000060000000000000'],
  ['1.00005', '1000050000000000000'],
  ['1.00004', '1000040000000000000'],
  ['1.00003', '1000030000000000000'],
  ['1.00002', '1000020000000000000'],
  ['1.00001', '1000010000000000000'],
  ['1.0000', '1000000000000000000'],
];

/** The three comments stored live in Supabase project cgahfflzotplqsanetbb. */
const TABLE_COMMENTS: readonly (readonly [string, string])[] = [
  [
    'public.chain_trade_intents',
    'chain: base (per row, read the chain column; live row has chain base) | writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has only notify triggers notify_trade_intent_ins and notify_trade_intent_upd -> public.tg_notify_trade_intent, which calls notify_push and does not write the table; repo reads in cloud-brain/src/watch.ts readMoneyStatus() and refuses writes in cloud-brain/src/memory.ts assertWritableTable()) | 1 row written 2026-12-12T11:41:23Z',
  ],
  [
    'public.council_superseded',
    'chain: base (council proposals 4 and 5 both have target_chain base) | writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has NONE and live pg_proc has no function naming or writing the table; repo has 0 code references) | 1 row: proposal 4 superseded by 5 at 2026-12-12T11:41:04Z, matching milestone_rotate_2026_12_12 step supersede',
  ],
  [
    'public.milestone_rotate_2026_12_12',
    'chain: base (snapshot of council proposals 4 and 5, both target_chain base) | writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has NONE and live pg_proc has no function naming or writing the table; repo has 0 code references) | one-time snapshot of 14 rows written 2026-12-12T11:38:29Z to 11:41:23Z',
  ],
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(?:ts|mjs|js|sql)$/.test(entry.name)) out.push(path);
  }
  return out;
}

test('the close-approach ladder and the three m309 table comments stay pinned together', () => {
  // 1. The ladder in code, its raw words, and the doc table row for each step.
  assert.deepEqual(
    [...CLOSE_APPROACH_THRESHOLDS],
    LADDER.map(([threshold]) => threshold),
    'the 16 close-approach thresholds must not drift',
  );
  assert.deepEqual(
    CLOSE_APPROACH_THRESHOLD_RAWS.map((raw) => raw.toString()),
    LADDER.map(([, raw]) => raw),
    'the 16 raw 18-decimal threshold words must not drift',
  );
  assert.equal(CLOSE_APPROACH_RESET_MARGIN_RAW, 100_000_000_000_000n, 'the 0.0001 reset margin raw word must stay 100000000000000');
  const ladderDoc = readUrl(new URL('../docs/CLOSE-APPROACH.md', import.meta.url));
  for (const [threshold, raw] of LADDER) {
    assert.ok(
      ladderDoc.includes(`| \`${threshold}\` | \`${raw}\` |`),
      `docs/CLOSE-APPROACH.md must keep the exact row for threshold ${threshold} raw ${raw}`,
    );
  }
  const ladderText = ladderDoc.replace(/\s+/g, ' ');
  assert.ok(
    ladderText.includes('after `1.0001` the ladder steps by `0.00001` down to `1.0000`'),
    'docs/CLOSE-APPROACH.md must keep the exact step sentence',
  );
  assert.ok(
    ladderText.includes('`healthFactorRaw > thresholdRaw + 100000000000000`'),
    'docs/CLOSE-APPROACH.md must keep the exact reset comparison',
  );
  const watchlist = JSON.parse(read('data/liquidation-scout/watchlist.json')) as {
    chain?: { id?: number };
    pool?: string;
    accounts?: unknown[];
  };
  assert.equal(watchlist.chain?.id, 1, 'the watchlist must stay chain 1');
  assert.equal((watchlist.accounts ?? []).length, 122, 'the watchlist must stay 122 accounts');
  assert.equal(watchlist.pool?.toLowerCase(), CLOSE_APPROACH_POOL.toLowerCase(), 'the watchlist Pool must match CLOSE_APPROACH_POOL');

  // 2. The three live table comments exactly as stored and recorded.
  const m309 = readUrl(new URL('../docs/audit/m309-table-writer-comments-2026-12-23.md', import.meta.url)).replace(/\\\|/g, '|');
  for (const [table, comment] of TABLE_COMMENTS) {
    assert.ok(m309.includes(`\`${comment}\``), `the m309 audit page must keep the exact live comment for ${table}`);
    assert.ok(comment.includes('writer: ad-hoc SQL only'), `${table} comment must name the writer ad-hoc SQL only`);
    assert.ok(comment.startsWith('chain: base ('), `${table} comment must name chain base`);
  }
  const statusReport = readUrl(new URL('../docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md', import.meta.url));
  assert.ok(
    statusReport.includes('docs/audit/m309-table-writer-comments-2026-12-23.md'),
    'the m308 status report must keep a status row for the m309 audit doc',
  );

  // 3. The repo facts the comments cite: only readers and a write refusal, no code writer.
  const watch = readUrl(new URL('../cloud-brain/src/watch.ts', import.meta.url));
  assert.ok(watch.includes("intents: await read('chain_trade_intents')"), 'watch.ts readMoneyStatus must still read chain_trade_intents');
  const memory = readUrl(new URL('../cloud-brain/src/memory.ts', import.meta.url));
  assert.ok(memory.includes("'chain_trade_intents'"), 'memory.ts MONEY_TABLES must still list chain_trade_intents');
  assert.ok(memory.includes('export function assertWritableTable'), 'memory.ts must still refuse writes through assertWritableTable');
  const writers: string[] = [];
  for (const dir of ['src', 'scripts', 'cloud-brain/src']) {
    for (const file of sourceFiles(dir)) {
      const body = read(file);
      for (const [table] of TABLE_COMMENTS) {
        const bare = table.replace('public.', '');
        const write = new RegExp(
          `(?:insert\\s+into|update\\s+[\\w."]+|delete\\s+from)[^;\\n]*${bare}|/rest/v1/${bare}|\\.from\\(\\s*['"\`]${bare}['"\`]`,
          'i',
        );
        if (write.test(body)) writers.push(`${file}: ${table}`);
      }
    }
  }
  assert.deepEqual(writers, [], 'no source file may write the three m309 tables; the comments say ad-hoc SQL only');
});

test('the m310 claim in OPEN-WORK.json is closed with its proof', () => {
  const openWork = JSON.parse(read('OPEN-WORK.json')) as {
    items?: Array<{ id?: string; state?: string; proof?: string; claim?: unknown; closed?: string }>;
  };
  const m310 = (openWork.items ?? []).find((item) => item.id === 'm310-audit-m307-close-approach-and-m309-table-co');
  assert.ok(m310 !== undefined, 'OPEN-WORK.json must keep the m310 item');
  assert.equal(m310.state, 'done', 'the m310 claim must be closed done after c4139d0');
  assert.ok(
    typeof m310.proof === 'string' && m310.proof.trim() !== '',
    'the closed m310 item must carry its proof',
  );
  assert.equal(m310.claim, undefined, 'the closed m310 item must not stay claimed');
  assert.ok(
    typeof m310.closed === 'string' && m310.closed.trim() !== '',
    'the closed m310 item must carry its closed time',
  );
});
