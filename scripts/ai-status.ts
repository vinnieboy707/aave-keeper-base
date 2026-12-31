// PURPOSE: Operator script that runs ai status for aave-keeper-base.
/**
 * Read the root AI resource config (config/ai-resources.json) and report which
 * env names it lists are set, without printing any value.
 *
 *   npm run ai:status
 *   npm run ai:status -- --json
 *   npm run ai:status -- --config <file>
 *
 * Read-only: no sign, no send, no file write, no network. The env names come
 * from the config only; the model provider and API route registries stay in
 * src/model-fallback.ts and src/api-routes.ts. A value that is empty or a
 * placeholder counts as MISSING. No value is stored in a row or printed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatPtTime } from '../src/api-routes.js';
import { isPlaceholderValue, loadEnvLayers } from '../src/secrets.js';

export const AI_RESOURCES_PATH = 'config/ai-resources.json';

export interface AiEnvRow {
  readonly name: string;
  readonly set: boolean;
  readonly namedBy: readonly string[];
}

export interface AiEnvNameSource {
  readonly name: string;
  readonly namedBy: readonly string[];
}

export interface AiEnvSummary {
  readonly total: number;
  readonly set: number;
  readonly missing: number;
}

type JsonObject = Record<string, unknown>;

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;

function collect(node: unknown, namedBy: string, order: string[], named: Map<string, string[]>): void {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, namedBy, order, named);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const record = node as JsonObject;
  const rawName = record['name'];
  const own = typeof rawName === 'string' && rawName.trim() !== '' ? rawName.trim() : namedBy;
  const envNames = record['envNames'];
  if (Array.isArray(envNames)) {
    for (const item of envNames) {
      if (typeof item !== 'string' || !ENV_NAME.test(item)) {
        throw new Error(`config env name is invalid: ${JSON.stringify(item)}`);
      }
      if (!named.has(item)) {
        named.set(item, []);
        order.push(item);
      }
      const list = named.get(item);
      if (list !== undefined && !list.includes(own)) list.push(own);
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (key === 'envNames') continue;
    collect(value, own, order, named);
  }
}

/** Every env name the config names, in first-seen order, with the entries that name it. */
export function aiEnvNamesFromConfig(config: unknown): AiEnvNameSource[] {
  const order: string[] = [];
  const named = new Map<string, string[]>();
  collect(config, 'config', order, named);
  if (order.length === 0) throw new Error(`${AI_RESOURCES_PATH} holds no env names`);
  return order.map((name) => ({ name, namedBy: named.get(name) ?? [] }));
}

/** True only when the env holds a non-empty, non-placeholder value for the name. */
export function aiEnvNameIsSet(
  env: Readonly<Record<string, string | undefined>> | null | undefined,
  name: string,
): boolean {
  if (env === null || env === undefined) return false;
  const value = env[name];
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed !== '' && !isPlaceholderValue(trimmed);
}

/** The status rows for the config against the given env. Values are never kept. */
export function aiEnvStatus(
  config: unknown,
  env: Readonly<Record<string, string | undefined>> | null | undefined,
): AiEnvRow[] {
  return aiEnvNamesFromConfig(config).map(({ name, namedBy }) => ({
    name,
    set: aiEnvNameIsSet(env, name),
    namedBy,
  }));
}

export function aiEnvSummary(rows: readonly AiEnvRow[]): AiEnvSummary {
  const set = rows.filter((row) => row.set).length;
  return { total: rows.length, set, missing: rows.length - set };
}

function tableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function formatAiEnvStatusTable(rows: readonly AiEnvRow[], options: { now?: Date } = {}): string {
  const stamp = options.now ?? new Date();
  const summary = aiEnvSummary(rows);
  return [
    `AI resource env status at ${formatPtTime(stamp)} — SET ${summary.set}, MISSING ${summary.missing}, values never printed`,
    '| Env name | State | Named by |',
    '| --- | --- | --- |',
    ...rows.map((row) => `| ${row.name} | ${row.set ? 'SET' : 'MISSING'} | ${tableCell(row.namedBy.join('; '))} |`),
  ].join('\n');
}

export function aiEnvStatusJson(rows: readonly AiEnvRow[], options: { now?: Date; config?: string } = {}): string {
  const stamp = options.now ?? new Date();
  return JSON.stringify(
    {
      readAtUtc: stamp.toISOString(),
      readAtPt: formatPtTime(stamp),
      config: options.config ?? AI_RESOURCES_PATH,
      summary: aiEnvSummary(rows),
      env: rows.map((row) => ({
        name: row.name,
        state: row.set ? 'SET' : 'MISSING',
        set: row.set,
        namedBy: row.namedBy,
      })),
    },
    null,
    2,
  );
}

/** Replaces every config env value and token-shaped text with `***`. */
export function scrubAiEnvValues(
  text: string,
  env: Readonly<Record<string, string | undefined>> | null | undefined,
  names: readonly string[],
): string {
  let out = String(text);
  if (env !== null && env !== undefined) {
    const values = names
      .map((name) => env[name])
      .filter((value): value is string => typeof value === 'string' && value.trim().length >= 4)
      .sort((a, b) => b.length - a.length);
    for (const value of new Set(values)) out = out.split(value).join('***');
  }
  out = out.replace(/([?&](?:api_key|apikey|key|token|access_token|secret)=)[^&\s"'<>|]+/gi, '$1***');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{4,}/g, 'Bearer ***');
  return out;
}

function flagValue(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function main(): void {
  loadEnvLayers();
  const args = process.argv.slice(2);
  const configFile = flagValue(args, '--config');
  const configPath = resolve(process.cwd(), configFile ?? AI_RESOURCES_PATH);
  let config: unknown;
  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot read ${configPath}: ${reason}`);
  }
  const rows = aiEnvStatus(config, process.env);
  const now = new Date();
  const shownConfig = configFile ?? AI_RESOURCES_PATH;
  const out = args.includes('--json')
    ? aiEnvStatusJson(rows, { now, config: shownConfig })
    : formatAiEnvStatusTable(rows, { now });
  console.log(scrubAiEnvValues(out, process.env, rows.map((row) => row.name)));
}

const invoked = process.argv[1];
if (invoked !== undefined && resolve(invoked) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
    console.error(`ai status FAILED: ${scrubAiEnvValues(reason, process.env, [])}`);
    process.exitCode = 1;
  }
}
