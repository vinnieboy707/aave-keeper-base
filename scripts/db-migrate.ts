// PURPOSE: Operator script that runs db migrate for aave-keeper-base.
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
import { databaseSsl, databaseTarget, databaseUrl } from '../src/dburl.js';

const { Client } = pg;

const TABLES = 7;

async function main(): Promise<void> {
  loadDotEnv();
  const url = databaseUrl();

  const body = readFileSync('db/schema.sql', 'utf8');
  const statements = body
    .split('\n')
    .filter((line) => /^\s*(create|alter|comment|do|revoke)\b/i.test(line)).length;
  const confirm = process.argv.includes('--confirm');

  console.log(`db:migrate target : ${databaseTarget(url)}`);
  console.log(`db:migrate schema : db/schema.sql (${statements} top-level statement(s), idempotent)`);
  if (!confirm) {
    console.log('dry run: nothing was applied. Re-run with `npm run db:migrate -- --confirm`.');
    return;
  }

  const client = new Client({ connectionString: url, ssl: databaseSsl() });
  await client.connect();
  const rollbackBestEffort = async (): Promise<void> => {
    // strict: a rollback failure is best effort; the migration error is rethrown by the caller
    await client.query('rollback').catch(() => undefined);
  };
  try {
    await client.query('begin');
    await client.query(body);
    const check = await client.query(
      "select count(*)::int as tables from information_schema.tables where table_schema = 'keeper' and table_type = 'BASE TABLE'",
    );
    const tables = Number(check.rows[0]?.tables ?? 0);
    if (tables !== TABLES) throw new Error(`expected ${TABLES} keeper tables after the migration, found ${tables}`);
    await client.query('commit');
    console.log(`db:migrate applied: keeper schema with ${tables} tables`);
  } catch (err) {
    await rollbackBestEffort();
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error('db:migrate refused:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
