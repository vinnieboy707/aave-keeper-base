// PURPOSE: Operator script that runs arb spray ping for aave-keeper-base.
/**
 * Repeat ping tracker CLI (npm run spray:ping), read-only.
 *
 * Scans the configured executable pair on Ethereum, Base or Arbitrum for a
 * route whose gross gap is above the measured break-even gap for the size and
 * mode (and whose net after fees and gas is above zero). When one is found it
 * records one tracked opportunity, pings the same chain/route/size on the named
 * steady interval, writes the ping log under data/, and prints one plain-words
 * summary line per ping with California time. It stops at the moment the net
 * closes below break-even.
 *
 * Every RPC read asks the shared host rate budget first (budgetedFetch under
 * job spray-ping). The first rate-limit error backs off for the named backoff
 * before one retry, both during the initial scan and during tracked pings.
 *
 * This script never signs, sends, reads an operator key or accepts --confirm.
 * A failed read prints FAILED with its reason and is never treated as zero.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createPublicClient, http, parseAbi } from 'viem';
import { arbitrum, base, mainnet, type Chain } from 'viem/chains';
import {
  arbExecutablePairForChain,
  arbOpportunitySource,
  createEvmQuoteFn,
  type ArbExecutablePair,
} from '../src/arbitrage.js';
import { dualTime } from '../src/clock.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { budgetedFetch } from '../src/rate-budget.js';
import {
  aboveBreakEven,
  breakEvenThresholdFor,
  createPingLog,
  failedSample,
  isRateLimitError,
  REPEAT_PING_INTERVAL_LABEL,
  REPEAT_PING_INTERVAL_MS,
  REPEAT_PING_LOG_FILE,
  REPEAT_PING_RATE_BUDGET_JOB,
  REPEAT_PING_SOURCE,
  runInitialScanWithRateLimitBackoff,
  trackArbSprayOpportunity,
  type OpportunitySample,
  type OpportunitySampleOk,
  type PingLogFile,
  type TrackedOpportunity,
} from '../src/arb-spray-ping.js';

const PACE_MS = 250;
const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const premiumAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);
const CHAINS = ['ethereum', 'base', 'arbitrum'] as const;
type PingChain = (typeof CHAINS)[number];

interface Args {
  chain: PingChain | 'all';
  sizeUsd: number;
  slippageBps: number;
  rpcUrl?: string;
}

function firstLine(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(/\r?\n/)[0] ?? error.name;
}

/** First line plus any HTTP status line, so a 429 shows its status in the FAILED reason. */
function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const lines = error.message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const head = lines[0] ?? error.name;
  const status = lines.find((line) => line.startsWith('Status: '));
  return status !== undefined && !head.includes(status) ? `${head} (${status})` : head;
}

/** viem fetch that always asks the shared host rate budget before a request. */
function budgetedViemFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return budgetedFetch(REPEAT_PING_RATE_BUDGET_JOB, url, init);
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function positive(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, got ${value}`);
  return parsed;
}

function parseArgs(argv: readonly string[]): Args {
  if (argv.includes('--send') || argv.includes('--live') || argv.includes('--confirm')) {
    throw new Error('spray:ping is read-only: it never signs or sends and does not accept --confirm, --send or --live');
  }
  const valueFlags = new Set(['--chain', '--size-usd', '--slippage-bps', '--rpc-url']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (valueFlags.has(token)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} needs a value`);
      index += 1;
      continue;
    }
    throw new Error(`unknown option ${token}`);
  }
  const rawChain = (argValue(argv, '--chain') ?? 'all').toLowerCase();
  if (rawChain !== 'all' && !CHAINS.includes(rawChain as PingChain)) {
    throw new Error(`--chain must be all, ethereum, base or arbitrum; got ${rawChain}`);
  }
  const sizeUsd = positive(argValue(argv, '--size-usd'), 100, '--size-usd');
  const slippageBps = positive(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  const rpcUrl = argValue(argv, '--rpc-url');
  if (rpcUrl !== undefined) {
    if (!URL.canParse(rpcUrl)) throw new Error(`--rpc-url is not a valid URL: ${rpcUrl}`);
    const parsed = new URL(rpcUrl);
    const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname.toLowerCase());
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
      throw new Error('--rpc-url must use https (plain http is allowed only for a loopback host)');
    }
  }
  return { chain: rawChain as PingChain | 'all', sizeUsd, slippageBps, ...(rpcUrl === undefined ? {} : { rpcUrl }) };
}

function chainIdOf(chain: PingChain): 1 | 8453 | 42161 {
  if (chain === 'ethereum') return 1;
  if (chain === 'base') return 8453;
  return 42161;
}

function viemChainOf(chain: PingChain): Chain {
  if (chain === 'ethereum') return mainnet;
  if (chain === 'base') return base;
  return arbitrum;
}

function rpcUrlFor(chain: PingChain, pair: ArbExecutablePair, override: string | undefined): string {
  const fromEnv =
    chain === 'ethereum'
      ? process.env.ETHEREUM_RPC_URL
      : chain === 'base'
        ? process.env.BASE_RPC_URL
        : process.env.ARBITRUM_RPC_URL;
  const raw = override ?? (fromEnv?.trim() || `https://${pair.rpcHost}`);
  if (!URL.canParse(raw)) throw new Error(`RPC URL is not valid: ${raw}`);
  return raw;
}

type ScanResult =
  | { kind: 'candidates'; rows: OpportunitySampleOk[]; allRows: number }
  | { kind: 'failed'; sample: OpportunitySample };

/** One read-only scan of one chain/size; returns all OK route samples above and below break-even. */
async function scanChain(args: Args, chain: PingChain): Promise<ScanResult> {
  const pair = arbExecutablePairForChain(chainIdOf(chain));
  if (pair === undefined) return { kind: 'failed', sample: failedSample({ reason: `no executable pair configured for ${chain}` }) };
  const rpcUrl = rpcUrlFor(chain, pair, args.rpcUrl);
  const rpcHost = new URL(rpcUrl).host;
  const client = createPublicClient({
    chain: viemChainOf(chain),
    // retryCount 0: the shared rate budget handles retries and host fallbacks, not viem.
    transport: http(rpcUrl, {
      timeout: 30_000,
      retryCount: 0,
      fetchFn: budgetedViemFetch as typeof fetch,
    }),
  });
  try {
    const blockNumber = await client.getBlockNumber();
    const gasPriceWei = await client.getGasPrice();
    const [baseRaw, quoteRaw, premium] = await Promise.all([
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
      client.readContract({ address: pair.aavePool, abi: premiumAbi, functionName: 'FLASHLOAN_PREMIUM_TOTAL', blockNumber }),
    ]);
    const baseUsd = Number(baseRaw) / 1e8;
    const quoteUsd = Number(quoteRaw) / 1e8;
    if (!Number.isFinite(baseUsd) || baseUsd <= 0 || !Number.isFinite(quoteUsd) || quoteUsd <= 0) {
      return { kind: 'failed', sample: failedSample({ reason: `Aave oracle returned a non-positive price at ${rpcHost} block ${blockNumber}`, source: rpcHost, sampleCount: 1 }) };
    }
    const flashFeeBps = Number(premium);
    if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) {
      return { kind: 'failed', sample: failedSample({ reason: `FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`, source: rpcHost }) };
    }
    let l1FeeUsd = 0;
    if (pair.chainId === 8453) {
      const payload = representativePayload({
        to: pair.venueA.pool,
        data: '0x',
        gas: 400_000n,
        maxFeePerGas: gasPriceWei,
        maxPriorityFeePerGas: 0n,
        chainId: 8453,
      });
      const l1 = await readL1FeeUsd(client, payload, baseUsd, 8453);
      if (l1.source !== 'measured') {
        return { kind: 'failed', sample: failedSample({ reason: `Base L1 fee read FAILED: ${l1.reason ?? 'unknown'}`, source: rpcHost }) };
      }
      l1FeeUsd = l1.usd;
    }
    const amountIn = (BigInt(Math.round(args.sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
    if (amountIn <= 0n) return { kind: 'failed', sample: failedSample({ reason: 'size is too small to buy one base unit' }) };
    const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;
    const quote = createEvmQuoteFn({ client, rpcHost, blockNumber, paceMs: PACE_MS });
    const scan = await arbOpportunitySource({
      pair,
      amountIn,
      amountInUsd,
      prices: { baseUsd, quoteUsd },
      quote,
      flashFeeBps,
      gasPriceWei,
      ethUsd: baseUsd,
      l1FeeUsd,
      slippageBps: args.slippageBps,
    });
    const stamp = dualTime(Date.now());
    const rows: OpportunitySampleOk[] = [];
    const failures: string[] = [];
    for (const route of scan.routes) {
      if (route.status === 'FAILED') {
        failures.push(`${route.direction}: ${route.reason}`);
        continue;
      }
      rows.push({
        ok: true,
        chain,
        route: `${pair.id}|${route.direction}`,
        sizeUsd: args.sizeUsd,
        grossGapUsd: route.net.gapUsd,
        netUsd: route.net.netUsd,
        block: blockNumber.toString(),
        source: `${rpcHost} arbOpportunitySource at block ${blockNumber}; leg 1 ${route.leg1.source}; leg 2 ${route.leg2.source}`,
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
        sampleCount: 1,
      });
    }
    if (rows.length === 0) {
      const reason = `every direction FAILED: ${failures.join(' | ') || 'no route returned'}`;
      return {
        kind: 'failed',
        sample: failedSample({ reason, source: `${rpcHost} arbOpportunitySource`, rateLimited: isRateLimitError(reason), sampleCount: 1 }),
      };
    }
    return { kind: 'candidates', rows, allRows: scan.routes.length };
  } catch (error) {
    const reason = failureReason(error);
    return {
      kind: 'failed',
      sample: failedSample({
        reason,
        source: `${rpcHost} arbOpportunitySource`,
        rateLimited: isRateLimitError(error),
        sampleCount: 1,
      }),
    };
  }
}

function loadPingLog(): PingLogFile {
  if (!existsSync(REPEAT_PING_LOG_FILE)) return createPingLog();
  const parsed = JSON.parse(readFileSync(REPEAT_PING_LOG_FILE, 'utf8')) as Partial<PingLogFile>;
  if (parsed.version !== 1 || !Array.isArray(parsed.opportunities)) {
    throw new Error(`ping log ${REPEAT_PING_LOG_FILE} has an unexpected shape; refusing to overwrite it`);
  }
  return {
    ...createPingLog(),
    ...parsed,
    version: 1,
    readOnly: true,
    intervalMs: REPEAT_PING_INTERVAL_MS,
    intervalLabel: REPEAT_PING_INTERVAL_LABEL,
    logFile: REPEAT_PING_LOG_FILE,
    opportunities: parsed.opportunities,
  } as PingLogFile;
}

function savePingLog(log: PingLogFile): void {
  mkdirSync(dirname(REPEAT_PING_LOG_FILE), { recursive: true });
  writeFileSync(REPEAT_PING_LOG_FILE, `${JSON.stringify(log, null, 2)}\n`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const chains: readonly PingChain[] = args.chain === 'all' ? CHAINS : [args.chain];
  for (const mode of ['quote-only', 'executable'] as const) {
    const threshold = breakEvenThresholdFor(args.sizeUsd, mode);
    if (threshold === undefined) {
      throw new Error(`no measured break-even threshold for $${args.sizeUsd} ${mode}; measured sizes are $100 and $1,000`);
    }
  }
  console.log('--- arbitrage repeat ping (read-only tracker) ---');
  console.log(
    `size $${args.sizeUsd} · slippage ${args.slippageBps} bps · steady interval ${REPEAT_PING_INTERVAL_LABEL} (REPEAT_PING_INTERVAL_MS=${REPEAT_PING_INTERVAL_MS}) · ping log ${REPEAT_PING_LOG_FILE}`,
  );
  console.log('read-only: nothing is signed or sent, no operator key is read, no --confirm is accepted');
  console.log(`every RPC read asks the shared host rate budget first (job ${REPEAT_PING_RATE_BUDGET_JOB}); first rate-limit error backs off once then retries once`);

  const rows: OpportunitySampleOk[] = [];
  const failures: OpportunitySample[] = [];
  const initialBackoff: { backoffUsed: boolean } = { backoffUsed: false };
  for (const chain of chains) {
    const initialScan = await runInitialScanWithRateLimitBackoff(
      async () => {
        const scan = await scanChain(args, chain);
        if (scan.kind === 'candidates') return { ok: true as const, value: scan };
        return { ok: false as const, sample: scan.sample };
      },
      {
        sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
        onLine: (line) => console.log(line),
      },
      initialBackoff,
    );
    if (initialScan.step.ok) rows.push(...initialScan.step.value.rows);
    else failures.push(initialScan.step.sample);
  }
  const above = rows.filter((row) => aboveBreakEven(row).ok);
  for (const failure of failures) {
    if (!failure.ok) console.log(`FAILED ${failure.source}: ${failure.reason}; read ${failure.readAtLosAngeles} (${failure.readAtUtc}); n=${failure.sampleCount}`);
  }
  for (const row of rows) {
    const verdict = aboveBreakEven(row);
    console.log(
      `${verdict.ok ? 'ABOVE' : 'BELOW'} ${row.chain} ${row.route}: gross gap $${row.grossGapUsd} · net $${row.netUsd} · block ${row.block} · ${verdict.reason} · read ${row.readAtLosAngeles} (${row.readAtUtc}) · n=${row.sampleCount}`,
    );
  }
  if (above.length === 0) {
    console.log(
      `NO OPPORTUNITY: no route is above the measured break-even gap at $${args.sizeUsd}; ${rows.length} route(s) read, ${failures.length} chain(s) FAILED; nothing tracked and no ping log written`,
    );
    if (failures.length > 0) process.exitCode = 1;
    return;
  }
  const initial = [...above].sort((a, b) => b.netUsd - a.netUsd)[0] as OpportunitySampleOk;
  console.log(`TRACKED ${initial.chain} ${initial.route}: one tracked opportunity; pinging every ${REPEAT_PING_INTERVAL_LABEL} until net closes below break-even`);
  const existing = loadPingLog();
  await trackArbSprayOpportunity(
    initial,
    {
      freshSample: async (opportunity: TrackedOpportunity): Promise<OpportunitySample> => {
        const fresh = await scanChain(args, opportunity.chain as PingChain);
        if (fresh.kind === 'failed') return fresh.sample;
        const same = fresh.rows.find((row) => row.route === opportunity.route);
        if (same === undefined) {
          return failedSample({
            reason: `tracked route ${opportunity.route} is not in the fresh scan; no zero was assumed`,
            source: REPEAT_PING_SOURCE,
          });
        }
        return same;
      },
      writeLog: savePingLog,
      onLine: (line) => console.log(line),
      sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
      now: () => Date.now(),
    },
    existing,
  );
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(`arb repeat ping FAILED: ${firstLine(error)}`);
  process.exitCode = 1;
});
