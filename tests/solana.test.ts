// PURPOSE: Test file that checks solana.test for aave-keeper-base.
/**
 * Read-only Solana stage: chain entry, SOL_RPC config, Jupiter v2 quote, RPC
 * context, network fee, net and floor. Every test is offline: fetch is a fake.
 *
 * The four rules the task names each have a test that fails without the rule:
 *   1. the Solana chain entry and config exist beside the EVM entries, and no
 *      EVM entry changed;
 *   2. a missing or blank SOL_RPC refuses loudly and names SOL_RPC, never zero;
 *   3. a Jupiter quote failure is reported as FAILED, never as zero;
 *   4. a route below the zero-line profit floor (net above zero) is refused with DOES NOT CLEAR.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';
import { ARB_PAIRS } from '../src/arbitrage.js';
import {
  ARBITRUM_CHAIN_ID,
  BASE_CHAIN_ID,
  ETHEREUM_CHAIN_ID,
  SOLANA_CHAIN,
  chainEntries,
  solanaChainEntry,
} from '../src/chains.js';
import {
  JUPITER_MIN_INTERVAL_MS,
  LAMPORTS_PER_SOL,
  SOLANA_RPC_ENV,
  SOL_BASE_FEE_LAMPORTS,
  SOL_MAX_COMPUTE_UNIT_LIMIT,
  SOL_MINT,
  SolanaError,
  USDC_MINT,
  computeSolanaNet,
  jupiterOrderQuote,
  readSolanaContext,
  scanSolanaQuote,
  solanaNetworkFee,
  solanaRpcCall,
  solanaRpcConfig,
  type SolanaQuoteResult,
} from '../src/solana.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TSX_LOADER = pathToFileURL(join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
const SCRIPT = join(ROOT, 'scripts', 'solana-scan.ts');
const RPC_URL = 'https://solana.example.invalid/rpc';
const GENESIS = SOLANA_CHAIN.chainId;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface RpcReply {
  health?: string;
  genesis?: string;
  slot?: number;
  fees?: Array<{ prioritizationFee: number; slot: number }>;
}

function rpcAnswer(method: string, reply: RpcReply = {}): unknown {
  if (method === 'getHealth') {
    if (reply.health !== undefined) return json({ jsonrpc: '2.0', result: reply.health, id: 1 });
    return json({ jsonrpc: '2.0', result: 'ok', id: 1 });
  }
  if (method === 'getGenesisHash') {
    return json({ jsonrpc: '2.0', result: reply.genesis ?? GENESIS, id: 1 });
  }
  if (method === 'getSlot') return json({ jsonrpc: '2.0', result: reply.slot ?? 484567503, id: 1 });
  if (method === 'getRecentPrioritizationFees') {
    const fees = reply.fees ?? [
      { prioritizationFee: 0, slot: 484567356 },
      { prioritizationFee: 7143, slot: 484567368 },
      { prioritizationFee: 100, slot: 484567380 },
    ];
    return json({ jsonrpc: '2.0', result: fees, id: 1 });
  }
  return json({ jsonrpc: '2.0', error: { code: -32601, message: `unknown method ${method}` }, id: 1 });
}

interface JupiterReply {
  leg1?: SolanaQuoteResult | 'http-429' | 'bad-body';
  leg2?: SolanaQuoteResult | 'http-429' | 'bad-body';
}

function quoteBody(outAmount: string, inputMint: string, outputMint: string, label: string): Record<string, unknown> {
  return {
    swapType: 'aggregator',
    inAmount: inputMint === SOL_MINT ? '1000000000' : '57478367',
    outAmount,
    inputMint,
    outputMint,
    router: 'metis',
    feeBps: 2,
    priceImpactPct: '-0.00024',
    routePlan: [
      {
        percent: 100,
        bps: 10000,
        swapInfo: {
          ammKey: 'GMCJvYGf5Ex2ARiMquaBDqU6iKM8uiEQkB8jCnoNfHpC',
          label,
          inputMint,
          outputMint,
          inAmount: inputMint === SOL_MINT ? '1000000000' : '57478367',
          outAmount,
        },
      },
    ],
    transaction: null,
  };
}

function fakeFetch(input: { rpc?: RpcReply; jupiter?: JupiterReply; calls?: string[]; rpcBody?: unknown[] } = {}): typeof fetch {
  let jupiterCall = 0;
  return async (urlInput, init) => {
    const url = new URL(String(urlInput));
    input.calls?.push(url.toString());
    if (url.hostname.endsWith('.invalid') || url.pathname.includes('rpc')) {
      const body = JSON.parse(String(init?.body)) as { method: string; id: number };
      input.rpcBody?.push(body);
      const answer = rpcAnswer(body.method, input.rpc);
      return answer instanceof Response ? answer : json(answer);
    }
    if (url.hostname === 'api.jup.ag') {
      assert.equal(init?.method ?? 'GET', 'GET');
      assert.equal(url.pathname, '/swap/v2/order');
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('x-api-key'), null, 'keyless quote sends no key');
      jupiterCall += 1;
      const planned = jupiterCall === 1 ? input.jupiter?.leg1 : input.jupiter?.leg2;
      if (planned === 'http-429') return json({ message: 'rate limited' }, 429);
      if (planned === 'bad-body') return json({ router: 'metis', transaction: null });
      if (planned !== undefined && typeof planned === 'object') {
        if (!planned.ok) throw new Error('test planned a failed result directly');
        return json(quoteBody(planned.outAmount, planned.inputMint, planned.outputMint, 'GoonFi V2'));
      }
      const inputMint = url.searchParams.get('inputMint');
      const outputMint = url.searchParams.get('outputMint');
      if (inputMint === SOL_MINT && outputMint === USDC_MINT) {
        return json(quoteBody('57478367', SOL_MINT, USDC_MINT, 'GoonFi V2'));
      }
      return json(quoteBody('990000000', USDC_MINT, SOL_MINT, 'Orca Whirlpool'));
    }
    return new Response('not found', { status: 404 });
  };
}

const quiet = { sleep: async (_ms: number) => {}, now: () => 0 };

describe('Solana chain entry and config', () => {
  it('lists Solana beside the EVM chains and leaves every EVM chain entry unchanged', () => {
    assert.equal(SOLANA_CHAIN.family, 'solana');
    assert.equal(SOLANA_CHAIN.name, 'solana');
    assert.equal(SOLANA_CHAIN.chainId, '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
    assert.equal(SOLANA_CHAIN.chainIdKind, 'genesis-hash');
    assert.equal(SOLANA_CHAIN.nativeToken.symbol, 'SOL');
    assert.equal(SOLANA_CHAIN.nativeToken.decimals, 9);
    assert.equal(SOLANA_CHAIN.nativeToken.baseUnit, 'lamports');
    assert.equal(SOLANA_CHAIN.rpcEnv, 'SOL_RPC');
    assert.equal(SOLANA_CHAIN.rpcEnv, SOLANA_RPC_ENV);
    assert.equal(SOLANA_CHAIN.rpcUrl, 'https://api.mainnet.solana.com');
    assert.equal(SOLANA_CHAIN.jupiterQuoteHost, 'api.jup.ag');
    assert.equal(SOLANA_CHAIN.jupiterQuoteUrl, 'https://api.jup.ag/swap/v2/order');
    assert.equal(solanaChainEntry().chainId, SOLANA_CHAIN.chainId);

    const config = JSON.parse(readFileSync(join(ROOT, 'config', 'solana', 'chain.json'), 'utf8')) as {
      schema: string;
      chainId: string;
      name: string;
      nativeToken: { symbol: string; decimals: number; baseUnit: string };
      rpc: { env: string; url: string };
      jupiter: { quoteHost: string; quoteUrl: string };
      readAtLosAngeles: string;
      sources: Array<{ url: string; readAtLosAngeles: string; claim: string }>;
    };
    assert.equal(config.schema, 'non-evm-chain-config/1');
    assert.equal(config.chainId, SOLANA_CHAIN.chainId);
    assert.equal(config.name, 'solana');
    assert.equal(config.nativeToken.symbol, 'SOL');
    assert.equal(config.nativeToken.decimals, 9);
    assert.equal(config.nativeToken.baseUnit, 'lamports');
    assert.equal(config.rpc.env, 'SOL_RPC');
    assert.equal(config.rpc.url, SOLANA_CHAIN.rpcUrl);
    assert.equal(config.jupiter.quoteHost, SOLANA_CHAIN.jupiterQuoteHost);
    assert.equal(config.jupiter.quoteUrl, SOLANA_CHAIN.jupiterQuoteUrl);
    assert.match(config.readAtLosAngeles, /^2026-12-22 /);
    assert.ok(config.sources.length >= 5);
    for (const row of config.sources) {
      assert.match(row.url, /^https:\/\//);
      assert.match(row.readAtLosAngeles, /^2026-12-22 /);
      assert.ok(row.claim.trim().length > 0);
    }

    // No EVM chain changed: same three ids, same order, same addresses.
    const entries = chainEntries();
    assert.deepEqual(entries.map((entry) => entry.chainId), [BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, ARBITRUM_CHAIN_ID]);
    assert.deepEqual(entries.map((entry) => entry.name), ['base', 'ethereum', 'arbitrum']);
    assert.equal(entries[0]?.pool, '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5');
    assert.equal(entries[1]?.pool, '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2');
    assert.equal(entries[2]?.pool, '0x794a61358D6845594F94dc1DB02A252b5b4814aD');
    assert.deepEqual(ARB_PAIRS.map((pair) => pair.chainId).sort((a, b) => a - b), [8453, 42161]);
    assert.equal(existsSync(join(ROOT, 'config', 'chains', 'solana.json')), false, 'Solana stays out of the EVM chain config directory');
  });
});

describe('SOL_RPC is mandatory and loud', () => {
  it('fails loudly and names SOL_RPC when the RPC env is missing or blank, never reporting zero', async () => {
    assert.equal(SOLANA_RPC_ENV, 'SOL_RPC');
    for (const env of [
      {},
      { SOL_RPC: '' },
      { SOL_RPC: '   ' },
      { SOL_RPC_URL: RPC_URL },
      { sol_rpc: RPC_URL },
    ]) {
      assert.throws(
        () => solanaRpcConfig(env as NodeJS.ProcessEnv),
        (error: unknown) =>
          error instanceof SolanaError && error.code === 'missing_rpc' && error.message.includes('SOL_RPC'),
        `must refuse loudly for ${JSON.stringify(Object.keys(env))}`,
      );
      await assert.rejects(
        scanSolanaQuote({ env: env as NodeJS.ProcessEnv, fetchImpl: fakeFetch() }),
        (error: unknown) =>
          error instanceof SolanaError && error.code === 'missing_rpc' && error.message.includes('SOL_RPC'),
      );
    }
    assert.equal(solanaRpcConfig({ SOL_RPC: `  ${RPC_URL}  ` }).rpcUrl, RPC_URL);
    assert.throws(
      () => solanaRpcConfig({ SOL_RPC: 'wss://solana.example.invalid' }),
      (error: unknown) => error instanceof SolanaError && error.code === 'bad_input' && error.message.includes('SOL_RPC'),
    );
  });

  it('exits 1 with SOL_RPC named when the CLI runs without SOL_RPC and prints no zero result', () => {
    const env: Record<string, string | undefined> = { ...process.env, SOL_RPC: '', SOL_RPC_URL: RPC_URL };
    delete env.SOL_RPC;
    const run = spawnSync(process.execPath, ['--import', TSX_LOADER, SCRIPT], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    assert.equal(run.status, 1, `the CLI must fail without SOL_RPC; stderr was: ${run.stderr}`);
    assert.match(`${run.stdout}\n${run.stderr}`, /SOL_RPC/);
    assert.match(`${run.stdout}\n${run.stderr}`, /FAILED/);
    assert.equal(run.stdout.includes('"netUsd"'), false, 'a missing SOL_RPC must never print a net figure');
  });
});

describe('Jupiter v2 quote and failures', () => {
  it('reads the Jupiter v2 order quote, parses route legs and paces keyless at 0.5 rps', async () => {
    assert.equal(JUPITER_MIN_INTERVAL_MS, 2_000);
    const calls: string[] = [];
    const sleeps: number[] = [];
    let now = Date.UTC(2026, 11, 22, 10, 31, 21);
    const fetchImpl = fakeFetch({ calls });
    const quote = await jupiterOrderQuote({
      inputMint: SOL_MINT,
      outputMint: USDC_MINT,
      amount: 1_000_000_000n,
      fetchImpl,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    assert.equal(quote.ok, true);
    if (!quote.ok) return;
    assert.equal(quote.status, 'OK');
    assert.equal(quote.inAmount, '1000000000');
    assert.equal(quote.outAmount, '57478367');
    assert.equal(quote.router, 'metis');
    assert.equal(quote.feeBps, 2);
    assert.equal(quote.legs.length, 1);
    assert.equal(quote.legs[0]?.label, 'GoonFi V2');
    assert.equal(quote.legs[0]?.percentBps, 10000);
    assert.match(quote.source, /^https:\/\/api\.jup\.ag\/swap\/v2\/order/);
    assert.match(quote.readAtLosAngeles, /^2026-12-22 /);
    const seen = new URL(calls[0] ?? '');
    assert.equal(seen.searchParams.get('inputMint'), SOL_MINT);
    assert.equal(seen.searchParams.get('outputMint'), USDC_MINT);
    assert.equal(seen.searchParams.get('amount'), '1000000000');

    // Second call waits 2 seconds: the documented keyless limit is 0.5 requests per second.
    await jupiterOrderQuote({ inputMint: USDC_MINT, outputMint: SOL_MINT, amount: 57n, fetchImpl, now: () => now, sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    } });
    assert.deepEqual(sleeps, [2_000]);
  });

  it('reports a Jupiter quote failure as FAILED and never as a zero, and the scan says DOES NOT CLEAR', async () => {
    const fetch429 = fakeFetch({ jupiter: { leg1: 'http-429' }, rpc: {} });
    const failed = await jupiterOrderQuote({
      inputMint: SOL_MINT,
      outputMint: USDC_MINT,
      amount: 1_000_000_000n,
      fetchImpl: fetch429,
      ...quiet,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.status, 'FAILED');
    if (!failed.ok) {
      assert.match(failed.reason, /429/);
      assert.equal('outAmount' in failed, false, 'a failed quote has no amountOut');
    }

    const badBody = await jupiterOrderQuote({
      inputMint: SOL_MINT,
      outputMint: USDC_MINT,
      amount: 1_000_000_000n,
      fetchImpl: fakeFetch({ jupiter: { leg1: 'bad-body' } }),
      ...quiet,
    });
    assert.equal(badBody.ok, false);
    if (!badBody.ok) assert.match(badBody.reason, /outAmount|inAmount|bad body/i);

    const scan = await scanSolanaQuote({
      env: { SOL_RPC: RPC_URL },
      fetchImpl: fakeFetch({ jupiter: { leg1: 'http-429' } }),
      ...quiet,
    });
    assert.equal(scan.status, 'FAILED');
    assert.equal(scan.verdict, 'DOES NOT CLEAR');
    assert.equal(scan.floorCleared, false);
    assert.equal(scan.net, undefined, 'a failed quote must not produce a zero net');
    assert.match(scan.reason ?? '', /FAILED/);
  });
});

describe('Solana RPC context and network fee', () => {
  it('reads health, genesis hash, slot and priority fees and refuses a wrong genesis hash', async () => {
    const rpcBody: unknown[] = [];
    const context = await readSolanaContext(RPC_URL, { fetchImpl: fakeFetch({ rpcBody }) });
    assert.equal(context.health, 'ok');
    assert.equal(context.genesisHash, GENESIS);
    assert.equal(context.slot, '484567503');
    assert.equal(context.prioritizationFees.samples, 3);
    assert.equal(context.prioritizationFees.maxMicroLamports, '7143');
    assert.equal(context.prioritizationFees.medianMicroLamports, '100');
    assert.match(context.source, /solana\.example\.invalid/);
    assert.deepEqual(
      rpcBody.map((body) => (body as { method: string }).method),
      ['getHealth', 'getGenesisHash', 'getSlot', 'getRecentPrioritizationFees'],
    );

    await assert.rejects(
      readSolanaContext(RPC_URL, { fetchImpl: fakeFetch({ rpc: { genesis: 'wrong-genesis' } }) }),
      (error: unknown) => error instanceof SolanaError && error.code === 'rpc_error' && /genesis/.test(error.message),
    );
    await assert.rejects(
      readSolanaContext(RPC_URL, { fetchImpl: fakeFetch({ rpc: { health: 'behind' } }) }),
      (error: unknown) => error instanceof SolanaError && error.code === 'rpc_error' && /getHealth/.test(error.message),
    );
    const direct = await solanaRpcCall({ rpcUrl: RPC_URL, method: 'getSlot', fetchImpl: fakeFetch() });
    assert.equal(direct, 484567503);
  });

  it('computes the network fee from the 5,000 lamport base fee plus the max-CU priority-fee upper bound', async () => {
    assert.equal(SOL_BASE_FEE_LAMPORTS, 5_000n);
    assert.equal(SOL_MAX_COMPUTE_UNIT_LIMIT, 1_400_000);
    assert.equal(LAMPORTS_PER_SOL, 1_000_000_000n);
    const context = await readSolanaContext(RPC_URL, { fetchImpl: fakeFetch() });
    const fee = solanaNetworkFee(context);
    assert.equal(fee.baseFeeLamports, '5000');
    // ceil(7143 * 1,400,000 / 1,000,000) = ceil(10000.2) = 10001 lamports
    assert.equal(fee.priorityFeeLamports, '10001');
    assert.equal(fee.totalLamports, '15001');
    assert.equal(fee.samples, 3);
    assert.match(fee.bound, /upper bound/);
    assert.match(fee.source, /getRecentPrioritizationFees/);
  });

  it('computes net as the USD gap minus the network fee and the slippage allowance', () => {
    const net = computeSolanaNet({
      amountInLamports: 1_000_000_000n,
      leg1OutUsdc: 57_478_367n,
      leg2OutLamports: 990_000_000n,
      solUsd: 57.478367,
      networkFeeUsd: 0.000862175505,
      slippageBps: 30,
    });
    assert.equal(net.amountInUsd, 57.478367);
    assert.equal(net.leg1OutUsd, 57.478367);
    assert.equal(net.leg2OutUsd, 56.90358333);
    assert.equal(net.gapUsd, -0.57478367);
    assert.equal(net.slippageUsd, 0.1724351);
    assert.equal(net.netUsd, -0.74808095);
    assert.throws(
      () =>
        computeSolanaNet({
          amountInLamports: 1_000_000_000n,
          leg1OutUsdc: 57_478_367n,
          leg2OutLamports: 990_000_000n,
          solUsd: Number.NaN,
          networkFeeUsd: 0,
          slippageBps: 30,
        }),
      /solUsd/,
    );
  });
});

describe('Solana scan floor verdict', () => {
  it('refuses a round-trip route whose net is zero or below (m321 zero line)', async () => {
    const scan = await scanSolanaQuote({
      env: { SOL_RPC: RPC_URL },
      fetchImpl: fakeFetch({
        jupiter: {
          leg1: { ok: true, status: 'OK', inputMint: SOL_MINT, outputMint: USDC_MINT, inAmount: '1000000000', outAmount: '57478367', router: 'metis', feeBps: 2, priceImpactPct: '0', legs: [], source: 'test', readAtUtc: '', readAtLosAngeles: '' },
          leg2: { ok: true, status: 'OK', inputMint: USDC_MINT, outputMint: SOL_MINT, inAmount: '57478367', outAmount: '990000000', router: 'metis', feeBps: 2, priceImpactPct: '0', legs: [], source: 'test', readAtUtc: '', readAtLosAngeles: '' },
        },
      }),
      ...quiet,
    });
    assert.equal(scan.status, 'OK');
    assert.equal(scan.verdict, 'DOES NOT CLEAR');
    assert.equal(scan.floorCleared, false);
    assert.ok(scan.net !== undefined);
    assert.ok(scan.net.netUsd < 0);
    assert.equal(scan.floorUsd, 0);
    assert.ok(scan.floor !== undefined && scan.floor.ok === false);
    assert.equal(scan.quotes.length, 2);
    assert.ok(scan.quotes[0]?.ok === true);
    assert.equal(scan.quotes[0].legs[0]?.label, 'GoonFi V2');
    assert.ok(scan.networkFee !== undefined);
    assert.equal(scan.networkFee.totalLamports, '15001');
  });

  it('clears the zero line only when a measured route nets above zero after costs', async () => {
    const scan = await scanSolanaQuote({
      env: { SOL_RPC: RPC_URL },
      fetchImpl: fakeFetch({
        jupiter: {
          leg1: { ok: true, status: 'OK', inputMint: SOL_MINT, outputMint: USDC_MINT, inAmount: '1000000000', outAmount: '60000000', router: 'metis', feeBps: 2, priceImpactPct: '0', legs: [], source: 'test', readAtUtc: '', readAtLosAngeles: '' },
          leg2: { ok: true, status: 'OK', inputMint: USDC_MINT, outputMint: SOL_MINT, inAmount: '60000000', outAmount: '1020000000', router: 'metis', feeBps: 2, priceImpactPct: '0', legs: [], source: 'test', readAtUtc: '', readAtLosAngeles: '' },
        },
      }),
      ...quiet,
    });
    assert.equal(scan.status, 'OK');
    assert.equal(scan.verdict, 'CLEARS');
    assert.equal(scan.floorCleared, true);
    assert.ok(scan.net !== undefined);
    assert.ok(scan.net.netUsd >= (scan.floorUsd ?? 0));
  });

  it('contains no sign or send capability and never prints the SOL_RPC value', () => {
    for (const file of ['src/solana.ts', 'scripts/solana-scan.ts']) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const forbidden of ['sendTransaction', 'signTransaction', 'privateKey', 'secretKey', 'keypair', 'writeContract']) {
        assert.equal(text.includes(forbidden), false, `${file} must not carry ${forbidden}`);
      }
    }
    const script = readFileSync(join(ROOT, 'scripts', 'solana-scan.ts'), 'utf8');
    assert.equal(/console\.log\([^)]*rpcUrl/.test(script), false, 'the CLI prints the RPC host, never the RPC URL value');
    assert.match(script, /zero line: net above zero after network fee and slippage/, 'the CLI must print the zero-line floor, not a stale extra-cent floor');
    assert.equal(script.includes('$0.01'), false, 'the CLI must not print the removed $0.01 floor');
    const solanaDoc = readFileSync(join(ROOT, 'docs', 'SOLANA.md'), 'utf8');
    assert.equal(solanaDoc.includes('$0.01'), false, 'the Solana stage doc must not state the removed $0.01 floor');
    assert.match(solanaDoc, /zero line, no extra USD floor/, 'the Solana stage doc must state the zero-line floor');
  });
});
