// PURPOSE: Operator script that runs supabase sync for aave-keeper-base.
/**
 * Mirrors the keeper's audit chain into Supabase over its REST endpoints.
 *
 *   npm run supabase:check                 read-only: verify the chain and print the plan
 *   npm run supabase:sync                  insert the rows the mirror does not have
 *   npm run supabase:sync -- --archive     also store the audit file in Storage
 *
 * The rules are the ones in `src/db.ts`, and they are literally the same functions
 * the Postgres path uses: the whole chain verifies first, the mirror's cursor must
 * be a line this file still has, and inserts are append-only. The difference is
 * the transport — PostgREST and Storage over https — so this runs where a raw
 * Postgres connection is not available.
 *
 * A database outage must never stop a liquidation: the keeper does not import
 * this script, and nothing here is on the send path. The same trade records
 * also write the fee ledger into `public.fee_ledger`; a failed write is loud
 * and leaves the cursor behind so the next run retries it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BASE_CHAIN_ID, chainEntry } from '../src/chains.js';
import { loadDotEnv } from '../src/config.js';
import { auditRows, checkCursor, executionRows, pending, type Cursor } from '../src/db.js';
import { loadState, verifyAuditChain } from '../src/policy.js';
import { parseExecutions } from '../src/records.js';
import { buildPublicFeeLedgerRows, readRollData } from '../src/roll.js';
import { getRows, postRows, putObject, supabaseConfig, writePublicFeeLedger } from '../src/supabase.js';

const BUCKET = 'keeper-audit-archives';

function fail(message: string): never {
  throw new Error(message);
}

async function main(): Promise<void> {
  loadDotEnv();
  const cfg = supabaseConfig();
  const auditPath = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
  const dryRun = process.argv.includes('--dry-run');
  const archive = process.argv.includes('--archive');

  const chain = verifyAuditChain(auditPath);
  if (!chain.ok) {
    fail(`the audit chain does not verify (line ${chain.lines}: ${chain.reason ?? 'unknown'}); refusing to mirror a broken chain`);
  }
  if (chain.missing) fail(`${auditPath} does not exist; there is nothing to mirror`);

  const raw = readFileSync(auditPath, 'utf8');
  const lines = raw.split('\n');
  const local = auditRows(lines);
  if (local.length === 0) fail(`${auditPath} has no chained lines; nothing to mirror`);

  // The cursor is the mirror's memory of this file. A cursor the file no longer
  // contains means the two disagree, and copying over the mirror would destroy
  // the only other copy of the chain.
  const cursorRead = await getRows<{ last_seq: string; last_hash: string }>(
    cfg,
    'ingest_cursor?select=last_seq,last_hash&id=eq.1',
  );
  if (!cursorRead.ok) fail(`cannot read the mirror cursor: ${cursorRead.error}`);

  const remote = cursorRead.rows[0];
  const cursor: Cursor | undefined =
    remote === undefined ? undefined : { lastSeq: Number(remote.last_seq), lastHash: remote.last_hash };
  if (cursor !== undefined) checkCursor(local, cursor);

  const rows = pending(local, cursor);
  const { records } = parseExecutions(lines);
  const executions = executionRows(records);
  const chainId = Number(process.env.CHAIN_ID ?? BASE_CHAIN_ID);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    fail(`CHAIN_ID is "${String(process.env.CHAIN_ID)}", which is not a chain id`);
  }
  const feeLedger = buildPublicFeeLedgerRows(readRollData(lines), chainEntry(chainId).name);
  const last = local[local.length - 1];
  if (last === undefined) fail('the local chain is empty after parsing; refusing to advance the cursor');

  process.stdout.write(
    [
      `mirror   ${cfg.url} schema ${cfg.profile}`,
      `chain    ${local.length} lines, verified`,
      `cursor   ${cursor === undefined ? 'empty (first sync)' : `seq ${cursor.lastSeq}`}`,
      `pending  ${rows.length} audit line(s), ${executions.length} execution(s), ${feeLedger.length} fee-ledger row(s)`,
      `next     ${dryRun ? 'dry run, nothing written' : 'write'}`,
      '',
    ].join('\n'),
  );
  if (dryRun) return;

  const auditResult = await postRows(
    cfg,
    'audit_lines',
    rows.map((row) => ({ seq: row.seq, ts: row.ts, prev: row.prev, hash: row.hash, event: row.event })),
  );
  if (!auditResult.ok) fail(`audit_lines insert failed (${auditResult.inserted}/${rows.length}): ${auditResult.error ?? 'unknown'}`);

  // Executions reference `audit_lines(seq)`, so they go second and only after
  // every line they point at is in the mirror.
  const executionResult = await postRows(cfg, 'executions', executions);
  if (!executionResult.ok) {
    fail(`executions insert failed (${executionResult.inserted}/${executions.length}): ${executionResult.error ?? 'unknown'}`);
  }

  // The fee ledger rows come from the same verified trade records. A failed
  // write throws before the cursor moves, so the next run retries it.
  const feeLedgerResult = await writePublicFeeLedger(cfg, feeLedger);

  // The cursor moves last. If anything above failed, the next run re-derives the
  // same work instead of believing the mirror is further along than it is.
  const cursorResult = await postRows(
    cfg,
    'ingest_cursor',
    [{ id: 1, last_seq: last.seq, last_hash: last.hash, updated_at: new Date().toISOString() }],
    { resolution: 'merge' },
  );
  if (!cursorResult.ok) fail(`cursor update failed: ${cursorResult.error ?? 'unknown'}`);

  const state = loadState();
  const snapshot = await postRows(cfg, 'policy_snapshots', [
    {
      day: state.day,
      repaid_usd_today: state.repaidUsdToday,
      gas_usd_today: state.gasUsdToday,
      consecutive_failures: state.consecutiveFailures,
      race_losses: state.raceLosses,
      halted: state.halted,
      last_send_at: state.lastSendAt > 0 ? new Date(state.lastSendAt).toISOString() : null,
    },
  ]);
  if (!snapshot.ok) fail(`policy snapshot failed: ${snapshot.error ?? 'unknown'}`);

  if (archive) {
    const body = readFileSync(auditPath);
    const digest = createHash('sha256').update(body).digest('hex');
    const day = new Date().toISOString().slice(0, 10);
    const upload = await putObject(cfg, BUCKET, `${day}/audit-${digest.slice(0, 12)}.jsonl`, body);
    if (!upload.ok) fail(`archive upload failed: ${upload.error ?? 'unknown'}`);
    process.stdout.write(`archive  ${BUCKET}/${day}/audit-${digest.slice(0, 12)}.jsonl (sha256 ${digest})\n`);
  }

  process.stdout.write(
    `wrote    ${auditResult.inserted} audit line(s), ${executionResult.inserted} execution(s), ` +
      `${feeLedgerResult.inserted} fee-ledger row(s), cursor seq ${last.seq}\n`,
  );
}

main().catch((err: unknown) => {
  // strict: the failure is written to stderr and the process exits 1
  // only channel an operator command has
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
