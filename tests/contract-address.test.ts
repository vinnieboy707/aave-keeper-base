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
import { LIVE_FLASH_LIQUIDATOR } from '../src/config.js';

const RECORD = 'data/executor-deployment.json';

test('the address the config exports is the deployment record, checksummed', () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8')) as { chainId?: number; contract?: string };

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
});
