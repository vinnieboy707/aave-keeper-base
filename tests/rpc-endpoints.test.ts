// PURPOSE: Test file that checks rpc endpoints.test for aave-keeper-base.
/**
 * The RPC endpoint rule: a default list holds only hosts that can serve
 * eth_getLogs, and the measured order is the order in the code.
 *
 * The numbers below come from the 23 Dec 2026 m345 host-latency sweep
 * (docs/research/latency-2026-12-23.md): 10 timed eth_blockNumber calls per
 * host from the Freebuff cloud runner, median round trip, rounded to the
 * nearest ms. Every listed host answered the chain id and can serve logs; a
 * host that refused or capped the log read is in `READS_ONLY_RPC`, and this
 * suite fails if one of those appears in a default list. The three Arbitrum
 * hosts answered on the same sweep (arb1.arbitrum.io 75 ms, then the two
 * publicnode hosts at 86 ms each), fastest healthy first.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ARBITRUM_CHAIN_ID, BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, READS_ONLY_RPC, chainEntries, chainEntry } from '../src/chains.js';
import { DEFAULT_RPC_URL } from '../src/config.js';

/** Measured 23 Dec 2026: log-capable order, median round trip in ms. */
const BASE_MEASURED = [
  { url: 'https://base.drpc.org', latencyMs: 52 },
  { url: 'https://gateway.tenderly.co/public/base', latencyMs: 74 },
  { url: 'https://base-rpc.publicnode.com', latencyMs: 83 },
  { url: 'https://base-mainnet.gateway.tatum.io', latencyMs: 118 },
  { url: 'https://base.daybreak-rpc.network', latencyMs: 188 },
  { url: 'https://rpc-base.blockmachine.io', latencyMs: 243 },
] as const;

/** Measured 23 Dec 2026: log-capable order, median round trip in ms. */
const MAINNET_MEASURED = [
  { url: 'https://eth.drpc.org', latencyMs: 48 },
  { url: 'https://rpc.flashbots.net', latencyMs: 71 },
  { url: 'https://mainnet.gateway.tenderly.co', latencyMs: 80 },
  { url: 'https://ethereum-rpc.publicnode.com', latencyMs: 83 },
  { url: 'https://eth.blocktailor.com', latencyMs: 147 },
] as const;

/** Measured 23 Dec 2026: log-capable order, median round trip in ms. */
const ARBITRUM_MEASURED = [
  { url: 'https://arb1.arbitrum.io/rpc', latencyMs: 75 },
  { url: 'https://arbitrum-one-rpc.publicnode.com', latencyMs: 86 },
  { url: 'https://arbitrum-rpc.publicnode.com', latencyMs: 86 },
] as const;

function urls(list: string): string[] {
  return list
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('the Base default list is the six measured endpoints, fastest first', () => {
  assert.deepEqual(urls(DEFAULT_RPC_URL), BASE_MEASURED.map((row) => row.url));
  const latencies = BASE_MEASURED.map((row) => row.latencyMs);
  assert.deepEqual(latencies, [...latencies].sort((a, b) => a - b), 'the order must follow the measured latency');
});

test('the mainnet entry lists the five measured endpoints, fastest first', () => {
  const entry = chainEntry(ETHEREUM_CHAIN_ID);
  assert.deepEqual(urls(entry.rpcUrl), MAINNET_MEASURED.map((row) => row.url));
  const latencies = MAINNET_MEASURED.map((row) => row.latencyMs);
  assert.deepEqual(latencies, [...latencies].sort((a, b) => a - b), 'the order must follow the measured latency');
});

test('the Arbitrum entry lists the three measured endpoints, fastest healthy first', () => {
  const entry = chainEntry(ARBITRUM_CHAIN_ID);
  assert.deepEqual(urls(entry.rpcUrl), ARBITRUM_MEASURED.map((row) => row.url));
  const latencies = ARBITRUM_MEASURED.map((row) => row.latencyMs);
  assert.deepEqual(latencies, [...latencies].sort((a, b) => a - b), 'the order must follow the measured latency');
  assert.ok(ARBITRUM_MEASURED.length >= 2, 'at least two healthy hosts are needed for failover');
});

test('no reads-only endpoint appears in any default list', () => {
  const readsOnly = new Set(READS_ONLY_RPC.map((entry) => entry.url));
  const lists: [string, string][] = [
    ['the Base default in src/config.ts', DEFAULT_RPC_URL],
    ...chainEntries().map((entry): [string, string] => [`the ${entry.name} entry in src/chains.ts`, entry.rpcUrl]),
  ];
  for (const [where, list] of lists) {
    for (const url of urls(list)) {
      assert.equal(readsOnly.has(url), false, `${where} lists ${url}, which cannot answer eth_getLogs`);
    }
  }
});

test('every reads-only endpoint names its chain and says why it cannot do logs', () => {
  assert.ok(READS_ONLY_RPC.length >= 4);
  for (const entry of READS_ONLY_RPC) {
    assert.ok(entry.chainId === BASE_CHAIN_ID || entry.chainId === ETHEREUM_CHAIN_ID, `${entry.url} has an unknown chain`);
    assert.match(entry.url, /^https:\/\//);
    assert.ok(entry.reason.length >= 20, `${entry.url} must carry the measured reason it cannot serve logs`);
    assert.match(entry.reason, /reads only/);
  }
});

test('npm run rpc:check exists and stays out of the build gate', () => {
  assert.ok(existsSync('scripts/rpc-check.ts'), 'the endpoint check script must exist');
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['rpc:check'], 'tsx scripts/rpc-check.ts');
  for (const name of ['verify', 'test', 'lint', 'check:config']) {
    const command = pkg.scripts[name] ?? '';
    assert.equal(command.includes('rpc:check'), false, `${name} must not run the network check`);
  }
});

test('.env.example records the measured endpoints with latency and date', () => {
  const env = readFileSync('.env.example', 'utf8');
  const line = env.split('\n').find((row) => row.startsWith('# RPC_URL='));
  assert.equal(line?.slice('# RPC_URL='.length), DEFAULT_RPC_URL, '.env.example and the Base default must be one list');
  assert.equal(
    env.split('\n').some((row) => row.startsWith('RPC_URL=')),
    false,
    '.env.example must not set RPC_URL: an active Base list would override the chain 1 default',
  );
  assert.ok(env.includes('23 Dec 2026'), '.env.example must date the measurement');

  for (const row of [...BASE_MEASURED, ...MAINNET_MEASURED, ...ARBITRUM_MEASURED]) {
    assert.ok(env.includes(row.url), `${row.url} is not recorded in .env.example`);
    const measured = new RegExp(`${escapeRegExp(row.url)}\\s+${row.latencyMs} ms`);
    assert.match(env, measured, `${row.url} must carry its measured latency in .env.example`);
  }

  for (const entry of READS_ONLY_RPC) {
    const host = new URL(entry.url).host;
    assert.ok(env.includes(host), `${host} must be named as reads-only in .env.example`);
  }
});

test('a log list that gains a reads-only host is refused by name', () => {
  // The check script must name the reason, not print a bare failure: assert the
  // source carries the rule so a rewrite of the script cannot drop it silently.
  const source = readFileSync('scripts/rpc-check.ts', 'utf8');
  assert.match(source, /READS_ONLY_RPC/);
  assert.match(source, /eth_getLogs/);
  assert.match(source, /process\.exitCode = 1/);
});
