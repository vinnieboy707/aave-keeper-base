// PURPOSE: Test file that checks webhook routing.test for aave-keeper-base.
import assert from 'node:assert/strict';
import '../src/webhook.js';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

describe('webhook routing', () => {
  it('every webhook in code is in the routing table and points at the right agent', () => {
    const result = spawnSync(process.execPath, ['scripts/webhook-routing-check.mjs'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
});
