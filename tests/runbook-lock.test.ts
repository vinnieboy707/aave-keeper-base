// PURPOSE: Test file that checks runbook lock.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
// @ts-expect-error -- plain .mjs guard script has no type declarations
import { checkRunbookLock } from '../scripts/runbook-lock-check.mjs';
// @ts-expect-error -- plain .mjs script has no type declarations
import { runbookRows, syncConfig } from '../scripts/runbook-sync.mjs';

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'runbook-lock-'));
  cpSync('data', join(dir, 'data'), { recursive: true });
  cpSync('docs/runbook', join(dir, 'docs/runbook'), { recursive: true });
  cpSync('docs/policies', join(dir, 'docs/policies'), { recursive: true });
  cpSync('db', join(dir, 'db'), { recursive: true });
  cpSync('cloud-brain/schema', join(dir, 'cloud-brain/schema'), { recursive: true });
  cpSync('src', join(dir, 'src'), { recursive: true });
  cpSync('policy.json', join(dir, 'policy.json'));
  return dir;
}

describe('runbook v1.0 lock', () => {
  it('passes on the live tree: 9 sections, counts, tokens and gates match', () => {
    assert.deepEqual(checkRunbookLock(), []);
  });

  it('fails when a section file is missing, a gate is removed or a count drifts', () => {
    const dir = scratch();
    try {
      rmSync(join(dir, 'docs/runbook/LOGS.md'));
      assert.ok(checkRunbookLock(dir).some((error: string) => error.includes('missing runbook file')));
      cpSync('docs/runbook/LOGS.md', join(dir, 'docs/runbook/LOGS.md'));
      const lockPath = join(dir, 'docs/runbook/lock.json');
      const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
      lock.gateHistory = lock.gateHistory.filter((entry: { gate: string }) => entry.gate !== 'typecheck');
      writeFileSync(lockPath, JSON.stringify(lock));
      assert.ok(checkRunbookLock(dir).some((error: string) => error.includes('passed gate removed')));
      const lock2 = JSON.parse(readFileSync('docs/runbook/lock.json', 'utf8'));
      lock2.policyParameters = 999;
      writeFileSync(lockPath, JSON.stringify(lock2));
      assert.ok(checkRunbookLock(dir).some((error: string) => error.includes('policy parameter drift')));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds 9 mirrored rows and reports missing Supabase secrets as FAILED', async () => {
    const rows = runbookRows();
    assert.equal(rows.length, 9);
    for (const row of rows) assert.match(row.hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(syncConfig({}), { ok: false, reason: 'FAILED no-url: set SUPABASE_URL' });
    const noKey = syncConfig({ SUPABASE_URL: 'https://example.supabase.co' });
    assert.equal(noKey.ok, false);
    assert.match(noKey.ok ? '' : noKey.reason, /FAILED no-key: set SUPABASE_SERVICE_KEY/);
    const ok = syncConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_KEY: 'k' });
    assert.equal(ok.ok, true);
  });
});
