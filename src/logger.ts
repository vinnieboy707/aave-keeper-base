import { dualTime } from './clock.js';

type Level = 'debug' | 'info' | 'warn' | 'error';

/**
 * Removes credential-shaped text from anything about to be written.
 *
 * A viem `HttpRequestError` carries the full request URL in its message, and a
 * paid RPC endpoint carries its key in that URL. Once `RPC_URL` holds a keyed
 * endpoint, printing an unsplit error message would write the key to the log and
 * to the chained audit file. Redaction happens at the point of output so a caller
 * does not have to remember.
 */
const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/([?&](?:api[-_]?key|apikey|key|token|secret)=)[^&\s"']+/gi, '$1***'],
  [/\/(v2|v3)\/[A-Za-z0-9_-]{16,}/g, '/$1/***'],
  [/\/bot[0-9]+:[A-Za-z0-9_-]+/g, '/bot***'],
  [/(\/api\/webhooks\/[0-9]+\/)[A-Za-z0-9_-]+/g, '$1***'],
  [/(https?:\/\/[^\s/]+)\/[A-Za-z0-9_-]{32,}/g, '$1/***'],
  // QuickNode carries its token in the first path segment and the token may be
  // shorter than the generic rule above, and Ankr puts it one segment deeper.
  // Both are named rather than generalising to "any long segment", which would
  // redact a transaction hash in a block-explorer link the audit trail needs.
  [/https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.quiknode\.pro\/[A-Za-z0-9_-]+\/?/gi, 'https://*.quiknode.pro/***'],
  [/https?:\/\/rpc\.ankr\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_-]+/gi, 'https://rpc.ankr.com/***/***'],
];

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text);
}

let debugEnabled = false;

export function setDebug(enabled: boolean): void {
  debugEnabled = enabled;
}

/**
 * Serializes log metadata without ever throwing.
 *
 * This sits on the send path, so a circular reference or a bigint (both common
 * in RPC data: viem returns bigints everywhere) must not turn a logged trade into
 * a crashed one. Bigints render as `<value>n` the way the console shows them; a
 * value JSON cannot describe at all degrades to a fixed marker rather than an
 * exception.
 */
function metaSuffix(meta?: Record<string, unknown>): string {
  if (meta === undefined) return '';
  let body: string;
  try {
    body = JSON.stringify(meta, (_key, value: unknown) => (typeof value === 'bigint' ? `${value.toString()}n` : value));
  // strict: serialisation fallback: the line is still written
  } catch {
    body = '"unserializable"';
  }
  if (body === '{}') return '';
  return ` ${redactSecrets(body.startsWith('"') ? `{"meta":${body}}` : body)}`;
}

function emit(level: Level, message: string, meta?: Record<string, unknown>): void {
  if (level === 'debug' && !debugEnabled) return;
  const stamp = dualTime(new Date());
  const suffix = metaSuffix(meta);
  const line = `[${stamp.utc} | ${stamp.losAngeles}] ${level.toUpperCase().padEnd(5)} ${redactSecrets(message)}${suffix}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function usd(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const digits = abs < 1 ? 4 : 2;
  return `${sign}$${abs.toFixed(digits)}`;
}
