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

  it('uses RELAY_TOKEN, refuses a different env name, and keeps /keeper on KEEPER_TOKEN', async () => {
    const wrongEnv = {
      WRONG_RELAY_SECRET: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'service-key',
    };
    const wrong = await errorsRoute(getRequest(), wrongEnv, { fetch: noFetch });
    assert.equal(wrong.status, 401);
    const keeperEnv = {
      KEEPER_TOKEN: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'service-key',
    };
    const keeperOnly = await errorsRoute(getRequest(), keeperEnv, { fetch: noFetch });
    assert.equal(keeperOnly.status, 401);
    const right = await errorsRoute(getRequest(), {
      RELAY_TOKEN: TOKEN,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'service-key',
    }, { fetch: async () => ({ status: 200, text: async () => '[]' }) });
    assert.equal(right.status, 200);
  });

  it('documents the m262 live relay faults with source and California read time', () => {
    const doc = readFileSync('docs/ERROR-LADDERS.md', 'utf8');
    assert.match(doc, /m262 live relay faults and fixes/);
    assert.match(doc, /order=ts\.desc/);
    assert.match(doc, /RELAY_TOKEN/);
    assert.match(doc, /CLOUDFLARE_API_TOKEN/);
    assert.match(doc, /2026-12-21 19:03:49 PST/);
  });

  it('confirms no aave sender posts to /errors and the keeper relay sender fails loudly', () => {
    const sources = ['src/webhook.ts', 'src/error-log.mjs', 'src/keeper.ts', 'src/index.ts'];
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      assert.equal(/['"`][^'"`]*\/errors\b/.test(text), false, `${file} must not call the read-only relay /errors route`);
    }
    const webhook = readFileSync('src/webhook.ts', 'utf8');
    assert.match(webhook, /env\.KEEPER_WEBHOOK_URL/);
    assert.match(webhook, /env\.KEEPER_WEBHOOK_TOKEN/);
    assert.match(webhook, /authorization: `Bearer \$\{config\.token\}`/);
    assert.match(webhook, /must be set together; refusing to run with a half-configured webhook/);
    assert.match(webhook, /webhook not configured: .*set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN/);
    assert.match(webhook, /refuse\('unconfigured'/);
    const errorLog = readFileSync('src/error-log.mjs', 'utf8');
    assert.match(errorLog, /export async function writeError/);
    assert.match(errorLog, /rest\/v1\/\$\{table\}/);
  });

  it('documents the m268 sender check with source and California read time', () => {
    const doc = readFileSync('docs/ERROR-LADDERS.md', 'utf8');
    assert.match(doc, /m268: no sender in aave-keeper-base posts to `GET \/errors`/);
    assert.match(doc, /KEEPER_WEBHOOK_URL/);
    assert.match(doc, /KEEPER_WEBHOOK_TOKEN/);
    assert.match(doc, /2026-12-22 01:05 PST/);
    assert.match(doc, /src\/webhook\.ts/);
  });

  it('documents the m256 token split with source and California read time', () => {
    const doc = readFileSync('docs/CLOUDFLARE.md', 'utf8');
    assert.match(doc, /Token split \(m256\)/);
    assert.match(doc, /KEEPER_TOKEN/);
    assert.match(doc, /RELAY_TOKEN/);
    assert.match(doc, /dd2004f1/);
    assert.match(doc, /2026-12-21 15:17 PT/);
    const ladders = readFileSync('docs/ERROR-LADDERS.md', 'utf8');
    assert.match(ladders, /dd2004f1/);
    assert.match(ladders, /2026-12-21 15:17 PT/);
  });
});
