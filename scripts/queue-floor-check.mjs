#!/usr/bin/env node
// PURPOSE: Operator script that runs queue floor check for aave-keeper-base.
/**
 * Read-only queue pass-text floor check.
 *
 *   npm run check:queue-floor
 *   node scripts/queue-floor-check.mjs
 *
 * Reads every row in public.queue_rows over PostgREST GET only, extracts each
 * pass text that names an ETH gas, funding or signer floor, and requires that
 * number to equal the code floor FINISH_TARGET_WEI (0.005 ETH) from
 * src/finish-plan.mjs. The project URL and key come from the same layers the
 * repo already uses: the real environment, then
 * $XDG_CONFIG_HOME/aave-keeper/secrets.env (default
 * ~/.config/aave-keeper/secrets.env), then the project .env. A refused read, a
 * malformed response, a missing URL or key, or an empty result prints FAILED
 * and exits 1; it never passes without rows. No write, send or key value is
 * printed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FINISH_TARGET_ETH, FINISH_TARGET_WEI } from '../src/finish-plan.mjs';

export const QUEUE_FLOOR_URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
export const QUEUE_FLOOR_KEY_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
];

const READ_TIMEOUT_MS = 10_000;
const FLOOR_CONTEXT = /\b(?:funded\s+to|funding\s+(?:floor|target)|gas\s+floor|signer\s+floor|finish\s+target|floor|target)\b/i;

function firstSet(env, names) {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

function redact(text, key) {
  return key === '' ? text : text.split(key).join('[redacted]');
}

/** Same placeholder rule as src/secrets.ts: templates are not settings. */
function isPlaceholder(value) {
  return /^<.*>$/.test(value) || /^your[-_ ]/i.test(value) || /^(changeme|todo|xxx+)$/i.test(value);
}

/** Same KEY=VALUE file format and precedence as src/secrets.ts; no value is returned. */
export function loadQueueFloorEnv(env = process.env, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const home = options.home ?? homedir();
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const base = xdg !== undefined && xdg !== '' ? xdg : join(home, '.config');
  const files = [join(base, 'aave-keeper', 'secrets.env'), join(cwd, '.env'), join(cwd, '.env.example')];
  const merged = { ...env };
  for (const file of files) {
    if (!existsSync(file)) continue;
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      console.error(`FAILED: cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = trimmed.slice(eq + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      const existing = merged[key]?.trim();
      if (existing !== undefined && existing !== '') continue;
      if (value === '' || isPlaceholder(value)) continue;
      merged[key] = value;
    }
  }
  return merged;
}

function summarise(status, body, key) {
  const clipped = body.length > 300 ? `${body.slice(0, 300)}...` : body;
  const safe = redact(clipped, key).trim();
  return safe === '' ? `http ${status}` : safe;
}

/** Resolves the project URL and service key without printing either value. */
export function queueFloorConfig(env = process.env) {
  const merged = loadQueueFloorEnv(env);
  const rawUrl = firstSet(merged, QUEUE_FLOOR_URL_NAMES);
  const key = firstSet(merged, QUEUE_FLOOR_KEY_NAMES);
  const missing = [];
  if (rawUrl === undefined) missing.push(`${QUEUE_FLOOR_URL_NAMES.join(' or ')}`);
  if (key === undefined) missing.push(`a Supabase key (${QUEUE_FLOOR_KEY_NAMES.join(' or ')})`);
  if (missing.length > 0) {
    throw new Error(
      `missing ${missing.join(' and ')}; set them in the environment, ~/.config/aave-keeper/secrets.env, or .env to read public.queue_rows`,
    );
  }
  if (rawUrl === undefined || key === undefined) throw new Error('missing Supabase URL or key');
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('SUPABASE_URL is not a URL; no value was printed and no read was made');
  }
  const local = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !local) {
    throw new Error('SUPABASE_URL must be https (http is allowed only for localhost tests)');
  }
  return { url: parsed.origin, key };
}

/** Converts a decimal ETH string to wei without floating point. */
export function ethToWei(raw) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (match === null) throw new Error(`not a decimal ETH amount: ${raw}`);
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > 18) throw new Error(`more than 18 decimal places: ${raw}`);
  return BigInt(whole) * 10n ** 18n + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
}

/** The part after the first `Pass:` marker, up to the next ` | ` field. */
export function passTextOf(nextAction) {
  if (typeof nextAction !== 'string') return '';
  const match = /\bPass:\s*([\s\S]*?)(?=\s+\|\s+|$)/i.exec(nextAction);
  return match === null ? '' : (match[1] ?? '').trim();
}

/** Every ETH amount in the pass text whose nearby words name a gas or funding floor. */
export function floorAmountsInPass(pass) {
  const amounts = [];
  const seen = new Set();
  for (const match of pass.matchAll(/(\d+(?:\.\d+)?)\s*ETH\b/gi)) {
    const amount = match[1] ?? '';
    const at = match.index ?? 0;
    const before = pass.slice(Math.max(0, at - 45), at);
    const after = pass.slice(at + match[0].length, at + match[0].length + 25);
    if (!FLOOR_CONTEXT.test(`${before} ${after}`)) continue;
    const key = `${at}:${amount}`;
    if (seen.has(key)) continue;
    seen.add(key);
    amounts.push(amount);
  }
  return amounts;
}

/** Checks rows already read from queue_rows. An empty row list is a failure. */
export function checkQueueFloorRows(rows, expectedWei = FINISH_TARGET_WEI) {
  if (!Array.isArray(rows)) throw new Error('queue_rows response was not a JSON array');
  if (rows.length === 0) throw new Error('queue_rows returned 0 rows; refusing to pass on an empty result');
  const mismatches = [];
  let mentions = 0;
  let checkedRows = 0;
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) throw new Error('queue_rows returned a non-object row');
    const id = typeof row.id === 'string' ? row.id : '';
    const state = typeof row.state === 'string' ? row.state : '';
    if (id === '') throw new Error('queue_rows row has no string id');
    const pass = passTextOf(row.next_action);
    const amounts = floorAmountsInPass(pass);
    if (amounts.length === 0) continue;
    checkedRows += 1;
    for (const amount of amounts) {
      mentions += 1;
      let wei;
      try {
        wei = ethToWei(amount);
      } catch (error) {
        console.error(`FAILED to parse floor amount ${amount} in row ${id}: ${error instanceof Error ? error.message : String(error)}`);
        mismatches.push({
          id,
          state,
          amount,
          wei: null,
          expectedWei,
          reason: error instanceof Error ? error.message : String(error),
          pass,
        });
        continue;
      }
      if (wei !== expectedWei) {
        mismatches.push({ id, state, amount, wei, expectedWei, reason: 'floor does not match the code', pass });
      }
    }
  }
  return { mismatches, checkedRows, mentions, rowCount: rows.length };
}

async function readQueueRows(config, fetchImpl = fetch) {
  const url = `${config.url}/rest/v1/queue_rows?select=id,state,next_action&order=id.asc`;
  let response;
  let body = '';
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        apikey: config.key,
        authorization: `Bearer ${config.key}`,
        accept: 'application/json',
        'accept-profile': 'public',
      },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    body = await response.text();
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] ?? error.name : String(error);
    throw new Error(`queue_rows read failed: ${redact(reason ?? 'unknown error', config.key)}`);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`queue_rows read refused: http ${response.status}: ${summarise(response.status, body, config.key)}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('queue_rows read returned invalid JSON; refusing to pass');
  }
  if (!Array.isArray(parsed)) throw new Error('queue_rows read returned a non-array JSON value; refusing to pass');
  return parsed;
}

async function main() {
  const readAt = new Date();
  let config;
  try {
    config = queueFloorConfig(process.env);
  } catch (error) {
    console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  console.log(
    `queue floor check: read-only GET public.queue_rows; no writes, no sends, no keys printed. ` +
      `Code floor FINISH_TARGET_WEI = ${FINISH_TARGET_WEI.toString()}n (${FINISH_TARGET_ETH} ETH), source src/finish-plan.mjs:22.`,
  );
  let rows;
  try {
    rows = await readQueueRows(config);
  } catch (error) {
    console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  let result;
  try {
    result = checkQueueFloorRows(rows);
  } catch (error) {
    console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const readText = readAt.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
  console.log(
    `PASS  read              : ${result.rowCount} row(s) from public.queue_rows at ${config.url}; ${result.checkedRows} row(s) with a pass floor, ${result.mentions} floor amount(s) checked; read ${readText}`,
  );
  for (const mismatch of result.mismatches) {
    console.log(
      `FAIL  row ${mismatch.id} (${mismatch.state}): pass text names ${mismatch.amount} ETH, expected ${FINISH_TARGET_ETH} ETH ` +
        `(${FINISH_TARGET_WEI.toString()} wei); ${mismatch.reason}; pass text: ${mismatch.pass}`,
    );
  }
  console.log(
    `SUMMARY: PASS ${result.mismatches.length === 0 ? 1 : 0} FAIL ${result.mismatches.length} of ${result.rowCount} row(s); ` +
      `${result.mismatches.length === 0 ? 'all pass floors match the code' : 'a queue pass text does not match the code floor'}`,
  );
  if (result.mismatches.length > 0) process.exitCode = 1;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error) => {
    console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
