// PURPOSE: Test file that checks oneinch.test for aave-keeper-base.
/**
 * Read-only 1inch client: quotes and spot prices on chains 1, 8453 and 42161.
 *
 * Every test is offline: fetch, clock and sleep are fakes. The tests pin the
 * exact env name ONEINCH_API, the 1 request per second pace, the Bearer header
 * (never a key in the URL), loud failures with no silent catch, and that a
 * missing or misspelt key refuses before any request is made.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  ONEINCH_API_KEY_NAME,
  ONEINCH_BASE_URL,
  ONEINCH_CHAINS,
  ONEINCH_MIN_INTERVAL_MS,
  OneInchError,
  createOneInchClient,
  oneInchConfigFromEnv,
} from '../src/oneinch.js';

const KEY = 'fake-oneinch-key-0123456789';
const SRC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const DST = '0x4200000000000000000000000000000000000006';

interface CapturedCall {
  url: string;
  method: string;
  authorization: string | null;
  accept: string | null;
  at: number;
}

function fakeFetch(answer: (url: URL, call: CapturedCall) => Promise<Response> | Response, at: () => number = () => 0): {
  calls: CapturedCall[];
  fetchImpl: typeof fetch;
} {
  const calls: CapturedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const call: CapturedCall = {
      url,
      method: init?.method ?? 'GET',
      authorization: headers.get('Authorization'),
      accept: headers.get('accept'),
      at: at(),
    };
    calls.push(call);
    return answer(new URL(url), call);
  };
  return { calls, fetchImpl };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void>; sleeps: number[] } {
  let time = 0;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    },
    sleeps,
  };
}

describe('env name and loud missing-key refusal', () => {
  it('uses the exact name ONEINCH_API and never reads another spelling', () => {
    assert.equal(ONEINCH_API_KEY_NAME, 'ONEINCH_API');
    assert.equal(oneInchConfigFromEnv({ ONEINCH_API: '  fake-key  ' }).apiKey, 'fake-key');

    for (const env of [
      {},
      { ONEINCH_API: '' },
      { ONEINCH_API: '   ' },
      { ONEINCH_API_KEY: 'fake-key' },
      { ONE_INCH_API: 'fake-key' },
      { '1INCH_API': 'fake-key' },
      { oneinch_api: 'fake-key' },
    ]) {
      assert.throws(
        () => oneInchConfigFromEnv(env as NodeJS.ProcessEnv),
        (error: unknown) =>
          error instanceof OneInchError &&
          error.code === 'missing_key' &&
          error.message.includes('ONEINCH_API'),
        `must refuse loudly for ${JSON.stringify(Object.keys(env))}`,
      );
    }
  });

  it('refuses a blank key in the constructor before any request', () => {
    const { calls, fetchImpl } = fakeFetch(() => json({}));
    assert.throws(
      () => createOneInchClient({ apiKey: '   ' }, { fetchImpl }),
      (error: unknown) => error instanceof OneInchError && error.code === 'missing_key',
    );
    assert.equal(calls.length, 0);
  });

  it('the repo files use the exact spelling ONEINCH_API and no drift name', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const files = [
      'scripts/import-secrets.mjs',
      '.env.example',
      'docs/ENV-NAMES-2026-12-21.md',
      'docs/KEYS.md',
    ];
    const text = new Map(files.map((file) => [file, readFileSync(`${root}${file}`, 'utf8')]));
    assert.ok(text.get('scripts/import-secrets.mjs')?.includes('ONEINCH_API: SECRETS_FILE,'), 'import mapping must carry ONEINCH_API');
    assert.ok(text.get('.env.example')?.includes('# ONEINCH_API='), '.env.example must document ONEINCH_API');
    assert.ok(text.get('docs/ENV-NAMES-2026-12-21.md')?.includes('| NONE | `ONEINCH_API` |'), 'env names table must carry ONEINCH_API');
    assert.ok(text.get('docs/KEYS.md')?.includes('`ONEINCH_API`'), 'KEYS.md must carry ONEINCH_API');
    for (const [file, body] of text) {
      for (const wrong of ['ONEINCH_API_KEY', 'ONE_INCH_API', '1INCH_API']) {
        assert.equal(body.includes(wrong), false, `${file} must not carry the drift name ${wrong}`);
      }
    }
  });
});

describe('chains and pacing', () => {
  it('accepts only chains 1, 8453 and 42161 and refuses others before any request', async () => {
    assert.deepEqual([...ONEINCH_CHAINS], [1, 8453, 42161]);
    const clock = fakeClock();
    const { calls, fetchImpl } = fakeFetch(() => json({ dstAmount: '1' }));
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl, now: clock.now, sleep: clock.sleep });
    for (const chainId of [10, 56, 137, 501, 0]) {
      await assert.rejects(
        client.quote({ chainId, src: SRC, dst: DST, amount: '1000' }),
        (error: unknown) => error instanceof OneInchError && error.code === 'unsupported_chain',
      );
    }
    assert.equal(calls.length, 0, 'an unsupported chain must not reach the network');
    for (const chainId of ONEINCH_CHAINS) {
      const result = await client.quote({ chainId, src: SRC, dst: DST, amount: '1000' });
      assert.equal(result.chainId, chainId);
    }
    assert.equal(calls.length, 3);
  });

  it('paces at the documented free limit of 1 request per second by default', async () => {
    assert.equal(ONEINCH_MIN_INTERVAL_MS, 1_000);
    const clock = fakeClock();
    const { calls, fetchImpl } = fakeFetch(
      (url) => (url.pathname.startsWith('/price/') ? json({ [SRC.toLowerCase()]: '1' }) : json({ dstAmount: '1' })),
      clock.now,
    );
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl, now: clock.now, sleep: clock.sleep });
    await client.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' });
    await client.quote({ chainId: 8453, src: SRC, dst: DST, amount: '1000' });
    await client.spotPrices({ chainId: 42161, tokens: [SRC] });
    assert.deepEqual(clock.sleeps, [1_000, 1_000]);
    assert.deepEqual(calls.map((call) => call.at), [0, 1_000, 2_000]);
  });
});

describe('classic quote and spot price', () => {
  it('calls the v6.1 quote endpoint with the Bearer header, not a key in the URL', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json({ dstAmount: '424242' }));
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl });
    const result = await client.quote({ chainId: 8453, src: SRC, dst: DST, amount: '1000000' });
    assert.equal(result.chainId, 8453);
    assert.equal(result.dstAmount, '424242');
    assert.equal(result.amount, '1000000');
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.ok(call);
    assert.equal(call.method, 'GET');
    const url = new URL(call.url);
    assert.equal(`${url.origin}${url.pathname}`, `${ONEINCH_BASE_URL}/swap/v6.1/8453/quote`);
    assert.equal(url.searchParams.get('src'), SRC);
    assert.equal(url.searchParams.get('dst'), DST);
    assert.equal(url.searchParams.get('amount'), '1000000');
    assert.equal(url.searchParams.has('apiKey'), false, 'the key must not travel in the query');
    assert.equal(call.url.includes(KEY), false, 'the key must not appear in the URL');
    assert.equal(call.authorization, `Bearer ${KEY}`);
    assert.equal(call.accept, 'application/json');
  });

  it('reads spot prices per chain and matches token addresses without case sensitivity', async () => {
    const token = '0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const { calls, fetchImpl } = fakeFetch(() => json({ [token.toLowerCase()]: '1500.25' }));
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl });
    const result = await client.spotPrices({ chainId: 1, tokens: [token] });
    assert.equal(result.chainId, 1);
    assert.equal(result.prices[token], 1500.25);
    const call = calls[0];
    assert.ok(call);
    const url = new URL(call.url);
    assert.equal(`${url.origin}${url.pathname}`, `${ONEINCH_BASE_URL}/price/v1.1/1/${token}`);
    assert.equal(call.authorization, `Bearer ${KEY}`);
  });

  it('reads all token prices from the single all-prices URL without a token list', async () => {
    const a = '0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const b = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
    const { calls, fetchImpl } = fakeFetch(() => json({ [a.toLowerCase()]: '1500.25', [b.toLowerCase()]: '3200.5' }));
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl });
    const result = await client.allPrices({ chainId: 1 });
    assert.equal(result.chainId, 1);
    assert.equal(result.prices[a.toLowerCase()], 1500.25);
    assert.equal(result.prices[b.toLowerCase()], 3200.5);
    assert.equal(calls.length, 1, 'all token prices ride one request');
    const call = calls[0];
    assert.ok(call);
    const url = new URL(call.url);
    assert.equal(`${url.origin}${url.pathname}`, `${ONEINCH_BASE_URL}/price/v1.1/1`);
    assert.equal(call.authorization, `Bearer ${KEY}`);
    await assert.rejects(
      client.allPrices({ chainId: 10 }),
      (error: unknown) => error instanceof OneInchError && error.code === 'unsupported_chain',
    );
    const bad = createOneInchClient({ apiKey: KEY }, { fetchImpl: async () => json({ '0xaaa': '-1' }) });
    await assert.rejects(
      bad.allPrices({ chainId: 1 }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );
    const empty = createOneInchClient({ apiKey: KEY }, { fetchImpl: async () => json({}) });
    await assert.rejects(
      empty.allPrices({ chainId: 1 }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );
  });

  it('refuses bad input and bad response bodies loudly', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json({ dstAmount: 'not-a-number' }));
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl });
    await assert.rejects(
      client.quote({ chainId: 1, src: SRC, dst: DST, amount: '0' }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_input',
    );
    await assert.rejects(
      client.quote({ chainId: 1, src: 'not-an-address', dst: DST, amount: '1' }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_input',
    );
    await assert.rejects(
      client.spotPrices({ chainId: 1, tokens: [] }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_input',
    );
    assert.equal(calls.length, 0);

    await assert.rejects(
      client.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );

    const empty = createOneInchClient({ apiKey: KEY }, { fetchImpl: async () => json({}) });
    await assert.rejects(
      empty.spotPrices({ chainId: 1, tokens: [SRC] }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );
    const negative = createOneInchClient({ apiKey: KEY }, { fetchImpl: async () => json({ [SRC.toLowerCase()]: '-1' }) });
    await assert.rejects(
      negative.spotPrices({ chainId: 1, tokens: [SRC] }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );
  });
});

describe('loud failures and no key leak', () => {
  it('turns a 429 into a named error with the status and request id', async () => {
    const { fetchImpl } = fakeFetch(
      () => json({ error: 'too many requests' }, 429, { 'X-Request-Id': 'req-429', 'X-RateLimit-Retry-After': '1' }),
    );
    const client = createOneInchClient({ apiKey: KEY }, { fetchImpl });
    await assert.rejects(
      client.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' }),
      (error: unknown) => {
        if (!(error instanceof OneInchError)) return false;
        assert.equal(error.code, 'http_status');
        assert.equal(error.status, 429);
        assert.equal(error.requestId, 'req-429');
        assert.match(error.message, /429/);
        assert.equal(error.message.includes(KEY), false);
        return true;
      },
    );
  });

  it('scrubs the key from a fetch error and a non-JSON body', async () => {
    const throwing = createOneInchClient(
      { apiKey: KEY },
      {
        fetchImpl: async () => {
          throw new Error(`network down for Bearer ${KEY} at ${ONEINCH_BASE_URL}`);
        },
      },
    );
    await assert.rejects(
      throwing.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' }),
      (error: unknown) => {
        if (!(error instanceof OneInchError)) return false;
        assert.equal(error.code, 'network');
        assert.equal(error.message.includes(KEY), false);
        assert.match(error.message, /<key>/);
        return true;
      },
    );

    const html = createOneInchClient({ apiKey: KEY }, { fetchImpl: async () => new Response('<html>bad gateway</html>', { status: 200 }) });
    await assert.rejects(
      html.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' }),
      (error: unknown) => error instanceof OneInchError && error.code === 'bad_body',
    );

    const echoed = createOneInchClient(
      { apiKey: KEY },
      { fetchImpl: async () => new Response(`bad request for ${KEY}`, { status: 400 }) },
    );
    await assert.rejects(
      echoed.quote({ chainId: 1, src: SRC, dst: DST, amount: '1000' }),
      (error: unknown) => {
        if (!(error instanceof OneInchError)) return false;
        assert.equal(error.code, 'http_status');
        assert.equal(error.message.includes(KEY), false);
        return true;
      },
    );
  });

  it('contains no sign or send capability', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/oneinch.ts', import.meta.url)), 'utf8');
    for (const forbidden of ['sendTransaction', 'writeContract', 'privateKey', 'signMessage', 'POST']) {
      assert.equal(source.includes(forbidden), false, `src/oneinch.ts must not contain ${forbidden}`);
    }
    assert.ok(source.includes("method: 'GET'"), 'only GET requests are allowed');
  });
});
