// PURPOSE: Test file that checks price usd.test for aave-keeper-base.
/**
 * ETH in dollars: the order, the cache, the refusals, and the keys that must
 * never leave.
 *
 * Every test here is offline. The two market sources are a stub fetch, the
 * oracle is a function, and the clock is a counter. The key-safety test throws a
 * fetch error that carries the key in its URL, which is how CryptoCompare would
 * leak it in real life.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { COINDESK_ETH_USD_URL, COINMARKETCAP_URL } from '../src/api-routes.js';
import {
  ETH_PRICE_SOURCES,
  EthUsdUnavailable,
  createEthUsdPrice,
  createTokenPrices,
  priceConfigFromEnv,
} from '../src/price-usd.js';
import { MarketReader } from '../src/market.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';

const CMC_KEY = 'cmc-test-key-not-a-real-one';
const CC_KEY = 'cc-test-key-not-a-real-one';
/** Three different plausible prices, so a test can tell which source answered. */
const MARKET_CMC = 1_474.87;
const MARKET_CC = 1_475.42;
const MARKET_ORACLE = 1_470.11;

interface Captured {
  url: string;
  header: string | null;
  xApiKey: string | null;
  authorization: string | null;
}

function stub(
  answer: (url: string, call: number) => Promise<Response> | Response,
): { calls: Captured[]; fetchImpl: typeof fetch } {
  const calls: Captured[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      header: headers.get('X-CMC_PRO_API_KEY'),
      xApiKey: headers.get('x-api-key'),
      authorization: headers.get('authorization'),
    });
    return answer(url, calls.length);
  };
  return { calls, fetchImpl };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function capture(): { lines: string[]; log: { warn: (m: string) => void; error: (m: string) => void } } {
  const lines: string[] = [];
  return { lines, log: { warn: (m) => lines.push(`warn ${m}`), error: (m) => lines.push(`error ${m}`) } };
}

const cmcBody = (price: unknown) => ({ data: { ETH: { quote: { USD: { price } } } } });
/** CoinDesk Data API index latest tick shape (docs/canon/11-cryptocompare.md X01-4, X02-2). */
const ccBody = (price: unknown) => ({
  Data: { 'ETH-USD': { TYPE: 'INDICATOR', MARKET: 'ccix', INSTRUMENT: 'ETH-USD', VALUE: price } },
  Err: {},
});

describe('the order and the value', () => {
  it('names the three sources in order', () => {
    assert.deepEqual([...ETH_PRICE_SOURCES], ['coinmarketcap', 'cryptocompare', 'aave-oracle']);
  });

  it('takes CoinMarketCap first, with the key in the header and not the URL', async () => {
    const { calls, fetchImpl } = stub(() => json(cmcBody(MARKET_CMC)));
    const { log, lines } = capture();
    const price = createEthUsdPrice({ coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY }, { fetchImpl, log });
    const result = await price.read();
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.reading.usd, MARKET_CMC);
    assert.equal(result.reading.source, 'coinmarketcap');
    assert.equal(result.reading.code, 'ok');
    assert.ok(result.reading.at > 0, 'a price carries the time it was read');
    assert.equal(calls.length, 1, 'a good first source is the only request');
    assert.equal(calls[0]?.header, CMC_KEY);
    assert.equal(calls[0]?.url, COINMARKETCAP_URL);
    assert.ok(!(calls[0]?.url ?? '').includes(CMC_KEY), 'the key is not in the URL');
    assert.equal(lines.length, 0, 'a good read is quiet');
  });

  it('falls through to CryptoCompare when the first source answers 500', async () => {
    const { calls, fetchImpl } = stub((url) =>
      url.includes('coinmarketcap') ? json({ error: 'boom' }, 500) : json(ccBody(MARKET_CC)),
    );
    const { log, lines } = capture();
    const price = createEthUsdPrice({ coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY }, { fetchImpl, log });
    const result = await price.read();
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.reading.source, 'cryptocompare');
    assert.equal(result.reading.usd, MARKET_CC);
    assert.equal(calls.length, 2);
    assert.equal(calls[1]?.url, COINDESK_ETH_USD_URL, 'the CoinDesk Data API endpoint the canon proves is used');
    assert.match(calls[1]?.url ?? '', /^https:\/\/data-api\.coindesk\.com\/index\/cc\/v1\/latest\/tick\?/);
    assert.equal(calls[1]?.xApiKey, CC_KEY, 'the key goes in the x-api-key header (canon X02-4)');
    assert.equal(calls[1]?.authorization, null);
    assert.ok(!(calls[1]?.url ?? '').includes(CC_KEY), 'the CryptoCompare key is not in the URL');
    assert.ok(calls.every((call) => !call.url.includes('min-api')), 'the deprecated Min API is never called');
    assert.ok(
      lines.some((line) => line.includes('coinmarketcap: HTTP 500')),
      'the source that failed is named even when the fallback works',
    );
  });

  it('marks a CoinDesk Data API failure as FAILED with the reason and never calls the deprecated Min API', async () => {
    const { calls, fetchImpl } = stub((url) => {
      if (url === COINMARKETCAP_URL) return json({ status: { error_message: 'bad cmc key' } }, 401);
      return json({ Data: {}, Err: { message: 'API key required, please refer to the documentation' } }, 401);
    });
    const { log } = capture();
    const price = createEthUsdPrice(
      { coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.code, 'unavailable');
    assert.equal(calls.length, 2, 'CoinMarketCap and the CoinDesk Data API only; no oracle and no Min API call');
    assert.equal(calls[1]?.url, COINDESK_ETH_USD_URL);
    const ccFailure = result.failures.find((line) => line.startsWith('cryptocompare:')) ?? '';
    assert.match(ccFailure, /HTTP 401/);
    assert.match(ccFailure, /CoinDesk Data API/);
    assert.match(ccFailure, /Min API deprecated/);
    assert.ok(calls.every((call) => !call.url.includes('min-api')), 'no request goes to the old Min API');
    assert.ok(!JSON.stringify(result).includes(CC_KEY), 'the CryptoCompare key is not in the failure');
    assert.ok(!JSON.stringify(result).includes(CMC_KEY), 'the CoinMarketCap key is not in the failure');
  });

  it('refuses a CoinDesk Data API body with no ETH-USD VALUE as a named bad_body, not a price', async () => {
    const { fetchImpl } = stub((url) =>
      url === COINMARKETCAP_URL ? json({ error: 'down' }, 500) : json({ Data: { 'ETH-USD': { VALUE: 0 } }, Err: {} }),
    );
    const { log } = capture();
    const price = createEthUsdPrice(
      { coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, false);
    if (result.ok) return;
    const ccFailure = result.failures.find((line) => line.startsWith('cryptocompare:')) ?? '';
    assert.match(ccFailure, /carries no ETH\/USD index price/);
    assert.match(ccFailure, /CoinDesk Data API/);
  });

  it('uses the Aave oracle last, with no market key at all, and stays quiet', async () => {
    const { calls, fetchImpl } = stub(() => json({ error: 'no' }, 500));
    const { log, lines } = capture();
    const price = createEthUsdPrice(
      { oracle: async () => MARKET_ORACLE },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.reading.source, 'aave-oracle');
    assert.equal(result.reading.usd, MARKET_ORACLE);
    assert.equal(calls.length, 0, 'neither market source is asked without a key');
    assert.equal(lines.length, 0, 'a missing optional key is not a warning when the oracle answers');
  });

  it('names both missing keys when no source answers at all', async () => {
    const { calls, fetchImpl } = stub(() => json({ error: 'unexpected' }, 500));
    const { log, lines } = capture();
    const price = createEthUsdPrice(
      {
        oracle: async () => {
          throw new Error('the oracle did not answer');
        },
      },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(calls.length, 0, 'missing keys spend no market request');
    assert.equal(result.failures.length, 3, 'two missing keys and one failed oracle are three failures');
    assert.match(result.detail, /coinmarketcap: no key \(set COINMARKETCAP_API_KEY/);
    assert.match(result.detail, /cryptocompare: no key \(set CRYPTOCOMPARE_API_KEY/);
    assert.ok(lines.some((line) => line.startsWith('error') && line.includes('eth/usd unavailable')));
    assert.ok(
      !lines.some((line) => line.startsWith('warn') && line.includes('no key')),
      'a missing optional key is not a warning; the error names it',
    );
  });

  it('is refused when every source fails, and never a zero', async () => {
    const { fetchImpl } = stub(() => json({ error: 'down' }, 503));
    const { log, lines } = capture();
    const price = createEthUsdPrice(
      {
        coinmarketcapKey: CMC_KEY,
        cryptocompareKey: CC_KEY,
        oracle: async () => {
          throw new Error('the oracle did not answer');
        },
      },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.code, 'unavailable');
    assert.equal(result.failures.length, 3, 'three sources, three named failures');
    assert.ok(!JSON.stringify(result).includes('"usd":0'), 'no zero price is ever returned');
    assert.ok(lines.some((line) => line.startsWith('error') && line.includes('eth/usd unavailable')));
    assert.ok(lines.some((line) => line.includes('aave-oracle: the oracle did not answer')));
  });

  it('treats zero, a string and a missing field as failures, not as prices', async () => {
    let call = 0;
    const { fetchImpl } = stub(() => {
      call += 1;
      if (call === 1) return json(cmcBody(0));
      if (call === 2) return json(ccBody('1474.87'));
      return json(cmcBody(MARKET_CMC));
    });
    const { log } = capture();
    const price = createEthUsdPrice(
      { coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY },
      { fetchImpl, log },
    );
    const first = await price.read();
    assert.equal(first.ok, false, 'no source answered a price');
    if (first.ok) return;
    assert.equal(first.failures.length, 3, 'zero, a string and no oracle are three failures');
  });
});

describe('the cache', () => {
  it('answers a second read from the cache with no request', async () => {
    const { calls, fetchImpl } = stub(() => json(cmcBody(MARKET_CMC)));
    const { log } = capture();
    let now = 1_000;
    const price = createEthUsdPrice({ coinmarketcapKey: CMC_KEY }, { fetchImpl, log, now: () => now });
    const first = await price.read();
    assert.equal(first.ok, true);
    now += 30_000;
    const second = await price.read();
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.reading.code, 'cached');
    assert.equal(second.reading.usd, MARKET_CMC);
    assert.equal(calls.length, 1, 'a cache hit makes no second HTTP call');
    assert.equal(price.cached()?.usd, MARKET_CMC);
  });

  it('reads again once the value is older than the window', async () => {
    const { calls, fetchImpl } = stub(() => json(cmcBody(MARKET_CMC)));
    const { log } = capture();
    let now = 0;
    const price = createEthUsdPrice({ coinmarketcapKey: CMC_KEY }, { fetchImpl, log, now: () => now });
    await price.read();
    now += 61_000;
    await price.read();
    assert.equal(calls.length, 2, 'sixty seconds is the window');
  });

  it('does not hold a value past the window', async () => {
    const { fetchImpl } = stub(() => json({ error: 'down' }, 500));
    const { log } = capture();
    let now = 0;
    const price = createEthUsdPrice(
      { coinmarketcapKey: CMC_KEY, oracle: async () => MARKET_ORACLE },
      { fetchImpl, log, now: () => now },
    );
    assert.equal((await price.read()).ok, true);
    now += 61_000;
    assert.equal(price.cached(), undefined, 'a stale value is not in hand');
    const again = await price.read();
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.reading.code, 'ok', 'the second read is a real read, not the stale one');
    assert.equal(again.reading.source, 'aave-oracle', 'the market stayed down, so the oracle answered');
    assert.equal(again.reading.usd, MARKET_ORACLE, 'the stale market value is not returned');
  });
});

describe('a key never leaves', () => {
  it('scrubs both keys from every log line and from the failure detail', async () => {
    const { fetchImpl } = stub(() => {
      // The exact shape of a real leak: the fetch error quotes the URL, and the
      // URL carries the key in its query.
      throw new Error(
        `request to https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH&api_key=${CMC_KEY} and https://min-api.cryptocompare.com/data/price?fsym=ETH&tsyms=USD&api_key=${CC_KEY} failed`,
      );
    });
    const { log, lines } = capture();
    const price = createEthUsdPrice(
      {
        coinmarketcapKey: CMC_KEY,
        cryptocompareKey: CC_KEY,
        oracle: async () => {
          throw new Error(`the oracle said no, key ${CMC_KEY}`);
        },
      },
      { fetchImpl, log },
    );
    const result = await price.read();
    assert.equal(result.ok, false);
    const everything = [...lines, JSON.stringify(result)].join('\n');
    assert.ok(!everything.includes(CMC_KEY), 'the CoinMarketCap key is in no line');
    assert.ok(!everything.includes(CC_KEY), 'the CryptoCompare key is in no line');
    assert.ok(everything.includes('<key>'), 'the scrub is visible where the key was');
    assert.equal(price.keyCount(), 2);
  });

  it('turns a refusal detail into a thrown message with no key in it', async () => {
    const { fetchImpl } = stub(() => {
      throw new Error(`failed https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD&api_key=${CC_KEY}`);
    });
    const { log } = capture();
    const price = createEthUsdPrice({ cryptocompareKey: CC_KEY }, { fetchImpl, log });
    const result = await price.read();
    assert.equal(result.ok, false);
    if (result.ok) return;
    const thrown = new EthUsdUnavailable(result.code, result.detail);
    assert.ok(!thrown.message.includes(CC_KEY));
    assert.match(thrown.message, /ETH\/USD is unavailable \(unavailable\)/);
  });

  it('reads the two names from the environment and treats a blank as absent', () => {
    assert.deepEqual(priceConfigFromEnv({} as NodeJS.ProcessEnv), {
      coinmarketcapKey: undefined,
      cryptocompareKey: undefined,
    });
    assert.deepEqual(
      priceConfigFromEnv({
        COINMARKETCAP_API_KEY: CMC_KEY,
        CRYPTOCOMPARE_API_KEY: '',
      } as NodeJS.ProcessEnv),
      { coinmarketcapKey: CMC_KEY, cryptocompareKey: undefined },
    );
  });
});

describe('the keeper refuses a send it cannot price', () => {
  function reader(price: ReturnType<typeof createEthUsdPrice>): MarketReader {
    const client = withOverrides(realClient(), {
      getGasPrice: async () => 1_000_000n,
      readContract: async () => 0n,
    });
    const cfg = testConfig({
      poolAddress: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
      oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
      weth: '0x4200000000000000000000000000000000000006',
      gasLimit: 1_000_000n,
    });
    const market = new MarketReader(client, cfg);
    market.useEthPrice(price);
    return market;
  }

  it('throws a named refusal instead of a zero gas cost', async () => {
    const { fetchImpl } = stub(() => json({}, 500));
    const { log } = capture();
    const price = createEthUsdPrice(
      { coinmarketcapKey: CMC_KEY, oracle: async () => Number.NaN },
      { fetchImpl, log },
    );
    const market = reader(price);
    await assert.rejects(
      () => market.gasPrice(),
      (error: unknown) =>
        error instanceof EthUsdUnavailable && /unavailable/.test(error.message),
      'gas in dollars without a price is a refusal, not a zero',
    );
    assert.equal(market.ethUsdReading(), undefined);
  });

  it('prices gas from the live source when one answers', async () => {
    const { fetchImpl } = stub(() => json(cmcBody(MARKET_CMC)));
    const { log } = capture();
    const market = reader(createEthUsdPrice({ coinmarketcapKey: CMC_KEY }, { fetchImpl, log }));
    const gas = await market.gasPrice();
    assert.ok(gas.gasUsd > 0, 'a priced gas cost is positive');
    const expected = (Number(1_000_000n) * Number(1_000_000n) * MARKET_CMC) / 1e18;
    assert.ok(Math.abs(gas.gasUsd - expected) < 1e-12, 'the cost is gas x price');
    assert.equal(market.ethUsdReading()?.source, 'coinmarketcap');
  });
});

describe('all-token price reads', () => {
  it('prices every requested token from one CoinMarketCap list request', async () => {
    const { calls, fetchImpl } = stub(() =>
      json({
        data: {
          ETH: { symbol: 'ETH', quote: { USD: { price: 3000 } } },
          BTC: { symbol: 'BTC', quote: { USD: { price: 90000 } } },
          LINK: { symbol: 'LINK', quote: { USD: { price: 15 } } },
        },
      }),
    );
    const { log, lines } = capture();
    const reader = createTokenPrices({ coinmarketcapKey: CMC_KEY }, { fetchImpl, log });
    const result = await reader.read(['eth', 'BTC', 'LINK']);
    assert.equal(calls.length, 1, 'all tokens ride one list request');
    assert.equal(
      calls[0]?.url,
      'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH,BTC,LINK&convert=USD',
    );
    assert.equal(calls[0]?.header, CMC_KEY);
    assert.ok(!(calls[0]?.url ?? '').includes(CMC_KEY), 'the key is not in the list URL');
    assert.equal(result.failed.length, 0);
    assert.deepEqual(Object.keys(result.prices).sort(), ['BTC', 'ETH', 'LINK']);
    assert.equal(result.prices.ETH?.usd, 3000);
    assert.equal(result.prices.ETH?.source, 'coinmarketcap');
    assert.equal(lines.length, 0, 'a good read is quiet');
  });

  it('asks the CoinDesk Data API once for the remaining tokens and keeps a missing token FAILED, never zero', async () => {
    const { calls, fetchImpl } = stub((url) => {
      if (url.startsWith('https://pro-api.coinmarketcap.com')) {
        return json({ data: { ETH: { symbol: 'ETH', quote: { USD: { price: 3000 } } } } });
      }
      return json({ Data: { 'BTC-USD': { VALUE: 90000 }, 'LINK-USD': { VALUE: 0 } }, Err: {} });
    });
    const { log, lines } = capture();
    const reader = createTokenPrices({ coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY }, { fetchImpl, log });
    const result = await reader.read(['ETH', 'BTC', 'LINK']);
    assert.equal(calls.length, 2, 'one list request per source');
    assert.equal(
      calls[1]?.url,
      'https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=BTC-USD,LINK-USD',
      'only the tokens CoinMarketCap did not price are asked for',
    );
    assert.equal(calls[1]?.xApiKey, CC_KEY);
    assert.equal(result.prices.ETH?.source, 'coinmarketcap');
    assert.equal(result.prices.BTC?.source, 'cryptocompare');
    assert.equal(result.prices.BTC?.usd, 90000);
    assert.equal(result.prices.LINK, undefined, 'a zero VALUE is not a price');
    assert.deepEqual(result.failed.map((entry) => entry.symbol), ['LINK']);
    assert.match(result.failed[0]?.detail ?? '', /coinmarketcap: the body carries no positive LINK price/);
    assert.match(result.failed[0]?.detail ?? '', /cryptocompare: the body carries no positive LINK-USD price/);
    assert.ok(lines.some((line) => line.includes('token prices: coinmarketcap: no positive price for BTC, LINK')));
  });

  it('uses the per-token cache and asks only for new missing symbols', async () => {
    let now = 0;
    const { calls, fetchImpl } = stub((url) => {
      const data: Record<string, unknown> = {};
      for (const symbol of ['ETH', 'BTC', 'LINK']) {
        if (url.includes(symbol)) data[symbol] = { symbol, quote: { USD: { price: symbol === 'ETH' ? 1 : symbol === 'BTC' ? 2 : 3 } } };
      }
      return json({ data });
    });
    const { log } = capture();
    const reader = createTokenPrices({ coinmarketcapKey: CMC_KEY }, { fetchImpl, log, now: () => now });
    await reader.read(['ETH', 'BTC']);
    assert.equal(calls.length, 1);
    const second = await reader.read(['ETH', 'BTC', 'LINK']);
    assert.equal(calls.length, 2, 'only the new symbol needs a request');
    assert.equal(
      calls[1]?.url,
      'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=LINK&convert=USD',
    );
    assert.equal(second.prices.ETH?.code, 'cached');
    assert.equal(second.prices.BTC?.code, 'cached');
    assert.equal(second.prices.LINK?.code, 'ok');
    now += 61_000;
    const third = await reader.read(['ETH', 'BTC', 'LINK']);
    assert.equal(calls.length, 3, 'the cached values are past the window');
    assert.equal(third.prices.ETH?.code, 'ok');
  });

  it('names both missing keys and makes no request when neither market key is set', async () => {
    const { calls, fetchImpl } = stub(() => json({ error: 'unexpected' }, 500));
    const { log, lines } = capture();
    const reader = createTokenPrices({}, { fetchImpl, log });
    const result = await reader.read(['ETH', 'BTC']);
    assert.equal(calls.length, 0);
    assert.deepEqual(result.prices, {});
    assert.deepEqual(result.failed.map((entry) => entry.symbol), ['ETH', 'BTC']);
    for (const entry of result.failed) {
      assert.match(entry.detail, /coinmarketcap: no key \(set COINMARKETCAP_API_KEY/);
      assert.match(entry.detail, /cryptocompare: no key \(set CRYPTOCOMPARE_API_KEY/);
    }
    assert.ok(lines.some((line) => line.startsWith('error') && line.includes('token prices unavailable')));
    assert.ok(!lines.some((line) => line.startsWith('warn') && line.includes('no key')));
  });

  it('never leaks a key in a token price failure and rejects an empty or bad symbol list', async () => {
    const { fetchImpl } = stub(() => {
      throw new Error(
        `failed ${CMC_KEY} and ${CC_KEY} at https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD&api_key=${CC_KEY}`,
      );
    });
    const { log } = capture();
    const reader = createTokenPrices({ coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY }, { fetchImpl, log });
    const result = await reader.read(['ETH']);
    const everything = JSON.stringify(result);
    assert.equal(everything.includes(CMC_KEY), false);
    assert.equal(everything.includes(CC_KEY), false);
    assert.equal(result.failed.length, 1);
    assert.match(result.failed[0]?.detail ?? '', /request failed/);
    assert.equal(reader.keyCount(), 2);
    await assert.rejects(() => reader.read([]), /at least one symbol/);
    await assert.rejects(() => reader.read(['ETH USD']), /token symbol/);
  });
});

describe('the wiring', () => {
  it('every gas-in-USD site reads the one price', () => {
    const keeper = readFileSync('src/keeper.ts', 'utf8');
    assert.match(keeper, /reader\.ethUsd\(\)/, 'the bid and the roll use the live price');
    assert.ok(!keeper.includes('priceUsd(cfg.weth)'), 'no second path to the ETH price is left');
    assert.match(keeper, /eth_usd_unavailable/, 'the refusal has a name');
    const market = readFileSync('src/market.ts', 'utf8');
    assert.match(market, /const ethUsd = await this\.ethUsd\(\)/, 'the gas cost is priced by it');
    const env = readFileSync('.env.example', 'utf8');
    assert.match(env, /^COINMARKETCAP_API_KEY=$/m);
    assert.match(env, /^CRYPTOCOMPARE_API_KEY=$/m);
    const price = readFileSync('src/price-usd.ts', 'utf8');
    assert.match(price, /from '\.\/api-routes\.js'/, 'the one API route layer owns both endpoints and parsers');
    assert.match(price, /COINDESK_ETH_USD_URL/, 'CryptoCompare uses the CoinDesk Data API endpoint');
    assert.equal(price.includes('min-api.cryptocompare.com'), false, 'the deprecated Min API host is gone');
    assert.equal(price.includes('/data/price?fsym=ETH'), false, 'the deprecated Min API path is gone');
  });
});
