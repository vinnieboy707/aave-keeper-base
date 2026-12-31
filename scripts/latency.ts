// PURPOSE: Operator script that runs latency for aave-keeper-base.
/**
 * The latency measurement: numbers, not adjectives.
 *
 *   npm run latency -- --rounds 200
 *
 * Two different numbers, because they answer two different questions:
 *
 * 1. **Local pipeline.** Every round of a send path that ends before the
 *    network: the bid is computed, the prepared route is validated, the payload
 *    is encoded, the ordering window is read. Timed with `performance.now()`
 *    (monotonic), recorded per attempt. This is the cost the keeper adds on top
 *    of the network, and it is the only part that a better phone cannot fix.
 * 2. **Endpoint round trip.** `eth_blockNumber` to each public RPC host, timed
 *    with the wall clock. This is the network's floor for a send: no
 *    transaction can be accepted faster than one request and its answer.
 *
 * The sample of the second is small and the hosts are public, so it is reported
 * as a floor, not a promise. Samples go to `logs/latency.jsonl`; the run prints
 * p50 and p95 and compares the p95 to the ordering unit of the chain.
 *
 * Nothing is signed. No transaction is sent. `eth_blockNumber` is read-only.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { computeBid } from '../src/bidder.js';
import { percentiles, recordSendTiming, latencyVerdict } from '../src/latency.js';
import { routeVerdict, type PreparedRoute } from '../src/prepared-routes.js';
import { ARBITRUM_ROUND_MS, BASE_BLOCK_MS, roundAt, type Chain } from '../src/rounds.js';

const HOSTS: readonly { chain: Chain; url: string }[] = [
  { chain: 'base', url: 'https://base.drpc.org' },
  { chain: 'base', url: 'https://base-rpc.publicnode.com' },
  { chain: 'arbitrum', url: 'https://arb1.arbitrum.io/rpc' },
];

const BASE_FEE = 10_000_000n; // 0.01 gwei
const GAS_LIMIT = 350_000n;
const TIP = 100_000_000n; // 0.1 gwei
const NOW = 1_800_000_000_000;

/** One send path, exactly as the keeper runs it after the trigger. */
function pipelineOnce(chain: Chain, nowMs: number): boolean {
  const bid = computeBid({
    netProfitUsd: 55,
    floorUsd: 5,
    gasLimit: GAS_LIMIT,
    baseFeeWei: BASE_FEE,
    ethUsd: 3_000,
    desiredTipWei: TIP,
    ceilingTipWei: 15_000_000_000n,
    gasEstimateAgeMs: 0,
    maxGasEstimateAgeMs: 1_000,
    balanceWei: 10_000_000_000_000_000n,
    routeReverts: 0,
  });
  if (!bid.ok) return false;

  const prepared: PreparedRoute = {
    position: '0x00000000000000000000000000000000000000aa',
    calldata: `0x${'ab'.repeat(64)}`,
    blockNumber: 1n,
    priceUsd: 3_000,
    healthFactor: 0.98,
    nonce: 7,
    gasLimit: GAS_LIMIT,
    tipWei: bid.bid.tipWei,
    builtAtMs: nowMs - 2,
  };
  const verdict = routeVerdict(
    prepared,
    { exists: true, priceUsd: 3_000, healthFactor: 0.98, nonce: 7, gasLimit: GAS_LIMIT, tipWei: bid.bid.tipWei, nowMs },
    { ttlMs: ARBITRUM_ROUND_MS },
  );
  roundAt(chain, nowMs);
  return verdict.ok;
}

function localSamples(chain: Chain, rounds: number): number[] {
  const samples: number[] = [];
  for (let index = 0; index < rounds; index += 1) {
    const started = performance.now();
    const ok = pipelineOnce(chain, NOW + index);
    const elapsed = performance.now() - started;
    // A refused pipeline is not a latency measurement; it means the fixture broke.
    if (!ok) throw new Error('the measured pipeline refused its own fixture, so the numbers would be meaningless');
    samples.push(elapsed);
  }
  return samples;
}

async function endpointSample(url: string): Promise<{ ms: number | null; error?: string }> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { ms: null, error: `HTTP ${response.status}` };
    const body = (await response.json()) as { result?: string };
    if (typeof body.result !== 'string') return { ms: null, error: 'no block number in the answer' };
    const timing = recordSendTiming({ chain: 'base', blockReceivedAtMs: started, acceptedAtMs: Date.now() });
    if (!timing.ok) return { ms: null, error: timing.reason };
    return { ms: timing.sample.ms };
  } catch (err) {
    return { ms: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function argument(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const rounds = Math.round(argument('rounds', 200));
const perHost = Math.round(argument('per-host', 5));

const local = localSamples('arbitrum', rounds);
const localStats = percentiles(local);
const localVerdict = latencyVerdict(local, ARBITRUM_ROUND_MS);

console.log(`local pipeline (bid, route check, encode, window), ${localStats.n} rounds, monotonic clock:`);
console.log(`  p50 ${localStats.p50?.toFixed(3)} ms, p95 ${localStats.p95?.toFixed(3)} ms, max ${localStats.max?.toFixed(3)} ms`);
console.log(`  ${localVerdict.reason}`);

const endpointRows: { host: string; chain: Chain; p50: number | null; p95: number | null; n: number; error?: string }[] = [];
for (const host of HOSTS) {
  const times: number[] = [];
  let error: string | undefined;
  for (let index = 0; index < perHost; index += 1) {
    const sample = await endpointSample(host.url);
    if (sample.ms === null) {
      error = sample.error;
      break;
    }
    times.push(sample.ms);
  }
  const stats = percentiles(times);
  endpointRows.push({ host: host.url, chain: host.chain, p50: stats.p50, p95: stats.p95, n: stats.n, error });
}

console.log(`\nendpoint round trip (eth_blockNumber), ${perHost} per host, wall clock:`);
for (const row of endpointRows) {
  if (row.error !== undefined) {
    console.log(`  ${row.host}: unreachable here (${row.error})`);
    continue;
  }
  console.log(`  ${row.host}: p50 ${row.p50?.toFixed(1)} ms, p95 ${row.p95?.toFixed(1)} ms over ${row.n} reads`);
}

console.log(
  `\nthresholds: Arbitrum round ${ARBITRUM_ROUND_MS} ms, Base block ${BASE_BLOCK_MS} ms. ` +
    `A send needs the local pipeline plus one endpoint round trip inside the unit, per host.`,
);
for (const row of endpointRows) {
  if (row.p95 === null) continue;
  const unit = row.chain === 'arbitrum' ? ARBITRUM_ROUND_MS : BASE_BLOCK_MS;
  const total = (localStats.p95 ?? 0) + row.p95;
  const fits = total <= unit;
  console.log(
    `  ${row.host}: p95 + pipeline ${total.toFixed(1)} ms against the ${unit} ms ${row.chain} unit: ` +
      (fits ? 'inside it' : `over by ${(total - unit).toFixed(1)} ms, so the first unit is lost by timing alone`),
  );
}

mkdirSync('logs', { recursive: true });
const record = {
  at: new Date().toISOString(),
  localPipeline: { n: localStats.n, p50: localStats.p50, p95: localStats.p95, max: localStats.max },
  endpoints: endpointRows,
  thresholds: { arbitrumRoundMs: ARBITRUM_ROUND_MS, baseBlockMs: BASE_BLOCK_MS },
};
appendFileSync('logs/latency.jsonl', `${JSON.stringify(record)}\n`);
console.log('\nwrote logs/latency.jsonl (runtime output, never committed)');
