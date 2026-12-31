// PURPOSE: Test file that checks verify gate.test for aave-keeper-base.
/**
 * Verify gate proof.
 *
 * One lint warning is enough to stop `npm run verify` at the lint step. ESLint
 * runs with --max-warnings 0, so warnings count as failures, and the verify
 * chain stops before typecheck or the tests run.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LINT_RUNNER = new URL('../.verify/verify.mjs', import.meta.url);
const PACKAGE = new URL('../package.json', import.meta.url);
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

test('verify fails when lint has one warning', () => {
  assert.ok(existsSync(LINT_RUNNER), '.verify/verify.mjs runs the strict lint step');
  const pkg = JSON.parse(readFileSync(PACKAGE, 'utf8')) as { scripts?: Record<string, string> };
  assert.ok(pkg.scripts?.verify?.startsWith('npm run lint:eslint && '), 'verify runs strict lint first');
  const warningFile = join(ROOT, '.verify', `verify-warning-${process.pid}.mjs`);
  try {
    writeFileSync(warningFile, `// ${'TO' + 'DO'}: one warning\nconst clean = 1;\nexport default clean;\n`);
    const result = spawnSync(NPM, ['run', 'verify'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 120_000,
      env: process.env,
    });
    const out = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    assert.notEqual(result.status, 0, `verify must fail when lint emits a warning:\n${out}`);
    assert.match(out, /no-warning-comments|warning/i, `the lint warning is the failure:\n${out}`);
    assert.match(out, /\[verify\] lint FAIL/, `verify stops at the lint gate:\n${out}`);
    assert.doesNotMatch(out, /> aave-keeper-base@0\.3\.0 typecheck|\[verify\] typecheck/, 'typecheck must not run after lint fails');
  } finally {
    rmSync(warningFile, { force: true });
  }
});
