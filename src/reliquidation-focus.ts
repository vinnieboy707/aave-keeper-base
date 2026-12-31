// PURPOSE: Profit-first focus tracker for partly-liquidated Aave V3 Ethereum accounts.
/**
 * Profit-first focus tracker for partly-liquidated Aave V3 Ethereum accounts
 * that still sit above health 1.00 after their last liquidation.
 *
 * Pure: ranking, the second-method health verification rule, hours to 1.00,
 * the one-send expected 5% bonus, gas cost at a fixed 30 gwei with a live
 * ETH/USD price, target selection and the markdown report. No network, no
 * signing, no send, no key.
 *
 * Ranking: score = debt USD x distance to health 1.00 already covered, where
 * distance covered = clamp((health at last liquidation - health) / (health at
 * last liquidation - 1.00), 0, 1). When the health at the last liquidation was
 * null, at or below 1.00, or above HF_THEN_MAX, no near-line post-liquidation
 * health exists, so coverage is undefined and the account is not scored.
 *
 * Verification: the first read and a second read by a different method must
 * agree to within 0.001 on health. A larger gap is UNVERIFIED: both values and
 * both hosts are kept, health is not stated, and the account is not scored and
 * never a target. The two values are never averaged. A failed read is FAILED,
 * never zero.
 *
 * Target: a VERIFIED account whose expected one-send 5% bonus is strictly more
 * than the gas cost at the test gas price times GAS_UNITS_PER_LIQUIDATION times
 * the live ETH/USD price. A verified account worth less than gas stays in the
 * focus list flagged `no` and is not listed as a target.
 */

export const FOCUS_LIMIT = 25;
export const HF_DISAGREE_LIMIT = 0.001;
export const HF_THEN_MAX = 10;
export const NOMINAL_BONUS_BPS = 500;
export const CLOSE_FACTOR_BPS = 5_000;
export const CLOSE_FACTOR_HF_THRESHOLD = 0.95;
export const GAS_UNITS_PER_LIQUIDATION = 1_169_527;
export const GAS_PRICE_GWEI = 30;

export type FocusStatus = 'VERIFIED' | 'UNVERIFIED' | 'FAILED';

/** One health read by one method on one host. Null figures mean the read failed. */
export interface HealthRead {
  host: string;
  method: string;
  healthFactor: number | null;
  debtUsd: number | null;
  error?: string;
}

/** A partly-liquidated account above 1.00 at the selection snapshot. */
export interface FocusCandidate {
  address: string;
  totalDebtUsd: number;
  healthFactor: number;
  hfAtLastLiquidation: number | null;
  hoursSinceLastLiquidation: number | null;
  lastLiquidationBlock: number | null;
}

export interface RankedCandidate {
  candidate: FocusCandidate;
  coverage: number;
  score: number;
}

export interface HealthVerification {
  status: FocusStatus;
  /** Read A's health when VERIFIED; null when UNVERIFIED, FAILED or averaged is never used. */
  healthFactor: number | null;
  /** Read A's debt USD when VERIFIED; null otherwise. */
  debtUsd: number | null;
  /** Absolute gap between the two health reads in health units; null when a read is missing. */
  disagreement: number | null;
}

export interface FocusReadPair {
  address: string;
  readA: HealthRead | null;
  readB: HealthRead | null;
}

export interface FocusInput {
  candidates: readonly FocusCandidate[];
  reads: readonly FocusReadPair[];
  /** ISO time of the selection snapshot (m283 read). */
  snapshotTimeUtc: string;
  /** ISO time of the fresh first read; the hours-since shift is measured to this time. */
  headTimeUtc: string;
  gasUnits: number;
  gasPriceGwei: number;
  ethUsd: number;
  limit?: number;
}

export interface FocusRow {
  rank: number;
  address: string;
  status: FocusStatus;
  /** debt USD x coverage at the selection snapshot (defines the focus set order). */
  selectionScore: number;
  /** Fresh verified debt USD x coverage; null when not VERIFIED (not scored). */
  score: number | null;
  coverage: number | null;
  /** Read A debt USD when VERIFIED; informational first-read value on UNVERIFIED/FAILED. */
  debtUsd: number | null;
  /** Verified health (read A's value, never an average); null when not VERIFIED. */
  healthNow: number | null;
  healthChangePerHour: number | null;
  hoursSinceLastLiquidation: number | null;
  hfAtLastLiquidation: number | null;
  hoursToOne: number | null;
  expectedBonusUsd: number | null;
  nominalBonusUsd: number | null;
  gasCostUsd: number;
  /** true when the expected bonus is more than gas; null when not VERIFIED. */
  worthGas: boolean | null;
  /** true only for a VERIFIED row worth more than gas. */
  isTarget: boolean;
  disagreement: number | null;
  readA: HealthRead | null;
  readB: HealthRead | null;
}

export interface FocusCounts {
  focus: number;
  verified: number;
  targets: number;
  notWorthGas: number;
  unverified: number;
}

export interface FocusResult {
  rows: FocusRow[];
  /** VERIFIED rows worth more than gas, in rank order. */
  targets: FocusRow[];
  /** VERIFIED rows not worth gas, in rank order; never targets. */
  notWorthGas: FocusRow[];
  /** UNVERIFIED or FAILED rows, in rank order; not scored, never targets. */
  unverified: FocusRow[];
  gasCostUsd: number;
  counts: FocusCounts;
}

export interface FocusMethodInfo {
  host: string;
  method: string;
  call: string;
}

export interface FocusReport {
  title: string;
  followUpDoc: string;
  snapshotBlock: number;
  snapshotTimeLa: string;
  snapshotTimeUtc: string;
  sourceNote: string;
  headBlock: number;
  headBlockHash: string;
  headBlockTimeLa: string;
  headBlockTimeUtc: string;
  headBlockHost: string;
  readTimeLa: string;
  readTimeUtc: string;
  methodA: FocusMethodInfo;
  methodB: FocusMethodInfo;
  ethUsd: number;
  ethUsdRaw: string;
  ethUsdHosts: string[];
  ethUsdBlock: number;
  ethUsdFailures: string[];
  gasUnits: number;
  gasUnitsSource: string;
  gasPriceGwei: number;
  liveGasPriceGwei: number | null;
  liveGasHost: string;
  liveGasNote: string;
  failures: string[];
  result: FocusResult;
}

/**
 * Distance to health 1.00 already covered, as a clamped fraction.
 * Returns null when the post-liquidation health is unknown or not near-line
 * (null, at or below 1.00, above HF_THEN_MAX, or not finite).
 */
export function distanceCovered(hfThen: number | null, hfNow: number): number | null {
  if (hfThen === null || !Number.isFinite(hfThen) || !Number.isFinite(hfNow)) return null;
  if (hfThen <= 1 || hfThen > HF_THEN_MAX) return null;
  const fraction = (hfThen - hfNow) / (hfThen - 1);
  if (fraction <= 0) return 0;
  return fraction > 1 ? 1 : fraction;
}

/** debt USD x distance covered at the given health; null when not scoreable. */
export function candidateScore(
  candidate: Pick<FocusCandidate, 'totalDebtUsd' | 'healthFactor' | 'hfAtLastLiquidation'>,
): number | null {
  const coverage = distanceCovered(candidate.hfAtLastLiquidation, candidate.healthFactor);
  if (coverage === null) return null;
  if (!Number.isFinite(candidate.totalDebtUsd) || candidate.totalDebtUsd <= 0) return null;
  return candidate.totalDebtUsd * coverage;
}

/**
 * Rank candidates by score, largest first, dropping unscored accounts and
 * accounts that covered no distance (health flat or risen since liquidation).
 */
export function rankCandidates(
  candidates: readonly FocusCandidate[],
  limit: number = FOCUS_LIMIT,
): RankedCandidate[] {
  const ranked: RankedCandidate[] = [];
  for (const candidate of candidates) {
    const coverage = distanceCovered(candidate.hfAtLastLiquidation, candidate.healthFactor);
    const score = candidateScore(candidate);
    if (coverage === null || score === null || coverage <= 0) continue;
    ranked.push({ candidate, coverage, score });
  }
  ranked.sort((left, right) => right.score - left.score);
  return ranked.slice(0, Math.max(0, limit));
}

/** A read counts only when both figures are finite and in range. */
function readFigures(read: HealthRead | null): { healthFactor: number; debtUsd: number } | null {
  if (read === null) return null;
  const { healthFactor, debtUsd } = read;
  if (healthFactor === null || debtUsd === null) return null;
  if (!Number.isFinite(healthFactor) || !Number.isFinite(debtUsd)) return null;
  if (healthFactor <= 0 || debtUsd < 0) return null;
  return { healthFactor, debtUsd };
}

/**
 * Compare two health reads. More than HF_DISAGREE_LIMIT apart is UNVERIFIED
 * with health null; the two values are never averaged. A missing or failed read
 * is FAILED. A VERIFIED row carries read A's health and debt directly.
 */
export function verifyHealthReads(readA: HealthRead | null, readB: HealthRead | null): HealthVerification {
  const a = readFigures(readA);
  const b = readFigures(readB);
  const disagreement = a !== null && b !== null ? Math.abs(a.healthFactor - b.healthFactor) : null;
  if (a === null || b === null) {
    return { status: 'FAILED', healthFactor: null, debtUsd: null, disagreement };
  }
  if (disagreement !== null && disagreement > HF_DISAGREE_LIMIT) {
    return { status: 'UNVERIFIED', healthFactor: null, debtUsd: null, disagreement };
  }
  return { status: 'VERIFIED', healthFactor: a.healthFactor, debtUsd: a.debtUsd, disagreement: disagreement ?? 0 };
}

/**
 * Expected 5% bonus on one send when the account crosses 1.00 today.
 * The close factor is 50% for positions above health 0.95, so one send can
 * repay 50% of the debt and the 5% bonus applies to that repaid part.
 */
export function expectedBonusUsd(debtUsd: number): number {
  return (debtUsd * CLOSE_FACTOR_BPS * NOMINAL_BONUS_BPS) / 100_000_000;
}

/** Nominal 5% of the full debt, ignoring the close factor (for reference). */
export function nominalBonusUsd(debtUsd: number): number {
  return (debtUsd * NOMINAL_BONUS_BPS) / 10_000;
}

/** Gas cost in USD: gas units x gas price in gwei x ETH/USD. */
export function gasCostUsd(gasUnits: number, gasPriceGwei: number, ethUsd: number): number {
  return (gasUnits * gasPriceGwei * ethUsd) / 1e9;
}

/** Health change per hour; negative means falling toward 1.00. */
export function healthChangePerHour(hfThen: number | null, hfNow: number, hours: number | null): number | null {
  if (hfThen === null || hours === null) return null;
  if (!Number.isFinite(hfThen) || !Number.isFinite(hfNow) || !Number.isFinite(hours) || hours <= 0) return null;
  return (hfNow - hfThen) / hours;
}

/** Straight-line hours until health reaches 1.00 while falling; null when flat or rising. */
export function hoursToLine(hfNow: number, changePerHour: number | null): number | null {
  if (changePerHour === null || !Number.isFinite(changePerHour) || !Number.isFinite(hfNow)) return null;
  if (changePerHour >= 0) return null;
  if (hfNow <= 1) return 0;
  return (hfNow - 1) / Math.abs(changePerHour);
}

/**
 * Build the focus tracker: top `limit` candidates by selection score, each
 * verified by two reads, scored only when VERIFIED, flagged worth gas against
 * the fixed-price gas cost, and listed as a target only when verified and worth
 * more than gas.
 */
export function buildFocusTracker(input: FocusInput): FocusResult {
  if (!Number.isFinite(input.gasUnits) || input.gasUnits <= 0) {
    throw new Error(`gasUnits must be a positive number, got ${input.gasUnits}`);
  }
  if (!Number.isFinite(input.gasPriceGwei) || input.gasPriceGwei <= 0) {
    throw new Error(`gasPriceGwei must be a positive number, got ${input.gasPriceGwei}`);
  }
  if (!Number.isFinite(input.ethUsd) || input.ethUsd <= 0) {
    throw new Error(`ethUsd must be a positive number, got ${input.ethUsd}`);
  }
  const snapshotMs = Date.parse(input.snapshotTimeUtc);
  const headMs = Date.parse(input.headTimeUtc);
  if (!Number.isFinite(snapshotMs) || !Number.isFinite(headMs)) {
    throw new Error('snapshotTimeUtc and headTimeUtc must be ISO 8601 times');
  }
  const deltaHours = (headMs - snapshotMs) / 3_600_000;
  const gasUsd = gasCostUsd(input.gasUnits, input.gasPriceGwei, input.ethUsd);
  if (!Number.isFinite(gasUsd) || gasUsd <= 0) throw new Error('gas cost is not a positive finite USD figure');

  const readsByAddress = new Map<string, FocusReadPair>();
  for (const read of input.reads) readsByAddress.set(read.address.toLowerCase(), read);
  const ranked = rankCandidates(input.candidates, input.limit ?? FOCUS_LIMIT);

  const rows: FocusRow[] = ranked.map((entry, index) => {
    const candidate = entry.candidate;
    const pair = readsByAddress.get(candidate.address.toLowerCase());
    const readA = pair?.readA ?? null;
    const readB = pair?.readB ?? null;
    const verification = verifyHealthReads(readA, readB);
    const rank = index + 1;

    if (verification.status !== 'VERIFIED' || verification.healthFactor === null || verification.debtUsd === null) {
      const status: FocusStatus = verification.status === 'VERIFIED' ? 'FAILED' : verification.status;
      return {
        rank,
        address: candidate.address,
        status,
        selectionScore: entry.score,
        score: null,
        coverage: null,
        debtUsd: readA?.debtUsd ?? null,
        healthNow: null,
        healthChangePerHour: null,
        hoursSinceLastLiquidation: null,
        hfAtLastLiquidation: candidate.hfAtLastLiquidation,
        hoursToOne: null,
        expectedBonusUsd: null,
        nominalBonusUsd: null,
        gasCostUsd: gasUsd,
        worthGas: null,
        isTarget: false,
        disagreement: verification.disagreement,
        readA,
        readB,
      };
    }

    const healthNow = verification.healthFactor;
    const debtUsd = verification.debtUsd;
    const coverage = distanceCovered(candidate.hfAtLastLiquidation, healthNow) ?? 0;
    const hoursSince = candidate.hoursSinceLastLiquidation === null ? null : candidate.hoursSinceLastLiquidation + deltaHours;
    const changePerHour = healthChangePerHour(candidate.hfAtLastLiquidation, healthNow, hoursSince);
    const bonus = expectedBonusUsd(debtUsd);
    const worthGas = bonus > gasUsd;
    return {
      rank,
      address: candidate.address,
      status: 'VERIFIED',
      selectionScore: entry.score,
      score: debtUsd * coverage,
      coverage,
      debtUsd,
      healthNow,
      healthChangePerHour: changePerHour,
      hoursSinceLastLiquidation: hoursSince,
      hfAtLastLiquidation: candidate.hfAtLastLiquidation,
      hoursToOne: hoursToLine(healthNow, changePerHour),
      expectedBonusUsd: bonus,
      nominalBonusUsd: nominalBonusUsd(debtUsd),
      gasCostUsd: gasUsd,
      worthGas,
      isTarget: worthGas,
      disagreement: verification.disagreement ?? 0,
      readA,
      readB,
    };
  });

  const targets = rows.filter((row) => row.isTarget);
  const notWorthGas = rows.filter((row) => row.status === 'VERIFIED' && row.worthGas === false);
  const unverified = rows.filter((row) => row.status !== 'VERIFIED');
  return {
    rows,
    targets,
    notWorthGas,
    unverified,
    gasCostUsd: gasUsd,
    counts: {
      focus: rows.length,
      verified: rows.length - unverified.length,
      targets: targets.length,
      notWorthGas: notWorthGas.length,
      unverified: unverified.length,
    },
  };
}

const usdFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

function fmtUsd(value: number | null): string {
  return value === null ? 'n/a' : `$${usdFormat.format(value)}`;
}

function fmtHealth(value: number): string {
  return value.toFixed(6);
}

function fmtRate(value: number | null): string {
  if (value === null) return 'n/a';
  return `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(7)}`;
}

function fmtHours(value: number | null): string {
  if (value === null) return 'n/a';
  if (value >= 100) return intFormat.format(Math.round(value));
  return value.toFixed(1);
}

function fmtPct(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

function fmtGwei(value: number | null): string {
  return value === null ? 'FAILED' : String(Number(value.toPrecision(4)));
}

function readValue(read: HealthRead | null): string {
  if (read === null) return 'no read';
  if (read.healthFactor === null) return `FAILED (${read.error ?? 'no figure'})`;
  return fmtHealth(read.healthFactor);
}

/** Render the focus tracker report markdown; deterministic for a given result. */
export function renderFocusMarkdown(report: FocusReport): string {
  const { result } = report;
  const lines: string[] = [];
  const maxGap = result.rows.reduce((highest, row) => Math.max(highest, row.disagreement ?? 0), 0);

  lines.push(`# ${report.title}`, '');
  lines.push(
    `Read-only: no signing, no send, no key, no Supabase writes. Follows \`${report.followUpDoc}\` (m283), which listed the 71 accounts below 1.00 and the 4,345 at or above 1.00.`,
    '',
  );

  lines.push('## Read facts', '');
  lines.push('| Item | Value | Source and time |', '| --- | --- | --- |');
  lines.push(
    `| Head block | ${report.headBlock} (\`${report.headBlockHash}\`) | \`${report.headBlockHost}\`; block time ${report.headBlockTimeLa} (${report.headBlockTimeUtc}) |`,
  );
  lines.push(`| Read time (California) | ${report.readTimeLa} | ${report.readTimeUtc} |`);
  lines.push(
    `| Focus snapshot | block ${report.snapshotBlock} | ${report.snapshotTimeLa} (${report.snapshotTimeUtc}); ${report.sourceNote} |`,
  );
  lines.push(`| First read (method A) | ${report.methodA.method} | \`${report.methodA.host}\`, ${report.methodA.call}, at block ${report.headBlock} |`);
  lines.push(`| Second read (method B) | ${report.methodB.method} | \`${report.methodB.host}\`, ${report.methodB.call}, at block ${report.headBlock} |`);
  const usdHosts = report.ethUsdHosts.length > 0 ? report.ethUsdHosts.map((host) => `\`${host}\``).join(', ') : 'no host answered';
  lines.push(
    `| ETH/USD (live) | ${fmtUsd(report.ethUsd)} (raw ${report.ethUsdRaw}, 8 decimals) | Aave oracle \`getAssetPrice(WETH)\` at block ${report.ethUsdBlock} on ${usdHosts} |`,
  );
  lines.push(`| ETH/USD read failures | ${report.ethUsdFailures.length === 0 ? 'none' : report.ethUsdFailures.join('; ')} | same call, failed or disagreeing hosts |`);
  lines.push(`| Gas price for the worth test | ${report.gasPriceGwei} gwei (task-fixed) | fixed test price, not live spot |`);
  lines.push(`| Gas units per send | ${report.gasUnits} | ${report.gasUnitsSource} |`);
  lines.push(
    `| Gas cost at ${report.gasPriceGwei} gwei | ${fmtUsd(result.gasCostUsd)} | ${report.gasUnits} x ${report.gasPriceGwei} gwei x live ETH/USD ${fmtUsd(report.ethUsd)} |`,
  );
  lines.push(
    `| Live spot gas price (context only) | ${fmtGwei(report.liveGasPriceGwei)} gwei | \`eth_gasPrice\` on \`${report.liveGasHost}\`; ${report.liveGasNote} |`,
  );
  lines.push('');

  lines.push('## Ranking rule and formulas', '');
  lines.push(
    '- Focus set: the top 25 partly-liquidated accounts (liquidated before, debt still open, health at or above 1.00 at the snapshot) by **score = debt USD x distance to health 1.00 already covered**.',
  );
  lines.push(
    `- Distance covered = clamp((health at last liquidation - health at snapshot) / (health at last liquidation - 1.00), 0, 1). Accounts whose health at last liquidation was null, at or below 1.00, or above ${HF_THEN_MAX} are not scored: they had no near-line post-liquidation health (in the m283 list, 171 are null and 315 are above ${HF_THEN_MAX}, mostly dust debt at the last liquidation block followed by new borrowing).`,
  );
  lines.push(
    '- The score column is recomputed from the fresh verified first read: debt USD (fresh) x clamp((health at last liquidation - health now) / (health at last liquidation - 1.00), 0, 1). Rank order is the selection order at the snapshot.',
  );
  lines.push('- Health change per hour = (health now - health at last liquidation) / hours since the last liquidation block, measured to the fresh read time.');
  lines.push('- Hours to 1.00 = (health now - 1.00) / |health change per hour| while health is falling; `n/a` when flat or rising.');
  lines.push(
    `- Expected 5% bonus (one send) = 5% x repayable debt = 5% x 50% of debt = 2.5% of debt. The close factor is ${CLOSE_FACTOR_BPS.toLocaleString('en-US')} bps (50%) above health ${CLOSE_FACTOR_HF_THRESHOLD} for a large position (\`src/liquidation-math.ts\`); an account crossing 1.00 today is near 0.99. Nominal 5% of full debt is shown beside it in the targets table.`,
  );
  lines.push(
    `- Worth gas = expected 5% bonus > gas cost (${report.gasUnits} gas units x ${report.gasPriceGwei} gwei x live ETH/USD). A verified row worth less than gas stays in the focus 25 table with \`no\` and is not listed as a target.`,
  );
  lines.push(
    `- Verification: method A is ${report.methodA.method}; method B is ${report.methodB.method} on a different host. A pair more than ${HF_DISAGREE_LIMIT} apart in health is UNVERIFIED: both values and both hosts are kept, health is not stated, the account is not scored and is not a target. The reads are never averaged. A failed read is FAILED, never zero.`,
  );
  lines.push('');

  lines.push(`## Focus 25 (${result.rows.length} rows)`, '');
  lines.push(
    '| Rank | Address | Status | Score USD | Coverage | Debt USD | Health now | Health change per hour | Hours to 1.00 | Expected 5% bonus USD | Worth gas at ' +
      `${report.gasPriceGwei} gwei | Target |`,
  );
  lines.push('| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |');
  for (const row of result.rows) {
    const healthCell =
      row.status === 'VERIFIED' && row.healthNow !== null
        ? fmtHealth(row.healthNow)
        : row.status === 'UNVERIFIED'
          ? `UNVERIFIED (A ${readValue(row.readA)} / B ${readValue(row.readB)})`
          : `FAILED (A ${readValue(row.readA)} / B ${readValue(row.readB)})`;
    const worthCell = row.worthGas === null ? 'n/a' : row.worthGas ? 'yes' : 'no';
    lines.push(
      `| ${row.rank} | \`${row.address}\` | ${row.status} | ${row.score === null ? 'not scored' : fmtUsd(row.score)} | ${fmtPct(row.coverage)} | ${fmtUsd(row.debtUsd)} | ${healthCell} | ${fmtRate(row.healthChangePerHour)} | ${fmtHours(row.hoursToOne)} | ${fmtUsd(row.expectedBonusUsd)} | ${worthCell} | ${row.isTarget ? 'yes' : 'no'} |`,
    );
  }
  lines.push('');

  lines.push('## Targets worth more than gas if they crossed 1.00 today', '');
  if (result.targets.length === 0) {
    lines.push(
      `None of the ${result.rows.length} focus rows would pay more than gas at ${report.gasPriceGwei} gwei and live ETH/USD ${fmtUsd(report.ethUsd)} (gas cost ${fmtUsd(result.gasCostUsd)} per send). No row is a target.`,
      '',
    );
  } else {
    const rankList = result.targets.map((row) => row.rank).join(', ');
    lines.push(
      `**${result.targets.length} of ${result.rows.length}** verified accounts would pay more than gas at ${report.gasPriceGwei} gwei and live ETH/USD ${fmtUsd(report.ethUsd)} (gas cost ${fmtUsd(result.gasCostUsd)} per send): ranks ${rankList}.`,
      '',
    );
    lines.push('| Rank | Address | Expected 5% bonus USD (one send) | Nominal 5% of full debt USD | Gas cost USD | Net over gas USD |', '| ---: | --- | ---: | ---: | ---: | ---: |');
    for (const row of result.targets) {
      const bonus = row.expectedBonusUsd ?? 0;
      lines.push(
        `| ${row.rank} | \`${row.address}\` | ${fmtUsd(row.expectedBonusUsd)} | ${fmtUsd(row.nominalBonusUsd)} | ${fmtUsd(row.gasCostUsd)} | ${fmtUsd(bonus - row.gasCostUsd)} |`,
      );
    }
    lines.push('');
    const best = result.targets[0];
    if (best !== undefined) {
      const bonus = best.expectedBonusUsd ?? 0;
      lines.push(
        `**Best one:** rank ${best.rank} \`${best.address}\` pays **${fmtUsd(best.expectedBonusUsd)}** expected bonus on one send (50% close factor x 5% liquidation bonus on ${fmtUsd(best.debtUsd)} debt), net ${fmtUsd(bonus - best.gasCostUsd)} after gas. Nominal 5% of its full debt is ${fmtUsd(best.nominalBonusUsd)}.`,
        '',
      );
    }
  }

  lines.push('## Not worth gas (verified, not targets)', '');
  if (result.notWorthGas.length === 0) {
    lines.push('None. Every verified row is worth more than gas at this price.', '');
  } else {
    lines.push('These verified rows stay in the focus list with `Worth gas = no` and are not targets.', '');
    lines.push('| Rank | Address | Expected 5% bonus USD | Gas cost USD | Shortfall USD |', '| ---: | --- | ---: | ---: | ---: |');
    for (const row of result.notWorthGas) {
      const bonus = row.expectedBonusUsd ?? 0;
      lines.push(
        `| ${row.rank} | \`${row.address}\` | ${fmtUsd(row.expectedBonusUsd)} | ${fmtUsd(row.gasCostUsd)} | ${fmtUsd(row.gasCostUsd - bonus)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## UNVERIFIED or FAILED rows (not scored, never averaged)', '');
  if (result.unverified.length === 0) {
    lines.push(
      `None. All ${result.rows.length} rows are VERIFIED; largest health gap between method A and method B is ${maxGap.toFixed(6)}, at or below ${HF_DISAGREE_LIMIT}.`,
      '',
    );
  } else {
    lines.push(
      `A pair that differs by more than ${HF_DISAGREE_LIMIT} is UNVERIFIED. Both values and both hosts are kept below; health is not stated, the account is not scored and never a target, and the two values are not averaged. A missing or failed read is FAILED.`,
      '',
    );
    lines.push(
      '| Rank | Address | Status | Method A health (host) | Method B health (host) | Gap | Decision |',
      '| ---: | --- | --- | --- | --- | ---: | --- |',
    );
    for (const row of result.unverified) {
      const hostA = row.readA?.host ?? 'no read';
      const hostB = row.readB?.host ?? 'no read';
      const gap = row.disagreement === null ? 'n/a' : row.disagreement.toFixed(6);
      lines.push(
        `| ${row.rank} | \`${row.address}\` | ${row.status} | ${readValue(row.readA)} (\`${hostA}\`) | ${readValue(row.readB)} (\`${hostB}\`) | ${gap} | not scored, not a target, values kept apart |`,
      );
    }
    lines.push('');
  }

  lines.push('## Counts', '');
  lines.push('| Item | Value |', '| --- | ---: |');
  lines.push(`| Focus rows | ${result.counts.focus} |`);
  lines.push(`| Verified | ${result.counts.verified} |`);
  lines.push(`| Targets worth more than gas | ${result.counts.targets} |`);
  lines.push(`| Verified but not worth gas | ${result.counts.notWorthGas} |`);
  lines.push(`| UNVERIFIED or FAILED | ${result.counts.unverified} |`);
  lines.push(`| Gas cost at ${report.gasPriceGwei} gwei (USD) | ${fmtUsd(result.gasCostUsd)} |`);
  lines.push(`| Largest health gap between reads | ${maxGap.toFixed(6)} |`);
  lines.push(`| Other read failures and notes | ${report.failures.length === 0 ? 'none' : report.failures.join('; ')} |`);
  lines.push('');

  lines.push('## Limits', '');
  lines.push(
    `- Both health reads are pinned to the same block, so this proves host and decode agreement at block ${report.headBlock}, not that the chain state is right. The health at the last liquidation comes from the m283 archive read at each account's last LiquidationCall block.`,
  );
  lines.push('- Health moves with collateral prices and interest; this is one block, not a forecast. Hours to 1.00 is a straight-line extrapolation of the average fall since the last liquidation.');
  lines.push('- The expected bonus assumes the account crosses 1.00 near 0.99 (50% close factor) and a 5% liquidation bonus; reserve bonuses and the small-position close-factor exception (under $2,000) vary, and swap cost, slippage and flash fee are not deducted.');
  lines.push('- Gas units come from the m100 simulated repay; a real send uses the keeper gas limit. 30 gwei is a fixed test price; live spot gas is context only.');
  lines.push('- Read-only: no sign, no send, no key, no Supabase write.');
  lines.push('');
  return lines.join('\n');
}
