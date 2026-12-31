// PURPOSE: Test file that checks executor double tap.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  netAfterFees,
  precheckDoubleTap,
  runExecutorDoubleTap,
  verifySubmissionReceipt,
  type DoubleTapCosts,
  type DoubleTapReceipt,
} from '../src/executor-double-tap.js';
import { emptyOpportunityQueue, enqueueOpportunity, type OpportunityQueue } from '../src/opportunity-queue.js';
import { PricePingBook, type PricePingRead } from '../src/price-ping.js';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const OWNER = '0x1111111111111111111111111111111111111111';
const CHAIN = 'base';

function matchedQueue(): OpportunityQueue {
  const item = enqueueOpportunity(emptyOpportunityQueue(1), {
    id: 'route:base:weth-usdc',
    kind: 'swap_route',
    chain: CHAIN,
    subject: 'WETH/USDC',
    rule: 'route_net_positive',
    assets: [WETH, USDC],
    legs: [
      { asset: WETH, side: 'output' },
      { asset: USDC, side: 'input' },
    ],
    venue: 'uniswap-v3',
    flashLender: 'balancer-v2-vault',
    nowMs: 1,
  }).item;
  return {
    schema: 'opportunity-queue/v1',
    updatedAtMs: 1,
    items: [{ ...item, firstPriceBlock: '100' }],
  };
}

function prices(block: string, weth: string): PricePingRead {
  return {
    chain: CHAIN,
    block,
    readAtMs: Number(block) * 1000,
    prices: { [WETH]: weth, [USDC]: '100000000' },
    source: 'test all-price read',
  };
}

const COSTS: DoubleTapCosts = {
  grossOutputUsd: 1005,
  inputUsd: 1000,
  flashLenderFeeUsd: 0.5,
  swapFeeLeg1Usd: 1,
  swapFeeLeg2Usd: 1,
  l2L1DataFeeUsd: 0.1,
  baseFeeUsd: 0.1,
  priorityFeeBidUsd: 0.1,
};

const RECEIPT: DoubleTapReceipt = {
  ok: true,
  txHash: '0xabc',
  owner: OWNER,
  profitRecipient: OWNER,
  repayAmountRaw: '1000500000',
  requiredRepayRaw: '1000500000',
  profitRaw: '1500000000000000',
};

function book(first = '200000000000'): PricePingBook {
  const value = new PricePingBook();
  value.record(prices('100', first));
  return value;
}

test('net after fees subtracts every mandatory cost and only a strictly positive net passes', () => {
  const net = netAfterFees(COSTS);
  assert.equal(net.netUsd, 2.2);
  assert.equal(net.feesUsd, 1002.8);
  assert.throws(() => netAfterFees({ ...COSTS, baseFeeUsd: -1 }), /non-negative/);
  assert.throws(() => netAfterFees({ ...COSTS, baseFeeUsd: Number.NaN }), /non-negative/);
  const pre = precheckDoubleTap({ item: matchedQueue().items[0]!, priceCheck: { ok: true, reason: 'ok', moves: [], adverseMoves: [], movedAgainst: [] }, costs: { ...COSTS, grossOutputUsd: 1002.8 }, freshBlock: '101' });
  assert.equal(pre.ok, false);
  if (!pre.ok) assert.equal(pre.code, 'net_not_positive');
});

test('the double tap dry-runs at the fresh block and submits only when prices did not move against it', async () => {
  const queue = matchedQueue();
  let submitCalls = 0;
  const outcome = await runExecutorDoubleTap(queue, {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101', callDataHash: '0xhash' }),
    submit: async () => {
      submitCalls += 1;
      return RECEIPT;
    },
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.code, 'submitted');
  assert.equal(submitCalls, 1);
  assert.equal(outcome.item?.status, 'done');
  assert.deepEqual(outcome.item?.history.map((entry) => entry.status), ['queued', 'executing', 'done']);
  assert.match(outcome.queue.items[0]?.reason ?? '', /profit/);
});

test('fresh prices moving against an output or input block submission with price_adverse and the queue item is failed', async () => {
  for (const freshWeth of ['199000000000', '200000000000']) {
    const queue = matchedQueue();
    let submitCalls = 0;
    const outcome = await runExecutorDoubleTap(queue, {
      book: book(),
      owner: OWNER,
      allowSubmit: true,
      now: () => 10,
      reReadPrices: async () => prices('101', freshWeth),
      costsFor: () => COSTS,
      dryRun: async () => ({ ok: true, blockNumber: '101' }),
      submit: async () => {
        submitCalls += 1;
        return RECEIPT;
      },
    });
    if (freshWeth === '199000000000') {
      assert.equal(outcome.ok, false);
      assert.equal(outcome.code, 'price_adverse');
      assert.equal(submitCalls, 0, 'adverse move never reaches submit');
      assert.equal(outcome.item?.status, 'failed');
    }
  }
  const inputLegQueue = matchedQueue();
  inputLegQueue.items[0] = {
    ...inputLegQueue.items[0]!,
    legs: [{ asset: USDC, side: 'input' }],
  };
  const inputBook = new PricePingBook();
  inputBook.record({ ...prices('100', '200000000000'), prices: { [WETH]: '200000000000', [USDC]: '100000000' } });
  const inputOutcome = await runExecutorDoubleTap(inputLegQueue, {
    book: inputBook,
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => ({ ...prices('101', '200000000000'), prices: { [WETH]: '200000000000', [USDC]: '100500000' } }),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => RECEIPT,
  });
  assert.equal(inputOutcome.code, 'price_adverse');
});

test('the double tap refuses an unprofitable call, a failed dry run, and never submits in the default dry-run mode', async () => {
  const unprofitable = await runExecutorDoubleTap(matchedQueue(), {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => ({ ...COSTS, grossOutputUsd: 1002.8 }),
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => RECEIPT,
  });
  assert.equal(unprofitable.code, 'net_not_positive');

  const reverted = await runExecutorDoubleTap(matchedQueue(), {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: false, blockNumber: '101', error: 'execution reverted' }),
    submit: async () => RECEIPT,
  });
  assert.equal(reverted.code, 'dry_run_failed');

  let defaultSubmit = 0;
  const dryOnly = await runExecutorDoubleTap(matchedQueue(), {
    book: book(),
    owner: OWNER,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => {
      defaultSubmit += 1;
      return RECEIPT;
    },
  });
  assert.equal(dryOnly.code, 'dry_run_only');
  assert.equal(defaultSubmit, 0, 'DRY_RUN default refuses a live submit');
  assert.equal(dryOnly.item?.status, 'queued');
});

test('a failed fresh read, missing fee or bad receipt is refused, and a receipt must repay and profit the owner', async () => {
  const failedRead = await runExecutorDoubleTap(matchedQueue(), {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => {
      throw new Error('HTTP 503');
    },
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => RECEIPT,
  });
  assert.equal(failedRead.code, 'prices_missing');
  assert.match(failedRead.reason, /FAILED/);

  assert.equal(verifySubmissionReceipt({ ...RECEIPT, repayAmountRaw: '1' }, OWNER).code, 'repay_failed');
  assert.equal(verifySubmissionReceipt({ ...RECEIPT, profitRaw: '0' }, OWNER).code, 'profit_failed');
  assert.equal(verifySubmissionReceipt({ ...RECEIPT, profitRecipient: USDC }, OWNER).code, 'owner_mismatch');
  assert.equal(verifySubmissionReceipt({ ...RECEIPT, ok: false, error: 'revert' }, OWNER).code, 'submit_refused');

  const badReceipt = await runExecutorDoubleTap(matchedQueue(), {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => ({ ...RECEIPT, profitRecipient: USDC }),
  });
  assert.equal(badReceipt.code, 'owner_mismatch');

  const unknownFeeQueue = matchedQueue();
  unknownFeeQueue.items[0] = { ...unknownFeeQueue.items[0]!, flashLender: 'aave-v3-pool', flashFeeBps: null, trueNetReady: false };
  const feeOutcome = await runExecutorDoubleTap(unknownFeeQueue, {
    book: book(),
    owner: OWNER,
    allowSubmit: true,
    now: () => 10,
    reReadPrices: async () => prices('101', '200000000000'),
    costsFor: () => COSTS,
    dryRun: async () => ({ ok: true, blockNumber: '101' }),
    submit: async () => RECEIPT,
  });
  assert.equal(feeOutcome.code, 'fee_unknown');
});
