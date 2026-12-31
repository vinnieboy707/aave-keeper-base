// PURPOSE: Test file that checks send fees.test for aave-keeper-base.
/**
 * The owner and deploy scripts price the fee once and send at that same fee.
 *
 * G7: `scripts/set-operator.ts`, `scripts/allow-paths.ts` and `scripts/deploy.ts`
 * checked a fee and then sent with gas only, so a fee rise between the check
 * and the send could make the send fail or underpay. These tests prove the
 * shared rule: a fee rise is covered by the balance check, a failed estimate or
 * a failed balance read refuses loudly, and each script sends the pinned fee
 * fields.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { gasRefusal } from '../src/allow-paths.js';
import {
  feeFieldsRefusal,
  gasCostAtMaxFee,
  pinnedSendFields,
  readBalanceLoudly,
  readPinnedFees,
} from '../src/send-fees.js';

describe('the pinned fee covers a fee rise before the send', () => {
  it('a balance that covered the old gas price is refused at the pinned max fee', () => {
    const gas = 1_000_000n;
    const oldGasPrice = 1_000_000_000n;
    const fees = pinnedSendFields({ maxFeePerGas: 120_000_000_000n, maxPriorityFeePerGas: 2_000_000_000n });
    const balanceWei = gas * oldGasPrice * 2n;
    assert.ok(balanceWei >= gas * oldGasPrice, 'the balance covers the old gas price');
    const cost = gasCostAtMaxFee({ gas, fees });
    assert.equal(cost, gas * fees.maxFeePerGas);
    assert.ok(cost > balanceWei, 'the raised fee costs more than the old-price balance');
    const refusal = gasRefusal({ balanceWei, costWei: cost, chainName: 'ethereum' }) ?? '';
    assert.match(refusal, /holds 2000000000000000 wei/);
    assert.match(refusal, /120000000000000000 wei of estimated gas/);
    assert.equal(gasRefusal({ balanceWei: cost, costWei: cost, chainName: 'ethereum' }), undefined);
  });

  it('the send fields are the exact pinned max fee and tip', () => {
    const fees = pinnedSendFields({ maxFeePerGas: 93_360_000n, maxPriorityFeePerGas: 1_000_000n });
    assert.deepEqual(fees, { maxFeePerGas: 93_360_000n, maxPriorityFeePerGas: 1_000_000n });
  });
});

describe('a missing fee or balance refuses loudly, never as zero', () => {
  it('a failed fee estimate refuses loudly and names the context', async () => {
    await assert.rejects(
      readPinnedFees({ context: 'owner rotation', estimate: () => Promise.reject(new Error('rpc down')) }),
      /refusing to sign: the owner rotation fee estimate failed: rpc down\. Nothing was signed\./,
    );
  });

  it('a fee estimate with a missing or impossible field refuses loudly', async () => {
    await assert.rejects(
      readPinnedFees({ context: 'deploy', estimate: () => Promise.resolve({ maxPriorityFeePerGas: 1n }) }),
      /the deploy fee estimate has no positive maxFeePerGas/,
    );
    await assert.rejects(
      readPinnedFees({ context: 'deploy', estimate: () => Promise.resolve({ maxFeePerGas: 100n }) }),
      /the deploy fee estimate has no usable maxPriorityFeePerGas/,
    );
    await assert.rejects(
      readPinnedFees({ context: 'deploy', estimate: () => Promise.resolve({ maxFeePerGas: 100n, maxPriorityFeePerGas: 101n }) }),
      /the deploy fee estimate has a tip above maxFeePerGas/,
    );
    assert.equal(feeFieldsRefusal({ context: 'deploy', fees: { maxFeePerGas: 100n, maxPriorityFeePerGas: 100n } }), undefined);
  });

  it('a failed or empty balance read refuses loudly and never reads as zero', async () => {
    await assert.rejects(
      readBalanceLoudly({ context: 'owner allowlist', read: () => Promise.reject(new Error('timeout')) }),
      /refusing to sign: the owner allowlist balance read failed: timeout\. Nothing was signed\./,
    );
    await assert.rejects(
      readBalanceLoudly({ context: 'owner allowlist', read: () => Promise.resolve(undefined) }),
      /refusing to sign: the owner allowlist balance read returned no balance\. Nothing was signed\./,
    );
    assert.equal(await readBalanceLoudly({ context: 'owner allowlist', read: () => Promise.resolve(5n) }), 5n);
  });
});

describe('each owner and deploy script pins the fee on the send', () => {
  const scripts = [
    { file: 'scripts/send-mainnet-gas.ts', send: 'sendTransaction' },
    { file: 'scripts/set-operator.ts', send: 'writeContract' },
    { file: 'scripts/allow-paths.ts', send: 'writeContract' },
    { file: 'scripts/deploy.ts', send: 'deployContract' },
  ];
  const sendCall = (source: string, file: string, name: string): string => {
    const at = source.indexOf(`wallet.${name}({`);
    assert.ok(at >= 0, `${file} must call wallet.${name}`);
    const end = source.indexOf('});', at);
    assert.ok(end > at, `${file} must close the ${name} call`);
    return source.slice(at, end + 3);
  };
  for (const script of scripts) {
    it(`${script.file} estimates the fee, prices gas at maxFeePerGas, and sends the pinned fields`, () => {
      const source = readFileSync(script.file, 'utf8');
      assert.match(source, /readPinnedFees\(\{[\s\S]*?estimate: \(\) => client\.estimateFeesPerGas\(\)/, 'the script reads the fee through readPinnedFees');
      assert.match(source, /readBalanceLoudly\(/, 'the script reads the balance through readBalanceLoudly');
      assert.match(source, /gasCostAtMaxFee\(/, 'the script prices the gas at the pinned max fee');
      assert.ok(
        source.includes('const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);'),
        'the script names the pinned max fee and tip',
      );
      assert.ok(
        sendCall(source, script.file, script.send).includes('...pinnedSendFields(fees)'),
        `${script.file} sends without the pinned fee fields`,
      );
      assert.equal(source.includes('getGasPrice'), false, `${script.file} must not price from eth_gasPrice`);
    });
  }
});
