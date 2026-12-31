// PURPOSE: Redaction helpers for Cloud Brain output.
/**
 * Redaction helpers for Cloud Brain output.
 *
 * Rules:
 *  - Named secret env values (TOKEN, KEY, SECRET, PASSWORD, ...) are masked.
 *  - Any URL is reduced to its host only; userinfo, path, query and fragment
 *    never come out of this module.
 *  - Token-like host labels and common token shapes are masked.
 *  - Redaction is fail-closed: a malformed URL becomes [redacted-url], not raw.
 */
export type SecretSource = object | string[] | null | undefined;

const SECRET_NAME = /(^|_)(TOKEN|KEY|SECRET|PASSWORD|PASSWD|CREDENTIALS?|API)(_|$)/i;
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>`]+/gi;

/** Env names whose URL values carry credentials that upstream errors may echo bare. */
export const LINK_SECRET_ENV_NAMES = [
  'ETH_RPC_URL',
  'WATCH_SOURCE_URL',
  'NTFY_URL',
  'SUPABASE_URL',
  'ARB_ONE_RPC',
  'ARB_ONE_WSS',
  'SOL_RPC',
  'SOL_WSS',
  'CLOUDFLARE_S3_API_ENDPOINT',
] as const;

const TOKEN_PATTERNS = [
  'gh[pousr]_[A-Za-z0-9_]{20,}',
  'github_pat_[A-Za-z0-9_]{20,}',
  'AIza[0-9A-Za-z_-]{20,}',
  'sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}',
  'sb_(?:secret|publishable)_[A-Za-z0-9_-]{16,}',
  'eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}',
];

const CREDENTIAL_WORD = /(token|secret|password|passwd|apikey|api[-_]?key|access[-_]?key|private[-_]?key|auth|credential|bearer)/i;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Values of env entries whose names look like secrets. */
export function secretValues(env: object | null | undefined): string[] {
  const out: string[] = [];
  if (!env || typeof env !== 'object' || Array.isArray(env)) return out;
  for (const [name, value] of Object.entries(env as Record<string, unknown>)) {
    if (!SECRET_NAME.test(name) || typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length >= 4) out.push(trimmed);
  }
  return out;
}

/** Extract credential values from the named link env values so bare repeats are masked too. */
export function linkSecrets(env: object | null | undefined): string[] {
  const out: string[] = [];
  if (!env || typeof env !== 'object' || Array.isArray(env)) return out;
  for (const name of LINK_SECRET_ENV_NAMES) {
    const value = (env as Record<string, unknown>)[name];
    if (typeof value === 'string' && value.trim() !== '') out.push(...urlSecrets(value));
  }
  return out;
}

/** Extract credential-like values from any URL in text so bare repeats are masked too. */
export function urlSecrets(text: string): string[] {
  const out: string[] = [];
  const matches = text.match(URL_RE) ?? [];
  for (const raw of matches) {
    try {
      const u = new URL(raw);
      if (u.username.length >= 4) out.push(safeDecode(u.username));
      if (u.password.length >= 4) out.push(safeDecode(u.password));
      for (const value of u.searchParams.values()) {
        if (value.length >= 4) out.push(value);
      }
      if (u.hash.length > 1 && u.hash.slice(1).length >= 4) out.push(safeDecode(u.hash.slice(1)));
      for (const segment of u.pathname.split('/')) {
        if (segment.length >= 12 || (segment.length >= 4 && CREDENTIAL_WORD.test(segment))) {
          out.push(safeDecode(segment));
        }
      }
    } catch {
      // strict: malformed URL yields no extra secret values; the URL host is still redacted above
    }
  }
  return out;
}

function maskSecrets(text: string, secrets: Iterable<string>): string {
  let out = text;
  for (const secret of secrets) {
    const trimmed = secret.trim();
    if (trimmed.length < 4 || trimmed === '***') continue;
    if (out.includes(trimmed)) out = out.split(trimmed).join('***');
    const encoded = encodeURIComponent(trimmed);
    if (encoded !== trimmed && encoded.length >= 4 && out.includes(encoded)) {
      out = out.split(encoded).join('***');
    }
  }
  return out;
}

function maskKnownTokens(text: string): string {
  let out = text;
  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(new RegExp(pattern, 'g'), '***');
  }
  return out;
}

function tokenLikeLabel(label: string): boolean {
  if (label === '' || label === '***' || label.includes('***')) return false;
  if (CREDENTIAL_WORD.test(label)) return true;
  if (label.length >= 10 && /[0-9]/.test(label) && /[a-z]/i.test(label)) return true;
  if (label.length >= 20) return true;
  if (/^[0-9a-f]{12,}$/i.test(label)) return true;
  return false;
}

function redactHostWithSecrets(host: string, secrets: Iterable<string>): string {
  let out = maskKnownTokens(maskSecrets(host, secrets));
  out = out
    .split('.')
    .map((label) => {
      if (label.includes('***')) return label === '***' ? '***' : '***';
      return tokenLikeLabel(label) ? '***' : label;
    })
    .join('.');
  return out;
}

/** Keep the host only, with secret and token-like labels masked. */
export function redactHost(host: string, env?: SecretSource): string {
  const secrets = baseSecrets(env);
  return redactHostWithSecrets(host, secrets);
}

/** Parse a URL and return only its redacted host. Invalid input never echoes raw. */
export function hostOnly(raw: string, env?: SecretSource): string {
  const trimmed = String(raw ?? '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return 'invalid_url';
  try {
    const u = new URL(trimmed);
    const host = redactHost(u.host, env);
    return host === '' ? 'invalid_url' : host;
  } catch {
    return 'invalid_url';
  }
}

function baseSecrets(env: SecretSource): string[] {
  return Array.isArray(env) ? env : [...secretValues(env), ...linkSecrets(env)];
}

/** Scrub secrets and full URLs from arbitrary text. Never returns a full URL. */
export function redactText(input: unknown, env?: SecretSource): string {
  let out = input === null || input === undefined ? '' : String(input);
  const secrets = [...baseSecrets(env), ...urlSecrets(out)];

  out = out.replace(URL_RE, (match) => {
    try {
      const u = new URL(match);
      const host = redactHostWithSecrets(u.host, secrets);
      return host === '' ? '[redacted-url]' : host;
    } catch {
      return '[redacted-url]';
    }
  });

  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi, '$1 ***');
  out = out.replace(
    /\b([A-Za-z0-9_-]*(?:api[_-]?key|access[_-]?token|token|secret|password|passwd|authorization|key))\b(\s*[:=]\s*)(["']?)[^\s"',;&}]+/gi,
    '$1$2$3***',
  );
  out = maskKnownTokens(out);
  out = maskSecrets(out, secrets);
  return out;
}

/** Recursively redact strings in a JSON-like value. */
export function redactValue<T>(value: T, env?: SecretSource): T {
  if (typeof value === 'string') return redactText(value, env) as T;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, env)) as T;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(obj)) {
      out[key] = redactValue(entry, env);
    }
    return out as T;
  }
  return value;
}
