// PURPOSE: Operator script that runs api routes for aave-keeper-base.
/**
 * Print the API route table: each API as READY, OFF (key missing) or FAILED
 * with its last PT read time. It reads keys only from env by exact name through
 * src/api-routes.ts and never prints a key value.
 *
 *   npm run api:routes
 *   npm run api:routes -- --json
 *
 * A working key that is set and fails to answer makes the exit code 1. A
 * missing key is OFF (not an error), and a dead API is always FAILED with the
 * recorded live-test reason. Read-only: no sign, no send, no file write.
 */
import {
  collectApiStatuses,
  formatApiRouteTable,
  scrubKeyValues,
} from '../src/api-routes.js';
import { loadEnvLayers } from '../src/secrets.js';

async function main(): Promise<void> {
  loadEnvLayers();
  const json = process.argv.slice(2).includes('--json');
  const readAt = new Date();
  const rows = await collectApiStatuses(process.env, { now: () => new Date() });
  if (json) {
    const body = JSON.stringify({ readAtUtc: readAt.toISOString(), readAtPt: rows[0]?.readAtPt, apis: rows }, null, 2);
    console.log(scrubKeyValues(body, process.env));
  } else {
    console.log(formatApiRouteTable(rows, { env: process.env, now: readAt }));
  }
  if (rows.some((row) => row.working && row.status === 'FAILED')) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const first = error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
  console.error(`api routes FAILED: ${scrubKeyValues(first, process.env)}`);
  process.exitCode = 1;
});
