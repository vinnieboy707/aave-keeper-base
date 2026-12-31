// PURPOSE: Helpers module or file in aave-keeper-base.
import type { KvNamespace, Storage, WatchSnapshot } from '../src/types.js';

export class FakeKv implements KvNamespace {
  readonly map = new Map<string, string>();
  putCalls = 0;
  getCalls = 0;
  failGet: Error | null = null;
  failPut: Error | null = null;

  async get(key: string, type?: 'text' | 'json'): Promise<unknown> {
    this.getCalls += 1;
    if (this.failGet) throw this.failGet;
    const value = this.map.get(key);
    if (value === undefined) return null;
    if (type === 'json') return JSON.parse(value) as unknown;
    return value;
  }

  async put(key: string, value: string): Promise<void> {
    this.putCalls += 1;
    if (this.failPut) throw this.failPut;
    this.map.set(key, value);
  }
}

export class MemoryStorage implements Storage {
  private readonly map = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    return this.map.has(key) ? (structuredClone(this.map.get(key)) as T) : undefined;
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }

  size(): number {
    return this.map.size;
  }
}

export interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export function fakeFetch(handler: (call: FetchCall) => Response | Promise<Response>): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers) {
      const h = init.headers as Record<string, string>;
      for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = String(v);
    }
    const call: FetchCall = { url, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? init.body : undefined };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function snapshot(
  readAt: string,
  accounts: Array<{ address: string; health: number; debtUsd?: number; bonusBps?: number; gasUsd?: number; flipCostUsd?: number; watched?: boolean }>,
  extra: Partial<WatchSnapshot> = {},
): WatchSnapshot {
  return {
    source: 'test-watch',
    readAt,
    accounts,
    keeperFunded: true,
    watching: true,
    ...extra,
  };
}

export const ADDR = '0x00000000000000000000000000000000000000a1';
export const ADDR2 = '0x00000000000000000000000000000000000000b2';
