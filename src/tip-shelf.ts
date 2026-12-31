// PURPOSE: The shelf: what inclusion actually costs on this chain, read rather than.
/**
 * The shelf: what inclusion actually costs on this chain, read rather than
 * assumed.
 *
 * A constant tip is wrong in both directions. At `0.3` gwei it underbids every
 * contested liquidation on Base; at a fixed `15` gwei it overpays on the quiet
 * majority of blocks, where the tip distribution sits near zero. So the keeper
 * reads the tips landed transactions actually offered in the last few blocks,
 * takes the value that wins the bulk of them — the 75th percentile, which is
 * the shelf — and bids there.
 *
 * Why the 75th percentile, and why "offered" rather than "paid":
 *
 * - A landed EIP-1559 transaction's effective tip is `min(maxPriorityFeePerGas,
 *   maxFeePerGas − baseFee)`. That is exactly what it was willing to pay for its
 *   place in the block, so the distribution of landed bids is the observable
 *   auction, not a guess about one.
 * - The measured distribution on Base is bimodal: a long tail near zero, then a
 *   hard cluster at 15 gwei (the winner that took 44.1% of the bonus paid
 *   exactly 15 gwei on 434 of its 946 wins). A mean or median describes the tail
 *   and loses the cluster; p75 sits at the cluster's floor, which is the cheapest
 *   bid that is still in the contested auction. Bidding above it pays more for
 *   the same block.
 * - It is bounded by the profit floor and the policy cap downstream in
 *   `computeFeeBid`, so a shelf the trade cannot afford is a clamp, not an
 *   overpay.
 *
 * The decay is what stops a quiet chain being charged a busy chain's price. Each
 * sample keeps its own age; a sample's excess over the operator's floor halves
 * every `SHELF_HALF_LIFE_MS`. If the winning tips fall, the next refresh lowers
 * the shelf within seconds. If the refresh itself fails, the estimate fades to
 * the operator's floor — 15 gwei becomes about 7.6 after a minute, 4.0 after
 * two and 1.2 after four — instead of persisting as a stale bid.
 */
export const SHELF_PERCENTILE = 0.75;

/** Blocks read per refresh. Twenty blocks is ~40 s of Base history at 2 s blocks. */
export const SHELF_LOOKBACK_BLOCKS = 20;

/** A sample's excess over the operator floor halves every minute without a refresh. */
export const SHELF_HALF_LIFE_MS = 60_000;

/** Refresh cadence. Cheap enough to run every three blocks; never on the send path. */
export const SHELF_REFRESH_MS = 6_000;

/** A block with thousands of transactions is sampled down to this many. */
export const SHELF_MAX_SAMPLES_PER_BLOCK = 200;

/** The EIP-1559 fee fields the shelf needs. Legacy fields are included for Base's early blocks. */
export interface ShelfTransaction {
  type?: string;
  gasPrice?: bigint | null;
  maxFeePerGas?: bigint | null;
  maxPriorityFeePerGas?: bigint | null;
}

export interface ShelfBlock {
  number: bigint;
  baseFeePerGas?: bigint | null;
  transactions: readonly ShelfTransaction[];
}

/** What a landed transaction offered for its place in the block, in wei per gas. */
export function tippedWei(tx: ShelfTransaction, baseFeeWei: bigint): bigint {
  if (tx.maxFeePerGas !== undefined && tx.maxFeePerGas !== null) {
    // A tip above the fee ceiling minus base fee is unusable: the node rejects
    // it, so the effective offer is the smaller of the two.
    const headroom = tx.maxFeePerGas > baseFeeWei ? tx.maxFeePerGas - baseFeeWei : 0n;
    const offered = tx.maxPriorityFeePerGas ?? 0n;
    return offered < headroom ? offered : headroom;
  }
  if (tx.gasPrice !== undefined && tx.gasPrice !== null) {
    return tx.gasPrice > baseFeeWei ? tx.gasPrice - baseFeeWei : 0n;
  }
  return 0n;
}

/**
 * Tips offered by one block's transactions. Zero-tip transactions are dropped:
 * they are not evidence of a clearing price, they are evidence that nobody was
 * competing for that block.
 */
export function blockTips(block: ShelfBlock): bigint[] {
  const baseFee = block.baseFeePerGas;
  if (baseFee === undefined || baseFee === null) return [];
  const stride = Math.max(1, Math.ceil(block.transactions.length / SHELF_MAX_SAMPLES_PER_BLOCK));
  const tips: bigint[] = [];
  for (let index = 0; index < block.transactions.length; index += stride) {
    const tx = block.transactions[index];
    if (tx === undefined) continue;
    const tip = tippedWei(tx, baseFee);
    if (tip > 0n) tips.push(tip);
  }
  return tips;
}

/** Nearest-rank percentile. Undefined when there is nothing to describe. */
export function shelfWei(values: readonly bigint[]): bigint | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rank = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(SHELF_PERCENTILE * sorted.length) - 1),
  );
  return sorted[rank];
}

/**
 * One sample's bid after `ageMs` without a refresh: its excess over the operator
 * floor halves every `halfLifeMs`. The floor itself never decays, because it is
 * the operator's explicit choice, not a measurement.
 */
export function decayedTipWei(input: {
  observedWei: bigint;
  ageMs: number;
  floorWei: bigint;
  halfLifeMs?: number;
}): bigint {
  const { observedWei, floorWei } = input;
  if (observedWei <= floorWei) return observedWei;
  const halfLife = input.halfLifeMs ?? SHELF_HALF_LIFE_MS;
  const age = Math.max(0, input.ageMs);
  if (!(halfLife > 0) || age === 0) return observedWei;
  // Tips are on the order of 1e10 wei, well inside float exactness (2^53); the
  // conversion exists only to apply the exponential, and the result is floored
  // to whole wei so a bid can never round upward.
  const excess = Number(observedWei - floorWei);
  const kept = excess * Math.pow(0.5, age / halfLife);
  return floorWei + BigInt(Math.floor(kept));
}

/**
 * The shelf as the keeper sees it: every block it has read, each sample aged on
 * its own clock.
 */
export class ShelfBook {
  private readonly blocks = new Map<bigint, { at: number; tips: readonly bigint[] }>();

  observe(block: ShelfBlock, at = Date.now()): void {
    this.blocks.set(block.number, { at, tips: blockTips(block) });
    this.trim();
  }

  /**
   * One block's tip, already reduced by the node: what `eth_feeHistory` gives.
   * The book treats it like any other sample, so the decay and the percentile
   * rules below are unchanged.
   */
  observeTip(blockNumber: bigint, tipWei: bigint, at = Date.now()): void {
    this.blocks.set(blockNumber, { at, tips: [tipWei] });
    this.trim();
  }

  private trim(): void {
    if (this.blocks.size <= SHELF_LOOKBACK_BLOCKS * 2) return;
    const oldest = [...this.blocks.keys()]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, this.blocks.size - SHELF_LOOKBACK_BLOCKS * 2);
    for (const number of oldest) this.blocks.delete(number);
  }

  tipsAt(blockNumber: bigint): number {
    return this.blocks.get(blockNumber)?.tips.length ?? 0;
  }

  get blocksSeen(): number {
    return this.blocks.size;
  }

  get samples(): number {
    let total = 0;
    for (const entry of this.blocks.values()) total += entry.tips.length;
    return total;
  }

  get latestBlock(): bigint | undefined {
    let latest: bigint | undefined;
    for (const number of this.blocks.keys()) {
      if (latest === undefined || number > latest) latest = number;
    }
    return latest;
  }

  /** The decayed 75th percentile of every sample, or undefined with no samples. */
  observedWei(now = Date.now(), floorWei = 0n, halfLifeMs = SHELF_HALF_LIFE_MS): bigint | undefined {
    const values: bigint[] = [];
    for (const entry of this.blocks.values()) {
      const ageMs = Math.max(0, now - entry.at);
      for (const tip of entry.tips) {
        values.push(decayedTipWei({ observedWei: tip, ageMs, floorWei, halfLifeMs }));
      }
    }
    return shelfWei(values);
  }

  /**
   * The tip to bid: the decayed shelf, never below the operator's floor. With no
   * observations at all the floor is the answer — an empty book is a reason to
   * bid conservatively, not a reason to bid high.
   */
  targetWei(now: number, floorWei: bigint): bigint {
    const observed = this.observedWei(now, floorWei);
    if (observed === undefined) return floorWei;
    return observed > floorWei ? observed : floorWei;
  }
}

/**
 * The tip to offer: the shelf on a fresh opportunity, the ladder only on
 * evidence.
 *
 * With no observations the book says nothing about the market, so the ladder
 * (the operator floor, or the profit-share bid when it is higher) decides. With
 * observations, the shelf is the bid — even on a trade fat enough to afford more,
 * because paying above the observed clearing price buys the same block for more.
 * A confirmed lost race is the one piece of evidence that the shelf was too low,
 * so only then may the ladder exceed it. The result is still cut downstream by
 * the profit floor and `maxPriorityFeeGwei`.
 */
export function shelfBidWei(input: {
  shelfWei?: bigint;
  operatorFloorWei: bigint;
  ladderWei: bigint;
  lostRaces: number;
}): bigint {
  const floor = input.ladderWei > input.operatorFloorWei ? input.ladderWei : input.operatorFloorWei;
  if (input.shelfWei === undefined) return floor;
  const shelf = input.shelfWei > input.operatorFloorWei ? input.shelfWei : input.operatorFloorWei;
  if (input.lostRaces > 0) return input.ladderWei > shelf ? input.ladderWei : shelf;
  return shelf;
}

export interface ShelfRefresh {
  head: bigint;
  blocks: number;
  samples: number;
  shelfGwei: number | undefined;
  /** The `eth_call`/`eth_getBlockByNumber` requests this refresh cost. */
  calls: number;
}

/**
 * The hedge a node costs: one `eth_feeHistory` instead of one block body each.
 *
 * `reward[i]` is the tip at the requested percentile for block `oldestBlock + i`,
 * in wei per gas, gas-weighted. Twenty blocks cost twenty block bodies when the
 * keeper reads them one at a time; they cost one request here.
 */
export interface ShelfFeeHistory {
  oldestBlock: bigint;
  baseFeePerGas: readonly bigint[];
  reward?: readonly (readonly bigint[])[] | undefined;
}

/**
 * Each block's tip at the shelf percentile, from one `eth_feeHistory` answer.
 *
 * A percentile list shorter than the request is skipped rather than filled with
 * zero: a missing row is a read that said nothing, not a block that paid nothing.
 */
export function tipsFromFeeHistory(
  history: ShelfFeeHistory,
  percentileIndex = 0,
): { block: bigint; tipWei: bigint }[] {
  const tips: { block: bigint; tipWei: bigint }[] = [];
  for (const [index, rewards] of (history.reward ?? []).entries()) {
    const tip = rewards[percentileIndex];
    if (tip === undefined) continue;
    tips.push({ block: history.oldestBlock + BigInt(index), tipWei: tip });
  }
  return tips;
}

/**
 * Reads the last `lookback` blocks into the book. Sequential on purpose: twenty
 * block reads every six seconds is gentle on a public endpoint, and this never
 * runs on the send path.
 */
export async function collectShelf(
  book: ShelfBook,
  readBlock: (blockNumber: bigint) => Promise<ShelfBlock>,
  head: bigint,
  lookback = SHELF_LOOKBACK_BLOCKS,
  now = Date.now(),
): Promise<ShelfRefresh> {
  let blocks = 0;
  let samples = 0;
  for (let offset = 0n; offset < BigInt(lookback); offset += 1n) {
    const number = head - offset;
    if (number < 0n) break;
    const block = await readBlock(number);
    book.observe(block, now);
    blocks += 1;
    samples += book.tipsAt(number);
  }
  const shelf = book.observedWei(now, 0n);
  return {
    head,
    blocks,
    samples,
    shelfGwei: shelf === undefined ? undefined : Number(shelf) / 1e9,
    calls: blocks,
  };
}

/**
 * Reads the shelf in one request.
 *
 * `readHistory` is handed the lookback and returns the node's `eth_feeHistory`
 * answer. The book keeps one sample per block, at the shelf percentile, and the
 * decay, the percentile rule and the floor all run unchanged on it.
 *
 * One difference is measured, not assumed: the node's percentile is weighted by
 * gas, where the block bodies this replaced gave every landed transaction one
 * vote. On Base at block 70,223,126 over the same 20 blocks the two answers were
 * 0.005000 and 0.005629 gwei. Same rule, two weightings; the shelf is still cut
 * by the operator floor and the policy cap before any bid.
 *
 * A response with no reward rows is a failure, not a quiet market: it throws, so
 * the keeper keeps its decayed book and says why instead of bidding the floor as
 * if the chain had gone still.
 */
export async function collectShelfFromHistory(
  book: ShelfBook,
  readHistory: (lookback: number) => Promise<ShelfFeeHistory>,
  lookback = SHELF_LOOKBACK_BLOCKS,
  now = Date.now(),
): Promise<ShelfRefresh> {
  const history = await readHistory(lookback);
  const tips = tipsFromFeeHistory(history);
  if (tips.length === 0) {
    throw new Error(`eth_feeHistory answered no reward rows for ${lookback} block(s); the shelf was not refreshed`);
  }
  let samples = 0;
  let head = history.oldestBlock;
  for (const entry of tips) {
    head = entry.block;
    // The same rule as `blockTips`: a zero tip is evidence that nobody
    // competed, not a clearing price, and it never enters the book.
    if (entry.tipWei <= 0n) continue;
    book.observeTip(entry.block, entry.tipWei, now);
    samples += 1;
  }
  const shelf = book.observedWei(now, 0n);
  return {
    head,
    blocks: tips.length,
    samples,
    shelfGwei: shelf === undefined ? undefined : Number(shelf) / 1e9,
    calls: 1,
  };
}
