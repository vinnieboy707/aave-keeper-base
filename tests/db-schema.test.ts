/**
 * The mirror schema, executed rather than described.
 *
 * PGlite is Postgres compiled to WASM, so this runs the committed
 * `db/schema.sql` and the exact statements `scripts/db-sync.ts` sends — the
 * constraints, the foreign key, the append-only conflict clauses and the
 * single-row cursor are the server's behaviour, not a mock's.
 *
 * It does not prove the `pg` driver reaches Supabase; that needs the project's
 * connection string and is verified by `npm run db:check` on the host.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  ARCHIVE_INSERT,
  AUDIT_INSERT,
  CURSOR_UPSERT,
  EXECUTION_INSERT,
  auditRows,
  executionRows,
} from '../src/db.js';

const H = (char: string): string => char.repeat(64);
const TS = '2026-12-05T00:00:00.000Z';
const LINES = [
  JSON.stringify({ seq: 1, ts: TS, prev: H('a'), event: 'start', hash: H('b') }),
  JSON.stringify({ seq: 2, ts: TS, prev: H('b'), event: 'executed', user: '0x00000000000000000000000000000000000000ff', block: 1, hash: H('c') }),
];

test('the schema applies twice and the mirror stays append-only', async () => {
  const db = new PGlite();
  const schema = readFileSync('db/schema.sql', 'utf8');

  await db.exec(schema);
  await db.exec(schema); // idempotent: re-running is the normal upgrade path

  const rows = auditRows(LINES);
  await db.query(AUDIT_INSERT, [JSON.stringify(rows)]);

  // A second copy of seq 1 with a different hash must not rewrite the first.
  const tampered = rows.map((row) => (row.seq === 1 ? { ...row, hash: H('f') } : row));
  await db.query(AUDIT_INSERT, [JSON.stringify(tampered)]);

  const kept = await db.query<{ seq: string; hash: string }>('select seq, hash from keeper.audit_lines order by seq');
  assert.equal(kept.rows.length, 2);
  assert.equal(kept.rows[0]?.hash, H('b'));

  const executions = executionRows([
    {
      seq: 2,
      ts: TS,
      hash: `0x${'11'.repeat(32)}`,
      user: '0x00000000000000000000000000000000000000ff',
      block: 1,
      gasUsed: '21000',
      payoutVerified: true,
      profitRaw: '1000',
    },
  ]);
  await db.query(EXECUTION_INSERT, [JSON.stringify(executions)]);
  // The same transaction hash twice is one row, so a resumed keeper cannot double count.
  await db.query(EXECUTION_INSERT, [JSON.stringify(executions)]);

  const counted = await db.query<{ n: string }>('select count(*)::text as n from keeper.executions');
  assert.equal(counted.rows[0]?.n, '1');

  // An execution whose audit line is not mirrored is refused by the foreign key.
  await assert.rejects(async () => {
    await db.query(EXECUTION_INSERT, [JSON.stringify([{ ...executions[0], tx_hash: `0x${'22'.repeat(32)}`, seq: 99 }])]);
  });

  // The cursor is a single row that can be advanced but not duplicated.
  await db.query(CURSOR_UPSERT, [2, H('c')]);
  await db.query(CURSOR_UPSERT, [2, H('c')]);
  const cursor = await db.query<{ last_seq: string; last_hash: string }>(
    'select last_seq, last_hash from keeper.ingest_cursor',
  );
  assert.equal(cursor.rows.length, 1);
  assert.equal(Number(cursor.rows[0]?.last_seq), 2);

  // One archive per exact file digest.
  const body = Buffer.from(LINES.join('\n'));
  await db.query(ARCHIVE_INSERT, [1, 2, LINES.length, H('d'), body]);
  await db.query(ARCHIVE_INSERT, [1, 2, LINES.length, H('d'), body]);
  const archives = await db.query<{ n: string; bytes: number }>(
    'select count(*)::text as n, coalesce(sum(length(body)), 0)::int as bytes from keeper.audit_archives',
  );
  assert.equal(archives.rows[0]?.n, '1');
  assert.equal(archives.rows[0]?.bytes, body.byteLength);

  await db.close();
});
