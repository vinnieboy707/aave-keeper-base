// PURPOSE: Test file that checks money plan.test for aave-keeper-base.
import assert from 'node:assert/strict';
import '../src/active-listening.js';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts', 'money-plan-check.mjs');

function runCheck(root?: string) {
  return spawnSync(process.execPath, root === undefined ? [SCRIPT] : [SCRIPT, '--root', root], {
    encoding: 'utf8',
    cwd: ROOT,
  });
}

function fixtureDir(rows: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'money-plan-check-'));
  mkdirSync(join(dir, 'docs', 'plan'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'source.md'), '# Source\n');
  const text = [
    '# Money plan fixture',
    '',
    '## 3. Blocker register',
    '',
    '| ID | Blocker | Exact state | Source | Read at (PT) | Owner | On shortest path |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
  writeFileSync(join(dir, 'docs', 'plan', 'money-plan-2026-12-23.md'), text);
  return dir;
}

const BASE_ROWS = [
  '| B1 | signer key | operator key is not loaded | `docs/source.md` | 2026-12-23 03:17:56 PST | Chenzo | yes |',
  '| B2 | gas money on the operator | operator holds $10.49 | `https://example.com/rpc` | 2026-12-23 16:34:22–16:34:24 PST | Chenzo | yes |',
  '| B3 | roles | owner and operator match the config | `docs/source.md` | 2026-12-23 16:34:22 PST | Chenzo | yes |',
  '| B4 | readiness score out of 40 | FAIL 35/40 | `docs/source.md` | 2026-12-23 03:17:56 PST | Chenzo | yes |',
];

describe('money plan blocker check', () => {
  it('passes on the committed plan and reports its blocker count', () => {
    const result = runCheck();
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /money-plan-check: PASS \(16 blockers, sources resolve, PT read times present\)/);
  });

  it('fails when a blocker source path does not exist', () => {
    const dir = fixtureDir(BASE_ROWS.map((row, index) => (index === 0 ? row.replace('docs/source.md', 'docs/missing.md') : row)));
    try {
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /money-plan-check: FAIL/);
      assert.match(result.stderr, /B1: source path does not exist: docs\/missing\.md/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a blocker has no PT read time', () => {
    const dir = fixtureDir(BASE_ROWS.map((row, index) => (index === 0 ? row.replace('2026-12-23 03:17:56 PST', 'yesterday') : row)));
    try {
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /B1: blocker has no PT read time/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a blocker names no source', () => {
    const dir = fixtureDir(BASE_ROWS.map((row, index) => (index === 0 ? row.replace('`docs/source.md`', '') : row)));
    try {
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /B1: blocker source has no citation/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
