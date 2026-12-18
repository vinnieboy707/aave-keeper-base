/**
 * The RPC endpoint rule: a default list holds only hosts that can serve
 * eth_getLogs, and the measured order is the order in the code.
 *
 * The sweep these numbers come from ran on 14 Dec 2026: 32 public endpoints,
 * each asked for `eth_chainId` and a real 100-block `eth_getLogs` over the
 * chain's Aave Pool. The 18 Dec 2026 rpc-health rerun and direct log probe
 * added five more log-capable hosts. The seven Base hosts and five mainnet
 * hosts below are the ones that answered both, listed fastest first with the
 * existing hosts in their measured relative order. A host that answered reads
 * but refused or capped the log read is in `READS_ONLY_RPC`, and this suite
 * fails if one of those appears in a default list.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, READS_ONLY_RPC, chainEntries, chainEntry } from '../src/chains.js';
import { DEFAULT_RPC_URL } from '../src/config.js';

/** Measured 14 Dec 2026 (existing) and 18 Dec 2026 (added): log-capable order. */
const BASE_MEASURED = [
  { url: 'https://rpc-base.blockmachine.io', latencyMs: 114 },
  { url: 'https://base.drpc.org', latencyMs: 133 },
  { url: 'https://base-mainnet.gateway.tatum.io', latencyMs: 145 },
  { url: 'https://base-rpc.blockreq.com/v1/rpc/public', latencyMs: 149 },
  { url: 'https://gateway.tenderly.co/public/base', latencyMs: 177 },
  { url: 'https://base-rpc.publicnode.com', latencyMs: 187 },
  { url: 'https://base.daybreak-rpc.network', latencyMs: 226 },
] as const;

/** Measured 14 Dec 2026 (existing) and 18 Dec 2026 (added): log-capable order. */
const MAINNET_MEASURED = [
  { url: 'https://mainnet.gateway.tenderly.co', latencyMs: 159 },
  { url: 'https://eth.drpc.org', latencyMs: 217 },
  { url: 'https://rpc.flashbots.net', latencyMs: 226 },
  { url: 'https://ethereum-rpc.publicnode.com', latencyMs: 254 },
  { url: 'https://eth.blocktailor.com', latencyMs: 276 },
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

test('the Base default list is the seven measured endpoints, fastest first', () => {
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
  assert.ok(env.includes('14 Dec 2026'), '.env.example must date the measurement');

  for (const row of [...BASE_MEASURED, ...MAINNET_MEASURED]) {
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
