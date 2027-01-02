// PURPOSE: Per-block all-price pings from the Aave oracle.
/**
 * Per-block all-price pings from the Aave oracle.
 *
 * One `getAssetsPrices(address[])` eth_call returns every reserve price for a
 * chain at a block. The call is shared in a price book keyed by chain and block,
 * so the executor can compare two reads of the same asset (double tap).
 *
 * Real block times come from `CHAIN_BLOCK_PROFILES` in block-heartbeat.ts.
 * Each chain's host gets a hard cap from config/rate-budget.json; this module
 * applies an extra 20% reserve on top of that row's budget. When a chain blocks
 * faster than the host allows, the pace is every Nth block and the real calls
 * per minute are stated, never every block at a broken budget.
 */
import { decodeFunctionResult, encodeFunctionData, parseAbi } from 'viem';
import { budgetedFetch } from './rate-budget.js';

export type PricePingChain = 'ethereum' | 'base' | 'arbitrum' | 'solana';

/** Real block times and sources; the same values as CHAIN_BLOCK_PROFILES in block-heartbeat.ts. */
export const PRICE_PING_BLOCK_PROFILES: Readonly<Record<PricePingChain, { nominalBlockMs: number; source: string }>> = {
  ethereum: { nominalBlockMs: 12_000, source: 'https://ethereum.org/developers/docs/blocks' },
  base: { nominalBlockMs: 200, source: 'https://docs.base.org/upgrades/denim/200ms-blocks' },
  arbitrum: { nominalBlockMs: 250, source: 'https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/block-numbers-and-time' },
  solana: { nominalBlockMs: 200, source: 'https://solana.com/en/upgrades/reduced-slot-times' },
};

export const PRICE_PING_ORACLE_ABI = parseAbi([
  'function getAssetsPrices(address[] assets) view returns (uint256[])',
]);

export interface PricePingChainConfig {
  chain: PricePingChain;
  hostId: string;
  hostBudgetPerMinute: number;
  budgetSource: string;
  oracle: string;
  assets: readonly string[];
  extraHeadroomPct?: number;
}

export interface PricePingPace {
  chain: PricePingChain;
  nominalBlockMs: number;
  realBlocksPerMinute: number;
  requestedCallsPerMinute: number;
  hostId: string;
  hostBudgetPerMinute: number;
  effectiveBudgetPerMinute: number;
  callsPerMinute: number;
  blockInterval: number;
  insideBudget: boolean;
  everyBlock: boolean;
  paceNote: string;
}

export const PRICE_PING_EXTRA_HEADROOM_PCT = 20;

/** Rate-budget rows read 2026-12-26. These are per-minute host budgets, not vendor rps. */
export const PRICE_PING_CHAINS: Readonly<Record<PricePingChain, PricePingChainConfig>> = {
  ethereum: {
    chain: 'ethereum',
    hostId: 'eth-drpc',
    hostBudgetPerMinute: 92,
    budgetSource: 'config/rate-budget.json:eth-drpc',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    assets: [
      '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    ],
  },
  base: {
    chain: 'base',
    hostId: 'base-drpc',
    hostBudgetPerMinute: 92,
    budgetSource: 'config/rate-budget.json:base-drpc',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    assets: [
      '0x4200000000000000000000000000000000000006',
      '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    ],
  },
  arbitrum: {
    chain: 'arbitrum',
    hostId: 'arbitrum-drpc',
    hostBudgetPerMinute: 92,
    budgetSource: 'config/rate-budget.json:arbitrum-drpc',
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    assets: [
      '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
      '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    ],
  },
  solana: {
    chain: 'solana',
    hostId: 'solana-mainnet',
    hostBudgetPerMinute: 60,
    budgetSource: 'config/rate-budget.json:solana-mainnet',
    oracle: '',
    assets: [],
  },
};

/**
 * Real block pace and the budgeted call pace. Solana has no Aave V3 oracle, so
 * its plan is explicitly zero calls with the reason stated.
 */
export function planPricePingPace(config: PricePingChainConfig): PricePingPace {
  const profile = PRICE_PING_BLOCK_PROFILES[config.chain];
  if (profile === undefined) throw new Error(`price ping: unknown chain ${String(config.chain)}`);
  const extra = Math.min(80, Math.max(0, config.extraHeadroomPct ?? PRICE_PING_EXTRA_HEADROOM_PCT));
  const effective = Math.floor((config.hostBudgetPerMinute * (100 - extra)) / 100);
  if (!Number.isFinite(config.hostBudgetPerMinute) || config.hostBudgetPerMinute <= 0 || effective <= 0) {
    throw new Error(`price ping: host budget for ${config.chain} must leave a positive calls-per-minute budget`);
  }
  const realBlocksPerMinute = 60_000 / profile.nominalBlockMs;
  if (config.oracle === '' || config.assets.length === 0) {
    return {
      chain: config.chain,
      nominalBlockMs: profile.nominalBlockMs,
      realBlocksPerMinute,
      requestedCallsPerMinute: 0,
      hostId: config.hostId,
      hostBudgetPerMinute: config.hostBudgetPerMinute,
      effectiveBudgetPerMinute: effective,
      callsPerMinute: 0,
      blockInterval: 1,
      insideBudget: true,
      everyBlock: false,
      paceNote: `no Aave V3 oracle on ${config.chain}; 0 price calls per minute, no guess`,
    };
  }
  const requested = realBlocksPerMinute;
  const blockInterval = Math.max(1, Math.ceil(requested / effective));
  const callsPerMinute = Math.floor(requested / blockInterval);
  const everyBlock = blockInterval === 1;
  const budgetUsedPct = Math.round((callsPerMinute / config.hostBudgetPerMinute) * 1000) / 10;
  const paceNote = everyBlock
    ? `every block: ${callsPerMinute} calls/min inside ${effective}/min effective budget (${budgetUsedPct}% of host budget ${config.hostBudgetPerMinute}/min)`
    : `host budget allows ${effective}/min, real blocks ${Math.round(requested)}/min; ping every ${blockInterval} blocks = ${callsPerMinute} calls/min (${budgetUsedPct}% of host budget ${config.hostBudgetPerMinute}/min)`;
  return {
    chain: config.chain,
    nominalBlockMs: profile.nominalBlockMs,
    realBlocksPerMinute,
    requestedCallsPerMinute: requested,
    hostId: config.hostId,
    hostBudgetPerMinute: config.hostBudgetPerMinute,
    effectiveBudgetPerMinute: effective,
    callsPerMinute,
    blockInterval,
    insideBudget: callsPerMinute <= effective && callsPerMinute <= config.hostBudgetPerMinute,
    everyBlock,
    paceNote,
  };
}

/** One eth_call encoding containing ALL assets for the chain. */
export function encodeGetAssetsPrices(assets: readonly string[], oracle: string): { to: string; data: `0x${string}`; assetCount: number } {
  if (assets.length === 0) throw new Error('price ping: refusing an empty asset list; one call must return all prices');
  for (const asset of assets) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(asset)) throw new Error(`price ping: asset ${asset} is not a 20-byte address`);
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(oracle)) throw new Error(`price ping: oracle ${oracle} is not a 20-byte address`);
  const data = encodeFunctionData({
    abi: PRICE_PING_ORACLE_ABI,
    functionName: 'getAssetsPrices',
    args: [assets as readonly `0x${string}`[]],
  });
  return { to: oracle, data, assetCount: assets.length };
}

export interface PricePingRead {
  chain: PricePingChain;
  block: string;
  readAtMs: number;
  prices: Readonly<Record<string, string>>;
  source: string;
}

export interface PriceMove {
  asset: string;
  firstRaw: bigint;
  secondRaw: bigint;
  deltaBps: number;
  direction: 'up' | 'down' | 'flat';
}

export interface DoubleTapPriceCheck {
  ok: boolean;
  reason: string;
  movedAgainst: PriceMove[];
  moves: PriceMove[];
  adverseMoves: PriceMove[];
}

function bps(first: bigint, second: bigint): number {
  if (first <= 0n) throw new Error('price ping: first price must be positive');
  const scaled = Number(((second - first) * 10_000n) / first);
  return Number.isFinite(scaled) ? scaled : 0;
}

/**
 * Shared price book: holds the latest all-price read per chain, and lets the
 * executor compare two reads of the same chain by block. A failed or missing
 * read is FAILED and never zero.
 */
export class PricePingBook {
  private readonly reads = new Map<string, PricePingRead[]>();

  record(read: PricePingRead): void {
    if (read.chain === 'solana') throw new Error('price ping: no Aave oracle on solana');
    if (!/^\d+$/.test(read.block)) throw new Error(`price ping: block "${read.block}" is not a block number`);
    if (!Number.isFinite(read.readAtMs)) throw new Error('price ping: readAtMs must be finite');
    const entries = Object.entries(read.prices);
    if (entries.length === 0) throw new Error('price ping: a read with no prices is FAILED, not an empty price');
    for (const [asset, price] of entries) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(asset)) throw new Error(`price ping: asset ${asset} is not an address`);
      if (!/^\d+$/.test(price) || BigInt(price) <= 0n) {
        throw new Error(`price ping: price for ${asset} is ${price}; FAILED or zero is refused`);
      }
    }
    const key = read.chain;
    const existing = this.reads.get(key) ?? [];
    const withoutBlock = existing.filter((item) => item.block !== read.block);
    withoutBlock.push({ ...read, prices: { ...read.prices } });
    withoutBlock.sort((a, b) => (BigInt(a.block) < BigInt(b.block) ? -1 : BigInt(a.block) > BigInt(b.block) ? 1 : 0));
    this.reads.set(key, withoutBlock.slice(-32));
  }

  latest(chain: PricePingChain): PricePingRead | undefined {
    const entries = this.reads.get(chain);
    return entries?.[entries.length - 1];
  }

  get(chain: PricePingChain, block: string): PricePingRead | undefined {
    return this.reads.get(chain)?.find((item) => item.block === block);
  }

  compare(chain: PricePingChain, firstBlock: string, secondBlock: string): DoubleTapPriceCheck {
    const first = this.get(chain, firstBlock);
    const second = this.get(chain, secondBlock);
    if (first === undefined || second === undefined) {
      const missing = first === undefined ? firstBlock : secondBlock;
      return {
        ok: false,
        reason: `FAILED: no all-price read for ${chain} at block ${missing}`,
        movedAgainst: [],
        moves: [],
        adverseMoves: [],
      };
    }
    if (BigInt(second.block) <= BigInt(first.block)) {
      return {
        ok: false,
        reason: `second read block ${second.block} is not newer than first read block ${first.block}`,
        movedAgainst: [],
        moves: [],
        adverseMoves: [],
      };
    }
    const moves: PriceMove[] = [];
    for (const [asset, firstPrice] of Object.entries(first.prices)) {
      const secondPrice = second.prices[asset];
      if (secondPrice === undefined) {
        return {
          ok: false,
          reason: `FAILED: second read at block ${second.block} has no price for ${asset}`,
          movedAgainst: [],
          moves: [],
          adverseMoves: [],
        };
      }
      const firstRaw = BigInt(firstPrice);
      const secondRaw = BigInt(secondPrice);
      const delta = bps(firstRaw, secondRaw);
      moves.push({
        asset,
        firstRaw,
        secondRaw,
        deltaBps: delta,
        direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
      });
    }
    if (moves.length === 0) {
      return { ok: false, reason: 'FAILED: no overlapping assets to compare', movedAgainst: [], moves: [], adverseMoves: [] };
    }
    return { ok: true, reason: 'both reads present with the same assets', movedAgainst: [], moves, adverseMoves: [] };
  }

  snapshot(): Record<string, PricePingRead[]> {
    return Object.fromEntries([...this.reads.entries()].map(([chain, reads]) => [chain, reads.map((r) => ({ ...r, prices: { ...r.prices } }))]));
  }
}

export const PRICE_PING_RPC_URLS: Readonly<Partial<Record<PricePingChain, string>>> = {
  ethereum: 'https://eth.drpc.org',
  base: 'https://base.drpc.org',
  arbitrum: 'https://arbitrum.drpc.org',
};

/** Decodes the uint256[] returned by one getAssetsPrices call. */
export function decodeAssetsPrices(data: string, assetCount: number): string[] {
  if (!/^0x[0-9a-fA-F]*$/.test(data) || data.length < 2) throw new Error('price ping: oracle answer is not hex');
  const decoded = decodeFunctionResult({
    abi: PRICE_PING_ORACLE_ABI,
    functionName: 'getAssetsPrices',
    data: data as `0x${string}`,
  }) as readonly bigint[];
  if (decoded.length !== assetCount) {
    throw new Error(`price ping: oracle returned ${decoded.length} price(s) for ${assetCount} asset(s); FAILED`);
  }
  for (const price of decoded) {
    if (price <= 0n) throw new Error('price ping: oracle returned a zero price; FAILED');
  }
  return decoded.map((price) => price.toString());
}

/** One read-only JSON-RPC all-price read at a block, with a failed answer kept FAILED. */
export async function readChainPrices(input: {
  config: PricePingChainConfig;
  block?: string;
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<PricePingRead> {
  const url = input.rpcUrl ?? PRICE_PING_RPC_URLS[input.config.chain];
  if (url === undefined) throw new Error(`price ping: no RPC URL for ${input.config.chain}`);
  const call = encodeGetAssetsPrices(input.config.assets, input.config.oracle);
  const jobForChain = input.config.chain === 'ethereum' ? 'keeper-rpc-mainnet' : input.config.chain === 'base' ? 'keeper-rpc-base' : input.config.chain === 'arbitrum' ? 'keeper-rpc-arbitrum' : 'keeper-rpc-solana';
  const doFetch = input.fetchImpl ?? ((u: string, init?: RequestInit) => budgetedFetch(jobForChain, u, init));
  const post = async (method: string, params: unknown[]): Promise<unknown> => {
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!response.ok) throw new Error(`FAILED price ping ${method} HTTP ${response.status} at ${new URL(url).host}`);
    const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
    if (body.error !== undefined) {
      throw new Error(`FAILED price ping ${method}: ${body.error.message ?? 'RPC error'} at ${new URL(url).host}`);
    }
    return body.result;
  };
  const block = input.block ?? (await post('eth_blockNumber', []));
  if (typeof block !== 'string' || !/^0x[0-9a-fA-F]+$/.test(block)) {
    throw new Error('FAILED price ping: block number answer is not a hex quantity');
  }
  const data = await post('eth_call', [{ to: call.to, data: call.data }, block]);
  if (typeof data !== 'string') throw new Error('FAILED price ping: eth_call answer is not hex data');
  const prices = decodeAssetsPrices(data, call.assetCount);
  const map: Record<string, string> = {};
  for (let index = 0; index < input.config.assets.length; index += 1) {
    const asset = input.config.assets[index];
    const price = prices[index];
    if (asset === undefined || price === undefined) throw new Error('FAILED price ping: missing asset or price after decode');
    map[asset.toLowerCase()] = price;
  }
  return {
    chain: input.config.chain,
    block: BigInt(block).toString(),
    readAtMs: Date.now(),
    prices: map,
    source: `one getAssetsPrices call at ${new URL(url).host}`,
  };
}

/** Selects parity for one leg: pay more or receive less means the price moved against us. */
export function adverseMovesForLegs(
  check: DoubleTapPriceCheck,
  legs: readonly { asset: string; side: 'input' | 'output' }[],
): PriceMove[] {
  if (!check.ok) return [];
  const out: PriceMove[] = [];
  for (const leg of legs) {
    const move = check.moves.find((item) => item.asset.toLowerCase() === leg.asset.toLowerCase());
    if (move === undefined) continue;
    const adverse =
      (leg.side === 'input' && move.direction === 'up') ||
      (leg.side === 'output' && move.direction === 'down');
    if (adverse) out.push(move);
  }
  return out;
}
