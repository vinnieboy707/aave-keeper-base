// PURPOSE: Test file that checks bundle preflight.test for aave-keeper-base.
/**
 * The bundle path's pre-post checks, one test each.
 *
 * Every test drives `guardedSubmit`, which is the only route from the bundle path
 * to a relay. A refused check must leave the post spy at zero, and the record must
 * say which check failed and what it cost.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { keccak256, type Address, type Hex } from 'viem';
import { bundleCostWei } from '../src/bundle.js';
import { lenderSourceFor } from '../src/loan-source.js';
import {
  PREFLIGHT_BUDGET_MS,
  bundlePreflight,
  guardedSubmit,
  preSendGuard,
  preSendPreflight,
  type PreflightInput,
  type PreSendInput,
} from '../src/bundle-preflight.js';

const CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as Address;
const OTHER_CONTRACT = '0xb157626af1AFC4438222895540Fad665D97C807d' as Address;
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
const STRANGER = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0' as Address;
const OK_RESULT = '0x' as Hex;

/** A clock that advances 1 ms per read, so every check has a real duration. */
function clock(start = 1_000): { now: () => number; advance: (ms: number) => void } {
  let at = start;
  return { now: () => at, advance: (ms: number) => (at += ms) };
}

function input(overrides: Partial<PreflightInput> = {}): PreflightInput {
  const clockRef = clock();
  return {
    expectedChainId: 1,
    rpcChainId: 1,
    expectedContract: CONTRACT,
    payloadContract: CONTRACT,
    contractCode: '0x6000',
    signer: OPERATOR,
    contractOperator: OPERATOR,
    expectedNonce: 7,
    payloadNonce: 7,
    ownerBalanceWei: 10n ** 18n,
    gasCostWei: 10n ** 15n,
    targetBlock: 101,
    simulate: async () => OK_RESULT,
    now: () => clockRef.now(),
    ...overrides,
  };
}

/** Runs the guarded path with a post spy, and returns what happened. */
async function attempt(pre: PreflightInput): Promise<{
  record: Awaited<ReturnType<typeof bundlePreflight>>;
  posts: number;
}> {
  let posts = 0;
  const result = await guardedSubmit({
    preflight: () => bundlePreflight(pre),
    post: async () => {
      posts += 1;
      return 'posted';
    },
  });
  return { record: result.record, posts };
}

describe('a refusal never contacts a relay', () => {
  it('refuses a key that is not the operator', async () => {
    const { record, posts } = await attempt(input({ signer: STRANGER }));
    assert.equal(record.ok, false);
    assert.equal(record.code, 'operator');
    assert.match(record.failed ?? '', /names .* as operator/);
    assert.equal(posts, 0, 'the relay was not called');
  });

  it('refuses a payload for another contract', async () => {
    const { record, posts } = await attempt(input({ payloadContract: OTHER_CONTRACT }));
    assert.equal(record.code, 'contract');
    assert.match(record.failed ?? '', /chain entry names/);
    assert.equal(posts, 0);
  });

  it('refuses a contract with no code', async () => {
    const { record, posts } = await attempt(input({ contractCode: '0x' }));
    assert.equal(record.code, 'contract-code');
    assert.equal(posts, 0);
  });

  it('refuses code whose hash is not the expected deployment hash', async () => {
    const { record, posts } = await attempt(input({ expectedCodeHash: `0x${'11'.repeat(32)}` }));
    assert.equal(record.code, 'contract-code');
    assert.match(record.failed ?? '', /hashes to 0x[0-9a-f]{64}, expected 0x1111/);
    assert.equal(posts, 0);
  });

  it('passes the code check when the hash matches the expected deployment hash', async () => {
    const { record, posts } = await attempt(input({ expectedCodeHash: keccak256('0x6000') }));
    assert.equal(record.ok, true);
    assert.equal(posts, 1);
  });

  it('refuses the wrong chain', async () => {
    const { record, posts } = await attempt(input({ rpcChainId: 8453 }));
    assert.equal(record.code, 'chain');
    assert.match(record.failed ?? '', /reports chain 8453, expected 1/);
    assert.equal(posts, 0);
  });

  it('refuses a stale nonce', async () => {
    const { record, posts } = await attempt(input({ expectedNonce: 9 }));
    assert.equal(record.code, 'nonce');
    assert.match(record.failed ?? '', /carries nonce 7, but the chain says 9/);
    assert.equal(posts, 0);
  });

  it('refuses a signer who cannot pay the gas', async () => {
    const { record, posts } = await attempt(input({ ownerBalanceWei: 1n }));
    assert.equal(record.code, 'gas');
    assert.equal(posts, 0);
  });

  it('refuses a simulated revert, with the reason recorded', async () => {
    const { record, posts } = await attempt(
      input({
        simulate: async () => {
          throw new Error('execution reverted: PathNotAllowed');
        },
      }),
    );
    assert.equal(record.code, 'simulate');
    assert.match(record.failed ?? '', /reverts at block 101: execution reverted: PathNotAllowed/);
    assert.equal(record.block, 101);
    assert.equal(record.nonce, 7);
    assert.equal(posts, 0);
  });

  it('posts once when every check passes', async () => {
    const { record, posts } = await attempt(input());
    assert.equal(record.ok, true);
    assert.equal(record.code, 'ok');
    assert.equal(posts, 1);
  });
});

describe('the gas check covers the whole bundle cost', () => {
  it('refuses a signer who can pay execution gas but not the builder payment and its gas', async () => {
    const maxFeePerGas = 20_000_000_000n;
    const gasBid = 650_000n;
    const bidWei = 1_000_000_000_000_000n;
    const executionOnly = gasBid * maxFeePerGas;
    const fullCost = bundleCostWei({ bidWei, gasBid, maxFeePerGas });
    assert.equal(fullCost, bidWei + (gasBid + 21_000n) * maxFeePerGas);
    assert.ok(fullCost > executionOnly, 'the full bundle cost is above execution gas alone');

    const { record, posts } = await attempt(input({ ownerBalanceWei: executionOnly, gasCostWei: fullCost }));
    assert.equal(record.ok, false);
    assert.equal(record.code, 'gas');
    assert.match(record.failed ?? '', /under the \d+ wei this attempt can cost/);
    assert.equal(posts, 0, 'the relay was not called');

    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(
      source,
      /gasCostWei: bundleCostWei\(\{ bidWei: bid\.bidWei, gasBid, maxFeePerGas: prepared\.bid\.maxFeePerGas \}\)/,
      'the keeper must pass the full bundle cost, not execution gas alone',
    );
  });

  it('refuses a signer whose balance minus the bundle cost is under the operator reserve', async () => {
    const maxFeePerGas = 20_000_000_000n;
    const gasBid = 650_000n;
    const bidWei = 1_000_000_000_000_000n;
    const fullCost = bundleCostWei({ bidWei, gasBid, maxFeePerGas });
    const reserve = 5_000_000_000_000_000n;
    const { record, posts } = await attempt(
      input({ ownerBalanceWei: fullCost + reserve - 1n, gasCostWei: fullCost, reserveWei: reserve }),
    );
    assert.equal(record.ok, false);
    assert.equal(record.code, 'gas');
    assert.match(record.failed ?? '', /plus the 5000000000000000 wei reserve/);
    assert.equal(posts, 0, 'the relay was not called');

    const exact = await attempt(
      input({ ownerBalanceWei: fullCost + reserve, gasCostWei: fullCost, reserveWei: reserve }),
    );
    assert.equal(exact.record.ok, true);
    assert.equal(exact.posts, 1);

    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /reserveWei: cfg\.minSignerEthWei/, 'the bundle preflight must keep the operator reserve');
  });

  it('the keeper returns the builder payment and its gas in the bundle spend', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /spendGasUsd: prepared\.bid\.worstCaseGasUsd \+ bid\.bidUsd \+ paymentGasUsd/);
    assert.match(source, /const extraGasWei = bid\.bidWei \+ BUNDLE_PAYMENT_GAS \* prepared\.bid\.maxFeePerGas/);
  });
});

describe('the record carries the cost of the checks', () => {
  it('measures every check, names the slowest, and flags the budget', async () => {
    const clockRef = clock();
    const record = await bundlePreflight(
      input({
        now: () => clockRef.now(),
        // Each read costs 5 ms; the simulation costs 250 ms, over the 200 ms budget.
        simulate: async () => {
          clockRef.advance(250);
          return OK_RESULT;
        },
        contractCode: '0x6000',
      }),
    );
    assert.equal(record.ok, true);
    assert.equal(record.checks.length, 7);
    assert.equal(record.slowest, 'simulate');
    assert.equal(record.overBudget, true, 'over 200 ms is named, not hidden');
    assert.ok(record.ms > PREFLIGHT_BUDGET_MS);
    for (const check of record.checks) assert.equal(typeof check.ms, 'number');
  });

  it('stops at the first refusal and does not time checks it did not run', async () => {
    let simulated = 0;
    const record = await bundlePreflight(
      input({
        signer: STRANGER,
        simulate: async () => {
          simulated += 1;
          return OK_RESULT;
        },
      }),
    );
    assert.equal(record.code, 'operator');
    assert.deepEqual(
      record.checks.map((check) => check.code),
      ['chain', 'contract', 'contract-code', 'operator'],
      'the expensive checks after the failure never ran',
    );
    assert.equal(simulated, 0, 'no eth_call was paid for');
  });
});

describe('the shared pre-send check runs the fresh reads before every send', () => {
  const reads = {
    chainId: async () => 1,
    code: async () => '0x6000' as Hex,
    operator: async () => OPERATOR,
    nonce: async () => 7,
    balance: async () => 10n ** 18n,
    lenderBalance: async () => 10n ** 30n,
  };
  const preSend = (overrides: Partial<PreSendInput> = {}): PreSendInput => ({
    expectedChainId: 1,
    contract: CONTRACT,
    operatorContract: CONTRACT,
    signer: OPERATOR,
    payloadNonce: 7,
    gasCostWei: 10n ** 15n,
    simulate: async () => OK_RESULT,
    reads,
    ...overrides,
  });

  it('passes when every fresh read and simulation holds', async () => {
    const record = await preSendPreflight(preSend());
    assert.equal(record.ok, true);
    assert.deepEqual(
      record.checks.map((check) => check.code),
      ['chain', 'contract', 'contract-code', 'operator', 'nonce', 'gas', 'simulate'],
    );
  });

  it('refuses a failed fresh simulation with a plain reason before signing', async () => {
    await assert.rejects(
      preSendGuard(
        preSend({
          simulate: async () => {
            throw new Error('execution reverted: PathNotAllowed');
          },
        }),
      ),
      /send refused \(simulate\): the signed call reverts: execution reverted: PathNotAllowed/,
    );
  });

  it('refuses lender_capacity when the chosen lender live balance falls below the trade size', async () => {
    const source = lenderSourceFor(1, 'balancer-v2');
    assert.ok(source !== undefined, 'balancer-v2 is a chain 1 lender');
    const amount = 10n ** 18n;
    let balanceReads = 0;
    await assert.rejects(
      preSendGuard(
        preSend({
          lender: {
            source,
            debtAsset: '0x4200000000000000000000000000000000000006' as Address,
            debtAssetSymbol: 'WETH',
            amount,
          },
          reads: {
            ...reads,
            lenderBalance: async () => {
              balanceReads += 1;
              return amount - 1n;
            },
          },
        }),
      ),
      /send refused \(lender_capacity\): the chosen lender balancer-v2 holds 999999999999999999 WETH, below the 1000000000000000000 WETH this trade needs/,
    );
    assert.equal(balanceReads, 1, 'the chosen lender live balance is re-read once before signing');
  });
});

describe('the bundle path composes the checks, not skips them', () => {
  it('the keeper posts through the guarded path', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /guardedSubmit\(/);
    assert.match(source, /preSendPreflight\(/);
    assert.match(source, /keeperPreSendReads\(client\)/);
    assert.match(source, /preflightMs/);
  });
});


it('m376: a passing preflight over the 200 ms budget is refused and post never runs', async () => {
  const clockRef = clock();
  let posted = 0;
  const result = await guardedSubmit({
    preflight: async () =>
      bundlePreflight(
        input({
          now: () => clockRef.now(),
          simulate: async () => {
            clockRef.advance(250);
            return OK_RESULT;
          },
          contractCode: '0x6000',
        }),
      ),
    post: async () => {
      posted += 1;
      return 'sent';
    },
  });
  assert.equal(result.posted, false);
  assert.equal(posted, 0, 'the relay post callback must not run after an over-budget preflight');
  assert.equal(result.record.ok, false);
  assert.equal(result.record.code, 'budget');
  assert.match(result.record.failed ?? '', /over the 200 ms budget/);
});
