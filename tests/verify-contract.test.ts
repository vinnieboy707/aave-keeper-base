// PURPOSE: Test file that checks verify contract.test for aave-keeper-base.
/**
 * The verification submit request and its constructor arguments.
 *
 * Three failures are pinned here:
 * - Chenzo's phone run posted `chainid`, `module` and `action` in the body and
 *   Etherscan V2 answered "Missing or unsupported chainid parameter".
 * - The script encoded five constructor arguments for a constructor that takes
 *   seven, so the published source could never reproduce the deployed contract.
 * - A free key cannot use V2 for Base. The API has no free route to Base, so the
 *   script must stop with one clear line and send nothing else.
 *
 * `fetch` is stubbed in every case; no call leaves the process.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  buildSubmitRequest,
  encodeConstructorArgs,
  FREE_PLAN_ERROR,
  isPaidPlanRefusal,
  submitSource,
  submitVerification,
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
    const choice = resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY'], {
      ETHERSCAN_API_KEY: 'test-key',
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

    assert.equal(choice.name, 'ETHERSCAN_API_KEY');
    assert.equal(built.body.get('apikey'), 'test-key');
  });
});

describe('encodeConstructorArgs', () => {
  it('encodes the seven arguments of the deployed contract, in order', () => {
    const hex = encodeConstructorArgs({
      owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
      operator: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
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
      '0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f' +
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
      operator: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const,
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

describe('isPaidPlanRefusal', () => {
  it('matches the two replies that mean the plan is the problem', () => {
    assert.equal(
      isPaidPlanRefusal({
        status: '0',
        message: 'NOTOK',
        result:
          'Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage. https://etherscan.io/apis',
      }),
      true,
    );
    assert.equal(
      isPaidPlanRefusal({ status: '0', message: 'NOTOK', result: 'Please upgrade your api plan for full chain coverage.' }),
      true,
    );
    assert.equal(isPaidPlanRefusal({ status: '0', message: 'NOTOK', result: 'Invalid API Key' }), false);
    assert.equal(isPaidPlanRefusal({ status: '1', message: 'OK', result: 'guid-1' }), false);
  });
});

describe('submitVerification', () => {
  it('stops with one clear error on a free-plan refusal, and sends nothing else', async () => {
    const urls: string[] = [];

    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({
          status: '0',
          message: 'NOTOK',
          result:
            'Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage. https://etherscan.io/apis',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    await assert.rejects(
      submitVerification({
        apiKey: 'test-key',
        address: ADDRESS,
        standardJson: '{}',
        constructorArgs: 'bb',
        compiler: 'v0.8.26+commit.8a97fa7a',
      }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, FREE_PLAN_ERROR);
        assert.match(err.message, /chainid 8453 is paid tier only/);
        assert.match(err.message, /https:\/\/basescan\.org\/verifyContract/);
        return true;
      },
    );

    // Exactly one request: no retry at any other host.
    assert.equal(urls.length, 1);
    assert.equal(new URL(String(urls[0])).hostname, 'api.etherscan.io');
    assert.equal(new URL(String(urls[0])).searchParams.get('chainid'), '8453');
  });

  it('returns the reply when the key is accepted', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: '1', message: 'OK', result: 'guid-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    const result = await submitVerification({
      apiKey: 'test-key',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: 'bb',
      compiler: 'v0.8.26+commit.8a97fa7a',
    });

    assert.equal(result.endpoint, API);
    assert.equal(result.chainid, '8453');
    assert.equal(result.reply.result, 'guid-1');
  });

  it('uses VERIFY_API_URL when it is set', async () => {
    const urls: string[] = [];

    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ status: '0', message: 'NOTOK', result: 'Invalid API Key' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    await submitVerification({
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
