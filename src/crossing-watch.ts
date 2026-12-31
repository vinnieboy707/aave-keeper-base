// PURPOSE: Crossing watch for the 25 partly-liquidated Aave V3 Ethereum accounts in the.
/**
 * Crossing watch for the 25 partly-liquidated Aave V3 Ethereum accounts in the
 * m286 reliquidation focus list.
 *
 * Pure rules plus the hourly sample file writer: 30-day hourly-window fall
 * rate, the short list of accounts with a measured fall of 0.005 or more in
 * one hour, the NEAR LINE flag (health below 1.02, only with two agreeing
 * reads), the stdout alert line, the markdown report and the recorded hourly
 * history file. No network, no signing, no send, no key.
 *
 * Rules:
 *   - A 1-hour window is two consecutive recorded hourly health samples whose
 *     timestamps are 55 to 65 minutes apart. A sample with a missing or failed
 *     health read is never zero: it breaks every window that touches it.
 *   - A window "fell" when start health minus end health is 0.005 or more
 *     (1e-12 tolerance for IEEE-754 rounding of health values).
 *   - Rate = windows with a fall / windows counted x 100. When no valid window
 *     was counted the rate is NO DATA with a null percentage, never 0 percent.
 *   - NEAR LINE means verified health below 1.02. It needs two reads that
 *     agree within 0.001 on health (the m286 rule); a disagreeing or failed
 *     pair is UNVERIFIED or FAILED and never emits an alert line. The reads
 *     are never averaged.
 *   - One-send bonus = 5% x 50% close factor x debt = 2.5% of debt
 *     (src/reliquidation-focus.ts); nominal 5% of full debt is shown beside it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { formatLosAngelesTime } from './health-exact.js';
import {
  expectedBonusUsd,
  HF_DISAGREE_LIMIT,
  nominalBonusUsd,
  verifyHealthReads,
  type HealthRead,
} from './reliquidation-focus.js';

export const NEAR_LINE_HEALTH = 1.02;
export const FALL_THRESHOLD = 0.005;
export const FALL_EPSILON = 1e-12;
export const WINDOW_MS = 3_600_000;
export const WINDOW_TOLERANCE_MS = 5 * 60_000;
export const HISTORY_DAYS = 30;
export const HISTORY_WINDOWS = 720;
export const HOURLY_HISTORY_METHOD = 'Multicall3 aggregate3 of 25 getUserAccountData calls per hourly block, viem decode';
/** Health factors above this mean near-zero debt (Aave returns 2^256-1); not a usable sample. */
export const MAX_PLAUSIBLE_HEALTH = 100;

/** One recorded health sample. A null healthFactor is a failed or unusable read, never zero. */
export interface HistorySample {
  block: number | null;
  timestampMs: number;
  healthFactor: number | null;
  note?: string;
}

/** One account's recorded hourly health history. */
export interface HistoryAccountFile {
  rank: number;
  address: string;
  samples: HistorySample[];
}

/** The recorded 30-day hourly history written by the crossing watch runner. */
export interface HistoryFile {
  headBlock: number;
  headBlockHash: string;
  headBlockTimeUtc: string;
  readTimeUtc: string;
  readTimeLa: string;
  windowStartUtc: string;
  windowEndUtc: string;
  windowStartLa: string;
  windowEndLa: string;
  focusBlock: number;
  focusReadTimeLa: string;
  focusRows: number;
  unusableSamples: number;
  failures: string[];
  accounts: HistoryAccountFile[];
}

/** The JSON body of the recorded hourly sample file. */
function historySamplesJson(file: HistoryFile, archiveHosts: readonly string[]): Record<string, unknown> {
  return {
    schema: 'crossing-history/v1',
    readOnly: true,
    source: 'm293 crossing:watch hourly health history on Ethereum mainnet (Aave V3 Pool getUserAccountData)',
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    method: HOURLY_HISTORY_METHOD,
    archiveHosts: [...archiveHosts],
    headBlock: file.headBlock,
    headBlockHash: file.headBlockHash,
    headBlockTimeUtc: file.headBlockTimeUtc,
    readTimeUtc: file.readTimeUtc,
    readTimeLa: file.readTimeLa,
    window: {
      days: HISTORY_DAYS,
      hours: HISTORY_WINDOWS,
      stepSeconds: 3600,
      startUtc: file.windowStartUtc,
      endUtc: file.windowEndUtc,
      startLa: file.windowStartLa,
      endLa: file.windowEndLa,
      sampleShape: '[block|null, blockTimestampMs, healthFactor|null]',
    },
    focusBlock: file.focusBlock,
    focusReadTimeLa: file.focusReadTimeLa,
    focusRows: file.focusRows,
    unusableSamples: file.unusableSamples,
    failures: file.failures,
    accounts: file.accounts.map((account) => ({
      rank: account.rank,
      address: account.address,
      samples: account.samples.map((sample) => [sample.block, sample.timestampMs, sample.healthFactor]),
    })),
  };
}

/**
 * Write the recorded hourly samples to a JSON file. The write is never silent:
 * a failure throws an Error naming the file and the cause, so the runner stops
 * with exit 1 and prints "crossing watch FAILED: ...".
 */
export function writeHourlySamplesFile(filePath: string, file: HistoryFile, archiveHosts: readonly string[]): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, `${JSON.stringify(historySamplesJson(file, archiveHosts))}\n`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`hourly sample file write FAILED for ${filePath}: ${reason}`);
  }
}

/** One fresh hourly read for every focus account at one pinned block. */
export interface HourlySampleInput {
  block: number;
  blockHash: string;
  timestampMs: number;
  readTimeMs: number;
  /** Health factor keyed by account address (any case); null is a failed or unusable read, never zero. */
  healthByAddress: ReadonlyMap<string, number | null>;
}

/** Result of one hourly append: the updated file and whether a new sample was added. */
export interface AppendHourlyResult {
  file: HistoryFile;
  /** True when one new sample per account was added; false when the same block and timestamp were already recorded. */
  appended: boolean;
  message: string;
}

/**
 * Append one hourly sample per account to a recorded history file. The file
 * only grows: every prior sample stays in order and exactly one sample is
 * added per account per run. A repeat of the last block and timestamp with
 * identical health values is a no-op (appended false, no duplicate). Any other
 * duplicate, an older timestamp, a missing account, an unusable health value
 * or changed health at the same block throws, so no sample is duplicated or
 * clobbered and a failed read stays null, never zero.
 */
export function appendHourlySample(file: HistoryFile, sample: HourlySampleInput): AppendHourlyResult {
  if (!Number.isInteger(sample.block) || sample.block < 0) {
    throw new Error(`hourly append FAILED: block ${String(sample.block)} is not a valid block number`);
  }
  if (typeof sample.blockHash !== 'string' || !/^0x[0-9a-fA-F]+$/.test(sample.blockHash)) {
    throw new Error(`hourly append FAILED: block ${sample.block} has no block hash`);
  }
  if (!Number.isFinite(sample.timestampMs)) {
    throw new Error(`hourly append FAILED: block ${sample.block} has no valid timestamp`);
  }
  if (!Number.isFinite(sample.readTimeMs)) {
    throw new Error(`hourly append FAILED: block ${sample.block} has no valid read time`);
  }
  if (file.accounts.length === 0) {
    throw new Error('hourly append FAILED: history file has no accounts');
  }
  const fresh = new Map<string, number | null>();
  for (const [address, healthFactor] of sample.healthByAddress) {
    if (healthFactor !== null && !isUsableHealth(healthFactor)) {
      throw new Error(`hourly append FAILED: health ${String(healthFactor)} for ${address} at block ${sample.block} is not usable`);
    }
    fresh.set(address.toLowerCase(), healthFactor);
  }
  for (const account of file.accounts) {
    if (!fresh.has(account.address.toLowerCase())) {
      throw new Error(`hourly append FAILED: no read for history account ${account.address} at block ${sample.block}`);
    }
  }

  const lastSamples = file.accounts.map((account) => account.samples[account.samples.length - 1]);
  const isRepeat = lastSamples.every(
    (last) => last !== undefined && last.block === sample.block && last.timestampMs === sample.timestampMs,
  );
  if (isRepeat) {
    for (const account of file.accounts) {
      const last = account.samples[account.samples.length - 1];
      const freshHealth = fresh.get(account.address.toLowerCase()) ?? null;
      if (last === undefined || last.healthFactor !== freshHealth) {
        throw new Error(
          `hourly append FAILED: block ${sample.block} is already recorded with different health for ${account.address}; refusing to clobber`,
        );
      }
    }
    return {
      file,
      appended: false,
      message: `block ${sample.block} at ${new Date(sample.timestampMs).toISOString()} is already recorded; no duplicate sample added`,
    };
  }

  let latestMs = Number.NEGATIVE_INFINITY;
  for (const account of file.accounts) {
    const last = account.samples[account.samples.length - 1];
    if (last !== undefined && last.timestampMs > latestMs) latestMs = last.timestampMs;
    if (account.samples.some((existing) => existing.block === sample.block)) {
      throw new Error(`hourly append FAILED: block ${sample.block} is already recorded for ${account.address}; refusing duplicate`);
    }
  }
  if (sample.timestampMs <= latestMs) {
    throw new Error(
      `hourly append FAILED: sample block ${sample.block} at ${new Date(sample.timestampMs).toISOString()} is not after the last recorded sample at ${new Date(latestMs).toISOString()}; refusing to duplicate or clobber`,
    );
  }

  const accounts: HistoryAccountFile[] = file.accounts.map((account) => {
    const healthFactor = fresh.get(account.address.toLowerCase());
    if (healthFactor === undefined) {
      throw new Error(`hourly append FAILED: no read for history account ${account.address} at block ${sample.block}`);
    }
    return {
      rank: account.rank,
      address: account.address,
      samples: [...account.samples, { block: sample.block, timestampMs: sample.timestampMs, healthFactor }],
    };
  });
  const addedUnusable = accounts.reduce((sum, account) => {
    const added = account.samples[account.samples.length - 1];
    return sum + (added !== undefined && added.healthFactor === null ? 1 : 0);
  }, 0);
  const sampleTimeUtc = new Date(sample.timestampMs).toISOString();
  const readTimeUtc = new Date(sample.readTimeMs).toISOString();
  const updated: HistoryFile = {
    headBlock: sample.block,
    headBlockHash: sample.blockHash,
    headBlockTimeUtc: sampleTimeUtc,
    readTimeUtc,
    readTimeLa: formatLosAngelesTime(sample.readTimeMs),
    windowStartUtc: file.windowStartUtc,
    windowEndUtc: sampleTimeUtc,
    windowStartLa: file.windowStartLa,
    windowEndLa: formatLosAngelesTime(sample.timestampMs),
    focusBlock: file.focusBlock,
    focusReadTimeLa: file.focusReadTimeLa,
    focusRows: file.focusRows,
    unusableSamples: file.unusableSamples + addedUnusable,
    failures: [...file.failures],
    accounts,
  };
  const perAccount = accounts[0]?.samples.length ?? 0;
  return {
    file: updated,
    appended: true,
    message: `appended block ${sample.block} (${sample.blockHash}) at ${sampleTimeUtc}; one sample per account, ${perAccount} samples per account now, ${updated.unusableSamples} without usable health`,
  };
}

export interface CrossingWindow {
  startMs: number;
  endMs: number;
  gapMs: number;
  startHealth: number;
  endHealth: number;
  fall: number;
  fell: boolean;
}

export type RateStatus = 'OK' | 'NO DATA';

export interface CrossingRate {
  status: RateStatus;
  windowsCounted: number;
  fallWindows: number;
  /** Percentage of counted windows with a fall of 0.005 or more; null when NO DATA. */
  ratePct: number | null;
  /** Largest start health minus end health over the counted windows; null when NO DATA. */
  biggestFall: number | null;
  reason: string | null;
  expectedWindows: number;
  samples: number;
  validSamples: number;
  startMs: number | null;
  endMs: number | null;
}

export interface RateOptions {
  expectedWindows?: number;
  toleranceMs?: number;
}

/** A health value counts only when it is finite, positive and plausibly near a liquidation line. */
export function isUsableHealth(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_PLAUSIBLE_HEALTH;
}

/**
 * Count 1-hour windows: consecutive samples in time order, both with usable
 * health, whose gap is within WINDOW_MS +/- toleranceMs. A fall is counted when
 * the health drop is 0.005 or more.
 */
export function countHourlyWindows(
  samples: readonly HistorySample[],
  toleranceMs: number = WINDOW_TOLERANCE_MS,
): CrossingWindow[] {
  const ordered = [...samples].sort((left, right) => left.timestampMs - right.timestampMs);
  const windows: CrossingWindow[] = [];
  for (let index = 0; index + 1 < ordered.length; index += 1) {
    const start = ordered[index];
    const end = ordered[index + 1];
    if (start === undefined || end === undefined) continue;
    if (!isUsableHealth(start.healthFactor) || !isUsableHealth(end.healthFactor)) continue;
    const gapMs = end.timestampMs - start.timestampMs;
    if (Math.abs(gapMs - WINDOW_MS) > toleranceMs) continue;
    const fall = start.healthFactor - end.healthFactor;
    windows.push({
      startMs: start.timestampMs,
      endMs: end.timestampMs,
      gapMs,
      startHealth: start.healthFactor,
      endHealth: end.healthFactor,
      fall,
      fell: fall >= FALL_THRESHOLD - FALL_EPSILON,
    });
  }
  return windows;
}

/**
 * 30-day crossing rate for one account. With zero valid windows the rate is
 * NO DATA (ratePct null), never zero percent; zero percent is only reported
 * when windows were counted and none of them fell by 0.005 or more.
 */
export function crossingRate(samples: readonly HistorySample[], options: RateOptions = {}): CrossingRate {
  const expectedWindows = options.expectedWindows ?? HISTORY_WINDOWS;
  const ordered = [...samples].sort((left, right) => left.timestampMs - right.timestampMs);
  const validSamples = ordered.filter((sample) => isUsableHealth(sample.healthFactor)).length;
  const startMs = ordered[0]?.timestampMs ?? null;
  const endMs = ordered[ordered.length - 1]?.timestampMs ?? null;
  const windows = countHourlyWindows(ordered, options.toleranceMs ?? WINDOW_TOLERANCE_MS);
  if (windows.length === 0) {
    const reason =
      ordered.length === 0
        ? 'no recorded history samples for this account'
        : validSamples < 2
          ? `only ${validSamples} valid health sample(s) in the 30-day history`
          : 'no recorded 1-hour window has two valid health samples 55-65 minutes apart';
    return {
      status: 'NO DATA',
      windowsCounted: 0,
      fallWindows: 0,
      ratePct: null,
      biggestFall: null,
      reason,
      expectedWindows,
      samples: ordered.length,
      validSamples,
      startMs,
      endMs,
    };
  }
  const fallWindows = windows.filter((window) => window.fell).length;
  const biggestFall = windows.reduce((highest, window) => Math.max(highest, window.fall), Number.NEGATIVE_INFINITY);
  return {
    status: 'OK',
    windowsCounted: windows.length,
    fallWindows,
    ratePct: (fallWindows / windows.length) * 100,
    biggestFall,
    reason: null,
    expectedWindows,
    samples: ordered.length,
    validSamples,
    startMs,
    endMs,
  };
}

const usdFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmtUsd(value: number | null): string {
  return value === null ? 'n/a' : `$${usdFormat.format(value)}`;
}

function fmtHealth(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(6);
}

function fmtRate(value: number | null): string {
  return value === null ? 'NO DATA' : `${value.toFixed(2)}%`;
}

function fmtFall(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(6);
}

function readText(read: HealthRead | null): string {
  if (read === null) return 'no read';
  if (read.healthFactor === null) return `FAILED (${read.error ?? 'no figure'})`;
  return read.healthFactor.toFixed(6);
}

/**
 * The stdout alert line for a NEAR LINE account, or null.
 * Returns a line only when two reads agree within 0.001 and the verified health
 * (read A's value, never an average) is below 1.02. A failed or disagreeing
 * pair never produces a line.
 */
export function nearLineAlert(address: string, readA: HealthRead | null, readB: HealthRead | null): string | null {
  const verification = verifyHealthReads(readA, readB);
  if (verification.status !== 'VERIFIED' || verification.healthFactor === null || verification.debtUsd === null) return null;
  if (!(verification.healthFactor < NEAR_LINE_HEALTH)) return null;
  const bonus = expectedBonusUsd(verification.debtUsd);
  return `NEAR LINE ${address.toLowerCase()} health ${verification.healthFactor.toFixed(6)} debt ${fmtUsd(verification.debtUsd)} bonus ${fmtUsd(bonus)} (one send)`;
}

export interface WatchAccountInput {
  rank: number;
  address: string;
  history: readonly HistorySample[];
  readA: HealthRead | null;
  readB: HealthRead | null;
}

export interface CrossingWatchRow {
  rank: number;
  address: string;
  rateStatus: RateStatus;
  windowsCounted: number;
  fallWindows: number;
  ratePct: number | null;
  biggestFall: number | null;
  rateReason: string | null;
  historySamples: number;
  validHistorySamples: number;
  historyStartMs: number | null;
  historyEndMs: number | null;
  status: 'VERIFIED' | 'UNVERIFIED' | 'FAILED';
  disagreement: number | null;
  /** Fresh verified debt USD; null when the current reads are not VERIFIED (never zero). */
  debtUsd: number | null;
  /** Fresh verified health (read A's value); null when not VERIFIED. */
  healthNow: number | null;
  /** Expected one-send 5% bonus (2.5% of debt) when VERIFIED; null otherwise. */
  expectedBonusUsd: number | null;
  /** Nominal 5% of full debt when VERIFIED; null otherwise. */
  nominalBonusUsd: number | null;
  nearLine: boolean;
  /** The exact stdout line; non-null exactly when nearLine is true. */
  alert: string | null;
  shortList: boolean;
  readA: HealthRead | null;
  readB: HealthRead | null;
}

export interface CrossingWatchCounts {
  accounts: number;
  withData: number;
  noData: number;
  shortList: number;
  nearLine: number;
  verified: number;
  notVerified: number;
}

export interface CrossingWatchResult {
  rows: CrossingWatchRow[];
  /** Accounts with at least one measured 1-hour fall of 0.005 or more, biggest first. */
  shortList: CrossingWatchRow[];
  /** NEAR LINE accounts in rank order (all VERIFIED, health below 1.02). */
  nearLine: CrossingWatchRow[];
  counts: CrossingWatchCounts;
  totalWindowsCounted: number;
  totalFallWindows: number;
}

/**
 * Build the crossing watch from recorded 30-day history and two current reads
 * per account. Short list = measured fall of 0.005 or more in at least one
 * recorded hour. NEAR LINE = two agreeing reads with health below 1.02.
 */
export function buildCrossingWatch(accounts: readonly WatchAccountInput[]): CrossingWatchResult {
  const rows: CrossingWatchRow[] = accounts.map((account) => {
    const rate = crossingRate(account.history);
    const verification = verifyHealthReads(account.readA, account.readB);
    const verified = verification.status === 'VERIFIED' && verification.healthFactor !== null && verification.debtUsd !== null;
    const healthNow = verified ? verification.healthFactor : null;
    const debtUsd = verified ? verification.debtUsd : null;
    const nearLine = verified && healthNow !== null && healthNow < NEAR_LINE_HEALTH;
    const alert = nearLine ? nearLineAlert(account.address, account.readA, account.readB) : null;
    return {
      rank: account.rank,
      address: account.address,
      rateStatus: rate.status,
      windowsCounted: rate.windowsCounted,
      fallWindows: rate.fallWindows,
      ratePct: rate.ratePct,
      biggestFall: rate.biggestFall,
      rateReason: rate.reason,
      historySamples: rate.samples,
      validHistorySamples: rate.validSamples,
      historyStartMs: rate.startMs,
      historyEndMs: rate.endMs,
      status: verification.status,
      disagreement: verification.disagreement,
      debtUsd,
      healthNow,
      expectedBonusUsd: verified && debtUsd !== null ? expectedBonusUsd(debtUsd) : null,
      nominalBonusUsd: verified && debtUsd !== null ? nominalBonusUsd(debtUsd) : null,
      nearLine,
      alert,
      shortList: rate.status === 'OK' && rate.fallWindows >= 1,
      readA: account.readA,
      readB: account.readB,
    };
  });

  const shortList = rows
    .filter((row) => row.shortList)
    .sort(
      (left, right) =>
        right.fallWindows - left.fallWindows ||
        (right.biggestFall ?? Number.NEGATIVE_INFINITY) - (left.biggestFall ?? Number.NEGATIVE_INFINITY) ||
        left.rank - right.rank,
    );
  const nearLine = rows.filter((row) => row.nearLine);
  const withData = rows.filter((row) => row.rateStatus === 'OK').length;
  const verifiedCount = rows.filter((row) => row.status === 'VERIFIED').length;
  return {
    rows,
    shortList,
    nearLine,
    counts: {
      accounts: rows.length,
      withData,
      noData: rows.length - withData,
      shortList: shortList.length,
      nearLine: nearLine.length,
      verified: verifiedCount,
      notVerified: rows.length - verifiedCount,
    },
    totalWindowsCounted: rows.reduce((sum, row) => sum + row.windowsCounted, 0),
    totalFallWindows: rows.reduce((sum, row) => sum + row.fallWindows, 0),
  };
}

export interface CrossingMethodInfo {
  host: string;
  method: string;
  call: string;
}

export interface CrossingWatchReport {
  title: string;
  focusDoc: string;
  focusBlock: number;
  focusReadTimeLa: string;
  focusRows: number;
  headBlock: number;
  headBlockHash: string;
  headBlockTimeLa: string;
  headBlockTimeUtc: string;
  headBlockHost: string;
  readTimeLa: string;
  readTimeUtc: string;
  historyStartUtc: string;
  historyEndUtc: string;
  historyStartLa: string;
  historyEndLa: string;
  historyHours: number;
  historyHosts: string[];
  historyMethod: string;
  historyDataFile: string;
  historySamplesExpected: number;
  historySamplesRecorded: number;
  historySamplesValid: number;
  historyUnusableSamples: number;
  historyFailures: string[];
  methodA: CrossingMethodInfo;
  methodB: CrossingMethodInfo;
  failures: string[];
  result: CrossingWatchResult;
}

/** Render the crossing rate report markdown; deterministic for a given result. */
export function renderCrossingRateMarkdown(report: CrossingWatchReport): string {
  const { result } = report;
  const lines: string[] = [];
  lines.push(`# ${report.title}`, '');
  lines.push(
    `Read-only: no signing, no send, no key, no Supabase writes. Follows \`${report.focusDoc}\` (m286); the focus list is its ${report.focusRows} rows at block ${report.focusBlock} (${report.focusReadTimeLa}).`,
    '',
  );

  lines.push('## Read facts', '');
  lines.push('| Item | Value | Source and time |', '| --- | --- | --- |');
  lines.push(
    `| Head block | ${report.headBlock} (\`${report.headBlockHash}\`) | \`${report.headBlockHost}\`; block time ${report.headBlockTimeLa} (${report.headBlockTimeUtc}) |`,
  );
  lines.push(`| Read time (California) | ${report.readTimeLa} | ${report.readTimeUtc} |`);
  lines.push(
    `| History window (last 30 days) | ${report.historyStartUtc} to ${report.historyEndUtc} (${report.historyStartLa} to ${report.historyEndLa}) | ${report.historyHours} hourly windows (${report.historyHours + 1} samples per account, ${report.historySamplesExpected} samples expected in total) |`,
  );
  lines.push(
    `| History method | ${report.historyMethod} | archive hosts ${report.historyHosts.map((host) => `\`${host}\``).join(', ')} |`,
  );
  lines.push(
    `| History samples recorded | ${report.historySamplesRecorded} of ${report.historySamplesExpected} (${report.historySamplesValid} usable, ${report.historyUnusableSamples} without usable health) | \`${report.historyDataFile}\` |`,
  );
  lines.push(`| History read failures | ${report.historyFailures.length === 0 ? 'none' : report.historyFailures.join('; ')} | failed samples stay null and break their windows |`);
  lines.push(`| First current read (method A) | ${report.methodA.method} | \`${report.methodA.host}\`, ${report.methodA.call}, at block ${report.headBlock} |`);
  lines.push(`| Second current read (method B) | ${report.methodB.method} | \`${report.methodB.host}\`, ${report.methodB.call}, at block ${report.headBlock} |`);
  lines.push('');
  lines.push('| Rule | Value |', '| --- | --- |');
  lines.push(`| NEAR LINE threshold | health below ${NEAR_LINE_HEALTH.toFixed(2)}, only with two agreeing reads |`);
  lines.push(`| Agree limit between the two reads | ${HF_DISAGREE_LIMIT} in health; a larger gap is UNVERIFIED, never averaged, never alerted |`);
  lines.push(`| Fall threshold | ${FALL_THRESHOLD} health points within one 1-hour window (1e-12 rounding tolerance) |`);
  lines.push(`| 1-hour window | two consecutive hourly samples whose timestamps are 55 to 65 minutes apart, both with usable health |`);
  lines.push('| Rate | windows with a fall of 0.005 or more / windows counted x 100; no window counted is NO DATA, never 0 percent |');
  lines.push('| One-send bonus | 5% liquidation bonus x 50% close factor x debt = 2.5% of debt (`src/liquidation-math.ts`); nominal 5% of full debt is shown beside it |');
  lines.push('');

  lines.push(`## 30-day crossing rate, all ${result.counts.accounts} focus accounts`, '');
  lines.push(
    '| Rank | Address | Windows counted | Windows with fall >= 0.005 | Rate | Biggest fall in one hour | Samples valid / recorded | Status |',
    '| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |',
  );
  for (const row of result.rows) {
    const statusText = row.rateStatus === 'OK' ? `OK (${row.windowsCounted} of ${HISTORY_WINDOWS} hourly windows)` : `NO DATA: ${row.rateReason ?? 'no valid windows'}`;
    lines.push(
      `| ${row.rank} | \`${row.address}\` | ${row.windowsCounted} | ${row.fallWindows} | ${fmtRate(row.ratePct)} | ${fmtFall(row.biggestFall)} | ${row.validHistorySamples} / ${row.historySamples} | ${statusText} |`,
    );
  }
  lines.push('');

  lines.push('## Short list: measured fall of 0.005 or more in one hour', '');
  if (result.shortList.length === 0) {
    lines.push('No focus account has a recorded 1-hour fall of 0.005 or more in the last 30 days. The short list is empty.', '');
  } else {
    lines.push(
      `**${result.shortList.length} of ${result.counts.accounts}** focus accounts have at least one recorded 1-hour fall of 0.005 or more in the last 30 days. Debt, health now and bonus come from the fresh verified reads at block ${report.headBlock}.`,
      '',
    );
    lines.push(
      '| Rank | Address | Windows with fall >= 0.005 (of counted) | Biggest fall in one hour | Debt USD | Health now | Expected 5% bonus USD (one send) | Nominal 5% of full debt USD |',
      '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const row of result.shortList) {
      lines.push(
        `| ${row.rank} | \`${row.address}\` | ${row.fallWindows} (of ${row.windowsCounted}) | ${fmtFall(row.biggestFall)} | ${fmtUsd(row.debtUsd)} | ${fmtHealth(row.healthNow)} | ${fmtUsd(row.expectedBonusUsd)} | ${fmtUsd(row.nominalBonusUsd)} |`,
      );
    }
    lines.push('');
    const first = result.shortList[0];
    if (first !== undefined) {
      lines.push(
        `**Most frequent faller:** rank ${first.rank} \`${first.address}\` fell by 0.005 or more in ${first.fallWindows} of ${first.windowsCounted} counted hours (rate ${fmtRate(first.ratePct)}), biggest 1-hour fall ${fmtFall(first.biggestFall)}.`,
        '',
      );
    }
  }

  lines.push('## NEAR LINE alerts', '');
  const nonVerified = result.rows.filter((row) => row.status !== 'VERIFIED');
  if (result.nearLine.length === 0) {
    lines.push(`No NEAR LINE alert: no verified focus account has health below ${NEAR_LINE_HEALTH.toFixed(2)}.`, '');
  } else {
    lines.push(
      `${result.nearLine.length} focus account(s) are NEAR LINE (two agreeing reads, health below ${NEAR_LINE_HEALTH.toFixed(2)}). Each line below is the exact stdout line emitted by \`npm run crossing:watch\`; no line is emitted for an account without two agreeing reads.`,
      '',
    );
    lines.push('```text');
    for (const row of result.nearLine) {
      if (row.alert !== null) lines.push(row.alert);
    }
    lines.push('```', '');
  }
  if (nonVerified.length > 0) {
    lines.push(
      `Not alerted because the two reads do not agree (limit ${HF_DISAGREE_LIMIT}): ${nonVerified.map((row) => `rank ${row.rank} \`${row.address}\` ${row.status} (A ${readText(row.readA)} / B ${readText(row.readB)}, gap ${row.disagreement === null ? 'n/a' : row.disagreement.toFixed(6)})`).join('; ')}. These rows are not scored as NEAR LINE and carry no debt, health or bonus figure.`,
      '',
    );
  }

  lines.push('## Counts', '');
  lines.push('| Item | Value |', '| --- | ---: |');
  lines.push(`| Focus accounts | ${result.counts.accounts} |`);
  lines.push(`| Accounts with a measured rate (OK) | ${result.counts.withData} |`);
  lines.push(`| Accounts with NO DATA | ${result.counts.noData} |`);
  lines.push(`| Short list accounts (fall >= 0.005 in one hour) | ${result.counts.shortList} |`);
  lines.push(`| NEAR LINE accounts alerted | ${result.counts.nearLine} |`);
  lines.push(`| Current reads VERIFIED | ${result.counts.verified} |`);
  lines.push(`| Current reads UNVERIFIED or FAILED | ${result.counts.notVerified} |`);
  lines.push(`| 1-hour windows counted (all accounts) | ${result.totalWindowsCounted} |`);
  lines.push(`| Windows with fall >= 0.005 (all accounts) | ${result.totalFallWindows} |`);
  lines.push(`| Other read failures and notes | ${report.failures.length === 0 ? 'none' : report.failures.join('; ')} |`);
  lines.push('');

  lines.push('## Limits', '');
  lines.push(
    `- History is one health read per hourly target block (${report.historyHours + 1} samples per account over 30 days), so a fall and recovery inside one hour between samples is not seen. A missing or failed sample breaks every window that touches it; those windows are not counted. A sample whose health factor is at the maximum uint value (no debt) is no usable health, never zero.`,
  );
  lines.push('- The rate is the measured frequency over the last 30 days, not a forecast. Health moves with collateral prices and interest.');
  lines.push('- Debt, health now and bonus come from the two current reads at one pinned block; the 30-day history is not re-verified by a second method.');
  lines.push('- The expected bonus assumes a crossing near 0.99 health with a 50% close factor and a 5% liquidation bonus; reserve bonuses and the small-position close-factor exception (under $2,000) vary, and swap cost, slippage and flash fee are not deducted.');
  lines.push('- Read-only: no sign, no send, no key, no Supabase write.');
  lines.push('');
  return lines.join('\n');
}
