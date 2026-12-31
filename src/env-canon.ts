// PURPOSE: Environment canon and boot validation (m339).
/**
 * Environment canon and boot validation (m339).
 *
 * The canon in `data/env-canon.json` lists every environment name this repo
 * reads or documents, and marks each one required or optional. A required name
 * that is missing or empty stops the keeper at boot with the name, never a
 * silent default and never a zero. A read of a name that is not in the canon is
 * an unknown name and fails `npm run check:env-canon`.
 *
 * This module never reads or prints a value: it returns names only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isAddress } from 'viem';
import { BASE_CHAIN_ID, chainEntries, contractChainRefusal } from './chains.js';
import { isPlaceholderValue } from './secrets.js';

export interface EnvCanonEntry {
  name: string;
  required: boolean;
  kind: string;
}

export interface EnvCanon {
  version: number;
  entries: EnvCanonEntry[];
}

export const ENV_CANON_PATH = 'data/env-canon.json';

/** Names the source scanner ignores: object fields that are not environment variables. */
const NON_ENV_FIELDS = new Set([
  'LOG', 'NEXT', 'LENGTH', 'URL', 'ENV', 'PATH', 'KEYS', 'KEY', 'POST', 'GET', 'PUT',
  'DELETE', 'METHOD', 'HEADERS', 'BODY', 'STATUS', 'DATA', 'ERROR', 'OK', 'JSON', 'TEXT',
  'TYPE', 'NAME', 'VALUE', 'ID', 'ARGS', 'OPT', 'CONFIG', 'FILE', 'MODE', 'NODE_ENV',
]);

const READ_PATTERNS: readonly RegExp[] = [
  /\bprocess\.env\.([A-Z][A-Z0-9_]*)/g,
  /\bprocess\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /\benv\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /\benv\.([A-Z][A-Z0-9_]{2,})/g,
  /\benv\?\.([A-Z][A-Z0-9_]{2,})/g,
];

/**
 * Refuses a CHAIN_ID / FLASH_LIQUIDATOR pair that belongs to two different chains.
 *
 * The phone failure was `CHAIN_ID=8453` with the Ethereum mainnet contract, which
 * is a real address on the wrong chain: nothing reverts until the first send.
 * Returns the exact env key and value to set, or undefined when the pair is valid.
 */
export function chainContractEnvProblem(env: Record<string, string | undefined>): string | undefined {
  const rawContract = env.FLASH_LIQUIDATOR?.trim();
  if (rawContract === undefined || rawContract === '' || isPlaceholderValue(rawContract)) return undefined;
  if (!isAddress(rawContract)) {
    return 'FLASH_LIQUIDATOR is not a valid address; set FLASH_LIQUIDATOR to a 0x address or remove it.';
  }
  const rawChain = env.CHAIN_ID?.trim();
  const chainId = rawChain === undefined || rawChain === '' ? BASE_CHAIN_ID : Number(rawChain);
  if (!Number.isInteger(chainId) || chainId <= 0) {
    return `CHAIN_ID is "${String(rawChain)}", which is not a chain id; set CHAIN_ID=1 (ethereum) or CHAIN_ID=8453 (base).`;
  }
  if (!chainEntries().some((entry) => entry.chainId === chainId)) {
    const known = chainEntries().map((entry) => `${entry.chainId} (${entry.name})`).join(', ');
    return `CHAIN_ID ${chainId} has no entry in src/chains.ts: known chains: ${known}.`;
  }
  return contractChainRefusal(rawContract, chainId);
}

/** Every env-style name a source file reads. */
export function envNamesReadInSource(source: string): string[] {
  const names = new Set<string>();
  for (const pattern of READ_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      const name = match[1];
      if (name !== undefined && !NON_ENV_FIELDS.has(name)) names.add(name);
    }
  }
  return [...names].sort();
}

/** Every name read in src/ and scripts/ that the canon does not list. */
export function unknownEnvReads(
  files: readonly { file: string; text: string }[],
  canon: EnvCanon,
): { file: string; name: string }[] {
  const known = new Set(canon.entries.map((entry) => entry.name));
  const out: { file: string; name: string }[] = [];
  for (const source of files) {
    for (const name of envNamesReadInSource(source.text)) {
      if (!known.has(name)) out.push({ file: source.file, name });
    }
  }
  return out;
}

/** Loads the canon and refuses a broken or empty file. */
export function loadEnvCanon(cwd: string = process.cwd()): EnvCanon {
  const file = join(cwd, ENV_CANON_PATH);
  if (!existsSync(file)) {
    throw new Error(`${ENV_CANON_PATH} is missing; the environment canon is required at boot`);
  }
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error(`${ENV_CANON_PATH} must be a JSON object`);
  const entriesRaw = (raw as { entries?: unknown }).entries;
  if (!Array.isArray(entriesRaw) || entriesRaw.length === 0) {
    throw new Error(`${ENV_CANON_PATH} holds no entries; an empty canon proves nothing`);
  }
  const seen = new Set<string>();
  const entries: EnvCanonEntry[] = [];
  for (const item of entriesRaw) {
    if (typeof item !== 'object' || item === null) throw new Error(`${ENV_CANON_PATH} has a non-object entry`);
    const row = item as { name?: unknown; required?: unknown; kind?: unknown };
    if (typeof row.name !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(row.name)) {
      throw new Error(`${ENV_CANON_PATH} has an invalid env name: ${JSON.stringify(row.name)}`);
    }
    if (typeof row.required !== 'boolean') {
      throw new Error(`${ENV_CANON_PATH} entry ${row.name} must say required true or false`);
    }
    if (seen.has(row.name)) throw new Error(`${ENV_CANON_PATH} lists ${row.name} twice`);
    seen.add(row.name);
    entries.push({
      name: row.name,
      required: row.required,
      kind: typeof row.kind === 'string' && row.kind !== '' ? row.kind : 'setting',
    });
  }
  const version = typeof (raw as { version?: unknown }).version === 'number' ? (raw as { version: number }).version : 0;
  if (version !== 1) throw new Error(`${ENV_CANON_PATH} version ${version}, expected 1`);
  return { version, entries };
}

export class BootEnvError extends Error {
  readonly missing: string[];
  constructor(missing: readonly string[]) {
    super(`refusing to start: required env name(s) missing or empty: ${missing.join(', ')}`);
    this.name = 'BootEnvError';
    this.missing = [...missing];
  }
}

/** The required names that are missing, empty or a placeholder. Names only, never values. */
export function missingRequiredEnv(
  env: Record<string, string | undefined>,
  canon: EnvCanon,
): string[] {
  return canon.entries
    .filter((entry) => entry.required)
    .map((entry) => entry.name)
    .filter((name) => {
      const value = env[name];
      return typeof value !== 'string' || value.trim() === '' || isPlaceholderValue(value.trim());
    });
}

/**
 * Fails at boot when any required name is missing or empty, naming every one.
 * Optional names are allowed to be absent.
 */
export function validateBootEnv(
  env: Record<string, string | undefined>,
  canon: EnvCanon,
): void {
  const missing = missingRequiredEnv(env, canon);
  if (missing.length > 0) throw new BootEnvError(missing);
}
