// PURPOSE: Every oracle price in one `eth_call`, with a loud way back.
/**
 * Every oracle price in one `eth_call`, with a loud way back.
 *
 * The keeper prices a position by asking the Aave oracle for each reserve in
 * turn: on Base that is 15 separate `getAssetPrice` calls per scan, and on chain
 * 1 it is 68. Same block, same answer, 15 to 68 round trips.
 *
 * The oracle has no multicall of its own, so this uses Multicall3, which answers
 * `aggregate3` at `0xcA11bde05977b3631167028862bE2a173976CA11` on both chains
 * (3,808 bytes of code at that address on chain 1 and on Base, checked 14 Dec
 * 2026). The calls are encoded here rather than handed to viem's hidden batcher,
 * so exactly one request leaves this module.
 *
 * Three rules survive the change:
 *
 *   - A failed read is FAILED, never zero. A reserve whose price is missing is
 *     absent from the map, with its reason in `failed`. No caller gets a 0 to
 *     price against.
 *   - A failed multicall is not a quiet pass. The whole batch falls back to the
 *     individual calls it replaced, one line is logged at warn level naming the
 *     count and the block, and the prices returned are real reads.
 *   - The block is pinned. A caller that read the account at block N gets prices
 *     at block N, so a position and its prices describe the same moment.
 */
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { oracleAbi } from './abi.js';
import type { KeeperClient } from './chain.js';
import { log } from './logger.js';

/** The same address on chain 1 and on Base, and on most EVM chains. */
export const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

const multicall3Abi = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

export interface PriceFailure {
  asset: Address;
  reason: string;
}

/** One call inside a Multicall3 `aggregate3` request. */
export interface MulticallCall {
  target: Address;
  allowFailure: boolean;
  callData: Hex;
}

/** One row of a Multicall3 `aggregate3` answer. */
export interface MulticallRow {
  success: boolean;
  returnData: Hex;
}

/** The narrow client shape a Multicall3 read needs, so any read-only client can use it. */
export interface MulticallClient {
  call(args: { to: Address; data: Hex; blockNumber?: bigint }): Promise<{ data?: Hex }>;
}

/**
 * One `eth_call` to Multicall3, with no hidden batching and no fallback.
 *
 * The caller owns the fallback because only the caller knows how to decode each
 * row and what a failed row means. An empty call list costs no request.
 */
export async function readMulticall3(input: {
  client: MulticallClient;
  calls: readonly MulticallCall[];
  blockNumber?: bigint;
}): Promise<readonly MulticallRow[]> {
  if (input.calls.length === 0) return [];
  const data = encodeFunctionData({ abi: multicall3Abi, functionName: 'aggregate3', args: [input.calls] });
  const raw = await input.client.call({
    to: MULTICALL3,
    data,
    ...(input.blockNumber === undefined ? {} : { blockNumber: input.blockNumber }),
  });
  if (raw.data === undefined) throw new Error('the multicall answered no data');
  return decodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', data: raw.data });
}

export interface PriceBatch {
  /** Every price that answered, in the oracle's 8-decimal USD unit. */
  prices: Map<Address, bigint>;
  /** Every asset that did not answer, with the reason. Never a zero price. */
  failed: PriceFailure[];
  /** Which path produced this: one call, or the individual calls it fell back to. */
  source: 'multicall3' | 'individual';
  /** How many `eth_call` requests this batch cost, fallback included. */
  calls: number;
}

const short = (err: unknown): string => {
  const message = err instanceof Error ? err.message : String(err);
  return message.split('\n')[0] ?? message;
};

/**
 * Reads one price per asset, in one call, at one block.
 *
 * `failed` is the report: an asset listed there has no price, and the caller must
 * treat its reserve as unreadable rather than as worth nothing.
 */
export async function readOraclePrices(input: {
  client: KeeperClient;
  oracle: Address;
  assets: readonly Address[];
  /** The block the account was read at. Omitted means the newest block. */
  blockNumber?: bigint;
}): Promise<PriceBatch> {
  const assets = [...input.assets];
  const prices = new Map<Address, bigint>();
  const failed: PriceFailure[] = [];
  if (assets.length === 0) return { prices, failed, source: 'multicall3', calls: 0 };

  const calls = assets.map((asset) => ({
    target: input.oracle,
    allowFailure: true,
    callData: encodeFunctionData({ abi: oracleAbi, functionName: 'getAssetPrice', args: [asset] }),
  }));
  const at = input.blockNumber;

  try {
    const rows = await readMulticall3({
      client: input.client,
      calls,
      ...(at === undefined ? {} : { blockNumber: at }),
    });
    for (const [index, asset] of assets.entries()) {
      const row = rows[index];
      if (row === undefined) {
        failed.push({ asset, reason: 'the aggregate answer has no row for this asset' });
        continue;
      }
      if (!row.success) {
        failed.push({ asset, reason: 'the oracle call reverted inside the multicall' });
        continue;
      }
      const price = decodeFunctionResult({ abi: oracleAbi, functionName: 'getAssetPrice', data: row.returnData });
      if (price <= 0n) {
        failed.push({ asset, reason: `answered ${price}, which is not a price` });
        continue;
      }
      prices.set(asset, price);
    }
    return { prices, failed, source: 'multicall3', calls: 1 };
  } catch (err) {
    // Loud, and one line: the pass keeps its prices, and the reader of the log
    // knows the batched path stopped working instead of guessing why it slowed.
    log.warn(
      `oracle multicall3 FAILED at block ${at === undefined ? 'latest' : at.toString()} (${short(err)}); ` +
        `falling back to ${assets.length} separate getAssetPrice call(s)`,
    );
    let calls = 1;
    for (const asset of assets) {
      calls += 1;
      try {
        const price = await input.client.readContract({
          address: input.oracle,
          abi: oracleAbi,
          functionName: 'getAssetPrice',
          args: [asset],
          ...(at === undefined ? {} : { blockNumber: at }),
        });
        if (price <= 0n) {
          failed.push({ asset, reason: `answered ${price}, which is not a price` });
          continue;
        }
        prices.set(asset, price);
      } catch (fallbackErr) {
        const reason = short(fallbackErr);
        failed.push({ asset, reason });
        log.warn(`oracle getAssetPrice FAILED for ${asset}: ${reason}`);
      }
    }
    return { prices, failed, source: 'individual', calls };
  }
}

/** `getAssetPrice` for one asset, encoded for the aggregate. Exported so a test can hold the bytes still. */
export function priceCallData(asset: Address): Hex {
  return encodeFunctionData({ abi: oracleAbi, functionName: 'getAssetPrice', args: [asset] });
}
