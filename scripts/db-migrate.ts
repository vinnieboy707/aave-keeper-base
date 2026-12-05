/**
 * Applies db/schema.sql to DATABASE_URL.
 *
 *   npm run db:migrate              prints the target and signs nothing (dry run)
 *   npm run db:migrate -- --confirm applies the schema in one transaction
 *
 * The schema is idempotent (`create ... if not exists`), so running it twice is
 * a no-op rather than an error. It creates only the `keeper` schema and its
 * tables; nothing else in the database is touched.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { loadDotEnv } from '../src/config.js';

const { Client } = pg;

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

async function main(): Promise<void> {
  loadDotEnv();
  const url = process.env.DATABASE_URL?.trim();
  if (url === undefined || url === '') {
    throw new Error('DATABASE_URL is not set; see .env.example (Records mirror) or Settings -> Project settings -> Secrets');
  }

  const body = readFileSync('db/schema.sql', 'utf8');
  const statements = body
    .split('\n')
    .filter((line) => /^\s*(create|alter|comment|do|revoke)\b/i.test(line)).length;
  const confirm = process.argv.includes('--confirm');

  console.log(`db:migrate target : ${target(url)}`);
  console.log(`db:migrate schema : db/schema.sql (${statements} top-level statement(s), idempotent)`);
  if (!confirm) {
    console.log('dry run: nothing was applied. Re-run with `npm run db:migrate -- --confirm`.');
    return;
  }

  const client = new Client({ connectionString: url, ssl: ssl() });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(body);
    const check = await client.query(
      "select count(*)::int as tables from information_schema.tables where table_schema = 'keeper'",
    );
    const tables = Number(check.rows[0]?.tables ?? 0);
    if (tables !== 4) throw new Error(`expected 4 keeper tables after the migration, found ${tables}`);
    await client.query('commit');
    console.log(`db:migrate applied: keeper schema with ${tables} tables`);
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error('db:migrate refused:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
