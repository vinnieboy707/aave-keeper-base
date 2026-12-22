/**
 * The gap monitor: read-only eyes rows on a fixed interval.
 *
 *   npm run gap:watch
 *   npm run gap:watch -- --chains ethereum,base --max-samples 10
 *   npm run gap:watch -- --interval-seconds 60 --size-usd 500 --slippage-bps 30
 *
 * Each sample reads the eyes pairs for one chain at one pinned block on one host
 * and appends one JSON line per eyes row to jobs/gap-watch/samples.jsonl. It
 * writes jobs/gap-watch/last.json after every sample with the best net per
 * chain and whether any row clears its floor.
 *
 * Any clear row prints one stdout line starting with "GAP CLEARS" naming chain,
 * pair, direction, size, net USD and block, then writes state and exits 0.
 * A failed read is written as FAILED with host and reason and null numbers,
 * never zero, and is never counted as a clear.
 *
 * Pacing: hosts rotate between samples, the same host is never sampled again
 * within 60 seconds, and the first 429 or rate-limit error puts that host in a
 * 5-minute backoff. Quote calls keep the shared 250 ms pace. Read-only: no sign,
 * no send, no key read.
 */
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, http, parseAbi, type PublicClient } from 'viem';
import { base, mainnet } from 'viem/chains';
import { arbOpportunitySource, createEvmQuoteFn, type ArbPair } from '../src/arbitrage.js';
import {
  ETHEREUM_SINGLE_VENUES,
  EYES_EVM_PAIRS,
  eyesRowsFromArbitrage,
  runEyesScan,
  type EyesRow,
} from '../src/eyes.js';
import {
  gapWatchAlertLines,
  gapWatchExitCode,
  gapWatchLastState,
  gapWatchRateLimitError,
  gapWatchRowsFromEyes,
  type GapWatchLastState,
  type GapWatchRow,
} from '../src/gap-watch.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';

const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);

type WatchChain = 'ethereum' | 'base';
type WatchClient = Pick<PublicClient, 'readContract' | 'getGasPrice'>;

/** Recorded public hosts per chain; samples rotate between them. No key or generic RPC_URL fallback. */
const HOST_POOLS: Record<WatchChain, readonly string[]> = {
  ethereum: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
  base: ['https://base-rpc.publicnode.com', 'https://base.drpc.org'],
};

const HOST_SPACING_MS = 60_000;
const RATE_LIMIT_BACKOFF_MS = 300_000;
const QUOTE_PACE_MS = 250;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function positiveNumber(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, got ${value}`);
  return parsed;
}

function nonNegativeInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative integer, got ${value}`);
  return parsed;
}

function chainFor(chain: WatchChain): typeof mainnet | typeof base {
  return chain === 'base' ? base : mainnet;
}

function parseChains(argv: readonly string[]): WatchChain[] {
  const raw = (argValue(argv, '--chains') ?? argValue(argv, '--chain') ?? 'ethereum,base').toLowerCase();
  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error('--chains must name at least one of ethereum, base');
  const chains: WatchChain[] = [];
  for (const part of parts) {
    if (part !== 'ethereum' && part !== 'base') throw new Error(`--chains supports ethereum and base only, got ${part}`);
    if (!chains.includes(part)) chains.push(part);
  }
  return chains;
}

/** One pinned-block eyes scan for one chain on one host, through the shared quote engine. */
async function scanEvmPairAt(
  pair: ArbPair,
  sizeUsd: number,
  slippageBps: number,
  client: WatchClient,
  rpcHost: string,
  blockNumber: bigint,
): Promise<EyesRow[]> {
  const gasPriceWei = await client.getGasPrice();
  const [baseRaw, quoteRaw] = await Promise.all([
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
  ]);
  const baseUsd = Number(baseRaw) / 1e8;
  const quoteUsd = Number(quoteRaw) / 1e8;
  if (!Number.isFinite(baseUsd) || baseUsd <= 0 || !Number.isFinite(quoteUsd) || quoteUsd <= 0) {
    throw new Error(`Aave oracle returned a non-positive price for ${pair.id} at block ${blockNumber}`);
  }
  const premium = await client.readContract({
    address: pair.aavePool,
    abi: poolAbi,
    functionName: 'FLASHLOAN_PREMIUM_TOTAL',
    blockNumber,
  });
  const flashFeeBps = Number(premium);
  if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) {
    throw new Error(`Aave FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`);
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
    l1FeeUsd = l1.usd;
  }
  const amountIn = (BigInt(Math.round(sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
  if (amountIn <= 0n) throw new Error('size is too small to buy one base unit');
  const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;
  const quote = createEvmQuoteFn({ client, rpcHost, blockNumber, paceMs: QUOTE_PACE_MS });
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
    slippageBps,
  });
  return eyesRowsFromArbitrage(pair.chainName as 'ethereum' | 'base' | 'arbitrum', pair.chainId, pair, scan, sizeUsd).map((row) => ({
    ...row,
    block: blockNumber.toString(),
  }));
}

async function scanChainSample(chain: WatchChain, rpcUrl: string, sizeUsd: number, slippageBps: number): Promise<EyesRow[]> {
  const rpcHost = new URL(rpcUrl).host;
  const client = createPublicClient({
    chain: chainFor(chain),
    transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
  });
  const pairs = EYES_EVM_PAIRS.filter((pair) => pair.chainName === chain);
  const singleVenues = chain === 'ethereum' ? ETHEREUM_SINGLE_VENUES : [];
  let pinnedBlock: bigint | undefined;
  let preflightError: string | undefined;
  try {
    pinnedBlock = await client.getBlockNumber();
  } catch (err) {
    // strict: a failed block-number read becomes the FAILED reason on every pair row, never a zero row
    preflightError = firstLine(err);
  }
  const report = await runEyesScan({
    sizeUsd,
    slippageBps,
    pairs,
    singleVenues,
    scanPair: async (pair, usd) => {
      if (preflightError !== undefined) throw new Error(preflightError);
      if (pinnedBlock === undefined) throw new Error('no pinned block was read');
      return scanEvmPairAt(pair, usd, slippageBps, client, rpcHost, pinnedBlock);
    },
  });
  return report.rows;
}

interface HostState {
  nextIndex: number;
  lastUsedMs: Map<string, number>;
  backoffUntilMs: Map<string, number>;
}

const hostStates = new Map<WatchChain, HostState>();

function hostStateFor(chain: WatchChain): HostState {
  let state = hostStates.get(chain);
  if (state === undefined) {
    state = { nextIndex: 0, lastUsedMs: new Map(), backoffUntilMs: new Map() };
    hostStates.set(chain, state);
  }
  return state;
}

/** Rotate hosts, wait at least 60 s since the same host was last used, and respect 5-minute backoff. */
async function pickHost(chain: WatchChain): Promise<{ url: string; host: string }> {
  const pool = HOST_POOLS[chain];
  const state = hostStateFor(chain);
  for (;;) {
    const now = Date.now();
    let earliestReady = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < pool.length; offset += 1) {
      const index = (state.nextIndex + offset) % pool.length;
      const url = pool[index] as string;
      const lastUsed = state.lastUsedMs.get(url) ?? 0;
      const backedOffUntil = state.backoffUntilMs.get(url) ?? 0;
      const readyAt = Math.max(lastUsed + HOST_SPACING_MS, backedOffUntil);
      if (readyAt <= now) {
        state.nextIndex = (index + 1) % pool.length;
        state.lastUsedMs.set(url, now);
        return { url, host: new URL(url).host };
      }
      if (readyAt < earliestReady) earliestReady = readyAt;
    }
    const waitMs = Math.max(1, earliestReady - Date.now());
    console.log(`GAP WATCH wait chain=${chain} seconds=${Math.ceil(waitMs / 1000)} reason=per-host-60s-spacing-or-backoff`);
    await sleep(waitMs);
  }
}

function writeLast(path: string, state: GapWatchLastState): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, path);
}

function formatBest(chain: string, best: GapWatchLastState['bestNetPerChain'][string]): string {
  if (best === null) return `${chain}=none`;
  return `${chain}=${best.netUsd.toFixed(8)} pair=${best.pair} direction=${best.direction} block=${best.block} host=${best.host} readAt=${best.readAt} verdict=${best.verdict}`;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--send') || argv.includes('--live')) {
    console.error('gap-watch: refused: this read-only monitor has no send path; nothing was signed or sent');
    process.exitCode = 1;
    return;
  }
  const chains = parseChains(argv);
  const intervalSeconds = positiveNumber(argValue(argv, '--interval-seconds'), 60, '--interval-seconds');
  const maxSamples = nonNegativeInt(argValue(argv, '--max-samples'), 0, '--max-samples');
  const sizeUsd = positiveNumber(argValue(argv, '--size-usd'), 500, '--size-usd');
  const slippageBps = positiveNumber(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  if (slippageBps > 10_000) throw new Error('--slippage-bps must be 0 to 10000');
  const outDir = argValue(argv, '--out-dir') ?? 'jobs/gap-watch';
  mkdirSync(outDir, { recursive: true });
  const samplesPath = join(outDir, 'samples.jsonl');
  const lastPath = join(outDir, 'last.json');

  const samplesTaken: Record<string, number> = {};
  for (const chain of chains) samplesTaken[chain] = 0;
  const allRows: GapWatchRow[] = [];
  let exitCode = 0;

  for (;;) {
    const cycleStart = Date.now();
    for (const chain of chains) {
      if (maxSamples > 0 && (samplesTaken[chain] ?? 0) >= maxSamples) continue;
      const host = await pickHost(chain);
      const sample = (samplesTaken[chain] ?? 0) + 1;
      const eyesRows = await scanChainSample(chain, host.url, sizeUsd, slippageBps);
      const rows = gapWatchRowsFromEyes({ chain, host: host.host, sample, sizeUsd, rows: eyesRows });
      appendFileSync(samplesPath, `${rows.map((row) => JSON.stringify(row)).join('\n')}${rows.length > 0 ? '\n' : ''}`);
      allRows.push(...rows);
      samplesTaken[chain] = sample;

      const alerts = gapWatchAlertLines(rows);
      for (const line of alerts) console.log(line);
      const failed = rows.filter((row) => row.status === 'FAILED');
      const skipped = rows.filter((row) => row.status === 'SKIPPED');
      const rateLimited = failed.filter((row) => gapWatchRateLimitError(row.reason ?? ''));
      if (rateLimited.length > 0) {
        const hostState = hostStateFor(chain);
        hostState.backoffUntilMs.set(host.url, Date.now() + RATE_LIMIT_BACKOFF_MS);
        console.log(
          `GAP WATCH backoff host=${host.host} chain=${chain} seconds=300 reason=${rateLimited[0]?.reason ?? 'rate limit'}`,
        );
      }
      const bestForSample = gapWatchLastState({ rows, chains: [chain], samplesTaken: { [chain]: sample } }).bestNetPerChain[chain] ?? null;
      console.log(
        `GAP WATCH sample chain=${chain} n=${sample} host=${host.host} rows=${rows.length} ok=${rows.length - failed.length - skipped.length} failed=${failed.length} skipped=${skipped.length} clears=${alerts.length} bestNet=${bestForSample === null ? 'none' : bestForSample.netUsd.toFixed(8)}`,
      );

      const lastState = gapWatchLastState({ rows: allRows, chains, samplesTaken });
      writeLast(lastPath, lastState);
      if (alerts.length > 0) {
        console.log(
          `GAP WATCH SUMMARY samplesTaken ${chains.map((c) => `${c}=${samplesTaken[c] ?? 0}`).join(' ')} bestNet ${chains.map((c) => formatBest(c, lastState.bestNetPerChain[c] ?? null)).join(' | ')} cleared=${lastState.clearCount} failedRows=${lastState.failedCount} skippedRows=${lastState.skippedCount} exitCode=0`,
        );
        process.exitCode = 0;
        return;
      }
    }

    const done = maxSamples > 0 && chains.every((chain) => (samplesTaken[chain] ?? 0) >= maxSamples);
    if (done) break;
    if (maxSamples === 0 && argv.includes('--once')) break;
    const waitMs = intervalSeconds * 1000 - (Date.now() - cycleStart);
    if (waitMs > 0) await sleep(waitMs);
  }

  const finalState = gapWatchLastState({ rows: allRows, chains, samplesTaken });
  writeLast(lastPath, finalState);
  exitCode = gapWatchExitCode(allRows);
  console.log(
    `GAP WATCH SUMMARY samplesTaken ${chains.map((c) => `${c}=${samplesTaken[c] ?? 0}`).join(' ')} bestNet ${chains.map((c) => formatBest(c, finalState.bestNetPerChain[c] ?? null)).join(' | ')} cleared=${finalState.clearCount} failedRows=${finalState.failedCount} skippedRows=${finalState.skippedCount} exitCode=${exitCode}`,
  );
  process.exitCode = exitCode;
}

main().catch((err: unknown) => {
  console.error(`gap-watch FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
