// PURPOSE: Test file that checks terminals.test for aave-keeper-base.
/**
 * Machine labels, device report and Termux-only guards.
 *
 * The phone runs Termux and the laptop runs the Ubuntu desktop Terminal. Every
 * command names its machine. This test proves the device report prints the real
 * machine and the key names present or missing with no value, that phone-only
 * scripts refuse on a non-Termux environment with the exact message and exit
 * non-zero, that the command gate fails when a deploy/termux script lacks the
 * guard, that the command gate fails when a wake lock call comes back in a
 * script or npm script, and that the docs gate fails when a command block in
 * the five listed docs has no Machine tag or puts pkg install or termux-api
 * under a tag other than PHONE.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const DEVICE_SCRIPT = fileURLToPath(new URL('../scripts/device-report.mjs', import.meta.url));
const COMMAND_CHECK = fileURLToPath(new URL('../scripts/command-line-check.mjs', import.meta.url));
const DOCS_CHECK = fileURLToPath(new URL('../scripts/docs-check.mjs', import.meta.url));
const TERMINALS_DOC = fileURLToPath(new URL('../docs/TERMINALS.md', import.meta.url));
const AGENTS_DOC = fileURLToPath(new URL('../AGENTS.md', import.meta.url));
const TERMUX_ONLY_MESSAGE =
  'This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.';

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function run(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): { status: number | null; stdout: string; stderr: string; output: string } {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return { status: result.status, stdout, stderr, output: `${stdout}${stderr}` };
}

function cleanDeviceEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of ['TERMUX_VERSION', 'PREFIX', 'TERM_PROGRAM', 'TERM', 'XDG_CURRENT_DESKTOP']) delete env[name];
  for (const [name, value] of Object.entries(extra)) env[name] = value;
  return env;
}

function writeTempRepoWithEnv(envText: string): string {
  const repo = tempDir('device-report-repo-');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  copyFileSync(DEVICE_SCRIPT, join(repo, 'scripts', 'device-report.mjs'));
  writeFileSync(join(repo, '.env'), envText);
  const init = run('git', ['init', '-q'], repo);
  assert.equal(init.status, 0, `git init must work in the temp repo: ${init.output}`);
  const add = run('git', ['add', '.'], repo);
  assert.equal(add.status, 0, `git add must work in the temp repo: ${add.output}`);
  const commit = run(
    'git',
    ['-c', 'user.email=test@example.test', '-c', 'user.name=Test', 'commit', '-q', '-m', 'init'],
    repo,
  );
  assert.equal(commit.status, 0, `git commit must work in the temp repo: ${commit.output}`);
  return repo;
}

function fixtureDocRepo(markdown: string): string {
  const dir = tempDir('machine-tag-doc-');
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"scripts":{}}\n');
  writeFileSync(join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'), markdown);
  return dir;
}

test('device:report prints phone-termux when TERMUX_VERSION is set and linux-terminal when it is not', () => {
  const home = tempDir('device-report-home-');
  try {
    const linux = run(process.execPath, [DEVICE_SCRIPT], ROOT, cleanDeviceEnv({ HOME: home, PREFIX: '/usr' }));
    assert.equal(linux.status, 0, linux.output);
    assert.match(linux.stdout, /^DEVICE: linux-terminal$/m);
    assert.match(linux.stdout, /^host: \S+/m);
    assert.match(linux.stdout, /^user: \S+/m);
    assert.match(linux.stdout, /^shell: .+$/m);
    assert.match(linux.stdout, /^terminal app: unknown$/m);
    assert.match(linux.stdout, /^node version: v\d+\.\d+\.\d+/m);
    assert.match(linux.stdout, new RegExp(`^repo path: ${ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    const git = run('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], ROOT);
    const shortCommit = (git.stdout ?? '').trim();
    assert.match(linux.stdout, new RegExp(`^git: \\S+ ${shortCommit}$`, 'm'));
    assert.match(
      linux.stdout,
      /^keys: PRIVATE_KEY missing, KEEPER_WEBHOOK_URL missing, KEEPER_WEBHOOK_TOKEN missing$/m,
    );
    assert.match(linux.stdout, /^SUPABASE_URL missing$/m);

    const phone = run(
      process.execPath,
      [DEVICE_SCRIPT],
      ROOT,
      cleanDeviceEnv({ HOME: home, TERMUX_VERSION: '0.118.1', PREFIX: '/data/data/com.termux/files/usr' }),
    );
    assert.equal(phone.status, 0, phone.output);
    assert.match(phone.stdout, /^DEVICE: phone-termux$/m);

    const prefixOnly = run(
      process.execPath,
      [DEVICE_SCRIPT],
      ROOT,
      cleanDeviceEnv({ HOME: home, PREFIX: '/data/data/com.termux/files/usr' }),
    );
    assert.equal(prefixOnly.status, 0, prefixOnly.output);
    assert.match(prefixOnly.stdout, /^DEVICE: phone-termux$/m);

    const namedTerminal = run(
      process.execPath,
      [DEVICE_SCRIPT],
      ROOT,
      cleanDeviceEnv({
        HOME: home,
        TERM_PROGRAM: 'gnome-terminal',
        TERM: 'xterm-256color',
        XDG_CURRENT_DESKTOP: 'ubuntu:GNOME',
      }),
    );
    assert.equal(namedTerminal.status, 0, namedTerminal.output);
    assert.match(
      namedTerminal.stdout,
      /^terminal app: TERM_PROGRAM=gnome-terminal TERM=xterm-256color XDG_CURRENT_DESKTOP=ubuntu:GNOME$/m,
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('device:report shows present or missing for key names and never prints a value', () => {
  const home = tempDir('device-report-secret-home-');
  try {
    const fakeKey = 'fake-private-key-value-111';
    const fakeToken = 'fake-webhook-token-value-222';
    const fakeSupabase = 'https://fake-supabase-value-333.example.test';
    const secretDir = join(home, '.config', 'aave-keeper');
    mkdirSync(secretDir, { recursive: true });
    writeFileSync(
      join(secretDir, 'secrets.env'),
      ['PRIVATE_KEY=' + fakeKey, 'KEEPER_WEBHOOK_TOKEN=' + fakeToken, 'SUPABASE_URL=' + fakeSupabase, ''].join('\n'),
    );
    const result = run(process.execPath, [DEVICE_SCRIPT], ROOT, cleanDeviceEnv({ HOME: home, PREFIX: '/usr' }));
    assert.equal(result.status, 0, result.output);
    assert.match(result.stdout, /^keys: PRIVATE_KEY present, KEEPER_WEBHOOK_URL missing, KEEPER_WEBHOOK_TOKEN present$/m);
    assert.match(result.stdout, /^SUPABASE_URL present$/m);
    for (const value of [fakeKey, fakeToken, fakeSupabase]) {
      assert.equal(result.stdout.includes(value), false, `stdout must never print the value ${value}`);
      assert.equal(result.stderr.includes(value), false, `stderr must never print the value ${value}`);
    }

    const repoWebhook = 'https://fake-repo-webhook-444.example.test';
    const repoToken = 'fake-repo-token-value-555';
    const repo = writeTempRepoWithEnv(
      ['KEEPER_WEBHOOK_URL=' + repoWebhook, 'KEEPER_WEBHOOK_TOKEN=' + repoToken, ''].join('\n'),
    );
    try {
      const emptyHome = tempDir('device-report-empty-home-');
      try {
        const fromRepo = run(
          process.execPath,
          [join(repo, 'scripts', 'device-report.mjs')],
          repo,
          cleanDeviceEnv({ HOME: emptyHome, PREFIX: '/usr' }),
        );
        assert.equal(fromRepo.status, 0, fromRepo.output);
        assert.match(
          fromRepo.stdout,
          /^keys: PRIVATE_KEY missing, KEEPER_WEBHOOK_URL present, KEEPER_WEBHOOK_TOKEN present$/m,
        );
        assert.equal(fromRepo.stdout.includes(repoWebhook), false, 'the repo .env webhook value must not be printed');
        assert.equal(fromRepo.stdout.includes(repoToken), false, 'the repo .env token value must not be printed');
      } finally {
        rmSync(emptyHome, { recursive: true, force: true });
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('device:report exits non-zero and says FAILED when git cannot be read', () => {
  const repo = tempDir('device-report-no-git-');
  const home = tempDir('device-report-no-git-home-');
  try {
    mkdirSync(join(repo, 'scripts'), { recursive: true });
    copyFileSync(DEVICE_SCRIPT, join(repo, 'scripts', 'device-report.mjs'));
    const result = run(
      process.execPath,
      [join(repo, 'scripts', 'device-report.mjs')],
      repo,
      cleanDeviceEnv({ HOME: home, PREFIX: '/usr' }),
    );
    assert.notEqual(result.status, 0, 'a missing git read must exit non-zero');
    assert.match(result.stdout, /^git: none$/m);
    assert.match(result.stdout, /^FAILED: git cannot be read/m);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test('every deploy/termux script refuses on a non-Termux environment with the exact message', () => {
  const home = tempDir('termux-guard-home-');
  const scripts = readdirSync(join(ROOT, 'deploy', 'termux'))
    .filter((name) => name.endsWith('.sh'))
    .sort();
  assert.ok(scripts.length >= 6, 'deploy/termux must keep its six shell scripts');
  try {
    for (const name of scripts) {
      const file = join(ROOT, 'deploy', 'termux', name);
      const env = cleanDeviceEnv({ HOME: home, PREFIX: '/usr' });
      const result = run('bash', [file], ROOT, env);
      assert.notEqual(result.status, 0, `${name} must exit non-zero outside Termux: ${result.output}`);
      assert.ok(
        result.output.includes(TERMUX_ONLY_MESSAGE),
        `${name} must print the exact Termux-only message: ${result.output}`,
      );
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('the command check fails when a deploy/termux script or npm script lacks the Termux-only guard', () => {
  const dir = tempDir('termux-guard-check-');
  try {
    mkdirSync(join(dir, 'deploy', 'termux'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"scripts":{}}\n');
    const script = join(dir, 'deploy', 'termux', 'missing-guard.sh');
    writeFileSync(script, '#!/usr/bin/env bash\nset -euo pipefail\necho hello\n');
    chmodSync(script, 0o755);
    const missing = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(missing.status, 1, missing.output);
    assert.match(
      missing.output,
      /deploy\/termux\/missing-guard\.sh: missing the first Termux-only guard/,
    );

    writeFileSync(
      script,
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then',
        '  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2',
        '  exit 1',
        'fi',
        'echo hello',
        '',
      ].join('\n'),
    );
    const guarded = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(guarded.status, 0, guarded.output);
    assert.match(guarded.output, /phone commands OK/);

    writeFileSync(join(dir, 'package.json'), '{"scripts":{"phone:install":"pkg install -y termux-api"}}\n');
    const unguardedNpm = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(unguardedNpm.status, 1, unguardedNpm.output);
    assert.match(unguardedNpm.output, /package\.json scripts\.phone:install: uses a Termux-only command first/);

    const inlineGuard =
      '{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; exit 1; }; } && pkg install -y termux-api';
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { 'phone:install': inlineGuard } }) + '\n',
    );
    const guardedNpm = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(guardedNpm.status, 0, guardedNpm.output);
    assert.match(guardedNpm.output, /phone commands OK/);

    writeFileSync(
      script,
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then',
        '  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2',
        '  exit 1',
        'fi',
        'termux-wake-lock',
        '',
      ].join('\n'),
    );
    const wakeLockScript = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(wakeLockScript.status, 1, wakeLockScript.output);
    assert.match(
      wakeLockScript.output,
      /deploy\/termux\/missing-guard\.sh:7: wake lock "termux-wake-lock" is forbidden/,
    );

    rmSync(script, { force: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { 'phone:wake': `${inlineGuard} && termux-wake-lock` } }) + '\n',
    );
    const wakeLockNpm = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(wakeLockNpm.status, 1, wakeLockNpm.output);
    assert.match(
      wakeLockNpm.output,
      /package\.json scripts\.phone:wake: wake lock "termux-wake-lock" is forbidden/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the doc check fails when a command block has no Machine tag or puts a Termux-only command under another tag', () => {
  const untagged = 'Phone steps\n';
  const dir = fixtureDocRepo(`# Phone complete steps\n\n${untagged}\n\`\`\`bash\ncd "$HOME/aave-keeper-base" && keeper status\n\`\`\`\n`);
  try {
    const missing = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(missing.status, 1, missing.output);
    assert.match(
      missing.output,
      /docs\/PHONE-COMPLETE-STEPS\.md:5: command block has no Machine tag on the line above/,
    );

    writeFileSync(
      join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'),
      [
        '# Phone complete steps',
        '',
        'Machine: BOTH (same command on either)',
        '```bash',
        'pkg install -y termux-api',
        '```',
        '',
      ].join('\n'),
    );
    const wrongBoth = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(wrongBoth.status, 1, wrongBoth.output);
    assert.match(
      wrongBoth.output,
      /command block tagged "Machine: BOTH \(same command on either\)".*uses Termux-only "pkg install".*use "Machine: PHONE \(Termux\)"/,
    );

    writeFileSync(
      join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'),
      [
        '# Phone complete steps',
        '',
        'Machine: LAPTOP (Ubuntu Terminal)',
        '```bash',
        'termux-api',
        '```',
        '',
      ].join('\n'),
    );
    const wrongLaptop = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(wrongLaptop.status, 1, wrongLaptop.output);
    assert.match(wrongLaptop.output, /tagged "Machine: LAPTOP \(Ubuntu Terminal\)".*uses Termux-only "termux-api"/);

    writeFileSync(
      join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'),
      [
        '# Phone complete steps',
        '',
        'Machine: PHONE (Termux)',
        '```bash',
        'termux-wake-lock',
        '```',
        '',
      ].join('\n'),
    );
    const wakeLockDoc = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(wakeLockDoc.status, 1, wakeLockDoc.output);
    assert.match(wakeLockDoc.output, /wake lock command "termux-wake-lock" is forbidden/);

    writeFileSync(
      join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'),
      [
        '# Phone complete steps',
        '',
        'Machine: PHONE (Termux)',
        '```bash',
        'pkg install -y termux-api',
        '```',
        '',
      ].join('\n'),
    );
    const valid = run(process.execPath, [COMMAND_CHECK], dir);
    assert.equal(valid.status, 0, valid.output);
    assert.match(valid.output, /machine-tagged block\(s\) valid/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the real docs pass the Machine tag and Termux guard checks and AGENTS.md carries the machine rule', () => {
  const checked = run(process.execPath, [COMMAND_CHECK], ROOT);
  assert.equal(checked.status, 0, checked.output);
  assert.match(checked.output, /phone commands OK/);

  const docsGate = readFileSync(DOCS_CHECK, 'utf8');
  assert.match(docsGate, /checkMachineTags\(/, 'the docs gate must run the Machine tag check');
  assert.match(docsGate, /checkTermuxGuards\(/, 'the docs gate must run the Termux guard check');
  assert.match(docsGate, /checkWakeLockBan\(/, 'the docs gate must run the wake lock ban');

  const terminals = readFileSync(TERMINALS_DOC, 'utf8');
  for (const needle of [
    'Machine: PHONE (Termux)',
    'Machine: LAPTOP (Ubuntu Terminal)',
    'GNOME Terminal on 24.04',
    'Ptyxis on 25.10',
    'Ctrl+Shift+V',
    'pkg install -y git nodejs-lts termux-api',
    '/data/data/com.termux/files/home',
    '[ -n "$TERMUX_VERSION" ] && echo phone-termux || echo linux-terminal',
    'https://help.gnome.org/gnome-terminal/txt-copy-paste.html',
    'https://docs.freebuff.page/cli/',
  ]) {
    assert.ok(terminals.includes(needle), `docs/TERMINALS.md must state ${needle}`);
  }
  assert.equal(terminals.toLowerCase().includes('wake lock'), false, 'docs/TERMINALS.md must not mention a wake lock');
  assert.equal(terminals.includes('termux-wake-lock'), false, 'docs/TERMINALS.md must not mention termux-wake-lock');

  const agents = readFileSync(AGENTS_DOC, 'utf8');
  assert.match(agents, /Every terminal command names its machine/);
  assert.match(agents, /Termux-only command/);
  assert.equal(existsSync(join(ROOT, 'scripts', 'device-report.mjs')), true);
});
