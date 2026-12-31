// PURPOSE: Integrated money capabilities (m335): the read-only manifest, the report.
/**
 * Integrated money capabilities (m335): the read-only manifest, the report
 * builder and the OPEN register for work that needs money, a key or a
 * contract change. Nothing here signs, sends, writes, reads a key or touches
 * a money path. The CLI is scripts/money-capabilities.ts.
 */
import { oracleFeedFlag, type OracleFeedFlagRow } from './mainnet-oracle.mjs';
import {
  buildMoneyAlerts,
  formatMoneyAlerts,
  sortMoneyAlerts,
  type ApiAlertStatus,
  type MoneyAlert,
  type OracleFlagInput,
  type PriceAlertStatus,
} from './money-alerts.js';
import { rankReadyRoutes, selectBestRoute, type MoneyRoute } from './money-router.js';

export interface MoneyCapability {
  id: string;
  order: number;
  name: string;
  status: 'INTEGRATED' | 'OPEN';
  module: string;
  source: string;
  needs: string;
  note: string;
}

/** Every capability integrated in this bite, in expected payout order. */
export const MONEY_CAPABILITIES: readonly MoneyCapability[] = [
  {
    id: 'liquidation-scoring',
    order: 1,
    name: 'Liquidation target scoring',
    status: 'INTEGRATED',
    module: 'src/liquidation-score.ts',
    source: 'docs/research/indicators-2026-12-23.md section 12 (m330, read 2026-12-23 17:50:49-18:19:50 PST)',
    needs: 'none (read-only)',
    note: '11 weighted indicators summing to 100; worked scores 77.2, 71.0, 63.4 and 61.8 reproduce the m330 table; any missing or failed read is UNSCORED with the read and fix, never zero; same-asset pairs score s_move 0 and s_debtcoll 0; an unarmed bundle removes 2.4 points above $1,000.',
  },
  {
    id: 'oracle-flags',
    order: 2,
    name: 'Oracle stale and deviation flags',
    status: 'INTEGRATED',
    module: 'src/mainnet-oracle.mjs',
    source: 'm331 helper plus Chainlink reference data directory read 2026-12-24 06:48:19 PST',
    needs: 'none (read-only)',
    note: 'STALE, DEVIATING, FAILED and UNKNOWN flags with one fix each; directory heartbeats added for CRV/USD, SNX/USD, ENS/USD, 1INCH/USD and USDtb/USD (86,400 s) so the four resolved UNKNOWN rows now classify OK; ONE USD feeds stay UNKNOWN and a non-collateral feed is UNKNOWN_NOT_COLLATERAL (info), not STALE.',
  },
  {
    id: 'price-feeds',
    order: 3,
    name: 'Price feeds from the working APIs',
    status: 'INTEGRATED',
    module: 'src/price-usd.ts and src/api-routes.ts, gated in src/money-router.ts (priceGateFromEthUsd)',
    source: 'docs/audit/m334-api-routes-2026-12-24.md (m334)',
    needs: 'COINMARKETCAP_API_KEY or CRYPTOCOMPARE_API_KEY for a market feed; the Aave oracle fallback needs no key',
    note: 'CoinMarketCap, then CoinDesk Data API (CryptoCompare), then Aave oracle; the router refuses to rank any route when ETH/USD fails; this bite reads no key value and adds no key.',
  },
  {
    id: 'replay-arbitrage-routing',
    order: 4,
    name: 'Replay and arbitrage routing',
    status: 'INTEGRATED',
    module: 'src/money-router.ts',
    source: 'src/replay.ts replayVerdict; src/arb-size.ts optimiseArbSize; m335',
    needs: 'none for reads; a send needs the keeper live and funded (OPEN)',
    note: 'One READY list ranked by expected payout USD, then score, then id; replay requires a fresh quote verdict and blocks staleQuote, floor, cap, backoff and two reverts; arbitrage requires an uncapped optimal positive net, a capped argmax is BLOCKED and a negative quote is DOES NOT CLEAR.',
  },
  {
    id: 'alerting',
    order: 5,
    name: 'Alerting',
    status: 'INTEGRATED',
    module: 'src/money-alerts.ts',
    source: 'src/alerts.ts transport; m335',
    needs: 'an alert channel for delivery only (OPEN)',
    note: 'Alerts for READY routes, oracle flags, price failure or fallback and working price API OFF or FAILED rows; MoneyAlertGate suppresses repeats for 300 s and escalates at once; the CLI prints alerts and sends only with --send-alerts and a configured channel.',
  },
];

export interface OpenMoneyItem {
  id: string;
  capability: string;
  needs: 'money' | 'key' | 'contract';
  owner: string;
  costUsd: string;
  step: string;
  source: string;
}

/** Work that needs money, a key or a contract change. Nothing here was done. */
export const OPEN_MONEY_ITEMS: readonly OpenMoneyItem[] = [
  {
    id: 'open-signer-key',
    capability: 'live keeper send on Ethereum mainnet',
    needs: 'key',
    owner: 'Chenzo (PHONE Line P1)',
    costUsd: '$0.00',
    step: 'Load the live operator key as PRIVATE_KEY (or KEYSTORE_FILE plus password) on the phone, remove old signer lines in the three env files, confirm readiness PASS 40/40, then run keeper live. Never paste the key in chat.',
    source: 'docs/plan/money-plan-2026-12-23.md B1, B3, B4, B10 (2026-12-23 16:34:22-16:34:24 PST)',
  },
  {
    id: 'open-price-keys',
    capability: 'working market price feeds',
    needs: 'key',
    owner: 'Chenzo',
    costUsd: '$0.00 (CoinMarketCap Basic Free 15,000 credits/month; CryptoCompare free tier live-tested)',
    step: 'Save COINMARKETCAP_API_KEY and CRYPTOCOMPARE_API_KEY in Freebuff Settings -> Project settings -> Secrets, then run npm run api:routes and confirm both rows are READY. OPENROUTER_API_KEY is optional for the model draft.',
    source: 'docs/audit/m334-api-routes-2026-12-24.md; docs/plan/money-plan-2026-12-23.md canon 10 and 11',
  },
  {
    id: 'open-operator-topup',
    capability: 'operator gas headroom to the 0.125 ETH ceiling',
    needs: 'money',
    owner: 'Chenzo (optional)',
    costUsd: '$180.11 (0.11811833001490016 ETH at $1,524.82158048 per ETH)',
    step: 'Optional: send 0.11811833001490016 ETH to the operator so its balance reaches the 0.125 ETH worst-case one-send ceiling. The operator already holds 0.00688166998509984 ETH ($10.49), above the 0.005 ETH floor ($7.62) by $2.87; the finish target needs 0 wei.',
    source: 'docs/plan/money-plan-2026-12-23.md B2 (read 2026-12-23 16:34:22-16:34:24 PST)',
  },
  {
    id: 'open-weeth-pool',
    capability: 'deeper weETH/WETH 0.05% pool',
    needs: 'contract',
    owner: 'Chenzo (cold owner key)',
    costUsd: '$0.014824 owner gas at block 26,666,174 ($0.01 at live spot; 47,090 gas)',
    step: 'Set WEETH_DEEPER_POOL and send the owner setPathAllowed(weETH -> WETH 0.05%, true) transaction from the cold owner key; confirm the allowlist on chain. Extra measured net +$22,584.06 re-sized, +$556.42 at the same size.',
    source: 'docs/plan/money-plan-2026-12-23.md B9 and capability 2 (read 2026-12-19 10:22:11-10:23:22 PST)',
  },
  {
    id: 'open-min-profit',
    capability: 'owner floor setMinProfitBps(1)',
    needs: 'contract',
    owner: 'Chenzo (cold owner key)',
    costUsd: '$0.01 at live spot; at most $1.00 owner gas ceiling',
    step: 'Owner setMinProfitBps(1); live minProfitBps reads 1 at block 26,709,586 (2026-12-25 11:54 PST), so the owner target is met; re-read minProfitBps() before claiming it.',
    source: 'docs/plan/money-plan-2026-12-23.md B8 and capability 4 (live read 2026-12-23 16:34:22-16:34:24 PST)',
  },
  {
    id: 'open-universal-deploy',
    capability: 'universal executor on Base and Arbitrum, fixed-source mainnet redeploy',
    needs: 'contract',
    owner: 'Chenzo',
    costUsd: '$0.14 deploy gas per chain + $7.62 (0.005 ETH) floor per chain; each owner setup call capped at $1.00',
    step: 'Fund DEPLOY_KEY and write a fresh state/deploy-gate-stage.json row, approve the deploy, run the universal deploy on each chain, then send the cold-owner setup calls and verify source on each explorer. Base has old history only; Arbitrum has 0 qualifying accounts in the last screen.',
    source: 'docs/plan/money-plan-2026-12-23.md B7, B15, B16 and capability 5',
  },
  {
    id: 'open-alert-channel',
    capability: 'alert delivery to a phone or webhook',
    needs: 'key',
    owner: 'Chenzo (PHONE)',
    costUsd: '$0.00',
    step: 'Set one alert channel on the phone: ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID, or ALERT_NTFY_URL with ALERT_NTFY_TOPIC. Then npm run money:capabilities -- --send-alerts delivers READY route and stale oracle alerts. Never paste a token in chat.',
    source: 'docs/plan/money-plan-2026-12-23.md B11 (read 2026-12-23 06:17:12 PST); src/alerts.ts',
  },
  {
    id: 'open-oneinch-route',
    capability: '1inch Classic Swap alternate swap route',
    needs: 'key',
    owner: 'Chenzo',
    costUsd: '$0.00 Dev plan (100,000 calls/month, 60 rpm); x402 $0.00018 per call with $2 minimum; Dev infrastructure fee 10 bps stable and 30 bps non-stable',
    step: 'Measure a same-block quote edge against the current two-hop Uniswap V3 path first, then add an ONEINCH_API key and make the owner allowlist change the route needs. Do not switch on without a measured edge: the 30 bps non-stable fee already equals the slippage allowance.',
    source: 'docs/plan/money-plan-2026-12-23.md capability 8; docs/canon/04-oneinch.md (read 2026-12-23 15:35:57 PST)',
  },
];

export interface WatchCounts {
  checked: number | null;
  read: number | null;
  failed: number | null;
  withDebt: number | null;
  hot: number | null;
  belowOne: number | null;
}

export interface WatchSummary {
  read: boolean;
  block: number | null;
  readAt: string | null;
  counts: WatchCounts | null;
  oracleRead: boolean;
  oracleRows: number;
  oracleFlags: OracleFlagInput[];
  oracleNote: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function parseBlock(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function flagFromRow(row: unknown): OracleFlagInput {
  if (!isRecord(row)) {
    return {
      feed: null,
      asset: null,
      status: 'FAILED',
      flag: 'FAILED',
      level: 'warn',
      message: 'oracle watch row is not an object; the oracle read is not usable',
      fix: 'run npm run watch:mainnet to refresh the watch output',
    };
  }
  const flag: OracleFeedFlagRow = oracleFeedFlag(
    {
      feed: row.feed,
      asset: row.asset,
      status: row.status,
      ageSeconds: row.ageSeconds,
      deviationBps: row.deviationBps,
      heartbeatSeconds: row.heartbeatSeconds,
      thresholdPercent: row.thresholdPercent ?? row.deviationThresholdPercent,
      error: row.error,
    },
    { collateral: row.collateral !== false },
  );
  return {
    feed: flag.feed,
    asset: flag.asset,
    status: flag.status,
    flag: flag.flag,
    level: flag.level,
    message: flag.message,
    fix: flag.fix,
  };
}

/**
 * Read the canonical watch output summary and its oracle flags. A watch file
 * written before m331 has no oracleFeeds array: that is NOT READ, never OK.
 */
export function watchSummaryFromOutput(output: Record<string, unknown>): WatchSummary {
  const countsRaw = output.counts;
  const counts: WatchCounts | null = isRecord(countsRaw)
    ? {
        checked: asFiniteNumber(countsRaw.checked),
        read: asFiniteNumber(countsRaw.read),
        failed: asFiniteNumber(countsRaw.failed),
        withDebt: asFiniteNumber(countsRaw.withDebt),
        hot: asFiniteNumber(countsRaw.hot),
        belowOne: asFiniteNumber(countsRaw.belowOne),
      }
    : null;
  const rawFeeds = output.oracleFeeds;
  if (!Array.isArray(rawFeeds)) {
    return {
      read: true,
      block: parseBlock(output.block),
      readAt: asString(output.readAt),
      counts,
      oracleRead: false,
      oracleRows: 0,
      oracleFlags: [],
      oracleNote:
        'oracleFeeds is absent from the watch output (NOT READ; the file predates m331) — run npm run watch:mainnet to refresh',
    };
  }
  const oracleFlags = rawFeeds.map(flagFromRow);
  const bad = oracleFlags.filter((flag) => flag.flag !== 'OK').length;
  const ok = oracleFlags.length - bad;
  return {
    read: true,
    block: parseBlock(output.block),
    readAt: asString(output.readAt),
    counts,
    oracleRead: true,
    oracleRows: rawFeeds.length,
    oracleFlags,
    oracleNote: `${oracleFlags.length} oracle row(s) read: ${ok} OK, ${bad} flagged`,
  };
}

/**
 * The price status the CLI can state from API rows alone. With both market
 * keys OFF the Aave oracle fallback is used by the keeper price path, but this
 * command did not read it, so the status is NOT_READ, never READY or zero.
 */
export function priceAlertStatusFromApiRows(rows: readonly ApiAlertStatus[], readAtPt: string): PriceAlertStatus {
  const priceRows = rows.filter((row) => row.working && (row.id === 'coinmarketcap' || row.id === 'cryptocompare'));
  const ready = priceRows.find((row) => row.status === 'READY');
  if (ready !== undefined) {
    const value = typeof ready.valueUsd === 'number' && Number.isFinite(ready.valueUsd) ? ` $${ready.valueUsd.toFixed(2)}` : ' READY';
    return {
      status: 'READY',
      source: ready.id,
      detail: `${ready.id} ETH/USD${value} at ${ready.readAtPt}`,
      readAtPt: ready.readAtPt,
    };
  }
  const failed = priceRows.find((row) => row.status === 'FAILED');
  if (failed !== undefined) {
    return {
      status: 'FAILED',
      source: failed.id,
      detail: `${failed.id} FAILED: ${failed.detail}`,
      readAtPt: failed.readAtPt,
    };
  }
  const offs = priceRows.filter((row) => row.status === 'OFF').map((row) => row.id);
  return {
    status: 'NOT_READ',
    source: 'aave-oracle',
    detail: `market price keys are OFF (${offs.length === 0 ? 'no price API rows' : offs.join(', ')}); the keeper price path falls back to the Aave oracle and that read was not run by this command`,
    readAtPt: priceRows[0]?.readAtPt ?? readAtPt,
  };
}

export interface MoneyCapabilityReportInput {
  readAtPt: string;
  routes: readonly MoneyRoute[];
  watch: WatchSummary;
  price: PriceAlertStatus;
  apiRows: readonly ApiAlertStatus[];
}

export interface MoneyCapabilityReport {
  readAtPt: string;
  capabilities: readonly MoneyCapability[];
  openItems: readonly OpenMoneyItem[];
  watch: {
    read: boolean;
    block: number | null;
    readAt: string | null;
    counts: WatchCounts | null;
    oracleRead: boolean;
    oracleRows: number;
    oracleNote: string;
  };
  oracle: { read: boolean; total: number; counts: Record<string, number>; note: string };
  routes: { total: number; ready: number; ranked: MoneyRoute[]; best: MoneyRoute | null; note: string };
  price: PriceAlertStatus;
  api: { total: number; workingReady: number; workingOff: number; workingFailed: number; dead: number };
  alerts: MoneyAlert[];
}

export function buildMoneyCapabilityReport(input: MoneyCapabilityReportInput): MoneyCapabilityReport {
  const ranked = rankReadyRoutes(input.routes);
  const best = selectBestRoute(input.routes);
  const readyCount = input.routes.filter((route) => route.status === 'READY').length;
  const routesNote =
    input.routes.length === 0
      ? 'routes NOT READ in this run: no candidate input was supplied; the router is in src/money-router.ts and is covered by tests'
      : `${input.routes.length} candidate(s): ${readyCount} READY, ${input.routes.length - readyCount} not READY; ranked by expected payout USD`;

  const flagCounts: Record<string, number> = {};
  for (const flag of input.watch.oracleFlags) {
    flagCounts[flag.flag] = (flagCounts[flag.flag] ?? 0) + 1;
  }
  const alerts = buildMoneyAlerts({
    routes: input.routes,
    oracleFlags: input.watch.oracleFlags,
    price: input.price,
    apiRows: input.apiRows,
    readAtPt: input.readAtPt,
  });
  if (!input.watch.oracleRead) {
    alerts.push({
      key: 'oracle:not-read',
      level: 'info',
      kind: 'oracle',
      title: 'oracle freshness NOT READ',
      message: 'the latest watch output has no oracleFeeds rows (written before m331); no oracle flag was evaluated',
      fix: 'run npm run watch:mainnet to refresh the watch output; do not treat missing rows as OK',
      expectedPayoutUsd: null,
      readAtPt: input.readAtPt,
    });
  }

  let workingReady = 0;
  let workingOff = 0;
  let workingFailed = 0;
  let dead = 0;
  for (const row of input.apiRows) {
    if (!row.working) dead += 1;
    else if (row.status === 'READY') workingReady += 1;
    else if (row.status === 'OFF') workingOff += 1;
    else workingFailed += 1;
  }

  return {
    readAtPt: input.readAtPt,
    capabilities: MONEY_CAPABILITIES,
    openItems: OPEN_MONEY_ITEMS,
    watch: {
      read: input.watch.read,
      block: input.watch.block,
      readAt: input.watch.readAt,
      counts: input.watch.counts,
      oracleRead: input.watch.oracleRead,
      oracleRows: input.watch.oracleRows,
      oracleNote: input.watch.oracleNote,
    },
    oracle: {
      read: input.watch.oracleRead,
      total: input.watch.oracleRows,
      counts: flagCounts,
      note: input.watch.oracleNote,
    },
    routes: { total: input.routes.length, ready: readyCount, ranked, best, note: routesNote },
    price: input.price,
    api: { total: input.apiRows.length, workingReady, workingOff, workingFailed, dead },
    alerts: sortMoneyAlerts(alerts),
  };
}

/** Plain-text report. Every section names what was read and what was not. */
export function formatCapabilityReport(report: MoneyCapabilityReport): string {
  const lines: string[] = [];
  lines.push(`MONEY CAPABILITIES (read-only) at ${report.readAtPt}`);
  lines.push('');
  lines.push('Integrated capabilities, expected payout order:');
  for (const capability of report.capabilities) {
    lines.push(` ${capability.order}. [${capability.status}] ${capability.name} (${capability.module})`);
    lines.push(`    source: ${capability.source}`);
    lines.push(`    needs: ${capability.needs}`);
    lines.push(`    note: ${capability.note}`);
  }
  lines.push('');
  const counts = report.watch.counts;
  lines.push(
    `Watch: block ${report.watch.block === null ? 'NOT READ' : String(report.watch.block)}; readAt ${report.watch.readAt ?? 'NOT READ'}; ` +
      `counts ${counts === null ? 'NOT READ' : `checked=${counts.checked ?? 'n/a'} read=${counts.read ?? 'n/a'} failed=${counts.failed ?? 'n/a'} withDebt=${counts.withDebt ?? 'n/a'} hot=${counts.hot ?? 'n/a'} belowOne=${counts.belowOne ?? 'n/a'}`}`,
  );
  lines.push(`Oracle: ${report.oracle.note}`);
  if (report.oracle.read) {
    const flags = Object.entries(report.oracle.counts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([flag, count]) => `${flag}=${count}`);
    lines.push(`Oracle flags: ${flags.length === 0 ? 'none read' : flags.join(', ')}`);
  } else {
    lines.push('Oracle flags: NOT READ (missing oracleFeeds; never treated as OK)');
  }
  lines.push(`Price: ${report.price.status} source=${report.price.source} — ${report.price.detail}`);
  lines.push(
    `API: total=${report.api.total} working READY=${report.api.workingReady} OFF=${report.api.workingOff} FAILED=${report.api.workingFailed} dead=${report.api.dead}`,
  );
  lines.push(`Routes: ${report.routes.note}`);
  if (report.routes.ranked.length === 0) {
    lines.push('Ranked READY routes: none');
  } else {
    lines.push('Ranked READY routes:');
    report.routes.ranked.forEach((route, index) => {
      lines.push(
        ` ${index + 1}. ${route.kind} ${route.id} chain ${route.chainId}: net $${(route.expectedPayoutUsd ?? 0).toFixed(2)} USD` +
          `${route.score === null ? '' : ` score ${route.score.toFixed(1)}`} — ${route.label}`,
      );
    });
  }
  lines.push('');
  lines.push('OPEN items (need money, a key or a contract change; nothing was done):');
  for (const item of report.openItems) {
    lines.push(` - ${item.id} [${item.needs}] ${item.capability}`);
    lines.push(`   cost: ${item.costUsd}`);
    lines.push(`   step: ${item.step}`);
    lines.push(`   owner: ${item.owner}; source: ${item.source}`);
  }
  lines.push('');
  lines.push('Alerts:');
  lines.push(formatMoneyAlerts(report.alerts));
  return lines.join('\n');
}
