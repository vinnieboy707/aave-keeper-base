/**
 * Pure checks for the checked Cloud Brain deploy.
 *
 * Never returns or prints a secret value. Refusals name the missing variables
 * only.
 */

export const CLOUDFLARE_TOKEN_VAR = 'CLOUDFLARE_TOKEN';
/** Chenzo's exact names are primary; the legacy names stay fallbacks. */
export const CLOUDFLARE_TOKEN_PRIMARY = 'CLOUDFLARE_API_TOKEN';
export const CLOUDFLARE_TOKEN_NAMES = [CLOUDFLARE_TOKEN_PRIMARY, CLOUDFLARE_TOKEN_VAR] as const;
export const CLOUDFLARE_ACCOUNT_NAMES = ['CLOUDFLARE_ACC_ID', 'CLOUDFLARE_ACCOUNT_ID'] as const;
export const SUPABASE_KEY_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
] as const;
const REQUIRED_ALIASES: Record<string, readonly string[]> = {
  SUPABASE_SERVICE_ROLE_KEY: SUPABASE_KEY_NAMES,
};

/** First non-empty Cloudflare token in accepted-name order. Never returns a value in an error. */
export function cloudflareTokenFromEnv(env: Record<string, string | undefined>): { token: string; name: string | undefined } {
  for (const name of CLOUDFLARE_TOKEN_NAMES) {
    const value = env[name];
    if (typeof value === 'string' && value.trim() !== '') return { token: value.trim(), name };
  }
  return { token: '', name: undefined };
}

/** First non-empty Cloudflare account id in accepted-name order. */
export function cloudflareAccountFromEnv(env: Record<string, string | undefined>): { value: string; name: string | undefined } {
  for (const name of CLOUDFLARE_ACCOUNT_NAMES) {
    const value = env[name];
    if (typeof value === 'string' && value.trim() !== '') return { value: value.trim(), name };
  }
  return { value: '', name: undefined };
}

/** Offline shape guard for the Cloudflare API token. */
export const CLOUDFLARE_TOKEN_SHAPE_GUARD = 'cloudflare-api-token-shape';

/** Human-readable rule used by the shape guard. */
export const CLOUDFLARE_TOKEN_SHAPE_RULE =
  'expected 40 alphanumeric characters, or cfut_ or cfat_ followed by 40 alphanumeric characters and 8 hex characters';

/** Legacy 40-character tokens and scannable cfut_/cfat_ tokens with an 8-hex checksum. */
const CLOUDFLARE_TOKEN_SHAPE = /^(?:[A-Za-z0-9]{40}|cf(?:ut|at)_[A-Za-z0-9]{40}[0-9a-fA-F]{8})$/;

/** Refusal line for a malformed token. It names the guard and never contains the token. */
export function cloudflareTokenShapeRefusal(): string {
  return `REFUSED: CLOUDFLARE_TOKEN fails guard ${CLOUDFLARE_TOKEN_SHAPE_GUARD} (${CLOUDFLARE_TOKEN_SHAPE_RULE}). Accepted names: CLOUDFLARE_API_TOKEN or CLOUDFLARE_TOKEN. No value was printed.`;
}

/** True when a token has the offline shape of a Cloudflare API token. */
export function isCloudflareTokenShape(token: string | undefined): boolean {
  return typeof token === 'string' && CLOUDFLARE_TOKEN_SHAPE.test(token.trim());
}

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
  /** True when CLOUDFLARE_TOKEN is set but fails the offline shape guard. */
  malformedToken: boolean;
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
  const malformedToken = !missingToken && !isCloudflareTokenShape(input.token);
  if (missingToken) {
    refusals.push(
      'REFUSED: CLOUDFLARE_TOKEN is not set in this project (accepted names: CLOUDFLARE_API_TOKEN or CLOUDFLARE_TOKEN). Save it in Settings -> Project settings -> Secrets, then run the deploy again.',
    );
  } else if (malformedToken) {
    refusals.push(cloudflareTokenShapeRefusal());
  }

  const remote = new Set(input.remoteSecrets);
  const missingSecrets: string[] = [];
  const uploadNames: string[] = [];
  for (const name of REQUIRED_WORKER_SECRETS) {
    const accepted = REQUIRED_ALIASES[name] ?? [name];
    const presentName = accepted.find((candidate) => nonEmpty(input.env[candidate]));
    if (presentName !== undefined) uploadNames.push(presentName);
    if (presentName === undefined && !accepted.some((candidate) => remote.has(candidate))) missingSecrets.push(name);
  }
  if (missingSecrets.length > 0) {
    const listed = missingSecrets
      .map((name) => (name === 'SUPABASE_SERVICE_ROLE_KEY' ? 'SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY)' : name))
      .join(', ');
    refusals.push(
      `REFUSED: required Worker secrets are missing: ${listed}. Add them in Cloudflare (wrangler secret put) or save them as project secrets. Values are never printed.`,
    );
  }

  const watchSourceNames = WATCH_SOURCE_VARS.filter((name) => nonEmpty(input.env[name]));
  for (const name of watchSourceNames) uploadNames.push(name);
  const missingWatchSource = watchSourceNames.length === 0 && !WATCH_SOURCE_VARS.some((name) => remote.has(name));
  if (missingWatchSource) {
    refusals.push('REFUSED: watch source is not set: set WATCH_SOURCE_URL or WATCH_ACCOUNTS. Values are never printed.');
  }

  return { ok: refusals.length === 0, missingToken, malformedToken, missingSecrets, missingWatchSource, uploadNames, refusals };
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
