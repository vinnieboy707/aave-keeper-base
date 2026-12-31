// PURPOSE: Logger — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * logger — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { dualTime } from './clock.js';
import { colorEnabled, formatLogEntry, ptTimeStamp, sectionHeader } from './terminal-style.js';

type Level = 'debug' | 'info' | 'success' | 'warn' | 'error';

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
  [/((?:https?|wss?):\/\/[^\s/]+)\/[A-Za-z0-9_-]{32,}/gi, '$1/***'],
  // QuickNode carries its token in the first path segment and the token may be
  // shorter than the generic rule above, and Ankr puts it one segment deeper.
  // Both are named rather than generalising to "any long segment", which would
  // redact a transaction hash in a block-explorer link the audit trail needs.
  [/(?:https?|wss?):\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.quiknode\.pro\/[A-Za-z0-9_-]+\/?/gi, 'https://*.quiknode.pro/***'],
  [/(?:https?|wss?):\/\/rpc\.ankr\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_-]+/gi, 'https://rpc.ankr.com/***/***'],
];

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text);
}

let debugEnabled = false;

export function setDebug(enabled: boolean): void {
  debugEnabled = enabled;
}

let activeSection: string | undefined;

function showSection(title: string): void {
  // Section headers are terminal-only decoration; log files keep their exact
  // line format so every existing reader and parser still works.
  if (!colorEnabled(process.stdout)) return;
  if (activeSection === title) return;
  activeSection = title;
  console.log(`\n${sectionHeader(title, true)}`);
}

function outputStream(level: Level): NodeJS.WriteStream {
  return level === 'error' || level === 'warn' ? process.stderr : process.stdout;
}

function writeLine(level: Level, line: string): void {
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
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
  // strict: the serialisation fallback is written into the log line itself; throwing in the logger would turn logging into a failure
  } catch {
    body = '"unserializable"';
  }
  if (body === '{}') return '';
  return ` ${redactSecrets(body.startsWith('"') ? `{"meta":${body}}` : body)}`;
}

function emit(level: Level, message: string, meta?: Record<string, unknown>): void {
  if (level === 'debug' && !debugEnabled) return;
  const now = new Date();
  const stamp = dualTime(now);
  const safeMessage = redactSecrets(message);
  const suffix = metaSuffix(meta);
  const color = colorEnabled(outputStream(level));
  if (!color) {
    // The log files of `keeper start` and `keeper live` are written through a
    // pipe, so they keep this exact format. Tests and other readers depend on it.
    const line = `[${stamp.utc} | ${stamp.losAngeles}] ${level.toUpperCase().padEnd(5)} ${safeMessage}${suffix}`;
    writeLine(level, line);
    return;
  }
  if (level === 'error') showSection('ERRORS');
  const line = formatLogEntry(level.toUpperCase(), ptTimeStamp(now), safeMessage, suffix.trimStart(), true);
  writeLine(level, line);
}

export const log = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  success: (message: string, meta?: Record<string, unknown>) => emit('success', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
  section: (title: string) => showSection(title),
};

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function usd(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const digits = abs < 1 ? 4 : 2;
  return `${sign}$${abs.toFixed(digits)}`;
}
