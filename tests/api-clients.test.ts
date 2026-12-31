// PURPOSE: Test file that checks api clients.test for aave-keeper-base.
/**
 * Offline proof for the API clients. Every fetch is a double: no network call
 * is made and no key value is printed.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ApiError,
  chainlinkGapBps,
  etherscanLogs,
  etherscanSource,
  etherscanV2,
  etherscanTxList,
  jupiterQuote,
  oneInchQuote,
  oneInchSpotPrice,
  oneInchSwap,
  readChainlinkFeed,
  UNWIRED_APIS,
} from '../src/api-clients.js';

const KEY = 'test-key-not-a-real-secret';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('1inch API client', () => {
  it('calls the v6.1 quote endpoint with Bearer auth and reads dstAmount', async () => {
    let seen = '';
    let auth = '';
    const quote = await oneInchQuote({
      chainId: 1,
      src: '0xsrc',
      dst: '0xdst',
      amount: 1000n,
      apiKey: KEY,
      fetchImpl: async (input, init) => {
        seen = input;
        auth = new Headers(init?.headers).get('authorization') ?? '';
        return reply({ srcAmount: '1000', dstAmount: '990' });
      },
    });
    assert.equal(
      seen,
      'https://api.1inch.com/swap/v6.1/1/quote?src=0xsrc&dst=0xdst&amount=1000',
    );
    assert.equal(auth, `Bearer ${KEY}`);
    assert.equal(quote.dstAmount, '990');
  });

  it('calls the spot price POST endpoint with the token list and rejects a missing token', async () => {
    let body: unknown;
    const prices = await oneInchSpotPrice({
      chainId: 8453,
      tokens: ['0xaaa', '0xbbb'],
      apiKey: KEY,
      fetchImpl: async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return reply({ '0xaaa': '1', '0xbbb': '2' });
      },
    });
    assert.deepEqual(body, { tokens: ['0xaaa', '0xbbb'] });
    assert.deepEqual(prices, { '0xaaa': '1', '0xbbb': '2' });
    await assert.rejects(
      oneInchSpotPrice({
        chainId: 8453,
        tokens: ['0xaaa', '0xccc'],
        apiKey: KEY,
        fetchImpl: async () => reply({ '0xaaa': '1' }),
      }),
      ApiError,
    );
  });

  it('calls the swap endpoint and returns calldata without sending it', async () => {
    let seen = '';
    const swap = await oneInchSwap({
      chainId: 1,
      src: '0xsrc',
      dst: '0xdst',
      amount: 5n,
      from: '0x0000000000000000000000000000000000000001',
      slippagePercent: 1,
      apiKey: KEY,
      fetchImpl: async (input) => {
        seen = input;
        return reply({ tx: { to: '0x0000000000000000000000000000000000000002', data: '0x1234', value: '0' } });
      },
    });
    assert.match(seen, /\/swap\/v6\.1\/1\/swap\?/);
    assert.match(seen, /slippage=1/);
    assert.equal(swap.data, '0x1234');
  });

  it('refuses a missing key and a non-JSON response by name', async () => {
    await assert.rejects(oneInchQuote({ chainId: 1, src: 'a', dst: 'b', amount: 1n, apiKey: '' }), /1inch quote: missing API key/);
    await assert.rejects(
      oneInchQuote({ chainId: 1, src: 'a', dst: 'b', amount: 1n, apiKey: KEY, fetchImpl: async () => new Response('nope') }),
      /invalid JSON/,
    );
  });
});

describe('Etherscan V2 client', () => {
  it('uses chainid, module, action and apikey, and parses source rows', async () => {
    let seen = '';
    const rows = await etherscanSource({
      chainId: 1,
      address: '0x0000000000000000000000000000000000000002',
      apiKey: KEY,
      fetchImpl: async (input) => {
        seen = input;
        return reply({ status: '1', message: 'OK', result: [{ SourceCode: 'contract A {}', ContractName: 'A' }] });
      },
    });
    assert.match(seen, /chainid=1/);
    assert.match(seen, /module=contract/);
    assert.match(seen, /action=getsourcecode/);
    assert.equal(rows[0]?.contractName, 'A');
  });

  it('calls txlist and logs lookup, including an empty getLogs answer', async () => {
    const tx = await etherscanTxList({
      chainId: 8453,
      address: '0x0000000000000000000000000000000000000002',
      apiKey: KEY,
      fetchImpl: async () => reply({ status: '1', message: 'OK', result: [{ hash: '0x1' }] }),
    });
    assert.equal(tx.length, 1);
    const logs = await etherscanLogs({
      chainId: 8453,
      address: '0x0000000000000000000000000000000000000002',
      fromBlock: 1,
      toBlock: 2,
      apiKey: KEY,
      fetchImpl: async () => reply({ status: '0', message: 'No records found', result: [] }),
    });
    assert.deepEqual(logs, []);
  });

  it('refuses an error status with an ApiError', async () => {
    await assert.rejects(
      etherscanTxList({
        chainId: 1,
        address: '0x0000000000000000000000000000000000000002',
        apiKey: KEY,
        fetchImpl: async () => reply({ status: '0', message: 'NOTOK', result: 'Max rate limit reached' }),
      }),
      /etherscan v2: NOTOK/,
    );
  });
});

describe('Jupiter quote client', () => {
  it('calls lite-api quote with atomic amount and integer slippage', async () => {
    let seen = '';
    const quote = await jupiterQuote({
      inputMint: 'So11111111111111111111111111111111111111112',
      outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      amount: 100000000n,
      slippageBps: 50,
      fetchImpl: async (input) => {
        seen = input;
        return reply({ inputMint: 'So1111', inAmount: '100000000', outputMint: 'EPjF', outAmount: '123' });
      },
    });
    assert.match(seen, /^https:\/\/lite-api\.jup\.ag\/swap\/v1\/quote\?/);
    assert.match(seen, /amount=100000000/);
    assert.match(seen, /slippageBps=50/);
    assert.equal(quote.outAmount, '123');
  });

  it('refuses non-integer amount and slippage before calling fetch', async () => {
    let called = false;
    await assert.rejects(
      jupiterQuote({
        inputMint: 'a',
        outputMint: 'b',
        amount: '1.5',
        slippageBps: 50,
        fetchImpl: async () => {
          called = true;
          return reply({});
        },
      }),
      /positive atomic integer/,
    );
    assert.equal(called, false);
  });
});

describe('Chainlink feed reader', () => {
  it('reads latestRoundData, flags a stale update and computes the gap to Aave', async () => {
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === 'decimals') return 8;
        return [1n, 2_000_000_000n, 1n, 900n, 1n] as const;
      },
    } as never;
    const fresh = await readChainlinkFeed({
      client,
      feed: '0x0000000000000000000000000000000000000003',
      maxAgeSeconds: 3600,
      nowSeconds: 1000,
    });
    assert.equal(fresh.stale, false);
    const gap = chainlinkGapBps(fresh, 1_990_000_000n);
    assert.equal(gap.gapBps, 50);
    const stale = await readChainlinkFeed({
      client,
      feed: '0x0000000000000000000000000000000000000003',
      maxAgeSeconds: 60,
      nowSeconds: 1000,
    });
    assert.equal(stale.stale, true);
  });
});

describe('Etherscan V2 core read', () => {
  it('calls the v2 endpoint with the chain id and accepts a valid result', async () => {
    let seen = '';
    const rows = await etherscanV2<{ hash: string }[]>({
      chainId: 1,
      module: 'account',
      action: 'txlist',
      params: { address: '0xabc' },
      apiKey: KEY,
      fetchImpl: async (input) => {
        seen = input;
        return reply({ status: '1', message: 'OK', result: [{ hash: '0x1' }] });
      },
    });
    assert.match(seen, /^https:\/\/api\.etherscan\.io\/v2\/api\?/);
    assert.match(seen, /chainid=1/);
    assert.match(seen, /address=0xabc/);
    assert.deepEqual(rows, [{ hash: '0x1' }]);
  });
});

describe('unwired API status', () => {
  it('names NodeCloud, NodeCore and Render as FAILED instead of inventing a shape', () => {
    assert.deepEqual(
      UNWIRED_APIS.map((row) => row.api),
      ['NodeCloud API', 'NodeCore API', 'Render API / hosting'],
    );
    for (const row of UNWIRED_APIS) assert.equal(row.status, 'FAILED');
    assert.match(UNWIRED_APIS[2].reason, /api-docs\.render\.com/);
  });
});
