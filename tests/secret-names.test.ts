// PURPOSE: Test file that checks secret names.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const files = [new URL('../src/loop.ts', import.meta.url), 'src/accountability.ts', 'src/outcome-logs.ts', 'src/supabase.ts'];
const all = files.map((file) => readFileSync(file, 'utf8')).join('\n');
const scripts = ['scripts/keys-check.ts', 'scripts/status.ts', 'scripts/verify-contract.ts', 'scripts/universal-verify.ts']
  .map((file) => readFileSync(file, 'utf8')).join('\n');

describe('secret names', () => {
  it('accepts SUPABASE_SERVICE_KEY, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_SECRET_KEY', () => {
    for (const name of ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY']) {
      assert.ok(all.includes(name), `${name} is accepted by the Supabase key readers`);
    }
  });

  it('never requires a Basescan or Arbiscan key; one ETHERSCAN_API_KEY covers both chains', () => {
    assert.equal(/process\.env\.BASESCAN_API_KEY|process\.env\.ARBISCAN_API_KEY/.test(scripts), false);
    assert.match(scripts, /ETHERSCAN_API_KEY/);
  });
});
