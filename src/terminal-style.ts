// PURPOSE: Terminal colour and layout for the phone keeper.
/**
 * Terminal colour and layout for the phone keeper.
 *
 * Color follows the terminal, never the log file: it is on only when the
 * output stream is a TTY and NO_COLOR, TERM=dumb and CI are absent. The logger
 * keeps writing the same plain line format when output is a pipe, a log file or
 * a CI job, so every existing log reader still sees the same shape.
 *
 * The module is pure: every function takes the text and the color decision, so
 * the tests can check both the colored and the plain output without a TTY.
 */

export type Tone = 'debug' | 'info' | 'success' | 'warn' | 'error' | 'plain' | 'header' | 'dim';

export interface ColorStream {
  readonly isTTY?: boolean;
}

export type ColorEnvironment = Readonly<Record<string, string | undefined>>;

const RESET = '\u001b[0m';

function ansi(tone: Tone): string {
  switch (tone) {
    case 'debug':
    case 'dim':
      return '\u001b[90m';
    case 'info':
      return '\u001b[36m';
    case 'success':
      return '\u001b[32m';
    case 'warn':
      return '\u001b[33m';
    case 'error':
      return '\u001b[31m';
    case 'header':
      return '\u001b[1;36m';
    case 'plain':
      return '';
  }
}

/**
 * True only when color belongs in this output.
 *
 * Order: a non-TTY stream is always plain (pipes, files, CI logs). Then the
 * standard off switches: NO_COLOR non-empty, FORCE_COLOR=0, TERM=dumb, CI
 * truthy. Everything else on a terminal gets color.
 */
export function colorEnabled(stream: ColorStream, env: ColorEnvironment = process.env): boolean {
  if (stream.isTTY !== true) return false;
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return false;
  if (env.FORCE_COLOR === '0') return false;
  if (env.TERM === 'dumb') return false;
  if (env.CI !== undefined && env.CI !== '' && env.CI !== '0' && env.CI !== 'false') return false;
  return true;
}

/** Wrap text in the tone's color when color is on; otherwise return it unchanged. */
export function styleText(text: string, tone: Tone, color: boolean): string {
  const code = ansi(tone);
  if (!color || code === '') return text;
  return `${code}${text}${RESET}`;
}

/** A section header: colored in a terminal, plain `== TITLE ==` when color is off. */
export function sectionHeader(title: string, color: boolean): string {
  if (!color) return `== ${title} ==`;
  return styleText(`── ${title} ──`, 'header', true);
}

/** One aligned field for `keeper status`: label padded to width, then value. */
export function fieldLine(
  label: string,
  value: string,
  color: boolean,
  options: { width?: number; tone?: Tone } = {},
): string {
  const width = options.width ?? 18;
  const filled = label.padEnd(width);
  const plain = `${filled}: ${value}`;
  if (!color) return plain;
  return `${styleText(filled, 'dim', true)}: ${styleText(value, options.tone ?? 'plain', true)}`;
}

/** A single hint line shared by `keeper status`, `keeper logs` and `keeper guide`. */
export function hintLine(text: string, color: boolean): string {
  if (!color) return `Hint: ${text}`;
  return `${styleText('Hint:', 'info', true)} ${text}`;
}

const PT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h12',
  timeZoneName: 'short',
});

/** `2026-12-18 02:36:11 AM PST`: readable Pacific time with seconds. */
export function ptTimeStamp(date: Date): string {
  const parts = PT_FORMAT.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  return (
    `${part('year')}-${part('month')}-${part('day')} ` +
    `${part('hour')}:${part('minute')}:${part('second')} ${part('dayPeriod')} ${part('timeZoneName')}`
  );
}

function toneForLevel(level: string): Tone {
  switch (level) {
    case 'DEBUG':
      return 'debug';
    case 'INFO':
      return 'info';
    case 'SUCCESS':
      return 'success';
    case 'WARN':
      return 'warn';
    case 'ERROR':
      return 'error';
    default:
      return 'plain';
  }
}

/** Color decision for a value line in `keeper status`, by its plain words. */
export function valueTone(value: string): Tone {
  const upper = value.toUpperCase();
  if (
    upper.startsWith('FAILED') ||
    upper.startsWith('FAIL ') ||
    upper.startsWith('ERROR') ||
    upper.startsWith('BELOW ') ||
    upper.includes(' — BELOW ') ||
    upper.startsWith('BLOCKED') ||
    upper.includes('MISMATCH')
  ) {
    return 'error';
  }
  if (upper.startsWith('WARN') || upper.startsWith('DOWN') || upper.includes('FAIL ') || upper.includes('NOT THE OPERATOR')) {
    return 'warn';
  }
  if (
    upper.startsWith('UP ') ||
    upper.startsWith('READY') ||
    upper.startsWith('PASS ') ||
    upper.includes(' — READY') ||
    upper.includes(' — MATCH') ||
    upper.includes(' — AT OR ABOVE') ||
    upper.includes('ROTATION IS DONE') ||
    upper.includes(' — UNPAUSED')
  ) {
    return 'success';
  }
  return 'plain';
}

/** Align a field line that is already formatted (`label : value`). */
export function restyleFieldLine(line: string, color: boolean): string {
  const match = /^([^:]{1,24}):\s+(.*)$/.exec(line);
  if (match === null) return color ? styleText(line, 'plain', true) : line;
  const label = (match[1] ?? '').trimEnd();
  const value = match[2] ?? '';
  return fieldLine(label, value, color, { width: 18, tone: valueTone(value) });
}

export interface LogLineParts {
  utc: string;
  pt: string;
  level: string;
  message: string;
  meta: string;
}

/** Parse one plain logger line: `[utc | PT] LEVEL message {json}`. */
export function parseLogLine(line: string): LogLineParts | undefined {
  const match = /^\[([^|\]]+?)\s*\|\s*([^\]]+?)\]\s+([A-Z]+)\s+(.*)$/.exec(line);
  if (match === null) return undefined;
  const utc = (match[1] ?? '').trim();
  const pt = (match[2] ?? '').trim();
  const level = match[3] ?? 'INFO';
  const body = match[4] ?? '';
  const metaAt = body.lastIndexOf(' {');
  const candidate = metaAt === -1 ? '' : body.slice(metaAt + 1);
  const hasMeta = candidate.startsWith('{') && candidate.endsWith('}') && candidate.includes('"');
  return {
    utc,
    pt,
    level,
    message: hasMeta ? body.slice(0, metaAt) : body,
    meta: hasMeta ? candidate : '',
  };
}

/** Format one logger entry with PT time first, an aligned level badge, then the message. */
export function formatLogEntry(
  level: string,
  pt: string,
  message: string,
  meta: string,
  color: boolean,
): string {
  const upper = level.toUpperCase();
  const tone = toneForLevel(upper);
  const badge = `[${upper}]`.padEnd(9);
  const plain = `${pt}  ${badge}  ${message}${meta === '' ? '' : `  ${meta}`}`;
  if (!color) return plain;
  const body = tone === 'info' || tone === 'plain' ? message : styleText(message, tone, true);
  return (
    `${styleText(pt, 'dim', true)}  ${styleText(badge, tone, true)}  ${body}` +
    `${meta === '' ? '' : `  ${styleText(meta, 'dim', true)}`}`
  );
}

function plainLineTone(line: string): Tone {
  const upper = line.trimStart().toUpperCase();
  if (upper.startsWith('FAIL') || upper.startsWith('ERROR') || upper.startsWith('✗')) return 'error';
  if (upper.startsWith('WARN') || upper.startsWith('⚠')) return 'warn';
  if (upper.startsWith('PASS') || upper.startsWith('OK ') || upper.startsWith('✓') || upper.startsWith('READY')) {
    return 'success';
  }
  if (upper.startsWith('---') || upper.startsWith('==')) return 'header';
  return 'plain';
}

/**
 * Format one line for `keeper logs` display.
 *
 * The redactor is applied before parsing so a line written by an older version
 * cannot leak a key into the terminal either. Lines that do not match the
 * logger shape are kept (with a light tone by prefix) rather than dropped.
 */
export function formatLogLine(line: string, color: boolean, redact: (text: string) => string = (text) => text): string {
  const safe = redact(line);
  const parsed = parseLogLine(safe);
  if (parsed === undefined) {
    if (!color) return safe;
    return styleText(safe, plainLineTone(safe), true);
  }
  const date = new Date(parsed.utc);
  const pt = Number.isNaN(date.getTime()) ? parsed.pt : ptTimeStamp(date);
  return formatLogEntry(parsed.level, pt, parsed.message, parsed.meta, color);
}
