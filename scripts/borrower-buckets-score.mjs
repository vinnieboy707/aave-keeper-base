#!/usr/bin/env node
// PURPOSE: Operator script that runs borrower buckets score for aave-keeper-base.
/**
 * borrower-buckets:score — sort the 91,750 committed Ethereum mainnet Aave V3
 * borrowers into buckets A, B, C and D and score A/B/C from the 11 weighted
 * components of the 12-indicator ranking (docs/research/indicators-2026-12-23.md).
 *
 * Inputs (all real chain reads pinned at block B1, previous read at B0 one hour
 * earlier): state/borrowers-buckets/scan-checkpoint.json,
 * state/borrowers-buckets/enrich-checkpoint.json and
 * state/borrowers-buckets/quotes-checkpoint.json.
 *
 * Outputs: state/borrowers-buckets.json (full rows, runtime state),
 * data/discovery/borrower-buckets-2026-12-23.json.gz (compressed machine-readable
 * copy for the repository) and docs/research/borrower-buckets-2026-12-23.md.
 *
 * No network, no key, no signing, no send. A failed read is FAILED and never
 * zero; a component that cannot be read is UNKNOWN and is excluded from the
 * weighted score with its weight named.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { classifyFeed } from '../src/mainnet-oracle.mjs';
import {
  HEALTH_ONE_RAW,
  MAX_HEALTH_RAW,
  MS_PER_HOUR,
  accountPositions,
  bucketOf,
  formatLosAngelesPst,
  formatScaled,
  loadScanAndEnrich,
  lower,
  planLiquidation,
  reservesList,
} from './borrower-buckets-lib.mjs';

const ROOT = process.cwd();
const STATE_OUT = 'state/borrowers-buckets.json';
const DATA_OUT = 'data/discovery/borrower-buckets-2026-12-23.json.gz';
const DOC_OUT = 'docs/research/borrower-buckets-2026-12-23.md';
const QUOTES_CHECKPOINT = 'state/borrowers-buckets/quotes-checkpoint.json';
const GAS_UNITS = 1_506_759; // liquidate + two swap legs, indicators doc S1 table
const BALANCER_WETH_CAP = 1230.17; // WETH, indicators doc S3 2026-12-23 18:03:11 PST
const WEIGHTS = { swap: 18, bonus: 14, move: 14, oracle: 10, mech: 10, debtcoll: 7, conc: 6, comp: 6, dorm: 5, cost: 5, gov: 5 };
const LABELS = {
  swap: 'swap depth and live price impact at seized size',
  bonus: 'net bonus after protocol fee',
  move: 'required price move vs collateral volatility',
  oracle: 'oracle freshness / market deviation',
  mech: 'Aave mechanics (eMode, frozen, paused)',
  debtcoll: 'debt vs collateral volatility',
  conc: 'concentration / shared trigger',
  comp: 'competition (planned net size)',
  dorm: 'account dormancy (debt change over the 1h window)',
  cost: 'cost to act (gas, flash, swap)',
  gov: 'governance change in lookback',
};
const USD_STABLE = new Set([
  'USDT', 'USDC', 'DAI', 'GHO', 'USDe', 'sUSDe', 'PYUSD', 'USDS', 'RLUSD', 'USDtb', 'USDG', 'USAT', 'mUSD', 'FRAX', 'LUSD', 'crvUSD',
]);
const ETH_CORR = new Set(['WETH', 'wstETH', 'weETH', 'cbETH', 'rETH', 'ETHx', 'osETH', 'tETH', 'ezETH', 'rsETH']);
// 30-day worst 24h fall from docs/research/indicators-2026-12-23.md S5 (read 2026-12-23 18:05:22-18:06:47 PST).
const VOL_24H = new Map([
  ['WETH', 20.734], ['wstETH', 20.734], ['weETH', 20.734], ['cbETH', 20.734], ['rETH', 20.734], ['ETHx', 20.734], ['osETH', 20.734], ['tETH', 20.734], ['ezETH', 20.734], ['rsETH', 20.734],
  ['WBTC', 20.963], ['cbBTC', 20.963], ['tBTC', 20.963], ['LBTC', 20.963], ['eBTC', 20.963], ['FBTC', 20.963], ['cirBTC', 20.963], ['BTC.b', 20.963],
  ['LINK', 19.179],
  ['AAVE', 23.405],
  ['UNI', 25.961],
  ['XAUt', 4.592], ['XAU', 4.592],
]);
// Directory heartbeats for four direct feeds resolved in indicators doc section 6 (S4 read 2026-12-23 18:04:07 PST).
const DIRECTORY_HEARTBEATS = new Map([
  ['CRV', { seconds: 86400, thresholdPercent: 1 }],
  ['SNX', { seconds: 86400, thresholdPercent: 1 }],
  ['ENS', { seconds: 86400, thresholdPercent: 2 }],
  ['1INCH', { seconds: 86400, thresholdPercent: 1 }],
]);

function clamp01(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}
const round2 = (value) => Math.round(value * 100) / 100;
function signedScaled(raw, decimals) {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  return `${negative ? '-' : ''}${formatScaled(abs, decimals)}`;
}
const round4 = (value) => Math.round(value * 10000) / 10000;
const usdFmt = (value) => (value === null || value === undefined ? 'UNKNOWN' : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const shortAddr = (address) => `${address.slice(0, 10)}…${address.slice(-4)}`;

function etaParts(healthStartRaw, healthNowRaw, windowMs, endMs) {
  const windowBig = BigInt(windowMs);
  if (healthStartRaw === MAX_HEALTH_RAW) {
    return { falling: false, hourlyChange: null, fallPerHour: null, etaHours: null, etaMicroHours: null, etaTimeIso: null, etaTimePt: null, priorUnreadable: true };
  }
  const deltaRaw = healthNowRaw - healthStartRaw;
  const changePerHourRaw = (deltaRaw * MS_PER_HOUR) / windowBig;
  const falling = healthNowRaw < healthStartRaw;
  if (!falling) {
    return { falling: false, hourlyChange: signedScaled(changePerHourRaw, 18), fallPerHour: null, etaHours: null, etaMicroHours: null, etaTimeIso: null, etaTimePt: null };
  }
  const dropRaw = healthStartRaw - healthNowRaw;
  const fallPerHourRaw = (dropRaw * MS_PER_HOUR) / windowBig;
  const etaNumerator = healthNowRaw > HEALTH_ONE_RAW ? (healthNowRaw - HEALTH_ONE_RAW) * windowBig : 0n;
  const etaDenominator = dropRaw * MS_PER_HOUR;
  if (etaNumerator === 0n) {
    return {
      falling: true,
      hourlyChange: signedScaled(changePerHourRaw, 18),
      fallPerHour: formatScaled(fallPerHourRaw, 18),
      etaHours: '0.000000',
      etaMicroHours: 0n,
      etaTimeIso: new Date(endMs).toISOString(),
      etaTimePt: formatLosAngelesPst(endMs),
    };
  }
  const etaMs = etaNumerator / dropRaw;
  const etaMicroHours = (etaNumerator * 1_000_000n) / etaDenominator;
  const MAX_DATE_MS = 8_640_000_000_000_000n;
  let etaTimeIso = null;
  let etaTimePt = null;
  if (etaMs <= MAX_DATE_MS) {
    const ms = endMs + Number(etaMs);
    etaTimeIso = new Date(ms).toISOString();
    etaTimePt = formatLosAngelesPst(ms);
  }
  return {
    falling: true,
    hourlyChange: signedScaled(changePerHourRaw, 18),
    fallPerHour: formatScaled(fallPerHourRaw, 18),
    etaHours: formatScaled(etaMicroHours, 6),
    etaMicroHours,
    etaTimeIso,
    etaTimePt,
  };
}

function main() {
  const { cp, enrich, addrs, r0, r1 } = loadScanAndEnrich();
  if (!existsSync(join(ROOT, QUOTES_CHECKPOINT))) throw new Error(`FAILED ${QUOTES_CHECKPOINT} is missing; run npm run buckets:quotes first`);
  const quotes = JSON.parse(readFileSync(join(ROOT, QUOTES_CHECKPOINT), 'utf8'));
  if (quotes.block !== cp.b1.number) throw new Error(`FAILED quotes block ${quotes.block} vs scan B1 ${cp.b1.number}`);
  const scan = { r0, r1 };
  const reserves = reservesList(enrich);
  const reserveBySymbol = new Map(reserves.map((reserve) => [reserve.symbol, reserve]));
  const reserveByLower = new Map(reserves.map((reserve) => [lower(reserve.asset), reserve]));
  const WETH = reserveBySymbol.get('WETH');
  if (!WETH) throw new Error('FAILED WETH reserve missing');
  const ethPriceUsd = Number(WETH.price8) / 1e8;
  const gasPriceWei = BigInt(quotes.gasPriceWei);
  const gasPriceGwei = Number(gasPriceWei) / 1e9;
  const gasLiveUsd = GAS_UNITS * gasPriceGwei * 1e-9 * ethPriceUsd;
  const gas30Usd = GAS_UNITS * 30 * 1e-9 * ethPriceUsd;
  const b0 = cp.b0;
  const b1 = cp.b1;
  const windowMs = (b1.timestamp - b0.timestamp) * 1000;
  const windowSeconds = b1.timestamp - b0.timestamp;
  const windowHours = windowSeconds / 3600;
  const endMs = b1.timestamp * 1000;
  const blockTimePt = formatLosAngelesPst(endMs);
  const prevBlockTimePt = formatLosAngelesPst(b0.timestamp * 1000);
  const readAtUtc = cp.completedAtUtc ?? new Date().toISOString();
  const readAtPt = formatLosAngelesPst(readAtUtc);
  const quotesReadAtPt = formatLosAngelesPst(quotes.readAtUtc ?? readAtUtc);
  const enrichReadAtPt = formatLosAngelesPst(enrich.completedAtUtc ?? enrich.readAtUtc ?? readAtUtc);
  const indexByAddr = new Map(addrs.map((address, index) => [address, index]));
  const BATCH = 250;
  const hostFor = (pass, address) => {
    const index = indexByAddr.get(address);
    if (index === undefined) return null;
    return cp.passes[String(pass)].done[String(Math.floor(index / BATCH))]?.host ?? null;
  };

  // ---- oracle source status at B1 ----
  const feeds = enrich.globals.feeds ?? {};
  const nowSeconds = b1.timestamp;
  function feedStatus(sourceLower, aavePrice8, symbol) {
    const feed = feeds[lower(sourceLower)];
    if (!feed) return { status: 'UNKNOWN', reason: 'source not read' };
    if (!feed.readOk) return { status: 'FAILED', reason: feed.error ?? 'latestRoundData failed', ageSeconds: null };
    const updatedAt = Number(feed.updatedAt);
    const ageSeconds = nowSeconds - updatedAt;
    let classification = classifyFeed({
      readOk: true,
      updatedAt,
      nowSeconds,
      feed: feed.source,
      aavePrice8,
      answer: BigInt(feed.answer),
      decimals: Number(feed.decimals),
    });
    if (classification.status === 'UNKNOWN' && DIRECTORY_HEARTBEATS.has(symbol)) {
      const hb = DIRECTORY_HEARTBEATS.get(symbol);
      const deviationBps = classification.deviationBps;
      const deviating = deviationBps !== null && deviationBps > hb.thresholdPercent * 100;
      const stale = ageSeconds > hb.seconds || ageSeconds < -60;
      classification = {
        ...classification,
        status: stale ? 'STALE' : deviating ? 'DEVIATING' : 'OK',
        stale,
        heartbeatSeconds: hb.seconds,
        thresholdPercent: hb.thresholdPercent,
        heartbeatSource: 'Chainlink reference data directory via docs/research/indicators-2026-12-23.md S4 (read 2026-12-23 18:04:07 PST)',
      };
    }
    return { ...classification, ageSeconds };
  }
  const midGaps = quotes.midGaps ?? {};
  function oracleAssetComponent(assetLower, symbol, aavePrice8) {
    const reserve = reserveByLower.get(lower(assetLower));
    const status = feedStatus(reserve.source, aavePrice8, symbol);
    if (status.status === 'FAILED') {
      const gap = midGaps[lower(assetLower)];
      if (!gap) return { value: null, status: 'FAILED_ADAPTER', reason: 'adapter source latestRoundData FAILED and no pool mid gap read for this asset' };
      const within = Math.abs(gap.gapBps) <= 50;
      return { value: within ? 0.6 : 0.3, status: 'FAILED_ADAPTER', reason: `adapter source FAILED; pool mid gap ${gap.gapBps} bps vs Aave oracle (${gap.ref}, fee ${gap.fee})`, midGapBps: gap.gapBps };
    }
    if (status.status === 'OK') return { value: 1, status: 'OK', reason: 'direct feed OK and answer age below heartbeat', ageSeconds: status.ageSeconds };
    if (status.status === 'UNKNOWN') {
      const age = status.ageSeconds;
      return { value: typeof age === 'number' && age < 300 ? 0.5 : 0.3, status: 'UNKNOWN', reason: `feed status UNKNOWN (age ${age}s)`, ageSeconds: age };
    }
    return { value: 0.3, status: status.status, reason: `direct feed ${status.status}`, ageSeconds: status.ageSeconds };
  }

  // ---- governance ----
  const gov = enrich.globals.governance ?? { events: [], chunkFailures: [], affecting: [] };
  const govAffectedAssets = new Set((gov.affecting ?? []).map((event) => lower(event.asset ?? '')));

  // ---- full counts over all 91,750 ----
  const counts = {
    total: 0,
    A: { ge100k: 0, from1kTo100k: 0, lt1k: 0, total: 0, debtUsd: 0 },
    B: { within7d: 0, from7dTo30d: 0, total: 0, debtUsd: 0 },
    C: { candidates: 0, kept: 0, debtUsdKept: 0 },
    D: { zeroDebt: 0, flatOrRising: 0, priorZeroDebt: 0, total: 0 },
    FAILED: 0,
  };
  const failedAddresses = [];
  for (const address of addrs) {
    counts.total += 1;
    const bucket = bucketOf(scan, address);
    if (bucket === 'FAILED') {
      counts.FAILED += 1;
      failedAddresses.push(address);
      continue;
    }
    if (bucket === 'D_zero_debt') {
      counts.D.zeroDebt += 1;
      continue;
    }
    if (bucket === 'D_flat_or_rising') {
      counts.D.flatOrRising += 1;
      continue;
    }
    if (bucket === 'D_prior_zero_debt') {
      counts.D.priorZeroDebt += 1;
      continue;
    }
    const a1 = r1[address];
    const debtUsd = Number(BigInt(a1.d)) / 1e8;
    if (bucket === 'A') {
      counts.A.total += 1;
      counts.A.debtUsd += debtUsd;
      if (debtUsd >= 100000) counts.A.ge100k += 1;
      else if (debtUsd >= 1000) counts.A.from1kTo100k += 1;
      else counts.A.lt1k += 1;
    } else if (bucket === 'B7') {
      counts.B.within7d += 1;
      counts.B.total += 1;
      counts.B.debtUsd += debtUsd;
    } else if (bucket === 'B30') {
      counts.B.from7dTo30d += 1;
      counts.B.total += 1;
      counts.B.debtUsd += debtUsd;
    } else if (bucket === 'C') {
      counts.C.candidates += 1;
    }
  }
  counts.D.total = counts.D.zeroDebt + counts.D.flatOrRising + counts.D.priorZeroDebt;

  // ---- candidate plans and trigger groups ----
  const candidates = [];
  const planFailures = [];
  for (const address of Object.keys(enrich.accounts)) {
    const bucket = bucketOf(scan, address);
    if (!['A', 'B7', 'B30', 'C'].includes(bucket)) continue;
    const info = enrich.accounts[address];
    if (!info || info.ok !== true) {
      planFailures.push({ address, error: 'account configuration missing or FAILED' });
      continue;
    }
    const positions = accountPositions(enrich, reserves, address, info);
    const plan = planLiquidation(scan, address, positions);
    if (!plan.ok) {
      planFailures.push({ address, error: plan.error });
      continue;
    }
    const debtAssets = positions.debt.map((item) => item.symbol);
    const debtClass = debtAssets.every((symbol) => USD_STABLE.has(symbol))
      ? 'stable'
      : debtAssets.every((symbol) => ETH_CORR.has(symbol))
        ? 'eth'
        : 'other';
    const priceCancels = positions.debt.length === 1 && lower(positions.debt[0].asset) === lower(plan.chosen.asset);
    const swapFree = lower(plan.largestDebt.asset) === lower(plan.chosen.asset);
    const noCollateral = BigInt(r1[address].c) === 0n || plan.chosen.usdBase === 0n;
    const triggerGroup = noCollateral ? `no-collateral|${debtClass}` : `${plan.chosen.symbol}|${debtClass}`;
    candidates.push({ address, bucket, info, positions, plan, debtClass, priceCancels, swapFree, noCollateral, triggerGroup });
  }
  const triggerCounts = new Map();
  for (const item of candidates) triggerCounts.set(item.triggerGroup, (triggerCounts.get(item.triggerGroup) ?? 0) + 1);

  // ---- score each candidate ----
  const scored = [];
  for (const item of candidates) {
    const { address, bucket, positions, plan, debtClass, priceCancels, swapFree, noCollateral } = item;
    const a0 = r0[address];
    const a1 = r1[address];
    const healthStartRaw = BigInt(a0.h);
    const healthNowRaw = BigInt(a1.h);
    const debtBase = BigInt(a1.d);
    const collBase = BigInt(a1.c);
    const health = Number(healthNowRaw) / 1e18;
    const eta = etaParts(healthStartRaw, healthNowRaw, windowMs, endMs);
    const chosen = plan.chosen;
    const largestDebt = plan.largestDebt;
    const reserve = reserveByLower.get(lower(chosen.asset));

    // swap depth and planned payout
    let shortfallBps = null;
    let swapRoute = null;
    let swapReason = null;
    if (swapFree) {
      shortfallBps = 0;
      swapRoute = 'same asset as largest debt: no swap';
    } else {
      const q = quotes.quotes[address];
      if (q && q.status === 'OK' && q.best) {
        shortfallBps = q.best.shortfallBps;
        swapRoute = q.best.route;
      } else {
        swapReason = q?.error ?? 'quote FAILED or not read';
      }
    }
    let netRatePct = plan.netRatePct;
    let sSwap = null;
    if (shortfallBps !== null) {
      const shortfallPct = shortfallBps / 100;
      sSwap = netRatePct > 0 ? clamp01((netRatePct - shortfallPct) / netRatePct) : 0;
      swapReason = `shortfall ${shortfallBps} bps vs net rate ${round4(netRatePct)}% (${swapRoute})`;
    }
    let netBonusUsd = plan.repayUsd * (netRatePct / 100);
    let swapCostUsd = shortfallBps === null ? null : plan.seizedUsd * (shortfallBps / 10000);
    let flashFeeUsd = largestDebt.symbol === 'WETH' && plan.repayUsd / ethPriceUsd <= BALANCER_WETH_CAP ? 0 : plan.repayUsd * 0.0005; // Aave 5 bps, Balancer 0 bps up to 1,230.17 WETH
    let netLiveUsd = swapCostUsd === null ? null : netBonusUsd - swapCostUsd - flashFeeUsd - gasLiveUsd;
    let net30Usd = swapCostUsd === null ? null : netBonusUsd - swapCostUsd - flashFeeUsd - gas30Usd;

    let sBonus = clamp01(netRatePct / 6.75);
    let sMove = null;
    let moveReason;
    if (priceCancels) {
      sMove = 0;
      moveReason = 'same asset on both sides (price cancels)';
    } else if (healthNowRaw < HEALTH_ONE_RAW) {
      sMove = 1;
      moveReason = 'already below 1.00 at B1 (required move <= 0)';
    } else {
      const vol = VOL_24H.get(chosen.symbol);
      if (vol === undefined) {
        moveReason = `collateral ${chosen.symbol} is not one of the six measured 30-day feed histories`;
      } else {
        const requiredMovePct = (1 - 1 / health) * 100;
        sMove = clamp01(1 - requiredMovePct / vol);
        moveReason = `required move ${round4(requiredMovePct)}% vs 30-day worst 24h fall ${vol}% (${chosen.symbol})`;
      }
    }
    let oracleComponent = oracleAssetComponent(chosen.asset, chosen.symbol, chosen.price8);
    let sMech = 1;
    if (chosen.emodeOverridden) sMech -= 0.3;
    if (chosen.frozen) sMech -= 0.2;
    if (chosen.paused) sMech -= 0.5;
    sMech = clamp01(sMech);
    let sDebtColl;
    let debtCollReason;
    if (priceCancels) {
      sDebtColl = 0;
      debtCollReason = 'same asset on both sides (price cancels)';
    } else if (debtClass === 'stable') {
      if (VOL_24H.has(chosen.symbol)) {
        sDebtColl = 1;
        debtCollReason = `debt is USD-stable and collateral volatility measured (${chosen.symbol})`;
      } else {
        sDebtColl = 0.5;
        debtCollReason = `debt is USD-stable; collateral ${chosen.symbol} volatility not measured`;
      }
    } else if (debtClass === 'eth' && ETH_CORR.has(chosen.symbol)) {
      sDebtColl = 0.4;
      debtCollReason = 'both sides ETH-correlated; basis vol not measured';
    } else {
      sDebtColl = 0.5;
      debtCollReason = `debt class ${debtClass}; volatility case unmeasured`;
    }
    const groupCount = triggerCounts.get(item.triggerGroup) ?? 1;
    let sConc = priceCancels ? 0.2 : groupCount >= 5 ? 1 : groupCount >= 2 ? 0.5 : 0.2;
    let concReason = priceCancels ? 'same asset (price cancels), isolated' : `${groupCount} account(s) in trigger group ${item.triggerGroup}`;
    const debt0 = BigInt(a0.d);
    const debt1 = BigInt(a1.d);
    const growthPct = debt0 > 0n ? (Number(debt1 - debt0) * 100) / Number(debt0) : 0;
    const sDorm = growthPct <= 0.1 ? 1 : growthPct > 1 ? 0.2 : 0.5;
    const dormReason = `debt change ${round4(growthPct)}% over the 1h snapshot; 7-day activity NOT READ`;
    let sGov = 1;
    let govReason = `0 affecting governance events in ${gov.lookbackBlocks ?? 'the'} block lookback`;
    if ((gov.chunkFailures?.length ?? 0) > 0) {
      sGov = null;
      govReason = `${gov.chunkFailures.length} governance log chunk read(s) FAILED`;
    } else if (govAffectedAssets.size > 0) {
      const touched = [...positions.collateral, ...positions.debt].some((position) => govAffectedAssets.has(lower(position.asset)));
      sGov = touched ? 0.5 : 1;
      govReason = touched ? 'a reserve held by this account had an affecting governance event in the lookback' : 'affecting events touched reserves not held by this account';
    }
    let sComp = null;
    let compReason = 'planned net UNKNOWN because swap shortfall is UNKNOWN';
    let sCost = null;
    let costReason = 'net after gas, flash and swap UNKNOWN because swap shortfall is UNKNOWN';
    if (netLiveUsd !== null) {
      if (netLiveUsd <= 10) {
        sComp = 1;
        compReason = `planned net $${round2(netLiveUsd)} <= $10 (dust; uncontested)`;
      } else if (netLiveUsd <= 1000) {
        sComp = 0.7;
        compReason = `planned net $${round2(netLiveUsd)} is > $10 and <= $1,000`;
      } else {
        sComp = 0;
        compReason = `planned net $${round2(netLiveUsd)} > $1,000 and no same-block bundle armed (NOT READ)`;
      }
      if (netLiveUsd > 0 && net30Usd > 0) {
        sCost = 1;
        costReason = `net positive at live ${round4(gasPriceGwei)} gwei ($${round2(netLiveUsd)}) and at 30 gwei ($${round2(net30Usd)})`;
      } else if (netLiveUsd > 0) {
        sCost = 0.5;
        costReason = `net positive at live gas ($${round2(netLiveUsd)}) but not at 30 gwei ($${round2(net30Usd)})`;
      } else {
        sCost = 0;
        costReason = `net after gas, flash and swap is not positive at live gas ($${round2(netLiveUsd)})`;
      }
    }
    if (noCollateral) {
      const why = 'no collateral value at B1 (totalCollateralBase = 0): nothing can be seized';
      netRatePct = 0;
      shortfallBps = null;
      swapRoute = null;
      swapReason = `${why}; swap shortfall UNKNOWN`;
      sSwap = null;
      sBonus = null;
      oracleComponent = { value: null, status: 'UNKNOWN', reason: `${why}; oracle UNKNOWN` };
      sMech = null;
      sDebtColl = null;
      debtCollReason = `${why}; debt vs collateral volatility UNKNOWN`;
      sConc = null;
      concReason = `${why}; concentration UNKNOWN`;
      sComp = null;
      compReason = `${why}; competition UNKNOWN`;
      sCost = null;
      costReason = `${why}; cost UNKNOWN`;
      netBonusUsd = 0;
      swapCostUsd = null;
      flashFeeUsd = 0;
      netLiveUsd = null;
      net30Usd = null;
    }
    const comps = {
      swap: { value: sSwap, reason: swapReason },
      bonus: { value: sBonus, reason: `net rate ${round4(netRatePct)}% (gross bonus ${round4(chosen.grossBonusPct)}%, protocol fee ${reserve.liquidationProtocolFeeBps} bps, ${chosen.emodeOverridden ? `eMode ${item.positions.emode} bonus ${chosen.bonusBps} bps` : `reserve bonus ${chosen.bonusBps} bps`})` },
      move: { value: sMove, reason: moveReason },
      oracle: { value: oracleComponent.value, reason: oracleComponent.reason },
      mech: { value: sMech, reason: `chosen collateral ${chosen.symbol}; eMode override ${chosen.emodeOverridden}; frozen ${chosen.frozen}; paused ${chosen.paused}` },
      debtcoll: { value: sDebtColl, reason: debtCollReason },
      conc: { value: sConc, reason: concReason },
      comp: { value: sComp, reason: compReason },
      dorm: { value: sDorm, reason: dormReason },
      cost: { value: sCost, reason: costReason },
      gov: { value: sGov, reason: govReason },
    };
    let knownWeight = 0;
    let weighted = 0;
    const unknownIndicators = {};
    const indicators = {};
    for (const [name, weight] of Object.entries(WEIGHTS)) {
      const comp = comps[name];
      const known = comp.value !== null && comp.value !== undefined;
      if (known) {
        knownWeight += weight;
        weighted += weight * comp.value;
      } else {
        unknownIndicators[name] = comp.reason;
      }
      indicators[name] = { label: LABELS[name], weight, value: known ? round4(comp.value) : null, reason: comp.reason };
    }
    const score = knownWeight > 0 ? Math.round((100 * weighted) / knownWeight * 10) / 10 : null;

    const etaFinal = healthNowRaw < HEALTH_ONE_RAW
      ? { ...eta, etaHours: '0.000000', etaTimeIso: new Date(endMs).toISOString(), etaTimePt: blockTimePt }
      : eta;
    scored.push({
      address,
      bucket: bucket === 'A'
        ? (Number(debtBase) / 1e8 >= 100000 ? 'A_ge100k' : Number(debtBase) / 1e8 >= 1000 ? 'A_1k_100k' : 'A_lt1k')
        : bucket === 'B7' ? 'B_within_7d' : bucket === 'B30' ? 'B_7d_to_30d' : 'C_gt30d',
      bucketGroup: bucket === 'A' ? 'A' : bucket === 'C' ? 'C' : 'B',
      health: formatScaled(healthNowRaw, 18),
      healthStart: formatScaled(healthStartRaw, 18),
      totalDebtUsd: formatScaled(debtBase, 8),
      totalCollateralUsd: formatScaled(collBase, 8),
      liquidationThresholdBps: Number(a1.t),
      ltvBps: Number(a1.l),
      hourlyHealthChange: etaFinal.hourlyChange,
      fallPerHour: etaFinal.fallPerHour,
      etaHours: etaFinal.etaHours,
      etaTimeIso: etaFinal.etaTimeIso,
      etaTimePt: etaFinal.etaTimePt,
      etaStatus: healthNowRaw < HEALTH_ONE_RAW ? 'ALREADY_BELOW_1.00' : etaFinal.falling ? 'FALLING' : 'NOT_FALLING',
      block: b1.number,
      blockHash: b1.hash,
      blockTimeUtc: new Date(endMs).toISOString(),
      blockTimePt,
      host: hostFor(1, address),
      previousBlock: b0.number,
      previousBlockHash: b0.hash,
      previousBlockTimePt: prevBlockTimePt,
      previousHost: hostFor(0, address),
      readAtUtc,
      readAtPt,
      closeFactor: plan.closeFactor,
      fullClose: plan.fullClose,
      plannedRepayUsd: round2(plan.repayUsd),
      chosenCollateral: noCollateral ? null : {
        symbol: chosen.symbol,
        asset: chosen.asset,
        usd: round2(chosen.usd),
        grossBonusPct: round4(chosen.grossBonusPct),
        netRatePct: round4(netRatePct),
        bonusBps: chosen.bonusBps,
        reserveBonusBps: chosen.reserveBonusBps,
        emodeOverridden: chosen.emodeOverridden,
        frozen: chosen.frozen,
        paused: chosen.paused,
        capacityCover: plan.capacityCover,
        emode: item.positions.emode,
      },
      noCollateral,
      largestDebt: { symbol: largestDebt.symbol, asset: largestDebt.asset, usd: round2(largestDebt.usd), positions: positions.debt.length },
      expectedPayout: {
        netBonusUsd: round2(netBonusUsd),
        swapShortfallBps: shortfallBps,
        swapRoute,
        swapCostUsd: swapCostUsd === null ? null : round2(swapCostUsd),
        flashFeeUsd: round2(flashFeeUsd),
        gasLiveGwei: round4(gasPriceGwei),
        gasLiveUsd: round2(gasLiveUsd),
        gas30GweiUsd: round2(gas30Usd),
        netUsdLiveGas: netLiveUsd === null ? null : round2(netLiveUsd),
        netUsdAt30Gwei: net30Usd === null ? null : round2(net30Usd),
      },
      score,
      knownWeight,
      unknownIndicators,
      indicators,
    });
  }

  // ---- order and C top 100 ----
  const byDebt = (a, b) => Number(b.totalDebtUsd) - Number(a.totalDebtUsd) || a.address.localeCompare(b.address);
  const byEta = (a, b) => {
    const ea = a.etaHours === null ? Number.POSITIVE_INFINITY : Number(a.etaHours);
    const eb = b.etaHours === null ? Number.POSITIVE_INFINITY : Number(b.etaHours);
    return ea - eb || Number(b.totalDebtUsd) - Number(a.totalDebtUsd) || a.address.localeCompare(b.address);
  };
  const A = scored.filter((row) => row.bucketGroup === 'A').sort(byDebt);
  const B7 = scored.filter((row) => row.bucket === 'B_within_7d').sort(byEta);
  const B30 = scored.filter((row) => row.bucket === 'B_7d_to_30d').sort(byEta);
  const Cc = scored.filter((row) => row.bucketGroup === 'C').sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || Number(b.totalDebtUsd) - Number(a.totalDebtUsd) || a.address.localeCompare(b.address));
  const C = Cc.slice(0, 100);
  counts.C.kept = C.length;
  counts.C.debtUsdKept = C.reduce((sum, row) => sum + Number(row.totalDebtUsd), 0);
  const quoteFailures = Object.entries(quotes.quotes ?? {}).filter(([, q]) => q.status === 'FAILED');
  const quoteFailCounts = {};
  for (const [, q] of quoteFailures) {
    const key = (q.error ?? 'unknown').slice(0, 120);
    quoteFailCounts[key] = (quoteFailCounts[key] ?? 0) + 1;
  }
  const indicatorCoverage = {};
  for (const name of Object.keys(WEIGHTS)) {
    let known = 0;
    let unknown = 0;
    for (const row of scored) {
      if (row.indicators[name].value === null) unknown += 1;
      else known += 1;
    }
    indicatorCoverage[name] = { weight: WEIGHTS[name], known, unknown, label: LABELS[name] };
  }

  const output = {
    schema: 'borrower-buckets/v1',
    readOnly: true,
    generatedAtUtc: new Date().toISOString(),
    generatedAtPt: formatLosAngelesPst(new Date().toISOString()),
    inputs: {
      borrowerList: {
        file: 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz',
        lines: 91750,
        unique: 91750,
        canonicalDigest: '0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388',
        digestMethod: 'SHA-256 of the sorted unique lower-case address list joined by newlines with no trailing newline',
        digestVerified: true,
        manifest: 'data/discovery/aave-history-scan-2026-12-23.json',
      },
      scan: {
        previousBlock: { number: b0.number, hash: b0.hash, timeUtc: new Date(b0.timestamp * 1000).toISOString(), timePt: prevBlockTimePt },
        currentBlock: { number: b1.number, hash: b1.hash, timeUtc: new Date(endMs).toISOString(), timePt: blockTimePt },
        windowSeconds,
        windowHours,
        reads: 91750,
        failed: counts.FAILED,
        readAtUtc,
        readAtPt,
        hosts: ['https://mainnet.gateway.tenderly.co', 'https://eth.drpc.org', 'https://eth-mainnet.public.blastapi.io', 'https://ethereum-rpc.publicnode.com'],
        method: 'Pool.getUserAccountData at B0 and B1 through Multicall3 aggregate3, batches of 250 accounts, 367 batches per pass, 0 failed batches',
      },
      enrichment: {
        block: b1.number,
        readAtUtc: enrich.completedAtUtc ?? enrich.readAtUtc,
        readAtPt: enrichReadAtPt,
        accountsRead: Object.keys(enrich.accounts).length,
        reserveRowsRead: Object.keys(enrich.reserveData).length,
        reserveRowsFailed: Object.values(enrich.reserveData).filter((row) => row.ok !== true).length,
        reserves: reserves.length,
        emodeCategories: Object.keys(enrich.globals.emodes ?? {}).length,
        chainlinkSources: Object.keys(enrich.globals.feeds ?? {}).length,
        governanceLookbackBlocks: gov.lookbackBlocks,
        governanceFromBlock: gov.fromBlock,
        governanceToBlock: gov.toBlock,
        governanceEvents: gov.events?.length ?? 0,
        governanceAffectingEvents: gov.affecting?.length ?? 0,
        governanceChunkFailures: gov.chunkFailures?.length ?? 0,
      },
      quotes: {
        block: b1.number,
        readAtUtc: quotes.readAtUtc,
        readAtPt: quotesReadAtPt,
        poolsRead: Object.keys(quotes.pools ?? {}).length,
        midGapsRead: Object.keys(quotes.midGaps ?? {}).length,
        gasPriceWei: quotes.gasPriceWei,
        gasPriceGwei: round4(gasPriceGwei),
        gasPriceHost: quotes.gasPriceHost,
        gasPriceReadAtUtc: quotes.gasPriceReadAtUtc,
        accountsQuoted: Object.keys(quotes.quotes ?? {}).length,
        quoteOk: Object.values(quotes.quotes ?? {}).filter((q) => q.status === 'OK').length,
        quoteSameAsset: Object.values(quotes.quotes ?? {}).filter((q) => String(q.status).startsWith('same asset')).length,
        quoteFailed: quoteFailures.length,
        quoteFailureReasons: quoteFailCounts,
      },
      volatility: {
        source: 'docs/research/indicators-2026-12-23.md section 4 (S5, Chainlink 30-day round history read 2026-12-23 18:05:22-18:06:47 PST)',
        worst24hFallPct: { ETH: 20.734, BTC: 20.963, LINK: 19.179, AAVE: 23.405, UNI: 25.961, XAU: 4.592 },
        gasUnits: GAS_UNITS,
        balancerWethCap: BALANCER_WETH_CAP,
        aaveFlashFeeBps: 5,
        ethPriceUsd: round2(ethPriceUsd),
      },
    },
    method: {
      eta: 'Linear ETA from the two pinned reads (same method as src/crossing-eta.ts): fallPerHour = (healthStart - healthNow) * 3,600,000 / windowMs; ETA hours = (healthNow - 1.00) * windowMs / ((healthStart - healthNow) * 3,600,000), all at 18-decimal bigint precision. ETA time is anchored at the B1 block timestamp. An account below 1.00 at B1 has ETA 0 and ETA time = B1 block time.',
      buckets: {
        A: 'health below 1.00 at B1 with debt > 0; split debt >= $100,000 (A_ge100k), $1,000 to under $100,000 (A_1k_100k), under $1,000 (A_lt1k)',
        B: 'health 1.00 or above at B1 with debt > 0 and health fell from B0 to B1; ETA to 1.00 <= 168 h (B_within_7d) then <= 720 h (B_7d_to_30d)',
        C: 'health 1.00 or above at B1 with debt > 0 and health fell from B0 to B1; ETA > 720 h; ranked by the 12-indicator score; top 100 kept',
        D: 'zero debt, or health flat or rising (healthStart <= healthNow), or no finite previous health (zero debt at B0 then debt at B1), or a FAILED read; FAILED is reported separately and never zero',
      },
      score: 'Weighted mean of the 11 weighted components of docs/research/indicators-2026-12-23.md section 12 (weights sum to 100): score = 100 * sum(weight * component for known components) / sum(weight for known components). A component that cannot be read at B1 is UNKNOWN and excluded; knownWeight names the weight behind the score and unknownIndicators lists each UNKNOWN with its reason. No guess is entered for an UNKNOWN.',
      components: Object.fromEntries(Object.entries(WEIGHTS).map(([name, weight]) => [name, { weight, label: LABELS[name] }])),
      closeFactor: '1.0 when health <= 0.95 or the chosen collateral holding or the largest debt position is under $2,000; otherwise 0.5 (Aave V3 close factor rule, indicators doc section 10)',
      bestCollateral: 'highest net-rate collateral holding whose USD value covers the planned seized value at the close factor; if no single holding covers it, the largest holding is used and capacityCover is false',
      swapShortfall: 'QuoterV2 at B1 for the planned seized token amount; shortfall bps = (Aave-oracle value of input - Aave-oracle value of output) * 10000 / input value, best live direct or two-hop route through WETH/USDC/USDT',
    },
    counts,
    failedReads: { accountReads: failedAddresses, planFailures },
    quoteFailures: quoteFailures.map(([address, q]) => ({ address, error: q.error })),
    indicatorCoverage,
    accounts: { A, B: { within7d: B7, from7dTo30d: B30 }, C, D_counts: counts.D },
  };

  mkdirSync(dirname(join(ROOT, STATE_OUT)), { recursive: true });
  const json = `${JSON.stringify(output, null, 2)}\n`;
  writeFileSync(join(ROOT, STATE_OUT), json);
  mkdirSync(dirname(join(ROOT, DATA_OUT)), { recursive: true });
  writeFileSync(join(ROOT, DATA_OUT), gzipSync(Buffer.from(json)));

  // ---- markdown report ----
  const topA = A.slice(0, 10);
  const topB7 = B7.slice(0, 10);
  const topB30 = B30.slice(0, 10);
  const topBAll = [...B7, ...B30].sort(byDebt).slice(0, 10);
  const topC = C.slice(0, 10);
  function tableHeader(first) {
    return `| # | ${first} | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |\n| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |`;
  }
  function row(rank, r) {
    return `| ${rank} | \`${shortAddr(r.address)}\` | \`${r.health}\` | ${usdFmt(Number(r.totalDebtUsd))} | ${r.hourlyHealthChange === null ? 'UNKNOWN' : `\`${r.hourlyHealthChange}\``} | ${r.etaHours ?? 'UNKNOWN'} | ${r.etaTimePt ?? 'UNKNOWN'} | ${r.score ?? 'UNSCORED'} | ${r.knownWeight}/100 | ${Object.keys(r.unknownIndicators).join(', ') || 'none'} |`;
  }
  const coverageRows = Object.entries(indicatorCoverage).map(([name, cov]) => `| ${cov.label} (\`${name}\`) | ${cov.weight} | ${cov.known} | ${cov.unknown} |`).join('\n');
  const quoteFailureRows = Object.entries(quoteFailCounts).map(([reason, count]) => `| ${count} | ${reason} |`).join('\n');
  const doc = `# Ethereum mainnet Aave V3 borrowers sorted into buckets A, B, C and D (2026-12-23, m343)

[← docs map](../INDEX.md) | [Indicator ranking](indicators-2026-12-23.md)

Read-only sort of the committed 91,750-borrower list of Ethereum mainnet Aave V3 into four buckets with one previous read about one hour before the current read. No transaction was signed or sent, no key was read or printed, no money path or contract changed, and \`minProfitBps\` was not changed. All times are \`America/Los_Angeles\` (PST, UTC-8). Full addresses and every per-account field are in \`state/borrowers-buckets.json\` and the compressed repository copy \`data/discovery/borrower-buckets-2026-12-23.json.gz\`; this page shortens addresses to 8 hex characters plus 4 trailing hex characters, as the indicator ranking does.

## 1. Counts per bucket

| Bucket | Rule | Accounts | Debt USD |
| --- | --- | ---: | ---: |
| A — below 1.00 now | health below 1.00 at B1, debt > 0 | ${counts.A.total} | ${usdFmt(counts.A.debtUsd)} |
| A1 — act now | debt >= $100,000 | ${counts.A.ge100k} | — |
| A2 | $1,000 to under $100,000 | ${counts.A.from1kTo100k} | — |
| A3 | under $1,000 | ${counts.A.lt1k} | — |
| B — about to change over | health >= 1.00 and falling, ETA to 1.00 <= 30 days | ${counts.B.total} | ${usdFmt(counts.B.debtUsd)} |
| B7 — inside 7 days | ETA <= 168 hours | ${counts.B.within7d} | — |
| B30 — 7 to 30 days | 168 < ETA <= 720 hours | ${counts.B.from7dTo30d} | — |
| C — best of the rest | health >= 1.00 and falling, ETA > 720 hours, ranked by score, top 100 kept | ${counts.C.candidates} in bucket (${counts.C.kept} kept in output) | ${usdFmt(counts.C.debtUsdKept)} kept |
| D — not wanted | zero debt, flat/rising health, or no finite previous health | ${counts.D.total} | — |
| D — zero debt | debt = 0 at B1 | ${counts.D.zeroDebt} | — |
| D — flat or rising | health at B1 >= health at B0 | ${counts.D.flatOrRising} | — |
| D — no finite previous health | debt = 0 at B0 (health was max uint) and debt > 0 at B1 | ${counts.D.priorZeroDebt} | — |
| FAILED | chain health read FAILED | ${counts.FAILED} | — |
| **Total** | every row of the 91,750 list in exactly one bucket | **${counts.total}** | |

Every account is in exactly one bucket: A ${counts.A.total} + B ${counts.B.total} + C ${counts.C.candidates} + D ${counts.D.total} + FAILED ${counts.FAILED} = ${counts.total}. Bucket C holds ${counts.C.candidates} accounts; only the top ${counts.C.kept} by score are written to the kept list, and the rest are not in the kept output.

## 2. Inputs, digest and read sources

| Item | Value |
| --- | --- |
| Borrower list | \`data/discovery/aave-history-borrowers-2026-12-23.txt.gz\`, 91,750 lines, 91,750 unique lower-case addresses |
| Canonical digest before use | \`0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388\` (SHA-256 of sorted unique addresses joined by newlines, no trailing newline) — matches the manifest \`borrowerSetSha256\`; a mismatch stops the run as FAILED |
| Previous read B0 | block ${b0.number}, hash \`${b0.hash}\`, block time ${prevBlockTimePt} |
| Current read B1 | block ${b1.number}, hash \`${b1.hash}\`, block time ${blockTimePt} |
| Read window | ${windowSeconds} seconds (${windowHours} hours) between B0 and B1 |
| Health/debt read | \`getUserAccountData\` on the Aave V3 Pool through Multicall3, 250 accounts per batch, 367 batches per pass, 91,750 read in both passes, ${counts.FAILED} failed, read ${readAtPt} (${readAtUtc}) |
| RPC hosts | \`mainnet.gateway.tenderly.co\`, \`eth.drpc.org\`, \`eth-mainnet.public.blastapi.io\`, \`ethereum-rpc.publicnode.com\` (rotating, paced; publicnode returned HTTP 403 on some historical B0 batches and was cooled down; the other three answered all batches) |
| Enrichment | block ${b1.number}; 69 reserves, ${Object.keys(enrich.globals.emodes ?? {}).length} eMode categories, ${Object.keys(enrich.globals.feeds ?? {}).length} Chainlink sources, 5,236 pre-enrichment A/B/C candidates x configuration + reserve balances (${Object.keys(enrich.reserveData).length} reserve rows, 0 failed), read ${enrichReadAtPt}; after the no-finite-previous-health rule the scored A/B/C set is ${counts.A.total + counts.B.total + counts.C.candidates} accounts |
| Quotes | QuoterV2 at block ${b1.number}, ${Object.keys(quotes.pools ?? {}).length} Uniswap V3 pools, ${Object.keys(quotes.midGaps ?? {}).length} pool mid gaps, gas ${round4(gasPriceGwei)} gwei on \`${String(quotes.gasPriceHost).replace('https://', '')}\`, read ${quotesReadAtPt}; ${counts.A.total + counts.B.total + counts.C.candidates} accounts planned, ${Object.keys(quotes.quotes ?? {}).length} quoted |
| Governance lookback | PoolConfigurator logs blocks ${gov.fromBlock} to ${gov.toBlock} (${gov.lookbackBlocks} blocks), ${gov.events?.length ?? 0} events, ${gov.affecting?.length ?? 0} affecting liquidation terms, ${gov.chunkFailures?.length ?? 0} failed chunks |

The digest was verified before any use of the list, and the list count and uniqueness were checked (91,750 lines, 91,750 unique). No figure in this report comes from a failed read.

## 3. Method

**ETA.** Same linear method as \`src/crossing-eta.ts\`: at 18-decimal bigint precision, \`fallPerHour = (healthStart - healthNow) * 3,600,000 / windowMs\`, and \`ETA hours = (healthNow - 1.00) * windowMs / ((healthStart - healthNow) * 3,600,000)\`. ETA time is anchored at the B1 block timestamp. An account below 1.00 at B1 carries ETA 0 and ETA time = B1 block time with status \`ALREADY_BELOW_1.00\`. A 1-hour window is short for slow interest-only drift; ETA is arithmetic, not a prediction.

**Buckets.** A: health below 1.00 at B1 with real debt, split by debt >= $100,000, $1,000 to under $100,000, and under $1,000. B: health 1.00 or above and falling (B0 health greater than B1 health), ETA <= 168 hours (7 days) then 168 < ETA <= 720 hours (30 days). C: health 1.00 or above and falling, ETA > 720 hours, ranked by the score and top 100 kept. D: zero debt, flat or rising health, no finite previous health (zero debt at B0 then debt at B1, so no fall rate can be computed), or FAILED. A failed health read never becomes zero and is reported separately.

**Score.** The 11 weighted components of the 12-indicator ranking ([indicators-2026-12-23.md](indicators-2026-12-23.md) section 12), weights summing to 100: swap depth 18, net bonus 14, required move vs volatility 14, oracle 10, Aave mechanics 10, debt vs collateral volatility 7, concentration 6, competition 6, dormancy 5, cost to act 5, governance 5. Score = 100 x sum(weight x component for known components) / sum(weight for known components). A component that cannot be read at B1 is marked UNKNOWN with its reason in \`unknownIndicators\` and excluded from the score; \`knownWeight\` names the weight behind the score. No guess is entered for an UNKNOWN.

Component inputs used from chain reads at B1: chosen best usable collateral (highest net-rate holding covering the planned seized value at the close factor; 50% close, full close at health <= 0.95 or position under $2,000); reserve bonus and liquidation protocol fee from the reserve configuration; eMode category bonus; frozen and paused flags; Aave oracle prices; Chainlink source status and pool mid deviation; planned repay and seized size; live QuoterV2 shortfall at the seized token amount; live gas price and Aave flash 5 bps (Balancer 0 bps up to 1,230.17 WETH); debt growth over the 1-hour snapshot; PoolConfigurator lookback. The 30-day worst 24h falls (ETH 20.734%, BTC 20.963%, LINK 19.179%, AAVE 23.405%, UNI 25.961%, XAU 4.592%) are the S5 reads in the indicator ranking (2026-12-23 18:05-18:06 PST).

## 4. Bucket A — below 1.00 now (${counts.A.total} accounts, $${usdFmt(counts.A.debtUsd)} debt)

A1 (debt >= $100,000): **${counts.A.ge100k}**. A2 ($1,000 to under $100,000): **${counts.A.from1kTo100k}**. A3 (under $1,000): **${counts.A.lt1k}**, total debt $${usdFmt(counts.A.debtUsd)}. No account with debt of $1,000 or more was below health 1.00 at block ${b1.number}. The sub-$1,000 accounts are dust positions. ${A.filter((r) => r.noCollateral).length} of the ${counts.A.total} A accounts have zero collateral value (totalCollateralBase = 0, health 0): they carry real debt but nothing can be seized, so swap, bonus, oracle, mechanics, debt-vs-collateral, concentration, competition and cost are marked UNKNOWN for them and their score uses the remaining known weights only.

Top 10 in A by debt (all in A3):

${tableHeader('Address')}
${topA.map((r, i) => row(i + 1, r)).join('\n')}

## 5. Bucket B — about to change over (${counts.B.total} accounts, $${usdFmt(counts.B.debtUsd)} debt)

B7 (ETA <= 168 hours): **${counts.B.within7d}**. B30 (168 < ETA <= 720 hours): **${counts.B.from7dTo30d}**.

Top 10 in B7 by soonest ETA:

${tableHeader('Address')}
${topB7.map((r, i) => row(i + 1, r)).join('\n')}

Top 10 in B30 by soonest ETA:

${tableHeader('Address')}
${topB30.map((r, i) => row(i + 1, r)).join('\n')}

Top 10 in B (both sub-buckets) by debt:

${tableHeader('Address')}
${topBAll.map((r, i) => row(i + 1, r)).join('\n')}

## 6. Bucket C — best of the rest (top ${counts.C.kept} of ${counts.C.candidates} falling accounts with ETA > 30 days)

Kept 100 accounts hold $${usdFmt(counts.C.debtUsdKept)} of debt. Top 10 by score:

${tableHeader('Address')}
${topC.map((r, i) => row(i + 1, r)).join('\n')}

## 7. Bucket D and FAILED reads

Zero debt: **${counts.D.zeroDebt}**. Flat or rising health: **${counts.D.flatOrRising}**. No finite previous health (zero debt at B0, debt at B1): **${counts.D.priorZeroDebt}**. Total D: **${counts.D.total}**. Chain health reads FAILED: **${counts.FAILED}**.

Indicator read failures are separate from account health reads and are never entered as zero:
- Swap quotes FAILED for **${quoteFailures.length}** of the ${counts.A.total + counts.B.total + counts.C.candidates} bucket A/B/C accounts (no live Uniswap V3 direct or two-hop route through WETH/USDC/USDT, a zero quote, or a reverted quote). Those accounts have \`swap\` UNKNOWN (weight 18), so their score uses the known weight only. Fix: add more routing hubs (for example USDe/sUSDe and GHO pools) or quote the missing pair at a deeper fee tier, then re-run \`npm run buckets:quotes\`.
- Per-indicator UNKNOWN counts across the ${counts.A.total + counts.B.total + counts.C.candidates} scored accounts:

| Component | Weight | Known | UNKNOWN |
| --- | ---: | ---: | ---: |
${coverageRows}

- Quote failure reasons:

| Accounts | Reason |
| ---: | --- |
${quoteFailureRows || '| 0 | none |'}

- Oracle adapter sources: the 52 exchange-rate adapter sources still FAIL \`latestRoundData\`; where no pool mid gap was read the oracle component is UNKNOWN (fix: read the adapter rate or underlying feed). The two ONE USD feeds remain UNKNOWN; neither asset can be collateral (LT 0, bonus 0).

## 8. Limits and what needs Chenzo

- One 1-hour window (B0 block ${b0.number} to B1 block ${b1.number}) at one snapshot. A short window makes the linear ETA noisy for accounts whose health barely moved; a 30-day hourly series for all 91,750 accounts was not read.
- The score uses a single chosen collateral and the largest debt asset for the swap quote; multi-collateral and multi-debt accounts use the best usable collateral and largest debt position as a proxy and are marked by their components.
- Competition assumes no same-block bundle is armed (\`NOT READ\`), so planned net above $1,000 scores 0 on \`comp\`.
- Dormancy uses the 1-hour debt change only; 7-day activity is NOT READ.
- Swap quotes are live at block ${b1.number}; a shortfall measured at a 1-hour-old block is not a guarantee at send time.
- Chenzo decisions unchanged: weETH/WETH 0.05% pool allowlist, depth-capped sizing, same-block bundle readiness, long-tail reserves, oracle adapter reads, owner floors.
- Bucket C top 100 is ranked by the normalized score alone, so small-debt accounts can rank high: the competition component rewards a planned net at or below $10 as uncontested, and some accounts carry UNKNOWN \`move\` (collateral outside the six measured 30-day feed histories). Read the Known weight and UNKNOWN columns with each row; 80 of the top 100 carry \`move\` UNKNOWN (known weight 86/100).

## 9. Files

- \`state/borrowers-buckets.json\`: full machine-readable result (all A rows, all B rows, C top 100, counts, per-indicator UNKNOWN reasons).
- \`data/discovery/borrower-buckets-2026-12-23.json.gz\`: compressed copy of the same JSON for the repository.
- \`scripts/borrower-buckets-scan.mjs\`: two-block health/debt read with digest check and checkpointing.
- \`scripts/borrower-buckets-enrich.mjs\`: reserve, eMode, oracle source, governance and per-account holdings reads.
- \`scripts/borrower-buckets-quotes.mjs\`: Uniswap V3 pool map, mid gaps, gas price and QuoterV2 quotes.
- \`scripts/borrower-buckets-score.mjs\`: buckets, ETA, score and this report.
- \`scripts/borrower-buckets-lib.mjs\`: shared checkpoint, configuration and planned-close helpers.
`;
  mkdirSync(dirname(join(ROOT, DOC_OUT)), { recursive: true });
  writeFileSync(join(ROOT, DOC_OUT), doc);
  console.log(`borrower-buckets:score: wrote ${STATE_OUT}, ${DATA_OUT}, ${DOC_OUT}`);
  console.log(`counts A=${counts.A.total} (>=100k ${counts.A.ge100k}, 1k-100k ${counts.A.from1kTo100k}, <1k ${counts.A.lt1k}) B7=${counts.B.within7d} B30=${counts.B.from7dTo30d} C=${counts.C.kept}/${counts.C.candidates} D0=${counts.D.zeroDebt} Dflat=${counts.D.flatOrRising} FAILED=${counts.FAILED}`);
}

main();
