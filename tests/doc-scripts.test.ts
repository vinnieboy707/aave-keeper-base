// PURPOSE: Test file that checks doc scripts.test for aave-keeper-base.
/**
 * Doc script reference gate tests (m255).
 *
 * Pins the rule that a doc may not name a script that package.json does not
 * define. The red and green cases run the gate on temporary files, never on
 * the live docs, and the live gate must exit 0.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { findMissingScriptRefs } from '../src/doc-scripts.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function runNode(args: string[]): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

describe('doc script reference gate', () => {
  it('flags a missing script in a line or a fence and ignores npm flags and defined scripts', () => {
    const scripts = { verify: 'true', 'check:docs': 'true', 'phone:sql': 'node x' };
    assert.deepEqual(findMissingScriptRefs('Run `npm run verify` and `npm run check:docs`.', scripts, 'doc.md'), []);
    assert.deepEqual(findMissingScriptRefs('Run `npm run -s phone:sql` then `npm run verify -- --check`.', scripts, 'doc.md'), []);
    assert.deepEqual(
      findMissingScriptRefs('Forecast: `npm run forecast:value`.\n', scripts, 'doc.md'),
      ['doc.md:1: npm run forecast:value is not a script in package.json'],
    );
    const fenced = ['```bash', 'npm run ghost:script', '```'].join('\n');
    assert.deepEqual(findMissingScriptRefs(fenced, scripts, 'fenced.md'), [
      'fenced.md:2: npm run ghost:script is not a script in package.json',
    ]);
  });

  it('goes red on a doc naming an undefined script and green on the live docs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'doc-scripts-'));
    try {
      const pkg = join(dir, 'package.json');
      writeFileSync(pkg, JSON.stringify({ scripts: { verify: 'true', 'real:script': 'node real.mjs' } }));
      const good = join(dir, 'good.md');
      writeFileSync(good, 'Run `npm run real:script` and `npm run -s verify`.\n');
      const green = runNode(['scripts/doc-scripts-check.mjs', '--package', pkg, good]);
      assert.equal(green.status, 0, green.output);
      assert.match(green.output, /doc scripts OK/);

      const bad = join(dir, 'bad.md');
      writeFileSync(bad, 'Run `npm run made-up:script` from here.\n');
      const red = runNode(['scripts/doc-scripts-check.mjs', '--package', pkg, bad]);
      assert.notEqual(red.status, 0, red.output);
      assert.match(red.output, /npm run made-up:script is not a script in package\.json/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const live = runNode(['scripts/doc-scripts-check.mjs']);
    assert.equal(live.status, 0, live.output);
    assert.match(live.output, /doc scripts OK:/);
  });

  it('is wired into package.json, verify, RUNBOOK and the test register', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    assert.equal(pkg.scripts?.['check:doc-scripts'], 'node scripts/doc-scripts-check.mjs');
    assert.match(pkg.scripts?.verify ?? '', /npm run check:doc-scripts/);
    for (const gate of ['check:swallowed-errors', 'check:proof-register', 'check:runbook-lock']) {
      assert.match(pkg.scripts?.verify ?? '', new RegExp(`npm run ${gate}`), `${gate} must run inside verify`);
    }
    const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
    assert.ok(runbook.includes('npm run check:doc-scripts'));
    const loops = readFileSync(join(ROOT, 'scripts', 'loops-check.ts'), 'utf8');
    assert.ok(loops.includes("'doc-scripts.test.ts'"));
  });
});
