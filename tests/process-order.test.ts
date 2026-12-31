// PURPOSE: Test file that checks process order.test for aave-keeper-base.
import assert from 'node:assert/strict';
import '../src/active-listening.js';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts', 'process-order-check.mjs');

function scratchRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'process-order-'));
  for (const entry of ['package.json', '.github', 'scripts', 'src', 'db', 'config']) {
    cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  }
  return dir;
}

function runCheck(root?: string) {
  return spawnSync(process.execPath, root === undefined ? [SCRIPT] : [SCRIPT, '--root', root], {
    encoding: 'utf8',
    cwd: ROOT,
  });
}

function tamper(dir: string, file: string, change: (before: string) => string): void {
  const path = join(dir, file);
  const before = readFileSync(path, 'utf8');
  const after = change(before);
  assert.notEqual(after, before, `test fixture must change ${file}`);
  writeFileSync(path, after);
}

describe('process order', () => {
  it('the repository order passes with no import cycles', () => {
    const result = runCheck();
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /process order OK: .*40 readiness rows.*keeper startup.*SQL files.*4 chains/);
    assert.match(result.stdout, /0 import cycles/);
  });

  it('fails when verify runs check:contracts before compile:contract', () => {
    const dir = scratchRoot();
    try {
      tamper(dir, 'package.json', (before) =>
        before.replace('npm run compile:contract && npm run check:contracts', 'npm run check:contracts && npm run compile:contract'),
      );
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(
        result.stderr,
        /package\.json: verify runs "npm run check:contracts" before "npm run compile:contract" that it depends on/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when the deploy workflow runs the deploy before the deploy gate', () => {
    const dir = scratchRoot();
    try {
      tamper(dir, '.github/workflows/deploy.yml', (before) => {
        const step = 'run: npm run deploy:contract';
        const gate = 'run: npm run deploy:gate';
        return before
          .replace(gate, 'run: PLACEHOLDER')
          .replace(`${step}\n`, `${gate}\n`)
          .replace('run: PLACEHOLDER', step);
      });
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(
        result.stderr,
        /deploy\.yml: "dry-run deploy \(signs nothing\)" \(line \d+\) is scheduled before "five-agent deploy gate/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a preflight artifact read failure shrinks back to one row', () => {
    const dir = scratchRoot();
    try {
      tamper(dir, 'scripts/preflight.ts', (before) =>
        before.replace(
          "for (const row of artifactReadFailureRows(err instanceof Error ? err.message : String(err))) check(row.name, row.ok, row.detail);",
          "check('contract artifact', false, 'run npm run compile:contract first');",
        ),
      );
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /scripts\/preflight\.ts: failure branch must print every row through artifactReadFailureRows\(\)/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a runtime import cycle is introduced', () => {
    const dir = scratchRoot();
    try {
      const path = join(dir, 'src', 'keeper.ts');
      writeFileSync(path, `${readFileSync(path, 'utf8')}\nimport './index.js';\n`);
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /circular import: src\/index\.ts -> src\/keeper\.ts -> src\/index\.ts/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
