// PURPOSE: Test file that checks l1 fee.test for aave-keeper-base.
/**
 * Base's L1 data fee in the gas budget.
 *
 * The execution gas was priced; the data fee was not, so a day's spend could
 * come in over `maxDailyGasUsd` by one L1 fee per send. These cases pin the read,
 * the fallback and the arithmetic the budget now uses.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTransaction, type Hex } from 'viem';
import { checkCaps } from '../src/caps.js';
import { realClient, withOverrides } from './helpers/chain-double.js';
import {
  GAS_PRICE_ORACLE,
  L1_FEE_FALLBACK_USD,
  readL1FeeUsd,
  representativePayload,
} from '../src/l1-fee.js';
import { freshState, loadPolicy } from '../src/policy.js';

const CALldata = ('0x' + 'ab'.repeat(420)) as Hex;

test('the representative payload is a typed transaction with the calldata that will be signed', () => {
  const payload = representativePayload({
    to: '0xb157626af1AFC4438222895540Fad665D97C807d',
    data: CALldata,
    gas: 2_500_000n,
    maxFeePerGas: 3_000_000n,
    maxPriorityFeePerGas: 1_000_000n,
  });
  assert.match(payload, /^0x02/);
  assert.ok(payload.includes('ababab'), 'the calldata is in the payload the oracle prices');
  // Twice the calldata is a bigger payload: the fee is charged for the bytes.
  const longer = representativePayload({
    to: '0xb157626af1AFC4438222895540Fad665D97C807d',
    data: ('0x' + 'ab'.repeat(840)) as Hex,
    gas: 2_500_000n,
    maxFeePerGas: 3_000_000n,
    maxPriorityFeePerGas: 1_000_000n,
  });
  assert.ok(longer.length > payload.length);
});

function fake(wei: bigint | Error) {
  const calls: string[] = [];
  const client = {
    readContract: async (args: { address: string; functionName: string }) => {
      calls.push(args.functionName);
      if (wei instanceof Error) throw wei;
      return wei;
    },
  };
  return { client: withOverrides(realClient(), { readContract: client.readContract }), calls };
}

test('a measured fee is wei at the ETH price the bid used', async () => {
  const { client, calls } = fake(1_000_000_000_000n); // 1e12 wei
  const reading = await readL1FeeUsd(client, CALldata, 3_000);
  assert.equal(reading.source, 'measured');
  assert.equal(reading.wei, 1_000_000_000_000n);
  assert.equal(reading.usd, 0.003);
  assert.deepEqual(calls, ['getL1Fee']);
});

test('ethereum mainnet does not call the Base L1 oracle and charges zero', async () => {
  const { client, calls } = fake(1_000_000_000_000n);
  const reading = await readL1FeeUsd(client, CALldata, 3_000, 1);
  assert.equal(reading.source, 'measured');
  assert.equal(reading.wei, 0n);
  assert.equal(reading.usd, 0);
  assert.equal(reading.reason, undefined);
  assert.deepEqual(calls, [], 'mainnet must make zero L1 oracle reads');
});

test('Arbitrum One does not call the Base L1 oracle and charges a positive fallback', async () => {
  const { client, calls } = fake(1_000_000_000_000n);
  const reading = await readL1FeeUsd(client, CALldata, 3_000, 42161);
  assert.equal(reading.source, 'fallback');
  assert.equal(reading.usd, L1_FEE_FALLBACK_USD);
  assert.ok(reading.usd > 0, 'an unread Arbitrum L1 fee is never zero');
  assert.equal(reading.wei, 16_666_666_666_667n, 'the fallback wei is the USD ceiling at the ETH price');
  assert.match(reading.reason ?? '', /chain 42161 has no reader/);
  assert.deepEqual(calls, [], 'the Base GasPriceOracle predeploy must not be called on Arbitrum');
});

test('Base still reads the L1 oracle with chain id 8453', async () => {
  const { client, calls } = fake(2_000_000_000_000n);
  const reading = await readL1FeeUsd(client, CALldata, 3_000, 8453);
  assert.equal(reading.source, 'measured');
  assert.equal(reading.wei, 2_000_000_000_000n);
  assert.equal(reading.usd, 0.006);
  assert.deepEqual(calls, ['getL1Fee']);
});

test('representativePayload builds chain id 1 for mainnet and 8453 for Base and decodes to the same', () => {
  const shape = {
    to: '0xb157626af1AFC4438222895540Fad665D97C807d' as const,
    data: CALldata,
    gas: 2_500_000n,
    maxFeePerGas: 3_000_000n,
    maxPriorityFeePerGas: 1_000_000n,
  };
  const mainnet = parseTransaction(representativePayload({ ...shape, chainId: 1 }));
  const base = parseTransaction(representativePayload({ ...shape, chainId: 8453 }));
  assert.equal(mainnet.chainId, 1);
  assert.equal(base.chainId, 8453);
  assert.equal(mainnet.to?.toLowerCase(), shape.to.toLowerCase());
  assert.equal(base.to?.toLowerCase(), shape.to.toLowerCase());
  assert.equal(mainnet.data, base.data);
  assert.equal(mainnet.gas, base.gas);
  assert.equal(mainnet.maxFeePerGas, base.maxFeePerGas);
  assert.equal(mainnet.maxPriorityFeePerGas, base.maxPriorityFeePerGas);
  assert.equal(representativePayload(shape), representativePayload({ ...shape, chainId: 8453 }), 'Base is the default');
});

test('a failed read falls back to a positive ceiling and says why', async () => {
  const { client } = fake(new Error('oracle unreachable'));
  const reading = await readL1FeeUsd(client, CALldata, 3_000);
  assert.equal(reading.source, 'fallback');
  assert.equal(reading.usd, L1_FEE_FALLBACK_USD);
  assert.ok(reading.usd > 0, 'an unreadable L1 fee is never zero');
  assert.match(reading.reason ?? '', /oracle unreachable/);
});

test('a garbage answer is a failed read, not a free one', async () => {
  const { client } = fake(-1n);
  const reading = await readL1FeeUsd(client, CALldata, 3_000);
  assert.equal(reading.source, 'fallback');
  assert.ok(reading.usd > 0);
});

test('the L1 fee is what pushes a send over the daily gas budget', async () => {
  const policy = { ...loadPolicy('policy.json'), maxDailyGasUsd: 1.03, maxGasUsd: 60 };
  const worstCaseGasUsd = 1.0;
  const l1Usd = 0.05;

  // Without the L1 fee the send fits.
  const without = checkCaps(
    policy,
    { debtUsd: 1_000, gasUsd: worstCaseGasUsd },
    { ...freshState(0), gasUsdToday: 0 },
  );
  assert.equal(without.ok, true);

  // With it, the day is over: this is the spend that used to slip through.
  const withL1 = checkCaps(
    policy,
    { debtUsd: 1_000, gasUsd: worstCaseGasUsd + l1Usd },
    { ...freshState(0), gasUsdToday: 0 },
  );
  assert.equal(withL1.ok, false);
  assert.ok(!withL1.ok && withL1.rule === 'maxDailyGasUsd');
});

test('the oracle is the Base predeploy', () => {
  assert.equal(GAS_PRICE_ORACLE, '0x420000000000000000000000000000000000000F');
});
