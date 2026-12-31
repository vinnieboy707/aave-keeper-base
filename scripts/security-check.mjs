#!/usr/bin/env node
// PURPOSE: Operator script that runs security check for aave-keeper-base.
/**
 * Security hygiene that has to hold before every run. Offline and read-only:
 *
 *   npm run check:security
 *
 * It answers five questions a bank's change control would ask:
 *   1. Is the dependency tree reproducible from the committed lockfile, with an
 *      integrity hash for every direct dependency?
 *   2. Can a secret file be read by another user on this host?
 *   3. Is `.env` (and the runtime state) actually ignored by git?
 *   4. Is a private key pasted anywhere it could be committed?
 *   5. Is a build output or dependency folder tracked, which would leak whatever
 *      was in it at the time?
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const failures = [];
const warnings = [];
const fail = (message) => failures.push(message);
const warn = (message) => warnings.push(message);

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    warn(`git ${args[0] ?? ''} could not run: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    return undefined;
  }
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'out' || name === 'cache' || name === 'build') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 1. Reproducible dependencies ---------------------------------------------------
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = existsSync('package-lock.json') ? JSON.parse(readFileSync('package-lock.json', 'utf8')) : undefined;
if (lock === undefined) {
  fail('package-lock.json is missing: dependencies are not reproducible');
} else {
  if (lock.lockfileVersion !== 3) warn(`lockfileVersion ${lock.lockfileVersion}, expected 3`);
  const direct = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  for (const [name, spec] of Object.entries(direct)) {
    const entry = lock.packages?.[`node_modules/${name}`];
    if (entry === undefined) {
      fail(`dependency ${name} is in package.json but not resolved in the lockfile`);
      continue;
    }
    if (typeof entry.version !== 'string') fail(`dependency ${name} has no locked version`);
    if (typeof entry.integrity !== 'string' && entry.link !== true) {
      fail(`dependency ${name} has no integrity hash: a registry could swap the tarball`);
    }
    // A range is acceptable only because `npm ci` installs the locked version;
    // say so out loud rather than pretending the spec pins anything.
    if (/^[\^~*]|latest/.test(spec)) warn(`${name} is specified as "${spec}"; the lockfile is the actual pin`);
  }
}

// 2. Secret file permissions -----------------------------------------------------
for (const file of ['.env', '.env.local']) {
  if (!existsSync(file)) continue;
  const mode = statSync(file).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    fail(`${file} is mode ${mode.toString(8)}; another user on this host can read the key. Run: chmod 600 ${file}`);
  }
}

// 3. Ignore rules ----------------------------------------------------------------
const gitignore = existsSync('.gitignore') ? readFileSync('.gitignore', 'utf8') : '';
for (const pattern of ['.env', 'state/', 'logs/']) {
  if (!gitignore.split('\n').some((line) => line.trim() === pattern)) fail(`.gitignore does not ignore ${pattern}`);
}
const trackedEnv = git(['ls-files', '--error-unmatch', '.env']);
if (trackedEnv !== undefined && trackedEnv !== '') fail('.env is tracked by git: the key is in the repository history');

// 4. Private keys pasted somewhere committable -----------------------------------
const suspicious = /(?:PRIVATE_KEY|MNEMONIC|SEED_PHRASE)\s*[=:]\s*["']?(?:0x)?[0-9a-fA-F]{64}\b/;
for (const file of walk('.')) {
  if (file.endsWith('.jsonl') || file.includes('/docs/api/') || file.includes('/docs/etherscan/')) continue;
  if (file === '.env' || file === '.env.local') continue; // checked by permissions, never printed
  if (!/\.(ts|js|mjs|cjs|json|md|yml|yaml|sh|sol|toml|example)$/.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
      } catch (err) {
      // A file that cannot be read is exactly where a pasted key could hide, so
      // skipping it would make the scan report a clean tree it never saw.
      fail(`could not read ${file} while scanning for pasted keys: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (suspicious.test(text)) fail(`${file} contains something shaped like a private key`);
}

// 5. Nothing heavy or generated is tracked --------------------------------------
const tracked = git(['ls-files']) ?? '';
for (const forbidden of ['node_modules/', 'contracts/build/', 'contracts/out/', 'contracts/cache/', 'logs/', 'state/']) {
  if (tracked.split('\n').some((line) => line.startsWith(forbidden))) {
    fail(`${forbidden} is tracked by git; build output and runtime state do not belong in the repository`);
  }
}

// Report ------------------------------------------------------------------------
for (const message of warnings) console.log(`WARN  ${message}`);
if (failures.length > 0) {
  console.error(`\n${failures.length} security hygiene failure(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log(`security hygiene OK: lockfile integrity, secret permissions, ignore rules, no pasted keys${warnings.length > 0 ? `, ${warnings.length} warning(s)` : ''}`);
}
