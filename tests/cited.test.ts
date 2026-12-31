// PURPOSE: Test file that checks cited.test for aave-keeper-base.
import assert from 'node:assert/strict';
import '../src/active-listening.js';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

describe('cited references', () => {
  it('every claim in the findings report cites a CITED.md entry', () => {
    const result = spawnSync(process.execPath, ['scripts/cited-check.mjs'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
});
