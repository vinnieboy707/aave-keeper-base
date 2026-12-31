// PURPOSE: Accuracy.ts — R8 accuracy and persistence, in one place.
/**
 * accuracy.ts — R8 accuracy and persistence, in one place.
 *
 * The rule text is docs/skills/R8-accuracy-and-persistence.md. The parameters it
 * prints are docs/skills/retry-ladder.json, and this module reads that file; it
 * never restates a value.
 *
 * It holds five things, and each has a test that fails when it is removed:
 *
 *   Reading     a value with its source and read time, or FAILED with the error
 *   Ladder      rung 1 retry, rung 2 different method, rung 3 second source,
 *               rung 4 report, inside the caps
 *   moneyClaim  two independent sources agree, or the claim is refused
 *   sendStep    a send is attempted once and never retried
 *   loadParams  the one file, checked for every value it must carry
 *
 * It reads no network and writes nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PARAMS = join('docs', 'skills', 'retry-ladder.json');

const REQUIRED = [
  'attemptsPerMethod', 'methodsPerTarget', 'totalAttemptsPerFact',
  'waitsMs', 'timeoutsMs', 'stepBudgetMs', 'resendSends',
] as const;

export interface Params {
  readonly attemptsPerMethod: number;
  readonly methodsPerTarget: number;
  readonly totalAttemptsPerFact: number;
  readonly waitsMs: readonly number[];
  readonly timeoutsMs: readonly number[];
  readonly stepBudgetMs: number;
  readonly resendSends: boolean;
}

export interface Method {
  readonly label: string;
  readonly call: (timeoutMs: number) => unknown;
}

export interface Attempt {
  method: string;
  attempt: number;
  rung: number;
  timeoutMs: number;
  error: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));

function findRoot(start: string = HERE): string {
  let walk = start;
  for (let step = 0; step < 8; step += 1) {
    if (existsSync(join(walk, PARAMS))) return walk;
    const parent = dirname(walk);
    if (parent === walk) break;
    walk = parent;
  }
  throw new Error(`${PARAMS} not found above ${start}`);
}

export function loadParams(root: string = findRoot()): Params {
  const raw = JSON.parse(readFileSync(join(root, PARAMS), 'utf8')) as Record<string, unknown>;
  const missing = REQUIRED.filter((key) => raw[key] === undefined);
  if (missing.length > 0) throw new Error(`${PARAMS}: no ${missing.join(', ')}`);

  const count = (key: 'attemptsPerMethod' | 'methodsPerTarget' | 'totalAttemptsPerFact' | 'stepBudgetMs'): number => {
    const value = raw[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      throw new Error(`${PARAMS}: ${key} must be a whole number`);
    }
    return value;
  };
  const list = (key: 'waitsMs' | 'timeoutsMs'): readonly number[] => {
    const value = raw[key];
    if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== 'number' || item < 0)) {
      throw new Error(`${PARAMS}: ${key} must be a non-empty list of milliseconds`);
    }
    return value;
  };
  if (typeof raw.resendSends !== 'boolean') throw new Error(`${PARAMS}: resendSends must be true or false`);

  // Built field by field, so a missing or wrong value is a refusal here rather
  // than an undefined read three rungs into a ladder.
  return Object.freeze({
    attemptsPerMethod: count('attemptsPerMethod'),
    methodsPerTarget: count('methodsPerTarget'),
    totalAttemptsPerFact: count('totalAttemptsPerFact'),
    waitsMs: list('waitsMs'),
    timeoutsMs: list('timeoutsMs'),
    stepBudgetMs: count('stepBudgetMs'),
    resendSends: raw.resendSends,
  });
}

/**
 * A reading is a value with its source and the time it was read, or FAILED with
 * the error. A failed read renders as FAILED: it never renders as 0, as an empty
 * list, or as "none found".
 */
export class Reading {
  readonly value: unknown;
  readonly source: string;
  readonly readAt: string;
  readonly secondary: boolean;
  readonly error: string | undefined;
  readonly target: string | undefined;
  readonly attempts: readonly Attempt[];
  readonly rung: number;
  calls = 0;

  constructor(input: { value: unknown; source: string; readAt: string; secondary?: boolean }) {
    if (input.source === undefined || input.source === null || String(input.source).trim() === '') {
      throw new Error('a value with no source is not printed');
    }
    this.value = input.value;
    this.source = input.source;
    this.readAt = input.readAt;
    this.secondary = input.secondary === true;
    this.error = undefined;
    this.target = undefined;
    this.attempts = [];
    this.rung = 0;
  }

  static failed(target: string, attempts: readonly Attempt[], error: string): Reading {
    const reading = Object.create(Reading.prototype) as Reading;
    Object.assign(reading, {
      value: null, source: '', readAt: '', secondary: false,
      error: String(error), target, attempts: [...attempts], rung: 4, calls: 0,
    });
    return reading;
  }

  get ok(): boolean {
    return this.error === undefined;
  }

  render(): string {
    if (!this.ok) return `FAILED: ${this.error}`;
    const name = this.secondary ? `${this.source} (secondary)` : this.source;
    return `${String(this.value)} (source: ${name}, read: ${this.readAt})`;
  }
}

/** One call under its budget. A call past it fails closed as a timeout. */
function callWithTimeout(call: (timeoutMs: number) => unknown, timeoutMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer inside ${timeoutMs} ms`)), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  const run = Promise.resolve().then(() => call(timeoutMs));
  return Promise.race([run, budget]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * The four rungs, inside the caps the parameter file sets.
 *
 * methods is the plain read, then a different method, then the second source.
 * Each call takes the timeout in milliseconds and returns a value or throws.
 */
export class Ladder {
  readonly target: string;
  readonly methods: readonly Method[];
  readonly params: Params;
  readonly attempts: Attempt[] = [];
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly clock: () => string;

  constructor(
    target: string,
    methods: readonly Method[],
    options: { params?: Params; sleep?: (ms: number) => Promise<void>; clock?: () => string } = {},
  ) {
    this.target = target;
    this.methods = [...methods];
    this.params = options.params ?? loadParams();
    this.sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
    this.clock = options.clock ?? (() => new Date().toISOString());
  }

  private timeoutFor(attempt: number): number {
    const list = this.params.timeoutsMs;
    return list[Math.min(attempt, list.length - 1)] ?? 0;
  }

  /** The wait before the next attempt: 1 s, 3 s, then 9 s for every one after. */
  private async waitFor(): Promise<void> {
    const list = this.params.waitsMs;
    await this.sleep(list[Math.min(this.attempts.length - 1, list.length - 1)] ?? 0);
  }

  async run(): Promise<Reading> {
    if (this.params.resendSends) throw new Error('a ladder never resends a send');
    const chosen = this.methods.slice(0, this.params.methodsPerTarget);
    for (let index = 0; index < chosen.length; index += 1) {
      const method = chosen[index];
      if (method === undefined) continue;
      for (let attempt = 0; attempt < this.params.attemptsPerMethod; attempt += 1) {
        if (this.attempts.length >= this.params.totalAttemptsPerFact) return this.report();
        if (attempt > 0 || index > 0) await this.waitFor();
        const timeoutMs = this.timeoutFor(attempt);
        try {
          const value = await callWithTimeout(method.call, timeoutMs);
          return new Reading({ value, source: method.label, readAt: this.clock(), secondary: index === 2 });
        } catch (error) {
          this.attempts.push({
            method: method.label,
            attempt: attempt + 1,
            rung: Math.max(index, 1),
            timeoutMs,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
    return this.report();
  }

  private report(): Reading {
    const tried = this.attempts.length > 0
      ? this.attempts.map((row) => `${row.method} attempt ${row.attempt}: ${row.error}`).join('; ')
      : 'nothing was tried';
    const methods = new Set(this.attempts.map((row) => row.method)).size;
    const missing = `${this.target} was read by ${methods} method(s) and failed`;
    const unblock = `give ${this.target} a source that answers, or name the fact it is missing`;
    return Reading.failed(this.target, this.attempts, `${missing}. Tried: ${tried}. Unblock: ${unblock}`);
  }
}

/**
 * Two independent sources agree, or the claim is refused with both printed.
 * One source, two readings of one source, or two sources that disagree all
 * refuse. Nothing is returned in their place.
 */
export function moneyClaim(
  target: string,
  sources: ReadonlyArray<readonly [string, number]>,
): { value: number; sources: string[] } {
  const rows = sources.map(([name, value]) => [String(name), value] as const);
  const names = rows.map(([name]) => name);
  if (rows.length < 2 || new Set(names).size < 2) {
    throw new Error(
      `${target}: a number that moves money needs two independent sources, saw ${
        names.length > 0 ? names.join(', ') : 'none'}`,
    );
  }
  const first = rows[0];
  if (first === undefined) throw new Error(`${target}: no sources`);
  const [firstName, firstValue] = first;
  for (const [secondName, secondValue] of rows.slice(1)) {
    if (secondValue !== firstValue) {
      throw new Error(
        `${target}: sources disagree: ${firstName} says ${firstValue}, ${
          secondName} says ${secondValue}; difference ${Math.abs(firstValue - secondValue)}`,
      );
    }
  }
  return { value: firstValue, sources: names.slice(0, 2) };
}

/** Attempt a send once. A failure is reported and never repeated. */
export async function sendStep(
  send: (timeoutMs: number) => unknown,
  timeoutMs?: number,
): Promise<Reading> {
  const budget = timeoutMs ?? loadParams().timeoutsMs[0] ?? 20000;
  let calls = 0;
  try {
    const value = await callWithTimeout((ms) => {
      calls += 1;
      return send(ms);
    }, budget);
    const reading = new Reading({ value, source: 'send', readAt: new Date().toISOString() });
    reading.calls = calls;
    return reading;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reading = Reading.failed('send', [{ method: 'send', attempt: 1, rung: 1, timeoutMs: budget, error: message }], message);
    reading.calls = calls;
    return reading;
  }
}
