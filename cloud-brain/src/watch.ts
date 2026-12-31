// PURPOSE: Watch snapshot reader and read-only money status reader.
/**
 * Watch snapshot reader and read-only money status reader.
 *
 * Sources:
 *  - WATCH_SOURCE_URL: a JSON snapshot endpoint (e.g. the honeycomb relay watch read).
 *  - WATCH_ACCOUNTS + ETH_RPC_URL: read health factor on chain from Aave V3
 *    getUserAccountData on Ethereum mainnet.
 * A missing source or any failed call is FAILED. It is never an empty list or 0.
 */
import { BrainRefusal, createSupabaseMemory, supabaseKey } from './memory.js';
import { hostOnly, redactText, type SecretSource } from './redact.js';
import type { Env, MoneyStatus, ReadResult, WatchAccount, WatchSnapshot } from './types.js';

/** Aave V3 Pool on Ethereum mainnet. */
export const AAVE_V3_POOL_MAINNET = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fa4E2';
/** getUserAccountData(address) */
export const GET_USER_ACCOUNT_DATA = '0xbf92857c';
export const DEFAULT_ETH_RPC = 'https://ethereum-rpc.publicnode.com';
export const DEFAULT_GAS_USD = 2;
export const DEFAULT_FLIP_USD = 1;
export const DEFAULT_BONUS_BPS = 10500;
export const WATCH_TABLE_LIMIT = 25;

function num(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new BrainRefusal(500, 'BAD_ENV_NUMBER', `REFUSED: ${name} must be a number, got "${value}".`);
  return n;
}

export function shadowDefaults(env: Env): { gasUsd: number; flipCostUsd: number; bonusBps: number } {
  return {
    gasUsd: num(env.SHADOW_GAS_USD, DEFAULT_GAS_USD, 'SHADOW_GAS_USD'),
    flipCostUsd: num(env.SHADOW_FLIP_USD, DEFAULT_FLIP_USD, 'SHADOW_FLIP_USD'),
    bonusBps: num(env.SHADOW_BONUS_BPS, DEFAULT_BONUS_BPS, 'SHADOW_BONUS_BPS'),
  };
}

function parseAccount(raw: unknown, source: string, readAt: string, env?: SecretSource): WatchAccount | string {
  if (typeof raw !== 'object' || raw === null) return 'account entry is not an object';
  const a = raw as Record<string, unknown>;
  if (typeof a.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(a.address)) return redactText(`invalid address ${String(a.address)}`, env);
  const health = Number(a.health);
  if (!Number.isFinite(health)) return redactText(`invalid health for ${a.address}`, env);
  const account: WatchAccount = {
    address: a.address,
    health,
    source: typeof a.source === 'string' ? redactText(a.source, env) : source,
    readAt: typeof a.readAt === 'string' ? redactText(a.readAt, env) : readAt,
  };
  if (a.debtUsd !== undefined) {
    const d = Number(a.debtUsd);
    if (!Number.isFinite(d)) return `invalid debtUsd for ${a.address}`;
    account.debtUsd = d;
  }
  if (a.bonusBps !== undefined) account.bonusBps = Number(a.bonusBps);
  if (a.gasUsd !== undefined) account.gasUsd = Number(a.gasUsd);
  if (a.flipCostUsd !== undefined) account.flipCostUsd = Number(a.flipCostUsd);
  if (typeof a.watched === 'boolean') account.watched = a.watched;
  return account;
}

export function normalizeSnapshot(
  raw: unknown,
  fallbackSource: string,
  now: () => Date = () => new Date(),
  env?: SecretSource,
): ReadResult<WatchSnapshot> {
  const readAt = now().toISOString();
  const safeFallback = redactText(fallbackSource, env);
  const obj = Array.isArray(raw) ? { accounts: raw } : raw;
  if (typeof obj !== 'object' || obj === null) {
    return { ok: false, status: 'FAILED', error: 'FAILED: watch snapshot is not an object', source: safeFallback, readAt };
  }
  const body = obj as Record<string, unknown>;
  const source = typeof body.source === 'string' && body.source ? redactText(body.source, env) : safeFallback;
  const snapReadAt = typeof body.readAt === 'string' && body.readAt ? redactText(body.readAt, env) : readAt;
  if (!Array.isArray(body.accounts)) {
    return { ok: false, status: 'FAILED', error: 'FAILED: watch snapshot has no accounts array', source, readAt };
  }
  const accounts: WatchAccount[] = [];
  for (const entry of body.accounts) {
    const parsed = parseAccount(entry, source, snapReadAt, env);
    if (typeof parsed === 'string') {
      return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${parsed}`, env), source, readAt };
    }
    accounts.push(parsed);
  }
  if (accounts.length === 0) {
    return { ok: false, status: 'FAILED', error: 'FAILED: watch snapshot returned 0 accounts; an empty watch read is treated as FAILED, never zero', source, readAt };
  }
  return {
    ok: true,
    data: {
      source,
      readAt: snapReadAt,
      accounts,
      keeperFunded: typeof body.keeperFunded === 'boolean' ? body.keeperFunded : null,
      watching: typeof body.watching === 'boolean' ? body.watching : null,
    },
    source,
    readAt,
  };
}

interface RpcResult {
  id: number;
  result?: string;
  error?: { code: number; message: string };
}

function decodeAccountData(address: string, hex: string, source: string, readAt: string, defaults: { gasUsd: number; flipCostUsd: number; bonusBps: number }): WatchAccount | string {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length < 64 * 6) return `short getUserAccountData response for ${address}`;
  const word = (i: number) => BigInt(`0x${clean.slice(i * 64, (i + 1) * 64)}`);
  const totalDebtBase = word(1);
  const healthFactor = word(5);
  const health = Number(healthFactor) / 1e18;
  const debtUsd = Number(totalDebtBase) / 1e8;
  if (!Number.isFinite(health) || !Number.isFinite(debtUsd)) return `unreadable numbers for ${address}`;
  return {
    address,
    health,
    debtUsd,
    bonusBps: defaults.bonusBps,
    gasUsd: defaults.gasUsd,
    flipCostUsd: defaults.flipCostUsd,
    source,
    readAt,
  };
}

export async function readWatchSnapshot(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<ReadResult<WatchSnapshot>> {
  const readAt = now().toISOString();
  const defaults = shadowDefaults(env);

  if (env.WATCH_SOURCE_URL && env.WATCH_SOURCE_URL.trim() !== '') {
    const url = env.WATCH_SOURCE_URL.trim();
    const source = `watch_url:${hostOnly(url, env)}`;
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        return { ok: false, status: 'FAILED', error: `FAILED: watch snapshot HTTP ${res.status}`, source, readAt };
      }
      const json = (await res.json()) as unknown;
      return normalizeSnapshot(json, source, now, env);
    } catch (err) {
      return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, env), source, readAt };
    }
  }

  if (!env.WATCH_ACCOUNTS || env.WATCH_ACCOUNTS.trim() === '') {
    return {
      ok: false,
      status: 'FAILED',
      error: 'FAILED: neither WATCH_ACCOUNTS nor WATCH_SOURCE_URL is configured; no watch read was made (not zero accounts).',
      source: 'config',
      readAt,
    };
  }

  let addresses: string[];
  try {
    const parsed = JSON.parse(env.WATCH_ACCOUNTS) as unknown;
    addresses = Array.isArray(parsed)
      ? parsed.map((x) => (typeof x === 'string' ? x : (x as { address?: string })?.address ?? ''))
      : [];
  } catch {
    addresses = env.WATCH_ACCOUNTS.split(/[\s,]+/).filter(Boolean);
  }
  if (addresses.length === 0 || addresses.some((a) => !/^0x[0-9a-fA-F]{40}$/.test(a))) {
    return { ok: false, status: 'FAILED', error: 'FAILED: WATCH_ACCOUNTS contains an invalid or empty address list', source: 'config', readAt };
  }

  const rpc = (env.ETH_RPC_URL ?? DEFAULT_ETH_RPC).trim();
  const source = `aave_v3_mainnet:${hostOnly(rpc, env)}`;
  const body = addresses.map((address, i) => ({
    jsonrpc: '2.0',
    id: i,
    method: 'eth_call',
    params: [{ to: AAVE_V3_POOL_MAINNET, data: `${GET_USER_ACCOUNT_DATA}${address.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest'],
  }));

  try {
    const res = await fetchImpl(rpc, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { ok: false, status: 'FAILED', error: `FAILED: ETH RPC HTTP ${res.status}`, source, readAt };
    }
    const json = (await res.json()) as RpcResult[] | RpcResult;
    const results = Array.isArray(json) ? json : [json];
    const byId = new Map(results.map((r) => [r.id, r]));
    const accounts: WatchAccount[] = [];
    for (let i = 0; i < addresses.length; i += 1) {
      const entry = byId.get(i);
      if (!entry || entry.error || typeof entry.result !== 'string') {
        return {
          ok: false,
          status: 'FAILED',
          error: `FAILED: eth_call failed for ${addresses[i]}: ${redactText(entry?.error?.message ?? 'no result', env)}`,
          source,
          readAt,
        };
      }
      const decoded = decodeAccountData(addresses[i], entry.result, source, readAt, defaults);
      if (typeof decoded === 'string') {
        return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${decoded}`, env), source, readAt };
      }
      accounts.push(decoded);
    }
    return {
      ok: true,
      data: { source, readAt, accounts, keeperFunded: null, watching: null },
      source,
      readAt,
    };
  } catch (err) {
    return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, env), source, readAt };
  }
}

/** Read-only look at the four money tables. Never writes them. */
export async function readMoneyStatus(
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<MoneyStatus> {
  const readAt = now().toISOString();
  const client = createSupabaseMemory(env, { fetchImpl });
  const key = supabaseKey(env);
  const read = async (table: string): Promise<ReadResult<unknown>> => {
    if (!key) {
      return {
        ok: false,
        status: 'FAILED',
        error: 'REFUSED: SUPABASE_SERVICE_ROLE_KEY is not configured. Accepted names: SUPABASE_SECRET_KEY, SERVICE_ROLE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SERVICE_KEY, SUPABASE_KEY; money tables were not read.',
        source: `supabase:${table}`,
        readAt,
      };
    }
    const r = await client.readTable(table, WATCH_TABLE_LIMIT);
    if (!r.ok) return { ok: false, status: 'FAILED', error: r.error, source: `supabase:${table}`, readAt };
    return { ok: true, data: r.rows, source: `supabase:${table}`, readAt };
  };
  return {
    queue: await read('queue_rows'),
    intents: await read('chain_trade_intents'),
    fees: await read('fee_ledger'),
    council: await read('council_proposals'),
  };
}
