// PURPOSE: Test file that checks flash fee.test for aave-keeper-base.
/**
 * The Balancer flash fee, read instead of assumed.
 *
 * Every case here is a way the reading can go wrong on a live keeper: a fee
 * governance moved, a collector that does not answer, a value that cannot be a
 * fee. None of them may resolve to "free".
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import { realClient, withOverrides } from './helpers/chain-double.js';
import { readFileSync } from 'node:fs';
import {
  BALANCER_V2_VAULT,
  DEFAULT_MAX_FLASH_FEE_BPS,
  FLASH_FEE_MAX_AGE_MS,
  parseFlashFeeBps,
  readBalancerFlashFeeBps,
} from '../src/flash-fee.js';
import { loadPolicy } from '../src/policy.js';

const COLLECTOR = '0x00000000000000000000000000000000000000c1' as Address;
const WAD = 10n ** 18n;
/** One basis point in WAD. */
const BP = WAD / 10_000n;

test('a WAD fee is whole bps, floored', () => {
  assert.equal(parseFlashFeeBps(0n), 0);
  assert.equal(parseFlashFeeBps(5n * BP), 5);
  assert.equal(parseFlashFeeBps(100n * BP), 100);
  assert.equal(parseFlashFeeBps(WAD), 10_000);
  // Between two bps: floored, which never overstates the fee.
  assert.equal(parseFlashFeeBps(BP + 1n), 1);
});

test('a value that cannot be a fee is a failure, not a small fee', () => {
  assert.equal(parseFlashFeeBps(WAD + 1n), undefined);
  assert.equal(parseFlashFeeBps(-1n), undefined);
});

function fake(script: { collector?: Address; fee?: bigint; vaultFails?: boolean; feeFails?: boolean }) {
  const calls: string[] = [];
  const client = {
    readContract: async (args: { address: Address; functionName: string }) => {
      calls.push(args.functionName);
      if (args.functionName === 'getProtocolFeesCollector') {
        if (script.vaultFails === true) throw new Error('vault unreachable');
        return script.collector ?? COLLECTOR;
      }
      if (args.functionName === 'getFlashLoanFeePercentage') {
        if (script.feeFails === true) throw new Error('collector unreachable');
        return script.fee ?? 0n;
      }
      throw new Error(`unscripted call ${args.functionName}`);
    },
  };
  return { client: withOverrides(realClient(), { readContract: client.readContract }), calls };
}

test('reads the collector and the fee it charges', async () => {
  const { client, calls } = fake({ fee: 5n * BP });
  const reading = await readBalancerFlashFeeBps(client);
  assert.deepEqual(reading, { ok: true, bps: 5, collector: COLLECTOR });
  // Both reads went to the Vault, then to the collector it named.
  assert.deepEqual(calls, ['getProtocolFeesCollector', 'getFlashLoanFeePercentage']);
});

test('a zero collector is a reading of zero, not a failure', async () => {
  const { client, calls } = fake({ collector: '0x0000000000000000000000000000000000000000' });
  const reading = await readBalancerFlashFeeBps(client);
  assert.deepEqual(reading, { ok: true, bps: 0, collector: '0x0000000000000000000000000000000000000000' });
  // The second call would be meaningless, so it is not made.
  assert.deepEqual(calls, ['getProtocolFeesCollector']);
});

test('a Vault that does not answer is a named failure', async () => {
  const { client } = fake({ vaultFails: true });
  const reading = await readBalancerFlashFeeBps(client);
  assert.equal(reading.ok, false);
  assert.ok(!reading.ok && reading.reason.includes('getProtocolFeesCollector failed'));
});

test('a collector that does not answer is a named failure', async () => {
  const { client } = fake({ feeFails: true });
  const reading = await readBalancerFlashFeeBps(client);
  assert.equal(reading.ok, false);
  assert.ok(!reading.ok && reading.reason.includes('getFlashLoanFeePercentage failed'));
});

test('an impossible fee is a failure, never a cheap one', async () => {
  const { client } = fake({ fee: 2n * WAD });
  const reading = await readBalancerFlashFeeBps(client);
  assert.equal(reading.ok, false);
  assert.ok(!reading.ok && reading.reason.includes('impossible flash fee'));
});

test('the read goes to the Vault the contract borrows from', () => {
  // The keeper reads the same Vault the deployed liquidator calls; a different
  // address would price a fee nobody charges.
  assert.equal(BALANCER_V2_VAULT, '0xBA12222222228d8Ba445958a75a0704d566BF2C8');
  assert.equal(FLASH_FEE_MAX_AGE_MS, 300_000);
});

test('the flash fee stop, provider ids and V2 defaults match the m355 canon', () => {
  // m355 gas and flash-lender fee research, read 2026-12-25 11:40 PST:
  // Balancer V2, Spark and DssFlash flashFee read 0; Aave V3 read 5 bps.
  // The fallback stop equals policy maxFlashFeeBps so a failed read is priced
  // at the same hard stop a live fee is checked against.
  const policy = loadPolicy('policy.json');
  assert.equal(DEFAULT_MAX_FLASH_FEE_BPS, 10);
  assert.equal(DEFAULT_MAX_FLASH_FEE_BPS, policy.maxFlashFeeBps, 'fee fallback must equal the policy stop');
  assert.equal(FLASH_FEE_MAX_AGE_MS, 300_000);
  const source = readFileSync('contracts/FlashLiquidator.sol', 'utf8');
  for (let id = 1; id <= 18; id += 1) {
    assert.match(source, new RegExp(`internal constant PROVIDER_\\w+ = ${id};`), `provider id ${id} must stay wired`);
  }
  assert.match(source, /if \(bps == 0\) bps = provider == PROVIDER_PANCAKE_V2 \? 25 : 30;/);
});
