// PURPOSE: The price hook: an oracle price tick that puts a watchlist account into the.
/**
 * The price hook: an oracle price tick that puts a watchlist account into the
 * optimal liquidation range alerts once and hands the account to the keeper's
 * existing send path.
 *
 * What it is not: a second sender. Nothing here holds a key or signs. The hook
 * calls `onOptimal`, which is the keeper's own `actOn` with the same chain,
 * operator, policy, gas, floor, simulation, nonce and allowlist guards.
 *
 * Three laws, each with a test in `tests/price-hook.test.ts`:
 *
 * 1. **One alert per account per crossing, held 12 h.** An account alerted
 *    inside the repeat window is held back and the hold is logged at `warn`,
 *    never dropped quietly. The keeper's hot scan and timer path still see the
 *    account; only the hook's alert and its automatic trigger are held.
 * 2. **A dead socket is a loud fallback, not a stop.** HTTP polling runs from
 *    the first second whether or not a socket exists. A socket that closes or
 *    errors says so and reconnects with backoff while the poll keeps reading.
 * 3. **A failed read is FAILED, never zero.** A price read, reserve read,
 *    health read or quote that throws is logged with its reason and never
 *    becomes a zero price, a zero health factor or an empty answer.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  isAddress,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { dataProviderAbi } from './abi.js';
import type { AccountData, Opportunity } from './market.js';
import { detectPriceMoves, type PricePoint } from './oracle-feed.js';
import { looksRateLimited, WsHostPool } from './chain.js';
import { socketUrlRefusal } from './triggers.js';
import { usd } from './logger.js';
import { mapLimit } from './limit.js';
import { readMulticall3, type MulticallCall, type MulticallClient, type MulticallRow } from './oracle-batch.js';

/** The mainnet watchlist the hook maps holdings from. Fixed, read only. */
export const WATCHLIST_FILE = 'data/liquidation-scout/watchlist.json';

/** Where the 12 h alert guard is kept between processes. Runtime state. */
export const PRICE_ALERT_FILE = 'state/price-hook-alerts.json';

/** Health at or below this is liquidatable. The optimal range starts here. */
export const OPTIMAL_HEALTH_MAX = 1;

/** An account alerted inside this window is held back from a repeat alert. */
export const PRICE_ALERT_REPEAT_MS = 12 * 60 * 60 * 1000;

/** AaveOracle's source getter: the contracts whose logs are price ticks. */
export const priceSourceAbi = parseAbi(['function getSourceOfAsset(address asset) view returns (address)']);

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
}

export interface Watchlist {
  chainId: number;
  pool: Address;
  accounts: Address[];
}

export type WatchlistRead = { ok: true; watchlist: Watchlist } | { ok: false; reason: string };

/** Reads and validates the watchlist text. Any malformed row refuses the whole file. */
export function readWatchlist(text: string): WatchlistRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, reason: `the watchlist is not valid JSON: ${firstLine(err)}` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'the watchlist is not an object' };
  }
  const raw = parsed as { chain?: unknown; pool?: unknown; accounts?: unknown };
  const chain = raw.chain;
  if (chain === null || typeof chain !== 'object' || Array.isArray(chain)) {
    return { ok: false, reason: 'the watchlist has no chain object' };
  }
  const chainId = (chain as { id?: unknown }).id;
  if (typeof chainId !== 'number' || !Number.isInteger(chainId) || chainId <= 0) {
    return { ok: false, reason: `the watchlist chain id is not a chain id: ${String(chainId)}` };
  }
  if (typeof raw.pool !== 'string' || !isAddress(raw.pool, { strict: false })) {
    return { ok: false, reason: `the watchlist pool is not an address: ${String(raw.pool)}` };
  }
  if (!Array.isArray(raw.accounts) || raw.accounts.length === 0) {
    return { ok: false, reason: 'the watchlist holds no accounts' };
  }
  const accounts: Address[] = [];
  for (const entry of raw.accounts) {
    const address =
      entry !== null && typeof entry === 'object' ? (entry as { address?: unknown }).address : undefined;
    if (typeof address !== 'string' || !isAddress(address, { strict: false })) {
      return { ok: false, reason: `the watchlist holds an invalid account address: ${String(address)}` };
    }
    accounts.push(getAddress(address.toLowerCase()));
  }
  return { ok: true, watchlist: { chainId, pool: getAddress(raw.pool.toLowerCase()), accounts } };
}

/** The watchlist file, or the reason it cannot be used. */
export function loadWatchlistFile(file: string = WATCHLIST_FILE): WatchlistRead {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    return { ok: false, reason: `the watchlist file ${file} could not be read: ${firstLine(err)}` };
  }
  return readWatchlist(text);
}

/** A watchlist built for another chain is refused before any account is read. */
export function watchlistChainRefusal(watchlist: Watchlist, chainId: number): string | undefined {
  if (watchlist.chainId === chainId) return undefined;
  return `the watchlist is for chain ${watchlist.chainId}, but this keeper runs on chain ${chainId}`;
}

export interface ReserveExposure {
  aToken: bigint;
  stableDebt: bigint;
  variableDebt: bigint;
  usageAsCollateral: boolean;
}

/** Exposures per Multicall3 request; 201 reserve pairs stay below the 250-call sweep cap. */
export const EXPOSURE_BATCH_PAIRS = 200;

/** Oracle source reads per Multicall3 request. */
export const PRICE_SOURCE_BATCH_ASSETS = 200;

export interface ExposurePair {
  asset: Address;
  user: Address;
}

export type ExposureRead =
  | { ok: true; exposure: ReserveExposure }
  | { ok: false; reason: string };

/** Stable key for one (asset, user) exposure row. */
export function exposureKey(asset: Address, user: Address): string {
  return `${asset.toLowerCase()}|${user.toLowerCase()}`;
}

/**
 * One Multicall3 call per at most `EXPOSURE_BATCH_PAIRS` reserve pairs, at one
 * pinned block on one host. A failed aggregate falls back to the individual
 * reads; a failed row falls back alone and stays FAILED if that also fails.
 * No failure ever becomes an empty exposure (which would look like zero debt).
 */
export async function readExposureBatch(input: {
  pairs: readonly ExposurePair[];
  dataProvider: Address;
  call: (to: Address, data: Hex, blockNumber?: bigint) => Promise<Hex | undefined>;
  readSingle: (asset: Address, user: Address, blockNumber?: bigint) => Promise<ReserveExposure>;
  getBlockNumber?: () => Promise<bigint>;
  log: { warn: (line: string) => void };
  batchSize?: number;
}): Promise<Map<string, ExposureRead>> {
  const out = new Map<string, ExposureRead>();
  if (input.pairs.length === 0) return out;
  const batchSize = Math.max(1, input.batchSize ?? EXPOSURE_BATCH_PAIRS);
  let blockNumber: bigint | undefined;
  if (input.getBlockNumber !== undefined) {
    try {
      blockNumber = await input.getBlockNumber();
    } catch (err) {
      input.log.warn(
        `price hook: block number read FAILED before batching (${firstLine(err)}); falling back to single reserve reads`,
      );
    }
  }
  const readAlone = async (pair: ExposurePair): Promise<ExposureRead> => {
    try {
      return { ok: true, exposure: await input.readSingle(pair.asset, pair.user, blockNumber) };
    } catch (err) {
      return { ok: false, reason: firstLine(err) };
    }
  };
  const blockLabel = blockNumber === undefined ? 'latest' : blockNumber.toString();
  for (let start = 0; start < input.pairs.length; start += batchSize) {
    const chunk = input.pairs.slice(start, start + batchSize);
    const calls: MulticallCall[] = chunk.map((pair) => ({
      target: input.dataProvider,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: dataProviderAbi,
        functionName: 'getUserReserveData',
        args: [pair.asset, pair.user],
      }),
    }));
    let rows: readonly MulticallRow[];
    try {
      rows = await readMulticall3({
        client: { call: async (args) => ({ data: await input.call(args.to, args.data, args.blockNumber) }) },
        calls,
        ...(blockNumber === undefined ? {} : { blockNumber }),
      });
    } catch (err) {
      input.log.warn(
        `price hook: exposure multicall3 FAILED at block ${blockLabel} (${firstLine(err)}); ` +
          `falling back to ${chunk.length} separate getUserReserveData call(s)`,
      );
      for (const pair of chunk) out.set(exposureKey(pair.asset, pair.user), await readAlone(pair));
      continue;
    }
    for (const [index, pair] of chunk.entries()) {
      const key = exposureKey(pair.asset, pair.user);
      const row = rows[index];
      if (row === undefined || !row.success) {
        out.set(key, await readAlone(pair));
        continue;
      }
      try {
        const data = decodeFunctionResult({
          abi: dataProviderAbi,
          functionName: 'getUserReserveData',
          data: row.returnData,
        });
        const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = data;
        out.set(key, { ok: true, exposure: { aToken, stableDebt, variableDebt, usageAsCollateral } });
      } catch (err) {
        input.log.warn(
          `price hook: exposure decode FAILED for ${pair.user} on ${pair.asset}: ${firstLine(err)}; reading it alone`,
        );
        out.set(key, await readAlone(pair));
      }
    }
  }
  return out;
}

/**
 * Oracle price sources for many assets in one Multicall3 request per at most
 * `PRICE_SOURCE_BATCH_ASSETS` assets, at one block. A failed aggregate or row
 * falls back to the single `getSourceOfAsset` call; a failed asset is reported
 * and left out, never reported as a working feed.
 */
export async function readPriceSourcesBatched(input: {
  client: MulticallClient;
  oracle: Address;
  assets: readonly Address[];
  blockNumber?: bigint;
  fallback: (asset: Address, blockNumber?: bigint) => Promise<Address>;
  log: { warn: (line: string) => void };
  batchSize?: number;
}): Promise<{ sources: Map<string, Address>; failed: Array<{ asset: Address; reason: string }> }> {
  const sources = new Map<string, Address>();
  const failed: Array<{ asset: Address; reason: string }> = [];
  if (input.assets.length === 0) return { sources, failed };
  const batchSize = Math.max(1, input.batchSize ?? PRICE_SOURCE_BATCH_ASSETS);
  const blockLabel = input.blockNumber === undefined ? 'latest' : input.blockNumber.toString();
  const readAlone = async (asset: Address): Promise<void> => {
    try {
      const source = await input.fallback(asset, input.blockNumber);
      if (!/^0x0+$/.test(source)) sources.set(source.toLowerCase(), asset);
    } catch (err) {
      const reason = firstLine(err);
      failed.push({ asset, reason });
      input.log.warn(
        `price hook: price source read FAILED for ${asset}: ${reason} — HTTP polling still reads its price`,
      );
    }
  };
  for (let start = 0; start < input.assets.length; start += batchSize) {
    const chunk = input.assets.slice(start, start + batchSize);
    const calls: MulticallCall[] = chunk.map((asset) => ({
      target: input.oracle,
      allowFailure: true,
      callData: encodeFunctionData({ abi: priceSourceAbi, functionName: 'getSourceOfAsset', args: [asset] }),
    }));
    let rows: readonly MulticallRow[];
    try {
      rows = await readMulticall3({
        client: input.client,
        calls,
        ...(input.blockNumber === undefined ? {} : { blockNumber: input.blockNumber }),
      });
    } catch (err) {
      input.log.warn(
        `price hook: price source multicall3 FAILED at block ${blockLabel} (${firstLine(err)}); ` +
          `falling back to ${chunk.length} separate getSourceOfAsset call(s)`,
      );
      for (const asset of chunk) await readAlone(asset);
      continue;
    }
    for (const [index, asset] of chunk.entries()) {
      const row = rows[index];
      if (row === undefined || !row.success) {
        await readAlone(asset);
        continue;
      }
      try {
        const source = decodeFunctionResult({
          abi: priceSourceAbi,
          functionName: 'getSourceOfAsset',
          data: row.returnData,
        }) as Address;
        if (/^0x0+$/.test(source)) continue;
        sources.set(source.toLowerCase(), asset);
      } catch (err) {
        input.log.warn(`price hook: price source decode FAILED for ${asset}: ${firstLine(err)}; reading it alone`);
        await readAlone(asset);
      }
    }
  }
  return { sources, failed };
}

/** True when the account has collateral switched on or any debt in the reserve. */
function dependsOnReserve(input: ReserveExposure): boolean {
  return input.stableDebt + input.variableDebt > 0n || (input.usageAsCollateral && input.aToken > 0n);
}

/** Watchlist accounts that depend on any of the moved reserves, once each. */
export function accountsDependingOn(
  dependencies: ReadonlyMap<string, readonly Address[]>,
  assets: readonly Address[],
): Address[] {
  const seen = new Set<string>();
  const out: Address[] = [];
  for (const asset of assets) {
    const users = dependencies.get(asset.toLowerCase());
    if (users === undefined) continue;
    for (const user of users) {
      const key = user.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(user);
    }
  }
  return out;
}

export type DependencyRead =
  | { ok: true; dependencies: Map<string, Address[]> }
  | { ok: false; reason: string; failed: number };

/**
 * Maps each reserve to the watchlist accounts that hold it as collateral or
 * debt. A failed read refuses the whole map: an account left out is an account
 * the hook would silently never watch.
 */
export async function buildDependencies(input: {
  accounts: readonly Address[];
  reserves: readonly Address[];
  readExposure: (asset: Address, user: Address) => Promise<ReserveExposure>;
  /** Optional batched exposure reader; when it fails, the individual reader takes over. */
  readExposureBatch?: (pairs: readonly ExposurePair[]) => Promise<Map<string, ExposureRead>>;
  log: { warn: (line: string) => void };
  concurrency?: number;
}): Promise<DependencyRead> {
  const dependencies = new Map<string, Address[]>();
  let failed = 0;
  const examples: string[] = [];
  const noteFailure = (asset: Address, user: Address, message: string): void => {
    failed += 1;
    if (examples.length < 5) examples.push(`${user}/${asset}: ${message}`);
    input.log.warn(
      `price hook: reserve read FAILED for ${user} on ${asset}: ${message} — the hook is not armed on a partial map`,
    );
  };
  const addDependency = (asset: Address, user: Address): void => {
    const key = asset.toLowerCase();
    const users = dependencies.get(key) ?? [];
    users.push(user);
    dependencies.set(key, users);
  };

  if (input.readExposureBatch !== undefined) {
    const pairs: ExposurePair[] = [];
    for (const user of input.accounts) for (const asset of input.reserves) pairs.push({ asset, user });
    let batch: Map<string, ExposureRead> | undefined;
    try {
      batch = await input.readExposureBatch(pairs);
    } catch (err) {
      input.log.warn(
        `price hook: batched holdings read FAILED (${firstLine(err)}); falling back to individual reserve reads`,
      );
    }
    if (batch !== undefined) {
      for (const pair of pairs) {
        const result = batch.get(exposureKey(pair.asset, pair.user));
        if (result === undefined) {
          noteFailure(pair.asset, pair.user, 'the batch returned no exposure row');
          continue;
        }
        if (!result.ok) {
          noteFailure(pair.asset, pair.user, result.reason);
          continue;
        }
        if (dependsOnReserve(result.exposure)) addDependency(pair.asset, pair.user);
      }
      if (failed > 0) {
        return {
          ok: false,
          failed,
          reason: `${failed} reserve read(s) FAILED while mapping watchlist holdings (${examples.join('; ')})`,
        };
      }
      return { ok: true, dependencies };
    }
  }

  await mapLimit(input.accounts, Math.max(1, input.concurrency ?? 8), async (user) => {
    for (const asset of input.reserves) {
      try {
        const exposure = await input.readExposure(asset, user);
        if (dependsOnReserve(exposure)) addDependency(asset, user);
      } catch (err) {
        noteFailure(asset, user, firstLine(err));
      }
    }
  });
  if (failed > 0) {
    return {
      ok: false,
      failed,
      reason: `${failed} reserve read(s) FAILED while mapping watchlist holdings (${examples.join('; ')})`,
    };
  }
  return { ok: true, dependencies };
}

export interface OptimalRangeInput {
  healthFactor: number;
  /** Exact health digits when the read came from chain; preferred over the float. */
  healthFactorExact?: string;
  /** Exact 18-decimal raw health factor for the boundary decision. */
  healthFactorRaw18?: bigint;
  debtUsd: number;
  netUsd: number;
  floorUsd: number;
  floorBps: number;
  /** True only when the keeper's own quote found an allowed route. */
  route: boolean;
}

export interface OptimalRangeVerdict {
  inRange: boolean;
  reason?: string;
  /** The plain condition line, used in both the log event and the alert. */
  line: string;
}

/** The one sentence that names the optimal range in the log and the alert. */
export function formatOptimalRange(input: {
  healthFactor: number;
  healthFactorExact?: string;
  debtUsd: number;
  netUsd: number;
  floorUsd: number;
  floorBps: number;
}): string {
  const health = input.healthFactorExact ?? input.healthFactor.toFixed(4);
  return (
    `optimal range: health ${health}, debt ${usd(input.debtUsd)}, ` +
    `net ${usd(input.netUsd)}, floor ${usd(input.floorUsd)} (${input.floorBps} bps)`
  );
}

/**
 * The optimal range: health at or below 1.00 with debt, a route that exists,
 * and a quoted net after gas and fees at or above the keeper's profit floor.
 */
export function optimalRange(input: OptimalRangeInput): OptimalRangeVerdict {
  const line = formatOptimalRange(input);
  if (!input.route) return { inRange: false, reason: 'no allowed route exists', line };
  if (!(input.debtUsd > 0)) return { inRange: false, reason: 'the account has no debt', line };
  const aboveMax =
    input.healthFactorRaw18 === undefined
      ? !(input.healthFactor > 0) || input.healthFactor > OPTIMAL_HEALTH_MAX
      : input.healthFactorRaw18 > 10n ** 18n;
  if (aboveMax) {
    const health = input.healthFactorExact ?? input.healthFactor.toFixed(4);
    return { inRange: false, reason: `health ${health} is above 1.00`, line };
  }
  if (input.netUsd < input.floorUsd) {
    return {
      inRange: false,
      reason: `quoted net ${usd(input.netUsd)} is below the floor ${usd(input.floorUsd)}`,
      line,
    };
  }
  return { inRange: true, line };
}

export type RepeatHold =
  | { held: false }
  | { held: true; ageMs: number; reason: string };

/**
 * The 12 h repeat guard: one alert per account per crossing. Kept in memory and
 * written to a small state file so a restart inside the window does not ring
 * the same account again.
 */
export class AlertRepeatGuard {
  private readonly last = new Map<string, number>();

  held(user: Address, now: number): RepeatHold {
    const at = this.last.get(user.toLowerCase());
    if (at === undefined) return { held: false };
    const age = now - at;
    if (age < 0) {
      return {
        held: true,
        ageMs: 0,
        reason: `the last alert stamp is ${Math.round(-age / 1000)} s in the future`,
      };
    }
    if (age < PRICE_ALERT_REPEAT_MS) {
      const minutesLeft = Math.ceil((PRICE_ALERT_REPEAT_MS - age) / 60_000);
      return {
        held: true,
        ageMs: age,
        reason: `alerted ${Math.round(age / 60_000)} minute(s) ago, inside the 12 h repeat guard (${minutesLeft} minute(s) left)`,
      };
    }
    return { held: false };
  }

  record(user: Address, now: number): void {
    this.last.set(user.toLowerCase(), now);
    this.prune(now);
  }

  /** Drops entries older than the window. Returns how many went. */
  prune(now: number): number {
    let removed = 0;
    for (const [user, at] of this.last) {
      if (now - at >= PRICE_ALERT_REPEAT_MS) {
        this.last.delete(user);
        removed += 1;
      }
    }
    return removed;
  }

  entries(): { user: string; at: number }[] {
    return [...this.last.entries()].map(([user, at]) => ({ user, at }));
  }

  get size(): number {
    return this.last.size;
  }
}

/**
 * Loads the repeat guard. A missing file is a fresh guard. A corrupt or
 * unreadable file is named loudly and starts fresh: losing the guard can repeat
 * one alert, but it must never stop the hook or pass quietly.
 */
export function loadAlertGuard(
  file: string,
  now: number,
  log: { warn: (line: string) => void },
): AlertRepeatGuard {
  if (!existsSync(file)) return new AlertRepeatGuard();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    log.warn(
      `price hook: alert repeat file ${file} could not be read (${firstLine(err)}); starting with an empty guard, so a repeat alert is possible`,
    );
    return new AlertRepeatGuard();
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    log.warn(`price hook: alert repeat file ${file} is not an object; starting with an empty guard`);
    return new AlertRepeatGuard();
  }
  const record = parsed as { version?: unknown; alerted?: unknown };
  if (record.version !== 1) {
    log.warn(
      `price hook: alert repeat file ${file} has version ${String(record.version)}; this build reads 1, starting with an empty guard`,
    );
    return new AlertRepeatGuard();
  }
  const guard = new AlertRepeatGuard();
  if (record.alerted !== null && typeof record.alerted === 'object' && !Array.isArray(record.alerted)) {
    for (const [user, at] of Object.entries(record.alerted as Record<string, unknown>)) {
      if (typeof at !== 'number' || !Number.isFinite(at)) continue;
      if (now - at < PRICE_ALERT_REPEAT_MS) guard.record(user as Address, at);
    }
  }
  return guard;
}

/** Writes the guard through a temporary file, so a killed process leaves no half file. */
export function saveAlertGuard(
  file: string,
  guard: AlertRepeatGuard,
  log: { warn: (line: string) => void },
): boolean {
  const body = {
    version: 1,
    alerted: Object.fromEntries(guard.entries().map((entry) => [entry.user, entry.at])),
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(body, null, 1)}\n`, 'utf8');
    renameSync(temporary, file);
    return true;
  } catch (err) {
    log.warn(
      `price hook: could not save the alert repeat file ${file}: ${firstLine(err)} — a restart may repeat one alert`,
    );
    return false;
  }
}

/** The small part of a WebSocket the price feed needs. */
export interface PriceSocket {
  onOpen(handler: () => void): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (message: string) => void): void;
  send(data: string): void;
  close(): void;
  /** True only when the socket is OPEN; a CONNECTING socket is not sent to. */
  isOpen?: () => boolean;
}

export interface PriceTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(handler: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  now(): number;
}

function systemTimers(): PriceTimers {
  const handles = new Map<number, ReturnType<typeof setTimeout>>();
  const intervals = new Map<number, ReturnType<typeof setInterval>>();
  let next = 1;
  return {
    setTimeout: (handler, ms) => {
      const id = next;
      next += 1;
      handles.set(
        id,
        setTimeout(() => {
          handles.delete(id);
          handler();
        }, ms),
      );
      return id;
    },
    clearTimeout: (id) => {
      if (typeof id !== 'number') return;
      const handle = handles.get(id);
      if (handle === undefined) return;
      clearTimeout(handle);
      handles.delete(id);
    },
    setInterval: (handler, ms) => {
      const id = next;
      next += 1;
      intervals.set(id, setInterval(handler, ms));
      return id;
    },
    clearInterval: (id) => {
      if (typeof id !== 'number') return;
      const handle = intervals.get(id);
      if (handle === undefined) return;
      clearInterval(handle);
      intervals.delete(id);
    },
    now: () => Date.now(),
  };
}

export type PriceTransport = 'ws' | 'poll';

export interface PriceTick {
  transport: PriceTransport;
  assets: Address[];
  at: number;
}

export interface PriceFeedLog {
  info: (line: string) => void;
  warn: (line: string) => void;
  error: (line: string) => void;
}

export interface PriceFeedOptions {
  /** The websocket endpoint, or undefined for HTTP polling only. */
  url?: string;
  /** Additional websocket hosts in failover order; `url` is tried first. */
  urls?: readonly string[];
  connect: (url: string) => PriceSocket;
  /** One HTTP read of the watched reserves. Throws when the read failed. */
  readPrices: () => Promise<PricePoint[]>;
  /** Price source contract (lowercase) to reserve asset, for socket logs. */
  sources: ReadonlyMap<string, Address>;
  /** Every reserve the poll covers, used when a log cannot name one asset. */
  allAssets: readonly Address[];
  pollMs: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  closeReportMs?: number;
  timers?: PriceTimers;
  log: PriceFeedLog;
  onTick: (tick: PriceTick) => void;
}

/**
 * The price feed transport: a socket subscription for price sources when the
 * RPC gives one, and an HTTP poll that runs from the first second to the last.
 */
function priceEndpointList(primary: string | undefined, extra: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of [primary, ...(extra ?? [])]) {
    const url = raw?.trim() ?? '';
    if (url !== '' && !out.includes(url)) out.push(url);
  }
  return out;
}

export class PriceFeed {
  private readonly options: PriceFeedOptions;
  private readonly timers: PriceTimers;
  private readonly urls: readonly string[];
  private pool: WsHostPool | undefined;
  private currentUrl: string | undefined;
  private previous: Map<Address, bigint> | undefined;
  private socket: PriceSocket | undefined;
  private pollTimer: unknown = undefined;
  private reconnectTimer: unknown = undefined;
  private stopped = true;
  private polling = false;
  private attempts = 0;
  private nextId = 1;
  private lastCloseLog = Number.NEGATIVE_INFINITY;
  private pollTicks = 0;
  private socketTicks = 0;

  constructor(options: PriceFeedOptions) {
    this.options = options;
    this.timers = options.timers ?? systemTimers();
    this.urls = priceEndpointList(options.url, options.urls);
  }

  get running(): boolean {
    return !this.stopped;
  }

  get transports(): { poll: number; ws: number } {
    return { poll: this.pollTicks, ws: this.socketTicks };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    // Polling starts first and is never stopped by the socket: the HTTP poll is
    // the fallback the socket degrades to, so it must already be running.
    this.pollTimer = this.timers.setInterval(() => {
      this.poll().catch((err: unknown) => {
        this.options.log.warn(
          `price hook: the poll pass failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
      });
    }, this.options.pollMs);
    const url = this.options.url;
    if (url === undefined) {
      this.options.log.info(
        `price hook: no websocket endpoint; HTTP polling only every ${this.options.pollMs} ms`,
      );
      return;
    }
    const bad = socketUrlRefusal(url);
    if (bad !== undefined) {
      this.options.log.warn(`price hook: ${bad}; HTTP polling only every ${this.options.pollMs} ms`);
      return;
    }
    const endpoints: string[] = [];
    for (const candidate of this.urls) {
      const refusal = socketUrlRefusal(candidate);
      if (refusal !== undefined) {
        this.options.log.warn(`price hook: ${refusal}; HTTP polling only every ${this.options.pollMs} ms`);
        continue;
      }
      endpoints.push(candidate);
    }
    if (endpoints.length === 0) return;
    const timers = this.timers;
    this.pool = new WsHostPool({
      urls: endpoints,
      now: () => timers.now(),
      baseCooldownMs: this.options.backoffMs ?? 1_000,
      maxCooldownMs: this.options.maxBackoffMs ?? 60_000,
      closeThreshold: 2,
      log: (level, line) => {
        if (level === 'error') this.options.log.error(line);
        else this.options.log.warn(line);
      },
    });
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer !== undefined) this.timers.clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    if (this.reconnectTimer !== undefined) this.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    this.currentUrl = undefined;
    socket?.close();
    this.options.log.info(
      `price hook: stopped (ws ${this.socketTicks}, poll ${this.pollTicks} tick(s))`,
    );
  }

  private open(): void {
    if (this.stopped) return;
    const pool = this.pool;
    if (pool === undefined) return;
    const url = pool.current();
    if (url === undefined) {
      const wait = Math.max(1, pool.readyInMs());
      const cooling = pool.describeCooling();
      this.options.log.error(
        `price hook: websocket FAILED: every websocket host is in cooldown (${cooling === '' ? 'none' : cooling}); ` +
          `falling back to HTTP polling every ${this.options.pollMs} ms and waiting ${wait} ms for the earliest cooldown end — the keeper timer path and hot scan keep running`,
      );
      if (this.reconnectTimer === undefined) {
        this.reconnectTimer = this.timers.setTimeout(() => {
          this.reconnectTimer = undefined;
          if (!this.stopped) this.open();
        }, wait);
      }
      return;
    }
    this.currentUrl = url;
    let socket: PriceSocket;
    try {
      socket = this.options.connect(url);
    } catch (err) {
      const reason = `the price socket could not open: ${firstLine(err)}`;
      this.options.log.warn(
        `price hook: ${reason}; falling back to HTTP polling every ${this.options.pollMs} ms — the keeper timer path and hot scan keep running`,
      );
      // Mark the drop as reported so `failed` schedules the retry without a second line.
      this.lastCloseLog = this.timers.now();
      this.failed(reason);
      return;
    }
    this.socket = socket;
    socket.onOpen(() => {
      if (socket.isOpen !== undefined && !socket.isOpen()) return;
      try {
        for (const source of this.options.sources.keys()) {
          const id = this.nextId;
          this.nextId += 1;
          socket.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              method: 'eth_subscribe',
              params: ['logs', { address: source }],
            }),
          );
        }
      } catch (err) {
        const reason = `the price socket send failed: ${firstLine(err)}`;
        this.options.log.warn(`price hook: ${reason}`);
        this.failed(reason);
        return;
      }
      this.options.log.info(
        `price hook: price socket open; subscribed to ${this.options.sources.size} price source(s) — HTTP polling stays on`,
      );
    });
    socket.onMessage((data) => this.onMessage(data));
    socket.onClose(() => this.failed('the price socket closed'));
    socket.onError((message) => this.failed(message));
  }

  /**
   * A dropped socket says so and reconnects; the poll timer keeps running.
   * Below the close threshold the same host is retried with growing backoff;
   * at the threshold the host is cooled and the next websocket host is opened
   * at once. When every host is cooling the line says FAILED and the timer
   * waits for the earliest cooldown end.
   */
  private failed(reason: string, immediate = false): void {
    if (this.stopped) return;
    if (this.reconnectTimer !== undefined) return;
    const url = this.currentUrl ?? this.options.url;
    const socket = this.socket;
    this.socket = undefined;
    this.currentUrl = undefined;
    socket?.close();
    this.attempts += 1;
    const outcome = url !== undefined && this.pool !== undefined ? this.pool.fail(url, reason, immediate) : undefined;
    let delay: number;
    let extra = '';
    if (outcome !== undefined) {
      delay = outcome.delayMs;
      if (outcome.cooling) {
        extra =
          outcome.nextHost !== undefined && outcome.nextHost !== outcome.host
            ? `; cooling the host and moving to websocket host ${outcome.nextHost}`
            : '; host in cooldown, retrying when the cooldown ends';
      }
      if (outcome.allCooling) extra += '; websocket FAILED: every host is in cooldown';
    } else {
      delay = Math.min(
        this.options.maxBackoffMs ?? 60_000,
        (this.options.backoffMs ?? 1_000) * 2 ** (this.attempts - 1),
      );
    }
    const now = this.timers.now();
    const report = outcome?.cooling === true || outcome?.allCooling === true;
    if (report || now - this.lastCloseLog >= (this.options.closeReportMs ?? 60_000)) {
      this.lastCloseLog = now;
      const line = `price hook: ${reason}${extra}; falling back to HTTP polling every ${this.options.pollMs} ms — the keeper timer path and hot scan keep running`;
      if (outcome?.allCooling === true) this.options.log.error(line);
      else this.options.log.warn(line);
    }
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.stopped) this.open();
    }, Math.max(0, delay));
  }

  private onMessage(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch (err) {
      this.options.log.warn(
        `price hook: a price socket frame was not JSON (${firstLine(err)}); ignored, the socket stays open`,
      );
      return;
    }
    if (parsed === null || typeof parsed !== 'object') return;
    const message = parsed as { method?: unknown; params?: { result?: unknown }; error?: { message?: string } };
    if (message.error !== undefined) {
      const text = message.error.message ?? 'no message';
      this.options.log.warn(`price hook: the price socket refused a request: ${text}`);
      if (looksRateLimited(text)) this.failed(`the price socket refused a request: ${text}`, true);
      return;
    }
    if (message.method !== 'eth_subscription') return;
    const result = message.params?.result;
    if (result === null || typeof result !== 'object') return;
    const address =
      typeof (result as { address?: unknown }).address === 'string'
        ? String((result as { address?: unknown }).address).toLowerCase()
        : undefined;
    const asset = address === undefined ? undefined : this.options.sources.get(address);
    // A real event is the proof the socket works, so the backoff can reset and
    // the host leaves its failure count.
    this.attempts = 0;
    if (this.currentUrl !== undefined) this.pool?.success(this.currentUrl);
    this.socketTicks += 1;
    this.options.onTick({
      transport: 'ws',
      assets: asset === undefined ? [...this.options.allAssets] : [asset],
      at: this.timers.now(),
    });
  }

  private async poll(): Promise<void> {
    if (this.stopped || this.polling) return;
    this.polling = true;
    try {
      const points = await this.options.readPrices();
      if (points.length === 0) {
        this.options.log.error(
          'price hook: price read FAILED: the oracle returned no usable prices — never treated as zero',
        );
        return;
      }
      if (this.previous === undefined) {
        this.previous = new Map(points.map((point) => [point.asset, point.price]));
        this.options.log.info(
          `price hook: price baseline set for ${points.length} reserve(s); HTTP polling every ${this.options.pollMs} ms`,
        );
        return;
      }
      const moves = detectPriceMoves(this.previous, points);
      const next = new Map(this.previous);
      for (const point of points) next.set(point.asset, point.price);
      this.previous = next;
      if (moves.length === 0) return;
      this.pollTicks += 1;
      this.options.onTick({
        transport: 'poll',
        assets: moves.map((move) => move.asset),
        at: this.timers.now(),
      });
    } catch (err) {
      this.options.log.error(
        `price hook: price read FAILED on HTTP poll: ${firstLine(err)} — never treated as zero`,
      );
    } finally {
      this.polling = false;
    }
  }
}

export interface PriceHookLog {
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

export interface OptimalDetail {
  user: Address;
  line: string;
  healthFactor: number;
  debtUsd: number;
  netUsd: number;
  floorUsd: number;
  floorBps: number;
  block: number;
  transport: PriceTransport;
}

export interface PriceHookOptions {
  chainId: number;
  /** Reserve asset (lowercase) to the watchlist accounts that depend on it. */
  dependencies: ReadonlyMap<string, readonly Address[]>;
  block?: () => number;
  readAccount: (user: Address) => Promise<AccountData>;
  /** The keeper's own quote: assess with the allowlist, floor and sizing. */
  quote: (user: Address, account: AccountData) => Promise<Opportunity | undefined>;
  /** The dollar floor for this quote; receives the quote so gas can be included. */
  floorUsd: (opp?: Opportunity) => number;
  floorBps: () => number;
  guard: AlertRepeatGuard;
  saveGuard?: () => void;
  now?: () => number;
  log: PriceHookLog;
  /** Pushes the account into the keeper's hot list and wakes the loop. */
  onCrossing?: (input: { user: Address; healthFactor: number; block: number; at: number }) => void;
  alert: (line: string, detail: OptimalDetail) => void;
  audit?: (event: Record<string, unknown>) => void;
  /** The existing send path. It re-checks every guard; this file signs nothing. */
  onOptimal: (opp: Opportunity, detail: OptimalDetail) => Promise<void> | void;
}

/**
 * Recomputes the health of the accounts that depend on the reserves a price
 * tick touched, names the optimal range, alerts once and triggers the send path.
 */
export class PriceHook {
  private readonly options: PriceHookOptions;
  private running = false;
  private readonly queued = new Set<string>();
  private checkedCount = 0;
  private firedCount = 0;
  private heldCount = 0;

  constructor(options: PriceHookOptions) {
    this.options = options;
  }

  get stats(): { checked: number; fired: number; held: number } {
    return { checked: this.checkedCount, fired: this.firedCount, held: this.heldCount };
  }

  /** A price tick moved these reserves. Only their dependent accounts are read. */
  async onPrices(assets: readonly Address[], transport: PriceTransport): Promise<void> {
    for (const asset of assets) this.queued.add(asset.toLowerCase());
    if (this.running) return;
    this.running = true;
    try {
      while (this.queued.size > 0) {
        const batch = [...this.queued].map((asset) => asset as Address);
        this.queued.clear();
        const users = accountsDependingOn(this.options.dependencies, batch);
        for (const user of users) {
          await this.checkAccount(user, transport);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async checkAccount(
    user: Address,
    transport: PriceTransport,
  ): Promise<'fired' | 'held' | 'none'> {
    this.checkedCount += 1;
    let account: AccountData;
    try {
      account = await this.options.readAccount(user);
    } catch (err) {
      const message = firstLine(err);
      this.options.log.error(
        `price hook: health read FAILED for ${user} (${transport}): ${message} — never treated as zero`,
      );
      return 'none';
    }
    if (account.healthFactor > OPTIMAL_HEALTH_MAX) return 'none';
    if (!(account.debtUsd > 0)) {
      this.options.log.info(
        `price hook: ${user} at health ${account.healthFactorExact ?? account.healthFactor.toFixed(4)} has no debt — not in the optimal range`,
      );
      return 'none';
    }
    let opp: Opportunity | undefined;
    try {
      opp = await this.options.quote(user, account);
    } catch (err) {
      this.options.log.error(
        `price hook: quote FAILED for ${user}: ${firstLine(err)} — no alert and no send`,
      );
      return 'none';
    }
    const floorUsd = this.options.floorUsd(opp);
    const floorBps = this.options.floorBps();
    const verdict = optimalRange({
      healthFactor: account.healthFactor,
      ...(account.healthFactorExact === undefined ? {} : { healthFactorExact: account.healthFactorExact }),
      ...(account.healthFactorRaw === undefined ? {} : { healthFactorRaw18: account.healthFactorRaw }),
      debtUsd: account.debtUsd,
      netUsd: opp?.netUsd ?? 0,
      floorUsd,
      floorBps,
      route: opp !== undefined,
    });
    if (!verdict.inRange || opp === undefined) {
      this.options.log.info(
        `price hook: ${user} not in the optimal range — ${verdict.reason ?? 'no allowed route exists'}: ${verdict.line}`,
      );
      return 'none';
    }
    const now = (this.options.now ?? (() => Date.now()))();
    const hold = this.options.guard.held(user, now);
    if (hold.held) {
      this.heldCount += 1;
      this.options.log.warn(
        `price hook: alert HELD BACK for ${user} — ${hold.reason}; ${verdict.line}. Logged, not dropped silently.`,
      );
      this.options.audit?.({
        event: 'price-hook-held',
        user,
        reason: hold.reason,
        healthFactor: account.healthFactor,
        debtUsd: account.debtUsd,
        netUsd: opp.netUsd,
        floorUsd,
        floorBps,
        transport,
      });
      return 'held';
    }
    this.options.guard.record(user, now);
    this.options.saveGuard?.();
    const block = this.options.block?.() ?? 0;
    const detail: OptimalDetail = {
      user,
      line: verdict.line,
      healthFactor: account.healthFactor,
      debtUsd: account.debtUsd,
      netUsd: opp.netUsd,
      floorUsd,
      floorBps,
      block,
      transport,
    };
    this.firedCount += 1;
    this.options.log.info(
      `price hook: ${verdict.line} — ${user} (${transport})${block > 0 ? ` at block ${block}` : ''}`,
    );
    this.options.onCrossing?.({ user, healthFactor: account.healthFactor, block, at: now });
    this.options.audit?.({
      event: 'price-hook',
      user,
      healthFactor: account.healthFactor,
      debtUsd: account.debtUsd,
      netUsd: opp.netUsd,
      floorUsd,
      floorBps,
      block,
      transport,
    });
    this.options.alert(verdict.line, detail);
    await this.options.onOptimal(opp, detail);
    return 'fired';
  }
}

export interface HookSendGuardInput {
  expectedChainId: number;
  /** The chain id the RPC answered, or undefined when the read failed. */
  rpcChainId: number | undefined;
  signer: Address | undefined;
  contract: Address | undefined;
  contractOperator: Address | undefined;
  /** True when this send would sign; false for a dry run. */
  signs: boolean;
}

export interface HookSendRefusal {
  rule: 'chain' | 'operator';
  reason: string;
}

/**
 * The hook's own pre-send check, re-run at the moment the crossing fires: the
 * RPC must still answer the configured chain and the signing key must still be
 * the contract's `operator()`. The rest of the guards live in the keeper's
 * existing send path, which runs next.
 */
export function hookSendRefusal(input: HookSendGuardInput): HookSendRefusal | undefined {
  if (input.rpcChainId === undefined) {
    return {
      rule: 'chain',
      reason: 'the RPC chain id could not be read, so the chain cannot be proven; nothing was signed',
    };
  }
  if (input.rpcChainId !== input.expectedChainId) {
    return {
      rule: 'chain',
      reason: `the RPC is chain ${input.rpcChainId}, expected ${input.expectedChainId}; nothing was signed`,
    };
  }
  if (input.contract === undefined) return undefined;
  if (input.signer === undefined) {
    if (input.signs) {
      return {
        rule: 'operator',
        reason: `no signing key is loaded, so it cannot be matched to operator() on ${input.contract}; nothing was signed`,
      };
    }
    return undefined;
  }
  if (input.contractOperator === undefined) {
    if (input.signs) {
      return {
        rule: 'operator',
        reason: `operator() could not be read from ${input.contract}, so the key cannot be proven to be the operator; nothing was signed`,
      };
    }
    return undefined;
  }
  if (input.signer.toLowerCase() !== input.contractOperator.toLowerCase()) {
    return {
      rule: 'operator',
      reason: `signer ${input.signer} is not operator() ${input.contractOperator} on ${input.contract}; nothing was signed`,
    };
  }
  return undefined;
}
