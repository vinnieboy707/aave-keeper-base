#!/usr/bin/env node
// PURPOSE: Operator script that runs device report for aave-keeper-base.
/**
 * Device report: one command, no arguments, reads real state and prints a block.
 *
 *   npm run device:report
 *
 * It prints which machine this is (phone Termux or Linux laptop), the host,
 * user, shell, terminal app when known, node version, repo path, git branch and
 * short commit, and whether each secret name is present or missing in
 * ~/.config/aave-keeper/secrets.env and the repo .env. It never prints a
 * secret value. A failed repo or git read prints FAILED and exits non-zero.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const KEY_NAMES = ['PRIVATE_KEY', 'KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN'];
const KEY_ALIASES = {
  PRIVATE_KEY: ['OPERATER_OF_KEEPER_PRIVATE_KEY', 'PRIVATE_KEY'],
  KEEPER_WEBHOOK_URL: ['KEEPER_WEBHOOK_URL'],
  KEEPER_WEBHOOK_TOKEN: ['RELAY_KEEPER_TOKEN', 'KEEPER_WEBHOOK_TOKEN'],
};
const failures = [];

function fail(message) {
  failures.push(message);
}

function isTermux(env) {
  const version = (env.TERMUX_VERSION ?? '').trim();
  const prefix = env.PREFIX ?? '';
  return version !== '' || prefix.includes('com.termux');
}

function terminalApp(env) {
  const parts = [];
  if ((env.TERM_PROGRAM ?? '') !== '') parts.push(`TERM_PROGRAM=${env.TERM_PROGRAM}`);
  if ((env.TERM ?? '') !== '') parts.push(`TERM=${env.TERM}`);
  if ((env.XDG_CURRENT_DESKTOP ?? '') !== '') parts.push(`XDG_CURRENT_DESKTOP=${env.XDG_CURRENT_DESKTOP}`);
  return parts.length > 0 ? parts.join(' ') : 'unknown';
}

/** Names defined with a non-empty value in any of the given env files. */
function presentNames(files) {
  const present = new Set();
  for (const file of files) {
    if (!existsSync(file)) continue;
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'read error';
      fail(`cannot read ${file}: ${code}`);
      continue;
    }
    for (const line of text.split('\n')) {
      const match = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (match === null) continue;
      const name = match[1];
      let value = (match[2] ?? '').trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1).trim();
      }
      if (name !== undefined && value !== '') present.add(name);
    }
  }
  return present;
}

function homeDirectory(env) {
  const home = (env.HOME ?? '').trim();
  if (home !== '') return home;
  try {
    return homedir();
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'no home';
    fail(`cannot read the home directory: ${code}`);
    return '';
  }
}

function readGit(root) {
  if (!existsSync(root)) {
    fail(`repo path cannot be read: ${root}`);
    return { branch: '', commit: '' };
  }
  let isDirectory = false;
  try {
    isDirectory = statSync(root).isDirectory();
    readdirSync(root);
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'read error';
    fail(`repo path cannot be read: ${root}: ${code}`);
    return { branch: '', commit: '' };
  }
  if (!isDirectory) {
    fail(`repo path is not a directory: ${root}`);
    return { branch: '', commit: '' };
  }
  const branchRun = spawnSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' });
  const commitRun = spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  const branch = (branchRun.stdout ?? '').trim();
  const commit = (commitRun.stdout ?? '').trim();
  if (branchRun.status !== 0 || branch === '' || commitRun.status !== 0 || commit === '') {
    const detail = (branchRun.stderr ?? commitRun.stderr ?? '').trim().split('\n')[0] ?? '';
    fail(`git cannot be read in ${root}${detail === '' ? '' : `: ${detail}`}`);
    return { branch: '', commit: '' };
  }
  return { branch, commit };
}

function main() {
  const env = process.env;
  const device = isTermux(env) ? 'phone-termux' : 'linux-terminal';

  let host = '';
  try {
    host = hostname();
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'read error';
    fail(`host name cannot be read: ${code}`);
  }
  if (host === '') {
    if (!failures.some((message) => message.startsWith('host name cannot be read'))) {
      fail('host name cannot be read: empty value');
    }
  }

  let user = '';
  try {
    user = userInfo().username;
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'read error';
    fail(`user cannot be read: ${code}`);
  }
  if (user === '' && !failures.some((message) => message.startsWith('user cannot be read'))) {
    fail('user cannot be read: empty value');
  }

  const shell = (env.SHELL ?? '').trim() !== '' ? env.SHELL : 'unknown';
  const home = homeDirectory(env);
  const files = [];
  if (home !== '') {
    files.push(join(home, '.config', 'aave-keeper', 'secrets.env'));
  }
  files.push(join(ROOT, '.env'));
  const present = presentNames(files);
  const { branch, commit } = readGit(ROOT);

  console.log(`DEVICE: ${device}`);
  console.log(`host: ${host === '' ? 'FAILED' : host}`);
  console.log(`user: ${user === '' ? 'FAILED' : user}`);
  console.log(`shell: ${shell}`);
  console.log(`terminal app: ${terminalApp(env)}`);
  console.log(`node version: ${process.version}`);
  console.log(`repo path: ${ROOT}`);
  console.log(`git: ${branch === '' || commit === '' ? 'none' : `${branch} ${commit}`}`);
  console.log(
    `keys: ${KEY_NAMES.map((name) => `${name} ${KEY_ALIASES[name].some((alias) => present.has(alias)) ? 'present' : 'missing'}`).join(', ')}`,
  );
  console.log(`SUPABASE_URL ${present.has('SUPABASE_URL') ? 'present' : 'missing'}`);

  if (failures.length > 0) {
    for (const message of failures) console.log(`FAILED: ${message}`);
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main();
}

export { isTermux, presentNames, terminalApp };
