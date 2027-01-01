// PURPOSE: The one place a secret is found, and the one order the layers are tried.
/**
 * The one place a secret is found, and the one order the layers are tried.
 *
 * A setting can arrive from five places. Highest first:
 *
 *   1. the real environment (a project secret, a shell export, a CI variable)
 *   2. the project `.env.local` in the checkout
 *   3. the user-level file, `$XDG_CONFIG_HOME/aave-keeper/secrets.env`
 *      (default `~/.config/aave-keeper/secrets.env`), mode 600, filled once
 *      and reused by every clone on the machine
 *   4. the project `.env` in the checkout
 *   5. the defaults written in `.env.example`
 *
 * Every entry point calls `loadEnvLayers()` (directly, or through `loadDotEnv`
 * in `src/config.ts`), so there is no second loader with a different order. The
 * loader only fills names that are still unset, which is what makes the order
 * real: a value already present from a higher layer is never overwritten.
 *
 * The file format is the familiar `KEY=VALUE`, comments start with `#`, and a
 * value may be wrapped in matching single or double quotes. Nothing here prints
 * a value: the import report and `npm run status` name keys and layers only.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** Where a setting came from. `default` means `.env.example`. */
export type SecretLayer = 'environment' | 'local' | 'user' | 'project' | 'default';

export interface EnvEntry {
  key: string;
  /** The right-hand side as written, with matching surrounding quotes removed. */
  raw: string;
  /** 1-based line number, for pointing at a malformed file without quoting it. */
  line: number;
}

export interface EnvLayers {
  localFile: string;
  userFile: string;
  projectFile: string;
  exampleFile: string;
  /** Keys this load supplied, and the layer that supplied each. */
  origins: Map<string, SecretLayer>;
  localKeys: string[];
  userKeys: string[];
  projectKeys: string[];
  exampleKeys: string[];
}

export const USER_CONFIG_DIR = 'aave-keeper';
export const USER_SECRETS_NAME = 'secrets.env';
export const SECRET_FILE_MODE = 0o600;
export const USER_DIR_MODE = 0o700;

export interface SecretPathOptions {
  home?: string;
  xdgConfigHome?: string;
}

/**
 * The user-level file: one per machine, outside every checkout, so `git clone`
 * never asks for credentials and no clone can commit it.
 */
export function userSecretsPath(options: SecretPathOptions = {}): string {
  const xdg = options.xdgConfigHome ?? process.env.XDG_CONFIG_HOME;
  const base =
    xdg !== undefined && xdg.trim() !== '' ? xdg.trim() : join(options.home ?? homedir(), '.config');
  return join(base, USER_CONFIG_DIR, USER_SECRETS_NAME);
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1);
  }
  return value;
}

/** Active `KEY=VALUE` lines, in file order. Comments, blanks and junk are skipped. */
export function parseEnvText(text: string): EnvEntry[] {
  const entries: EnvEntry[] = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    entries.push({ key, raw: unquote(line.slice(eq + 1).trim()), line: index + 1 });
  }
  return entries;
}

/**
 * Every key a file documents, including the commented-out ones. `.env.example`
 * is the register of the variable surface, so this is what "how many keys" means.
 */
export function documentedKeys(text: string): string[] {
  const keys = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*#?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (match?.[1] !== undefined) keys.add(match[1]);
  }
  return [...keys];
}

/** `your-key-here`, `<key>`, `changeme`: template values, not settings. */
export function isPlaceholderValue(value: string): boolean {
  return /^<.*>$/.test(value) || /^your[-_ ]/i.test(value) || /^(changeme|todo|xxx+)$/i.test(value);
}

function readEntries(file: string): EnvEntry[] {
  if (!existsSync(file)) return [];
  return parseEnvText(readFileSync(file, 'utf8'));
}

export interface LoadSecretsOptions extends SecretPathOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  exampleFile?: string;
}

/**
 * Keys a previous load placed, kept so `secretLayer()` can still name the layer
 * after the value has moved into `process.env` and the original file no longer
 * looks like its source. Never holds a value.
 */
let knownOrigins = new Map<string, SecretLayer>();

export function resetSecretLayers(): void {
  knownOrigins = new Map<string, SecretLayer>();
}

/**
 * Fill every still-unset variable from the layers below the environment.
 *
 * A blank environment variable does not count as set, so `KEY=` exported by a
 * shell cannot hide a real value in a file. Placeholders are skipped for the
 * same reason a copied template must never shadow a real setting.
 */
export function loadEnvLayers(options: LoadSecretsOptions = {}): EnvLayers {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const localFile = join(cwd, '.env.local');
  const userFile = userSecretsPath(options);
  const projectFile = join(cwd, '.env');
  const exampleFile = options.exampleFile ?? join(cwd, '.env.example');

  const layers: { layer: SecretLayer; file: string }[] = [
    { layer: 'local', file: localFile },
    { layer: 'user', file: userFile },
    { layer: 'project', file: projectFile },
    { layer: 'default', file: exampleFile },
  ];

  const origins = new Map<string, SecretLayer>();
  const keysByLayer = new Map<SecretLayer, string[]>();
  for (const { layer, file } of layers) {
    const entries = readEntries(file);
    keysByLayer.set(layer, entries.map((entry) => entry.key));
    for (const entry of entries) {
      const existing = env[entry.key]?.trim();
      if (existing !== undefined && existing !== '') continue;
      if (entry.raw === '' || isPlaceholderValue(entry.raw)) continue;
      env[entry.key] = entry.raw;
      origins.set(entry.key, layer);
      knownOrigins.set(entry.key, layer);
    }
  }

  return {
    localFile,
    userFile,
    projectFile,
    exampleFile,
    origins,
    localKeys: keysByLayer.get('local') ?? [],
    userKeys: keysByLayer.get('user') ?? [],
    projectKeys: keysByLayer.get('project') ?? [],
    exampleKeys: keysByLayer.get('default') ?? [],
  };
}

/**
 * Which layer supplied `name`, for `npm run status`. `undefined` means the name
 * is set nowhere, which is a different answer from "the built-in default".
 */
export function secretLayer(name: string, env: NodeJS.ProcessEnv = process.env): SecretLayer | undefined {
  const recorded = knownOrigins.get(name);
  if (recorded !== undefined) return recorded;
  const raw = env[name]?.trim();
  return raw !== undefined && raw !== '' ? 'environment' : undefined;
}

/** The user file's content: `.env.example` with every assignment commented out. */
export function commentedTemplate(exampleText: string): string {
  const header = [
    '# aave-keeper — user secrets for this machine, shared by every clone.',
    '# Created at mode 600 by `npm run env:init`. Fill in the keys you have.',
    '# Precedence: real environment > .env.local > this file > the project .env > .env.example.',
    '# Every line below starts commented out, so this file overrides nothing',
    '# until you uncomment it. It lives outside the repository and is never',
    '# committed; the gate `npm run check:secrets` enforces that.',
    '',
  ].join('\n');
  const body = exampleText
    .split(/\r?\n/)
    .map((line) => (/^[A-Za-z_][A-Za-z0-9_]*=/.test(line) ? `# ${line}` : line))
    .join('\n');
  return `${header}${body.endsWith('\n') ? body : `${body}\n`}`;
}

function tightened(file: string): number {
  const mode = statSync(file).mode & 0o777;
  if ((mode & 0o077) !== 0) chmodSync(file, SECRET_FILE_MODE);
  return statSync(file).mode & 0o777;
}

export interface InitResult {
  projectFile: string;
  projectCreated: boolean;
  userFile: string;
  userCreated: boolean;
  userMode: number;
  documentedKeys: number;
}

/**
 * Create the project `.env`, then the user-level file, without ever replacing a
 * file that already exists: the user file may hold the only copy of a key.
 */
export function initializeSecrets(options: LoadSecretsOptions = {}): InitResult {
  const cwd = options.cwd ?? process.cwd();
  const projectFile = join(cwd, '.env');
  const exampleFile = options.exampleFile ?? join(cwd, '.env.example');
  if (!existsSync(exampleFile)) {
    throw new Error(`${exampleFile} is missing, so there is nothing to copy; restore it from the repository`);
  }
  const exampleText = readFileSync(exampleFile, 'utf8');

  let projectCreated = false;
  if (existsSync(projectFile)) {
    tightened(projectFile);
  } else {
    copyFileSync(exampleFile, projectFile);
    chmodSync(projectFile, SECRET_FILE_MODE);
    projectCreated = true;
  }

  const userFile = userSecretsPath(options);
  let userCreated = false;
  if (existsSync(userFile)) {
    tightened(userFile);
  } else {
    mkdirSync(dirname(userFile), { recursive: true, mode: USER_DIR_MODE });
    writeFileSync(userFile, commentedTemplate(exampleText), { mode: SECRET_FILE_MODE });
    chmodSync(userFile, SECRET_FILE_MODE);
    userCreated = true;
  }

  return {
    projectFile,
    projectCreated,
    userFile,
    userCreated,
    userMode: statSync(userFile).mode & 0o777,
    documentedKeys: documentedKeys(exampleText).length,
  };
}

export interface MergeResult {
  text: string;
  added: string[];
  changed: string[];
  unchanged: number;
}

/**
 * Upsert `incoming` into `targetText`, keeping comments, order and unrelated
 * lines. A key appears once afterwards: the first active line is updated and
 * later duplicates are dropped, because the loader reads the first one.
 */
export function mergeEnvText(targetText: string, incoming: readonly EnvEntry[]): MergeResult {
  const lines =
    targetText === '' ? [] : targetText.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const firstLine = new Map<string, number>();
  const duplicate = new Set<number>();

  const keyOf = (line: string): string | undefined => {
    if (line.trim().startsWith('#')) return undefined;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    return match?.[1];
  };

  lines.forEach((line, index) => {
    const key = keyOf(line);
    if (key === undefined) return;
    if (firstLine.has(key)) duplicate.add(index);
    else firstLine.set(key, index);
  });

  const added: string[] = [];
  const changed: string[] = [];
  const unchanged = new Set<string>();

  for (const entry of incoming) {
    const at = firstLine.get(entry.key);
    if (at === undefined) {
      lines.push(`${entry.key}=${entry.raw}`);
      firstLine.set(entry.key, lines.length - 1);
      if (!added.includes(entry.key)) added.push(entry.key);
      continue;
    }
    const line = lines[at] ?? '';
    const current = unquote(line.slice(line.indexOf('=') + 1).trim());
    if (current === entry.raw) {
      unchanged.add(entry.key);
      continue;
    }
    lines[at] = `${entry.key}=${entry.raw}`;
    if (!changed.includes(entry.key)) changed.push(entry.key);
  }

  const kept = lines.filter((_line, index) => !duplicate.has(index));
  return { text: `${kept.join('\n')}\n`, added, changed, unchanged: unchanged.size };
}

export interface FileSecretValue {
  layer: 'local' | 'user' | 'project' | 'default';
  file: string;
  value: string;
}

/**
 * Every value the file layers hold for `name`, with the layer and the path.
 *
 * `loadEnvLayers` fills one value and forgets the others, which is right for a
 * setting and wrong for an identity: when two files hold two different contract
 * addresses, the losing one must be named, not silently ignored. Only active,
 * non-placeholder assignments count, so a comment or a template value in
 * `.env.example` is not a disagreement.
 */
export function fileSecretValues(name: string, options: LoadSecretsOptions = {}): FileSecretValue[] {
  const cwd = options.cwd ?? process.cwd();
  const files: { layer: FileSecretValue['layer']; file: string }[] = [
    { layer: 'local', file: join(cwd, '.env.local') },
    { layer: 'user', file: userSecretsPath(options) },
    { layer: 'project', file: join(cwd, '.env') },
    { layer: 'default', file: options.exampleFile ?? join(cwd, '.env.example') },
  ];

  const out: FileSecretValue[] = [];
  for (const { layer, file } of files) {
    for (const entry of readEntries(file)) {
      if (entry.key !== name) continue;
      if (entry.raw === '' || isPlaceholderValue(entry.raw)) continue;
      out.push({ layer, file, value: entry.raw });
    }
  }
  return out;
}

export interface ImportSummary {
  target: string;
  added: string[];
  changed: string[];
  unchanged: number;
  backupFile?: string;
}

/**
 * Merge an exported `.env`-style file into the user-level file. The previous
 * contents are kept as `<file>.bak` at mode 600 as well; that backup holds the
 * same secrets, so it gets the same permissions.
 *
 * The summary carries key names and counts only. No caller can print a value by
 * accident, because none is returned.
 */
export function importSecrets(options: { source: string; target?: string }): ImportSummary {
  const target = options.target ?? userSecretsPath();
  if (!existsSync(options.source)) {
    throw new Error(`the file to import does not exist: ${options.source}`);
  }
  if (resolve(options.source) === resolve(target)) {
    throw new Error('the file to import is the user secrets file itself');
  }
  const incoming = parseEnvText(readFileSync(options.source, 'utf8')).filter(
    (entry) => entry.raw !== '' && !isPlaceholderValue(entry.raw),
  );
  if (incoming.length === 0) {
    throw new Error(`${options.source} has no KEY=VALUE settings to import`);
  }

  const previous = existsSync(target) ? readFileSync(target, 'utf8') : '';
  const merged = mergeEnvText(previous, incoming);

  mkdirSync(dirname(target), { recursive: true, mode: USER_DIR_MODE });
  let backupFile: string | undefined;
  if (existsSync(target)) {
    backupFile = `${target}.bak`;
    copyFileSync(target, backupFile);
    chmodSync(backupFile, SECRET_FILE_MODE);
  }

  // Write beside the target and rename: a crash mid-write leaves the old file
  // intact instead of a truncated secrets file.
  const temp = `${target}.tmp-${process.pid}`;
  writeFileSync(temp, merged.text, { mode: SECRET_FILE_MODE });
  chmodSync(temp, SECRET_FILE_MODE);
  renameSync(temp, target);
  chmodSync(target, SECRET_FILE_MODE);

  return {
    target,
    added: merged.added,
    changed: merged.changed,
    unchanged: merged.unchanged,
    ...(backupFile === undefined ? {} : { backupFile }),
  };
}
