// PURPOSE: One watch check, with every reported number read fresh.
/**
 * One watch check, with every reported number read fresh.
 *
 * A watch check rewrites all of its numbers — block, prices, gas, health, debt,
 * net and readiness — with a UTC read time. It refuses a number read before the
 * check started or a read time already used by the previous check, so a stale
 * value can never be reported as a new one.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const WATCH_CHECK_PATH = process.env.WATCH_CHECK_FILE ?? 'state/watch-check.json';

export type WatchFieldName = 'block' | 'prices' | 'gas' | 'health' | 'debt' | 'net' | 'readiness';

export interface TimedReading<T> {
  value: T;
  /** UTC ISO read time. */
  readAt: string;
}

export interface WatchCheckFields {
  block: TimedReading<number>;
  prices: TimedReading<Record<string, string>>;
  gas: TimedReading<{ gasPriceWei: string; ethUsd: number }>;
  health: TimedReading<Record<string, number>>;
  debt: TimedReading<Record<string, number>>;
  net: TimedReading<number>;
  readiness: TimedReading<{ status: 'ok' | 'FAILED'; checked: number; liquidatable: number }>;
}

export interface WatchCheckRecord extends WatchCheckFields {
  /** UTC ISO time the check finished. */
  checkedAt: string;
}

export interface WatchCheckReaders {
  block: () => Promise<number>;
  prices: () => Promise<Record<string, string>>;
  gas: () => Promise<{ gasPriceWei: string; ethUsd: number }>;
  health: () => Promise<Record<string, number>>;
  debt: () => Promise<Record<string, number>>;
  net: () => Promise<number>;
  readiness: () => Promise<{ status: 'ok' | 'FAILED'; checked: number; liquidatable: number }>;
}

const FIELDS: readonly WatchFieldName[] = [
  'block',
  'prices',
  'gas',
  'health',
  'debt',
  'net',
  'readiness',
];

const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function epoch(value: string, name: string): number {
  if (!UTC_ISO.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(`watch check refused: ${name} has no UTC read time (${JSON.stringify(value)})`);
  }
  return Date.parse(value);
}

export class WatchCheckWriter {
  private readonly file: string;
  private readonly clock: () => Date;
  private last = new Map<WatchFieldName, string>();

  constructor(file = WATCH_CHECK_PATH, clock: () => Date = () => new Date()) {
    this.file = file;
    this.clock = clock;
  }

  /**
   * Validates every field, then rewrites the whole report. Any stale field
   * refuses the whole check: no partial report and no reused number reaches the
   * file.
   */
  write(fields: WatchCheckFields, startedAt: string): WatchCheckRecord {
    const start = epoch(startedAt, 'startedAt');
    const checkedAt = this.clock().toISOString();
    const end = epoch(checkedAt, 'checkedAt');
    const problems: string[] = [];

    for (const field of FIELDS) {
      const reading = fields[field];
      if (reading === undefined) {
        problems.push(`${field} is missing`);
        continue;
      }
      const readAt = reading.readAt;
      const at = epoch(readAt, field);
      if (at < start) {
        problems.push(`${field} read at ${readAt} is older than the check start ${startedAt}`);
      }
      if (at > end) {
        problems.push(`${field} read at ${readAt} is after the check time ${checkedAt}`);
      }
      const previous = this.last.get(field);
      if (previous !== undefined && at <= Date.parse(previous)) {
        problems.push(`${field} reuses the earlier read time ${previous}`);
      }
    }

    if (problems.length > 0) {
      throw new Error(`watch check refused: stale number(s): ${problems.join('; ')}`);
    }

    const record: WatchCheckRecord = { ...fields, checkedAt };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(record, null, 2)}\n`);
    for (const field of FIELDS) this.last.set(field, fields[field].readAt);
    return record;
  }
}

/**
 * Runs every reader once, in order, and stamps each answer with its own UTC
 * read time after the read finishes. Nothing is cached or carried over from a
 * previous check.
 */
export async function checkWatch(
  readers: WatchCheckReaders,
  writer: WatchCheckWriter,
  clock: () => Date = () => new Date(),
): Promise<WatchCheckRecord> {
  const startedAt = clock().toISOString();
  const stamp = <T>(value: T): TimedReading<T> => ({ value, readAt: clock().toISOString() });
  const block = stamp(await readers.block());
  const prices = stamp(await readers.prices());
  const gas = stamp(await readers.gas());
  const health = stamp(await readers.health());
  const debt = stamp(await readers.debt());
  const net = stamp(await readers.net());
  const readiness = stamp(await readers.readiness());
  return writer.write({ block, prices, gas, health, debt, net, readiness }, startedAt);
}
