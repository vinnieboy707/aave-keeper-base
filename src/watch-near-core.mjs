// PURPOSE: Pure rules for the near-line watch (`scripts/watch-near.mjs`).
/**
 * Pure rules for the near-line watch (`scripts/watch-near.mjs`).
 *
 * Plain ESM so the script and the tests load the same constants and guards.
 * A failed read stays FAILED with its host and error; it is never a zero row.
 */
export const WATCH_NEAR_SCHEMA = 'watch-near/v1';
export const WATCH_NEAR_BATCH_SIZE = 400;
export const WATCH_NEAR_MAX_IN_FLIGHT = 2;
export const MAINNET_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';

/** Alert when health is strictly below 1.00 and debt is at least $10,000 (Aave USD has 8 decimals). */
export const ALERT_HEALTH_RAW = 1_000_000_000_000_000_000n;
export const ALERT_MIN_DEBT_BASE = 10_000n * 100_000_000n;
export const BONUS_PERCENT = 5n;
export const MAX_INPUT_HEALTH_RAW = 1_050_000_000_000_000_000n;

/** Exact fixed-point string for a non-negative bigint. */
export function formatScaled(raw, decimals) {
  if (typeof raw !== 'bigint' || raw < 0n) throw new Error(`raw value must be a non-negative bigint, got ${String(raw)}`);
  if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`decimals must be a non-negative integer, got ${String(decimals)}`);
  const text = raw.toString().padStart(decimals + 1, '0');
  return decimals === 0 ? text : `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

/** Parse a fixed-point decimal string at exactly `decimals` places. */
export function decimalToRaw(value, decimals) {
  if (typeof value !== 'string') throw new Error(`decimal value must be a string, got ${typeof value}`);
  const match = /^(\d+)\.(\d+)$/.exec(value);
  if (match === null) throw new Error(`decimal value is malformed: ${value}`);
  const fraction = match[2] ?? '';
  if (fraction.length !== decimals) throw new Error(`decimal value ${value} must have exactly ${decimals} places`);
  return BigInt(match[1] ?? '0') * 10n ** BigInt(decimals) + BigInt(fraction);
}

/** 5% nominal bonus USD at the Aave 1e8 debt base, exact to 10 decimals. */
export function bonusUsdExact(debtBase) {
  if (typeof debtBase !== 'bigint' || debtBase < 0n) throw new Error(`debtBase must be a non-negative bigint, got ${String(debtBase)}`);
  return formatScaled(debtBase * BONUS_PERCENT, 10);
}

/** Strictly below 1.00, inclusive at $10,000 of debt. */
export function isAlert(healthRaw, debtBase) {
  return healthRaw < ALERT_HEALTH_RAW && debtBase >= ALERT_MIN_DEBT_BASE;
}

/** Validate the pinned near-line input file and refuse lost accounts or duplicates. */
export function validateWatchNearFile(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('watch-near file must be an object');
  if (value.schemaVersion !== 1) throw new Error(`watch-near schemaVersion must be 1, got ${String(value.schemaVersion)}`);
  if (!value.chain || value.chain.id !== 1 || value.chain.name !== 'ethereum') throw new Error('watch-near chain must be Ethereum mainnet (chain id 1)');
  if (typeof value.pool !== 'string' || value.pool.toLowerCase() !== MAINNET_POOL.toLowerCase()) throw new Error(`watch-near pool must be ${MAINNET_POOL}`);
  if (typeof value.block !== 'string' || !/^\d+$/.test(value.block)) throw new Error('watch-near block must be a positive integer string');
  if (typeof value.readAt !== 'string' || value.readAt.trim() === '') throw new Error('watch-near readAt is missing');
  if (!Array.isArray(value.accounts) || value.accounts.length === 0) throw new Error('watch-near accounts must be a non-empty array');
  const counts = value.counts;
  if (!counts || typeof counts !== 'object') throw new Error('watch-near counts are missing');
  const { table2, table3, total } = counts;
  if (!Number.isInteger(table2) || !Number.isInteger(table3) || !Number.isInteger(total)) throw new Error('watch-near counts must be integers');
  if (table2 + table3 !== total) throw new Error(`watch-near counts table2 + table3 (${table2} + ${table3}) does not match total ${total}`);
  if (total !== value.accounts.length) throw new Error(`watch-near counts total ${total} does not match ${value.accounts.length} accounts`);

  const seen = new Set();
  let seenTable2 = 0;
  let seenTable3 = 0;
  const accounts = value.accounts.map((account, index) => {
    if (typeof account !== 'object' || account === null || Array.isArray(account)) throw new Error(`watch-near account ${index} is not an object`);
    const address = account.address;
    if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`watch-near account ${index} has an invalid address`);
    const key = address.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate account address ${address}`);
    seen.add(key);
    if (account.sourceTable !== 2 && account.sourceTable !== 3) throw new Error(`watch-near account ${address} has invalid sourceTable`);
    const healthRaw = decimalToRaw(account.healthFactor, 18);
    if (healthRaw > MAX_INPUT_HEALTH_RAW) throw new Error(`watch-near account ${address} is above HF 1.05`);
    const debtBase = decimalToRaw(account.debtUsd, 8);
    if (typeof account.block !== 'string' || !/^\d+$/.test(account.block)) throw new Error(`watch-near account ${address} has an invalid block`);
    if (typeof account.readAt !== 'string' || account.readAt.trim() === '') throw new Error(`watch-near account ${address} has no readAt`);
    if (account.sourceTable === 2) seenTable2 += 1;
    else seenTable3 += 1;
    return { ...account, healthRaw, debtBase };
  });
  if (seenTable2 !== table2 || seenTable3 !== table3) {
    throw new Error(`watch-near counts do not match accounts: table2 ${seenTable2}/${table2}, table3 ${seenTable3}/${table3}`);
  }
  return { ...value, counts: { table2, table3, total }, accounts };
}

function errorText(error) {
  if (error instanceof Error) return error.message;
  return String(error === undefined || error === null ? 'unknown error' : error);
}

/** Turn one viem multicall hit into a reading or an explicit failed read. */
export function readingFromMulticall(account, hit, host, block) {
  const address = account && typeof account.address === 'string' ? account.address : 'unknown-address';
  const hostName = typeof host === 'string' && host !== '' ? host : 'unknown-host';
  if (!hit || hit.status !== 'success' || !Array.isArray(hit.result)) {
    const reason = hit && hit.status === 'failure' ? errorText(hit.error) : 'malformed multicall success result';
    return { ok: false, address, host: hostName, error: reason };
  }
  const [, debtBase, , , , healthRaw] = hit.result;
  if (typeof debtBase !== 'bigint' || typeof healthRaw !== 'bigint' || debtBase < 0n || healthRaw < 0n) {
    return { ok: false, address, host: hostName, error: 'multicall result has missing or invalid debt/health integers' };
  }
  const healthFactor = formatScaled(healthRaw, 18);
  const debtUsd = formatScaled(debtBase, 8);
  return {
    ok: true,
    address,
    host: hostName,
    block: String(block),
    healthRaw,
    debtBase,
    healthFactor,
    debtUsd,
    bonusUsd: bonusUsdExact(debtBase),
    alert: isAlert(healthRaw, debtBase),
  };
}

function compareRows(a, b) {
  if (a.healthRaw !== b.healthRaw) return a.healthRaw < b.healthRaw ? -1 : 1;
  if (a.debtBase !== b.debtBase) return a.debtBase > b.debtBase ? -1 : 1;
  return a.address.toLowerCase().localeCompare(b.address.toLowerCase());
}

/** Split readings into clean rows, alerts and named failures. Failed reads never enter rows. */
export function evaluateReadings(readings) {
  const rows = [];
  const alerts = [];
  const failures = [];
  for (const reading of readings) {
    if (!reading || reading.ok !== true) {
      failures.push(reading);
      continue;
    }
    rows.push(reading);
    if (reading.alert) alerts.push(reading);
  }
  rows.sort(compareRows);
  alerts.sort(compareRows);
  return { rows, alerts, failures };
}

/** A failed read must never be formatted as an alert or with a zero value. */
export function formatAlertLine(row) {
  if (!row || row.ok === false || typeof row.healthFactor !== 'string' || typeof row.debtUsd !== 'string' || typeof row.bonusUsd !== 'string') {
    throw new Error(`cannot format failed read as an alert: ${row && row.address ? row.address : 'unknown'}`);
  }
  return `${row.address} health ${row.healthFactor} debt $${row.debtUsd} bonus5 $${row.bonusUsd}`;
}

export function formatFailureLine(failure) {
  if (!failure || failure.ok !== false) throw new Error('formatFailureLine needs a failed read');
  return `FAILED ${failure.address} host=${failure.host} error=${failure.error}`;
}

export function isLimitError(error) {
  const text = errorText(error);
  return /rate.?limit|too many requests|limit exceeded|limit reached|quota|capacity|compute units|throttl|overloaded|\b429\b/i.test(text);
}

export function hostSwitchLine(fromHost, error, toHost) {
  return `LIMIT host=${fromHost} error=${errorText(error)}; switching to host=${toHost}`;
}

/** Backoff grows on each limit or failed attempt, capped at 8 seconds. */
export function backoffMs(attempt) {
  const n = Number.isInteger(attempt) && attempt > 0 ? attempt : 0;
  return Math.min(8_000, 500 * 2 ** n);
}

/** America/Los_Angeles time with the zone name, for read-time stamps. */
export function formatLosAngelesPst(iso) {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error(`invalid ISO time: ${String(iso)}`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} ${parts.timeZoneName}`;
}
