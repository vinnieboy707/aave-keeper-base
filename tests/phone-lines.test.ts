// PURPOSE: Test file that checks phone lines.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
// @ts-expect-error -- plain .mjs script has no type declarations
import { buildLiveStart, missingSecrets, stopOldKeeper } from '../scripts/live-start.mjs';
// @ts-expect-error -- plain .mjs script has no type declarations
import { buildOwnerPlan, ownerSetupDryRun } from '../scripts/universal-owner-setup.mjs';

describe('live start and owner plans', () => {
  it('refuses live start by missing secret names and builds the mainnet LIVE plan when set', () => {
    assert.deepEqual(missingSecrets({}), ['OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OPERATOR_PRIVATE_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY']);
    const refused = buildLiveStart({});
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? '' : refused.reason, /REFUSED live start: missing OWNER_ADDRESS/);
    const ok = buildLiveStart({ OWNER_ADDRESS: 'o', OPERATOR_ADDRESS: 'p', OPERATOR_PRIVATE_KEY: 'k', SUPABASE_URL: 'https://x', SUPABASE_SERVICE_KEY: 's' });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.env.DRY_RUN, 'false');
    assert.equal(ok.env.CHAIN_ID, '1');
    assert.equal(ok.env.RPC_URL, 'https://ethereum-rpc.publicnode.com');
  });

  it('stops an old keeper by pid file and never kills an invalid pid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'keeper-pid-'));
    const file = join(dir, 'keeper.pid');
    try {
      assert.equal(stopOldKeeper(file).stopped, false);
      writeFileSync(file, '4242');
      const killed: number[] = [];
      const done = stopOldKeeper(file, ((pid: number) => { killed.push(pid); }) as never);
      assert.equal(done.stopped, true);
      assert.deepEqual(killed, [4242]);
      assert.equal(existsSync(file), false);
      writeFileSync(file, '1');
      assert.match(stopOldKeeper(file, ((pid: number) => { throw new Error(`must not kill ${pid}`); }) as never).reason, /refused: invalid pid/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('owner plan prints only real FlashLiquidator setup calls and refuses sends', () => {
    const refused = buildOwnerPlan({ CHAIN_ID: '1' });
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? '' : refused.reason, /REFUSED owner setup: missing OWNER_ADDRESS/);
    assert.equal(buildOwnerPlan({}, 999).ok, false);
    const env = {
      CHAIN_ID: '42161',
      OWNER_ADDRESS: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
      OPERATOR_ADDRESS: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    };
    const plan = buildOwnerPlan(env, 42161);
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    const names = plan.calls.map((c: [string, string[]]) => c[0]);
    for (const name of ['configureUniversal', 'setMaxGasPrice', 'setMaxLoan', 'setSwapTarget', 'setAllowedPool', 'setPathAllowed', 'setOperator']) {
      assert.ok(names.includes(name), `owner plan must include ${name}`);
    }
    assert.equal(names.includes('setLender'), false, 'universal FlashLiquidator has no setLender');
    assert.equal(names.includes('setAllowedCall'), false, 'universal FlashLiquidator has no setAllowedCall');
    assert.match(plan.note, /no setLender, setAllowedCall or transferOwnership/);
    assert.equal(ownerSetupDryRun([], {}), true, 'no --confirm is a dry run');
    assert.equal(ownerSetupDryRun(['--confirm'], {}), false, '--confirm with no dry env sends');
    assert.equal(ownerSetupDryRun(['--confirm'], { DRY_RUN: 'true' }), true, 'DRY_RUN=true wins over --confirm');
    assert.equal(ownerSetupDryRun(['--confirm'], { DRY_RUN: '1' }), true, 'DRY_RUN=1 wins over --confirm');
    assert.equal(ownerSetupDryRun(['--confirm', '--dry-run'], {}), true, '--dry-run wins over --confirm');
    assert.equal(ownerSetupDryRun([], { DRY_RUN: 'false' }), true, 'DRY_RUN=false alone must not send');
    assert.equal(ownerSetupDryRun(['--confirm'], { DRY_RUN: 'false' }), false);
  });

  it('the phone doc has one live line and one line for each chain', () => {
    const doc = readFileSync('docs/PHONE-LINES.md', 'utf8');
    assert.match(doc, /npm run live:start/);
    for (const chain of ['1', '8453', '42161']) assert.ok(doc.includes(`CHAIN_ID=${chain}`));
    assert.equal(/set BASESCAN_API_KEY/i.test(doc), false);
  });
});
