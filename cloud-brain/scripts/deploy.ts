// PURPOSE: Checked deploy for the Honeycomb Cloud Brain.
/**
 * Checked deploy for the Honeycomb Cloud Brain.
 *
 * Refuses loudly when CLOUDFLARE_API_TOKEN or a required Worker secret is missing.
 * Never prints a key: secret values go to wrangler on stdin and every output
 * line is scrubbed before it is shown.
 *
 * Usage: npm run brain:deploy
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { CLOUDFLARE_ACC_ID_VAR, CLOUDFLARE_TOKEN_VAR, checkDeployInputs, OPTIONAL_WORKER_SECRETS, pickAccountId, redactSecrets, REQUIRED_WORKER_SECRETS, WATCH_SOURCE_VARS } from '../src/deploy-check.js';
import { linkSecrets } from '../src/redact.js';

const WORKER_NAME = 'honeycomb-cloud-brain';
const CONFIG = 'cloud-brain/wrangler.toml';
const EXPECTED_URL = `https://${WORKER_NAME}.chronos707.workers.dev`;
const API = 'https://api.cloudflare.com/client/v4';

function secretValues(): string[] {
  return [
    process.env[CLOUDFLARE_TOKEN_VAR],
    process.env.CLOUDFLARE_ACCESS_KEY_ID,
    process.env.CLOUDFLARE_SECRET_ACCESS_KEY,
    process.env.RELAY_KEEPER_TOKEN,
    ...REQUIRED_WORKER_SECRETS.map((name) => process.env[name]),
    ...OPTIONAL_WORKER_SECRETS.map((name) => process.env[name]),
    process.env.OPENROUTER_API_KEY,
    ...linkSecrets(process.env),
  ].filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

function say(text: string): void {
  console.log(redactSecrets(text, secretValues()));
}

function fail(lines: string[]): never {
  for (const line of lines) console.error(redactSecrets(line, secretValues()));
  process.exit(1);
}

async function cfFetch(token: string, path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function remoteSecrets(token: string, accountId: string): Promise<{ status: number; names: string[]; error?: string }> {
  const res = await cfFetch(token, `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/secrets`);
  const body = res.body as { success?: boolean; result?: Array<{ name?: string }>; errors?: Array<{ message?: string }> } | null;
  if (res.status === 404) return { status: 404, names: [] }; // worker not deployed yet
  if (res.status < 200 || res.status >= 300 || !body || body.success === false) {
    const msg = body?.errors?.map((e) => e.message ?? '').join('; ') || `HTTP ${res.status}`;
    return { status: res.status, names: [], error: msg };
  }
  return { status: res.status, names: (body.result ?? []).map((s) => String(s.name ?? '')).filter(Boolean) };
}

function wranglerEnv(token: string, accountId: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACC_ID: accountId,
    WRANGLER_SEND_METRICS: 'false',
  };
}

async function main(): Promise<void> {
  const token = process.env[CLOUDFLARE_TOKEN_VAR]?.trim() ?? '';

  // Step 1: refuse before any network call when the deploy token is missing or malformed.
  const first = checkDeployInputs({ token, env: process.env, remoteSecrets: [] });
  if (first.missingToken || first.malformedToken) {
    fail(first.refusals.filter((line) => line.includes(CLOUDFLARE_TOKEN_VAR)));
  }

  // Step 2: resolve account id.
  let accountId = process.env[CLOUDFLARE_ACC_ID_VAR]?.trim() ?? '';
  if (accountId === '') {
    const accounts = await cfFetch(token, '/accounts');
    const body = accounts.body as Parameters<typeof pickAccountId>[0] | null;
    const picked = body ? pickAccountId(body) : null;
    if (!picked) {
      const msg = body?.errors?.map((e) => e.message ?? '').join('; ') || `HTTP ${accounts.status}`;
      fail([`REFUSED: cannot resolve one Cloudflare account from CLOUDFLARE_API_TOKEN (${msg}). Set CLOUDFLARE_ACC_ID if the token covers several accounts.`]);
    }
    accountId = picked;
  }

  // Step 3: read the Worker's existing secret names (never values).
  const remote = await remoteSecrets(token, accountId);
  if (remote.error) fail([`REFUSED: cannot list Worker secrets for ${WORKER_NAME} (${remote.error}).`]);

  // Step 4: refuse loudly if any required Worker secret is missing everywhere.
  const check = checkDeployInputs({ token, env: process.env, remoteSecrets: remote.names });
  if (!check.ok) fail(check.refusals);

  // Step 5: upload any secrets supplied in the project environment via stdin.
  // Values are never written to disk and never printed.
  if (check.uploadNames.length > 0) {
    const payload: Record<string, string> = {};
    for (const name of check.uploadNames) payload[name] = String(process.env[name]);
    const put = spawnSync('npx', ['--yes', 'wrangler@4', 'secret', 'bulk', '--config', CONFIG], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: wranglerEnv(token, accountId),
      timeout: 180_000,
    });
    if (put.status !== 0) {
      fail([`REFUSED: uploading Worker secrets failed (exit ${put.status}).`, (put.stderr ?? '').slice(0, 2000), (put.stdout ?? '').slice(0, 2000)]);
    }
    say(`Secrets uploaded (names only): ${check.uploadNames.join(', ')}`);
  }

  // Step 6: deploy the Worker.
  const deploy = spawnSync('npx', ['--yes', 'wrangler@4', 'deploy', '--config', CONFIG], {
    encoding: 'utf8',
    env: wranglerEnv(token, accountId),
    timeout: 240_000,
  });
  if (deploy.status !== 0) {
    fail([`REFUSED: wrangler deploy failed (exit ${deploy.status}).`, (deploy.stderr ?? '').slice(0, 3000), (deploy.stdout ?? '').slice(0, 3000)]);
  }
  say((deploy.stdout ?? '').trim());

  // Step 7: verify every required secret name exists on the deployed Worker.
  const after = await remoteSecrets(token, accountId);
  if (after.error) fail([`REFUSED: deploy finished but the secret check failed (${after.error}).`]);
  const missing = REQUIRED_WORKER_SECRETS.filter((name) => !after.names.includes(name));
  if (missing.length > 0) {
    fail([`REFUSED: deployed Worker is missing required secrets: ${missing.join(', ')}.`]);
  }
  const missingWatch = WATCH_SOURCE_VARS.every((name) => !after.names.includes(name));
  if (missingWatch) {
    fail([`REFUSED: deployed Worker has no watch source secret: set ${WATCH_SOURCE_VARS.join(' or ')}.`]);
  }

  // Step 8: check the live status endpoint (public, no key needed).
  let url = EXPECTED_URL;
  const match = /https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/.exec(deploy.stdout ?? '');
  if (match) url = match[0];
  try {
    const res = await fetch(`${url}/api/status`);
    say(`Deployed ${WORKER_NAME}. URL: ${url}. Status page check: HTTP ${res.status}.`);
    if (!res.ok) fail([`REFUSED: deploy reported success but ${url}/api/status returned HTTP ${res.status}.`]);
  } catch (err) {
    fail([`REFUSED: deploy reported success but ${url}/api/status could not be read: ${err instanceof Error ? err.message : String(err)}`]);
  }
  say(`Secret names verified on Worker: ${REQUIRED_WORKER_SECRETS.join(', ')}; watch source is set.`);
  say('Deploy OK. No key was printed.');
}

if (!existsSync(CONFIG)) fail([`REFUSED: ${CONFIG} not found. Run from the repository root.`]);

main().catch((err) => {
  fail([`REFUSED: deploy stopped: ${err instanceof Error ? err.message : String(err)}`]);
});
