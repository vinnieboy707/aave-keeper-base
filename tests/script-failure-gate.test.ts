/**
 * No silent failures in scripts/.
 *
 * A script that prints a FAILED or an error line and exits 0 is a bug: every
 * later check sees a green exit. The helper proves that rule on a fixture.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertCleanExit, runScript } from './helpers/script-run.js';

test('the helper fails a fixture script that prints FAILED and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'script-failure-fixture-'));
  try {
    const fixture = join(dir, 'prints-failed.mjs');
    writeFileSync(fixture, "console.log('FAILED: fixture read failed');\nprocess.exit(0);\n");
    const result = runScript(fixture, { cwd: dir });
    assert.equal(result.status, 0, 'the fixture exits 0');
    assert.deepEqual(result.failureLines, ['FAILED: fixture read failed']);
    assert.throws(
      () => assertCleanExit(result, 'fixture'),
      /fixture exited 0 but printed 1 failure line\(s\): FAILED: fixture read failed/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
