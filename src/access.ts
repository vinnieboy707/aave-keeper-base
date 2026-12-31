// PURPOSE: Device-only access policy for the read-only dashboard.
/**
 * Device-only access policy for the read-only dashboard.
 *
 * The dashboard is how the measurement is watched; it must never be how the
 * measurement is reached from the internet. Three rules, enforced here so the
 * server cannot forget them:
 *
 *   1. **A token is required.** `DASH_TOKEN` holds one or more device tokens,
 *      each at least 32 characters. The server refuses to start without one, so
 *      there is no accidental open dashboard.
 *   2. **Only a private bind address.** The listener may bind loopback, an RFC
 *      1918 address, a Tailscale/CGNAT address (100.64.0.0/10) or an IPv6 ULA.
 *      A public address needs the explicit `DASH_ALLOW_PUBLIC=true` override.
 *   3. **Compare, never log.** Tokens are compared as SHA-256 digests with
 *      `timingSafeEqual`; the token itself is never written to a log or a page.
 *
 * No filesystem access, no server: this module is pure and testable.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const ACCESS = {
  /** Short enough to be guessable: refuse at start rather than at first login. */
  minTokenLength: 32,
  /** One entry per device; more than this is a rotation mistake, not a setup. */
  maxTokens: 8,
  /** How long a signed-in device stays signed in. */
  sessionTtlMs: 12 * 3_600_000,
  /** Failed logins per IP inside the window before the IP is refused. */
  maxAttempts: 5,
  attemptWindowMs: 60_000,
  /** 256 bits of session id. */
  sessionBytes: 32,
} as const;

export type TokenParse = { ok: true; tokens: string[] } | { ok: false; reason: string };

/**
 * Parse `DASH_TOKEN` into device tokens.
 *
 * A comma-separated list lets one device be revoked without re-enrolling the
 * others: remove its entry and restart. Duplicates and placeholders are refused
 * because both look like a token and neither is one.
 */
export function parseDeviceTokens(raw: string | undefined): TokenParse {
  const tokens = (raw ?? '')
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token !== '');
  if (tokens.length === 0) return { ok: false, reason: 'DASH_TOKEN is not set' };
  if (tokens.length > ACCESS.maxTokens) {
    return { ok: false, reason: `DASH_TOKEN lists more than ${ACCESS.maxTokens} devices` };
  }
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.length < ACCESS.minTokenLength) {
      return { ok: false, reason: `every DASH_TOKEN entry must be at least ${ACCESS.minTokenLength} characters` };
    }
    if (/^<.*>$/.test(token) || /^(changeme|token|secret|password|dash)$/i.test(token)) {
      return { ok: false, reason: 'DASH_TOKEN still holds a placeholder' };
    }
    const fingerprint = digest(token).toString('hex');
    if (seen.has(fingerprint)) return { ok: false, reason: 'DASH_TOKEN repeats the same token' };
    seen.add(fingerprint);
  }
  return { ok: true, tokens };
}

export function digest(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/**
 * Constant-time membership test across every device digest.
 *
 * Every digest is compared, so timing does not reveal which device matched or
 * how many are configured.
 */
export function tokenMatches(presented: string, digests: readonly Buffer[]): boolean {
  const candidate = digest(presented);
  let matched = false;
  for (const device of digests) {
    if (device.length === candidate.length && timingSafeEqual(device, candidate)) matched = true;
  }
  return matched;
}

export function newSessionId(): string {
  return randomBytes(ACCESS.sessionBytes).toString('hex');
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (header === undefined) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name !== '' && !out.has(name)) out.set(name, value);
  }
  return out;
}

/**
 * Bind addresses that are only reachable from this host or a private network.
 *
 * 100.64.0.0/10 is the shared address space Tailscale and WireGuard overlays use;
 * accepting it is what makes "bind to the tailnet, nothing else" possible.
 */
export function isPrivateBindHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  if (value === 'localhost' || value === '::1' || value === '127.0.0.1') return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (v4 !== null) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 127 || a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(value) || /^fe[89ab][0-9a-f]:/.test(value)) return true;
  return false;
}

/** A `Set-Cookie` value that browsers will not expose to scripts. */
export function sessionCookie(name: string, id: string, options: { secure: boolean }): string {
  const parts = [
    `${name}=${id}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${Math.floor(ACCESS.sessionTtlMs / 1_000)}`,
  ];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearedCookie(name: string, options: { secure: boolean }): string {
  const parts = [`${name}=`, 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=0'];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Failed-login throttle, keyed by client address.
 *
 * In-memory on purpose: a restart is a valid reset, and persisting it would let
 * a lockout survive the operator fixing the problem.
 */
export class AttemptLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Records an attempt and says whether this address may still try. */
  allow(key: string): boolean {
    const at = this.now();
    const entry = this.hits.get(key);
    if (entry === undefined || at >= entry.resetAt) {
      this.hits.set(key, { count: 1, resetAt: at + ACCESS.attemptWindowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= ACCESS.maxAttempts;
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  size(): number {
    return this.hits.size;
  }
}
