// PURPOSE: The single path and shape of the mainnet watch output.
/**
 * The single path and shape of the mainnet watch output.
 *
 * `scripts/liquidation-watch.mjs` writes `jobs/watch-mainnet/last.json` through
 * `writeWatchOutput`, and every reader calls `readWatchOutput` or
 * `resolveWatchOutputPath`. No second path is allowed to drift in. Plain ESM so
 * `node` can load it without a TypeScript loader.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const WATCH_OUTPUT_PATH = 'jobs/watch-mainnet/last.json';
export const WATCH_OUTPUT_SCHEMA = 'watch-mainnet/v1';

/** Resolve the one canonical watch output path under a clone root. */
export function resolveWatchOutputPath(root = process.cwd()) {
  return join(root, WATCH_OUTPUT_PATH);
}

/** True when a parsed JSON object is a mainnet watch output, current or old. */
export function isWatchOutputObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  if (value.schema === WATCH_OUTPUT_SCHEMA) return true;
  if (typeof value.schema === 'string' && value.schema.startsWith('watch-mainnet/')) return true;
  if (Array.isArray(value.zeroDebtAddresses)) return true;
  const counts = value.counts;
  if (typeof counts === 'object' && counts !== null && !Array.isArray(counts)) {
    if (
      typeof counts.checked === 'number' &&
      typeof counts.failed === 'number' &&
      (typeof counts.hot === 'number' || typeof counts.belowOne === 'number' || typeof counts.withDebt === 'number')
    ) {
      return true;
    }
  }
  return false;
}

/** Read the block number from a watch output, refusing a missing or bad value. */
export function watchOutputBlock(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`FAILED ${WATCH_OUTPUT_PATH}: output is not an object`);
  }
  const raw = value.block;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    const parsed = Number(raw);
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  throw new Error(`FAILED ${WATCH_OUTPUT_PATH}: block is missing or not a positive integer`);
}

/** Read the one canonical watch output. A missing or malformed file is FAILED. */
export function readWatchOutput(root = process.cwd()) {
  const file = resolveWatchOutputPath(root);
  const raw = readFileSync(file, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`FAILED ${WATCH_OUTPUT_PATH}: invalid JSON: ${message}`);
  }
  if (!isWatchOutputObject(parsed)) {
    throw new Error(`FAILED ${WATCH_OUTPUT_PATH}: not a watch-mainnet output`);
  }
  watchOutputBlock(parsed);
  return parsed;
}

/** Write the one canonical watch output. No other path can be passed. */
export function writeWatchOutput(output, root = process.cwd()) {
  if (!isWatchOutputObject(output) || output.schema !== WATCH_OUTPUT_SCHEMA) {
    throw new Error(`FAILED ${WATCH_OUTPUT_PATH}: refusing to write an object that is not ${WATCH_OUTPUT_SCHEMA}`);
  }
  watchOutputBlock(output);
  const file = resolveWatchOutputPath(root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
  return file;
}
