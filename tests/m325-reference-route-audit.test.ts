// PURPOSE: Test file that checks m325 reference route audit.test for aave-keeper-base.
/**
 * m325 reference and route audit guards.
 *
 * These checks fail when a relative import points at a missing file, two source
 * files hold the same code, a cited file or line is stale, a documented route
 * has no dispatch branch, or a chain config disagrees with the keeper entry.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { ERRORS_PATH } from '../deploy/relay/errors-route.js';
import { KEEPER_PATH, STATUS_PATH, relayFetch } from '../deploy/relay/keeper-webhook.js';
import {
  ARBITRUM_CHAIN_ID,
  BASE_CHAIN_ID,
  ETHEREUM_CHAIN_ID,
  SOLANA_CHAIN,
  chainEntry,
} from '../src/chains.js';

const ROOT = process.cwd();

/** Ask the OS for a free loopback port so parallel runs never share a fixed port. */
async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        if (port > 0) resolvePort(port);
        else reject(new Error('could not allocate a free port'));
      });
    });
  });
}
const SOURCE_DIRS = ['src', 'scripts', 'cloud-brain/src', 'cloud-brain/scripts', 'cloud-brain/test', 'deploy', 'tests'];
const REFERENCE_FILES = [
  'config/chains/ethereum.json',
  'config/chains/base.json',
  'config/chains/arbitrum.json',
  'config/solana/chain.json',
  'docs/ERROR-LADDERS.md',
  'docs/WEBHOOKS.md',
  'docs/API-CLIENTS.md',
  'docs/SERVER.md',
  'cloud-brain/README.md',
];

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'dist' || name === 'build' || name === 'cache') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function resolves(fromFile: string, spec: string): boolean {
  const base = resolve(dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.mjs`,
    `${base}.js`,
    `${base}.d.ts`,
    `${base}.json`,
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.mjs'),
    join(base, 'index.ts'),
  ];
  return candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

describe('m325 file references and duplicates', () => {
  it('every relative import in the source and tests resolves to a real file', () => {
    const missing: string[] = [];
    const patterns = [
      /^\s*(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/gm,
      /\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g,
      /\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g,
    ];
    for (const dir of SOURCE_DIRS) {
      for (const full of walk(join(ROOT, dir))) {
        if (!/\.(ts|mjs|js)$/.test(full)) continue;
        const text = read(full);
        for (const pattern of patterns) {
          for (const match of text.matchAll(pattern)) {
            const spec = match[1] ?? '';
            if (spec !== '' && !resolves(full, spec)) {
              missing.push(`${relative(ROOT, full)} -> ${spec}`);
            }
          }
        }
      }
    }
    assert.deepEqual(missing, [], `relative imports with no target file:\n${missing.join('\n')}`);
    assert.equal(existsSync(join(ROOT, 'instruments/next-env.d.ts')), false, 'stale Next.js type file with broken imports must stay removed');
  });

  it('no two source files have the same content', () => {
    const byHash = new Map<string, string[]>();
    for (const dir of SOURCE_DIRS) {
      for (const full of walk(join(ROOT, dir))) {
        if (!/\.(ts|mjs|js)$/.test(full) || full.endsWith('.d.ts')) continue;
        const text = read(full);
        if (text.trim().length < 80) continue;
        const hash = createHash('sha256').update(text).digest('hex');
        const list = byHash.get(hash) ?? [];
        list.push(relative(ROOT, full));
        byHash.set(hash, list);
      }
    }
    const duplicates = [...byHash.values()].filter((list) => list.length > 1);
    assert.deepEqual(duplicates, [], `source files with identical content:\n${duplicates.map((g) => g.join(' == ')).join('\n')}`);
  });

  it('every cited repository file and line exists, and stale citations are gone', () => {
    const problems: string[] = [];
    const lineRef = /\b([A-Za-z0-9_][A-Za-z0-9_./-]*\.(?:ts|js|mjs|sol|json|md)):(\d+)(?:-(\d+))?\b/g;
    const pathRef = /`((?:src|scripts|tests|deploy|cloud-brain|docs|contracts|config|data)\/[A-Za-z0-9_./-]+\.(?:ts|js|mjs|sol|json|md))`/g;
    for (const file of REFERENCE_FILES) {
      const text = read(join(ROOT, file));
      for (const match of text.matchAll(lineRef)) {
        const target = match[1] ?? '';
        if (!/^(src|scripts|tests|deploy|cloud-brain|docs|contracts|config|data)\//.test(target)) continue;
        if (!existsSync(join(ROOT, target))) {
          problems.push(`${file}: ${match[0]} names a missing file`);
          continue;
        }
        const lines = read(join(ROOT, target)).split('\n').length;
        const start = Number(match[2]);
        const end = Number(match[3] ?? match[2]);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines) {
          problems.push(`${file}: ${match[0]} is outside ${target} (${lines} lines)`);
        }
      }
      for (const match of text.matchAll(pathRef)) {
        const target = match[1] ?? '';
        if (!existsSync(join(ROOT, target)) && !existsSync(join(ROOT, dirname(file), target))) {
          problems.push(`${file}: ${target} does not exist`);
        }
      }
    }
    assert.deepEqual(problems, [], `stale file references:\n${problems.join('\n')}`);

    const chainsLines = read(join(ROOT, 'src/chains.ts')).split('\n');
    const planLines = read(join(ROOT, 'docs/audit/contract-verify-plan-2026-12-20.md')).split('\n');
    for (const file of ['config/chains/ethereum.json', 'config/chains/base.json', 'config/chains/arbitrum.json']) {
      const config = read(join(ROOT, file));
      for (const match of config.matchAll(/src\/chains\.ts:(\d+) \(([^)]+)\)/g)) {
        const lineNo = Number(match[1]);
        const field = (match[2] ?? '').split(/\s+/)[0] ?? '';
        const line = chainsLines[lineNo - 1] ?? '';
        assert.ok(line.includes(`${field}:`), `${file} cites src/chains.ts:${lineNo} for ${field}, but the line is: ${line.trim()}`);
      }
      for (const match of config.matchAll(/(0x[0-9a-fA-F]{40}) \(constructor word, docs\/audit\/contract-verify-plan-2026-12-20\.md:(\d+)\)/g)) {
        const address = match[1] ?? '';
        const lineNo = Number(match[2]);
        const line = planLines[lineNo - 1] ?? '';
        assert.ok(line.toLowerCase().includes(address.toLowerCase()), `${file} cites ${address} at contract-verify-plan line ${lineNo}, but the line is: ${line.trim()}`);
      }
      for (const match of config.matchAll(/docs\/audit\/contract-verify-plan-2026-12-20\.md:(\d+)-(\d+)/g)) {
        const start = Number(match[1]);
        const end = Number(match[2]);
        for (let lineNo = start; lineNo <= end; lineNo += 1) {
          assert.match(planLines[lineNo - 1] ?? '', /0x[0-9a-fA-F]{40}/, `${file} cites contract-verify-plan lines ${start}-${end}, but line ${lineNo} is not an address row`);
        }
      }
    }
  });

  it('chain configs, keeper entries and Solana settings agree, with FAILED placeholders pinned', () => {
    const configs = [
      ['config/chains/ethereum.json', ETHEREUM_CHAIN_ID],
      ['config/chains/base.json', BASE_CHAIN_ID],
      ['config/chains/arbitrum.json', ARBITRUM_CHAIN_ID],
    ] as const;
    for (const [file, chainId] of configs) {
      const config = JSON.parse(read(join(ROOT, file))) as {
        chainId: number;
        name: string;
        rpc: { url: string };
        constructor: {
          pool: { address: string };
          vault: { address: string };
          router: { address: string };
          oracle: { address: string };
        };
        configureUniversal: {
          v3Factory: { address: string };
          weth: { address: string };
          usdc: { address: string };
        };
      };
      const entry = chainEntry(chainId);
      assert.equal(config.chainId, entry.chainId, file);
      assert.equal(config.name, entry.name, file);
      assert.equal(config.constructor.pool.address, entry.pool, `${file} pool`);
      assert.equal(config.constructor.vault.address, entry.balancerVault, `${file} balancerVault`);
      assert.equal(config.constructor.router.address, entry.swapRouter, `${file} swapRouter`);
      assert.equal(config.constructor.oracle.address, entry.oracle, `${file} oracle`);
      assert.equal(config.configureUniversal.v3Factory.address, entry.swapFactory, `${file} swapFactory`);
      assert.equal(config.configureUniversal.weth.address, entry.weth, `${file} weth`);
      assert.equal(config.configureUniversal.usdc.address, entry.usdc, `${file} usdc`);
      assert.ok(entry.rpcUrl.split(',').includes(config.rpc.url), `${file} rpc url is not in the chain entry`);
    }
    const solana = JSON.parse(read(join(ROOT, 'config/solana/chain.json'))) as {
      chainId: string;
      chainIdKind: string;
      rpc: { url: string };
      jupiter: { quoteHost: string; quoteUrl: string };
      nativeToken: { decimals: number };
    };
    assert.equal(solana.chainId, SOLANA_CHAIN.chainId);
    assert.equal(solana.chainIdKind, SOLANA_CHAIN.chainIdKind);
    assert.equal(solana.rpc.url, SOLANA_CHAIN.rpcUrl);
    assert.equal(solana.jupiter.quoteHost, SOLANA_CHAIN.jupiterQuoteHost);
    assert.equal(solana.jupiter.quoteUrl, SOLANA_CHAIN.jupiterQuoteUrl);
    assert.equal(solana.nativeToken.decimals, SOLANA_CHAIN.nativeToken.decimals);
    assert.equal(chainEntry(ARBITRUM_CHAIN_ID).flashLiquidator, '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa', 'Arbitrum records its live FlashLiquidator');
    assert.match(read(join(ROOT, 'config/chains/base.json')), /No Base send has happened/);
  });

  it('the relay dispatcher reaches /status, /keeper and /errors and 404s an unknown route', async () => {
    const env = {
      RELAY_KEEPER_TOKEN: 'keeper-test-token',
      RELAY_TOKEN: 'relay-test-token',
      NTFY_TOPIC: 'keeper-test-topic',
    };
    const status = await relayFetch(new Request('https://relay.example/status'), env);
    assert.equal(status.status, 200);
    const body = (await status.json()) as { ok: boolean; routes: string[] };
    assert.equal(body.ok, true);
    assert.deepEqual([...body.routes].sort(), [KEEPER_PATH, STATUS_PATH, ERRORS_PATH, '/price', '/rate-limit'].sort());
    const keeper = await relayFetch(new Request('https://relay.example/keeper', { method: 'POST', body: '{}' }), env);
    assert.equal(keeper.status, 401, '/keeper must reach the keeper handler and refuse no token');
    const errorsNoToken = await relayFetch(new Request('https://relay.example/errors'), env);
    assert.equal(errorsNoToken.status, 401, '/errors must reach the errors handler and refuse no token');
    const errorsPost = await relayFetch(new Request('https://relay.example/errors', { method: 'POST' }), env);
    assert.equal(errorsPost.status, 405, '/errors must reach the errors handler and refuse POST');
    const errorsBadSince = await relayFetch(
      new Request('https://relay.example/errors?since=yesterday', { headers: { authorization: 'Bearer relay-test-token' } }),
      env,
    );
    assert.equal(errorsBadSince.status, 400, '/errors must reach since validation');
    const unknown = await relayFetch(new Request('https://relay.example/unknown'), env);
    assert.equal(unknown.status, 404);
  });

  it('every documented cloud-brain, relay and dashboard route has a dispatch branch', () => {
    const worker = read(join(ROOT, 'cloud-brain/src/worker.ts'));
    const providers = read(join(ROOT, 'cloud-brain/src/providers.ts'));
    const serve = read(join(ROOT, 'scripts/serve.ts'));
    const brainRoutes = [
      '/mcp',
      '/',
      '/status',
      '/api/status',
      '/_heartbeat',
      '/api/heartbeat',
      '/_cron',
      '/fix-report',
      '/_lock',
    ];
    for (const route of brainRoutes) {
      assert.ok(
        worker.includes(`url.pathname === '${route}'`),
        `cloud-brain worker has no dispatch branch for documented route ${route}`,
      );
    }
    const providerRoutes = ['/api/providers', '/api/price/oneinch', '/api/quote/uniswap', '/api/chain/arbitrum', '/api/chain/solana'];
    for (const route of providerRoutes) {
      assert.ok(
        providers.includes(`path === '${route}'`),
        `cloud-brain providers has no dispatch branch for documented route ${route}`,
      );
    }
    const brainDoc = read(join(ROOT, 'cloud-brain/README.md'));
    const documentedBrain = new Set(
      [...brainDoc.matchAll(/`(?:GET|POST) (\/[A-Za-z0-9_/-]*)`/g)].map((match) => match[1] ?? ''),
    );
    assert.ok(documentedBrain.size >= 8, 'cloud-brain README route list is missing or unreadable');
    for (const route of documentedBrain) {
      const handled = worker.includes(`url.pathname === '${route}'`) || providers.includes(`path === '${route}'`);
      assert.ok(handled, `documented Cloud Brain route ${route} has no handler branch`);
    }

    const serverDoc = read(join(ROOT, 'docs/SERVER.md'));
    const documentedServer = new Set(
      [...serverDoc.matchAll(/^\|\s*`(?:GET|POST) (\/[^`?\s]*)/gm)].map((match) => match[1] ?? ''),
    );
    assert.ok(documentedServer.size >= 6, 'docs/SERVER.md endpoint table is missing or unreadable');
    for (const route of documentedServer) {
      assert.ok(
        serve.includes(`url.pathname === '${route}'`),
        `dashboard server has no dispatch branch for documented route ${route}`,
      );
    }
    for (const route of ['/login', '/logout', '/', '/api/status', '/api/overview', '/api/journal', '/healthz']) {
      assert.ok(serve.includes(`url.pathname === '${route}'`), `dashboard server has no dispatch branch for ${route}`);
    }
  });

  it('the dashboard server answers every documented route, with auth and a 404 fallback', async () => {
    const token = 'd'.repeat(40);
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve.ts'], {
      cwd: ROOT,
      env: { ...process.env, DASH_TOKEN: token, DASH_HOST: '127.0.0.1', DASH_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    try {
      let up = false;
      for (let attempt = 0; attempt < 300 && !up && child.exitCode === null; attempt += 1) {
        const ok = await fetch(`${base}/login`)
          .then((res) => res.status === 200)
          .catch(() => false);
        if (ok) up = true;
        else await sleep(100);
      }
      assert.equal(up, true, `dashboard server did not listen on ${base}: ${output.slice(-400)}`);
      const loginGet = await fetch(`${base}/login`);
      assert.equal(loginGet.status, 200);
      const rootNoCookie = await fetch(`${base}/`, { redirect: 'manual' });
      assert.equal(rootNoCookie.status, 303);
      assert.equal(rootNoCookie.headers.get('location'), '/login');
      const statusNoCookie = await fetch(`${base}/api/status`);
      assert.equal(statusNoCookie.status, 401);
      const loginPost = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${token}`,
        redirect: 'manual',
      });
      assert.equal(loginPost.status, 303);
      const cookie = (loginPost.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      assert.match(cookie, /^dash_session=/);
      const headers = { cookie };
      const root = await fetch(`${base}/`, { headers });
      assert.equal(root.status, 200);
      const status = await fetch(`${base}/api/status`, { headers });
      assert.equal(status.status, 200);
      const statusBody = (await status.json()) as { serverTime?: string };
      assert.equal(typeof statusBody.serverTime, 'string');
      const overviewNoCookie = await fetch(`${base}/api/overview`);
      assert.equal(overviewNoCookie.status, 401);
      const overview = await fetch(`${base}/api/overview`, { headers });
      assert.equal(overview.status, 200);
      const overviewBody = (await overview.json()) as { ok?: boolean; policy?: { maxDebtToCoverUsd?: number } };
      assert.equal(overviewBody.ok, true);
      assert.equal(typeof overviewBody.policy?.maxDebtToCoverUsd, 'number');
      const journal = await fetch(`${base}/api/journal`, { headers });
      assert.equal(journal.status, 200);
      assert.ok(Array.isArray(await journal.json()));
      const health = await fetch(`${base}/healthz`, { headers });
      assert.equal(health.status, 200);
      assert.equal(((await health.json()) as { ok: boolean }).ok, true);
      const logout = await fetch(`${base}/logout`, { method: 'POST', headers, redirect: 'manual' });
      assert.equal(logout.status, 303);
      assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
      const missing = await fetch(`${base}/not-a-route`, { headers });
      assert.equal(missing.status, 404);
    } finally {
      child.kill('SIGTERM');
      await Promise.race([exited, sleep(2_000)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  });
});
