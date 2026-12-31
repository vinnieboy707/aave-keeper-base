// PURPOSE: Small flash-loan spray measurement summary.
/**
 * Small flash-loan spray measurement summary.
 *
 * Takes raw `arb:scan --json` sample reports and produces one row per chain,
 * pair, direction and size with n, the read window in California and UTC time,
 * the blocks and RPC hosts read, the latest cost breakdown, the best and worst
 * net, and the gross gap needed to clear every cost. A FAILED route row is kept
 * as FAILED and never becomes zero.
 *
 * This module is pure. The CLI in scripts/arb-spray-measure.ts runs the
 * read-only scanner or reads saved JSON samples; it never signs or sends.
 */
import { dualTime } from './clock.js';

export interface ScannerNet {
  gapUsd: number;
  swapFeeUsd: number;
  flashFeeUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  slippageUsd: number;
  netUsd: number;
}

export interface ScannerRouteReport {
  status?: string;
  pair?: string;
  direction?: string;
  reason?: string;
  net?: Partial<ScannerNet>;
}

export interface ScannerChainReport {
  chain?: string;
  chainId?: number;
  pair?: string;
  block?: number | string;
  rpcHost?: string;
  readAtUtc?: string;
  readAtLosAngeles?: string;
  sizeUsd?: number;
  flashFeeBps?: number;
  routes?: ScannerRouteReport[];
}

export interface RouteMeasurement {
  chain: string;
  pair: string;
  direction: string;
  executable: boolean;
  sizeUsd: number;
  n: number;
  failed: number;
  blocks: string[];
  windowStartUtc: string;
  windowEndUtc: string;
  windowStartLosAngeles: string;
  windowEndLosAngeles: string;
  rpcHosts: string[];
  flashFeeBps: number[];
  bestNetUsd: number;
  worstNetUsd: number;
  latestNetUsd: number;
  latestGapUsd: number;
  latestSwapFeeUsd: number;
  latestFlashFeeUsd: number;
  latestGasUsd: number;
  latestL1FeeUsd: number;
  latestSlippageUsd: number;
  /** Gross gap needed to clear swap + flash + gas + L1 + slippage. */
  requiredGapUsd: number;
  /** How much the latest gross gap must improve to reach requiredGapUsd. */
  gapImprovementNeededUsd: number;
  requiredGapBps: number;
  clears: boolean;
}

export interface FailedMeasurementRow {
  chain: string;
  pair: string;
  direction: string;
  sizeUsd: number;
  reason: string;
}

export interface SprayMeasurementSummary {
  readOnly: true;
  source: string;
  generatedAtUtc: string;
  generatedAtLosAngeles: string;
  windowStartUtc: string;
  windowEndUtc: string;
  windowStartLosAngeles: string;
  windowEndLosAngeles: string;
  sampleFiles: number;
  routeRows: number;
  failedRows: FailedMeasurementRow[];
  routes: RouteMeasurement[];
  bestNetUsd: number;
  bestRoute: RouteMeasurement | null;
  sufficient: boolean;
  answer: string;
}

interface SampleRow {
  chain: string;
  pair: string;
  direction: string;
  sizeUsd: number;
  block: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  rpcHost: string;
  flashFeeBps: number | null;
  net: ScannerNet;
}

function finite(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} is missing or not finite; a failed or malformed read is never zero`);
  }
  return value;
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${name} is missing or empty; every measurement row needs its source`);
  }
  return value;
}

function isExecutableDirection(direction: string): boolean {
  const lower = direction.toLowerCase();
  if (lower.includes('slipstream') || lower.includes('pancake')) return false;
  return lower.includes('-exec') || lower.includes('uniswap-v3');
}

function compareUtc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function round(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** Validate and flatten the scanner reports into sample rows. Failed routes are counted, never zeroed. */
export function collectMeasurementRows(
  samples: readonly ScannerChainReport[],
): { rows: SampleRow[]; failedRows: FailedMeasurementRow[] } {
  const rows: SampleRow[] = [];
  const failedRows: FailedMeasurementRow[] = [];
  for (const report of samples) {
    if (!Array.isArray(report.routes) || report.routes.length === 0) {
      throw new Error(`sample for ${String(report.chain)} ${String(report.pair)} has no routes; FAILED read is not zero`);
    }
    const chain = text(report.chain, 'chain');
    const pair = text(report.pair, 'pair');
    const sizeUsd = finite(report.sizeUsd, `${chain} sizeUsd`);
    if (sizeUsd <= 0) throw new Error(`${chain} sizeUsd must be positive, got ${sizeUsd}`);
    const block = report.block === undefined ? '' : String(report.block);
    const readAtUtc = text(report.readAtUtc, `${chain} readAtUtc`);
    const readAtLosAngeles = text(report.readAtLosAngeles, `${chain} readAtLosAngeles`);
    const rpcHost = text(report.rpcHost, `${chain} rpcHost`);
    const flashFeeBps =
      typeof report.flashFeeBps === 'number' && Number.isFinite(report.flashFeeBps) ? report.flashFeeBps : null;
    for (const route of report.routes) {
      const direction = text(route.direction, `${chain} route direction`);
      if (route.status === 'FAILED') {
        failedRows.push({
          chain,
          pair,
          direction,
          sizeUsd,
          reason: typeof route.reason === 'string' && route.reason.trim() !== '' ? route.reason : 'FAILED with no reason',
        });
        continue;
      }
      if (route.net === undefined) {
        throw new Error(`${chain} ${direction} has no net cost breakdown; FAILED read is not zero`);
      }
      rows.push({
        chain,
        pair,
        direction,
        sizeUsd,
        block,
        readAtUtc,
        readAtLosAngeles,
        rpcHost,
        flashFeeBps,
        net: {
          gapUsd: finite(route.net.gapUsd, `${chain} ${direction} gapUsd`),
          swapFeeUsd: finite(route.net.swapFeeUsd, `${chain} ${direction} swapFeeUsd`),
          flashFeeUsd: finite(route.net.flashFeeUsd, `${chain} ${direction} flashFeeUsd`),
          gasUsd: finite(route.net.gasUsd, `${chain} ${direction} gasUsd`),
          l1FeeUsd: finite(route.net.l1FeeUsd, `${chain} ${direction} l1FeeUsd`),
          slippageUsd: finite(route.net.slippageUsd, `${chain} ${direction} slippageUsd`),
          netUsd: finite(route.net.netUsd, `${chain} ${direction} netUsd`),
        },
      });
    }
  }
  if (rows.length === 0) throw new Error('no OK route rows in the samples; FAILED reads are not zero');
  return { rows, failedRows };
}

/** Summarise scan samples: n, window, blocks, source, costs, best/worst net and break-even gap. */
export function summarizeSprayMeasurements(
  samples: readonly ScannerChainReport[],
  meta: { sampleFiles?: number; source?: string; generatedAtMs?: number } = {},
): SprayMeasurementSummary {
  const { rows, failedRows } = collectMeasurementRows(samples);
  const groups = new Map<string, SampleRow[]>();
  for (const row of rows) {
    const key = `${row.sizeUsd}|${row.chain}|${row.pair}|${row.direction}`;
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [row]);
    else list.push(row);
  }
  const routes: RouteMeasurement[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => compareUtc(a.readAtUtc, b.readAtUtc));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (first === undefined || last === undefined) continue;
    const nets = sorted.map((r) => r.net.netUsd);
    const latest = last.net;
    const requiredGapUsd = round(
      latest.swapFeeUsd + latest.flashFeeUsd + latest.gasUsd + latest.l1FeeUsd + latest.slippageUsd,
    );
    const gapImprovementNeededUsd = round(requiredGapUsd - latest.gapUsd);
    const requiredGapBps = round((requiredGapUsd / first.sizeUsd) * 10_000);
    const bestNetUsd = Math.max(...nets);
    const worstNetUsd = Math.min(...nets);
    const failed = failedRows.filter(
      (f) =>
        f.sizeUsd === first.sizeUsd && f.chain === first.chain && f.pair === first.pair && f.direction === first.direction,
    ).length;
    routes.push({
      chain: first.chain,
      pair: first.pair,
      direction: first.direction,
      executable: isExecutableDirection(first.direction),
      sizeUsd: first.sizeUsd,
      n: sorted.length,
      failed,
      blocks: [...new Set(sorted.map((r) => r.block).filter((b) => b !== ''))],
      windowStartUtc: first.readAtUtc,
      windowEndUtc: last.readAtUtc,
      windowStartLosAngeles: first.readAtLosAngeles,
      windowEndLosAngeles: last.readAtLosAngeles,
      rpcHosts: [...new Set(sorted.map((r) => r.rpcHost))],
      flashFeeBps: [...new Set(sorted.map((r) => r.flashFeeBps).filter((b) => b !== null))].map((b) => b as number),
      bestNetUsd: round(bestNetUsd),
      worstNetUsd: round(worstNetUsd),
      latestNetUsd: round(latest.netUsd),
      latestGapUsd: round(latest.gapUsd),
      latestSwapFeeUsd: round(latest.swapFeeUsd),
      latestFlashFeeUsd: round(latest.flashFeeUsd),
      latestGasUsd: round(latest.gasUsd),
      latestL1FeeUsd: round(latest.l1FeeUsd),
      latestSlippageUsd: round(latest.slippageUsd),
      requiredGapUsd,
      gapImprovementNeededUsd,
      requiredGapBps,
      clears: bestNetUsd > 0,
    });
  }
  routes.sort((a, b) => b.bestNetUsd - a.bestNetUsd || a.sizeUsd - b.sizeUsd || a.chain.localeCompare(b.chain));
  const windowStartUtc = routes.map((r) => r.windowStartUtc).sort(compareUtc)[0] ?? '';
  const windowEndUtc = routes.map((r) => r.windowEndUtc).sort(compareUtc).slice(-1)[0] ?? '';
  const firstRow = rows[0];
  if (firstRow === undefined) throw new Error('no route rows');
  const sortedRows = [...rows].sort((a, b) => compareUtc(a.readAtUtc, b.readAtUtc));
  const earliest = sortedRows[0];
  const latestRow = sortedRows[sortedRows.length - 1];
  if (earliest === undefined || latestRow === undefined) throw new Error('no route rows');
  const best = routes[0] ?? null;
  const bestNetUsd = best === null ? -Infinity : best.bestNetUsd;
  const sufficient = bestNetUsd > 0;
  const generatedAtMs = meta.generatedAtMs ?? Date.now();
  const generated = dualTime(generatedAtMs);
  const bestLabel = best === null ? 'no route' : `${best.chain} ${best.direction} $${best.sizeUsd}`;
  const answer = sufficient
    ? `YES: best net $${bestNetUsd.toFixed(8)} above zero on ${bestLabel}; n=${best?.n ?? 0}`
    : `NO: not enough arbitrage to keep the fire lit; best net $${bestNetUsd.toFixed(8)} is zero or below on ${bestLabel}; n=${best?.n ?? 0}`;
  return {
    readOnly: true,
    source:
      meta.source ??
      'arb:scan --chain all --size-usd 100 and 1000 (quote and --executable modes); read-only public RPC; see route rpcHosts and blocks',
    generatedAtUtc: generated.utc,
    generatedAtLosAngeles: generated.losAngeles,
    windowStartUtc,
    windowEndUtc,
    windowStartLosAngeles: earliest.readAtLosAngeles,
    windowEndLosAngeles: latestRow.readAtLosAngeles,
    sampleFiles: meta.sampleFiles ?? samples.length,
    routeRows: rows.length,
    failedRows,
    routes,
    bestNetUsd: round(Number.isFinite(bestNetUsd) ? bestNetUsd : 0),
    bestRoute: best,
    sufficient,
    answer,
  };
}

export function formatSprayMeasurement(summary: SprayMeasurementSummary): string[] {
  const lines = [
    '--- small flash-loan spray measurement (read-only) ---',
    `read ${summary.generatedAtLosAngeles} (${summary.generatedAtUtc}) · window ${summary.windowStartLosAngeles} to ${summary.windowEndLosAngeles} (${summary.windowStartUtc} to ${summary.windowEndUtc})`,
    `source: ${summary.source} · sample files ${summary.sampleFiles} · route rows ${summary.routeRows} · failed rows ${summary.failedRows.length}`,
  ];
  for (const row of summary.routes) {
    lines.push(
      `${row.chain} ${row.direction} size $${row.sizeUsd} (${row.executable ? 'executable' : 'quote-only'}) n=${row.n} failed=${row.failed} blocks ${row.blocks.join(',')} window ${row.windowStartLosAngeles}..${row.windowEndLosAngeles} (${row.windowStartUtc}..${row.windowEndUtc})`,
      `  gap $${row.latestGapUsd.toFixed(8)} - swap $${row.latestSwapFeeUsd.toFixed(8)} - flash $${row.latestFlashFeeUsd.toFixed(8)} - gas $${row.latestGasUsd.toFixed(8)} - L1 $${row.latestL1FeeUsd.toFixed(8)} - slip $${row.latestSlippageUsd.toFixed(8)} = net $${row.latestNetUsd.toFixed(8)} | best $${row.bestNetUsd.toFixed(8)} worst $${row.worstNetUsd.toFixed(8)} | required gap $${row.requiredGapUsd.toFixed(8)} (${row.requiredGapBps.toFixed(2)} bps), gap must improve $${row.gapImprovementNeededUsd.toFixed(8)} | ${row.clears ? 'CLEARS' : 'DOES NOT CLEAR'}`,
    );
  }
  for (const failed of summary.failedRows) {
    lines.push(`FAILED ${failed.chain} ${failed.pair} ${failed.direction} size $${failed.sizeUsd}: ${failed.reason}`);
  }
  lines.push(`BEST net $${summary.bestNetUsd.toFixed(8)} · ${summary.answer}`);
  return lines;
}
