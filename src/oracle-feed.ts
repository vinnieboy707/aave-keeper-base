// PURPOSE: Oracle-feed — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * oracle-feed — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import type { Address } from 'viem';
import { oracleAbi, poolAbi } from './abi.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';

/** Aave's price for one asset, in the pool base currency (USD, 8 decimals). */
export interface PricePoint {
  asset: Address;
  price: bigint;
}

export interface PriceMove extends PricePoint {
  from: bigint;
  /** Signed change in basis points of the previous price. */
  bps: number;
}

/**
 * Price changes between two reads.
 *
 * A missing baseline, an unchanged price, a non-positive reading and an asset
 * that was absent from the previous read all produce no move: a feed that stops
 * answering must never look like a crash to zero.
 */
export function detectPriceMoves(
  previous: ReadonlyMap<Address, bigint> | undefined,
  current: readonly PricePoint[],
): PriceMove[] {
  if (previous === undefined) return [];
  const moves: PriceMove[] = [];
  for (const { asset, price } of current) {
    const from = previous.get(asset);
    if (from === undefined || from <= 0n || price <= 0n || price === from) continue;
    moves.push({ asset, from, price, bps: Number(((price - from) * 10_000n) / from) });
  }
  return moves;
}

/**
 * Watches the prices Aave actually charges, not the Chainlink feeds behind them.
 *
 * On Base only 3 of the 15 reserves are backed by a raw AggregatorV3; the other
 * sources are wrapped or capped adapters that answer `latestAnswer()` and expose
 * no aggregator getter, so an `AnswerUpdated` subscription would silently skip
 * 10 of 13 feeds. `getAssetPrice` on the AaveOracle is the number that decides
 * whether a position is liquidatable, so that is what this reads — every reserve
 * in one Multicall3 round trip (measured at 25-30ms for all 15 on Base).
 */
export class PriceWatch {
  private readonly client: KeeperClient;
  private readonly cfg: Config;
  private assets: Address[] = [];
  private previous: Map<Address, bigint> | undefined;

  constructor(client: KeeperClient, cfg: Config) {
    this.client = client;
    this.cfg = cfg;
  }

  /**
   * Establishes the baseline. Returns how many reserves are watched.
   *
   * The reserve list is passed in when the caller already has it (the market
   * reader caches it), so the pool's `getReservesList` is asked once per run
   * rather than once per component.
   */
  async seed(reserves?: readonly Address[]): Promise<number> {
    const list =
      reserves ??
      (await this.client.readContract({
        address: this.cfg.poolAddress,
        abi: poolAbi,
        functionName: 'getReservesList',
      }));
    this.assets = [...list];

    const points = await this.read();
    if (points.length === 0) throw new Error('the oracle returned no usable prices');
    this.previous = new Map(points.map((point) => [point.asset, point.price]));
    return this.assets.length;
  }

  /**
   * One price read. An asset that fails to answer keeps its previous price, so a
   * transient RPC or feed failure is never reported as a move in either
   * direction.
   */
  async poll(): Promise<PriceMove[]> {
    if (this.previous === undefined) return [];
    return this.observe(await this.read());
  }

  /**
   * The same move detection, from prices another read already fetched.
   *
   * The head read asks the pool for every watched account and the oracle for
   * every reserve in one Multicall3, so a block costs one call instead of two.
   * The arithmetic is identical to `poll`: a missing baseline, an unchanged
   * price and a non-positive reading all produce no move, and an empty list is a
   * read that said nothing, never evidence that nothing moved.
   */
  observe(points: readonly PricePoint[]): PriceMove[] {
    if (this.previous === undefined) return [];
    const moves = detectPriceMoves(this.previous, points);
    const next = new Map(this.previous);
    for (const point of points) next.set(point.asset, point.price);
    this.previous = next;
    return moves;
  }

  /** The reserves this watch prices. Empty until `seed` has run. */
  get watchlist(): readonly Address[] {
    return this.assets;
  }

  private async read(): Promise<PricePoint[]> {
    const results = await this.client.multicall({
      contracts: this.assets.map((asset) => ({
        address: this.cfg.oracle,
        abi: oracleAbi,
        functionName: 'getAssetPrice' as const,
        args: [asset] as const,
      })),
      // One dead or frozen feed must not blind the whole board.
      allowFailure: true,
    });

    const points: PricePoint[] = [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      const asset = this.assets[i];
      if (asset === undefined || result === undefined || result.status !== 'success') continue;
      if (result.result <= 0n) continue;
      points.push({ asset, price: result.result });
    }
    return points;
  }
}
