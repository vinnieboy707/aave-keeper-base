#!/usr/bin/env node
/**
 * The layer gate.
 *
 *   npm run check:secrets
 *
 * `src/secrets.ts` reads a file outside the repository. That is the whole design,
 * and this gate is what keeps it true:
 *
 *   1. `.gitignore` covers `.env`, `.env.local` and `secrets.env`, so a user file
 *      that somehow landed inside a checkout still cannot be committed;
 *   2. neither `.env` nor `.env.local` is tracked;
 *   3. the user-level file, if it exists, is mode 600 and is not tracked (and is
 *      ignored if it lives inside this checkout through XDG_CONFIG_HOME);
 *   4. the same file, when present, parses: a malformed secrets file is a
 *      configuration bug, not an empty one.
 *
 * It prints paths, modes and key counts. It never reads a value into output.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { parseEnvText, SECRET_FILE_MODE, userSecretsPath } from '../src/secrets.js';

const failures: string[] = [];
const fail = (message: string): void => {
  failures.push(message);
};

/** Exit status of a git command, or `undefined` when git itself is unavailable. */
function gitOk(args: string[]): boolean | undefined {
  try {
    execFileSync('git', args, { stdio: 'ignore' });
    return true;
  } catch (err) {
    // strict: a non-zero exit is the answer for check-ignore/ls-files; a missing
    // git binary is reported separately rather than read as "not tracked".
    if (typeof (err as { status?: unknown }).status === 'number') return false;
    return undefined;
  }
}

const gitAvailable = gitOk(['--version']) === true;

// 1. Ignore rules ---------------------------------------------------------------
const gitignore = existsSync('.gitignore') ? readFileSync('.gitignore', 'utf8') : '';
const patterns = gitignore.split('\n').map((line) => line.trim());
for (const pattern of ['.env', '.env.local', 'secrets.env']) {
  if (!patterns.includes(pattern)) fail(`.gitignore does not ignore ${pattern}`);
}

// 2. The project env files are untracked ---------------------------------------
for (const file of ['.env', '.env.local']) {
  if (!gitAvailable) {
    fail('git is not available, so the tracked-file check could not run');
    break;
  }
  if (gitOk(['ls-files', '--error-unmatch', file]) === true) {
    fail(`${file} is tracked by git: a secret in the repository is a secret published`);
  }
}

// 3. The user-level file --------------------------------------------------------
const userFile = userSecretsPath();
const userPath = resolve(userFile);
const root = resolve('.');
const insideRepo = userPath === root || userPath.startsWith(`${root}${sep}`);

let userKeys = 0;
if (existsSync(userPath)) {
  const mode = statSync(userPath).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    fail(`${userFile} is mode ${mode.toString(8)}; another local user can read it. Run: chmod 600 ${userFile}`);
  }
  try {
    userKeys = parseEnvText(readFileSync(userPath, 'utf8')).length;
  } catch (err) {
    // strict: the file's location is named; its contents never are.
    fail(`${userFile} could not be read as a secrets file (${err instanceof Error ? err.message : String(err)})`);
  }
  if (insideRepo && gitAvailable) {
    const rel = relative(root, userPath);
    if (gitOk(['ls-files', '--error-unmatch', rel]) === true) {
      fail(`${userFile} is tracked by git: the user secrets file must stay outside the repository`);
    }
    if (gitOk(['check-ignore', '--quiet', rel]) === false) {
      fail(`${rel} is inside the checkout but not ignored: add secrets.env to .gitignore`);
    }
  }
}

// Report ------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} secrets-layer failure(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  const where = insideRepo ? 'inside the checkout and ignored' : 'outside the repository';
  const state = existsSync(userPath) ? `mode ${SECRET_FILE_MODE.toString(8)}, ${userKeys} key(s) set, ${where}` : 'not created yet';
  console.log(
    `secrets layer OK: ${userFile} ${state}; .env and .env.local ignored${gitAvailable ? ' and untracked' : ''}`,
  );
}
