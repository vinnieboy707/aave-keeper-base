// PURPOSE: Test file that checks security check.test for aave-keeper-base.
/**
 * security-check.mjs refusal path proof.
 *
 * The gate runs in `verify` scans the tree for a pasted private key. A gate
 * that never gets exercised can rot into a pass-through. This test breaks the
 * exact thing the gate catches in a temporary repository: a key-shaped string
 * under a PRIVATE_KEY assignment. The gate must exit non-zero with the file
 * named. Then the same gate runs on this repository and must exit 0.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/security-check.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** A minimal repository that passes every hygiene rule. */
function repository(): string {
  const dir = mkdtempSync(join(tmpdir(), 'security-check-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture' }));
  writeFileSync(
    join(dir, 'package-lock.json'),
    JSON.stringify({ name: 'fixture', lockfileVersion: 3, packages: {} }),
  );
  writeFileSync(join(dir, '.gitignore'), '.env\nstate/\nlogs/\n');
  writeFileSync(join(dir, 'clean.ts'), 'export const clean = 1;\n');
  return dir;
}

test('a pasted private key fails security-check and names the file', () => {
  const dir = repository();
  try {
    mkdirSync(join(dir, 'src'));
    // Built from repeat() so this test file holds no key-shaped literal itself.
    const fakeKey = `const PRIVATE_KEY = "0x${'a'.repeat(64)}";\n`;
    writeFileSync(join(dir, 'src', 'key.ts'), fakeKey);

    const { status, output } = run(dir);
    assert.equal(status, 1, `the gate must fail on a pasted key:\n${output}`);
    assert.match(output, /1 security hygiene failure\(s\)/);
    assert.match(output, /src\/key\.ts contains something shaped like a private key/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the clean fixture and this repository pass security-check', () => {
  const dir = repository();
  try {
    const clean = run(dir);
    assert.equal(clean.status, 0, clean.output);
    assert.match(clean.output, /security hygiene OK/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const live = run(ROOT);
  assert.equal(live.status, 0, live.output);
  assert.match(live.output, /security hygiene OK/);
});
