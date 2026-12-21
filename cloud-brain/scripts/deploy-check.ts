/**
 * Pre-deploy check for the Honeycomb Cloud Brain.
 *
 * Refuses loudly with exit 1 and one REFUSED line naming each unset variable:
 * CLOUDFLARE_TOKEN, GEMINI_API_KEY, BRAIN_TOKEN, GITHUB_TOKEN,
 * SUPABASE_SERVICE_ROLE_KEY, and the watch source (WATCH_SOURCE_URL or
 * WATCH_ACCOUNTS). It never prints a value, only names. No network call is made.
 *
 * Usage: node --import tsx cloud-brain/scripts/deploy-check.ts
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkDeployInputs, cloudflareTokenFromEnv, cloudflareTokenShapeRefusal } from '../src/deploy-check.js';

export interface DeployCheckOutput {
  ok: boolean;
  exitCode: number;
  missingNames: string[];
  malformedToken: boolean;
  watchSourceMissing: boolean;
  lines: string[];
}

/** Check the deploy environment. Output lines contain names only, never values. */
export function runDeployCheck(env: Record<string, string | undefined>): DeployCheckOutput {
  const result = checkDeployInputs({ token: cloudflareTokenFromEnv(env).token, env, remoteSecrets: [] });
  const missingNames: string[] = [];
  const lines: string[] = [];

  if (result.missingToken) {
    missingNames.push('CLOUDFLARE_TOKEN');
    lines.push('REFUSED: CLOUDFLARE_TOKEN is not set (accepted names: CLOUDFLARE_API_TOKEN or CLOUDFLARE_TOKEN).');
  } else if (result.malformedToken) {
    lines.push(cloudflareTokenShapeRefusal());
  }
  for (const name of result.missingSecrets) {
    missingNames.push(name);
    lines.push(`REFUSED: ${name} is not set.`);
  }
  if (result.missingWatchSource) {
    lines.push('REFUSED: watch source is not set: set WATCH_SOURCE_URL or WATCH_ACCOUNTS.');
  }

  if (lines.length === 0) {
    return {
      ok: true,
      exitCode: 0,
      missingNames: [],
      malformedToken: false,
      watchSourceMissing: false,
      lines: [
        'DEPLOY CHECK OK: CLOUDFLARE_TOKEN, GEMINI_API_KEY, BRAIN_TOKEN, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY and watch source are set. No value was printed.',
      ],
    };
  }

  lines.push('REFUSED: deploy stopped before any network call. Fix the refused lines above in project secrets, then run npm run brain:deploy again.');
  return {
    ok: false,
    exitCode: 1,
    missingNames,
    malformedToken: result.malformedToken,
    watchSourceMissing: result.missingWatchSource,
    lines,
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && process.argv[1] !== ''
    ? import.meta.url === pathToFileURL(resolve(process.argv[1])).href
    : false;

if (isEntrypoint) {
  const check = runDeployCheck(process.env);
  const write = check.ok ? console.log : console.error;
  for (const line of check.lines) write(line);
  process.exit(check.exitCode);
}
