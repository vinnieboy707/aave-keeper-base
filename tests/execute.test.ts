import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Hex } from 'viem';
import { minProfitUnits, sendAndCharge } from '../src/execute.js';
import { freshState, loadPolicy, recordSend } from '../src/policy.js';
import type { Opportunity } from '../src/market.js';

const policy = loadPolicy('policy.json');

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 3000,
    bonusBps: 500,
    grossBonusUsd: 150,
    gasUsd: 1,
    slippageUsd: 9,
    netUsd: 140,
    walletBalance: 0n,
    affordable: false,
    ...overrides,
  };
}

test('converts the USD profit floor into debt-asset units, rounding up', () => {
  // 5 USD of 3000 USD is 0.1667% => 17 bps rounded up => 17e14 of 1e18, plus one
  // base unit: the on-chain floor is the whole economic guarantee, so it may not
  // truncate to zero or down a unit.
  const units = minProfitUnits(policy, opportunity());
  assert.equal(units, 17n * 10n ** 14n + 1n);
});

test('returns zero when the floor is disabled', () => {
  const units = minProfitUnits({ ...policy, minNetProfitUsd: 0 }, opportunity());
  assert.equal(units, 0n);
});

test('a simulation-time failure does not consume the daily budget', async () => {
  // The common case: another keeper landed first, so the pre-send simulation
  // reverts. No gas was spent, so the budget must not be charged.
  let state = freshState(0);
  let charges = 0;

  await assert.rejects(
    sendAndCharge(
      async () => {
        throw new Error('execution reverted: HealthFactorNotBelowThreshold()');
      },
      () => {
        charges += 1;
        state = recordSend(state, opportunity(), 0);
      },
    ),
    /HealthFactorNotBelowThreshold/,
  );

  assert.equal(charges, 0);
  assert.equal(state.repaidUsdToday, 0);
});

test('a broadcast transaction charges the daily budget exactly once', async () => {
  let state = freshState(0);
  let charges = 0;

  const hash = await sendAndCharge(
    async () => '0xabc123' as Hex,
    () => {
      charges += 1;
      state = recordSend(state, opportunity(), 0);
    },
  );

  assert.equal(hash, '0xabc123');
  assert.equal(charges, 1);
  assert.equal(state.repaidUsdToday, 3000);
});

test('a dry run result charges nothing', async () => {
  let charges = 0;
  const hash = await sendAndCharge(
    async () => undefined,
    () => {
      charges += 1;
    },
  );

  assert.equal(hash, undefined);
  assert.equal(charges, 0);
});

test('returns zero when there is no debt to cover', () => {
  const units = minProfitUnits(policy, opportunity({ debtToCover: 0n, debtToCoverUsd: 0 }));
  assert.equal(units, 0n);
});
