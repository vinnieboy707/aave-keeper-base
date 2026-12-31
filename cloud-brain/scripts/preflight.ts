// PURPOSE: Read-only preflight for the Honeycomb Cloud Brain.
/**
 * Read-only preflight for the Honeycomb Cloud Brain.
 *
 * Checks that Supabase table public.brain_memory exists and lists every
 * missing secret name. It makes one read-only GET and never writes, never
 * prints a value and never prints a key.
 *
 * Usage: npm run brain:preflight
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLOUDFLARE_ACC_ID_VAR, CLOUDFLARE_TOKEN_VAR, OPTIONAL_WORKER_SECRETS, redactSecrets, REQUIRED_WORKER_SECRETS } from '../src/deploy-check.js';
import { runPreflight } from '../src/preflight.js';

function secretValues(): string[] {
  return [
    process.env[CLOUDFLARE_TOKEN_VAR],
    process.env[CLOUDFLARE_ACC_ID_VAR],
    process.env.CLOUDFLARE_ACCESS_KEY_ID,
    process.env.CLOUDFLARE_SECRET_ACCESS_KEY,
    process.env.RELAY_KEEPER_TOKEN,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_KEY,
    process.env.SUPABASE_KEY,
    process.env.WATCH_SOURCE_URL,
    process.env.WATCH_ACCOUNTS,
    ...REQUIRED_WORKER_SECRETS.map((name) => process.env[name]),
    ...OPTIONAL_WORKER_SECRETS.map((name) => process.env[name]),
  ].filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && process.argv[1] !== ''
    ? import.meta.url === pathToFileURL(resolve(process.argv[1])).href
    : false;

if (isEntrypoint) {
  runPreflight(process.env)
    .then((result) => {
      const write = result.ok ? console.log : console.error;
      for (const line of result.lines) write(redactSecrets(line, secretValues()));
      process.exit(result.exitCode);
    })
    .catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(redactSecrets(`FAILED: preflight stopped: ${message}`, secretValues()));
      process.exit(1);
    });
}
