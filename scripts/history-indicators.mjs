#!/usr/bin/env node
// PURPOSE: Operator script that runs history indicators for aave-keeper-base.
/**
 * history-indicators — turns the saved history-scan data files into the
 * public.chain_indicators row shape: key, samples, wins, win_pct, revert_pct,
 * median_net_usd, total_net_usd, verdict.
 *
 * A missing value stays null and the verdict says NOT MEASURED with the reason.
 * No outcome is estimated. Reads saved JSON files only; no network, no key, no
 * transaction, no Supabase write.
 *
 *   node scripts/history-indicators.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

export const INDICATOR_COLUMNS = [
  'key',
  'samples',
  'wins',
  'win_pct',
  'revert_pct',
  'median_net_usd',
  'total_net_usd',
  'verdict',
];

export const NO_OUTCOMES_REASON =
  'no keeper win/loss outcomes recorded in repo data files and no reachable Supabase ledger row';

export const DEFAULT_SOURCES = {
  full: 'data/discovery/aave-full-mainnet-2026-12-20.json',
  watchNear: 'data/liquidation-scout/watch-near.json',
  eta: 'data/discovery/crossing-eta-2026-12-20.json',
  shock: 'data/discovery/price-shock-2026-12-20.json',
  events: 'data/discovery/winning-contracts-2026-12-21-busy.json',
  eventsRecent: 'data/discovery/winning-contracts-2026-12-21.json',
};

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const DEBT_SYMBOLS = {
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC',
  '0xdac17f958d2ee523a2206206994597c13d831ec7': 'USDT',
  '0x40d16fc0246ad3160ccc09b8d0d3a2cd28ae6c2f': 'GHO',
  '0x6b175474e89094c44da98b954eedeac495271d0f': 'DAI',
  '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c': 'EURC',
  '0x4c9edd5852cd905f086c759e8383e09bff1e68b3': 'USDe',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': 'WETH',
  '0x6c3ea9036406852006290770bedfcaba0e23a0e8': 'PYUSD',
  '0xc139190f447e929f090edeb554d95abb8b18ac1c': 'USDtb?',
  [USDC.toLowerCase()]: 'USDC',
};

export function notMeasured(key, samples, reason = NO_OUTCOMES_REASON) {
  if (typeof reason !== 'string' || reason.length === 0) {
    throw new Error(`NOT MEASURED row ${key} needs a reason`);
  }
  return {
    key,
    samples: samples === undefined ? null : samples,
    wins: null,
    win_pct: null,
    revert_pct: null,
    median_net_usd: null,
    total_net_usd: null,
    verdict: `NOT MEASURED — ${reason}`,
  };
}

/** Render a cell for a human table: null is NOT MEASURED, never 0. */
export function formatIndicatorCell(value) {
  if (value === null || value === undefined) return 'NOT MEASURED';
  if (typeof value === 'number' && Number.isNaN(value)) return 'NOT MEASURED';
  return String(value);
}

export function assertIndicatorShape(row) {
  const keys = Object.keys(row).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...INDICATOR_COLUMNS].sort())) {
    throw new Error(`indicator row ${row.key ?? '?'} does not match chain_indicators columns`);
  }
  if (row.wins !== null || row.win_pct !== null || row.revert_pct !== null || row.median_net_usd !== null || row.total_net_usd !== null) {
    throw new Error(`indicator row ${row.key} shows an outcome without a recorded win/loss source`);
  }
  if (typeof row.verdict !== 'string' || !row.verdict.startsWith('NOT MEASURED — ')) {
    throw new Error(`indicator row ${row.key} must be marked NOT MEASURED with a reason`);
  }
  return row;
}

function countInto(map, key, amount = 1) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function healthBuckets(borrowers) {
  const buckets = new Map([
    ['below_1.00', 0],
    ['1.00_to_1.02', 0],
    ['1.02_to_1.05', 0],
    ['1.05_to_1.10', 0],
    ['1.10_and_above', 0],
  ]);
  for (const row of borrowers) {
    const raw = BigInt(row.rawHealthFactor);
    if (raw < 10n ** 18n) countInto(buckets, 'below_1.00');
    else if (raw < 102n * 10n ** 16n) countInto(buckets, '1.00_to_1.02');
    else if (raw < 105n * 10n ** 16n) countInto(buckets, '1.02_to_1.05');
    else if (raw < 110n * 10n ** 16n) countInto(buckets, '1.05_to_1.10');
    else countInto(buckets, '1.10_and_above');
  }
  return buckets;
}

function debtBuckets(borrowers) {
  const buckets = new Map([
    ['under_100_usd', 0],
    ['100_to_1k_usd', 0],
    ['1k_to_10k_usd', 0],
    ['10k_to_100k_usd', 0],
    ['100k_to_1m_usd', 0],
    ['1m_usd_and_above', 0],
  ]);
  for (const row of borrowers) {
    const raw = BigInt(row.rawTotalDebtBase);
    if (raw < 100n * 10n ** 8n) countInto(buckets, 'under_100_usd');
    else if (raw < 1_000n * 10n ** 8n) countInto(buckets, '100_to_1k_usd');
    else if (raw < 10_000n * 10n ** 8n) countInto(buckets, '1k_to_10k_usd');
    else if (raw < 100_000n * 10n ** 8n) countInto(buckets, '10k_to_100k_usd');
    else if (raw < 1_000_000n * 10n ** 8n) countInto(buckets, '100k_to_1m_usd');
    else countInto(buckets, '1m_usd_and_above');
  }
  return buckets;
}

function hourBucketLA(iso) {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hour12: false }).format(new Date(iso)),
  );
  if (hour < 6) return '00_05_LA';
  if (hour < 12) return '06_11_LA';
  if (hour < 18) return '12_17_LA';
  return '18_23_LA';
}

export function computeIndicators(inputs) {
  const { full, watchNear, eta, shock, events, eventsRecent } = inputs;
  const rows = [];
  const add = (key, samples, reason = NO_OUTCOMES_REASON) => rows.push(notMeasured(key, samples, reason));

  const health = healthBuckets(full.borrowers);
  for (const [bucket, samples] of health) add(`health_factor:${bucket}`, samples);

  const debt = debtBuckets(full.borrowers);
  for (const [bucket, samples] of debt) add(`debt_size:${bucket}`, samples);

  const debtAssets = new Map();
  for (const event of events.events) {
    const symbol = DEBT_SYMBOLS[event.debtAsset.toLowerCase()] ?? event.debtAsset.toLowerCase().slice(0, 10);
    countInto(debtAssets, symbol);
  }
  for (const [symbol, samples] of [...debtAssets.entries()].sort((a, b) => b[1] - a[1])) {
    add(`debt_asset:${symbol}`, samples);
  }

  const collateralAssets = new Map();
  for (const event of events.events) {
    const symbol = events.assets[event.collateralAsset]?.symbol ?? event.collateralAsset.toLowerCase().slice(0, 10);
    countInto(collateralAssets, symbol);
  }
  for (const [symbol, samples] of [...collateralAssets.entries()].sort((a, b) => b[1] - a[1])) {
    add(`collateral_asset:${symbol}`, samples);
  }

  const nominalBonus = full.borrowers.length;
  add(
    'liquidation_bonus:nominal_5pct_from_saved_debt',
    nominalBonus,
    'saved opportunity rows hold the nominal 5% bonus only; actual per-reserve bonus bps and win/loss outcomes are not recorded',
  );

  const concentration = new Map([
    ['one_collateral_asset', 0],
    ['many_collateral_assets', 0],
  ]);
  for (const row of shock.rows) {
    const count = row.collateral.length;
    countInto(concentration, count <= 1 ? 'one_collateral_asset' : 'many_collateral_assets');
  }
  for (const [bucket, samples] of concentration) add(`collateral_concentration:${bucket}`, samples);

  const prior = new Map([
    ['first_timer', 0],
    ['partly_liquidated_survivor', 0],
  ]);
  for (const account of watchNear.accounts) {
    countInto(prior, account.sourceTable === 2 ? 'partly_liquidated_survivor' : 'first_timer');
  }
  for (const [bucket, samples] of prior) add(`time_since_last_partial_liquidation:${bucket}`, samples);

  const speed = new Map([
    ['falling_over_0.0001_per_hour', 0],
    ['falling_under_0.0001_per_hour', 0],
    ['already_below_1.00', 0],
    ['not_falling', 0],
  ]);
  for (const row of eta.rows) {
    if (row.status === 'NOT FALLING') countInto(speed, 'not_falling');
    else if (row.status === 'ALREADY BELOW 1.00') countInto(speed, 'already_below_1.00');
    else if (row.fallPerHour !== null && BigInt(row.fallPerHour.replace('.', '')) >= 10n ** 14n) {
      countInto(speed, 'falling_over_0.0001_per_hour');
    } else countInto(speed, 'falling_under_0.0001_per_hour');
  }
  for (const [bucket, samples] of speed) add(`health_fall_speed:${bucket}`, samples);

  add(
    'gas_price_at_time:unavailable_in_saved_json',
    null,
    'no per-event gas price in the saved JSON data files; docs/COMPETITION-MAINNET.md holds 20 sampled events and is not loaded here',
  );

  const rivalsByBlock = new Map();
  for (const event of events.events) countInto(rivalsByBlock, event.block);
  const rivalBuckets = new Map([
    ['1_liquidation_in_block', 0],
    ['2_to_3_in_block', 0],
    ['4_to_10_in_block', 0],
    ['over_10_in_block', 0],
  ]);
  for (const count of rivalsByBlock.values()) {
    if (count === 1) countInto(rivalBuckets, '1_liquidation_in_block');
    else if (count <= 3) countInto(rivalBuckets, '2_to_3_in_block');
    else if (count <= 10) countInto(rivalBuckets, '4_to_10_in_block');
    else countInto(rivalBuckets, 'over_10_in_block');
  }
  for (const [bucket, samples] of rivalBuckets) add(`rival_transactions_same_block:${bucket}`, samples);

  add('chain:ethereum_mainnet', full.borrowers.length);
  add(
    'chain:base_and_arbitrum',
    null,
    'only docs/audit/discovery-aave-base-arbitrum-2026-12-20.md exists; no saved JSON dataset and no win/loss outcomes',
  );

  const timeOfDay = new Map([
    ['00_05_LA', 0],
    ['06_11_LA', 0],
    ['12_17_LA', 0],
    ['18_23_LA', 0],
  ]);
  for (const event of events.events) countInto(timeOfDay, hourBucketLA(event.blockTimestampUtc));
  for (const [bucket, samples] of timeOfDay) add(`time_of_day:${bucket}`, samples);

  for (const row of rows) assertIndicatorShape(row);

  return {
    schema: 'history-indicators/v1',
    readOnly: true,
    generatedAtUtc: new Date().toISOString(),
    readAtAmericaLosAngeles: new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date()).replace(',', '') + ' PST',
    outcomeRule:
      'wins, win_pct, revert_pct, median_net_usd and total_net_usd stay null and the verdict is NOT MEASURED when no keeper win/loss outcome exists for that trait',
    sources: {
      full: {
        file: DEFAULT_SOURCES.full,
        rows: full.borrowers.length,
        block: full.headBlock,
        window: `${full.coverage.fromBlock}..${full.coverage.toBlock}`,
        readAtAmericaLosAngeles: full.readAtAmericaLosAngeles,
      },
      watchNear: {
        file: DEFAULT_SOURCES.watchNear,
        rows: watchNear.accounts.length,
        block: watchNear.block,
        readAt: watchNear.readAt,
      },
      eta: {
        file: DEFAULT_SOURCES.eta,
        rows: eta.rows.length,
        windowMinutes: eta.windowMinutes,
        startBlock: eta.sources.start.block,
        endBlock: eta.sources.end.block,
        readStart: eta.sources.start.readAt,
        readEnd: eta.sources.end.readAtAmericaLosAngeles,
      },
      shock: {
        file: DEFAULT_SOURCES.shock,
        rows: shock.rows.length,
        block: shock.block,
        readAtAmericaLosAngeles: shock.readAtAmericaLosAngeles,
      },
      events: {
        file: DEFAULT_SOURCES.events,
        rows: events.events.length,
        window: `${events.window.fromBlock}..${events.window.toBlock}`,
        readAtAmericaLosAngeles: events.readAtAmericaLosAngeles,
      },
      eventsRecent: {
        file: DEFAULT_SOURCES.eventsRecent,
        rows: eventsRecent.events.length,
        window: `${eventsRecent.window.fromBlock}..${eventsRecent.window.toBlock}`,
        readAtAmericaLosAngeles: eventsRecent.readAtAmericaLosAngeles,
      },
    },
    counts: {
      healthFactorBuckets: Object.fromEntries(health),
      debtSizeBuckets: Object.fromEntries(debt),
      healthFallSpeed: Object.fromEntries(speed),
      collateralConcentration: Object.fromEntries(concentration),
      timeSinceLastPartialLiquidation: Object.fromEntries(prior),
      rivalBlocks: Object.fromEntries(rivalBuckets),
      timeOfDayLA: Object.fromEntries(timeOfDay),
    },
    columns: INDICATOR_COLUMNS,
    rows,
  };
}

export function loadDefaultInputs() {
  const load = (path) => JSON.parse(readFileSync(path, 'utf8'));
  return {
    full: load(DEFAULT_SOURCES.full),
    watchNear: load(DEFAULT_SOURCES.watchNear),
    eta: load(DEFAULT_SOURCES.eta),
    shock: load(DEFAULT_SOURCES.shock),
    events: load(DEFAULT_SOURCES.events),
    eventsRecent: load(DEFAULT_SOURCES.eventsRecent),
  };
}

const invokedDirectly = process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (invokedDirectly) {
  const result = computeIndicators(loadDefaultInputs());
  const out = 'data/discovery/history-indicators-2026-12-21.json';
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`wrote ${out}`);
  for (const row of result.rows) {
    console.log(`${row.key}\tsamples=${formatIndicatorCell(row.samples)}\twins=${formatIndicatorCell(row.wins)}\t${row.verdict}`);
  }
}
