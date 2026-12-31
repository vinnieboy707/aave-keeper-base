// PURPOSE: Measured Base venue coverage, read from `data/base-venues.json`.
/**
 * Measured Base venue coverage, read from `data/base-venues.json`.
 *
 * The file is written by `scripts/measure-base-venues.ts`, which reads the Aave
 * V3 pool's reserve list and configuration, the Uniswap V3 factory pools on the
 * keeper's SWAP_PATHS hops, and a real QuoterV2 quote at one fixed Base block.
 * A measurement without n, window, source, UTC time, live liquidity, a quote on
 * every pool and every keeper path covered is refused: a partial file is not a
 * measurement.
 */
import { readFileSync } from 'node:fs';
import { SWAP_PATHS, WEETH_DEEPER_POOL_LABEL } from './flash.js';

export const BASE_VENUES_FILE = new URL('../data/base-venues.json', import.meta.url);

export interface BaseVenuePool {
  label: string;
  tokenIn: string;
  tokenOut: string;
  feeBps: number;
  pool: string;
  liquidityMin: string;
  quoteOut: string;
  quoteFailed: string | null;
  samples: number;
}

export interface BaseVenueMeasurement {
  read_utc?: string;
  read_pt?: string;
  source?: { rpc_host?: string; chain_id?: number; block_start?: number; block_end?: number };
  window?: { blocks?: [number, number]; block_span?: number };
  n?: {
    reserves?: number;
    paths_checked?: number;
    pools_checked?: number;
    pools_live?: number;
    quotes_ok?: number;
    quote_failures?: number;
  };
  venues?: {
    aave_v3_base?: { pool?: string; reserves?: { symbol?: string; liquidationBonusBps?: number }[] };
    uniswap_v3_base?: { factory?: string; quoter_v2?: string; pools?: BaseVenuePool[] };
  };
}

/** The refusal line, or undefined when the measurement is complete. */
export function baseVenueRefusal(doc: unknown): string | undefined {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return 'measurement is not an object';
  const m = doc as BaseVenueMeasurement;
  if (typeof m.read_utc !== 'string' || Number.isNaN(Date.parse(m.read_utc))) return 'read_utc is missing or not a time';
  if (typeof m.read_pt !== 'string' || m.read_pt.trim() === '') return 'read_pt is missing';
  if (typeof m.source?.rpc_host !== 'string' || m.source.rpc_host.trim() === '') return 'source.rpc_host is missing';
  if (m.source.chain_id !== 8453) return `source.chain_id is ${String(m.source.chain_id)}, want 8453 (Base)`;
  const startBlock = m.source.block_start;
  const endBlock = m.source.block_end;
  if (!Number.isInteger(startBlock) || !Number.isInteger(endBlock) || (endBlock as number) <= (startBlock as number)) {
    return 'source block window is missing or not a positive span';
  }
  if (!Array.isArray(m.window?.blocks) || m.window.blocks[0] !== startBlock || m.window.blocks[1] !== endBlock) {
    return 'window.blocks does not match the source block window';
  }
  const n = m.n;
  if (!n || !Number.isInteger(n.reserves) || (n.reserves as number) <= 0) return 'n.reserves is missing or zero';
  if (!Number.isInteger(n.pools_checked) || (n.pools_checked as number) <= 0) return 'n.pools_checked is missing or zero';
  if (!Number.isInteger(n.pools_live) || (n.pools_live as number) <= 0) return 'n.pools_live is missing or zero';
  if (!Number.isInteger(n.quotes_ok) || (n.quotes_ok as number) <= 0) return 'n.quotes_ok is missing or zero';
  if (n.quote_failures !== 0) return `n.quote_failures is ${String(n.quote_failures)}, want 0`;
  if (!Array.isArray(m.venues?.aave_v3_base?.reserves) || m.venues.aave_v3_base.reserves.length !== n.reserves) {
    return 'Aave reserve rows do not match n.reserves';
  }
  const pools = m.venues?.uniswap_v3_base?.pools;
  if (!Array.isArray(pools) || pools.length !== n.pools_checked) return 'Uniswap pool rows do not match n.pools_checked';
  const covered = new Set<string>();
  for (const pool of pools) {
    if (BigInt(pool.liquidityMin ?? '0') <= 0n) return `pool ${pool.pool} has zero measured liquidity`;
    if (pool.quoteFailed !== null) return `pool ${pool.pool} quote failed: ${String(pool.quoteFailed)}`;
    if (!Number.isInteger(pool.samples) || pool.samples < 2) return `pool ${pool.pool} has fewer than 2 liquidity samples`;
    for (const label of String(pool.label ?? '').split(' | ')) covered.add(label.trim());
  }
  for (const path of SWAP_PATHS) {
    // The deeper weETH/WETH 0.05% path is a mainnet-only row behind
    // WEETH_DEEPER_POOL: its measurement is the mainnet selector record in
    // docs/profit/weeth-pool-selector-2026-12-19.md, not this Base venue file.
    if (path.label === WEETH_DEEPER_POOL_LABEL) continue;
    if (!covered.has(path.label)) return `keeper path not measured on Base: ${path.label}`;
  }
  return undefined;
}

/** Reads and validates the measured Base venue file. Throws on any gap. */
export function loadMeasuredBaseVenues(file: URL | string = BASE_VENUES_FILE): BaseVenueMeasurement {
  const doc: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const refusal = baseVenueRefusal(doc);
  if (refusal !== undefined) throw new Error(`Base venue measurement refused: ${refusal}`);
  return doc as BaseVenueMeasurement;
}
