/**
 * Copies the hash-chained audit log into the Postgres mirror.
 *
 *   npm run db:check                 read-only: verify the chain and print the plan
 *   npm run db:sync                  mirror the lines the database does not have
 *   npm run db:sync -- --archive     also store a byte-exact copy of the file
 *
 * The order is deliberate: the whole chain is verified first, then the remote
 * cursor is compared with the local file, then everything is written in one
 * transaction. A local chain that is broken, truncated or divergent from the
 * mirror is a refusal, never a partial copy.
 *
 * This never runs as part of the keeper. A database outage cannot stop a
 * liquidation; a mirror that is behind is visible in `db:check`.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { loadDotEnv } from '../src/config.js';
import {
  ARCHIVE_INSERT,
  AUDIT_INSERT,
  CURSOR_UPSERT,
  EXECUTION_INSERT,
  archiveDigest,
  auditRows,
  checkCursor,
  checkExisting,
  chunk,
  executionRows,
  pending,
  type AuditRow,
  type Cursor,
} from '../src/db.js';
import { verifyAuditChain } from '../src/policy.js';
import { parseExecutions } from '../src/records.js';

const { Client } = pg;
const BATCH = 500;

interface CursorRow {
  last_seq: string;
  last_hash: string;
}

function target(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must be a postgres:// or postgresql:// connection string');
  }
  return `${parsed.hostname}${parsed.port === '' ? '' : `:${parsed.port}`}${parsed.pathname}`;
}

function ssl(): false | { rejectUnauthorized: boolean } {
  const mode = (process.env.DATABASE_SSL ?? 'verify').trim().toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  if (mode === 'verify') return { rejectUnauthorized: true };
  throw new Error(`DATABASE_SSL must be verify, no-verify or disable, got "${mode}"`);
}

function timeout(): number {
  const raw = Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS ?? 30_000);
  if (!Number.isFinite(raw) || raw < 1_000 || raw > 600_000) {
    throw new Error('DATABASE_STATEMENT_TIMEOUT_MS must be between 1000 and 600000');
  }
  return Math.floor(raw);
}

async function main(): Promise<void> {
  loadDotEnv();
  const url = process.env.DATABASE_URL?.trim();
  if (url === undefined || url === '') {
    throw new Error('DATABASE_URL is not set; see .env.example (Records mirror) or Settings -> Project settings -> Secrets');
  }
  const auditPath = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
  const dryRun = process.argv.includes('--dry-run');
  const archive = process.argv.includes('--archive');

  const chain = verifyAuditChain(auditPath);
  if (!chain.ok) {
    throw new Error(`the audit chain does not verify (line ${chain.lines}: ${chain.reason ?? 'unknown'}); refusing to mirror a broken chain`);
  }

  const body = readFileSync(auditPath);
  const lines = body.toString('utf8').split('\n');
  const rows = auditRows(lines);
  if (rows.length === 0) throw new Error(`${auditPath} contains no audit lines; there is nothing to mirror`);
  const executions = executionRows(parseExecutions(lines).records);

  const client = new Client({ connectionString: url, ssl: ssl(), statement_timeout: timeout() });
  await client.connect();
  try {
    const schema = await client.query("select 1 from information_schema.schemata where schema_name = 'keeper'");
    if (schema.rows.length === 0) {
      throw new Error('the keeper schema is missing; run `npm run db:migrate -- --confirm` first');
    }

    const cursorResult = await client.query('select last_seq, last_hash from keeper.ingest_cursor where id = 1');
    const cursorRow = cursorResult.rows[0] as CursorRow | undefined;
    const cursor: Cursor | undefined =
      cursorRow === undefined ? undefined : { lastSeq: Number(cursorRow.last_seq), lastHash: cursorRow.last_hash };
    if (cursor !== undefined) checkCursor(rows, cursor);

    const todo = pending(rows, cursor);
    if (todo.length > 0) {
      const existing = await client.query('select seq, hash from keeper.audit_lines where seq = any($1::bigint[])', [
        todo.map((row) => row.seq),
      ]);
      checkExisting(
        (existing.rows as { seq: string; hash: string }[]).map((row) => ({ seq: Number(row.seq), hash: row.hash })),
        rows,
      );
    }

    console.log(`db:sync target  : ${target(url)}`);
    console.log(`db:sync chain   : ${auditPath}, ${rows.length} line(s), verified`);
    console.log(`db:sync plan    : ${todo.length} new line(s), ${executions.length} execution row(s), ${cursor === undefined ? 'fresh mirror' : `cursor seq ${cursor.lastSeq}`}`);
    if (archive) console.log(`db:sync archive : ${archiveDigest(body).slice(0, 16)}… (${body.byteLength} bytes)`);

    if (dryRun) {
      console.log('dry run: nothing was written.');
      return;
    }

    await client.query('begin');
    try {
      for (const batch of chunk(todo, BATCH)) await client.query(AUDIT_INSERT, [JSON.stringify(batch)]);
      for (const batch of chunk(executions, BATCH)) await client.query(EXECUTION_INSERT, [JSON.stringify(batch)]);

      const last = rows[rows.length - 1] as AuditRow;
      await client.query(CURSOR_UPSERT, [last.seq, last.hash]);

      if (archive) {
        const first = rows[0] as AuditRow;
        await client.query(ARCHIVE_INSERT, [
          first.seq,
          last.seq,
          rows.length,
          archiveDigest(body),
          body,
        ]);
      }

      // A mirror that reports success must actually hold every line. Counting
      // inside the transaction makes a short write a rollback, not a bad report.
      const count = await client.query('select count(*)::text as n from keeper.audit_lines');
      const mirrored = Number((count.rows[0] as { n: string }).n);
      if (mirrored !== rows.length) {
        throw new Error(`the mirror holds ${mirrored} line(s) but the local chain has ${rows.length}; rolling back`);
      }
      await client.query('commit');
      console.log(`db:sync done    : ${mirrored} line(s) mirrored, ${executions.length} execution row(s), cursor seq ${last.seq}`);
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error('db:sync refused:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
