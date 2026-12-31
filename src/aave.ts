import {
  BONUS_SCALE_DECIMALS,
  CHAIN,
  HEALTH_DECIMALS,
  HF_HOT,
  HF_ONE,
  MAX_MULTICALL_ACCOUNTS,
  NOMINAL_BONUS_NUMERATOR,
  NOMINAL_LIQUIDATION_BONUS_BPS,
  RPC_TIMEOUT_MS,
  SELECTOR_AGGREGATE3,
  SELECTOR_GET_USER_ACCOUNT_DATA,
  USD_DECIMALS,
  type Config,
} from "./config";
import { formatUnits } from "./format";
import { ApiError } from "./http";

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class DecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecodeError";
  }
}

export interface AccountData {
  readonly totalCollateralBase: bigint;
  readonly totalDebtBase: bigint;
  readonly availableBorrowsBase: bigint;
  readonly currentLiquidationThreshold: bigint;
  readonly ltv: bigint;
  readonly healthFactor: bigint;
}

export interface AccountView {
  readonly address: string;
  readonly healthFactor: string;
  readonly healthFactorRaw: string;
  readonly totalDebtUsd: string;
  readonly totalCollateralUsd: string;
  readonly liquidationThresholdBps: number;
  readonly liquidationBonusBps: number;
  readonly bonusUsd: string;
  readonly belowOne: boolean;
  readonly hot: boolean;
}

export interface FeedSource {
  readonly chain: string;
  readonly chainId: number;
  readonly pool: string;
  readonly multicall3: string;
  readonly watchlist: {
    readonly size: number;
    readonly builtAtBlock: string;
    readonly builtAt: string;
    readonly builtAtCalifornia: string;
    readonly rule: { readonly minDebtUsd: number; readonly maxHealthFactor: number };
    readonly copiedFrom: string;
  };
}

export interface HealthFeed {
  readonly schema: "aave-health-feed/v1";
  readonly source: FeedSource;
  readonly block: string;
  readonly rpcHost: string;
  readonly readAt: string;
  readonly readAtCalifornia: string;
  readonly counts: {
    readonly watchlistSize: number;
    readonly withDebt: number;
    readonly zeroDebt: number;
    readonly belowOne: number;
    readonly hot: number;
    readonly failed: number;
  };
  readonly accounts: readonly AccountView[];
  readonly zeroDebtAddresses: readonly string[];
}

export interface LiveRead {
  readonly block: bigint;
  readonly rpcHost: string;
  readonly results: readonly AccountData[];
}

const HEX_RE = /^0x[0-9a-fA-F]*$/;

function stripHexPrefix(hex: string): string {
  return hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
}

function hexToBytes(hex: string): Uint8Array {
  if (!HEX_RE.test(hex)) throw new DecodeError("value is not 0x-prefixed hex");
  const body = stripHexPrefix(hex);
  if (body.length % 2 !== 0) throw new DecodeError("hex value has an odd number of digits");
  const out = new Uint8Array(body.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "0x";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

function word(value: bigint): Uint8Array {
  if (value < 0n) throw new RangeError("word value must not be negative");
  const hex = value.toString(16).padStart(64, "0");
  if (hex.length > 64) throw new RangeError("word value does not fit in 32 bytes");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function readWord(bytes: Uint8Array, offset: number): bigint {
  if (offset < 0 || offset + 32 > bytes.length) {
    throw new DecodeError(`word at byte ${offset} runs past the end of the data (${bytes.length} bytes)`);
  }
  let value = 0n;
  for (let i = 0; i < 32; i += 1) {
    value = (value << 8n) | BigInt(bytes[offset + i] ?? 0);
  }
  return value;
}

function readWordAsSafeNumber(bytes: Uint8Array, offset: number, label: string): number {
  const value = readWord(bytes, offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new DecodeError(`${label} does not fit in a safe integer`);
  return Number(value);
}

export function normaliseAddress(address: string): string {
  const lower = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(lower)) {
    throw new ApiError(400, "INVALID_ADDRESS", "Address must be 0x followed by 40 hex digits.");
  }
  return lower;
}

export function encodeGetUserAccountData(address: string): string {
  const lower = normaliseAddress(address);
  return `${SELECTOR_GET_USER_ACCOUNT_DATA}${"0".repeat(24)}${lower.slice(2)}`;
}

export interface MulticallRequest {
  readonly target: string;
  readonly allowFailure: boolean;
  readonly callData: string;
}

/** ABI-encodes aggregate3((address,bool,bytes)[]). */
export function encodeAggregate3(calls: readonly MulticallRequest[]): string {
  if (calls.length === 0) throw new RangeError("aggregate3 needs at least one call");
  const selector = hexToBytes(SELECTOR_AGGREGATE3);
  const tuples: Uint8Array[] = [];
  for (const call of calls) {
    const target = normaliseAddress(call.target);
    const data = hexToBytes(call.callData);
    const paddedLength = Math.ceil(data.length / 32) * 32;
    const padded = new Uint8Array(paddedLength);
    padded.set(data);
    tuples.push(
      concatBytes([
        word(BigInt(target)),
        word(call.allowFailure ? 1n : 0n),
        word(0x60n),
        word(BigInt(data.length)),
        padded,
      ]),
    );
  }
  const n = BigInt(tuples.length);
  const offsets: Uint8Array[] = [];
  let cursor = 32n * n;
  for (const tuple of tuples) {
    offsets.push(word(cursor));
    cursor += BigInt(tuple.length);
  }
  return bytesToHex(
    concatBytes([selector, word(0x20n), word(n), ...offsets, ...tuples]),
  );
}

export interface MulticallResult {
  readonly success: boolean;
  readonly returnData: string;
}

/** Decodes the (bool success, bytes returnData)[] result of aggregate3. */
export function decodeAggregate3(hex: string): readonly MulticallResult[] {
  const bytes = hexToBytes(hex);
  const arrayOffset = readWordAsSafeNumber(bytes, 0, "array offset");
  const length = readWordAsSafeNumber(bytes, arrayOffset, "array length");
  const offsetsStart = arrayOffset + 32;
  if (length > MAX_MULTICALL_ACCOUNTS) throw new DecodeError(`multicall returned ${length} results, above the ${MAX_MULTICALL_ACCOUNTS} cap`);
  const results: MulticallResult[] = [];
  for (let i = 0; i < length; i += 1) {
    const elementOffset = readWordAsSafeNumber(bytes, offsetsStart + i * 32, `element ${i} offset`);
    const tupleStart = offsetsStart + elementOffset;
    const successWord = readWord(bytes, tupleStart);
    if (successWord !== 0n && successWord !== 1n) {
      throw new DecodeError(`result ${i} has a non-boolean success word`);
    }
    const bytesOffset = readWordAsSafeNumber(bytes, tupleStart + 32, `result ${i} bytes offset`);
    const dataLength = readWordAsSafeNumber(bytes, tupleStart + bytesOffset, `result ${i} data length`);
    const dataStart = tupleStart + bytesOffset + 32;
    if (dataStart + dataLength > bytes.length) throw new DecodeError(`result ${i} data runs past the end`);
    results.push({
      success: successWord === 1n,
      returnData: bytesToHex(bytes.subarray(dataStart, dataStart + dataLength)),
    });
  }
  return results;
}

/** Decodes the six uint256 words returned by Pool.getUserAccountData. */
export function decodeUserAccountData(hex: string): AccountData {
  const bytes = hexToBytes(hex);
  if (bytes.length !== 6 * 32) {
    throw new DecodeError(`getUserAccountData returned ${bytes.length} bytes; expected 192`);
  }
  return {
    totalCollateralBase: readWord(bytes, 0),
    totalDebtBase: readWord(bytes, 32),
    availableBorrowsBase: readWord(bytes, 64),
    currentLiquidationThreshold: readWord(bytes, 96),
    ltv: readWord(bytes, 128),
    healthFactor: readWord(bytes, 160),
  };
}

interface RpcEnvelope {
  readonly result: unknown;
  readonly error: { readonly message: string } | undefined;
}

function parseRpcEnvelope(value: unknown): RpcEnvelope {
  if (typeof value !== "object" || value === null) throw new UpstreamError("RPC answer is not a JSON object");
  const record = value as Record<string, unknown>;
  const errorRaw = record.error;
  let error: RpcEnvelope["error"];
  if (typeof errorRaw === "object" && errorRaw !== null) {
    const message = (errorRaw as Record<string, unknown>).message;
    error = { message: typeof message === "string" ? message : "unknown RPC error" };
  }
  return { result: record.result, error };
}

async function rpcCall(host: string, method: string, params: readonly unknown[]): Promise<string> {
  let response: Response;
  try {
    response = await fetch(host, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch (error) {
    throw new UpstreamError(`${host} ${method} request failed: ${error instanceof Error ? error.message : "unknown fetch error"}`);
  }
  if (!response.ok) {
    throw new UpstreamError(`${host} ${method} answered HTTP ${response.status}`);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new UpstreamError(`${host} ${method} answered non-JSON`);
  }
  const envelope = parseRpcEnvelope(payload);
  if (envelope.error !== undefined) {
    throw new UpstreamError(`${host} ${method} RPC error: ${envelope.error.message}`);
  }
  if (typeof envelope.result !== "string" || !HEX_RE.test(envelope.result)) {
    throw new UpstreamError(`${host} ${method} returned no hex result`);
  }
  return envelope.result;
}

/**
 * Reads every address live at one pinned Ethereum block through Multicall3.
 * Tries each host in order and fails closed if every host fails.
 */
export async function readWatchlistLive(
  config: Config,
  addresses: readonly string[],
): Promise<LiveRead> {
  if (addresses.length === 0) throw new UpstreamError("watchlist is empty");
  if (addresses.length > MAX_MULTICALL_ACCOUNTS) {
    throw new UpstreamError(`watchlist has ${addresses.length} accounts, above the ${MAX_MULTICALL_ACCOUNTS} multicall cap`);
  }
  const callData = encodeAggregate3(
    addresses.map((address) => ({
      target: CHAIN.pool,
      allowFailure: true,
      callData: encodeGetUserAccountData(address),
    })),
  );
  const failures: string[] = [];
  for (const host of config.rpcHosts) {
    try {
      const blockHex = await rpcCall(host, "eth_blockNumber", []);
      const block = BigInt(blockHex);
      if (block <= 0n) throw new UpstreamError(`${host} returned block ${block.toString()}`);
      const resultHex = await rpcCall(host, "eth_call", [{ to: CHAIN.multicall3, data: callData }, blockHex]);
      const results = decodeAggregate3(resultHex);
      if (results.length !== addresses.length) {
        throw new UpstreamError(`${host} returned ${results.length} results for ${addresses.length} accounts`);
      }
      const decoded: AccountData[] = [];
      for (let i = 0; i < results.length; i += 1) {
        const result = results[i];
        if (result === undefined) throw new UpstreamError(`${host} result ${i} is missing`);
        if (!result.success) {
          throw new UpstreamError(`${host} getUserAccountData failed for ${addresses[i] ?? "unknown address"}`);
        }
        try {
          decoded.push(decodeUserAccountData(result.returnData));
        } catch (error) {
          throw new UpstreamError(
            `${host} decode failed for ${addresses[i] ?? "unknown address"}: ${error instanceof Error ? error.message : "unknown decode error"}`,
          );
        }
      }
      return { block, rpcHost: host, results: decoded };
    } catch (error) {
      failures.push(error instanceof Error ? error.message : "unknown host failure");
    }
  }
  throw new UpstreamError(`All RPC hosts failed, so no data is returned. ${failures.join(" | ")}`);
}

function accountDataToView(address: string, data: AccountData): AccountView {
  const hasDebt = data.totalDebtBase > 0n;
  if (!hasDebt) throw new RangeError("zero-debt account has no health factor to show");
  return {
    address,
    healthFactor: formatUnits(data.healthFactor, HEALTH_DECIMALS),
    healthFactorRaw: data.healthFactor.toString(),
    totalDebtUsd: formatUnits(data.totalDebtBase, USD_DECIMALS),
    totalCollateralUsd: formatUnits(data.totalCollateralBase, USD_DECIMALS),
    liquidationThresholdBps: Number(data.currentLiquidationThreshold),
    liquidationBonusBps: NOMINAL_LIQUIDATION_BONUS_BPS,
    bonusUsd: formatUnits(data.totalDebtBase * NOMINAL_BONUS_NUMERATOR, BONUS_SCALE_DECIMALS),
    belowOne: data.healthFactor < HF_ONE,
    hot: data.healthFactor <= HF_HOT,
  };
}

export function compareByHealth(a: AccountView, b: AccountView): number {
  const ah = BigInt(a.healthFactorRaw);
  const bh = BigInt(b.healthFactorRaw);
  if (ah < bh) return -1;
  if (ah > bh) return 1;
  return a.address.toLowerCase() < b.address.toLowerCase() ? -1 : a.address.toLowerCase() > b.address.toLowerCase() ? 1 : 0;
}

export function buildFeed(
  source: FeedSource,
  watchlist: readonly string[],
  live: LiveRead,
  now: Date,
  readAtCalifornia: string,
): HealthFeed {
  if (live.results.length !== watchlist.length) {
    throw new RangeError("live result count does not match the watchlist");
  }
  const accounts: AccountView[] = [];
  const zeroDebtAddresses: string[] = [];
  let belowOne = 0;
  let hot = 0;
  for (let i = 0; i < live.results.length; i += 1) {
    const address = watchlist[i];
    const data = live.results[i];
    if (address === undefined || data === undefined) throw new RangeError(`missing account at index ${i}`);
    if (data.totalDebtBase === 0n) {
      zeroDebtAddresses.push(address);
      continue;
    }
    const view = accountDataToView(address, data);
    if (view.belowOne) belowOne += 1;
    if (view.hot) hot += 1;
    accounts.push(view);
  }
  accounts.sort(compareByHealth);
  zeroDebtAddresses.sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  return {
    schema: "aave-health-feed/v1",
    source,
    block: live.block.toString(),
    rpcHost: live.rpcHost,
    readAt: now.toISOString(),
    readAtCalifornia,
    counts: {
      watchlistSize: watchlist.length,
      withDebt: accounts.length,
      zeroDebt: zeroDebtAddresses.length,
      belowOne,
      hot,
      failed: 0,
    },
    accounts,
    zeroDebtAddresses,
  };
}
