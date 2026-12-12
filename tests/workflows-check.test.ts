/**
 * The workflow gate, proven both ways on fixtures.
 *
 * The rule this file exists for: every `npm run <script>` a workflow names must
 * be a script in `package.json`. A workflow that runs a script nobody wrote spends
 * a runner before it fails, and its YAML is valid, so no other rule notices.
 *
 * The gate is run as a real process in a temporary repository, so the failure is
 * the exit code and the message a person would see, not a function's return value.
 * The last test runs the same gate on this repository: the fixture proves it
 * fails, and the real tree proves it passes.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/workflows-check.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A workflow that passes every other built-in rule, so only the script rule can fail. */
function workflow(runLine: string): string {
  return [
    'name: verify',
    '',
    'on:',
    '  push:',
    '',
    'jobs:',
    '  verify:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 10',
    '    steps:',
    '      - uses: actions/checkout@v4',
    `      - run: ${runLine}`,
    '',
  ].join('\n');
}

function repository(files: Record<string, string>, scripts: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-gate-'));
  mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
  const declared = Object.fromEntries(scripts.map((name) => [name, 'tsx scripts/thing.ts']));
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'fixture', scripts: declared }, null, 2)}\n`);
  for (const [path, body] of Object.entries(files)) writeFileSync(join(dir, path), body);
  return dir;
}

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('a workflow that names a missing npm script fails the gate', () => {
  const dir = repository(
    { '.github/workflows/verify.yml': workflow('npm run reports:facts -- --no-gate') },
    ['verify'],
  );
  const { status, output } = run(dir);

  assert.equal(status, 1, 'the gate must fail, not warn');
  assert.match(output, /1 workflow violation/);
  assert.match(output, /\.github\/workflows\/verify\.yml:\d+ runs "npm run reports:facts"/);
  assert.match(output, /not a script in package\.json/);
});

test('the same workflow passes when the script exists', () => {
  const dir = repository({ '.github/workflows/verify.yml': workflow('npm run verify') }, ['verify']);
  const { status, output } = run(dir);

  assert.equal(status, 0, output);
  assert.match(output, /workflows OK/);
});

test('every npm run in a file is checked, not just the first', () => {
  const dir = repository(
    {
      '.github/workflows/two.yml': workflow('npm run verify && npm run also-missing'),
    },
    ['verify'],
  );
  const { status, output } = run(dir);

  assert.equal(status, 1);
  assert.match(output, /also-missing/);
  assert.equal(output.includes('runs "npm run verify"'), false, 'a script that exists is not reported');
});

test('this repository passes its own workflow gate', () => {
  const { status, output } = run(ROOT);
  assert.equal(status, 0, output);
});
