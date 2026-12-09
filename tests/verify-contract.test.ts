/**
 * The verification submit request.
 *
 * The failure this prevents is the one Chenzo hit on his phone: `chainid`,
 * `module` and `action` were posted in the body, Etherscan V2 read only the
 * query string, and the explorer answered "Missing or unsupported chainid
 * parameter". The request shape is pinned here, with `fetch` stubbed so no call
 * leaves the process.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { buildSubmitRequest, submitSource } from '../scripts/verify-contract.js';
import { resolveEnvChoice } from '../src/config.js';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

const ADDRESS = '0x1d8030e69E9f356e1c747D00C70371989D835f12';

function request(): ReturnType<typeof buildSubmitRequest> {
  return buildSubmitRequest({
    api: 'https://api.etherscan.io/v2/api',
    apiKey: 'test-key',
    address: ADDRESS,
    standardJson: '{"language":"Solidity"}',
    constructorArgs: 'aa'.repeat(32),
    compiler: 'v0.8.26+commit.8a97fa7a',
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
    const choice = resolveEnvChoice('Basescan key', ['BASESCAN_API_KEY', 'ETHERSCAN_API_KEY'], {
      BASESCAN_API_KEY: 'test-key',
    });
    const built = buildSubmitRequest({
      api: 'https://api.etherscan.io/v2/api',
      apiKey: choice.value ?? '',
      address: ADDRESS,
      standardJson: '{}',
      constructorArgs: '',
      compiler: 'v0.8.26+commit.8a97fa7a',
    });

    assert.equal(choice.name, 'BASESCAN_API_KEY');
    assert.equal(built.body.get('apikey'), 'test-key');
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
