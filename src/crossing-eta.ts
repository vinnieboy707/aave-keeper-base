// PURPOSE: Read-only crossing ETA calculation for the near-line account set.
/**
 * Read-only crossing ETA calculation for the near-line account set.
 *
 * Joins the committed watch-near read (block 26674736) with the saved watch
 * read (block 26675253) by address at exact 18-decimal bigint precision.
 * Linear ETA is arithmetic only: it is not a send signal and it assumes the
 * same collateral move continues. No key, no transaction and no network call.
 */
import { formatLosAngelesTime, formatScaled } from './health-exact.js';

export const CROSSING_ETA_SCHEMA = 'crossing-eta/v1';
export const HEALTH_ONE_RAW = 10n ** 18n;
export const HEALTH_DECIMALS = 18;
export const MS_PER_HOUR = 3_600_000n;
export const MAX_DATE_MS = 8_640_000_000_000_000n;

/** LOW CONFIDENCE: fall below 0.0001 health/hour, window under 30 minutes, or ETA over 24 h. */
export const LOW_CONFIDENCE_FALL_PER_HOUR_RAW = 10n ** 14n;
export const LOW_CONFIDENCE_MIN_WINDOW_MS = 30 * 60_000;
export const LOW_CONFIDENCE_MAX_ETA_HOURS = 24n;

export const BIG_ACCOUNT_PREFIXES = [
  '0xdA43ccE1',
  '0xCA6869',
  '0xee282645',
  '0xBA20c11a',
  '0x32073633',
] as const;

export interface WatchNearAccount {
  address: string;
  healthFactor: string;
  debtUsd?: string;
  [key: string]: unknown;
}

export interface WatchNearInputRead {
  chain?: { id?: number; name?: string };
  pool?: string;
  block?: string;
  readAt?: string;
  readAtUtc?: string;
  accounts: readonly WatchNearAccount[];
  [key: string]: unknown;
}

export interface CurrentAccountRead {
  address: string;
  ok?: boolean;
  healthRaw?: string;
  healthFactor?: string;
  debtBase?: string;
  debtUsd?: string;
  bonusUsd?: string;
  block?: string;
  error?: string;
  [key: string]: unknown;
}

export interface CurrentReadFile {
  block?: string;
  readAt?: string;
  readAtAmericaLosAngeles?: string;
  accounts: readonly CurrentAccountRead[];
  [key: string]: unknown;
}

export interface CrossingEtaRow {
  rank: number | null;
  address: string;
  status: 'FALLING' | 'ALREADY BELOW 1.00' | 'NOT FALLING';
  healthStart: string;
  healthNow: string;
  healthChange: string;
  healthChangePerHour: string;
  fallPerHour: string | null;
  etaHours: string | null;
  etaClockTimeLA: string | null;
  etaClockTimeIso: string | null;
  debtUsd: string;
  bonusUsd: string;
  lowConfidence: boolean;
  lowConfidenceReasons: string[];
}

export interface BigAccountRow {
  prefix: string;
  address: string | null;
  status: string;
  healthStart?: string;
  healthNow?: string;
  healthChange?: string;
  fallPerHour?: string | null;
  etaHours?: string | null;
  etaClockTimeLA?: string | null;
  debtUsd?: string;
  bonusUsd?: string;
  lowConfidence?: boolean;
  note?: string;
}

export interface CrossingEtaResult {
  schema: typeof CROSSING_ETA_SCHEMA;
  readOnly: true;
  assumption: string;
  sources: {
    start: { file: string; block: string; readAt: string; readAtUtc: string; accounts: number };
    end: { file: string; block: string; readAt: string; readAtAmericaLosAngeles: string; accounts: number };
  };
  windowMs: number;
  windowMinutes: string;
  windowHours: string;
  thresholds: {
    lowConfidenceFallPerHour: string;
    lowConfidenceMinWindowMinutes: number;
    lowConfidenceMaxEtaHours: number;
  };
  counts: {
    watchNearAccounts: number;
    joined: number;
    falling: number;
    notFalling: number;
    fallingAboveOne: number;
    fallingAlreadyBelowOne: number;
    lowConfidence: number;
  };
  top25: CrossingEtaRow[];
  top5Bonus: CrossingEtaRow[];
  bigAccounts: BigAccountRow[];
  rows: CrossingEtaRow[];
}

function lower(address: string): string {
  return address.toLowerCase();
}

/** Exact 18-decimal health string to bigint raw units. Throws on malformed input. */
export function parseHealth18(value: unknown, label = 'health'): bigint {
  if (typeof value !== 'string') throw new Error(`${label} is not a decimal string`);
  const text = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error(`${label} is not an unsigned decimal: ${JSON.stringify(value)}`);
  const [whole = '0', fraction = ''] = text.split('.');
  if (fraction.length > HEALTH_DECIMALS) throw new Error(`${label} has more than 18 decimals`);
  return BigInt(whole) * HEALTH_ONE_RAW + (fraction === '' ? 0n : BigInt(fraction.padEnd(HEALTH_DECIMALS, '0')));
}

function parseRaw(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new Error(`${label} is not a non-negative integer string`);
  return BigInt(value);
}

function parseTime(value: unknown, label: string): number {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} is missing`);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`${label} is not a valid time: ${value}`);
  return ms;
}

function compareCandidates(
  a: { etaNumerator: bigint; etaDenominator: bigint; debtRaw: bigint; row: CrossingEtaRow },
  b: { etaNumerator: bigint; etaDenominator: bigint; debtRaw: bigint; row: CrossingEtaRow },
): number {
  const left = a.etaNumerator * b.etaDenominator;
  const right = b.etaNumerator * a.etaDenominator;
  if (left !== right) return left < right ? -1 : 1;
  if (a.debtRaw !== b.debtRaw) return a.debtRaw > b.debtRaw ? -1 : 1;
  return a.row.address.localeCompare(b.row.address);
}

/**
 * Joins both reads at full precision, computes every falling row, and ranks the
 * future crossings. Throws if an account is lost, duplicated, or a current read
 * is FAILED; a failed read is never converted to zero.
 */
export function calculateCrossingEtas(
  watchNear: WatchNearInputRead,
  current: CurrentReadFile,
  options: { startFile?: string; endFile?: string } = {},
): CrossingEtaResult {
  const startMs = parseTime(watchNear.readAtUtc, 'watch-near readAtUtc');
  const endMs = parseTime(current.readAt, 'watch-near last readAt');
  const windowMs = endMs - startMs;
  if (windowMs <= 0) throw new Error(`read window must be positive, got ${windowMs} ms`);
  if (!Array.isArray(watchNear.accounts) || watchNear.accounts.length === 0) throw new Error('watch-near accounts are missing');
  if (!Array.isArray(current.accounts)) throw new Error('watch-near last accounts are missing');

  const currentByAddress = new Map<string, CurrentAccountRead>();
  for (const row of current.accounts) {
    if (row === null || typeof row !== 'object' || typeof row.address !== 'string') {
      throw new Error('watch-near last has a malformed account row');
    }
    const key = lower(row.address);
    if (currentByAddress.has(key)) throw new Error(`watch-near last has duplicate account ${key}`);
    currentByAddress.set(key, row);
  }
  const seenStart = new Set<string>();
  for (const account of watchNear.accounts) {
    if (account === null || typeof account !== 'object' || typeof account.address !== 'string') {
      throw new Error('watch-near has a malformed account row');
    }
    const key = lower(account.address);
    if (seenStart.has(key)) throw new Error(`watch-near has duplicate account ${key}`);
    seenStart.add(key);
  }
  if (currentByAddress.size !== watchNear.accounts.length) {
    throw new Error(
      `join lost account or count mismatch: watch-near has ${watchNear.accounts.length}, last has ${currentByAddress.size}`,
    );
  }

  const windowBig = BigInt(windowMs);
  const windowShort = windowMs < LOW_CONFIDENCE_MIN_WINDOW_MS;
  const candidates: { etaNumerator: bigint; etaDenominator: bigint; debtRaw: bigint; row: CrossingEtaRow }[] = [];
  const rows: CrossingEtaRow[] = [];
  let falling = 0;
  let notFalling = 0;
  let fallingAboveOne = 0;
  let fallingBelowOne = 0;

  for (const startAccount of watchNear.accounts) {
    const address = lower(startAccount.address);
    const currentAccount = currentByAddress.get(address);
    if (currentAccount === undefined) throw new Error(`join lost account ${address}`);
    if (currentAccount.ok === false) {
      throw new Error(`watch-near last read is FAILED for ${address}: ${String(currentAccount.error ?? 'unknown error')}`);
    }
    const startRaw = parseHealth18(startAccount.healthFactor, `watch-near health for ${address}`);
    if (typeof currentAccount.healthRaw !== 'string' || !/^\d+$/.test(currentAccount.healthRaw)) {
      throw new Error(`watch-near last read is FAILED for ${address}: healthRaw is missing or malformed`);
    }
    const nowRaw = BigInt(currentAccount.healthRaw);
    const debtRaw = parseRaw(currentAccount.debtBase, `watch-near last debtBase for ${address}`);
    const debtUsd =
      typeof currentAccount.debtUsd === 'string' && /^\d+\.\d{8}$/.test(currentAccount.debtUsd)
        ? currentAccount.debtUsd
        : formatScaled(debtRaw, 8);
    const bonusUsd = formatScaled(debtRaw * 5n, 10);
    const deltaRaw = nowRaw - startRaw;
    const changePerHourRaw = (deltaRaw * MS_PER_HOUR) / windowBig;
    const fallingRow = nowRaw < startRaw;
    const common = {
      address,
      healthStart: formatScaled(startRaw, HEALTH_DECIMALS),
      healthNow: formatScaled(nowRaw, HEALTH_DECIMALS),
      healthChange: formatScaled(deltaRaw, HEALTH_DECIMALS),
      healthChangePerHour: formatScaled(changePerHourRaw, HEALTH_DECIMALS),
      debtUsd,
      bonusUsd,
    };

    if (!fallingRow) {
      notFalling += 1;
      rows.push({
        ...common,
        rank: null,
        status: 'NOT FALLING',
        fallPerHour: null,
        etaHours: null,
        etaClockTimeLA: null,
        etaClockTimeIso: null,
        lowConfidence: false,
        lowConfidenceReasons: [],
      });
      continue;
    }

    falling += 1;
    const dropRaw = startRaw - nowRaw;
    const fallPerHourRaw = (dropRaw * MS_PER_HOUR) / windowBig;
    const tiny = fallPerHourRaw < LOW_CONFIDENCE_FALL_PER_HOUR_RAW;
    if (nowRaw <= HEALTH_ONE_RAW) {
      fallingBelowOne += 1;
      const reasons: string[] = [];
      if (tiny) reasons.push('fall_tiny');
      if (windowShort) reasons.push('window_short');
      rows.push({
        ...common,
        rank: null,
        status: 'ALREADY BELOW 1.00',
        fallPerHour: formatScaled(fallPerHourRaw, HEALTH_DECIMALS),
        etaHours: null,
        etaClockTimeLA: null,
        etaClockTimeIso: null,
        lowConfidence: reasons.length > 0,
        lowConfidenceReasons: reasons,
      });
      continue;
    }

    fallingAboveOne += 1;
    const gapRaw = nowRaw - HEALTH_ONE_RAW;
    const etaNumerator = gapRaw * windowBig;
    const etaDenominator = dropRaw * MS_PER_HOUR;
    const etaMicroHours = (etaNumerator * 1_000_000n) / etaDenominator;
    const etaMs = etaNumerator / dropRaw;
    let etaClockTimeLA: string | null = null;
    let etaClockTimeIso: string | null = null;
    if (etaMs <= MAX_DATE_MS) {
      const etaClockMs = endMs + Number(etaMs);
      etaClockTimeIso = new Date(etaClockMs).toISOString();
      etaClockTimeLA = formatLosAngelesTime(etaClockMs);
    }
    const reasons: string[] = [];
    if (tiny) reasons.push('fall_tiny');
    if (windowShort) reasons.push('window_short');
    if (etaNumerator > LOW_CONFIDENCE_MAX_ETA_HOURS * etaDenominator) reasons.push('eta_beyond_24h');
    const row: CrossingEtaRow = {
      ...common,
      rank: null,
      status: 'FALLING',
      fallPerHour: formatScaled(fallPerHourRaw, HEALTH_DECIMALS),
      etaHours: formatScaled(etaMicroHours, 6),
      etaClockTimeLA,
      etaClockTimeIso,
      lowConfidence: reasons.length > 0,
      lowConfidenceReasons: reasons,
    };
    rows.push(row);
    candidates.push({ etaNumerator, etaDenominator, debtRaw, row });
  }

  candidates.sort(compareCandidates);
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (candidate !== undefined) candidate.row.rank = index + 1;
  }
  const top25 = candidates.slice(0, 25).map((candidate) => candidate.row);
  const top5Bonus = [...top25].sort((a, b) => {
    const aDebt = BigInt(a.debtUsd.replace('.', ''));
    const bDebt = BigInt(b.debtUsd.replace('.', ''));
    if (aDebt !== bDebt) return aDebt > bDebt ? -1 : 1;
    return a.address.localeCompare(b.address);
  }).slice(0, 5);
  const bigAccounts: BigAccountRow[] = BIG_ACCOUNT_PREFIXES.map((prefix) => {
    const key = prefix.toLowerCase();
    const found = rows.find((row) => row.address.startsWith(key));
    if (found === undefined) {
      const legacy = watchNear.accounts.find((account) => lower(account.address).startsWith(key));
      if (legacy !== undefined) {
        return {
          prefix,
          address: lower(legacy.address),
          status: 'NOT IN JOIN',
          note: 'present in watch-near but not joined; join loss is an error',
        };
      }
      return {
        prefix,
        address: null,
        status: 'NOT IN WATCH-NEAR',
        note: 'not one of the 2,593 watch-near accounts; the two reads have no measured fall or ETA for it',
      };
    }
    return {
      prefix,
      address: found.address,
      status: found.status,
      healthStart: found.healthStart,
      healthNow: found.healthNow,
      healthChange: found.healthChange,
      fallPerHour: found.fallPerHour,
      etaHours: found.etaHours,
      etaClockTimeLA: found.etaClockTimeLA,
      debtUsd: found.debtUsd,
      bonusUsd: found.bonusUsd,
      lowConfidence: found.lowConfidence,
    };
  });

  const lowConfidence = rows.filter((row) => row.status === 'FALLING' && row.lowConfidence).length;
  const windowMinutes = formatScaled((BigInt(windowMs) * 1_000_000n) / 60_000n, 6);
  const windowHours = formatScaled((BigInt(windowMs) * 1_000_000n) / MS_PER_HOUR, 6);
  const startFile = options.startFile ?? 'data/liquidation-scout/watch-near.json';
  const endFile = options.endFile ?? 'state/watch-near/last.json';
  return {
    schema: CROSSING_ETA_SCHEMA,
    readOnly: true,
    assumption: 'Linear extrapolation assumes the same collateral move continues at the measured rate; it is not a prediction and not a send signal.',
    sources: {
      start: {
        file: startFile,
        block: String(watchNear.block ?? ''),
        readAt: String(watchNear.readAt ?? ''),
        readAtUtc: new Date(startMs).toISOString(),
        accounts: watchNear.accounts.length,
      },
      end: {
        file: endFile,
        block: String(current.block ?? ''),
        readAt: new Date(endMs).toISOString(),
        readAtAmericaLosAngeles: String(current.readAtAmericaLosAngeles ?? formatLosAngelesTime(endMs)),
        accounts: current.accounts.length,
      },
    },
    windowMs,
    windowMinutes,
    windowHours,
    thresholds: {
      lowConfidenceFallPerHour: formatScaled(LOW_CONFIDENCE_FALL_PER_HOUR_RAW, HEALTH_DECIMALS),
      lowConfidenceMinWindowMinutes: LOW_CONFIDENCE_MIN_WINDOW_MS / 60_000,
      lowConfidenceMaxEtaHours: Number(LOW_CONFIDENCE_MAX_ETA_HOURS),
    },
    counts: {
      watchNearAccounts: watchNear.accounts.length,
      joined: rows.length,
      falling,
      notFalling,
      fallingAboveOne,
      fallingAlreadyBelowOne: fallingBelowOne,
      lowConfidence,
    },
    top25,
    top5Bonus,
    bigAccounts,
    rows,
  };
}
