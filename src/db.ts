// PURPOSE: The records mirror: the local audit chain, mapped to relational rows.
/**
 * The records mirror: the local audit chain, mapped to relational rows.
 *
 * Pure functions and the SQL text, no driver. `scripts/db-sync.ts` holds the
 * connection; this module holds the rules, so they can be tested without a
 * database and the test can execute the exact statements the script runs.
 *
 * Three properties matter:
 *
 * 1. The local chain is the authority. Nothing here invents, repairs or
 *    renumbers a line; a malformed line is a refusal, not a row to skip.
 * 2. A mirror is append-only. `on conflict do nothing` plus a hash comparison
 *    means a rewritten local history is detected, never copied over the old one.
 * 3. No decision reads this. The keeper never imports this module, so a database
 *    outage cannot stop a liquidation.
 */
import { createHash } from 'node:crypto';
import type { ExecutionRecord } from './records.js';

const HASH32 = /^[0-9a-f]{64}$/;
const TX_HASH = /^0x[0-9a-f]{64}$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const UINT = /^\d+$/;

export interface AuditRow {
  seq: number;
  ts: string;
  prev: string;
  hash: string;
  /** The audit event exactly as written, without the chain envelope. */
  event: Record<string, unknown>;
}

export interface ExecutionRow {
  tx_hash: string;
  seq: number;
  ts: string;
  block: number;
  borrower: string;
  gas_used: string;
  payout_verified: boolean | null;
  profit_raw: string | null;
}

export interface Cursor {
  lastSeq: number;
  lastHash: string;
}

function iso(value: unknown, label: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} is not an ISO timestamp: ${String(value)}`);
  }
  return new Date(value).toISOString();
}

/**
 * Parses the audit file into rows. A line that is not a complete chained
 * record stops the sync: a mirror that quietly drops a line is worse than no
 * mirror, because it looks complete.
 */
export function auditRows(lines: readonly string[]): AuditRow[] {
  const rows: AuditRow[] = [];
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (line === '') continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`audit line ${index + 1} is not JSON (${reason}); refusing to mirror a chain that cannot be read`);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error(`audit line ${index + 1} is not an object`);
    }

    const record = parsed as Record<string, unknown>;
    const seq = record.seq;
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) {
      throw new Error(`audit line ${index + 1} has no positive integer seq`);
    }
    const prev = record.prev;
    const hash = record.hash;
    if (typeof prev !== 'string' || !HASH32.test(prev)) {
      throw new Error(`audit line ${index + 1} (seq ${seq}) has no 32-byte prev hash`);
    }
    if (typeof hash !== 'string' || !HASH32.test(hash)) {
      throw new Error(`audit line ${index + 1} (seq ${seq}) has no 32-byte hash`);
    }

    const event = { ...record };
    delete event.seq;
    delete event.ts;
    delete event.prev;
    delete event.hash;

    rows.push({ seq, ts: iso(record.ts, `audit line ${index + 1} ts`), prev, hash, event });
  }
  return rows;
}

/** Confirmed executions, normalized to the lowercase hex the schema checks. */
export function executionRows(records: readonly ExecutionRecord[]): ExecutionRow[] {
  return records.map((record) => {
    const txHash = record.hash.toLowerCase();
    const borrower = record.user.toLowerCase();
    if (!TX_HASH.test(txHash)) throw new Error(`execution hash is not a 32-byte transaction hash: ${record.hash}`);
    if (!ADDRESS.test(borrower)) throw new Error(`execution borrower is not an address: ${record.user}`);
    if (!Number.isInteger(record.seq) || record.seq < 1) {
      throw new Error(`execution ${record.hash} has no audit seq, so it cannot reference its line`);
    }
    if (!Number.isInteger(record.block) || record.block < 0) {
      throw new Error(`execution ${record.hash} has an invalid block: ${String(record.block)}`);
    }
    if (!UINT.test(record.gasUsed)) throw new Error(`execution ${record.hash} has a non-numeric gasUsed: ${record.gasUsed}`);
    if (record.profitRaw !== null && !/^-?\d+$/.test(record.profitRaw)) {
      throw new Error(`execution ${record.hash} has a non-integer profit: ${record.profitRaw}`);
    }
    return {
      tx_hash: txHash,
      seq: record.seq,
      ts: iso(record.ts, `execution ${record.hash} ts`),
      block: record.block,
      borrower,
      gas_used: record.gasUsed,
      payout_verified: record.payoutVerified,
      profit_raw: record.profitRaw,
    };
  });
}

/**
 * The mirror's cursor must be a line the local chain still has, with the same
 * hash. If it is not, the local file was truncated, replaced or came from
 * another host, and copying over the mirror would destroy the only other copy.
 */
export function checkCursor(local: readonly AuditRow[], cursor: Cursor): void {
  const at = local.find((row) => row.seq === cursor.lastSeq);
  if (at === undefined) {
    throw new Error(
      `the mirror is at seq ${cursor.lastSeq}, which the local log does not contain — the file was truncated, replaced or belongs to another host. Refusing to mirror over it.`,
    );
  }
  if (at.hash !== cursor.lastHash) {
    throw new Error(
      `the mirror has hash ${cursor.lastHash} at seq ${cursor.lastSeq}, but the local log has ${at.hash}. The two disagree; reconcile them by hand before mirroring.`,
    );
  }
}

/** A seq the mirror already holds under a different hash is a divergence. */
export function checkExisting(existing: readonly { seq: number; hash: string }[], local: readonly AuditRow[]): void {
  const expected = new Map(local.map((row) => [row.seq, row.hash]));
  for (const row of existing) {
    const hash = expected.get(row.seq);
    if (hash !== undefined && hash !== row.hash) {
      throw new Error(
        `seq ${row.seq} is already mirrored with hash ${row.hash}, but the local log has ${hash}. The mirror holds a different history; refusing to continue.`,
      );
    }
  }
}

/** Rows after the cursor, in file order. */
export function pending(local: readonly AuditRow[], cursor?: Cursor): AuditRow[] {
  if (cursor === undefined) return [...local];
  return local.filter((row) => row.seq > cursor.lastSeq);
}

export function archiveDigest(body: string | Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}

/** Splits rows into statements small enough to send as one parameter. */
export function chunk<T>(rows: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error(`chunk size must be a positive integer, got ${size}`);
  const out: T[][] = [];
  for (let index = 0; index < rows.length; index += size) out.push(rows.slice(index, index + size));
  return out;
}

// The statements below are shared by scripts/db-sync.ts and the schema test, so
// the test proves the SQL the keeper's operator will actually run.

export const AUDIT_INSERT = `
insert into keeper.audit_lines (seq, ts, prev, hash, event)
select seq, ts, prev, hash, event
from jsonb_to_recordset($1::jsonb) as x(seq bigint, ts timestamptz, prev text, hash text, event jsonb)
on conflict (seq) do nothing`;

export const EXECUTION_INSERT = `
insert into keeper.executions (tx_hash, seq, ts, block, borrower, gas_used, payout_verified, profit_raw)
select tx_hash, seq, ts, block, borrower, gas_used, payout_verified, profit_raw
from jsonb_to_recordset($1::jsonb) as x(
  tx_hash text, seq bigint, ts timestamptz, block bigint, borrower text,
  gas_used numeric, payout_verified boolean, profit_raw numeric
)
on conflict (tx_hash) do nothing`;

export const CURSOR_UPSERT = `
insert into keeper.ingest_cursor (id, last_seq, last_hash, updated_at)
values (1, $1, $2, now())
on conflict (id) do update
  set last_seq = excluded.last_seq, last_hash = excluded.last_hash, updated_at = now()`;

export const SNAPSHOT_INSERT = `
insert into keeper.policy_snapshots
  (day, repaid_usd_today, gas_usd_today, consecutive_failures, race_losses, halted, last_send_at)
values ($1, $2, $3, $4, $5, $6, $7)`;

export const ARCHIVE_INSERT = `
insert into keeper.audit_archives (first_seq, last_seq, line_count, sha256, body)
values ($1, $2, $3, $4, $5)
on conflict (sha256) do nothing`;
