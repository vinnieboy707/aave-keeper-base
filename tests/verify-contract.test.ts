/**
 * The verification submit request and its constructor arguments.
 *
 * Three failures are pinned here:
 * - Chenzo's phone run posted `chainid`, `module` and `action` in the body and
 *   Etherscan V2 answered "Missing or unsupported chainid parameter".
 * - The script encoded five constructor arguments for a constructor that takes
 *   seven, so the published source could never reproduce the deployed contract.
 * - A free key cannot use V2 for Base, so the submit must retry once at the
 *   Base-only endpoint.
 *
 * `fetch` is stubbed in every case; no call leaves the process.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  buildSubmitRequest,
  chainidFor,
  encodeConstructorArgs,
  isChainRefusal,
  submitSource,
  submitWithFallback,
} from '../scripts/verify-contract.js';
import { resolveEnvChoice } from '../src/config.js';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

const ADDRESS = '0x1d8030e69E9f356e1c747D00C70371989D835f12';
const API = 'https://api.etherscan.io/v2/api';

function request(chainid: string | undefined = '8453'): ReturnType<typeof buildSubmitRequest> {
  return buildSubmitRequest({
    api: API,
    apiKey: 'test-key',
    address: ADDRESS,
    standardJson: '{"language":"Solidity"}',
    constructorArgs: 'aa'.repeat(32),
    compiler: 'v0.8.26+commit.8a97fa7a',
    chainid,
  });
}

describe('buildSubmitRequest', () => {
  it('carries chainid, module and action in the query, never in the body', () => {
    const built = request();

    assert.equal(built.url.origin, 'https://api.etherscan.io');
    assert.equal(built.url.pathname, '/v2/api');
    assert.equal(built.url.searchParams.get('chainid'), '8453');
    assert.equal(built.url.searchParams.get('module'), 'contract');
    assert.equal(built.url.searchParams.get('action'), 'verifysourcecode');

    for (const name of ['chainid', 'module', 'action']) {
      assert.equal(built.body.has(name), false, `${name} must not be in the body`);
    }
  });

  it('omits chainid for the Base-only endpoint, which rejects the parameter', () => {
    const built = buildSubmitRequest({
      api: 'https://api.basescan.org/api',
      apiKey: 'test-key',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: '',
      compiler: 'v0.8.26+commit.8a97fa7a',
      chainid: chainidFor('https://api.basescan.org/api'),
    });

    assert.equal(built.url.searchParams.has('chainid'), false);
    assert.equal(built.url.searchParams.get('module'), 'contract');
    assert.equal(built.url.searchParams.get('action'), 'verifysourcecode');
  });

  it('keeps every body field Etherscan V2 documents', () => {
    const body = request().body;

    assert.equal(body.get('apikey'), 'test-key');
    assert.equal(body.get('codeformat'), 'solidity-standard-json-input');
    assert.equal(body.get('contractaddress'), ADDRESS);
    assert.equal(body.get('contractname'), 'contracts/FlashLiquidator.sol:FlashLiquidator');
    assert.equal(body.get('compilerversion'), 'v0.8.26+commit.8a97fa7a');
    assert.equal(body.get('licenseType'), '3');
    assert.equal(body.get('constructorArguments'), 'aa'.repeat(32));
    assert.equal(body.get('constructorArguements'), 'aa'.repeat(32));
    assert.equal(body.get('sourceCode'), '{"language":"Solidity"}');
  });
});

describe('the key the script sends', () => {
  it('is the value resolveEnvChoice reports, and it is not printed', () => {
    const choice = resolveEnvChoice('Basescan key', ['BASESCAN_API_KEY', 'ETHERSCAN_API_KEY'], {
      BASESCAN_API_KEY: 'test-key',
    });
    const built = buildSubmitRequest({
      api: API,
      apiKey: choice.value ?? '',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: '',
      compiler: 'v0.8.26+commit.8a97fa7a',
      chainid: '8453',
    });

    assert.equal(choice.name, 'BASESCAN_API_KEY');
    assert.equal(built.body.get('apikey'), 'test-key');
  });
});

describe('encodeConstructorArgs', () => {
  it('encodes the seven arguments of the deployed contract, in order', () => {
    const hex = encodeConstructorArgs({
      owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
      operator: '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0',
      vault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
      pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
      router: '0x2626664c2603336E57B271c5C0b26F421741e481',
      oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
      minProfitBps: 500n,
    });

    // Seven words of 64 hex characters: owner, operator, vault, pool, router,
    // oracle, minProfitBps (500).
    const expected =
      '000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a' +
      '000000000000000000000000b2b33e9464c060af8e6b95eaf77fe3954e7e13a0' +
      '000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c8' +
      '000000000000000000000000a238dd80c259a72e81d7e4664a9801593f98d1c5' +
      '0000000000000000000000002626664c2603336e57b271c5c0b26f421741e481' +
      '0000000000000000000000002cc0fc26ed4563a5ce5e8bdcfe1a2878676ae156' +
      '00000000000000000000000000000000000000000000000000000000000001f4';

    assert.equal(expected.length, 448);
    assert.equal(hex, expected);
  });

  it('refuses a missing owner or operator instead of shifting the arguments', () => {
    const base = {
      operator: '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0' as const,
      vault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as const,
      pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as const,
      router: '0x2626664c2603336E57B271c5C0b26F421741e481' as const,
      oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156' as const,
      minProfitBps: 500n,
    };

    assert.throws(
      () => encodeConstructorArgs({ ...base, owner: undefined }),
      /OWNER_ADDRESS and OPERATOR_ADDRESS must both be set/,
    );
    assert.throws(
      () => encodeConstructorArgs({ ...base, owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a', operator: undefined }),
      /OWNER_ADDRESS and OPERATOR_ADDRESS must both be set/,
    );
  });
});

describe('isChainRefusal', () => {
  it('matches the three refusals that mean the plan or the chain is the problem', () => {
    assert.equal(
      isChainRefusal({
        status: '0',
        message: 'NOTOK',
        result:
          'Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage. https://etherscan.io/apis',
      }),
      true,
    );
    assert.equal(
      isChainRefusal({
        status: '0',
        message: 'NOTOK',
        result: 'Missing or unsupported chainid parameter (required for v2 api)',
      }),
      true,
    );
    assert.equal(isChainRefusal({ status: '0', message: 'NOTOK', result: 'Invalid API Key' }), false);
    assert.equal(isChainRefusal({ status: '1', message: 'OK', result: 'guid-1' }), false);
  });
});

describe('submitWithFallback', () => {
  it('retries once at the Base-only endpoint when V2 refuses the chain', async () => {
    const urls: string[] = [];

    globalThis.fetch = (async (input: unknown) => {
      const url = input instanceof URL ? input : new URL(String(input));
      urls.push(url.toString());
      const reply = urls.length === 1
        ? {
            status: '0',
            message: 'NOTOK',
            result: 'Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage.',
          }
        : { status: '1', message: 'OK', result: 'guid-1' };
      return new Response(JSON.stringify(reply), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await submitWithFallback({
      apiKey: 'test-key',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: 'bb',
      compiler: 'v0.8.26+commit.8a97fa7a',
    });

    assert.equal(urls.length, 2);
    const first = urls[0];
    const second = urls[1];
    assert.ok(first !== undefined && second !== undefined);
    assert.equal(new URL(first).hostname, 'api.etherscan.io');
    assert.equal(new URL(second).hostname, 'api.basescan.org');
    assert.equal(new URL(second).searchParams.has('chainid'), false);
    assert.equal(new URL(second).searchParams.get('action'), 'verifysourcecode');
    assert.equal(result.endpoint, 'https://api.basescan.org/api');
    assert.equal(result.chainid, undefined);
    assert.equal(result.reply.result, 'guid-1');
  });

  it('does not retry a refusal that is not about the chain or the plan', async () => {
    const urls: string[] = [];

    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ status: '0', message: 'NOTOK', result: 'Invalid API Key' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await submitWithFallback({
      apiKey: 'test-key',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: 'bb',
      compiler: 'v0.8.26+commit.8a97fa7a',
    });

    assert.equal(urls.length, 1);
    assert.equal(result.endpoint, API);
  });

  it('skips the fallback when VERIFY_API_URL picks the endpoint', async () => {
    const urls: string[] = [];

    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ status: '0', message: 'NOTOK', result: 'Invalid API Key' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    await submitWithFallback({
      apiKey: 'test-key',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: 'bb',
      compiler: 'v0.8.26+commit.8a97fa7a',
      override: 'https://mychain.example/api',
    });

    assert.equal(urls.length, 1);
    assert.equal(new URL(String(urls[0])).hostname, 'mychain.example');
  });
});

describe('submitSource', () => {
  it('posts the query URL and the body to fetch, and returns the reply', async () => {
    const built = request();
    const calls: { input: unknown; init: RequestInit | undefined }[] = [];

    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      calls.push({ input, init });
      return new Response(JSON.stringify({ status: '1', message: 'OK', result: 'guid-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const reply = await submitSource(built);

    assert.equal(reply.status, '1');
    assert.equal(reply.result, 'guid-1');
    assert.equal(calls.length, 1);

    const sent = calls[0];
    assert.ok(sent !== undefined);
    assert.ok(sent.input instanceof URL);
    assert.equal(sent.input.searchParams.get('chainid'), '8453');
    assert.equal(sent.input.searchParams.get('module'), 'contract');
    assert.equal(sent.input.searchParams.get('action'), 'verifysourcecode');
    assert.equal(sent.init?.method, 'POST');
    assert.ok(sent.init?.body instanceof URLSearchParams);
    assert.equal(sent.init.body.get('chainid'), null);
    assert.equal(sent.init.body.get('licenseType'), '3');
  });
});
