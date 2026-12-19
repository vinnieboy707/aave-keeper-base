/**
 * Pure checks for the checked Cloud Brain deploy.
 *
 * Never returns or prints a secret value. Refusals name the missing variables
 * only.
 */

export const CLOUDFLARE_TOKEN_VAR = 'CLOUDFLARE_TOKEN';

/** Worker secrets that must exist either in env or on the deployed Worker. */
export const REQUIRED_WORKER_SECRETS = [
  'BRAIN_TOKEN',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

export const WATCH_SOURCE_VARS = ['WATCH_SOURCE_URL', 'WATCH_ACCOUNTS'] as const;

export interface DeployCheckInput {
  token?: string;
  env: Record<string, string | undefined>;
  /** Secret names already set on the Worker in Cloudflare. */
  remoteSecrets: string[];
}

export interface DeployCheckResult {
  ok: boolean;
  missingToken: boolean;
  /** Required secrets missing both in env and on the Worker. */
  missingSecrets: string[];
  /** True when neither WATCH_SOURCE_URL nor WATCH_ACCOUNTS is set. */
  missingWatchSource: boolean;
  /** Secret names present in env that the CLI will upload before deploy. */
  uploadNames: string[];
  /** Refusal lines; each starts with REFUSED and contains no values. */
  refusals: string[];
}

function nonEmpty(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

export function checkDeployInputs(input: DeployCheckInput): DeployCheckResult {
  const refusals: string[] = [];
  const missingToken = !nonEmpty(input.token);
  if (missingToken) {
    refusals.push(
      'REFUSED: CLOUDFLARE_TOKEN is not set in this project. Save it in Settings -> Project settings -> Secrets, then run the deploy again.',
    );
  }

  const remote = new Set(input.remoteSecrets);
  const missingSecrets: string[] = [];
  const uploadNames: string[] = [];
  for (const name of REQUIRED_WORKER_SECRETS) {
    const inEnv = nonEmpty(input.env[name]);
    if (inEnv) uploadNames.push(name);
    if (!inEnv && !remote.has(name)) missingSecrets.push(name);
  }
  if (missingSecrets.length > 0) {
    refusals.push(
      `REFUSED: required Worker secrets are missing: ${missingSecrets.join(', ')}. Add them in Cloudflare (wrangler secret put) or save them as project secrets. Values are never printed.`,
    );
  }

  const watchSourceNames = WATCH_SOURCE_VARS.filter((name) => nonEmpty(input.env[name]));
  for (const name of watchSourceNames) uploadNames.push(name);
  const missingWatchSource = watchSourceNames.length === 0 && !WATCH_SOURCE_VARS.some((name) => remote.has(name));
  if (missingWatchSource) {
    refusals.push('REFUSED: watch source is not set: set WATCH_SOURCE_URL or WATCH_ACCOUNTS. Values are never printed.');
  }

  return { ok: refusals.length === 0, missingToken, missingSecrets, missingWatchSource, uploadNames, refusals };
}

export interface CloudflareAccountsResponse {
  success?: boolean;
  errors?: Array<{ message?: string }>;
  result?: Array<{ id?: string; name?: string }>;
}

/** Pick the single account id from a Cloudflare /accounts response. */
export function pickAccountId(body: CloudflareAccountsResponse): string | null {
  if (!body.success) return null;
  const accounts = body.result ?? [];
  const ids = accounts.map((a) => a.id).filter((id): id is string => typeof id === 'string' && id !== '');
  return ids.length === 1 ? ids[0] : null;
}

/** Replace every secret value in text with *** before anything is printed. */
export function redactSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const secret of secrets) {
    if (typeof secret !== 'string') continue;
    const trimmed = secret.trim();
    if (trimmed.length < 4) continue;
    out = out.split(trimmed).join('***');
  }
  return out;
}
