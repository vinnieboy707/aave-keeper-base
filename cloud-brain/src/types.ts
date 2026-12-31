// PURPOSE: Shared types for the Honeycomb Cloud Brain.
/**
 * Shared types for the Honeycomb Cloud Brain.
 *
 * Every read carries its source and read time. A failed read is FAILED and
 * never a zero or an empty list.
 */

export interface Env {
  /** Cloudflare Durable Object namespace bound as BRAIN. */
  BRAIN?: BrainNamespace;
  /** Bearer token for /mcp. Worker secret. */
  BRAIN_TOKEN?: string;
  /** Gemini API key for the rate-limit fallback writer (second provider). Worker secret. */
  GEMINI_API_KEY?: string;
  /** OpenRouter API key for the rate-limit fallback writer (tried first; live-tested 2026-12-23). Worker secret. */
  OPENROUTER_API_KEY?: string;
  /** CoinMarketCap API key for the read-only ETH/USD route. Worker secret. */
  COINMARKETCAP_API_KEY?: string;
  /** CryptoCompare (CoinDesk Data API) key for the read-only ETH/USD route. Worker secret. */
  CRYPTOCOMPARE_API_KEY?: string;
  /** 1inch Business API key (1 RPS on the free plan). Worker secret. */
  ONEINCH_API?: string;
  /** Uniswap Trading API key (6 RPS per key). Worker secret. */
  UNISWAP_API_KEY?: string;
  /** NodeCloud stat API credential. Worker secret. */
  NODECLOUD_STAT_API?: string;
  /** NodeCloud keys API credential. Worker secret. */
  NODECLOUD_KEYS_API?: string;
  /** NodeCore API credential. Worker secret. */
  NODECORE_API?: string;
  /** Arbitrum One dRPC HTTP URL with the key inside. Worker secret. */
  ARB_ONE_RPC?: string;
  /** Arbitrum One dRPC websocket URL with the key inside. */
  ARB_ONE_WSS?: string;
  /** Solana dRPC HTTP URL with the key inside. Worker secret. */
  SOL_RPC?: string;
  /** Solana dRPC websocket URL with the key inside. */
  SOL_WSS?: string;
  /** Etherscan V2 API key. Worker secret. */
  ETHERSCAN_API_KEY?: string;
  /** Cloudflare API token used by the checked deploy (project secret). */
  CLOUDFLARE_API_TOKEN?: string;
  /** Cloudflare account id used by the checked deploy (project secret). */
  CLOUDFLARE_ACC_ID?: string;
  /** Cloudflare R2 S3 access key id (project secret). */
  CLOUDFLARE_ACCESS_KEY_ID?: string;
  /** Cloudflare R2 S3 secret access key (project secret). */
  CLOUDFLARE_SECRET_ACCESS_KEY?: string;
  /** Cloudflare R2 S3 API endpoint (project secret). */
  CLOUDFLARE_S3_API_ENDPOINT?: string;
  /** Relay keeper bearer token (relay Worker secret). */
  RELAY_KEEPER_TOKEN?: string;
  /** Render API key (project secret). */
  RENDER_API_KEY?: string;
  /** GitHub token for repo reads and workflow dispatch. Worker secret. */
  GITHUB_TOKEN?: string;
  /** Supabase project URL. Defaults to cgahfflzotplqsanetbb. */
  SUPABASE_URL?: string;
  /** Public Supabase URL alias used by the root keeper. */
  NEXT_PUBLIC_SUPABASE_URL?: string;
  /** Supabase secret key alias. Worker secret. */
  SUPABASE_SECRET_KEY?: string;
  /** Supabase key with access to brain_memory only. Worker secret. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Supabase service key alias. Worker secret. */
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_KEY?: string;
  /** Supabase schema name used by the root keeper. */
  SUPABASE_KEEPER_SCHEMA?: string;
  /** Space-separated addresses for the mainnet watch, or a JSON snapshot URL. */
  WATCH_ACCOUNTS?: string;
  WATCH_SOURCE_URL?: string;
  ETH_RPC_URL?: string;
  /** Optional shadows inputs (USD) and overrides. */
  SHADOW_GAS_USD?: string;
  SHADOW_FLIP_USD?: string;
  SHADOW_BONUS_BPS?: string;
  NTFY_TOPIC?: string;
  NTFY_URL?: string;
  GITHUB_REPO?: string;
  /** Workers KV namespace bound as KEEPER_KV for keeper heartbeat and last state. */
  KEEPER_KV?: KvNamespace;
  /** Public relay base URL for the hourly relay check. Defaults to the live relay. */
  RELAY_URL?: string;
}

export interface KvNamespace {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

export interface BrainNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
}

export type ReadResult<T> =
  | { ok: true; data: T; source: string; readAt: string }
  | { ok: false; status: 'FAILED'; error: string; source: string; readAt: string };

export interface WatchAccount {
  address: string;
  health: number;
  debtUsd?: number;
  bonusBps?: number;
  gasUsd?: number;
  flipCostUsd?: number;
  /** True when the keeper is watching this account. */
  watched?: boolean;
  source?: string;
  readAt?: string;
}

export interface WatchSnapshot {
  source: string;
  readAt: string;
  accounts: WatchAccount[];
  /** False means the keeper has no gas funds; null/undefined means unknown. */
  keeperFunded?: boolean | null;
  /** False means the watch loop is not running; null/undefined means unknown. */
  watching?: boolean | null;
}

export interface Prediction {
  id: string;
  address: string;
  madeAt: string;
  healthAtPrediction: number;
  ratePerHour: number;
  /** Null when the account is not falling and no crossing is predicted. */
  predictedCrossAt: string | null;
  source: string;
  readAt: string;
  status: 'open' | 'hit' | 'missed' | 'void';
  actualCrossAt?: string | null;
  scoredAt?: string;
  errorMinutes?: number | null;
}

export interface ShadowEntry {
  id: string;
  address: string;
  crossedAt: string;
  health: number;
  debtUsd: number;
  bonusBps: number;
  gasUsd: number;
  flipCostUsd: number;
  netUsd: number;
  reason: 'unfunded' | 'unwatched' | 'unfunded+unwatched';
  source: string;
  readAt: string;
}

export interface FixRecord {
  id: string;
  at: string;
  repo: string;
  branch: string;
  commit: string;
  check: string;
  summary: string;
  source: string;
  readAt: string;
}

export interface RateLimitStatus {
  status: 'ok' | 'fallback' | 'refused';
  provider: string | null;
  message: string;
  source: string;
  readAt: string;
}

export interface BrainState {
  lastSnapshot: WatchSnapshot | null;
  lastSnapshotResult: ReadResult<WatchSnapshot> | null;
  predictions: Prediction[];
  shadow: ShadowEntry[];
  fixes: FixRecord[];
  rateLimit: RateLimitStatus;
  moneyStatus: MoneyStatus | null;
  lastTick: ReadResult<{ at: string; predictionsMade: number; scored: number; missed: number }> | null;
  memorySync: { ok: boolean; message: string; at: string };
}

export interface MoneyStatus {
  queue: ReadResult<unknown>;
  intents: ReadResult<unknown>;
  fees: ReadResult<unknown>;
  council: ReadResult<unknown>;
}

export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface MemoryRow {
  dedupe_key: string;
  kind: 'decision' | 'prediction' | 'outcome' | 'lesson';
  payload: unknown;
}

export function nowIso(now: () => Date = () => new Date()): string {
  return now().toISOString();
}
