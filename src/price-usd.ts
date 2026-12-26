/**
 * ETH in dollars, from a market, with its source and the time it was read.
 *
 * Every gas figure in this keeper is a dollar figure, so the ETH price is a money
 * input, not decoration. It comes from a named source in a fixed order and it is
 * cached, so a block of reads costs one price read at most.
 *
 * Four laws, and each one is a test in `tests/price-usd.test.ts`:
 *
 * 1. **A named order.** CoinMarketCap, then CryptoCompare, then the Aave oracle
 *    on chain. The two market sources need a key; one without a key is skipped
 *    quietly because the oracle needs none. The oracle is last because it is the
 *    price the pool itself uses and it cannot be rate-limited away, not because
 *    it is worse. A missing key is still a `no_key` failure in the detail, so a
 *    read that ends with no price names every source and the variable to set.
 * 2. **A source and a time with every value.** A number without either is a
 *    guess, and this module never returns one. A failed read is a named code
 *    (`no_key`, `http_status`, `bad_body`, `not_positive`, `timeout`,
 *    `unavailable`) and the caller decides; it is never zero and never a default.
 * 3. **No key in a message.** The keys are read from `COINMARKETCAP_API_KEY` and
 *    `CRYPTOCOMPARE_API_KEY` by exact name through `src/api-routes.ts` and sent
 *    in headers only (`X-CMC_PRO_API_KEY`, `x-api-key`). Both values are
 *    scrubbed out of every log line and every thrown message, and the shared
 *    scrub also masks keyed URL parameters and Authorization headers that an
 *    upstream error body might echo. CryptoCompare uses the CoinDesk Data API
 *    endpoint the canon proves (docs/canon/11-cryptocompare.md, X01-4, X02-2,
 *    X02-4); the old Min API is deprecated since November 2023 and is never
 *    called. A Data API failure is a named FAILED reason, never a fallback to it.
 * 4. **One read per minute.** A value younger than `cacheMs` answers without a
 *    request (`code: 'cached'`), so a 200 ms block does not become five price
 *    reads a second.
 *
 * No chain client and no signer: the oracle fallback is injected, so this module
 * is testable offline and cannot trade.
 */
import {
  COINDESK_ETH_USD_URL,
  COINMARKETCAP_URL,
  coinDeskErrorMessage,
  coinMarketCapErrorMessage,
  parseCoinDeskEthUsd,
  parseCoinMarketCapEthUsd,
  positivePrice,
  readApiKey,
} from './api-routes.js';
import { log as keeperLog, redactSecrets } from './logger.js';
import { budgetedFetch } from './rate-budget.js';

/** The order, and the only names that may appear as a source. */
export const ETH_PRICE_SOURCES = ['coinmarketcap', 'cryptocompare', 'aave-oracle'] as const;

export type EthPriceSource = (typeof ETH_PRICE_SOURCES)[number];

/** Why a read did not produce a price. `unavailable` means every source failed. */
export type EthPriceCode =
  | 'ok'
  | 'cached'
  | 'no_key'
  | 'http_status'
  | 'bad_body'
  | 'not_positive'
  | 'timeout'
  | 'unavailable';

/** One price, with where it came from and when it was read. */
export interface EthUsdReading {
  usd: number;
  source: EthPriceSource;
  /** Milliseconds since the epoch, when this value was read. */
  at: number;
  /** `cached` means the cache answered and no request was made. */
  code: 'ok' | 'cached';
}

export type EthUsdResult =
  | { ok: true; reading: EthUsdReading }
  | { ok: false; code: EthPriceCode; detail: string; failures: readonly string[] };

/** A read that produced no price. Thrown by callers that must not proceed. */
export class EthUsdUnavailable extends Error {
  readonly code: EthPriceCode;
  constructor(code: EthPriceCode, detail: string) {
    super(`ETH/USD is unavailable (${code}): ${detail}`);
    this.name = 'EthUsdUnavailable';
    this.code = code;
  }
}

export interface PriceUsdConfig {
  coinmarketcapKey?: string;
  cryptocompareKey?: string;
  /** The last fallback: the Aave oracle's own ETH price, in USD. */
  oracle?: () => Promise<number>;
  /** A value this old is re-read. Default 60 000 ms. */
  cacheMs?: number;
  timeoutMs?: number;
}

export interface PriceUsdLog {
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

export interface PriceUsdDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: PriceUsdLog;
}

export interface EthUsdPrice {
  /** A price, from the cache or a source. Never zero, never a guess. */
  read: () => Promise<EthUsdResult>;
  /** The value in hand, or `undefined` once it is past the cache. */
  cached: () => EthUsdReading | undefined;
  /** How many keys this instance may send, so a test can prove none escapes. */
  keyCount: () => number;
}

const DEFAULT_CACHE_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 3_000;
const CRYPTOCOMPARE_CANON_NOTE =
  'CoinDesk Data API; Min API deprecated since Nov 2023 (canon X01-4, X02-2)';

/** The two key names, and nothing else: a value read here never leaves this module. */
export function priceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): {
  coinmarketcapKey?: string;
  cryptocompareKey?: string;
} {
  return {
    coinmarketcapKey: readApiKey(env, 'COINMARKETCAP_API_KEY'),
    cryptocompareKey: readApiKey(env, 'CRYPTOCOMPARE_API_KEY'),
  };
}

type Attempt = { ok: true; usd: number } | { ok: false; code: EthPriceCode; detail: string };

export function createEthUsdPrice(config: PriceUsdConfig, deps: PriceUsdDeps = {}): EthUsdPrice {
  const doFetch = deps.fetchImpl ?? ((url: string, init?: RequestInit) => budgetedFetch('price-eth-usd', url, init));
  const now = deps.now ?? (() => Date.now());
  const cacheMs = Math.max(1_000, config.cacheMs ?? DEFAULT_CACHE_MS);
  const timeoutMs = Math.max(100, config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const keys = [config.coinmarketcapKey, config.cryptocompareKey].filter(
    (key): key is string => key !== undefined && key !== '',
  );
  const sink = deps.log ?? keeperLog;

  /**
   * The only way text leaves this module.
   *
   * A key in a URL, a key in a fetch error and a key echoed in a body all land
   * here. The explicit replacement is not redundant with `redactSecrets`: that
   * function knows the shapes of keys, and this knows the exact values this host
   * holds.
   */
  const scrub = (text: string): string => {
    let out = redactSecrets(text);
    for (const key of keys) out = out.split(key).join('<key>');
    return out.split('\n')[0] ?? '';
  };

  let last: EthUsdReading | undefined;

  function freshValue(): EthUsdReading | undefined {
    if (last === undefined) return undefined;
    return now() - last.at >= cacheMs ? undefined : last;
  }

  async function readBody(
    response: Response,
    label: string,
  ): Promise<{ ok: true; body: unknown } | { ok: false; code: EthPriceCode; detail: string }> {
    let text: string;
    try {
      text = await response.text();
    } catch {
      return { ok: false, code: 'bad_body', detail: `${label}: the body could not be read` };
    }
    try {
      return { ok: true, body: JSON.parse(text) as unknown };
    } catch {
      return { ok: false, code: 'bad_body', detail: `${label}: the body was not JSON` };
    }
  }

  /** One request, with the two failures every source shares: no answer, bad status. */
  async function request(
    url: string,
    init: RequestInit,
    label: string,
  ): Promise<{ ok: true; body: unknown } | { ok: false; code: EthPriceCode; detail: string }> {
    let response: Response;
    try {
      response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      // `error.message` can quote the URL, and the URL can carry the key.
      const said = scrub(error instanceof Error ? error.message : String(error));
      return {
        ok: false,
        code: timedOut ? 'timeout' : 'http_status',
        detail: `${label}: ${timedOut ? `no answer within ${timeoutMs} ms` : `request failed: ${said}`}`,
      };
    }
    if (!response.ok) {
      // The body is read for the log but never trusted as a price; it is scrubbed
      // because a provider can echo the key back in an error message.
      let body = '';
      try {
        body = scrub(await response.text());
  } catch {
        // strict: the error body is diagnostic only; the HTTP status refusal below is the recorded failure
      }
      return {
        ok: false,
        code: 'http_status',
        detail: `${label}: HTTP ${response.status}${body === '' ? '' : `: ${body.slice(0, 120)}`}`,
      };
    }
    return readBody(response, label);
  }

  async function fromCoinMarketCap(): Promise<Attempt> {
    if (config.coinmarketcapKey === undefined || config.coinmarketcapKey === '') {
      return {
        ok: false,
        code: 'no_key',
        detail: 'coinmarketcap: no key (set COINMARKETCAP_API_KEY to use this source)',
      };
    }
    const answer = await request(
      COINMARKETCAP_URL,
      {
        headers: {
          'X-CMC_PRO_API_KEY': config.coinmarketcapKey,
          accept: 'application/json',
        },
      },
      'coinmarketcap',
    );
    if (!answer.ok) return answer;
    const price = parseCoinMarketCapEthUsd(answer.body);
    if (price === undefined) {
      const why = coinMarketCapErrorMessage(answer.body);
      const said = why === undefined ? '' : `: ${scrub(why)}`;
      return {
        ok: false,
        code: 'bad_body',
        detail: `coinmarketcap: the body carries no ETH/USD price${said}`,
      };
    }
    return { ok: true, usd: price };
  }

  async function fromCryptoCompare(): Promise<Attempt> {
    // A missing key skips this source and spends no request. The supported
    // CryptoCompare platform is the CoinDesk Data API at data-api.coindesk.com
    // (canon X01-4, X02-2); the key goes in the x-api-key header (canon X02-4)
    // and never in the URL. The old Min API is deprecated since November 2023
    // and is not called; a Data API failure is a named FAILED reason.
    if (config.cryptocompareKey === undefined || config.cryptocompareKey === '') {
      return {
        ok: false,
        code: 'no_key',
        detail: 'cryptocompare: no key (set CRYPTOCOMPARE_API_KEY to use this source)',
      };
    }
    const answer = await request(
      COINDESK_ETH_USD_URL,
      {
        headers: {
          'x-api-key': config.cryptocompareKey,
          accept: 'application/json',
        },
      },
      'cryptocompare',
    );
    if (!answer.ok) {
      return { ...answer, detail: `${answer.detail} (${CRYPTOCOMPARE_CANON_NOTE})` };
    }
    const price = parseCoinDeskEthUsd(answer.body);
    if (price === undefined) {
      const why = coinDeskErrorMessage(answer.body);
      const said = why === undefined ? '' : `: ${scrub(why)}`;
      return {
        ok: false,
        code: 'bad_body',
        detail: `cryptocompare: the body carries no ETH/USD index price${said} (${CRYPTOCOMPARE_CANON_NOTE})`,
      };
    }
    return { ok: true, usd: price };
  }

  async function fromOracle(): Promise<Attempt> {
    if (config.oracle === undefined) {
      return { ok: false, code: 'no_key', detail: 'aave-oracle: no oracle reader is configured' };
    }
    let usd: number;
    try {
      usd = await config.oracle();
    } catch (error) {
      return {
        ok: false,
        code: 'http_status',
        detail: `aave-oracle: ${scrub(error instanceof Error ? error.message : String(error))}`,
      };
    }
    const price = positivePrice(usd);
    if (price === undefined) {
      return {
        ok: false,
        code: 'not_positive',
        detail: `aave-oracle: answered ${scrub(String(usd))}, which is not a price`,
      };
    }
    return { ok: true, usd: price };
  }

  const attempts: { source: EthPriceSource; read: () => Promise<Attempt> }[] = [
    { source: 'coinmarketcap', read: fromCoinMarketCap },
    { source: 'cryptocompare', read: fromCryptoCompare },
    { source: 'aave-oracle', read: fromOracle },
  ];

  return {
    keyCount: () => keys.length,

    cached: (): EthUsdReading | undefined => freshValue(),

    async read(): Promise<EthUsdResult> {
      const fresh = freshValue();
      if (fresh !== undefined) return { ok: true, reading: { ...fresh, code: 'cached' } };
      const failures: string[] = [];
      for (const attempt of attempts) {
        const outcome = await attempt.read();
        if (outcome.ok) {
          last = { usd: outcome.usd, source: attempt.source, at: now(), code: 'ok' };
          return { ok: true, reading: last };
        }
        failures.push(outcome.detail);
        // One line per failed source, once per read: a fallback that works must
        // still say which source let it down. A market source with no key is
        // optional and was not tried, so it is not a warning while the Aave
        // oracle answers; the error below still names it if no source answers.
        if (!(outcome.code === 'no_key' && attempt.source !== 'aave-oracle')) {
          sink.warn(`eth/usd: ${scrub(outcome.detail)}`);
        }
      }
      const detail = `every source failed (${failures.length}): ${failures.join('; ')}`;
      sink.error(`eth/usd unavailable: ${scrub(detail)}`);
      return { ok: false, code: 'unavailable', detail, failures };
    },
  };
}
