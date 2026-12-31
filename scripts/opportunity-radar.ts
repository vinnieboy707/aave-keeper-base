#!/usr/bin/env node
// PURPOSE: Operator script that runs opportunity radar for aave-keeper-base.
/**
 * Opportunity radar runner (read-only).
 *
 * Reads committed snapshots from the repository (full borrower list, health
 * sweep, crossing history, dive-board, venue-lender matrix, base venues) and
 * performs a small paced live host check. It never signs, sends or moves
 * money and never prints a key or a keyed URL. Every failed read is FAILED and
 * an alert record, never zero and never silence.
 *
 *   npm run radar:scan
 *   npm run radar:scan -- --no-live
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { formatLosAngelesTime } from '../src/health-exact.js';
import {
  buildAlertText,
  countBorrowableLenders,
  dedupeAlerts,
  evaluateFailedRead,
  evaluateLiquidationAlert,
  evaluateOracleGap,
  evaluateRouteNetForLender,
  summariseCoverage,
  type AlertCandidate,
  type RadarLenderRow,
  type ReadStatus,
} from '../src/opportunity-radar.js';
import { budgetedFetch, hasUsableLimit, sharedRateBudget, writeRateBudgetRecord } from '../src/rate-budget.js';
import {
  emptyOpportunityQueue,
  parseOpportunityQueue,
  queueFromRadarAlerts,
  serializeOpportunityQueue,
} from '../src/opportunity-queue.js';

const ROOT = process.cwd();
const CONFIG_FILE = 'config/opportunity-radar.json';
const MATRIX_FILE = 'data/discovery/venue-lender-matrix-2026-12-23.json';
const FULL_FILE = 'data/discovery/aave-full-mainnet-2026-12-20.json';
const SWEEP_FILE = 'data/discovery/aave-health-sweep-2026-12-25.json';
const ETA_FILE = 'data/discovery/crossing-eta-2026-12-20.json';
const HISTORY_FILE = 'data/discovery/crossing-history-2026-12-22.json';
const DIVE_FILE = 'jobs/dive-board/latest.json';
const BASE_VENUES_FILE = 'data/base-venues.json';
const OUT_FILE = 'data/radar/snapshot-2026-12-26.json';
const ALERTS_FILE = 'data/radar/alerts-2026-12-26.jsonl';
const NEAR_FILE = 'data/radar/near-misses-2026-12-26.jsonl';
const STATE_HISTORY_FILE = 'state/radar/history.jsonl';
const QUEUE_FILE = 'state/radar/opportunity-queue.json';

const args = new Set(process.argv.slice(2));
const LIVE = !args.has('--no-live');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface JsonObject { [key: string]: unknown }
function readJson<T = JsonObject>(file: string): T {
  return JSON.parse(readFileSync(`${ROOT}/${file}`, 'utf8')) as T;
}
function round(value: number, places = 6): number {
  if (!Number.isFinite(value)) return value;
  const f = 10 ** places;
  return Math.round((value + Number.EPSILON) * f) / f;
}
function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

const config = readJson<JsonObject>(CONFIG_FILE);
const matrix = readJson<JsonObject>(MATRIX_FILE);
const full = readJson<JsonObject>(FULL_FILE);
const sweep = readJson<JsonObject>(SWEEP_FILE);
const eta = readJson<JsonObject>(ETA_FILE);
const history = readJson<JsonObject>(HISTORY_FILE);
const dive = readJson<JsonObject>(DIVE_FILE);
const baseVenues = readJson<JsonObject>(BASE_VENUES_FILE);

const startedMs = Date.now();
const startedAtUtc = new Date(startedMs).toISOString();
const readAtPt = formatLosAngelesTime(new Date(startedMs));
const scanConfig = config.scan as JsonObject;
const alertLevels = config.alertLevels as JsonObject;
const nearLineMax = num(alertLevels.nearLineMax) ?? 1.05;
const gapLevels = (alertLevels.oracleGapLevelsBps as number[]) ?? [5, 10, 25, 50, 100, 250, 500];
const formingMoveBps = num(alertLevels.routeFormingMoveBps) ?? 25;
const floorUsd = num(alertLevels.routeFloorUsd) ?? 1;
const paceMs = num(scanConfig.pacingMs) ?? 400;

// ---------------------------------------------------------------------------
// 1. Live host checks (small, paced, no keys printed)
// ---------------------------------------------------------------------------
const rpcRows: JsonObject[] = [];
let liveRequests = 0;
let liveLimitsHit = 0;
let liveFailures = 0;
const failedAlerts: AlertCandidate[] = [];

function rateBudgetRefusal(url: string): string | undefined {
  const budget = sharedRateBudget();
  const id = budget.hostIdFor(url);
  if (id === undefined) return 'host is not listed in config/rate-budget.json; missing limit is FAILED and no request was sent';
  const spec = budget.hostSpec(id);
  if (spec === undefined) return `host ${id} is missing from config/rate-budget.json; no request was sent`;
  if (!hasUsableLimit(spec) || spec.limit === null) {
    return spec.limitStatus === 'NOT_CALLED'
      ? `NOT CALLED for ${id}: link or reference row; no request was sent`
      : `LIMIT FAILED for ${id}: no documented numeric limit; no request was sent`;
  }
  return undefined;
}

async function probeRpc(row: JsonObject): Promise<void> {
  const url = str(row.url);
  const chain = str(row.chain);
  const started = Date.now();
  if (!url || !LIVE) {
    rpcRows.push({ ...row, worksNow: url ? 'OK' : 'NOT_WIRED', liveCheck: url ? 'NOT_RUN_OFFLINE' : 'NO_ENDPOINT', liveRequests: 0, readAtPt, reason: url ? 'live probe disabled by --no-live' : 'no free endpoint recorded in repo' });
    return;
  }
  const refused = rateBudgetRefusal(url);
  if (refused !== undefined) {
    liveFailures += 1;
    rpcRows.push({ ...row, worksNow: 'FAILED', liveCheck: 'SKIPPED_LIMIT_FAILED', liveRequests: 0, readAtPt, reason: refused });
    failedAlerts.push(evaluateFailedRead({ chain, subject: `RPC host ${str(row.id)}`, what: 'live host probe', reason: refused, readAtPt, source: url, oneThingToCapture: 'record the vendor limit with its source URL and read time in config/rate-budget.json before sending' }));
    return;
  }
  liveRequests += 1;
  try {
    const body = chain === 'solana'
      ? { jsonrpc: '2.0', id: 1, method: 'getHealth' }
      : { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] };
    const res = await budgetedFetch('radar-scan', url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(num(scanConfig.hostTimeoutMs) ?? 8000) });
    const text = await res.text();
    let parsed: JsonObject | null = null;
    try { parsed = JSON.parse(text) as JsonObject; }
    // strict: malformed JSON body becomes a FAILED probe with HTTP status and body text recorded in the reason below
    catch { parsed = null; }
    const limit = res.status === 429 || /rate limit|quota/i.test(text);
    if (limit) liveLimitsHit += 1;
    const ok = res.ok && parsed !== null && parsed.error === undefined && (parsed.result !== undefined);
    if (!ok) liveFailures += 1;
    const reason = ok ? null : (`HTTP ${res.status}: ${text.slice(0, 180)}`);
    rpcRows.push({ ...row, worksNow: ok ? 'OK' : 'FAILED', liveCheck: 'PROBED', liveRequests: 1, latencyMs: Date.now() - started, readAtPt, blockOrSlot: ok ? String(parsed?.result ?? '') : null, reason });
    if (!ok) {
      failedAlerts.push(evaluateFailedRead({ chain, subject: `RPC host ${str(row.id)}`, what: 'live host probe', reason: String(reason), readAtPt, source: url, oneThingToCapture: 'move the read to the next recorded host and keep the pace below its limit' }));
    }
  } catch (error) {
    liveFailures += 1;
    const reason = error instanceof Error ? error.message : String(error);
    rpcRows.push({ ...row, worksNow: 'FAILED', liveCheck: 'PROBED', liveRequests: 1, latencyMs: Date.now() - started, readAtPt, blockOrSlot: null, reason });
    failedAlerts.push(evaluateFailedRead({ chain, subject: `RPC host ${str(row.id)}`, what: 'live host probe', reason, readAtPt, source: url, oneThingToCapture: 'move the read to the next recorded host and keep the pace below its limit' }));
  }
}

async function probeEtherscan(): Promise<JsonObject> {
  const key = process.env.ETHERSCAN_API_KEY;
  const base: JsonObject = { chain: 'ethereum', subject: 'Etherscan V2 eth_blockNumber chain 1', purpose: 'verify the single ETHERSCAN_API_KEY can read logs on supported chains', keyPresent: Boolean(key), rateLimit: 'free plan 3 calls/s; one call at 500 ms', quota: 'free plan; Base chain 8453 refused on 2026-12-20 with Free API access is not supported for this chain', readAtPt };
  if (!LIVE) return { ...base, worksNow: 'NOT_RUN_OFFLINE', reason: 'live probe disabled by --no-live' };
  if (!key) {
    liveFailures += 1;
    failedAlerts.push(evaluateFailedRead({ chain: 'ethereum', subject: 'Etherscan V2', what: 'chain 1 proxy eth_blockNumber', reason: 'ETHERSCAN_API_KEY is not set', readAtPt, source: 'api.etherscan.io', oneThingToCapture: 'set ETHERSCAN_API_KEY in project secrets and rerun the radar' }));
    return { ...base, worksNow: 'FAILED', reason: 'ETHERSCAN_API_KEY is not set' };
  }
  const etherscanUrl = `https://api.etherscan.io/v2/api?chainid=1&module=proxy&action=eth_blockNumber&apikey=${encodeURIComponent(key)}`;
  const refusedEtherscan = rateBudgetRefusal(etherscanUrl);
  if (refusedEtherscan !== undefined) {
    liveFailures += 1;
    failedAlerts.push(evaluateFailedRead({ chain: 'ethereum', subject: 'Etherscan V2', what: 'chain 1 proxy eth_blockNumber', reason: refusedEtherscan, readAtPt, source: 'api.etherscan.io', oneThingToCapture: 'record the Etherscan limit with its source URL and read time before sending' }));
    return { ...base, worksNow: 'FAILED', reason: refusedEtherscan };
  }
  liveRequests += 1;
  try {
    const url = etherscanUrl;
    const res = await budgetedFetch('radar-scan', url, { signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    const status = res.status === 200 && /"result"\s*:\s*"0x[0-9a-f]+"/i.test(text);
    if (res.status === 429 || /rate limit|quota/i.test(text)) liveLimitsHit += 1;
    if (!status) liveFailures += 1;
    const safeText = text.replace(/apikey=[^&\s"]+/gi, 'apikey=REDACTED').slice(0, 220);
    if (!status) failedAlerts.push(evaluateFailedRead({ chain: 'ethereum', subject: 'Etherscan V2', what: 'chain 1 proxy eth_blockNumber', reason: safeText, readAtPt, source: 'api.etherscan.io', oneThingToCapture: 'check the Etherscan key/plan before rerunning the radar' }));
    return { ...base, worksNow: status ? 'OK' : 'FAILED', reason: status ? null : safeText };
  } catch (error) {
    liveFailures += 1;
    const reason = error instanceof Error ? error.message : String(error);
    failedAlerts.push(evaluateFailedRead({ chain: 'ethereum', subject: 'Etherscan V2', what: 'chain 1 proxy eth_blockNumber', reason, readAtPt, source: 'api.etherscan.io', oneThingToCapture: 'check network access and rerun the radar' }));
    return { ...base, worksNow: 'FAILED', reason };
  }
}

if (LIVE) {
  const hosts = (config.rpcHosts as JsonObject[]).filter((h) => str(h.url) !== '');
  for (let i = 0; i < hosts.length; i += 1) {
    await probeRpc(hosts[i]!);
    await sleep(paceMs);
  }
  await sleep(paceMs);
  const etherscanProbe = await probeEtherscan();
  const explorers = (config.explorers as JsonObject[]).map((e) => {
    if (str(e.id) !== 'etherscan-v2') return { ...e, worksNow: str(e.status) === 'not_wired' ? 'NOT_WIRED' : str(e.status) };
    return { ...e, worksNow: str(etherscanProbe.worksNow), liveCheck: str(etherscanProbe.worksNow) === 'FAILED' ? str(etherscanProbe.reason) : null };
  });
  (config as JsonObject).__explorers = explorers;
}
const explorersFinal = ((config as JsonObject).__explorers as JsonObject[] | undefined) ?? (config.explorers as JsonObject[]).map((e) => ({ ...e, worksNow: str(e.status) }));

// ---------------------------------------------------------------------------
// 2. Chains coverage (config rows plus host result and borrower coverage)
// ---------------------------------------------------------------------------
const rpcByChain = new Map<string, JsonObject[]>();
for (const row of rpcRows) {
  const chain = str(row.chain);
  const list = rpcByChain.get(chain) ?? [];
  list.push(row);
  rpcByChain.set(chain, list);
}
const chains = (config.chains as JsonObject[]).map((c) => {
  const id = str(c.id);
  const probes = (rpcByChain.get(id) ?? []).map((p) => ({ id: str(p.id), url: str(p.url), worksNow: str(p.worksNow), latencyMs: num(p.latencyMs), reason: p.reason ?? null }));
  const anyOk = probes.some((p) => p.worksNow === 'OK');
  let status: string = str(c.status);
  if (id !== 'solana' && probes.length > 0 && !anyOk) status = 'FAILED';
  return {
    ...c,
    status,
    rpcWorksNow: probes.length === 0 ? 'NOT_WIRED' : anyOk ? 'OK' : 'FAILED',
    probes,
    accountsSeen: id === 'ethereum' ? num((sweep as JsonObject & { counts?: JsonObject }).counts?.addressesRead) ?? 0
      : id === 'base' ? 14
        : id === 'arbitrum' ? 25
          : 0,
    accountsSource: id === 'ethereum' ? `aave-health-sweep-2026-12-25 (91,750 addresses; 28,411 with debt at 2026-12-20 16:07:17 PST)`
      : id === 'base' ? 'short 2,000-block Borrow window at 2026-12-20 13:33:19 PST; full history NOT scanned'
        : id === 'arbitrum' ? 'short 10,000-block Borrow window at 2026-12-20 13:33:35 PST; full history NOT scanned'
          : 'not discovered',
  };
});
const chainSummary = summariseCoverage(chains.map((c) => ({ id: str((c as JsonObject).id), status: str((c as JsonObject).status) })));

// ---------------------------------------------------------------------------
// 3. Venues and explorer/RPC coverage
// ---------------------------------------------------------------------------
const matrixVenues = (matrix.venues as JsonObject[]) ?? [];
const venues = (config.venues as JsonObject[]).map((v) => {
  const name = str(v.name);
  const matching = matrixVenues.filter((mv) => {
    const mvName = str(mv.name);
    return mvName === name || (name === 'PancakeSwap' && /pancake/i.test(mvName)) || (name === 'Aerodrome' && /aerodrome/i.test(mvName)) || (name === 'Balancer V2' && /balancer/i.test(mvName) && /v2/i.test(mvName));
  });
  const matrixReach = matching.map((mv) => ({ venueId: str(mv.id), chain: str(mv.chain), liveReach: str((mv.liveReach as JsonObject | undefined)?.status), router: str((mv.router as JsonObject | undefined)?.status), supporting: ((mv.supporting as JsonObject[]) ?? []).length }));
  return { ...v, matrixReach };
});
const venueSummary = summariseCoverage(venues.map((v) => ({ id: str((v as JsonObject).id), status: str((v as JsonObject).status) })));
const basePools = ((baseVenues.venues as JsonObject | undefined)?.uniswap_v3_base as JsonObject | undefined)?.pools as JsonObject[] | undefined;
const basePoolRows = Array.isArray(basePools) ? basePools.length : 0;

// ---------------------------------------------------------------------------
// 4. Liquidations ahead of time
// ---------------------------------------------------------------------------
const sweepCounts = sweep.counts as JsonObject;
const sweepBelow = (sweep.belowOne as JsonObject[]) ?? [];
const firstTimeBelowLine = sweepBelow.filter((a) => a.liquidatedBefore === false);
const previouslyLiquidatedBelowLine = sweepBelow.filter((a) => a.liquidatedBefore === true);
const sweepReadAtPt = str((sweep.pinnedHead as JsonObject | undefined)?.readAtPt, '2026-12-25 00:53:24 PST');

interface HistoryRow {
  address: string;
  healthNow: number | null;
  healthStart: number | null;
  debtUsd: number | null;
  bestCollateralSymbol: string | null;
  bestBonusBps: number | null;
}
const historyMap = new Map<string, HistoryRow>();
for (const row of ((eta.rows as JsonObject[]) ?? [])) {
  const address = str(row.address);
  if (!address) continue;
  historyMap.set(address.toLowerCase(), {
    address,
    healthNow: num(row.healthNow),
    healthStart: num(row.healthStart),
    debtUsd: num(row.debtUsd),
    bestCollateralSymbol: null,
    bestBonusBps: null,
  });
}
const historyWindowHours = (num((eta as JsonObject).windowHours) ?? 0) || ((num((eta as JsonObject).windowMinutes) ?? 0) / 60);
const historySurfaces = ((history.accounts as JsonObject[]) ?? []).map((a) => {
  const samples = ((a.samples as JsonObject[]) ?? []).filter((s) => num(s.healthFactor) !== null);
  const last = samples[samples.length - 1];
  const first = samples[0];
  return { rank: num(a.rank), address: str(a.address), samples: samples.length, firstHealth: num(first?.healthFactor), lastHealth: num(last?.healthFactor), firstAt: first ? String(first.timestampMs ?? '') : null, lastAt: last ? String(last.timestampMs ?? '') : null };
});
const historyReadAtPt = str((history as JsonObject).readTimeLa, '2026-12-22');
const diveAccounts = (dive.accounts as JsonObject[]) ?? [];
const diveReadAtPt = str(dive.readAtPt, '2026-12-25 19:31:07 PST');
const diveByAddress = new Map<string, JsonObject>();
for (const a of diveAccounts) diveByAddress.set(str(a.address).toLowerCase(), a);

const closestRows = diveAccounts
  .filter((a) => str(a.status) === 'with-debt' && num(a.healthFactor) !== null)
  .map((a) => {
    const address = str(a.address);
    const h = historyMap.get(address.toLowerCase());
    const coll = ((a.collateral as JsonObject[]) ?? [])[0];
    return {
      address,
      chain: 'ethereum',
      healthFactor: num(a.healthFactor),
      healthStart: h?.healthStart ?? null,
      healthNow: num(a.healthFactor),
      debtUsd: num(a.totalDebtUsd),
      collateralSymbol: coll ? str(coll.symbol) : null,
      collateralAsset: coll ? str(coll.asset) : null,
      bestCollateralSymbol: coll ? str(coll.symbol) : null,
      bestBonusBps: coll ? num(coll.liquidationBonusBps) : null,
      nearestGapPct: num(a.nearestGapPct),
      nearestGapStatus: str(a.nearestGapStatus),
      timeToLineHours: h && h.healthStart !== null && historyWindowHours > 0 && h.healthStart > (h.healthNow ?? 0)
        ? round(Math.max(0, ((h.healthNow ?? 1) - 1) / ((h.healthStart - (h.healthNow ?? 1)) / historyWindowHours)), 4)
        : null,
      timeToLineSource: h ? 'crossing-eta-2026-12-20 real health change' : 'no recorded real health change',
      readAtPt: diveReadAtPt,
    };
  })
  .sort((a, b) => (a.healthFactor ?? 99) - (b.healthFactor ?? 99));
const closest = closestRows.slice(0, 25);

const nearLineFirstTime: JsonObject[] = [];
const nearLinePrevLiquidated: JsonObject[] = [];
for (const a of diveAccounts) {
  const hf = num(a.healthFactor);
  const debt = num(a.totalDebtUsd);
  if (str(a.status) !== 'with-debt' || hf === null || debt === null || hf < 1 || hf > nearLineMax) continue;
  const address = str(a.address);
  const prev = sweepBelow.find((b) => str(b.address).toLowerCase() === address.toLowerCase());
  const wasLiquidated = prev ? prev.liquidatedBefore === true : false;
  const row = { address, chain: 'ethereum', healthFactor: hf, debtUsd: debt, liquidatedBefore: wasLiquidated, source: 'dive-board 2026-12-25 19:31:07 PST; liquidation history from aave-health-sweep', readAtPt: diveReadAtPt };
  if (wasLiquidated) nearLinePrevLiquidated.push(row);
  else nearLineFirstTime.push(row);
}

// Liquidation alerts that would have fired from the two committed snapshots in the last 24 hours.
const backcastAlerts: AlertCandidate[] = [];
for (const a of closest) {
  const alert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: a.healthFactor, debtUsd: a.debtUsd,
    liquidatedBefore: nearLinePrevLiquidated.some((r) => str(r.address).toLowerCase() === str(a.address).toLowerCase()),
    nearLineMax: 1.01, readAtPt: diveReadAtPt, source: 'dive-board 2026-12-25 19:31:07 PST + aave-health-sweep liquidation history',
    oneThingToCapture: 'sign liquidation on the nearest collateral at the recorded Aave trigger price',
    bestCollateralSymbol: a.bestCollateralSymbol, bestBonusBps: a.bestBonusBps, timeToLineHours: a.timeToLineHours,
  });
  if (alert) backcastAlerts.push(alert);
}
for (const a of firstTimeBelowLine) {
  const alert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: num(a.healthFactor), debtUsd: num(a.debtUsd),
    liquidatedBefore: false, nearLineMax, readAtPt: sweepReadAtPt, source: 'aave-health-sweep-2026-12-25 (read 00:54:26 PST)',
    oneThingToCapture: 'sign LiquidationCall while the account still owes debt; it was never liquidated before',
  });
  if (alert) backcastAlerts.push(alert);
}
for (const a of previouslyLiquidatedBelowLine) {
  const alert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: num(a.healthFactor), debtUsd: num(a.debtUsd),
    liquidatedBefore: true, nearLineMax, readAtPt: sweepReadAtPt, source: 'aave-health-sweep-2026-12-25 + LiquidationCall history',
    oneThingToCapture: 'sign LiquidationCall while the partly liquidated account still owes debt',
  });
  if (alert) backcastAlerts.push(alert);
}

for (const a of nearLineFirstTime) {
  const alert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: num(a.healthFactor), debtUsd: num(a.debtUsd),
    liquidatedBefore: false, nearLineMax, readAtPt: diveReadAtPt, source: 'dive-board 2026-12-25 19:31:07 PST + aave-health-sweep liquidation history',
    oneThingToCapture: 'sign liquidation on the nearest collateral at the recorded Aave trigger price',
  });
  if (alert) backcastAlerts.push(alert);
}
for (const a of nearLinePrevLiquidated) {
  const alert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: num(a.healthFactor), debtUsd: num(a.debtUsd),
    liquidatedBefore: true, nearLineMax, readAtPt: diveReadAtPt, source: 'dive-board 2026-12-25 19:31:07 PST + LiquidationCall history',
    oneThingToCapture: 'sign liquidation while the partly liquidated account still owes debt',
  });
  if (alert) backcastAlerts.push(alert);
}

// Real oracle vs market gap from dive-board collateral rows (12-25 19:31:07 PST).
const oracleGapRows: JsonObject[] = [];
const nearMissCandidates: AlertCandidate[] = [];
const seenGapKeys = new Set<string>();
for (const a of diveAccounts) {
  for (const c of ((a.collateral as JsonObject[]) ?? [])) {
    const symbol = str(c.symbol);
    if (!symbol || seenGapKeys.has(symbol)) continue;
    seenGapKeys.add(symbol);
    const oracle = num(c.oraclePriceUsd);
    const market = num(c.marketPriceUsd);
    const gap = evaluateOracleGap({
      chain: 'ethereum', collateralSymbol: symbol, oraclePriceUsd: oracle, marketPriceUsd: market,
      levelsBps: gapLevels, readAtPt: diveReadAtPt, source: 'dive-board latest.json collateral oracle and market reads',
      oneThingToCapture: 'watch the borrowers whose collateral is this asset and sign liquidation if health reaches 1.00',
    });
    oracleGapRows.push({ collateralSymbol: symbol, oraclePriceUsd: oracle, marketPriceUsd: market, status: gap.status, gapBps: gap.gapBps, levelBps: gap.levelBps, direction: gap.direction, reason: gap.reason ?? null, readAtPt: gap.readAtPt });
    if (gap.alert && gap.alert.rule === 'oracle_market_gap') backcastAlerts.push(gap.alert);
    if (gap.status === 'OK' && gap.alert === null && gap.absGapBps !== null && gap.absGapBps > 0) {
      const near: AlertCandidate = {
        rule: 'oracle_market_gap', severity: 'near_miss',
        dedupeKey: `near:oracle:${symbol}:${diveReadAtPt.slice(0, 10)}`,
        chain: 'ethereum', subject: `${symbol} oracle-vs-market gap`,
        numbers: { oraclePriceUsd: oracle, marketPriceUsd: market, gapBps: gap.gapBps, firstLevelBps: gapLevels[0] ?? null, levelBps: null },
        readAtPt: diveReadAtPt, source: 'dive-board latest.json collateral oracle and market reads',
        oneThingToCapture: 'keep watching; no alert level crossed yet', text: '',
      };
      near.text = buildAlertText(near);
      nearMissCandidates.push(near);
    }
  }
}
// Watched near-line accounts just outside the alert threshold (above nearLineMax up to 1.10).
for (const a of diveAccounts) {
  const hf = num(a.healthFactor);
  const debt = num(a.totalDebtUsd);
  if (str(a.status) !== 'with-debt' || hf === null || debt === null || hf <= nearLineMax || hf > 1.10) continue;
  const baseAlert = evaluateLiquidationAlert({
    chain: 'ethereum', address: str(a.address), healthFactor: hf, debtUsd: debt,
    liquidatedBefore: false, nearLineMax: 1.10, readAtPt: diveReadAtPt, source: 'dive-board 2026-12-25 19:31:07 PST',
    oneThingToCapture: 'keep watching until health falls into the alert band',
  });
  if (!baseAlert) continue;
  const near: AlertCandidate = { ...baseAlert, severity: 'near_miss', dedupeKey: `near:${baseAlert.dedupeKey}`, text: '' };
  near.text = buildAlertText(near);
  nearMissCandidates.push(near);
}

// ---------------------------------------------------------------------------
// 5. Routes: true net after every lender fee, gap forming, sizes
// ---------------------------------------------------------------------------
const quotes = (matrix.quotes as JsonObject[]) ?? [];
const lendersRaw = (matrix.lenders as JsonObject[]) ?? [];
const lenderFees: Array<{ id: number; name: string; feeBps: number | null; feeStatus: string }> = [];
const lenderRows: RadarLenderRow[] = [];
for (const l of lendersRaw) {
  const providerId = num(l.providerId) ?? 0;
  const chainEntries = Object.entries((l.chains as JsonObject) ?? {});
  const liveChains = chainEntries.filter(([, v]) => str((v as JsonObject).status) === 'LIVE').map(([k]) => k);
  const ethereum = (l.chains as JsonObject)?.ethereum as JsonObject | undefined;
  const feeObj = (ethereum?.fee as JsonObject | undefined) ?? {};
  const feeBps = num(feeObj.bps);
  lenderFees.push({ id: providerId, name: str(l.name), feeBps, feeStatus: feeBps === null ? 'UNKNOWN' : 'LIVE_OR_DOC' });
  const capReads = (ethereum?.cap as JsonObject | undefined)?.reads as JsonObject[] | undefined;
  const liquidityText = Array.isArray(capReads)
    ? capReads.slice(0, 2).map((r) => `${str(r.symbol)} ${str(r.formatted)} on ${str(r.contract)}`).join('; ')
    : 'not available';
  const canBorrowToday = l.canFundOneTx === true && liveChains.length > 0;
  const overall: ReadStatus = canBorrowToday ? 'OK' : 'NOT_WIRED';
  const docsIntegrated = canBorrowToday && feeBps !== null;
  lenderRows.push({
    providerId,
    name: str(l.name),
    status: overall,
    canBorrowToday,
    entry: str(l.entry),
    callback: str(l.callback),
    feeBps,
    feeBpsText: str(feeObj.text),
    feeSource: str(feeObj.docUrl),
    feeReadAtPt: str(feeObj.readAtPt) || str(l.docReadAtPt),
    feeStatus: feeBps === null ? 'UNKNOWN' : 'OK',
    chainsLive: liveChains,
    chainsStatus: Object.fromEntries(chainEntries.map(([k, v]) => [k, str((v as JsonObject).status)])),
    availableLiquidity: liquidityText,
    liquiditySource: `data/discovery/venue-lender-matrix-2026-12-23.json at 2026-12-24 03:52-03:54 PST`,
    docsUrl: str(l.docUrl),
    docsReadAtPt: str(l.docReadAtPt),
    docsIntegrated,
    docsStatus: docsIntegrated ? 'integrated: fee and repayment rule recorded from live read or vendor docs' : 'partial or left out: no numeric fee or no one-tx callback',
    canFundOneTx: l.canFundOneTx === true,
    canFundNote: str(l.canFundNote),
  });
}
const borrowableToday = countBorrowableLenders(lenderRows);

const routeRows: JsonObject[] = [];
const routeTrueNetByLender: JsonObject[] = [];
const routeQuotes = quotes.map((q) => {
  const chain = str(q.chain);
  const pair = str(q.pair);
  const cycles = ((q.cycles as JsonObject[]) ?? []);
  const sizes = ((q.sizes as JsonObject[]) ?? []).map((s) => ({ id: str(s.id), valueUsd: num(s.valueUsd) }));
  const top3 = (q.top3 as JsonObject[]) ?? [];
  const best = top3[0] ?? null;
  const cycleRows = cycles.filter((c) => str(c.status).startsWith('OK')).map((c) => ({
    id: str(c.id), pair, chain, sizeId: str(c.sizeId), sizeValueUsd: num(c.sizeValueUsd),
    grossGapBps: num(c.grossGapBps), netUsd: num(c.netUsd), netBps: num(c.netBps),
    lender: str(c.lender), lenderFeeBps: num(c.lenderFeeBps), networkFeeUsd: num(c.networkFeeUsd),
    status: 'OK', readAtPt: str(c.legs && (c.legs as JsonObject[])[0]?.readAtPt) || str(q.readAtPt),
  }));
  for (const c of cycleRows) {
    routeRows.push(c);
    const gross = num(c.grossGapBps);
    const netUsd = num(c.netUsd);
    const sizeValue = num(c.sizeValueUsd) ?? 0;
    const baseFee = num(c.lenderFeeBps) ?? 0;
    const netBeforeLenderFee = netUsd === null ? null : round(netUsd + (sizeValue * baseFee) / 10000, 6);
    if (chain === 'solana') {
      routeTrueNetByLender.push({ cycleId: str(c.id), chain, pair, sizeId: str(c.sizeId), lenderId: null, lenderName: null, lenderFeeBps: null, netUsd: netUsd, status: 'FAILED', reason: 'no Solana flash lender is wired; route net is before any lender fee' });
      continue;
    }
    for (const lf of lenderFees) {
      if (lf.feeBps === null) {
        routeTrueNetByLender.push({ cycleId: str(c.id), chain, pair, sizeId: str(c.sizeId), lenderId: lf.id, lenderName: lf.name, lenderFeeBps: null, netUsd: null, status: 'FAILED', reason: 'lender fee is UNKNOWN; true net cannot be computed' });
        continue;
      }
      const evaluated = evaluateRouteNetForLender({
        chain, pair, sizeId: str(c.sizeId), sizeValueUsd: sizeValue, netBeforeLenderFeeUsd: netBeforeLenderFee,
        lenderId: lf.id, lenderName: lf.name, lenderFeeBps: lf.feeBps, floorUsd,
        grossGapBps: gross, previousGrossGapBps: null, formingMoveBps,
        readAtPt: str(c.readAtPt), source: 'venue-lender-matrix-2026-12-23 live quotes', oneThingToCapture: 'sign the two-leg route through the wired executor once a route entry exists',
      });
      routeTrueNetByLender.push({ cycleId: str(c.id), chain, pair, sizeId: str(c.sizeId), lenderId: lf.id, lenderName: lf.name, lenderFeeBps: lf.feeBps, netUsd: evaluated.netUsd, status: evaluated.status, reason: evaluated.reason ?? null });
      if (evaluated.alert) backcastAlerts.push(evaluated.alert);
    }
  }
  return {
    chain, pair, sizesCount: sizes.length, sizes,
    venues: ((q.venues as JsonObject[]) ?? []).map((v) => ({ id: str(v.id), name: str(v.name), feeBps: num(v.feeBps), feeStatus: str(v.feeStatus) })),
    cyclesQuoted: cycles.length, cyclesOk: cycleRows.length,
    positiveNet: num((q.summary as JsonObject)?.positive) ?? 0,
    best: best ? { cycleId: str(best.cycleId), netUsd: num(best.netUsd), netBps: num(best.netBps), grossGapBps: num(best.grossGapBps), sizeId: str(best.sizeId) } : null,
    summary: str((q.summary as JsonObject)?.text),
    readAtPt: str(q.readAtPt),
  };
});
// Route gap history: compare the same cycle across the matrix (only one timestamp in repo), so no forming alert is invented.
const routeGapHistoryNote = 'Only one committed route quote timestamp exists (2026-12-24 03:52-03:56 PST), so forming-gap history has n=1 and no gaps are claimed between snapshots. The radar stores each scan in state/radar/history.jsonl for future scans to compare.';

// ---------------------------------------------------------------------------
// 6. Out of reach and what needs Chenzo
// ---------------------------------------------------------------------------
const outOfReach: JsonObject[] = [
  { item: 'Base full historical Aave borrower discovery', why: 'Etherscan V2 free plan refuses Base (chain 8453); the committed scan covers only a 2,000-block window. A paid Etherscan V2 plan or a long free log scan is needed.', status: 'FAILED', needsChenzo: 'money decision: pay for Etherscan V2 full-chain plan, or approve a long paced free log scan' },
  { item: 'Arbitrum full historical Aave borrower discovery', why: 'The committed scan covers only a 10,000-block window; free arb1 log window is 5,000 blocks and publicnode/drpc refuse 500+ block ranges.', status: 'FAILED', needsChenzo: 'decision: pay for Etherscan V2 full-chain plan or approve a long paced free log scan' },
  { item: 'Optimism, Polygon, BNB Chain, Avalanche C-Chain readers', why: 'No keeper chain config, Aave pool address, log reader or venue reader is wired. Optimism/Polygon/BNB free RPC probes answer, but nothing reads them. Avalanche has no recorded free endpoint.', status: 'NOT_WIRED', needsChenzo: 'decision: prioritize chains and approve key/endpoint choices; no paid key is needed for Optimism/Polygon/BNB probes' },
  { item: 'Velodrome (Optimism) and 1inch routes', why: 'Velodrome is on an unwired chain; the 1inch API is recorded dead/refused and ONEINCH_API is not set.', status: 'NOT_WIRED', needsChenzo: 'key/decision: set ONEINCH_API or choose another 1inch data source; wire Optimism first' },
  { item: 'Live route quotes at all five sizes for every pair and venue', why: 'Committed live quotes cover only WETH/USDC on 3 EVM chains plus SOL/USDC on Solana, at 2 sizes; 13 venue families have no live route quote.', status: 'PARTIAL', needsChenzo: 'time/decision: run paced live quotes per venue; capacity and free-host limits bound one scan' },
  { item: 'Lender fees with no numeric read', why: 'Morpho Blue, Euler V2, Fluid and DODO show UNKNOWN numeric fees; Balancer V3, Uniswap V4, Maker DssFlash, Compound V3, Equalizer and dYdX have no usable numeric fee for true-net math. True net is FAILED for those lenders, never zero.', status: 'FAILED', needsChenzo: 'live contract fact or vendor confirmation; some need a contract read or a decision to exclude them' },
  { item: 'Texting Chenzo when an alert fires', why: 'ALERT_NTFY_URL, ALERT_NTFY_TOPIC, ALERT_WEBHOOK_URL and Telegram variables are not set in this environment. The radar records every alert in data/radar and state/radar, and cannot deliver it.', status: 'FAILED', needsChenzo: 'secret: set ALERT_NTFY_URL and ALERT_NTFY_TOPIC (or ALERT_WEBHOOK_URL) in project secrets; no message was sent' },
  { item: 'Solana explorer and enriched data', why: 'SOLSCAN_API_KEY and HELIUS_API_KEY are not set; only the free Solana RPC probe and Jupiter quotes are wired.', status: 'NOT_WIRED', needsChenzo: 'key: provide Helius or Solscan key; no Solana flash lender is wired either' },
  { item: 'Continuous sub-minute refresh', why: 'The radar snapshot is built from committed snapshots dated 2026-12-20 to 2026-12-25 and a paced live host probe. Scheduling it every 15 minutes needs a running host/cron process outside this chat.', status: 'PARTIAL', needsChenzo: 'decision: deploy the scan on a scheduled runner; cadence in config is 15 minutes' },
];
const needsChenzo: string[] = [
  'Alert delivery keys: set ALERT_NTFY_URL and ALERT_NTFY_TOPIC (or ALERT_WEBHOOK_URL / Telegram) in project secrets so alerts can text Chenzo at once. No alert was sent.',
  'Etherscan V2 paid plan money decision for Base (chain 8453) and faster multi-chain log coverage; the free key is present and refused Base on 2026-12-20.',
  'Decision on Base and Arbitrum full historical borrower discovery: pay for Etherscan V2 full-chain plan or approve a long paced free log scan.',
  'Decision on which unwired chains (Optimism, Polygon, BNB Chain, Avalanche) to wire first, and a recorded free Avalanche endpoint.',
  'Key or choice for 1inch (ONEINCH_API is not set and API refused 2026-12-23) and for Solana exploration (HELIUS_API_KEY or SOLSCAN_API_KEY).',
  'Live contract/vendor facts for lender fees marked UNKNOWN: Morpho Blue, Euler V2, Fluid, DODO, Balancer V3, Uniswap V4, Maker DssFlash, Compound V3, Equalizer, dYdX.',
  'Decision to schedule the radar every 15 minutes on a runner; this run is a snapshot plus paced host checks.',
  'Decision to wire route execution for the typed routes (current contract has liquidate only, no arbitrage entry point).',
];

// ---------------------------------------------------------------------------
// 7. Alert records: backcast (last 24h from committed data) + live failed reads
// ---------------------------------------------------------------------------
const allCandidates = dedupeAlerts([], [...backcastAlerts, ...failedAlerts]);
const alerts = allCandidates.filter((a) => a.severity === 'alert');
const nearMisses = dedupeAlerts([], nearMissCandidates);
const alertRecord = (a: AlertCandidate, extra: JsonObject = {}): JsonObject => ({ schema: 'opportunity-radar-alert/v1', recordedAtUtc: startedAtUtc, recordedAtPt: readAtPt, delivered: 'NOT_SENT_NO_DELIVERY_CHANNEL', deliveryReason: 'ALERT_NTFY_URL/ALERT_NTFY_TOPIC/ALERT_WEBHOOK_URL are not set; alert recorded only', ...extra, ...a, text: buildAlertText(a) });

const first24h = {
  windowEndPt: readAtPt,
  windowHours: 24,
  sourcesUsed: [
    { file: DIVE_FILE, readAtPt: diveReadAtPt, within24h: true },
    { file: SWEEP_FILE, readAtPt: sweepReadAtPt, within24h: true },
    { file: ETA_FILE, readAtPt: str((eta as JsonObject).readAtPt, '2026-12-20 16:43:47 PST'), within24h: false, note: 'outside 24h; used only for real health change and time to 1.00' },
    { file: MATRIX_FILE, readAtPt: str((matrix as JsonObject).finishedAtPt, '2026-12-24 03:56 PST'), within24h: false, note: 'route quotes are 2026-12-24, outside 24h; no positive net was recorded' },
  ],
  alertCount: alerts.length,
  nearMissCount: nearMisses.length,
  topAlerts: alerts.slice(0, 20).map((a) => ({ rule: a.rule, chain: a.chain, subject: a.subject, readAtPt: a.readAtPt, text: buildAlertText(a) })),
};

// ---------------------------------------------------------------------------
// 8. Cost: runner requests/time and historical full-scan cost
// ---------------------------------------------------------------------------
const elapsedMs = Date.now() - startedMs;
const healthCoverage = sweep.healthCoverage as JsonObject | undefined;
const liqHistory = sweep.liquidationHistory as JsonObject | undefined;
const fullScanCost = {
  runner: { requests: liveRequests, elapsedMs, hostsProbed: rpcRows.filter((r) => str(r.liveCheck) === 'PROBED').length, rateLimitsHit: liveLimitsHit, failedProbes: liveFailures, note: 'one paced live request per RPC host plus one Etherscan call; no key printed' },
  committedFullDiscovery: {
    mainnetBorrowerDiscovery: { requests: num((full.accountRead as JsonObject | undefined)?.rpcRequests) ?? 91154, logRequests: null, readAtPt: str(full.readAtAmericaLosAngeles), note: '91,154 account reads and the full Borrow log scan from 2026-12-20' },
    mainnetHealthSweep: { healthChunks: num(healthCoverage?.doneChunks), healthAddresses: num(healthCoverage?.addressesRead), liquidationChunks: num(liqHistory?.doneChunks), liquidationChunksByHost: liqHistory?.chunksByHost ?? null, elapsedSeconds: (Date.parse(str((sweep as JsonObject).completedAtUtc)) - Date.parse(str((sweep as JsonObject).startedAtUtc))) / 1000, readAtPt: str((sweep as JsonObject).completedAtPt) },
    estimateOneFullScan: { requests: liveRequests + 367 + 209, seconds: Math.round(elapsedMs / 1000) + 516, basis: 'this runner live probes + mainnet health sweep 367 health chunks and 209 liquidation chunks, about 8 minutes 36 seconds measured at 2026-12-25 00:53:25 to 01:02:01 PST; a fresh all-chain all-pair quote scan adds more requests and must stay paced per host' },
    costUsd: 0,
    paidSourcesNeedingChenzo: ['Etherscan V2 paid full-chain plan (Base free tier refused)', 'Alchemy keyed RPC was HTTP 429 on 2026-12-24', 'Helius/Solscan key', '1inch API'],
  },
};

// ---------------------------------------------------------------------------
// 9. Snapshot and records
// ---------------------------------------------------------------------------
const snapshot = {
  schema: 'opportunity-radar/v1',
  readOnly: true,
  generatedAtUtc: startedAtUtc,
  readAtPt,
  what: 'Wide read-only opportunity radar: liquidations ahead of time, routes and gaps across venues, all-chain/venue/explorer coverage, all 18 approved lender ids, alerts and out-of-reach list.',
  cost: fullScanCost,
  counts: {
    chainsTotal: chains.length,
    chainsSeen: chainSummary.seen,
    chainsNotSeen: chainSummary.notSeen,
    chainsFailed: chainSummary.failed,
    venuesTotal: venues.length,
    venuesSeen: venueSummary.seen,
    venuesNotWired: venueSummary.notSeen,
    venuesFailed: venueSummary.failed,
    pairsWatched: routeQuotes.length,
    pairsQuotedLive: routeQuotes.filter((q) => (num(q.cyclesOk) ?? 0) > 0).length,
    basePoolRowsKnown: basePoolRows,
    routesQuoted: routeRows.length,
    accountsMainnetDiscovered: num((full.counts as JsonObject | undefined)?.uniqueBorrowerAddressesFromLogs),
    accountsMainnetWithDebt: num((full.counts as JsonObject | undefined)?.borrowersWithDebtNow),
    accountsMainnetHealthSwept: num(sweepCounts.addressesRead),
    accountsBaseShortWindow: 14,
    accountsArbitrumShortWindow: 25,
    belowOne: num(sweepCounts.belowOne),
    belowOneFirstTime: num(sweepCounts.belowOneNeverLiquidated),
    belowOnePreviouslyLiquidated: num(sweepCounts.belowOneLiquidatedBefore),
    nearLineFirstTimeAboveOne: nearLineFirstTime.length,
    nearLinePreviouslyLiquidatedAboveOne: nearLinePrevLiquidated.length,
    lendersApprovedIds: lenderRows.length,
    lendersBorrowableToday: borrowableToday,
    lendersCanFundOneTxOnLiveChain: lenderRows.filter((l) => l.canFundOneTx === true && l.status === 'OK').length,
    lendersTrueNetReady: lenderRows.filter((l) => l.canBorrowToday === true && l.feeBps !== null).length,
    lendersDocsIntegrated: lenderRows.filter((l) => l.docsIntegrated === true).length,
    lendersFeeUnknown: lenderFees.filter((l) => l.feeBps === null).length,
    alertsFiredLast24h: alerts.length,
    nearMissesLast24h: nearMisses.length,
    liveRequests,
    liveRateLimitsHit: liveLimitsHit,
  },
  chains,
  venues,
  pairs: { watched: routeQuotes.map((q) => ({ chain: q.chain, pair: q.pair, quoted: (q.cyclesOk as number) > 0, sizes: q.sizes, venues: q.venues })), basePoolRows, note: 'A pair is counted watched only when a live quote exists at one or more sizes; a discovered pool without a quote is listed under venues and not counted as a live pair.' },
  explorers: explorersFinal,
  rpcHosts: rpcRows,
  lenders: { approvedIds: 18, borrowableToday, canFundOneTxOnLiveChain: lenderRows.filter((l) => l.canFundOneTx === true && l.status === 'OK').length, trueNetReady: lenderRows.filter((l) => l.canBorrowToday === true && l.feeBps !== null).length, docsIntegrated: lenderRows.filter((l) => l.docsIntegrated === true).length, feeUnknown: lenderFees.filter((l) => l.feeBps === null).length, rows: lenderRows, note: 'Plain counts: borrowableToday = canFundOneTx true and at least one LIVE chain (15 of 18); trueNetReady = borrowableToday plus a numeric fee to compute true net (9 of 18); docsIntegrated = numeric fee recorded from live read or vendor docs; feeUnknown = no numeric fee so true net is FAILED, never zero.' },
  liquidations: {
    mainnet: {
      discoverySource: FULL_FILE, discoveryReadAtPt: str(full.readAtAmericaLosAngeles), borrowersFromLogs: num((full.counts as JsonObject)?.uniqueBorrowerAddressesFromLogs), borrowersWithDebt: num((full.counts as JsonObject)?.borrowersWithDebtNow), borrowEvents: num((full.counts as JsonObject)?.borrowEventsRead), failures: Array.isArray(full.failures) ? (full.failures as unknown[]).length : 'FAILED',
      healthSweepSource: SWEEP_FILE, healthSweepReadAtPt: sweepReadAtPt, addressesSwept: num(sweepCounts.addressesRead), healthFailures: (sweep.failures as unknown[] | undefined)?.length ?? 'FAILED',
      liquidationLogs: num(liqHistory?.logCount), liquidatedAccounts: num(liqHistory?.uniqueLiquidatedAccounts),
    },
    base: { status: 'FAILED', reason: 'full borrower discovery not complete: only 2,000-block Borrow window (9 logs, 14 users) at 2026-12-20 13:33:19 PST; Etherscan V2 free plan refuses Base', accountsSeen: 14 },
    arbitrum: { status: 'FAILED', reason: 'full borrower discovery not complete: only 10,000-block Borrow window (25 users) at 2026-12-20 13:33:35 PST', accountsSeen: 25 },
    belowOne: {
      readAtPt: sweepReadAtPt, source: SWEEP_FILE,
      firstTimeList: firstTimeBelowLine,
      previouslyLiquidatedList: previouslyLiquidatedBelowLine,
      counts: { firstTime: firstTimeBelowLine.length, previouslyLiquidated: previouslyLiquidatedBelowLine.length, debtUsdFirstTime: sweepCounts.belowOneNeverLiquidatedDebtUsd, debtUsdPreviouslyLiquidated: sweepCounts.belowOneLiquidatedBeforeDebtUsd },
    },
    nearLineAboveOne: {
      readAtPt: diveReadAtPt, source: DIVE_FILE,
      firstTimeList: nearLineFirstTime,
      previouslyLiquidatedList: nearLinePrevLiquidated,
      note: 'Above 1.00 on the 97-account watchlist only; liquidation history matched from the 2026-12-25 sweep and accounts not in that list are treated as first-time, with that bound stated.',
    },
    closest: closest,
    history: {
      source: ETA_FILE, readAtPt: str((eta as JsonObject).readAtPt, '2026-12-20 16:43:47 PST'), windowHours: historyWindowHours, rows: ((eta.rows as JsonObject[]) ?? []).length,
      accountHistorySource: HISTORY_FILE, accountHistoryReadAtPt: historyReadAtPt, hourlyAccounts: historySurfaces.length, hourlyWindow: history.window ?? null, hourlyFailures: history.failures ?? null,
      note: 'Time to 1.00 comes from real health change between two reads (healthStart and healthNow); a flat account has null ETA and a failed sample is FAILED. Hourly per-account history is stored for the 25 focus accounts.',
    },
  },
  oracleGaps: { readAtPt: diveReadAtPt, source: DIVE_FILE, levelsBps: gapLevels, rows: oracleGapRows },
  routes: {
    sizes: scanConfig.sizes, pairs: routeQuotes, cycles: routeRows, trueNetByLender: routeTrueNetByLender,
    historyNote: routeGapHistoryNote,
    note: 'Every cycle net is true net: gross gap minus lender fee minus network fee; trueNetByLender recomputes it for all 18 approved lender ids and reports FAILED when a lender fee is UNKNOWN.',
    bridgeCost: 'Not measured: no cross-chain route quote exists in the committed data; cross-chain gaps are not claimed.',
  },
  alerts: { delivery: 'NOT_CONFIGURED', deliveryNote: 'No alert channel variable is set; every alert is recorded only, nothing was sent.', records: alerts.map((a) => alertRecord(a)), nearMisses: nearMisses.map((a) => alertRecord(a, { severity: 'near_miss' })) },
  backcastLast24h: first24h,
  outOfReach,
  needsChenzo,
};
mkdirSync(dirname(`${ROOT}/${OUT_FILE}`), { recursive: true });
mkdirSync(dirname(`${ROOT}/${STATE_HISTORY_FILE}`), { recursive: true });
writeFileSync(`${ROOT}/${OUT_FILE}`, `${JSON.stringify(snapshot, null, 2)}\n`);
writeFileSync(`${ROOT}/${ALERTS_FILE}`, `${snapshot.alerts.records.map((r) => JSON.stringify(r)).join('\n')}${snapshot.alerts.records.length ? '\n' : ''}`);
writeFileSync(`${ROOT}/${NEAR_FILE}`, `${snapshot.alerts.nearMisses.map((r) => JSON.stringify(r)).join('\n')}${snapshot.alerts.nearMisses.length ? '\n' : ''}`);
appendFileSync(`${ROOT}/${STATE_HISTORY_FILE}`, `${JSON.stringify({ schema: 'radar-history/v1', atUtc: startedAtUtc, atPt: readAtPt, chainsSeen: chainSummary.seen, venuesSeen: venueSummary.seen, pairsQuotedLive: snapshot.counts.pairsQuotedLive, accountsBelowOne: snapshot.counts.belowOne, alerts: alerts.length, nearMisses: nearMisses.length, liveRequests, rateLimitsHit: liveLimitsHit })}\n`);
if (existsSync(`${ROOT}/${STATE_HISTORY_FILE}`) === false) {
  // appendFileSync creates the file; this branch is unreachable and kept only as a sanity check.
  process.exitCode = 1;
}

let opportunityQueue = emptyOpportunityQueue(startedMs);
if (existsSync(`${ROOT}/${QUEUE_FILE}`)) {
  try {
    opportunityQueue = parseOpportunityQueue(readFileSync(`${ROOT}/${QUEUE_FILE}`, 'utf8'));
  } catch (error) {
    console.error(`FAILED opportunity queue ${QUEUE_FILE}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
opportunityQueue = queueFromRadarAlerts(opportunityQueue, alerts, startedMs);
mkdirSync(dirname(`${ROOT}/${QUEUE_FILE}`), { recursive: true });
writeFileSync(`${ROOT}/${QUEUE_FILE}`, serializeOpportunityQueue(opportunityQueue));
console.log(`opportunity queue: ${QUEUE_FILE} (${opportunityQueue.items.length} item(s), ${opportunityQueue.items.filter((item) => item.status === 'queued').length} queued, ${opportunityQueue.items.filter((item) => item.status === 'unmatched').length} unmatched)`);

writeRateBudgetRecord(ROOT, sharedRateBudget());
console.log(`opportunity radar ${readAtPt}: chains seen ${chainSummary.seen}/${chains.length} (not seen ${chainSummary.notSeen}, failed ${chainSummary.failed}); venues seen ${venueSummary.seen}/${venues.length}; pairs with live quotes ${snapshot.counts.pairsQuotedLive}; accounts mainnet ${snapshot.counts.accountsMainnetDiscovered} discovered / ${snapshot.counts.accountsMainnetWithDebt} with debt; lenders borrowable today ${borrowableToday}/18; alerts last 24h ${alerts.length}, near misses ${nearMisses.length}; live requests ${liveRequests}, rate limits ${liveLimitsHit}, failed probes ${liveFailures}; cost USD 0; elapsed ${elapsedMs} ms`);
console.log(`alerts recorded: ${ALERTS_FILE} (${alerts.length}); near misses: ${NEAR_FILE} (${nearMisses.length}); snapshot: ${OUT_FILE}`);
if (liveFailures > 0) {
  console.log(`live probe failures: ${liveFailures} (each recorded as a FAILED alert, never zero)`);
}
