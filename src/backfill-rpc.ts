// PURPOSE: Hardened RPC read helpers for scripts/backfill-liquidations.ts: host fallback with retries and log-range splitting.

export interface HostFallbackOptions {
  /** Attempts per host, including the first. */
  attemptsPerHost?: number;
  /** Base backoff between attempts in ms. */
  retryMs?: number;
  /** Test hook; defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}

function firstLine(error: unknown): string {
  if (error instanceof Error) return error.message.split('\n')[0] ?? error.name ?? 'unknown error';
  return String(error);
}

/**
 * Runs one RPC read across hosts in order. Each host gets `attemptsPerHost`
 * tries with linear backoff. Throws READ_FAILED naming every host failure;
 * a failed read is never returned as empty or zero.
 */
export async function readWithHostFallback<T>(
  what: string,
  hosts: readonly string[],
  call: (host: string) => Promise<T>,
  options: HostFallbackOptions = {},
): Promise<T> {
  if (hosts.length === 0) throw new Error(`READ_FAILED: ${what}: no RPC host configured`);
  const attempts = Math.max(1, Math.floor(options.attemptsPerHost ?? 2));
  const retryMs = Math.max(0, options.retryMs ?? 800);
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const failures: string[] = [];
  for (const host of hosts) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await call(host);
      } catch (error) {
        failures.push(`${host} attempt ${attempt}: ${firstLine(error)}`);
        if (attempt < attempts) await sleep(retryMs * attempt);
      }
    }
  }
  throw new Error(`READ_FAILED: ${what}: all ${hosts.length} host(s) failed (${failures.join('; ')})`);
}

export interface RangeSplitInput<T> {
  from: number;
  to: number;
  /** Smallest range that is not split further. */
  minBlocks?: number;
  read: (from: number, to: number) => Promise<T[]>;
}

/**
 * Reads an inclusive block range, splitting it in half on failure. A provider
 * that refuses a wide log range still answers narrower halves, down to
 * `minBlocks`. At that floor the last error is thrown unchanged.
 */
export async function readRangeWithSplit<T>(input: RangeSplitInput<T>): Promise<T[]> {
  const { from, to } = input;
  if (to < from) return [];
  try {
    return await input.read(from, to);
  } catch (error) {
    const size = to - from + 1;
    const minBlocks = Math.max(1, Math.floor(input.minBlocks ?? 10));
    if (size <= minBlocks) throw error;
    const mid = from + Math.floor(size / 2) - 1;
    const left = await readRangeWithSplit({ ...input, from, to: mid });
    const right = await readRangeWithSplit({ ...input, from: mid + 1, to });
    return left.concat(right);
  }
}
