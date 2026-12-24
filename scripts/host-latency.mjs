#!/usr/bin/env node
/**
 * m345 host latency sweep: a read-only speed test of every RPC host and API
 * provider this repository lists or calls.
 *
 *   npm run latency:hosts
 *
 * For each host: a chain/identity check, then at least 10 timed read calls.
 * Each call records time to first byte (response headers) and full round trip
 * (headers plus body) with the monotonic clock. Results carry n, median (p50),
 * p95, min, max, status OK or FAILED, the reason, the fix and the PT read time.
 *
 * Rules:
 *  - Read only: no signature, no transaction, no bundle, no alert and no write
 *    to any remote service.
 *  - Every host is paced under its documented limit or a conservative default.
 *    The first limit answer (HTTP 429 or a limit/quota message) makes the script
 *    back off for LIMIT_BACKOFF_MS and stop that host.
 *  - A missing key is FAILED with the reason and the fix, with no timing. It is
 *    never shown as 0 ms and never as a success.
 *  - No key value is printed or written: every URL is reduced to a safe form and
 *    every error line is scrubbed of the secret values in the environment.
 *  - The machine file is state/latency.json; a committed copy is written to
 *    data/host-latency-2026-12-23.json so a fresh clone carries the measurement.
 *
 * Options:
 *   --only <id,id>   run only these probe ids (comma separated)
 *   --out <path>     override the committed machine copy path
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const MIN_CALLS = 10;
const TIMEOUT_MS = 8_000;
const LIMIT_BACKOFF_MS = 5_000;
const RETRY_WAIT_MS = 1_000;
const SOL_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const CHAINLINK_FEED = '0x5424384b256154046e9667ddfaaa5e550145215e';
const AAVE_POOL_BASE = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
const STATE_PATH = 'state/latency.json';
const COMMITTED_PATH = 'data/host-latency-2026-12-23.json';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round1 = (value) => Math.round(value * 10) / 10;
const firstLine = (err) => (err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err));

const PT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});
function formatPt(date = new Date()) {
  const parts = PT_FORMAT.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

/** Same interpolation as src/latency.ts percentiles(). */
function percentiles(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const at = (fraction) => {
    const position = (sorted.length - 1) * fraction;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const low = sorted[lower] ?? 0;
    const high = sorted[upper] ?? low;
    return low + (high - low) * (position - lower);
  };
  const n = sorted.length;
  return {
    n,
    p50: round1(at(0.5)),
    p95: round1(at(0.95)),
    min: round1(sorted[0] ?? 0),
    max: round1(sorted[n - 1] ?? 0),
  };
}

/** Load the workspace .env.local for keyed endpoints only; never printed. */
function loadLocalEnv() {
  if (!existsSync('.env.local')) return;
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match) continue;
    const name = match[1];
    let value = (match[2] ?? '').trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if ((process.env[name] ?? '') === '') process.env[name] = value;
  }
}

const secrets = new Set();
function collectSecrets() {
  const add = (value) => {
    if (typeof value === 'string' && value.length >= 6) secrets.add(value);
  };
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && /KEY|TOKEN|SECRET|PASS|PRIVATE|AUTH|RDPC/i.test(name)) add(value);
  }
  for (const name of ['RPC_URL', 'BASE_RPC_URL', 'BASE_WSS_URL', 'ARBITRUM_WSS_URL', 'DRPC_ARB_WSS_URL', 'WS_RPC_URL', 'BASE_WS_RPC_URL']) {
    const raw = process.env[name];
    if (raw === undefined || raw === '') continue;
    for (const part of raw.split(',')) {
      try {
        const url = new URL(part.trim());
        if (url.username !== '') add(url.username);
        if (url.password !== '') add(url.password);
        for (const value of url.searchParams.values()) add(value);
        for (const segment of url.pathname.split('/')) if (segment.length >= 16) add(segment);
      } catch {
        // strict: an unparseable URL contributes no secret pattern
      }
    }
  }
}

function scrub(text) {
  let out = String(text ?? '');
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) out = out.split(secret).join('***');
  out = out.replace(/([?&](?:apikey|api_key|key|token|secret|access_token)=)[^&\s"'<>|]+/gi, '$1***');
  out = out.replace(/(Authorization\s*[:=]\s*(?:Bearer|Apikey)\s*)[^\s"',;|]+/gi, '$1***');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer ***');
  out = out.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '***');
  return out;
}

/** A URL reduced to protocol, host and a safe path. No query values, no keys. */
function safeUrl(raw) {
  try {
    const url = new URL(raw);
    const path = url.pathname
      .split('/')
      .map((segment) => (segment.length >= 16 ? '***' : segment))
      .join('/');
    const range = url.searchParams.get('blockRange');
    const query = range === null ? '' : `?blockRange=${encodeURIComponent(range)}`;
    const safePath = path === '/' && query === '' ? '' : path;
    return `${url.protocol}//${url.host}${safePath}${query}`;
  } catch {
    // strict: an unparseable URL is shown as a placeholder, never echoed
    return '[invalid url]';
  }
}

function hostOf(raw) {
  try {
    return new URL(raw).host;
  } catch {
    // strict: an unparseable URL has no host to name
    return 'invalid-url';
  }
}

function isLimitResponse(status, text) {
  if (status === 429) return true;
  return /rate.?limit|too many requests|capacity limit|quota|compute units.*exceed|limit exceeded|invalid jwt|unauthorized/i.test(
    String(text ?? '').slice(0, 2000),
  );
}

async function timedFetch(url, init) {
  const started = performance.now();
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const ttfb = performance.now() - started;
  const text = await response.text();
  const rtt = performance.now() - started;
  return { status: response.status, ok: response.ok, text, ttfb, rtt };
}

function jsonRpcInit(method, params = []) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  };
}

function addEnvRpcProbes(list) {
  const add = (envName, label, chain, chainId, rankGroup) => {
    const raw = (process.env[envName] ?? '').trim();
    if (raw === '') return;
    for (const part of raw.split(',').map((item) => item.trim()).filter((item) => item !== '')) {
      let url;
      try {
        url = new URL(part);
      } catch {
        // strict: an unparseable env RPC is recorded as a FAILED probe, never called
        list.push({
          kind: 'skip',
          id: `env-${envName.toLowerCase()}-bad`,
          label: `${envName} (invalid URL)`,
          category: 'RPC',
          chain,
          host: 'unparseable',
          url: '[invalid url]',
          source: `${envName} in the workspace environment`,
          reason: `${envName} is not a valid URL`,
          fix: `Set ${envName} to a valid https:// or wss:// RPC URL for ${chain}.`,
          keyed: true,
        });
        continue;
      }
      const kind = url.protocol === 'wss:' || url.protocol === 'ws:' ? 'rpc-ws' : 'rpc-http';
      list.push({
        kind,
        id: `env-${envName.toLowerCase()}`,
        label: `${envName} (workspace env${kind === 'rpc-ws' ? ', websocket' : ''})`,
        category: 'RPC',
        chain,
        url: part,
        displayUrl: safeUrl(part),
        expectedChainId: chainId,
        intervalMs: kind === 'rpc-ws' ? 250 : 300,
        rankGroup,
        keyed: true,
        source: `${envName} in the workspace environment (never printed)`,
        methodLabel: kind === 'rpc-ws' ? 'websocket open + eth_blockNumber' : 'eth_blockNumber',
        note: 'Keyed endpoint. The value is scrubbed and never printed; the host alone is shown.',
      });
    }
  };
  add('RPC_URL', 'RPC_URL', 'configured chain (RPC_URL)', 42161, null);
  add('BASE_RPC_URL', 'BASE_RPC_URL', 'Base', 8453, null);
  add('BASE_WSS_URL', 'BASE_WSS_URL', 'Base', 8453, null);
  add('ARBITRUM_WSS_URL', 'ARBITRUM_WSS_URL', 'Arbitrum One', 42161, null);
  add('DRPC_ARB_WSS_URL', 'DRPC_ARB_WSS_URL', 'Arbitrum One', 42161, null);
  add('WS_RPC_URL', 'WS_RPC_URL', 'Ethereum mainnet', 1, null);
  add('BASE_WS_RPC_URL', 'BASE_WS_RPC_URL', 'Base', 8453, null);
}

function apiCheck(id, status, text) {
  if (status < 200 || status >= 300) return { ok: false, reason: `HTTP ${status}` };
  if (id === 'etherscan-v2') {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      // strict: an unparseable answer is a named failure, never a success
      return { ok: false, reason: 'the body was not JSON' };
    }
    if (body.status === '1' && typeof body.result === 'string') return { ok: true };
    return {
      ok: false,
      reason: `status ${String(body.status)} ${String(body.message ?? '')}: ${scrub(String(body.result ?? '')).slice(0, 120)}`,
    };
  }
  if (id === 'jupiter-v2' || id === 'jupiter-v1') {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      // strict: an unparseable answer is a named failure, never a success
      return { ok: false, reason: 'the body was not JSON' };
    }
    if (typeof body.outAmount === 'string' && body.outAmount !== '') return { ok: true };
    if (id === 'jupiter-v2' && typeof body.inAmount === 'string' && body.inAmount !== '') return { ok: true };
    return { ok: false, reason: 'the answer carries no outAmount' };
  }
  if (id === 'chainlink-directory') {
    try {
      const body = JSON.parse(text);
      if (Array.isArray(body) && body.length > 100) return { ok: true };
      return { ok: false, reason: 'the feed directory was not a list of feeds' };
    } catch {
      // strict: an unparseable answer is a named failure, never a success
      return { ok: false, reason: 'the body was not JSON' };
    }
  }
  if (id === 'ntfy-health') {
    try {
      const body = JSON.parse(text);
      if (body.healthy === true) return { ok: true };
      return { ok: false, reason: 'health answer is not healthy' };
    } catch {
      // strict: an unparseable answer is a named failure, never a success
      return { ok: false, reason: 'the body was not JSON' };
    }
  }
  if (id === 'balancer-api') {
    try {
      const body = JSON.parse(text);
      if (body !== null && typeof body === 'object') return { ok: true };
      return { ok: false, reason: 'the answer was not a JSON object' };
    } catch {
      // strict: an unparseable answer is a named failure, never a success
      return { ok: false, reason: 'the body was not JSON' };
    }
  }
  if (id === 'cf-cloud-brain') {
    return { ok: false, reason: `HTTP ${status} with no JSON status route (the worker route was not found)` };
  }
  if (id === 'supabase-reachability' || id === 'cf-relay-reachability') {
    // Reachability only: an HTTP answer is a network sample, and the probe
    // stays FAILED because the authenticated call cannot be made without a key.
    return { ok: true };
  }
  return { ok: true };
}

function buildProbes(chainlinkHostUrl) {
  const list = [];
  const rpc = (spec) =>
    list.push({
      kind: 'rpc-http',
      category: 'RPC',
      methodLabel: 'eth_blockNumber',
      intervalMs: 300,
      rankGroup: null,
      keyed: false,
      ...spec,
    });
  const sol = (spec) =>
    list.push({
      kind: 'solana-http',
      category: 'RPC',
      methodLabel: 'getSlot',
      intervalMs: 250,
      rankGroup: null,
      keyed: false,
      ...spec,
    });
  const ws = (spec) =>
    list.push({
      kind: 'rpc-ws',
      category: 'RPC',
      methodLabel: 'websocket open + eth_blockNumber',
      intervalMs: 250,
      rankGroup: null,
      keyed: false,
      ...spec,
    });
  const api = (spec) =>
    list.push({
      kind: 'api-http',
      category: 'API',
      intervalMs: 400,
      rankGroup: null,
      keyed: false,
      maxCalls: MIN_CALLS,
      ...spec,
    });
  const skip = (spec) => list.push({ kind: 'skip', category: 'API', ...spec });

  // ---- Base (8453) HTTP read hosts -------------------------------------------
  rpc({
    id: 'base-blockmachine',
    label: 'Blockmachine (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://rpc-base.blockmachine.io',
    intervalMs: 1_100,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-drpc',
    label: 'dRPC (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://base.drpc.org',
    intervalMs: 120,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-tatum',
    label: 'Tatum (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://base-mainnet.gateway.tatum.io',
    intervalMs: 15_000,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list); documented 5 requests/min without a key',
    note: 'Keyless RPC Gateway limit is 5 requests per rolling minute per IP; paced at one call per 15 s so the chain check plus 10 calls stay under it.',
  });
  rpc({
    id: 'base-blockreq',
    label: 'Blockreq (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://base-rpc.blockreq.com/v1/rpc/public',
    intervalMs: 200,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-tenderly',
    label: 'Tenderly (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://gateway.tenderly.co/public/base',
    intervalMs: 400,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-publicnode',
    label: 'PublicNode (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://base-rpc.publicnode.com',
    intervalMs: 250,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-daybreak',
    label: 'Daybreak (Base)',
    chain: 'Base',
    expectedChainId: 8453,
    url: 'https://base.daybreak-rpc.network',
    intervalMs: 300,
    rankGroup: 'base-default',
    source: 'src/config.ts DEFAULT_RPC_URL (Base default list)',
  });
  rpc({
    id: 'base-official',
    label: 'Base official RPC',
    chain: 'Base (reads only)',
    expectedChainId: 8453,
    url: 'https://mainnet.base.org',
    intervalMs: 250,
    source: 'src/chains.ts READS_ONLY_RPC',
    note: 'Reads only: refuses eth_getLogs on 8453; never a default fallback.',
  });
  rpc({
    id: 'base-1rpc',
    label: '1RPC (Base)',
    chain: 'Base (reads only)',
    expectedChainId: 8453,
    url: 'https://1rpc.io/base',
    intervalMs: 300,
    source: 'src/chains.ts READS_ONLY_RPC',
    note: 'Reads only: caps eth_getLogs to 50 blocks; never a default fallback.',
  });
  rpc({
    id: 'base-meowrpc',
    label: 'MeowRPC (Base)',
    chain: 'Base (reads only)',
    expectedChainId: 8453,
    url: 'https://base.meowrpc.com',
    intervalMs: 300,
    source: 'src/chains.ts READS_ONLY_RPC',
    note: 'Reads only: answers no eth_getLogs; never a default fallback.',
  });

  // ---- Ethereum mainnet (1) HTTP hosts ---------------------------------------
  rpc({
    id: 'ethereum-tenderly',
    label: 'Tenderly (Ethereum mainnet)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://mainnet.gateway.tenderly.co',
    intervalMs: 400,
    rankGroup: 'ethereum-default',
    source: 'src/chains.ts Ethereum entry rpcUrl',
  });
  rpc({
    id: 'ethereum-drpc',
    label: 'dRPC (Ethereum mainnet)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://eth.drpc.org',
    intervalMs: 120,
    rankGroup: 'ethereum-default',
    source: 'src/chains.ts Ethereum entry rpcUrl',
  });
  rpc({
    id: 'ethereum-flashbots-read',
    label: 'Flashbots Protect (Ethereum read host)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://rpc.flashbots.net',
    intervalMs: 650,
    rankGroup: 'ethereum-default',
    source: 'src/chains.ts Ethereum entry rpcUrl',
    note: 'Read host only. The mainnet write path is the separate /fast?blockRange=2 row.',
  });
  rpc({
    id: 'ethereum-publicnode',
    label: 'PublicNode (Ethereum mainnet)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://ethereum-rpc.publicnode.com',
    intervalMs: 250,
    rankGroup: 'ethereum-default',
    source: 'src/chains.ts Ethereum entry rpcUrl',
  });
  rpc({
    id: 'ethereum-blocktailor',
    label: 'Blocktailor (Ethereum mainnet)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://eth.blocktailor.com',
    intervalMs: 1_100,
    rankGroup: 'ethereum-default',
    source: 'src/chains.ts Ethereum entry rpcUrl',
  });
  rpc({
    id: 'ethereum-1rpc',
    label: '1RPC (Ethereum mainnet)',
    chain: 'Ethereum mainnet (reads only)',
    expectedChainId: 1,
    url: 'https://1rpc.io/eth',
    intervalMs: 300,
    source: 'src/chains.ts READS_ONLY_RPC',
    note: 'Reads only: caps eth_getLogs to 50 blocks; never a default fallback.',
  });
  rpc({
    id: 'ethereum-cloudflare',
    label: 'Cloudflare Ethereum gateway',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://cloudflare-eth.com',
    intervalMs: 300,
    source: 'src/borrowers.ts mainnet borrow log fallback; docs/KEYS.md',
    note: 'Recorded borrow-log fallback host; no log read in this sweep.',
  });
  rpc({
    id: 'ethereum-blastapi',
    label: 'Blast API (Ethereum mainnet)',
    chain: 'Ethereum mainnet',
    expectedChainId: 1,
    url: 'https://eth-mainnet.public.blastapi.io',
    intervalMs: 300,
    source: 'scripts/borrower-buckets-scan.mjs, scripts/borrower-buckets-enrich.mjs, scripts/borrower-buckets-quotes.mjs',
    note: 'Public host used by the borrower-bucket scripts.',
  });
  rpc({
    id: 'ethereum-flashbots-write',
    label: 'Flashbots Protect Fast (mainnet write path, read probe only)',
    chain: 'Ethereum mainnet (write)',
    expectedChainId: 1,
    url: 'https://rpc.flashbots.net/fast?blockRange=2',
    intervalMs: 650,
    source: 'src/write-path.ts MAINNET_WRITE_URL (fixed for every mainnet write)',
    note: 'Write path: fixed /fast?blockRange=2, single endpoint, no public fallback. This probe is a read-only eth_blockNumber; no write is sent and the URL is not changed.',
  });
  list.push({
    kind: 'rpc-reach',
    id: 'ethereum-relay-flashbots',
    label: 'Flashbots relay (bundle submit)',
    category: 'RPC',
    chain: 'Ethereum mainnet (write)',
    url: 'https://relay.flashbots.net',
    displayUrl: 'https://relay.flashbots.net',
    intervalMs: 600,
    rankGroup: null,
    keyed: false,
    source: 'src/bundle.ts BUNDLE_RELAYS',
    methodLabel: 'web3_clientVersion (read-only reachability; no bundle sent)',
    note: 'Write-only relay. The probe sends a read-only method and counts any JSON-RPC answer; no bundle or transaction is sent.',
  });
  list.push({
    kind: 'rpc-reach',
    id: 'ethereum-relay-titan',
    label: 'Titan builder relay (bundle submit)',
    category: 'RPC',
    chain: 'Ethereum mainnet (write)',
    url: 'https://rpc.titanbuilder.xyz',
    displayUrl: 'https://rpc.titanbuilder.xyz',
    intervalMs: 600,
    rankGroup: null,
    keyed: false,
    source: 'src/bundle.ts BUNDLE_RELAYS',
    methodLabel: 'web3_clientVersion (read-only reachability; no bundle sent)',
    note: 'Write-only relay. The probe sends a read-only method and counts any JSON-RPC answer; no bundle or transaction is sent.',
  });

  // ---- Arbitrum One (42161) HTTP hosts ---------------------------------------
  rpc({
    id: 'arbitrum-official',
    label: 'Arbitrum official RPC (arb1)',
    chain: 'Arbitrum One',
    expectedChainId: 42161,
    url: 'https://arb1.arbitrum.io/rpc',
    intervalMs: 250,
    rankGroup: 'arbitrum-default',
    source: 'src/chains.ts Arbitrum entry rpcUrl; src/arbitrage.ts rpcHost',
  });
  rpc({
    id: 'arbitrum-publicnode-one',
    label: 'PublicNode (Arbitrum One)',
    chain: 'Arbitrum One',
    expectedChainId: 42161,
    url: 'https://arbitrum-one-rpc.publicnode.com',
    intervalMs: 250,
    rankGroup: 'arbitrum-default',
    source: 'src/multichain.ts NATIVE_CHAINS; scripts/eyes-scan.ts SECOND_HOSTS',
  });
  rpc({
    id: 'arbitrum-publicnode',
    label: 'PublicNode (Arbitrum alias)',
    chain: 'Arbitrum One',
    expectedChainId: 42161,
    url: 'https://arbitrum-rpc.publicnode.com',
    intervalMs: 250,
    rankGroup: 'arbitrum-default',
    source: 'docs/research/chain-integrations-2026-12-23.md live read host',
  });

  // ---- Multi-chain native balance hosts --------------------------------------
  rpc({
    id: 'optimism-publicnode',
    label: 'PublicNode (Optimism)',
    chain: 'Optimism',
    expectedChainId: 10,
    url: 'https://optimism-rpc.publicnode.com',
    intervalMs: 250,
    source: 'src/multichain.ts NATIVE_CHAINS',
  });
  rpc({
    id: 'polygon-publicnode',
    label: 'PublicNode (Polygon)',
    chain: 'Polygon',
    expectedChainId: 137,
    url: 'https://polygon-bor-rpc.publicnode.com',
    intervalMs: 250,
    source: 'src/multichain.ts NATIVE_CHAINS',
  });
  rpc({
    id: 'bsc-publicnode',
    label: 'PublicNode (BNB Chain)',
    chain: 'BNB Chain',
    expectedChainId: 56,
    url: 'https://bsc-rpc.publicnode.com',
    intervalMs: 250,
    source: 'src/multichain.ts NATIVE_CHAINS',
  });

  // ---- Solana ----------------------------------------------------------------
  sol({
    id: 'solana-mainnet',
    label: 'Solana mainnet RPC (official)',
    chain: 'Solana',
    url: 'https://api.mainnet.solana.com',
    intervalMs: 250,
    source: 'src/chains.ts SOLANA_CHAIN.rpcUrl; config/solana/chain.json',
  });
  sol({
    id: 'solana-beta',
    label: 'Solana mainnet-beta RPC (older name)',
    chain: 'Solana',
    url: 'https://api.mainnet-beta.solana.com',
    intervalMs: 250,
    source: 'config/solana/chain.json notes; .claude skill docs/CLOUD-RESOURCES.md',
    note: 'Older endpoint name kept in the shared skill doc; not the chains.ts default.',
  });
  api({
    id: 'jupiter-v2',
    label: 'Jupiter Swap V2 order (keyless)',
    chain: 'Solana',
    url: `https://api.jup.ag/swap/v2/order?inputMint=${SOL_MINT}&outputMint=${USDC_MINT}&amount=1000000000`,
    displayUrl: 'https://api.jup.ag/swap/v2/order',
    intervalMs: 2_100,
    source: 'src/chains.ts SOLANA_CHAIN.jupiterQuoteUrl; config/solana/chain.json',
    methodLabel: 'GET /swap/v2/order (1 SOL -> USDC quote)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    note: 'Keyless limit 0.5 requests/second; paced at one call per 2.1 s.',
  });
  api({
    id: 'jupiter-v1',
    label: 'Jupiter Swap V1 quote (keyless, lite-api)',
    chain: 'Solana',
    url: `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MINT}&amount=1000000000&slippageBps=30`,
    displayUrl: 'https://lite-api.jup.ag/swap/v1/quote',
    intervalMs: 2_100,
    source: 'src/api-clients.ts jupiterQuote (V1 legacy endpoint)',
    methodLabel: 'GET /swap/v1/quote (1 SOL -> USDC quote)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    note: 'V1 quote is superseded by V2 in the docs but remains wired in src/api-clients.ts; paced at 2.1 s.',
  });

  // ---- Websocket hosts -------------------------------------------------------
  ws({
    id: 'ws-ethereum-drpc',
    label: 'dRPC (Ethereum head socket)',
    chain: 'Ethereum mainnet',
    url: 'wss://eth.drpc.org',
    displayUrl: 'wss://eth.drpc.org',
    expectedChainId: 1,
    source: 'src/phone-command.ts WS_RPC_URL default; src/config.ts derived wss twin of eth.drpc.org',
  });
  ws({
    id: 'ws-base-publicnode',
    label: 'PublicNode (Base websocket)',
    chain: 'Base',
    url: 'wss://base-rpc.publicnode.com',
    displayUrl: 'wss://base-rpc.publicnode.com',
    expectedChainId: 8453,
    source: '.env.example keyless Base sockets',
  });
  ws({
    id: 'ws-base-tenderly',
    label: 'Tenderly (Base websocket)',
    chain: 'Base',
    url: 'wss://base.gateway.tenderly.co',
    displayUrl: 'wss://base.gateway.tenderly.co',
    expectedChainId: 8453,
    source: '.env.example keyless Base sockets',
  });
  ws({
    id: 'ws-base-drpc',
    label: 'dRPC (Base websocket)',
    chain: 'Base',
    url: 'wss://base.drpc.org',
    displayUrl: 'wss://base.drpc.org',
    expectedChainId: 8453,
    source: '.env.example keyless Base sockets',
  });
  addEnvRpcProbes(list);

  // ---- APIs ------------------------------------------------------------------
  api({
    id: 'etherscan-v2',
    label: 'Etherscan V2 (api.etherscan.io)',
    chain: 'Base (chain 8453) / multi-chain',
    url: buildEtherscanUrl(),
    displayUrl: 'https://api.etherscan.io/v2/api',
    intervalMs: 500,
    note: 'Free plan limit is 3 calls per second; paced at one call per 0.5 s. Base (chain 8453) is paid-only on Etherscan V2, so a free key gets a chain-tier refusal.',
    source: 'src/api-clients.ts etherscanV2; scripts/keys-check.ts checkExplorer (getabi on the Aave Pool, chain 8453)',
    methodLabel: 'GET contract/getabi (Aave Pool, chain 8453)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    skip: (process.env.ETHERSCAN_API_KEY ?? '').trim() === ''
      ? {
          reason: 'ETHERSCAN_API_KEY is not set in this workspace; no request was made',
          fix: 'Save ETHERSCAN_API_KEY in project secrets (Settings -> Project settings -> Secrets) or the user secrets file, then rerun npm run latency:hosts.',
        }
      : undefined,
  });
  api({
    id: 'chainlink-directory',
    label: 'Chainlink reference data directory (feeds-mainnet.json)',
    chain: 'Ethereum mainnet (reference data)',
    url: 'https://reference-data-directory.vercel.app/feeds-mainnet.json',
    displayUrl: 'https://reference-data-directory.vercel.app/feeds-mainnet.json',
    intervalMs: 500,
    source: 'src/mainnet-oracle.mjs CHAINLINK_REFERENCE_DIRECTORY',
    methodLabel: 'GET feeds-mainnet.json',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
  });
  if (chainlinkHostUrl === undefined) {
    skip({
      id: 'chainlink-onchain',
      label: 'Chainlink price feed (on-chain latestRoundData)',
      chain: 'Ethereum mainnet (on-chain)',
      host: 'no healthy Ethereum RPC host',
      url: '[none]',
      source: 'src/api-clients.ts readChainlinkFeed; src/mainnet-oracle.mjs CHAINLINK_HEARTBEATS',
      reason: 'no healthy Ethereum RPC host was available to carry the eth_call',
      fix: 'Restore a healthy Ethereum RPC host, then rerun npm run latency:hosts.',
    });
  } else {
    list.push({
      kind: 'rpc-call',
      id: 'chainlink-onchain',
      label: 'Chainlink price feed (on-chain latestRoundData)',
      category: 'API',
      chain: 'Ethereum mainnet (on-chain)',
      url: chainlinkHostUrl,
      displayUrl: `${safeUrl(chainlinkHostUrl)} (eth_call)`,
      intervalMs: 400,
      rankGroup: null,
      keyed: false,
      source: 'src/api-clients.ts readChainlinkFeed; src/mainnet-oracle.mjs CHAINLINK_HEARTBEATS; carried by the fastest healthy Ethereum mainnet RPC host',
      methodLabel: 'eth_call latestRoundData() on the ETH/USD feed named in src/mainnet-oracle.mjs',
      note: 'No separate Chainlink HTTP host: the feed is a contract read. Latency is the selected RPC host plus the eth_call; the feed address is not printed here.',
    });
  }
  api({
    id: 'ntfy-health',
    label: 'ntfy (ntfy.sh health)',
    chain: 'Alerts',
    url: 'https://ntfy.sh/v1/health',
    displayUrl: 'https://ntfy.sh/v1/health',
    intervalMs: 500,
    source: 'src/alerts.ts publishNtfy; no topic configured in this workspace, so no message is published',
    methodLabel: 'GET /v1/health (no alert published)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    note: 'No ALERT_NTFY_URL/ALERT_NTFY_TOPIC set: only the public health read is measured; publishing a test message would alert a person and is not done.',
  });
  api({
    id: 'balancer-api',
    label: 'Balancer API (api.balancer.fi)',
    chain: 'Base (chain 8453)',
    url: 'https://api.balancer.fi/pools/8453',
    displayUrl: 'https://api.balancer.fi/pools/8453',
    intervalMs: 500,
    source: 'scripts/universe.ts',
    methodLabel: 'GET /pools/8453',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    maxCalls: 1,
  });
  api({
    id: 'cf-cloud-brain',
    label: 'Cloud Brain Worker (honeycomb-cloud-brain.chronos707.workers.dev)',
    chain: 'Status',
    url: 'https://honeycomb-cloud-brain.chronos707.workers.dev/api/status',
    displayUrl: 'https://honeycomb-cloud-brain.chronos707.workers.dev/api/status',
    intervalMs: 400,
    source: 'src/brain-heartbeat.ts DEFAULT_BRAIN_URL; cloud-brain/src/worker.ts GET /api/status',
    methodLabel: 'GET /api/status',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    maxCalls: 1,
  });
  api({
    id: 'supabase-reachability',
    label: 'Supabase project (cgahfflzotplqsanetbb.supabase.co)',
    chain: 'Shared ledger',
    url: 'https://cgahfflzotplqsanetbb.supabase.co/rest/v1/',
    displayUrl: 'https://cgahfflzotplqsanetbb.supabase.co/rest/v1/',
    intervalMs: 400,
    source: 'src/supabase.ts supabaseConfig; scripts/terminal-pickup.mjs project ref',
    methodLabel: 'GET /rest/v1/ without a key (reachability only; HTTP 401 expected)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    reachabilityFailure: {
      reason:
        'SUPABASE_URL and SUPABASE_SECRET_KEY are not set in this workspace; the unauthenticated GET answered HTTP 401 No API key found (reachability only, no data read)',
      fix: 'Save SUPABASE_URL and SUPABASE_SECRET_KEY in project secrets or ~/.config/aave-keeper/secrets.env, then rerun npm run latency:hosts for a real authenticated read.',
    },
  });
  api({
    id: 'cf-relay-reachability',
    label: 'Cloudflare relay (honeycomb-relay.chronos707.workers.dev)',
    chain: 'Alerts / webhook',
    url: 'https://honeycomb-relay.chronos707.workers.dev/keeper',
    displayUrl: 'https://honeycomb-relay.chronos707.workers.dev/keeper',
    intervalMs: 400,
    source: 'src/webhook.ts; src/phone-finish.ts FINISH_WEBHOOK_URL',
    methodLabel: 'GET /keeper without a token (reachability only; HTTP 401 expected, no message sent)',
    buildInit: () => ({ method: 'GET', headers: { accept: 'application/json' } }),
    reachabilityFailure: {
      reason:
        'RELAY_KEEPER_TOKEN and KEEPER_WEBHOOK_URL are not set in this workspace; the unauthenticated GET /keeper answered HTTP 401 bad or missing token (reachability only, no alert sent)',
      fix: 'Save RELAY_KEEPER_TOKEN and KEEPER_WEBHOOK_URL in project secrets or ~/.config/aave-keeper/secrets.env, then rerun npm run latency:hosts.',
    },
  });

  // Missing-key and dead API rows: FAILED with reason and fix, never 0 ms.
  skip({
    id: 'openrouter',
    label: 'OpenRouter',
    chain: 'Model fallback',
    host: 'openrouter.ai',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    source: 'src/api-routes.ts API_ROUTES openrouter; cloud-brain/src/gemini.ts draftPatch',
    reason: 'OPENROUTER_API_KEY is not set in this workspace; no request was made',
    fix: 'Save OPENROUTER_API_KEY in project secrets (and as a Cloud Brain Worker secret), then rerun npm run latency:hosts.',
  });
  skip({
    id: 'coinmarketcap',
    label: 'CoinMarketCap',
    chain: 'ETH/USD price',
    host: 'pro-api.coinmarketcap.com',
    url: 'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest',
    source: 'src/api-routes.ts COINMARKETCAP_URL; src/price-usd.ts',
    reason: 'COINMARKETCAP_API_KEY is not set in this workspace; no request was made',
    fix: 'Save COINMARKETCAP_API_KEY in project secrets or ~/.config/aave-keeper/secrets.env, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'cryptocompare',
    label: 'CryptoCompare (CoinDesk Data API)',
    chain: 'ETH/USD price',
    host: 'data-api.coindesk.com',
    url: 'https://data-api.coindesk.com/index/cc/v1/latest/tick',
    source: 'src/api-routes.ts COINDESK_ETH_USD_URL; docs/canon/11-cryptocompare.md X01-4, X02-2, X02-4',
    reason: 'CRYPTOCOMPARE_API_KEY is not set in this workspace; no request was made',
    fix: 'Save CRYPTOCOMPARE_API_KEY in project secrets or ~/.config/aave-keeper/secrets.env, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'uniswap-trading-api',
    label: 'Uniswap Trading API',
    chain: 'Quote',
    host: 'trade-api.gateway.uniswap.org',
    url: 'https://trade-api.gateway.uniswap.org/v1/quote',
    source: 'cloud-brain/src/providers.ts uniswapQuote (Worker secret UNISWAP_API_KEY)',
    reason: 'UNISWAP_API_KEY is not set in this workspace (Cloud Brain Worker secret); no request was made',
    fix: 'Save UNISWAP_API_KEY as a project secret and a Cloud Brain Worker secret, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'oneinch',
    label: '1inch API',
    chain: 'Price / quote',
    host: 'api.1inch.com',
    url: 'https://api.1inch.com/price/v1.1/8453',
    source: 'src/api-routes.ts API_ROUTES oneinch (dead); src/oneinch.ts; cloud-brain/src/providers.ts',
    reason: 'dead: refused in the live test 2026-12-23 2:23 PM PT (src/api-routes.ts API_ROUTES); ONEINCH_API is not set in this workspace',
    fix: 'No paid tier is bought. Obtain a working 1inch Business key, prove it with a read, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'alchemy-api',
    label: 'Alchemy API (data API entry)',
    chain: 'Data API',
    host: 'api.g.alchemy.com',
    url: 'https://api.g.alchemy.com',
    source: 'src/api-routes.ts API_ROUTES alchemy (dead in the live test 2026-12-23 2:23 PM PT)',
    reason: 'dead: refused in the live test 2026-12-23 2:23 PM PT; no ALCHEMY_API_KEY reader exists. The keyed Alchemy RPC host in RPC_URL is measured separately.',
    fix: 'No paid tier is bought. Replace RPC_URL if its quota is spent (the workspace keyed host answered HTTP 429), or add a new Alchemy key only after a live read proves it.',
  });
  skip({
    id: 'gemini',
    label: 'Google Gemini API',
    chain: 'Model fallback',
    host: 'generativelanguage.googleapis.com',
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    source: 'cloud-brain/src/gemini.ts (Worker secret GEMINI_API_KEY)',
    reason: 'GEMINI_API_KEY is not set in this workspace; no request was made',
    fix: 'Save GEMINI_API_KEY as a Cloud Brain Worker secret, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'openai',
    label: 'OpenAI API',
    chain: 'Ops monitor',
    host: 'api.openai.com',
    url: 'https://api.openai.com/v1',
    source: 'scripts/ops-monitor.ts; .env.example',
    reason: 'OPENAI_API_KEY is not set in this workspace; no request was made',
    fix: 'Save OPENAI_API_KEY in project secrets only if ops-monitor needs the model summary, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'telegram',
    label: 'Telegram Bot API',
    chain: 'Alerts',
    host: 'api.telegram.org',
    url: 'https://api.telegram.org',
    source: 'src/alerts.ts sendAlert and validateAlerts (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID)',
    reason: 'TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are not set in this workspace; no request was made',
    fix: 'Save TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in project secrets or ~/.config/aave-keeper/secrets.env, then rerun npm run latency:hosts.',
  });
  skip({
    id: 'nodecloud',
    label: 'NodeCloud / NodeCore APIs',
    chain: 'Reserved',
    host: 'not recorded',
    url: '[no endpoint recorded]',
    source: 'src/api-clients.ts UNWIRED_APIS; docs/ENV-NAMES-2026-12-21.md',
    reason: 'endpoint contract is not recorded in the repo (UNWIRED_APIS); NODECLOUD_STAT_API, NODECLOUD_KEYS_API and NODECORE_API_KEY are set but no base URL or path exists to test',
    fix: 'Record the provider base URL and auth header in the repo docs, then add a probe here; do not guess a URL.',
  });
  skip({
    id: 'cloudflare-api',
    label: 'Cloudflare API',
    chain: 'Deploy checks',
    host: 'api.cloudflare.com',
    url: 'https://api.cloudflare.com/client/v4',
    source: 'cloud-brain/src/deploy-check.ts; cloud-brain/scripts/deploy.ts',
    reason: 'CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID are not set in this workspace; no request was made',
    fix: 'Save CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID in project secrets, then rerun npm run latency:hosts.',
  });

  return list;
}

function buildEtherscanUrl() {
  const key = (process.env.ETHERSCAN_API_KEY ?? '').trim();
  const url = new URL('https://api.etherscan.io/v2/api');
  url.searchParams.set('chainid', '8453');
  url.searchParams.set('module', 'contract');
  url.searchParams.set('action', 'getabi');
  url.searchParams.set('address', AAVE_POOL_BASE);
  url.searchParams.set('apikey', key);
  return url.toString();
}

function fixFor(probe, reason) {
  if (probe.keyed) {
    return 'The keyed endpoint failed. Replace or top up the key in project secrets, or point the reader at a healthy host; the key value is never printed.';
  }
  if (/limit error/i.test(reason)) {
    return 'The host answered a rate or quota limit under the paced test. Move to the next measured host and keep the budget below the plan limit; do not raise the pace.';
  }
  if (/chainId|genesis hash|wrong chain|does not match/i.test(reason)) {
    return 'The host is not serving the expected chain. Remove it from that chain list or fix the URL.';
  }
  return 'Check the host status; if it stays failed, remove it from the default list or point RPC_URL/RPC_URLS at a healthy host.';
}

async function wsChainCheck(url, expectedChainId) {
  const WS = globalThis.WebSocket;
  if (typeof WS !== 'function') return { reason: 'WebSocket is not available in this Node version' };
  return await new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      try {
        ws.close();
      } catch {
        // strict: closing a failed socket has no effect on the result
      }
      resolve(value);
    };
    let ws;
    try {
      ws = new WS(url);
    } catch (err) {
      // strict: the construct failure is recorded as the probe failure
      finish({ reason: `websocket construct failed: ${scrub(firstLine(err))}` });
      return;
    }
    const timer = setTimeout(() => finish({ reason: 'websocket chain check timed out' }), TIMEOUT_MS);
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }));
    ws.onmessage = (event) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(String(event.data));
        if (parsed.error) {
          finish({ reason: `eth_chainId error: ${scrub(parsed.error.message ?? 'unknown')}`, limit: isLimitResponse(0, String(parsed.error.message ?? '')) });
          return;
        }
        const chainId = Number(BigInt(parsed.result));
        if (chainId !== expectedChainId) {
          finish({ reason: `answered chain id ${chainId}, expected ${expectedChainId}` });
          return;
        }
        finish({ ok: true });
      } catch (err) {
        // strict: the unreadable answer is recorded as the probe failure below
        finish({ reason: `websocket chain check unreadable: ${scrub(firstLine(err))}` });
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      finish({ reason: 'websocket open or request failed' });
    };
    ws.onclose = () => {
      clearTimeout(timer);
      finish({ reason: 'websocket closed before an answer' });
    };
  });
}

function wsOneCall(url) {
  const WS = globalThis.WebSocket;
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      try {
        ws.close();
      } catch {
        // strict: closing a failed socket has no effect on the result
      }
      resolve(value);
    };
    const started = performance.now();
    let ws;
    try {
      ws = new WS(url);
    } catch (err) {
      finish({ error: `websocket construct failed: ${scrub(firstLine(err))}` });
      return;
    }
    let openedAt = 0;
    const timer = setTimeout(() => finish({ error: 'websocket timed out' }), TIMEOUT_MS);
    ws.onopen = () => {
      openedAt = performance.now();
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }));
    };
    ws.onmessage = (event) => {
      clearTimeout(timer);
      const rtt = performance.now() - started;
      const connect = openedAt > 0 ? openedAt - started : rtt;
      try {
        const parsed = JSON.parse(String(event.data));
        if (parsed.error) {
          finish({ error: `eth_blockNumber error: ${scrub(parsed.error.message ?? 'unknown')}`, limit: isLimitResponse(0, String(parsed.error.message ?? '')) });
          return;
        }
        if (typeof parsed.result !== 'string' || !/^0x[0-9a-f]+$/i.test(parsed.result)) {
          finish({ error: 'eth_blockNumber returned no block number' });
          return;
        }
        finish({ ttfb: connect, rtt });
      } catch (err) {
        finish({ error: `websocket answer unreadable: ${scrub(firstLine(err))}` });
      }
    };
    ws.onerror = (event) => {
      clearTimeout(timer);
      const detail = event?.error?.message ?? event?.message;
      finish({ error: `websocket open or request failed${typeof detail === 'string' && detail !== '' ? `: ${scrub(detail)}` : ''}` });
    };
    ws.onclose = () => {
      clearTimeout(timer);
      finish({ error: 'websocket closed before an answer' });
    };
  });
}

function blankResult(probe) {
  const at = new Date();
  return {
    id: probe.id,
    label: probe.label,
    category: probe.category,
    chain: probe.chain,
    host:
      probe.kind === 'skip'
        ? probe.host
        : probe.kind === 'rpc-ws'
          ? probe.displayUrl.replace(/^wss?:\/\//, '').split('/')[0]
          : hostOf(probe.kind === 'rpc-call' ? probe.url : (probe.displayUrl ?? probe.url ?? '')),
    url: probe.kind === 'skip' ? probe.url : safeUrl(probe.displayUrl ?? probe.url ?? ''),
    source: probe.source,
    probe: probe.methodLabel ?? 'probe',
    status: 'FAILED',
    callsAttempted: 0,
    callsOk: 0,
    ttfbMs: null,
    rttMs: null,
    reason: null,
    fix: null,
    readAtPt: formatPt(at),
    readAtUtc: at.toISOString(),
    rankGroup: probe.rankGroup ?? null,
    keyed: probe.keyed === true,
    note: probe.note ?? null,
    bound: null,
  };
}

async function probeSkip(probe) {
  const row = blankResult(probe);
  row.reason = probe.reason;
  row.fix = probe.fix;
  console.log(`[latency] ${row.id}: FAILED (no call) — ${row.reason}`);
  return row;
}

async function probeHttpApi(probe) {
  const row = blankResult(probe);
  if (probe.skip !== undefined) {
    row.reason = probe.skip.reason;
    row.fix = probe.skip.fix;
    console.log(`[latency] ${row.id}: FAILED (no call) — ${row.reason}`);
    return row;
  }
  const startedAt = new Date();
  row.readAtPt = formatPt(startedAt);
  row.readAtUtc = startedAt.toISOString();
  const samples = [];
  let failure;
  let limitBackoff = 0;
  let callsAttempted = 0;
  let callsOk = 0;
  const maxCalls = probe.maxCalls ?? MIN_CALLS;
  let lastStart = 0;

  for (let index = 0; index < maxCalls; index += 1) {
    if (index > 0) {
      const wait = probe.intervalMs - (performance.now() - lastStart);
      if (wait > 0) await sleep(wait);
    }
    lastStart = performance.now();
    let response;
    let transportAttempts = 0;
    for (;;) {
      transportAttempts += 1;
      callsAttempted += 1;
      try {
        response = await timedFetch(probe.url, probe.buildInit());
        break;
      } catch (err) {
        if (transportAttempts === 1) {
          await sleep(RETRY_WAIT_MS);
          continue;
        }
        failure = `call ${index + 1}: transport error: ${scrub(firstLine(err))}`;
        break;
      }
    }
    if (failure !== undefined) break;
    if (isLimitResponse(response.status, response.text)) {
      limitBackoff = LIMIT_BACKOFF_MS;
      await sleep(LIMIT_BACKOFF_MS);
      failure = `limit error (HTTP ${response.status}) on call ${index + 1}; backed off ${LIMIT_BACKOFF_MS} ms and stopped`;
      break;
    }
    const verdict = apiCheck(probe.id, response.status, response.text);
    if (!verdict.ok) {
      failure = `call ${index + 1}: ${scrub(verdict.reason)}`;
      break;
    }
    samples.push({ ttfb: response.ttfb, rtt: response.rtt });
    callsOk += 1;
  }

  row.callsAttempted = callsAttempted;
  row.callsOk = callsOk;
  if (samples.length > 0) {
    row.ttfbMs = percentiles(samples.map((sample) => sample.ttfb));
    row.rttMs = percentiles(samples.map((sample) => sample.rtt));
  }
  if (probe.reachabilityFailure !== undefined) {
    row.status = 'FAILED';
    row.reason = probe.reachabilityFailure.reason;
    row.fix = probe.reachabilityFailure.fix;
  } else if (failure !== undefined) {
    row.status = 'FAILED';
    row.reason = failure;
    row.fix = probe.skip?.fix ?? fixFor(probe, failure);
  } else if (callsOk < MIN_CALLS) {
    row.status = 'FAILED';
    row.reason = `only ${callsOk} of ${MIN_CALLS} calls answered`;
    row.fix = fixFor(probe, '');
  } else {
    row.status = 'OK';
    row.fix = null;
  }
  const endedAt = new Date();
  row.bound = `n=${samples.length} timed calls from the Freebuff cloud runner, ${formatPt(startedAt)} to ${formatPt(endedAt)} PT; monotonic clock; warm connection after call 1; not a phone measurement`;
  console.log(
    `[latency] ${row.id}: ${row.status} ok=${callsOk}/${callsAttempted} p50=${row.rttMs === null ? 'n/a' : `${row.rttMs.p50} ms`} p95=${row.rttMs === null ? 'n/a' : `${row.rttMs.p95} ms`}${failure === undefined ? '' : ` — ${failure}`}${limitBackoff > 0 ? ' (limit backed off)' : ''}`,
  );
  return row;
}

async function probeRpcHttp(probe) {
  const row = blankResult(probe);
  const startedAt = new Date();
  row.readAtPt = formatPt(startedAt);
  row.readAtUtc = startedAt.toISOString();
  const samples = [];
  let failure;
  let callsAttempted = 0;
  let callsOk = 0;
  const expectedChainId = probe.expectedChainId;

  // Chain or genesis check first; a wrong chain is FAILED with no timed samples.
  // Write-only relays and the on-chain call probe skip the chain check: the
  // former do not serve eth_chainId and the latter already runs on a verified host.
  const chainMethod = probe.kind === 'solana-http' ? 'getGenesisHash' : 'eth_chainId';
  const needsChainCheck = probe.kind === 'rpc-http' || probe.kind === 'solana-http';
  if (needsChainCheck) {
    try {
      callsAttempted += 1;
      const check = await timedFetch(probe.url, jsonRpcInit(chainMethod));
      if (isLimitResponse(check.status, check.text)) {
        await sleep(LIMIT_BACKOFF_MS);
        failure = `limit error (HTTP ${check.status}) on ${chainMethod}; backed off ${LIMIT_BACKOFF_MS} ms and stopped`;
      } else if (!check.ok) {
        failure = `${chainMethod} answered HTTP ${check.status}`;
      } else {
        const parsed = JSON.parse(check.text);
        if (parsed.error !== undefined && parsed.error !== null) {
          const message = String(parsed.error.message ?? 'unknown');
          if (isLimitResponse(0, message)) await sleep(LIMIT_BACKOFF_MS);
          failure = `${chainMethod} error: ${scrub(message)}`;
        } else if (probe.kind === 'solana-http') {
          if (parsed.result !== SOL_GENESIS) failure = `genesis hash ${String(parsed.result)} does not match Solana mainnet-beta`;
        } else {
          const chainId = Number(BigInt(parsed.result));
          if (expectedChainId !== undefined && chainId !== expectedChainId) {
            failure = `eth_chainId answered ${chainId}, expected ${expectedChainId}`;
          }
        }
      }
    } catch (err) {
      failure = `${chainMethod} transport error: ${scrub(firstLine(err))}`;
    }
  }

  let lastStart = 0;
  for (let index = 0; failure === undefined && index < MIN_CALLS; index += 1) {
    if (index > 0) {
      const wait = probe.intervalMs - (performance.now() - lastStart);
      if (wait > 0) await sleep(wait);
    }
    lastStart = performance.now();
    let response;
    let transportAttempts = 0;
    for (;;) {
      transportAttempts += 1;
      callsAttempted += 1;
      try {
        const init =
          probe.kind === 'solana-http'
            ? jsonRpcInit('getSlot', [{ commitment: 'finalized' }])
            : probe.kind === 'rpc-call'
              ? jsonRpcInit('eth_call', [{ to: CHAINLINK_FEED, data: '0xfeaf968c' }, 'latest'])
              : probe.kind === 'rpc-reach'
                ? jsonRpcInit('web3_clientVersion')
                : jsonRpcInit('eth_blockNumber');
        response = await timedFetch(probe.url, init);
        break;
      } catch (err) {
        if (transportAttempts === 1) {
          await sleep(RETRY_WAIT_MS);
          continue;
        }
        failure = `call ${index + 1}: transport error: ${scrub(firstLine(err))}`;
        break;
      }
    }
    if (failure !== undefined) break;
    if (isLimitResponse(response.status, response.text)) {
      await sleep(LIMIT_BACKOFF_MS);
      failure = `limit error (HTTP ${response.status}) on call ${index + 1}; backed off ${LIMIT_BACKOFF_MS} ms and stopped`;
      break;
    }
    if (!response.ok) {
      failure = `call ${index + 1}: HTTP ${response.status}`;
      break;
    }
    let body;
    try {
      body = JSON.parse(response.text);
    } catch {
      // strict: the non-JSON body is recorded in failure and reported FAILED, never zero
      failure = `call ${index + 1}: the body was not JSON`;
      break;
    }
    if (body.error !== undefined && body.error !== null) {
      const message = String(body.error.message ?? 'unknown');
      if (probe.kind === 'rpc-reach') {
        // A write-only relay may answer method not found; that is still an answer.
        samples.push({ ttfb: response.ttfb, rtt: response.rtt });
        callsOk += 1;
        continue;
      }
      failure = `call ${index + 1}: JSON-RPC error: ${scrub(message)}`;
      break;
    }
    if (probe.kind === 'solana-http') {
      if (typeof body.result !== 'number') {
        failure = `call ${index + 1}: getSlot returned ${JSON.stringify(body.result)}`;
        break;
      }
    } else if (probe.kind === 'rpc-call') {
      if (typeof body.result !== 'string' || !/^0x[0-9a-f]{320,}$/i.test(body.result)) {
        failure = `call ${index + 1}: latestRoundData answer was not a five-word ABI tuple`;
        break;
      }
    } else if (probe.kind === 'rpc-reach') {
      if (typeof body.result !== 'string') {
        failure = `call ${index + 1}: web3_clientVersion returned no string`;
        break;
      }
    } else if (typeof body.result !== 'string' || !/^0x[0-9a-f]+$/i.test(body.result)) {
      failure = `call ${index + 1}: eth_blockNumber returned ${JSON.stringify(body.result)}`;
      break;
    }
    samples.push({ ttfb: response.ttfb, rtt: response.rtt });
    callsOk += 1;
  }

  row.callsAttempted = callsAttempted;
  row.callsOk = callsOk;
  if (samples.length > 0) {
    row.ttfbMs = percentiles(samples.map((sample) => sample.ttfb));
    row.rttMs = percentiles(samples.map((sample) => sample.rtt));
  }
  if (failure === undefined && callsOk >= MIN_CALLS) {
    row.status = 'OK';
    row.fix = null;
  } else {
    row.status = 'FAILED';
    row.reason = failure ?? `only ${callsOk} of ${MIN_CALLS} calls answered`;
    row.fix = fixFor(probe, row.reason);
  }
  const endedAt = new Date();
  row.bound = `n=${samples.length} timed calls from the Freebuff cloud runner, ${formatPt(startedAt)} to ${formatPt(endedAt)} PT; monotonic clock; warm connection after call 1; not a phone measurement`;
  console.log(
    `[latency] ${row.id}: ${row.status} ok=${callsOk}/${callsAttempted} p50=${row.rttMs === null ? 'n/a' : `${row.rttMs.p50} ms`} p95=${row.rttMs === null ? 'n/a' : `${row.rttMs.p95} ms`}${row.reason === null ? '' : ` — ${row.reason}`}`,
  );
  return row;
}

async function probeWs(probe) {
  const row = blankResult(probe);
  const startedAt = new Date();
  row.readAtPt = formatPt(startedAt);
  row.readAtUtc = startedAt.toISOString();
  const samples = [];
  let failure;
  let callsAttempted = 0;
  let callsOk = 0;

  const check = await wsChainCheck(probe.url, probe.expectedChainId);
  if (check.ok !== true) {
    failure = `websocket chain check: ${check.reason}`;
  }
  for (let index = 0; failure === undefined && index < MIN_CALLS; index += 1) {
    if (index > 0) await sleep(probe.intervalMs);
    callsAttempted += 1;
    const answer = await wsOneCall(probe.url);
    if (answer.error !== undefined) {
      if (answer.limit === true) await sleep(LIMIT_BACKOFF_MS);
      failure = `call ${index + 1}: ${scrub(answer.error)}${answer.limit === true ? `; backed off ${LIMIT_BACKOFF_MS} ms and stopped` : ''}`;
      break;
    }
    samples.push({ ttfb: answer.ttfb, rtt: answer.rtt });
    callsOk += 1;
  }
  row.callsAttempted = callsAttempted;
  row.callsOk = callsOk;
  if (samples.length > 0) {
    row.ttfbMs = percentiles(samples.map((sample) => sample.ttfb));
    row.rttMs = percentiles(samples.map((sample) => sample.rtt));
  }
  if (failure === undefined && callsOk >= MIN_CALLS) {
    row.status = 'OK';
  } else {
    row.status = 'FAILED';
    row.reason = failure ?? `only ${callsOk} of ${MIN_CALLS} calls answered`;
    row.fix = fixFor(probe, row.reason);
    if (probe.keyed && /invalid jwt|unauthorized/i.test(row.reason)) {
      row.reason = `${row.reason} (the key was refused by the host)`;
      row.fix = 'The keyed websocket refused the key. Reissue or replace the key in project secrets; the value is never printed. Do not use this endpoint until it answers.';
    }
  }
  const endedAt = new Date();
  row.bound = `n=${samples.length} websocket open+request calls from the Freebuff cloud runner, ${formatPt(startedAt)} to ${formatPt(endedAt)} PT; monotonic clock; ttfb is connect+handshake, rtt is request to first answer; not a phone measurement`;
  console.log(
    `[latency] ${row.id}: ${row.status} ok=${callsOk}/${callsAttempted} connect=${row.ttfbMs === null ? 'n/a' : `${row.ttfbMs.p50} ms`} rtt=${row.rttMs === null ? 'n/a' : `${row.rttMs.p50} ms`}${row.reason === null ? '' : ` — ${row.reason}`}`,
  );
  return row;
}

function rank(probes, results) {
  const groups = new Map();
  for (const probe of probes) {
    if (probe.rankGroup === null || probe.rankGroup === undefined) continue;
    if (!groups.has(probe.rankGroup)) groups.set(probe.rankGroup, []);
    groups.get(probe.rankGroup).push(probe.id);
  }
  const ranked = {};
  for (const [group, ids] of groups) {
    const rows = results.filter((row) => ids.includes(row.id));
    const healthy = rows
      .filter((row) => row.status === 'OK' && row.rttMs !== null)
      .sort((a, b) => a.rttMs.p50 - b.rttMs.p50 || a.rttMs.p95 - b.rttMs.p95 || a.id.localeCompare(b.id));
    const failed = rows.filter((row) => row.status !== 'OK').map((row) => ({ id: row.id, host: row.host, url: row.url, reason: row.reason }));
    ranked[group] = {
      order: healthy.map((row) => ({ id: row.id, host: row.host, url: row.url, p50Ms: row.rttMs.p50, p95Ms: row.rttMs.p95, n: row.rttMs.n })),
      failed,
    };
  }
  return ranked;
}

async function main() {
  loadLocalEnv();
  collectSecrets();
  console.log('[latency] starting read-only host sweep; no key value is printed');
  const onlyArgIndex = process.argv.indexOf('--only');
  const only = onlyArgIndex >= 0 ? new Set((process.argv[onlyArgIndex + 1] ?? '').split(',').map((id) => id.trim()).filter((id) => id !== '')) : null;
  const outIndex = process.argv.indexOf('--out');
  const committedPath = outIndex >= 0 ? (process.argv[outIndex + 1] ?? COMMITTED_PATH) : COMMITTED_PATH;

  // Build the static probes once; the Chainlink on-chain probe needs the fastest
  // healthy Ethereum default host, so it is appended after the RPC sweep.
  const probes = buildProbes(undefined).filter((probe) => probe.id !== 'chainlink-onchain');

  // --only reruns named probes and merges them into the previous state file, so
  // a single host can be re-measured at a corrected pace without repeating the
  // whole sweep. Without a previous file it is a plain partial run (complete false).
  let prior = [];
  if (only !== null && existsSync(STATE_PATH)) {
    try {
      const previous = JSON.parse(readFileSync(STATE_PATH, 'utf8'));
      if (Array.isArray(previous.probes)) prior = previous.probes;
    } catch {
      // strict: an unreadable prior file leaves no rows to merge; complete stays false
      prior = [];
    }
  }
  const priorIds = new Set(probes.map((probe) => probe.id));
  priorIds.add('chainlink-onchain');
  const results = prior.filter(
    (row) => only !== null && typeof row?.id === 'string' && priorIds.has(row.id) && !only.has(row.id),
  );
  const save = (final) => {
    const done = new Date();
    const doc = {
      version: 1,
      what:
        'm345 host latency sweep: every RPC host and API provider the repo lists or calls, read-only, paced under host limits. Results carry n, ttfb/rtt p50 and p95 in ms, status OK or FAILED, the reason, the fix and the PT read time.',
      measuredAtUtc: done.toISOString(),
      measuredAtPt: formatPt(done),
      method: {
        minCallsPerHost: MIN_CALLS,
        timeoutMs: TIMEOUT_MS,
        limitBackoffMs: LIMIT_BACKOFF_MS,
        timing: 'monotonic performance.now(); ttfb = response headers; rtt = headers plus full body; websocket ttfb = connect+handshake',
        bound:
          'Freebuff cloud runner, one request at a time overall; warm connection after call 1; latency differs on the phone and by host region; a host that failed is not ranked',
      },
      probes: results,
      ranked: rank(probes, results),
      complete: final === true && probes.length > 0 && probes.every((probe) => results.some((row) => row.id === probe.id)),
    };
    mkdirSync('state', { recursive: true });
    writeFileSync(STATE_PATH, `${JSON.stringify(doc, null, 2)}\n`);
    if (committedPath !== '') writeFileSync(committedPath, `${JSON.stringify(doc, null, 2)}\n`);
  };

  for (const probe of probes) {
    if (only !== null && !only.has(probe.id)) continue;
    let row;
    if (probe.kind === 'skip') row = await probeSkip(probe);
    else if (probe.kind === 'rpc-ws') row = await probeWs(probe);
    else if (probe.kind === 'api-http') row = await probeHttpApi(probe);
    else row = await probeRpcHttp(probe);
    results.push(row);
    save(false);
  }

  const ethereumHealthy = results
    .filter((row) => row.rankGroup === 'ethereum-default' && row.status === 'OK' && row.rttMs !== null)
    .sort((a, b) => (a.rttMs?.p50 ?? 0) - (b.rttMs?.p50 ?? 0));
  const fastestEthereum = ethereumHealthy[0];
  const chainlinkProbe = buildProbes(fastestEthereum?.url).find((probe) => probe.id === 'chainlink-onchain');
  if (chainlinkProbe !== undefined) {
    if (only === null || only.has('chainlink-onchain')) {
      console.log(`[latency] chainlink-onchain: carried by ${fastestEthereum === undefined ? 'no healthy host' : fastestEthereum.host}`);
      const row = chainlinkProbe.kind === 'skip' ? await probeSkip(chainlinkProbe) : await probeRpcHttp(chainlinkProbe);
      results.push(row);
    } else if (!results.some((row) => row.id === 'chainlink-onchain')) {
      const kept = prior.find((row) => row.id === 'chainlink-onchain');
      if (kept !== undefined) results.push(kept);
    }
    probes.push(chainlinkProbe);
    save(false);
  }
  save(true);

  console.log('');
  console.log(`[latency] wrote ${STATE_PATH} and ${committedPath} (${results.length} probes)`);
  for (const [group, data] of Object.entries(rank(probes, results))) {
    console.log(`[latency] ${group} order: ${data.order.map((row) => `${row.host} ${row.p50Ms} ms`).join(' -> ') || 'none healthy'}${data.failed.length === 0 ? '' : ` (failed: ${data.failed.map((row) => row.id).join(', ')})`}`);
  }
}

main().catch((err) => {
  console.error(`[latency] sweep FAILED: ${scrub(firstLine(err))}`);
  process.exitCode = 1;
});
