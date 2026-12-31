// PURPOSE: Test file that checks errors route.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ERRORS_PATH, errorsRoute, errorsSince } from '../deploy/relay/errors-route.js';
import { ERROR_LOG_TABLE, FALLBACK_ERROR_TABLE } from '../src/error-log.mjs';

const TOKEN = 'relay-test-token';
const SINCE = '2026-12-22T01:00:00Z';
const BASE_ENV = {
  RELAY_TOKEN: TOKEN,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SECRET_KEY: 'service-key',
  SUPABASE_SERVICE_ROLE_KEY: 'fallback-key',
};

function getRequest(query = `?since=${encodeURIComponent(SINCE)}`, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) {
  return new Request(`https://relay.example${ERRORS_PATH}${query}`, { method: 'GET', headers });
}

const noFetch = async (): Promise<{ status: number; text: () => Promise<string> }> => {
  throw new Error('must not fetch');
};

async function bodyOf<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe('relay errors route', () => {
  it('answers 401 without a bearer token and 405 for POST', async () => {
    const noToken = await errorsRoute(getRequest(undefined, {}), BASE_ENV, { fetch: noFetch });
    assert.equal(noToken.status, 401);
    assert.equal((await bodyOf<{ error: string }>(noToken)).error, 'bad or missing token');
    const wrong = await errorsRoute(getRequest(undefined, { authorization: 'Bearer nope' }), BASE_ENV, { fetch: noFetch });
    assert.equal(wrong.status, 401);
    const post = await errorsRoute(new Request(`https://relay.example${ERRORS_PATH}`, { method: 'POST' }), BASE_ENV);
    assert.equal(post.status, 405);
  });

  it('returns 400 for a missing or invalid since timestamp', async () => {
    const missing = await errorsRoute(getRequest(''), BASE_ENV);
    assert.equal(missing.status, 400);
    const bad = await errorsRoute(getRequest('?since=yesterday'), BASE_ENV);
    assert.equal(bad.status, 400);
    assert.match((await bodyOf<{ error: string }>(bad)).error, /ISO timestamp/);
  });

  it('returns new errors from public.error_log newest first since the timestamp', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push(url);
      assert.equal(init.method, 'GET');
      assert.equal((init.headers as Record<string, string>).authorization, 'Bearer service-key');
      return { status: 200, text: async () => JSON.stringify([{ id: 1, severity: 'error', subject: 'down' }]) };
    };
    const res = await errorsRoute(getRequest(), BASE_ENV, { fetch: fetchImpl });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; table: string; count: number; errors: Array<{ subject: string }> };
    assert.equal(body.ok, true);
    assert.equal(body.table, ERROR_LOG_TABLE);
    assert.equal(body.count, 1);
    assert.equal(body.errors[0]?.subject, 'down');
    assert.match(calls[0] ?? '', /\/rest\/v1\/error_log\?/);
    assert.match(calls[0] ?? '', /order=ts\.desc/);
    assert.match(calls[0] ?? '', /ts=gt\.2026-12-22T01%3A00%3A00\.000Z/);
  });

  it('falls back to cell_log only when error_log does not exist', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      if (url.includes('/error_log')) return { status: 404, text: async () => '{"code":"PGRST205","message":"Could not find the table"}' };
      return { status: 200, text: async () => JSON.stringify([{ id: 2, subject: 'cell row' }]) };
    };
    const body = (await (await errorsRoute(getRequest(), BASE_ENV, { fetch: fetchImpl })).json()) as { table: string; errors: Array<{ subject: string }> };
    assert.equal(body.table, FALLBACK_ERROR_TABLE);
    assert.equal(body.errors[0]?.subject, 'cell row');
    assert.equal(calls.length, 2);

    const failed = await errorsRoute(getRequest(), BASE_ENV, {
      fetch: async () => ({ status: 503, text: async () => 'down' }),
    });
    assert.equal(failed.status, 502);
    assert.match(((await failed.json()) as { error: string }).error, /http 503/);
  });

  it('reports missing relay env config without leaking a key', async () => {
    const noUrl = await errorsRoute(getRequest(), { ...BASE_ENV, SUPABASE_URL: '' });
    assert.equal(noUrl.status, 500);
    const noKey = await errorsRoute(getRequest(), {
      RELAY_TOKEN: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
    });
    assert.equal(noKey.status, 500);
    assert.match(((await noKey.json()) as { error: string }).error, /no Supabase key/);
    const noTokenEnv = await errorsRoute(getRequest(), { ...BASE_ENV, RELAY_TOKEN: '' });
    assert.equal(noTokenEnv.status, 401);
  });

  it('refuses a non-array response and redacts the key', async () => {
    const notArray = await errorsSince(
      { url: 'https://example.supabase.co', key: 'service-key', since: SINCE },
      async () => ({ status: 200, text: async () => '{"error":"service-key"}' }),
    );
    assert.equal(notArray.ok, false);
    if (!notArray.ok) assert.match(notArray.error, /not an array/);
    const echoed = await errorsSince(
      { url: 'https://example.supabase.co', key: 'service-key', since: SINCE },
      async () => ({ status: 401, text: async () => 'bad key service-key' }),
    );
    assert.equal(echoed.ok, false);
    if (!echoed.ok) assert.equal(echoed.error.includes('service-key'), false);
  });

  it('uses RELAY_TOKEN, not the older relay keeper token name, and answers 401 with the wrong name', async () => {
    const oldNameEnv = {
      RELAY_KEEPER_TOKEN: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'service-key',
    };
    const oldName = await errorsRoute(getRequest(), oldNameEnv, { fetch: noFetch });
    assert.equal(oldName.status, 401);
    const right = await errorsRoute(getRequest(), {
      RELAY_TOKEN: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'service-key',
    }, { fetch: async () => ({ status: 200, text: async () => '[]' }) });
    assert.equal(right.status, 200);
  });

  it('never answers 200 on a silent Supabase failure and sends no Supabase write', async () => {
    type Fetched = { status: number; text: () => Promise<string> };
    const silentCases: Array<{ label: string; fetch: () => Promise<Fetched>; step: RegExp }> = [
      {
        label: '2xx with an empty body',
        fetch: async () => ({ status: 200, text: async () => '' }),
        step: /read error_log failed: response is empty/,
      },
      {
        label: '2xx with a body read that throws',
        fetch: async () => ({
          status: 200,
          text: async () => {
            throw new Error('socket closed');
          },
        }),
        step: /read error_log failed: response body unreadable: socket closed/,
      },
    ];
    for (const item of silentCases) {
      const calls: Array<{ url: string; method: string }> = [];
      const res = await errorsRoute(getRequest(), BASE_ENV, {
        fetch: async (url, init) => {
          calls.push({ url, method: init.method ?? '' });
          return item.fetch();
        },
      });
      const body = await bodyOf<{ ok: boolean; error?: string; count?: number }>(res);
      assert.notEqual(res.status, 200, `${item.label} must not answer 200`);
      assert.ok(res.status >= 500 && res.status < 600, `${item.label} must answer 5xx`);
      assert.equal(body.ok, false, `${item.label} must not report ok`);
      assert.equal(body.count, undefined, `${item.label} must not report a count as zero`);
      assert.match(String(body.error), item.step, `${item.label} must name the failing step`);
      assert.equal(calls.every((call) => call.method === 'GET'), true, `${item.label} must send GET only`);
    }

    // A write request to this read-only route must never answer 200 and must
    // send no Supabase write, even with a silent write failure stub in place.
    const writes: string[] = [];
    const silentWriteFetch = async (url: string, init: RequestInit): Promise<Fetched> => {
      if (init.method !== 'GET') writes.push(init.method ?? '');
      if (url.includes('/error_log')) return { status: 200, text: async () => JSON.stringify([]) };
      return { status: 200, text: async () => '' };
    };
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await errorsRoute(
        new Request(`https://relay.example${ERRORS_PATH}`, {
          method,
          headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
          body: method === 'DELETE' ? undefined : JSON.stringify({ project: 'p' }),
        }),
        BASE_ENV,
        { fetch: silentWriteFetch },
      );
      const body = await bodyOf<{ ok: boolean }>(res);
      assert.notEqual(res.status, 200, `${method} must not answer 200`);
      assert.equal(body.ok, false, `${method} must not report ok`);
    }
    assert.equal(writes.length, 0, 'the route must never send a Supabase write');

    const good = await errorsRoute(getRequest(), BASE_ENV, { fetch: silentWriteFetch });
    assert.equal(good.status, 200);
    assert.equal(writes.length, 0);
  });

  it('names the failing step in the text of every 5xx answer', async () => {
    type Fetched = { status: number; text: () => Promise<string> };
    const failing: Array<{ label: string; env?: Record<string, string>; fetch?: () => Promise<Fetched>; step: RegExp }> = [
      { label: 'missing SUPABASE_URL', env: { RELAY_TOKEN: TOKEN }, step: /SUPABASE_URL is not set or is not https/ },
      {
        label: 'missing Supabase key',
        env: { RELAY_TOKEN: TOKEN, SUPABASE_URL: 'https://example.supabase.co' },
        step: /no Supabase key in the relay env/,
      },
      { label: 'http 503 from Supabase', fetch: async () => ({ status: 503, text: async () => 'down' }), step: /read error_log failed: http 503: down/ },
      {
        label: 'unreachable Supabase',
        fetch: async () => {
          throw new Error('connection refused');
        },
        step: /read error_log failed: unreachable: connection refused/,
      },
      { label: 'non-JSON body', fetch: async () => ({ status: 200, text: async () => 'not json' }), step: /read error_log failed: response is not JSON/ },
      { label: 'non-array body', fetch: async () => ({ status: 200, text: async () => '{"rows":1}' }), step: /read error_log failed: response is not an array/ },
    ];
    for (const item of failing) {
      const options = item.fetch === undefined ? {} : { fetch: item.fetch };
      const res = await errorsRoute(getRequest(), item.env ?? BASE_ENV, options);
      assert.ok(res.status >= 500 && res.status < 600, `${item.label} must answer 5xx, got ${res.status}`);
      const body = await bodyOf<{ ok: boolean; error: string }>(res);
      assert.equal(body.ok, false, `${item.label} must not report ok`);
      assert.match(body.error, item.step, `${item.label} 5xx text must name the failing step`);
      assert.equal(body.error.includes('service-key'), false, `${item.label} must not echo the key`);
      assert.equal(body.error.includes(TOKEN), false, `${item.label} must not echo the token`);
    }
  });

  it('documents the m262 live relay faults with source and California read time', () => {
    const doc = readFileSync('docs/ERROR-LADDERS.md', 'utf8');
    assert.match(doc, /m262 live relay faults and fixes/);
    assert.match(doc, /order=ts\.desc/);
    assert.match(doc, /RELAY_TOKEN/);
    assert.match(doc, /CLOUDFLARE_API_TOKEN/);
    assert.match(doc, /2026-12-21 19:03:49 PST/);
  });
});
