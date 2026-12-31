#!/usr/bin/env node
// PURPOSE: Operator script that runs import secrets for aave-keeper-base.
/**
 * Load many secret keys from one text document into the user env files.
 *
 * Chenzo saves his secret doc as plain text or a .env style file. Each
 * recognised name goes to ~/.config/aave-keeper/secrets.env or cloudflare.env:
 * update it in place when it exists, append it when it does not, keep the
 * existing file order, and write both files at mode 600. The report names keys
 * and statuses only; it never prints a value or part of one. A missing, empty
 * or unrecognised document, or a value with whitespace or an inner quote, is
 * refused before any file is touched.
 */
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SECRET_FILE_MODE = 0o600;
export const CONFIG_DIR_MODE = 0o700;
export const SECRETS_FILE = 'secrets.env';
export const CLOUDFLARE_FILE = 'cloudflare.env';

/**
 * Every recognised name from Chenzo's secret document and the file that holds
 * it. His exact spelling is the key written to disk; Cloudflare and Render
 * deployment names live in cloudflare.env, the rest in secrets.env.
 */
export const RECOGNIZED_KEYS = Object.freeze({
  // Signing, deploy and owner material.
  OPERATER_OF_KEEPER_PRIVATE_KEY: SECRETS_FILE,
  PRIVATE_KEY: SECRETS_FILE,
  DEPLOY_KEY: SECRETS_FILE,
  KEYSTORE_FILE: SECRETS_FILE,
  KEYSTORE_PASSWORD_FILE: SECRETS_FILE,
  KEYSTORE_PASSWORD: SECRETS_FILE,
  DEPLOY_KEYSTORE_FILE: SECRETS_FILE,
  DEPLOY_KEYSTORE_PASSWORD_FILE: SECRETS_FILE,
  DEPLOY_KEYSTORE_PASSWORD: SECRETS_FILE,
  OWNER_KEYSTORE_FILE: SECRETS_FILE,
  OWNER_KEYSTORE_PASSWORD_FILE: SECRETS_FILE,
  OWNER_KEYSTORE_PASSWORD: SECRETS_FILE,
  OWNER_WALLET: SECRETS_FILE,
  OWNER_PRIVATE_KEY: SECRETS_FILE,
  WALLET: SECRETS_FILE,
  WALLET_PRIVATE_KEY: SECRETS_FILE,
  WALLET_2: SECRETS_FILE,
  WALLET_2_PRIVATE_KEY: SECRETS_FILE,
  OWNER_ADDRESS: SECRETS_FILE,
  OPERATOR_ADDRESS: SECRETS_FILE,
  DEPLOYER_ADDRESS: SECRETS_FILE,
  SWEEP_TO: SECRETS_FILE,
  SWEEP_KEEP_ETH: SECRETS_FILE,
  // RPC, RPC keys and chain endpoints.
  BASE_RPC_URL: SECRETS_FILE,
  RPC_URL: SECRETS_FILE,
  RPC_URLS: SECRETS_FILE,
  BASE_WS_RPC_URL: SECRETS_FILE,
  WS_RPC_URL: SECRETS_FILE,
  ARB_ONE_RPC: SECRETS_FILE,
  ARB_ONE_WSS: SECRETS_FILE,
  SOL_RPC: SECRETS_FILE,
  SOL_WSS: SECRETS_FILE,
  // Alerts, relay and webhooks.
  RELAY_KEEPER_TOKEN: SECRETS_FILE,
  RELAY_TOKEN: SECRETS_FILE,
  KEEPER_WEBHOOK_URL: SECRETS_FILE,
  KEEPER_WEBHOOK_TOKEN: SECRETS_FILE,
  ALERT_WEBHOOK_URL: SECRETS_FILE,
  ALERT_NTFY_URL: SECRETS_FILE,
  ALERT_NTFY_TOPIC: SECRETS_FILE,
  TELEGRAM_BOT_TOKEN: SECRETS_FILE,
  TELEGRAM_CHAT_ID: SECRETS_FILE,
  BRAIN_TOKEN: SECRETS_FILE,
  BRAIN_URL: SECRETS_FILE,
  // Supabase, database and hub.
  SUPABASE_URL: SECRETS_FILE,
  NEXT_PUBLIC_SUPABASE_URL: SECRETS_FILE,
  SUPABASE_PUBLISHABLE_KEY: SECRETS_FILE,
  SUPABASE_SECRET_KEY: SECRETS_FILE,
  SUPABASE_SERVICE_KEY: SECRETS_FILE,
  SUPABASE_SERVICE_ROLE_KEY: SECRETS_FILE,
  SUPABASE_KEY: SECRETS_FILE,
  SUPABASE_JWKS_URL: SECRETS_FILE,
  SUPABASE_KEEPER_SCHEMA: SECRETS_FILE,
  SERVICE_ROLE_KEY: SECRETS_FILE,
  DATABASE_URL: SECRETS_FILE,
  HUB_INGEST_URL: SECRETS_FILE,
  HUB_DEVICE_KEY_FILE: SECRETS_FILE,
  // Providers and explorer keys.
  ETHERSCAN_API_KEY: SECRETS_FILE,
  BASESCAN_API_KEY: SECRETS_FILE,
  ARBISCAN_API_KEY: SECRETS_FILE,
  VERIFY_API_URL: SECRETS_FILE,
  UNISWAP_API_KEY: SECRETS_FILE,
  ONEINCH_API: SECRETS_FILE,
  NODECLOUD_STAT_API: SECRETS_FILE,
  NODECLOUD_KEYS_API: SECRETS_FILE,
  NODECORE_API: SECRETS_FILE,
  COINMARKETCAP_API_KEY: SECRETS_FILE,
  CRYPTOCOMPARE_API_KEY: SECRETS_FILE,
  OPENROUTER_API_KEY: SECRETS_FILE,
  GROQ_API_KEY: SECRETS_FILE,
  GEMINI_API_KEY: SECRETS_FILE,
  AI_API_KEY: SECRETS_FILE,
  AI_BASE_URL: SECRETS_FILE,
  AI_MODEL: SECRETS_FILE,
  // Read-only dashboard.
  DASH_TOKEN: SECRETS_FILE,
  // Cloudflare and Render deployment names.
  RENDER_API_KEY: CLOUDFLARE_FILE,
  CLOUDFLARE_API_TOKEN: CLOUDFLARE_FILE,
  CLOUDFLARE_ACC_ID: CLOUDFLARE_FILE,
  CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_FILE,
  CLOUDFLARE_ACCESS_KEY_ID: CLOUDFLARE_FILE,
  CLOUDFLARE_SECRET_ACCESS_KEY: CLOUDFLARE_FILE,
  CLOUDFLARE_S3_API_ENDPOINT: CLOUDFLARE_FILE,
});

const TARGET_FILES = [SECRETS_FILE, CLOUDFLARE_FILE];
const ASSIGNMENT = /(^|\s)([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*/g;
const QUOTE_PAIRS = new Map([
  ['"', '"'],
  ["'", "'"],
  ['“', '”'],
  ['‘', '’'],
]);
const QUOTE_CHARS = /["'“”‘’]/;

/** The folder under ~/.config that holds the user env files. */
export function defaultConfigDir(options = {}) {
  const xdg = options.xdgConfigHome ?? process.env.XDG_CONFIG_HOME;
  const base =
    typeof xdg === 'string' && xdg.trim() !== '' ? xdg.trim() : join(options.home ?? homedir(), '.config');
  return join(base, 'aave-keeper');
}

/** The default input document: ~/keys.txt. */
export function defaultInputPath(options = {}) {
  return join(options.home ?? homedir(), 'keys.txt');
}

/**
 * Mask any secret value in text that could reach an error line. Known values
 * are removed whole, and any NAME=value assignment is cut after the equals.
 */
export function maskSecretValues(text, values = []) {
  let out = String(text);
  const unique = [...new Set(values)]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .sort((left, right) => right.length - left.length);
  for (const value of unique) out = out.split(value).join('***');
  return out.replace(/(^|[\s(])([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[^\n]*/g, (_match, lead, name) => `${lead}${name}=***`);
}

function refusal(message, values) {
  const error = new Error(message);
  error.secretValues = [...values];
  return error;
}

function stripSurroundingQuotes(raw) {
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if (
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === '“' && last === '”') ||
      (first === '‘' && last === '’')
    ) {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

function invalidValue(lineNumber, key, reason, candidate, seenValues) {
  if (candidate !== '') seenValues.push(candidate);
  return refusal(`line ${lineNumber} (${key}): ${reason}`, seenValues);
}

function validateValue(raw, lineNumber, key, seenValues) {
  if (raw === '') throw invalidValue(lineNumber, key, 'value is empty', raw, seenValues);
  if (/\s/.test(raw)) throw invalidValue(lineNumber, key, 'value contains whitespace', raw, seenValues);
  if (QUOTE_CHARS.test(raw)) throw invalidValue(lineNumber, key, 'value contains a quote character', raw, seenValues);
}

function readRecognizedValue(line, start, lineNumber, key, seenValues) {
  if (start >= line.length || /\s/.test(line[start])) {
    throw invalidValue(lineNumber, key, 'value is empty', '', seenValues);
  }
  const opener = line[start];
  const closer = QUOTE_PAIRS.get(opener);
  if (closer !== undefined) {
    const close = line.indexOf(closer, start + 1);
    if (close === -1) {
      throw invalidValue(lineNumber, key, 'unclosed quote', line.slice(start + 1), seenValues);
    }
    const raw = line.slice(start + 1, close);
    const after = close + 1;
    if (after < line.length && !/\s/.test(line[after])) {
      throw invalidValue(lineNumber, key, 'text after closing quote has no space', raw, seenValues);
    }
    seenValues.push(raw);
    validateValue(raw, lineNumber, key, seenValues);
    return { value: raw, end: after };
  }
  let end = start;
  while (end < line.length && !/\s/.test(line[end])) end += 1;
  const raw = line.slice(start, end);
  seenValues.push(raw);
  validateValue(raw, lineNumber, key, seenValues);
  return { value: raw, end };
}

function skipUnknownValue(line, start) {
  if (start >= line.length || /\s/.test(line[start])) return start;
  const closer = QUOTE_PAIRS.get(line[start]);
  if (closer !== undefined) {
    const close = line.indexOf(closer, start + 1);
    return close === -1 ? line.length : close + 1;
  }
  let end = start;
  while (end < line.length && !/\s/.test(line[end])) end += 1;
  return end;
}

function scanLine(line, lineNumber, collected, seenValues) {
  ASSIGNMENT.lastIndex = 0;
  let pos = 0;
  let found = false;
  while (pos < line.length) {
    ASSIGNMENT.lastIndex = pos;
    const match = ASSIGNMENT.exec(line);
    if (match === null) break;
    found = true;
    const key = match[2];
    const valueStart = match.index + match[0].length;
    if (!Object.hasOwn(RECOGNIZED_KEYS, key)) {
      collected.ignored.push({ name: key, line: lineNumber, reason: 'unrecognised name' });
      pos = Math.max(skipUnknownValue(line, valueStart), match.index + match[0].length);
      continue;
    }
    const parsed = readRecognizedValue(line, valueStart, lineNumber, key, seenValues);
    collected.entries.push({
      key,
      value: parsed.value,
      line: lineNumber,
      target: RECOGNIZED_KEYS[key],
    });
    pos = parsed.end;
  }
  if (!found) collected.ignored.push({ name: null, line: lineNumber, reason: 'no KEY=value pair' });
}

function parseDocument(text) {
  const collected = { entries: [], ignored: [] };
  const seenValues = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = lines[index] ?? '';
    const trimmed = rawLine.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    // An inline comment starts after whitespace; it is a trailing note, not a pair.
    const commentAt = rawLine.search(/(^|\s)#/);
    const line = commentAt === -1 ? rawLine : rawLine.slice(0, commentAt);
    scanLine(line, lineNumber, collected, seenValues);
  }
  const byName = new Map();
  for (const entry of collected.entries) byName.set(entry.key, entry);
  return { entries: [...byName.values()], ignored: collected.ignored, seenValues };
}

function parseExistingLine(line) {
  const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
  if (match === null) return undefined;
  return { key: match[1], raw: stripSurroundingQuotes((match[2] ?? '').trim()) };
}

/** Update existing active lines in place and append missing names at the end. */
function mergeTargetText(existingText, updates) {
  const lines =
    existingText === '' ? [] : existingText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const firstIndex = new Map();
  const duplicate = new Set();
  lines.forEach((line, index) => {
    const parsed = parseExistingLine(line);
    if (parsed === undefined) return;
    if (firstIndex.has(parsed.key)) duplicate.add(index);
    else firstIndex.set(parsed.key, index);
  });

  const statuses = [];
  for (const { key, value } of updates) {
    const at = firstIndex.get(key);
    if (at === undefined) {
      lines.push(`${key}=${value}`);
      firstIndex.set(key, lines.length - 1);
      statuses.push({ name: key, status: 'ADDED' });
      continue;
    }
    const current = parseExistingLine(lines[at] ?? '');
    if (current !== undefined && current.raw === value) {
      statuses.push({ name: key, status: 'UNCHANGED' });
      continue;
    }
    lines[at] = `${key}=${value}`;
    statuses.push({ name: key, status: 'UPDATED' });
  }

  const kept = lines.filter((_line, index) => !duplicate.has(index));
  return { text: kept.length === 0 ? '' : `${kept.join('\n')}\n`, statuses };
}

/**
 * Import one document into the two user env files. Validation finishes before
 * anything is created or written; the returned report carries names, statuses,
 * line numbers and paths only, never a value.
 */
function describeMode(mode) {
  return `0${(mode & 0o777).toString(8).padStart(3, '0')}`;
}

/** Refuse a path that is a symlink; the import must never follow one. */
function assertNotSymlink(path, label) {
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined;
    throw refusal(`${label} could not be inspected: ${path} (${error instanceof Error ? error.message : String(error)})`, []);
  }
  if (info.isSymbolicLink()) {
    throw refusal(`${label} is a symlink and is refused: ${path}`, []);
  }
  return info;
}

/** Existing target files are repaired to mode 600; anything else is refused. */
function readExistingTarget(path, label) {
  const info = assertNotSymlink(path, label);
  if (info === undefined) return '';
  if (!info.isFile()) throw refusal(`${label} is not a regular file: ${path}`, []);
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw refusal(`${label} could not be read: ${path} (${error instanceof Error ? error.message : String(error)})`, []);
  }
}

function assertConfigDir(configDir) {
  const existing = assertNotSymlink(configDir, 'config directory');
  if (existing !== undefined) {
    if (!existing.isDirectory()) throw refusal(`config directory is not a directory: ${configDir}`, []);
    if ((existing.mode & 0o077) !== 0) {
      try {
        chmodSync(configDir, CONFIG_DIR_MODE);
      } catch (error) {
        throw refusal(
          `config directory mode is too open (${describeMode(existing.mode)}) and could not be set to 700: ${configDir} (${error instanceof Error ? error.message : String(error)})`,
          [],
        );
      }
    }
    const repaired = statSync(configDir);
    if ((repaired.mode & 0o777) !== CONFIG_DIR_MODE) {
      throw refusal(`config directory could not be kept at mode 700: ${configDir}`, []);
    }
  }
}

export function importSecretDocument(options = {}) {
  const source = options.source ?? defaultInputPath(options);
  const sourceInfo = assertNotSymlink(source, 'input file');
  if (sourceInfo === undefined) throw refusal(`input file not found: ${source}`, []);
  if (!sourceInfo.isFile()) throw refusal(`input file is not a regular file: ${source}`, []);
  if ((sourceInfo.mode & 0o077) !== 0) {
    throw refusal(
      `input file permissions are too open (${describeMode(sourceInfo.mode)}); run chmod 600 ${JSON.stringify(source)} and retry`,
      [],
    );
  }
  let text;
  try {
    text = readFileSync(source, 'utf8');
  } catch (error) {
    // The refusal names the path and the read error; no value was read.
    throw refusal(`input file could not be read: ${source} (${error instanceof Error ? error.message : String(error)})`, []);
  }
  if (text.trim() === '') throw refusal(`input file is empty: ${source}`, []);

  const parsed = parseDocument(text);
  if (parsed.entries.length === 0) {
    throw refusal(`input file holds zero recognised names: ${source}`, parsed.seenValues);
  }

  const configDir = options.configDir ?? defaultConfigDir(options);
  const updatesByFile = new Map(TARGET_FILES.map((file) => [file, []]));
  for (const entry of parsed.entries) updatesByFile.get(entry.target).push({ key: entry.key, value: entry.value });

  const statusByName = new Map();
  const writes = [];
  for (const file of TARGET_FILES) {
    const updates = updatesByFile.get(file);
    if (updates.length === 0) continue;
    const path = join(configDir, file);
    const existingText = readExistingTarget(path, `target file ${file}`);
    const merged = mergeTargetText(existingText, updates);
    for (const status of merged.statuses) statusByName.set(status.name, { status: status.status, target: path });
    writes.push({ path, text: merged.text });
  }

  assertConfigDir(configDir);
  mkdirSync(configDir, { recursive: true, mode: CONFIG_DIR_MODE });
  chmodSync(configDir, CONFIG_DIR_MODE);
  const temps = [];
  let cleanupWarning = '';
  try {
    for (const write of writes) {
      const temp = `${write.path}.tmp-${process.pid}`;
      const fd = openSync(
        temp,
        fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0),
        SECRET_FILE_MODE,
      );
      try {
        writeSync(fd, write.text, null, 'utf8');
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      chmodSync(temp, SECRET_FILE_MODE);
      temps.push({ temp, path: write.path });
    }
    for (const { temp, path } of temps) {
      renameSync(temp, path);
      chmodSync(path, SECRET_FILE_MODE);
    }
  } catch (error) {
    for (const { temp } of temps) {
      try {
        if (existsSync(temp)) unlinkSync(temp);
      } catch (cleanupError) {
        const reason = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
        cleanupWarning += `; temp cleanup FAILED for ${temp}: ${reason}`;
      }
    }
    if (error && error.secretValues) throw error;
    throw refusal(
      `could not write the secret files: ${error instanceof Error ? error.message : String(error)}${cleanupWarning}`,
      [],
    );
  }

  const results = [];
  for (const entry of parsed.entries) {
    const status = statusByName.get(entry.key);
    results.push({
      name: entry.key,
      status: status?.status ?? 'UNCHANGED',
      target: status?.target,
      line: entry.line,
      reason: status?.target ?? '',
    });
  }
  for (const item of parsed.ignored) {
    results.push({
      name: item.name,
      status: 'IGNORED',
      line: item.line,
      reason: item.reason,
    });
  }
  results.sort((left, right) => left.line - right.line);

  const count = (status) => results.filter((item) => item.status === status).length;
  return {
    source,
    configDir,
    results,
    counts: {
      added: count('ADDED'),
      updated: count('UPDATED'),
      unchanged: count('UNCHANGED'),
      ignored: count('IGNORED'),
    },
    files: writes.map((write) => ({ path: write.path, mode: SECRET_FILE_MODE })),
  };
}

function formatResult(item) {
  if (item.status === 'IGNORED') {
    if (item.name === null || item.name === undefined) {
      return `IGNORED line ${item.line}: ${item.reason}`;
    }
    return `IGNORED ${item.name} (line ${item.line}): ${item.reason}`;
  }
  return `${item.status} ${item.name} -> ${item.target}`;
}

function expandHome(path) {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return path;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1) {
    console.error('usage: node scripts/import-secrets.mjs [path-to-keys-file]');
    process.exitCode = 1;
    return;
  }
  const source = args[0] === undefined ? undefined : expandHome(args[0]);
  try {
    const report = importSecretDocument(source === undefined ? {} : { source });
    console.log(`import-secrets: ${report.source}`);
    for (const item of report.results) console.log(formatResult(item));
    console.log(
      `summary: ${report.counts.added} added, ${report.counts.updated} updated, ${report.counts.unchanged} unchanged, ${report.counts.ignored} ignored; files mode 600, no values printed.`,
    );
  } catch (error) {
    const values = Array.isArray(error?.secretValues) ? error.secretValues : [];
    const message = error instanceof Error ? error.message : String(error);
    console.error(`import-secrets: REFUSED: ${maskSecretValues(message, values)}`);
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) main();
