// PURPOSE: Test file that checks write path.test for aave-keeper-base.
/**
 * Mainnet write path: one Flashbots Protect endpoint, fixed URL, no fallback.
 *
 * The test fails if the URL loses `blockRange=2`, gains `canRevert`, gains
 * `hint=calldata`, moves to another host, or if the write transport is put in a
 * fallback provider with a public RPC. Reads stay on the read RPC list.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createPublicClient } from 'viem';
import { createWriteTransport } from '../src/chain.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig } from '../src/config.js';
import {
  MAINNET_WRITE_URL,
  assertMainnetWriteUrl,
  mainnetWriteTransport,
  mainnetWriteUrlProblem,
} from '../src/write-path.js';

const GOOD = 'https://rpc.flashbots.net/fast?blockRange=2';

describe('the mainnet write URL', () => {
  it('is Flashbots Protect Fast Mode with blockRange=2 and no opt-ins', () => {
    assert.equal(MAINNET_WRITE_URL, GOOD);
    assert.equal(mainnetWriteUrlProblem(MAINNET_WRITE_URL), undefined);
    assert.doesNotThrow(() => assertMainnetWriteUrl(GOOD));
    const parsed = new URL(GOOD);
    assert.equal(parsed.searchParams.get('blockRange'), '2');
    assert.equal(parsed.searchParams.has('canRevert'), false);
    assert.equal(parsed.searchParams.has('hint'), false);
    const source = readFileSync('src/write-path.ts', 'utf8');
    assert.match(
      source,
      /export const MAINNET_WRITE_URL = 'https:\/\/rpc\.flashbots\.net\/fast\?blockRange=2';/,
      'the source constant must keep the exact write URL',
    );
    const doc = readFileSync('docs/FRONT-RUNNING.md', 'utf8');
    assert.match(doc, /https:\/\/rpc\.flashbots\.net\/fast\?blockRange=2/, 'the doc must name the write URL');
    assert.match(doc, /2026-12-23 22:02 PT/, 'the doc must carry the source read time');
    assert.match(doc, /no `canRevert`/, 'the doc must state that canRevert is off');
    assert.match(doc, /no `hint=calldata`/, 'the doc must state that hint=calldata is not used');
  });

  it('refuses every forbidden URL mutation', () => {
    const bad: Record<string, string> = {
      'missing blockRange': 'https://rpc.flashbots.net/fast',
      'default blockRange 25': 'https://rpc.flashbots.net/fast?blockRange=25',
      'canRevert=true': 'https://rpc.flashbots.net/fast?blockRange=2&canRevert=true',
      'canRevert=false': 'https://rpc.flashbots.net/fast?blockRange=2&canRevert=false',
      'hint=calldata': 'https://rpc.flashbots.net/fast?blockRange=2&hint=calldata',
      'hint=hash': 'https://rpc.flashbots.net/fast?blockRange=2&hint=hash',
      'plain endpoint': 'https://rpc.flashbots.net?blockRange=2',
      'public host': 'https://ethereum-rpc.publicnode.com/fast?blockRange=2',
      'wrong scheme': 'http://rpc.flashbots.net/fast?blockRange=2',
      'extra parameter': 'https://rpc.flashbots.net/fast?blockRange=2&foo=bar',
      'not a URL': 'not-a-url',
    };
    for (const [label, url] of Object.entries(bad)) {
      assert.notEqual(mainnetWriteUrlProblem(url), undefined, `${label} must be refused`);
      assert.throws(() => assertMainnetWriteUrl(url), /mainnet write refused/, `${label} must throw`);
    }
  });
});

describe('the mainnet write transport', () => {
  it('sends to the single Flashbots URL and fails loudly without falling back', async () => {
    const called: string[] = [];
    const okFetch: typeof fetch = async (input) => {
      called.push(String(input));
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const client = createPublicClient({
      chain: chainEntry(1).viemChain,
      transport: mainnetWriteTransport(1_000, okFetch),
    });
    assert.equal(await client.getChainId(), 1);
    assert.deepEqual(called, [GOOD], 'the write request goes to exactly one URL');

    const failed: string[] = [];
    const failFetch: typeof fetch = async (input) => {
      failed.push(String(input));
      return new Response('upstream unavailable', { status: 503 });
    };
    const failing = createPublicClient({
      chain: chainEntry(1).viemChain,
      transport: mainnetWriteTransport(1_000, failFetch),
    });
    await assert.rejects(() => failing.getChainId(), /HTTP request failed|Status: 503|503/);
    assert.equal(failed.length, 1, 'a failed write makes one attempt and never retries on another host');
    assert.deepEqual(failed, [GOOD], 'no public mempool host is ever called');
  });

  it('createWriteTransport routes mainnet writes to the single Flashbots endpoint', async () => {
    const saved = { CHAIN_ID: process.env.CHAIN_ID, RPC_URL: process.env.RPC_URL };
    process.env.CHAIN_ID = '1';
    process.env.RPC_URL = 'https://ethereum-rpc.publicnode.com';
    try {
      const cfg = loadConfig();
      const called: string[] = [];
      const fetchOnly: typeof fetch = async (input) => {
        called.push(String(input));
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      };
      const client = createPublicClient({
        chain: chainEntry(1).viemChain,
        transport: createWriteTransport(cfg, 1_000, chainEntry(1).viemChain, { fetchImpl: fetchOnly }),
      });
      assert.equal(await client.getChainId(), 1);
      assert.deepEqual(called, [GOOD], 'the mainnet wallet write goes to Flashbots only, not the public RPC');
    } finally {
      if (saved.CHAIN_ID === undefined) delete process.env.CHAIN_ID;
      else process.env.CHAIN_ID = saved.CHAIN_ID;
      if (saved.RPC_URL === undefined) delete process.env.RPC_URL;
      else process.env.RPC_URL = saved.RPC_URL;
    }
  });

  it('is never wrapped in a fallback provider and does not carry the read transport', () => {
    const writeSource = readFileSync('src/write-path.ts', 'utf8');
    assert.doesNotMatch(writeSource, /\bfallback\s*\(/, 'the write provider must not be a fallback');
    assert.doesNotMatch(writeSource, /rpcUrls/, 'the write provider must not use the read RPC list');
    assert.doesNotMatch(writeSource, /ethereum-rpc\.publicnode\.com|gateway\.tenderly\.co|eth\.drpc\.org/);
    const chainSource = readFileSync('src/chain.ts', 'utf8');
    const writeStart = chainSource.indexOf('export function createWriteTransport');
    const walletStart = chainSource.indexOf('export function createWallet');
    assert.ok(writeStart >= 0 && walletStart > writeStart, 'createWriteTransport and createWallet must exist');
    const writeBlock = chainSource.slice(writeStart, walletStart);
    assert.match(
      writeBlock,
      /if \(cfg\.chainId === ETHEREUM_CHAIN_ID\) return mainnetWriteTransport\(/,
      'mainnet writes must use the dedicated single transport',
    );
    assert.match(writeBlock, /return transport\(cfg, timeout, chain, runtime\);/);
    assert.doesNotMatch(writeBlock, /\bfallback\s*\(/, 'the write transport must not use a fallback provider');
    const walletBlock = chainSource.slice(walletStart);
    assert.match(walletBlock, /transport: createWriteTransport\(/, 'the wallet must use the write transport');
    assert.doesNotMatch(walletBlock, /transport: transport\(/, 'the wallet must not use the read transport');
    const clientStart = chainSource.indexOf('export function createClient');
    const clientBlock = chainSource.slice(clientStart, writeStart);
    assert.match(clientBlock, /transport: transport\(cfg, 20_000, chain, runtime\)/, 'reads stay on the read RPCs');
    assert.doesNotMatch(clientBlock, /mainnetWriteTransport/, 'reads must never use the Flashbots write provider');
  });

  it('sends the armed raw transaction through the wallet write transport, not the read client', () => {
    const keeper = readFileSync('src/keeper.ts', 'utf8');
    assert.match(
      keeper,
      /wallet\.sendRawTransaction\(\{ serializedTransaction: prepared\.serialized \}\)/,
      'the armed send must use the wallet write transport',
    );
    assert.doesNotMatch(
      keeper,
      /client\.sendRawTransaction\(/,
      'the armed send must not broadcast through a read RPC',
    );
  });
});

describe('the contract health-factor pre-check', () => {
  it('checks the borrower health factor first in both liquidation entry points', () => {
    const source = readFileSync('contracts/FlashLiquidator.sol', 'utf8');
    assert.match(source, /error BorrowerHealthy\(address user, uint256 healthFactor\);/);
    assert.match(source, /function getUserAccountData\(address user\)/);
    assert.match(source, /address\(pool\)\.staticcall\(abi\.encodeCall\(IAavePoolRoute\.getUserAccountData, \(user\)\)\);/);
    assert.match(source, /error HealthReadFailed\(\);/);
    assert.match(source, /if \(!ok \|\| data\.length < 192\) revert HealthReadFailed\(\);/);
    assert.match(source, /healthFactor := mload\(add\(data, 0xc0\)\)/);
    assert.match(source, /if \(healthFactor >= 1e18\) revert BorrowerHealthy\(user, healthFactor\);/);

    const liquidateStart = source.indexOf('function liquidate(Params calldata p)');
    const routeStart = source.indexOf('function liquidateRoute(LiquidationRoute calldata r)');
    const executeStart = source.indexOf('function execute(Route calldata route)');
    assert.ok(liquidateStart >= 0 && routeStart > liquidateStart && executeStart > routeStart);
    const liquidateBody = source.slice(liquidateStart, routeStart);
    const routeBody = source.slice(routeStart, executeStart);
    const firstAfterLiquidate = liquidateBody.slice(liquidateBody.indexOf('{') + 1).trimStart();
    const firstAfterRoute = routeBody.slice(routeBody.indexOf('{') + 1).trimStart();
    assert.ok(
      firstAfterLiquidate.startsWith('_requireLiquidatable(p.user);'),
      'liquidate must check the health factor as its first statement',
    );
    assert.ok(
      firstAfterRoute.startsWith('_liquidateRoute(r);'),
      'liquidateRoute must delegate to _liquidateRoute',
    );
    const helper = source.slice(source.indexOf('function _liquidateRoute('), executeStart);
    const firstAfterHelper = helper.slice(helper.indexOf('{') + 1).trimStart();
    assert.ok(
      firstAfterHelper.startsWith('_requireLiquidatable(r.user);'),
      '_liquidateRoute must check the health factor as its first statement',
    );
    const safety = readFileSync('contracts/test/FlashLiquidator.t.sol', 'utf8');
    const universal = readFileSync('contracts/test/UniversalLiquidation.t.sol', 'utf8');
    assert.match(safety, /function testHealthyBorrowerIsRejectedFirst\(\)/);
    assert.match(universal, /function testHealthyBorrowerRejectedFirstInLiquidateRoute\(\)/);
  });
});
