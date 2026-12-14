import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address, Hex } from 'viem';
import type { SigningAuthority } from '../src/caps.js';
import type { KeeperClient, KeeperWallet } from '../src/chain.js';
import type { Config } from '../src/config.js';
import { act, minProfitUnits, sendAndCharge } from '../src/execute.js';
import { freshState, loadPolicy, recordSend } from '../src/policy.js';
import type { FeeBid } from '../src/gas-bid.js';
import type { Opportunity } from '../src/market.js';

/** A priced bid: a real send carries one, and a send without one is refused. */
function pricedBid(): FeeBid {
  return {
    maxFeePerGas: 1_000_000n,
    maxPriorityFeePerGas: 100_000n,
    worstCaseGasUsd: 1,
    worstCaseNetUsd: 100,
    ethUsd: 1_474.87,
  };
}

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

test('converts the USD profit floor into debt-asset units', () => {
  // 5 USD of 3000 USD is 0.1667% => 17 bps rounded up => 17e14 of 1e18.
  const units = minProfitUnits(policy, opportunity());
  assert.equal(units, 17n * 10n ** 14n);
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

  const sent = await sendAndCharge(
    async () => ({ hash: '0xabc123' as Hex, spendGasUsd: 0 }),
    () => {
      charges += 1;
      state = recordSend(state, opportunity(), 0);
    },
  );

  assert.equal(sent?.hash, '0xabc123');
  assert.equal(charges, 1);
  assert.equal(state.repaidUsdToday, 3000);
});

test('a dry run result charges nothing', async () => {
  let charges = 0;
  const sent = await sendAndCharge(
    async () => undefined,
    () => {
      charges += 1;
    },
  );

  assert.equal(sent, undefined);
  assert.equal(charges, 0);
});

test('returns zero when there is no debt to cover', () => {
  const units = minProfitUnits(policy, opportunity({ debtToCover: 0n, debtToCoverUsd: 0 }));
  assert.equal(units, 0n);
});

test('direct mode approves exactly the repayment, never an unlimited allowance', async () => {
  // The approve is a real transaction, sent before the liquidation is simulated,
  // so it must survive a failed liquidation without handing the Pool the wallet's
  // whole balance. `maxUint256` here was an unbounded approval with no test.
  const approved: bigint[] = [];
  const pool = '0x00000000000000000000000000000000000000bb' as Address;
  const client = {
    readContract: async (args: { functionName: string }) => {
      if (args.functionName === 'allowance') return 0n;
      throw new Error(`unscripted read ${args.functionName}`);
    },
    simulateContract: async () => ({ request: { to: pool } }),
    waitForTransactionReceipt: async () => ({ status: 'success' }),
  } as unknown as KeeperClient;
  const wallet = {
    account: { address: '0x00000000000000000000000000000000000000aa' as Address },
    writeContract: async (args: { functionName?: string; args?: readonly unknown[] }) => {
      if (args.functionName === 'approve') approved.push(args.args?.[1] as bigint);
      return '0xabc123' as Hex;
    },
  } as unknown as KeeperWallet;

  const cfg = { poolAddress: pool, gasLimit: 1_000_000n } as unknown as Config;
  const authority: SigningAuthority = { policy, state: freshState(0) };
  await act(
    cfg,
    client,
    wallet,
    authority,
    opportunity({ affordable: true, debtToCover: 7n }),
    true,
    pricedBid(),
  );

  assert.deepEqual(approved, [7n]);
});
