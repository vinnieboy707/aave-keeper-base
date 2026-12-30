export const CHAIN = {
  name: "ethereum",
  chainId: 1,
  pool: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
} as const;

/** keccak256("getUserAccountData(address)")[0:4] */
export const SELECTOR_GET_USER_ACCOUNT_DATA = "0xbf92857c";
/** keccak256("aggregate3((address,bool,bytes)[])")[0:4] */
export const SELECTOR_AGGREGATE3 = "0x82ad56cb";

export const HEALTH_DECIMALS = 18;
export const USD_DECIMALS = 8;
export const BONUS_SCALE_DECIMALS = 10;
export const HF_ONE = 10n ** 18n;
/** The watch marks an account "hot" at health factor 1.02 or lower. */
export const HF_HOT = 1_020_000_000_000_000_000n;
/** Nominal 5% liquidation bonus used by the watch (debt * 0.05). */
export const NOMINAL_LIQUIDATION_BONUS_BPS = 10_500;
export const NOMINAL_BONUS_NUMERATOR = 5n;

/** Kept in step with the watch config (config/scout-targets.json, read 2026-12-25). */
export const DEFAULT_RPC_HOSTS = [
  "https://ethereum-rpc.publicnode.com",
  "https://mainnet.gateway.tenderly.co",
  "https://eth.drpc.org",
] as const;

export const DEFAULT_GLOBAL_DAILY_CAP = 100_000;
export const DEFAULT_FREE_DAILY_LIMIT = 100;
export const DEFAULT_PAID_DAILY_LIMIT = 10_000;
export const DEFAULT_CACHE_TTL_SECONDS = 12;
export const RPC_TIMEOUT_MS = 7_000;
export const MAX_MULTICALL_ACCOUNTS = 500;

export interface Config {
  readonly globalDailyCap: number;
  readonly freeDailyLimit: number;
  readonly paidDailyLimit: number;
  readonly rpcHosts: readonly string[];
  readonly cacheTtlSeconds: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function readPositiveInt(raw: string | undefined, fallback: number, name: string, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) throw new ConfigError(`${name} must be a whole number, got "${raw}"`);
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new ConfigError(`${name} must be between 1 and ${max}, got ${raw}`);
  }
  return value;
}

function readRpcHosts(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim() === "") return DEFAULT_RPC_HOSTS;
  const hosts = raw
    .split(",")
    .map((host) => host.trim())
    .filter((host) => host !== "");
  if (hosts.length === 0) throw new ConfigError("RPC_HOSTS is empty");
  for (const host of hosts) {
    let parsed: URL;
    try {
      parsed = new URL(host);
    } catch {
      throw new ConfigError(`RPC_HOSTS entry is not a URL: "${host}"`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new ConfigError(`RPC_HOSTS entry must be http or https: "${host}"`);
    }
  }
  return hosts;
}

export interface ConfigInput {
  readonly GLOBAL_DAILY_CAP?: string;
  readonly FREE_DAILY_LIMIT?: string;
  readonly PAID_DAILY_LIMIT?: string;
  readonly CACHE_TTL_SECONDS?: string;
  readonly RPC_HOSTS?: string;
}

export function readConfig(env: ConfigInput): Config {
  const globalDailyCap = readPositiveInt(
    env.GLOBAL_DAILY_CAP,
    DEFAULT_GLOBAL_DAILY_CAP,
    "GLOBAL_DAILY_CAP",
    1_000_000,
  );
  const freeDailyLimit = readPositiveInt(
    env.FREE_DAILY_LIMIT,
    DEFAULT_FREE_DAILY_LIMIT,
    "FREE_DAILY_LIMIT",
    globalDailyCap,
  );
  const paidDailyLimit = readPositiveInt(
    env.PAID_DAILY_LIMIT,
    DEFAULT_PAID_DAILY_LIMIT,
    "PAID_DAILY_LIMIT",
    globalDailyCap,
  );
  const cacheTtlSeconds = readPositiveInt(
    env.CACHE_TTL_SECONDS,
    DEFAULT_CACHE_TTL_SECONDS,
    "CACHE_TTL_SECONDS",
    3600,
  );
  return {
    globalDailyCap,
    freeDailyLimit,
    paidDailyLimit,
    cacheTtlSeconds,
    rpcHosts: readRpcHosts(env.RPC_HOSTS),
  };
}
