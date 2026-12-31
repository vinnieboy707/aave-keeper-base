// PURPOSE: Test file that checks contract address.test for aave-keeper-base.
/**
 * One contract address, and the record it answers to.
 *
 * The audit found the old v3 contract still named in the money path, beside the
 * live v4 one. A comment cannot stop that: this test reads the deployment record
 * the executor checks against, and refuses when the address `src/config.ts`
 * exports is anything but that exact string, checksummed.
 *
 * Put the old address back in `LIVE_FLASH_LIQUIDATOR` and this goes red.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getAddress } from 'viem';
import { BASE_CHAIN_ID, chainEntry } from '../src/chains.js';
import { LIVE_FLASH_LIQUIDATOR } from '../src/config.js';

const RECORD = 'data/executor-deployment.json';

test('the address the config exports is the deployment record, checksummed', () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8')) as {
    chainId?: number;
    contract?: string;
    codeHash?: string;
    codeBytes?: number;
  };

  assert.equal(record.chainId, 8453, 'the deployment record must be Base');
  assert.equal(typeof record.contract, 'string', 'the deployment record must name a contract');
  const recorded = record.contract as string;

  // The same string, not the same bytes in another case: a case difference is a
  // copy that can drift, and this is the address a liquidation is sent to.
  assert.equal(
    LIVE_FLASH_LIQUIDATOR,
    recorded,
    `src/config.ts exports ${LIVE_FLASH_LIQUIDATOR}; ${RECORD} records ${recorded}`,
  );

  // A checksummed address survives a round trip through getAddress. A lowercased
  // or mixed-case copy does not, and neither does a hand-typed one.
  assert.equal(getAddress(recorded), recorded, `${recorded} in ${RECORD} is not checksummed`);
  assert.equal(getAddress(LIVE_FLASH_LIQUIDATOR), LIVE_FLASH_LIQUIDATOR, 'the exported address is not checksummed');
  const baseEntry = chainEntry(BASE_CHAIN_ID);
  assert.equal(baseEntry.flashLiquidator, LIVE_FLASH_LIQUIDATOR, 'the Base chain entry must be the same address');
  assert.equal(record.codeHash, baseEntry.flashLiquidatorCodeHash, 'the record code hash must match the Base chain entry');
  assert.equal(baseEntry.flashLiquidatorCodeHash, '0x7fbf97feeaa78c82279b442e783d89d050fcd7b232551959a48ff65b847f725c');
  assert.equal(record.codeBytes, 22702, 'the live Base contract is 22,702 bytes');
});
