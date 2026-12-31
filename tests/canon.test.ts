// PURPOSE: Test file that checks canon.test for aave-keeper-base.
import assert from 'node:assert/strict';
import '../src/active-listening.js';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts', 'canon-check.mjs');

function scratchRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'canon-check-'));
  cpSync(join(ROOT, 'policy.json'), join(dir, 'policy.json'));
  cpSync(join(ROOT, 'src'), join(dir, 'src'), { recursive: true });
  cpSync(join(ROOT, 'docs', 'canon'), join(dir, 'docs', 'canon'), { recursive: true });
  return dir;
}

function runCheck(root?: string) {
  return spawnSync(process.execPath, root === undefined ? [SCRIPT] : [SCRIPT, '--root', root], {
    encoding: 'utf8',
    cwd: ROOT,
  });
}

describe('canon coverage', () => {
  it('every policy and code value has a canon entry', () => {
    const result = runCheck();
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /canon OK: 102 pages \(88 OK, 14 failed\)/);
  });

  it('fails when a policy key loses its canon row', () => {
    const dir = scratchRoot();
    try {
      const path = join(dir, 'docs', 'canon', 'policies.md');
      const before = readFileSync(path, 'utf8');
      const after = before.replace(/^\| maxFlashFeeBps \|.*\n/m, '');
      assert.notEqual(after, before, 'test fixture must remove the maxFlashFeeBps row');
      writeFileSync(path, after);
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /policy key "maxFlashFeeBps" has no canon entry/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a code value changes away from its canon row', () => {
    const dir = scratchRoot();
    try {
      const path = join(dir, 'src', 'liquidation-math.ts');
      const before = readFileSync(path, 'utf8');
      const after = before.replace('export const CLOSE_FACTOR_HF_THRESHOLD = 0.95;', 'export const CLOSE_FACTOR_HF_THRESHOLD = 0.90;');
      assert.notEqual(after, before, 'test fixture must change CLOSE_FACTOR_HF_THRESHOLD');
      writeFileSync(path, after);
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /code value "src\/liquidation-math\.ts#CLOSE_FACTOR_HF_THRESHOLD" = 0\.90 has no canon entry/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
