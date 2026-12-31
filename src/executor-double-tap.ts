// PURPOSE: Executor double tap.
/**
 * Executor double tap.
 *
 * The executor takes the opportunity queue head, re-reads the chain's prices
 * fresh, compares the fresh read with the earlier read at the first block,
 * refuses any adverse move, requires net profit strictly above zero after all
 * fees, dry-runs the exact call at the current block, and only then submits to
 * the contract and the matched flash lender. The receipt must prove repayment
 * and profit to the owner wallet. Every refusal is a named code; failed reads
 * stay FAILED and never become zero. `allowSubmit` is false by default, so a
 * dry run never sends.
 */
import { adverseMovesForLegs, type DoubleTapPriceCheck, type PricePingBook, type PricePingRead } from './price-ping.js';
import {
  advanceOpportunity,
  queueHead,
  setFirstPriceBlock,
  type OpportunityQueue,
  type OpportunityQueueItem,
} from './opportunity-queue.js';

export type DoubleTapRefusalCode =
  | 'queue_empty'
  | 'not_matched'
  | 'fee_unknown'
  | 'costs_missing'
  | 'prices_missing'
  | 'price_adverse'
  | 'net_not_positive'
  | 'dry_run_failed'
  | 'stale_block'
  | 'dry_run_only'
  | 'no_sender'
  | 'submit_refused'
  | 'owner_mismatch'
  | 'repay_failed'
  | 'profit_failed'
  | 'receipt_bad';

export interface DoubleTapCosts {
  grossOutputUsd: number;
  inputUsd: number;
  flashLenderFeeUsd: number;
  swapFeeLeg1Usd: number;
  swapFeeLeg2Usd: number;
  l2L1DataFeeUsd: number;
  baseFeeUsd: number;
  priorityFeeBidUsd: number;
}

export interface NetResult {
  netUsd: number;
  feesUsd: number;
}

export function netAfterFees(costs: DoubleTapCosts): NetResult {
  const terms: [string, number][] = [
    ['grossOutputUsd', costs.grossOutputUsd],
    ['inputUsd', costs.inputUsd],
    ['flashLenderFeeUsd', costs.flashLenderFeeUsd],
    ['swapFeeLeg1Usd', costs.swapFeeLeg1Usd],
    ['swapFeeLeg2Usd', costs.swapFeeLeg2Usd],
    ['l2L1DataFeeUsd', costs.l2L1DataFeeUsd],
    ['baseFeeUsd', costs.baseFeeUsd],
    ['priorityFeeBidUsd', costs.priorityFeeBidUsd],
  ];
  for (const [name, value] of terms) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`double tap: cost ${name} must be a finite non-negative number, got ${String(value)}`);
    }
  }
  const feesUsd =
    costs.inputUsd +
    costs.flashLenderFeeUsd +
    costs.swapFeeLeg1Usd +
    costs.swapFeeLeg2Usd +
    costs.l2L1DataFeeUsd +
    costs.baseFeeUsd +
    costs.priorityFeeBidUsd;
  const netUsd = Math.round((costs.grossOutputUsd - feesUsd + Number.EPSILON) * 1e8) / 1e8;
  return { netUsd, feesUsd: Math.round(feesUsd * 1e8) / 1e8 };
}

export interface DoubleTapDryRun {
  ok: boolean;
  blockNumber: string;
  callDataHash?: string;
  gasUsed?: string;
  error?: string;
}

export interface DoubleTapReceipt {
  ok: boolean;
  txHash?: string;
  owner: string;
  profitRecipient: string;
  repayAmountRaw: string;
  requiredRepayRaw: string;
  profitRaw: string;
  error?: string;
}

export type DoubleTapPrecheck =
  | {
      ok: true;
      item: OpportunityQueueItem;
      priceCheck: DoubleTapPriceCheck;
      netUsd: number;
      feesUsd: number;
      freshBlock: string;
    }
  | {
      ok: false;
      code: DoubleTapRefusalCode;
      reason: string;
      item: OpportunityQueueItem;
      priceCheck?: DoubleTapPriceCheck;
      netUsd?: number;
    };

export interface PrecheckInput {
  item: OpportunityQueueItem;
  priceCheck: DoubleTapPriceCheck;
  costs: DoubleTapCosts;
  freshBlock: string;
  dryRunBlock?: string;
  minProfitUsd?: number;
}

export function precheckDoubleTap(input: PrecheckInput): DoubleTapPrecheck {
  const { item } = input;
  if (
    item.venueMatch !== 'MATCHED' ||
    item.flashLenderMatch !== 'MATCHED' ||
    item.venue === null ||
    item.flashLender === null
  ) {
    return { ok: false, code: 'not_matched', reason: `venue and flash lender must both match: ${item.reason}`, item };
  }
  if (item.flashFeeBps === null || item.trueNetReady !== true) {
    return { ok: false, code: 'fee_unknown', reason: `flash lender ${item.flashLender} has an UNKNOWN fee; true net cannot be proven`, item };
  }
  if (!input.priceCheck.ok) {
    return { ok: false, code: 'prices_missing', reason: input.priceCheck.reason, item, priceCheck: input.priceCheck };
  }
  const adverse = adverseMovesForLegs(input.priceCheck, item.legs);
  if (adverse.length > 0) {
    const names = adverse.map((move) => `${move.asset} ${move.direction} ${move.deltaBps} bps`).join(', ');
    return {
      ok: false,
      code: 'price_adverse',
      reason: `fresh prices moved against the opportunity: ${names}`,
      item,
      priceCheck: input.priceCheck,
    };
  }
  const net = netAfterFees(input.costs);
  const floor = input.minProfitUsd ?? 0;
  if (!(net.netUsd > floor)) {
    return {
      ok: false,
      code: 'net_not_positive',
      reason: `net after fees ${net.netUsd} USD is not above ${floor} USD`,
      item,
      priceCheck: input.priceCheck,
      netUsd: net.netUsd,
    };
  }
  if (input.dryRunBlock !== undefined && input.dryRunBlock !== input.freshBlock) {
    return {
      ok: false,
      code: 'stale_block',
      reason: `dry run block ${input.dryRunBlock} is not the fresh price block ${input.freshBlock}`,
      item,
      priceCheck: input.priceCheck,
      netUsd: net.netUsd,
    };
  }
  return { ok: true, item, priceCheck: input.priceCheck, netUsd: net.netUsd, feesUsd: net.feesUsd, freshBlock: input.freshBlock };
}

export interface ReceiptCheck {
  ok: boolean;
  code?: DoubleTapRefusalCode;
  reason: string;
}

function sameAddress(a: string, b: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(a) && /^0x[0-9a-fA-F]{40}$/.test(b) && a.toLowerCase() === b.toLowerCase();
}

/** Proves the executed call repaid the flash lender and sent positive profit to the owner wallet. */
export function verifySubmissionReceipt(receipt: DoubleTapReceipt, owner: string): ReceiptCheck {
  if (!receipt.ok) return { ok: false, code: 'submit_refused', reason: `submission refused: ${receipt.error ?? 'unknown error'}` };
  if (!sameAddress(receipt.owner, owner)) {
    return { ok: false, code: 'owner_mismatch', reason: `receipt owner ${receipt.owner} is not the configured owner ${owner}` };
  }
  if (!sameAddress(receipt.profitRecipient, owner)) {
    return { ok: false, code: 'owner_mismatch', reason: `profit recipient ${receipt.profitRecipient} is not the owner ${owner}` };
  }
  if (!/^\d+$/.test(receipt.repayAmountRaw) || !/^\d+$/.test(receipt.requiredRepayRaw)) {
    return { ok: false, code: 'receipt_bad', reason: 'receipt repay amounts are not integer base units' };
  }
  if (BigInt(receipt.repayAmountRaw) < BigInt(receipt.requiredRepayRaw) || BigInt(receipt.requiredRepayRaw) <= 0n) {
    return {
      ok: false,
      code: 'repay_failed',
      reason: `flash lender repaid ${receipt.repayAmountRaw} < required ${receipt.requiredRepayRaw}`,
    };
  }
  if (!/^\d+$/.test(receipt.profitRaw) || BigInt(receipt.profitRaw) <= 0n) {
    return { ok: false, code: 'profit_failed', reason: `owner profit ${receipt.profitRaw} is not positive` };
  }
  return { ok: true, reason: `repaid ${receipt.repayAmountRaw} >= ${receipt.requiredRepayRaw} and sent profit ${receipt.profitRaw} raw to owner ${owner}` };
}

export interface DoubleTapDeps {
  /** Shared price book holding the first all-price read. */
  book: PricePingBook;
  /** Re-read ALL prices for the item chain at a fresh block. */
  reReadPrices: (item: OpportunityQueueItem) => Promise<PricePingRead>;
  /** Exact cost terms at the fresh block; a missing term must throw, never become a zero. */
  costsFor: (item: OpportunityQueueItem, fresh: PricePingRead) => DoubleTapCosts | Promise<DoubleTapCosts>;
  /** Dry-run the exact call at the current block. */
  dryRun: (item: OpportunityQueueItem, fresh: PricePingRead) => Promise<DoubleTapDryRun>;
  /** Submit to the contract and matched flash lender. Only called when all guards pass and allowSubmit is true. */
  submit?: (item: OpportunityQueueItem, fresh: PricePingRead, dryRun: DoubleTapDryRun, netUsd: number) => Promise<DoubleTapReceipt>;
  owner: string;
  allowSubmit?: boolean;
  minProfitUsd?: number;
  now: () => number;
  log?: (line: string) => void;
}

export interface DoubleTapOutcome {
  ok: boolean;
  code: DoubleTapRefusalCode | 'submitted';
  reason: string;
  queue: OpportunityQueue;
  item?: OpportunityQueueItem;
  netUsd?: number;
  receipt?: DoubleTapReceipt;
}

function fail(
  queue: OpportunityQueue,
  item: OpportunityQueueItem,
  code: DoubleTapRefusalCode,
  reason: string,
  nowMs: number,
  keepQueued = false,
): DoubleTapOutcome {
  if (keepQueued) return { ok: false, code, reason, queue, item };
  const moved = advanceOpportunity(queue, item.id, 'failed', `${code}: ${reason}`, nowMs);
  return { ok: false, code, reason, queue: moved.queue, item: moved.item };
}

/**
 * Runs the full double tap on the queue head. It never signs: the injected
 * submit function owns the sender. Without `allowSubmit: true` it stops after
 * the dry run and returns `dry_run_only`.
 */
export async function runExecutorDoubleTap(queue: OpportunityQueue, deps: DoubleTapDeps): Promise<DoubleTapOutcome> {
  const nowMs = deps.now();
  const head = queueHead(queue);
  if (head === undefined) return { ok: false, code: 'queue_empty', reason: 'no matched queued opportunity', queue };
  const log = deps.log ?? (() => undefined);
  if (head.venueMatch !== 'MATCHED' || head.flashLenderMatch !== 'MATCHED' || head.flashLender === null) {
    return fail(queue, head, 'not_matched', head.reason, nowMs);
  }
  if (head.flashFeeBps === null || head.trueNetReady !== true) {
    return fail(queue, head, 'fee_unknown', `flash lender ${head.flashLender} has an UNKNOWN fee`, nowMs);
  }
  const firstRead = head.firstPriceBlock === null ? deps.book.latest(head.chain as Parameters<PricePingBook['latest']>[0]) : deps.book.get(head.chain as Parameters<PricePingBook['latest']>[0], head.firstPriceBlock);
  if (firstRead === undefined) {
    return fail(queue, head, 'prices_missing', 'FAILED: no first all-price read for the queue head chain', nowMs);
  }
  let fresh: PricePingRead;
  try {
    fresh = await deps.reReadPrices(head);
    deps.book.record(fresh);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail(queue, head, 'prices_missing', `FAILED: fresh price read failed: ${message}`, nowMs);
  }
  let working = queue;
  if (head.firstPriceBlock === null) working = setFirstPriceBlock(queue, head.id, firstRead.block, nowMs);
  const priceCheck = deps.book.compare(head.chain as Parameters<PricePingBook['latest']>[0], firstRead.block, fresh.block);
  let costs: DoubleTapCosts;
  try {
    costs = await deps.costsFor(head, fresh);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail(working, head, 'costs_missing', `FAILED: cost read failed: ${message}`, nowMs);
  }
  const pre = precheckDoubleTap({
    item: head,
    priceCheck,
    costs,
    freshBlock: fresh.block,
    ...(deps.minProfitUsd === undefined ? {} : { minProfitUsd: deps.minProfitUsd }),
  });
  if (!pre.ok) {
    log(`double tap refused ${pre.code} for ${head.id}: ${pre.reason}`);
    return fail(working, head, pre.code, pre.reason, nowMs);
  }
  let dry: DoubleTapDryRun;
  try {
    dry = await deps.dryRun(head, fresh);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail(working, head, 'dry_run_failed', `dry run threw: ${message}`, nowMs);
  }
  if (!dry.ok) return fail(working, head, 'dry_run_failed', dry.error ?? 'dry run reverted', nowMs);
  const dryPre = precheckDoubleTap({
    item: head,
    priceCheck,
    costs,
    freshBlock: fresh.block,
    dryRunBlock: dry.blockNumber,
    ...(deps.minProfitUsd === undefined ? {} : { minProfitUsd: deps.minProfitUsd }),
  });
  if (!dryPre.ok) return fail(working, head, dryPre.code, dryPre.reason, nowMs);
  if (deps.allowSubmit !== true) {
    return {
      ok: false,
      code: 'dry_run_only',
      reason: `dry run passed at block ${dry.blockNumber} with net ${pre.netUsd} USD; submit is off (DRY_RUN default true)`,
      queue: working,
      item: head,
      netUsd: pre.netUsd,
    };
  }
  if (deps.submit === undefined) return fail(working, head, 'no_sender', 'no submit sender is configured', nowMs);
  const started = advanceOpportunity(working, head.id, 'executing', `dry run passed at block ${dry.blockNumber}; submitting net ${pre.netUsd} USD`, nowMs);
  working = started.queue;
  let receipt: DoubleTapReceipt;
  try {
    receipt = await deps.submit(head, fresh, dry, pre.netUsd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail(working, head, 'submit_refused', `submit threw: ${message}`, nowMs);
  }
  const verified = verifySubmissionReceipt(receipt, deps.owner);
  if (!verified.ok) {
    const code = verified.code ?? 'receipt_bad';
    return { ...fail(working, head, code, verified.reason, nowMs), receipt };
  }
  const finished = advanceOpportunity(working, head.id, 'done', verified.reason, nowMs);
  log(`double tap submitted ${head.id}: ${verified.reason}`);
  return {
    ok: true,
    code: 'submitted',
    reason: verified.reason,
    queue: finished.queue,
    item: finished.item,
    netUsd: pre.netUsd,
    receipt,
  };
}
