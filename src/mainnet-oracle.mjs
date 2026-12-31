// PURPOSE: Read-only Chainlink feed helpers for the Aave V3 mainnet watch.
/**
 * Read-only Chainlink feed helpers for the Aave V3 mainnet watch.
 *
 * No API key and no signing: every value comes from the chain through the RPC
 * already configured. Heartbeats and deviation thresholds are only those read
 * from the Chainlink reference data directory; a feed that is not in that
 * table is UNKNOWN, never guessed.
 */
export const CHAINLINK_REFERENCE_DIRECTORY =
  'https://reference-data-directory.vercel.app/feeds-mainnet.json';
export const CHAINLINK_REFERENCE_READ_AT = '2026-12-23T00:00:00Z';
/** PT read time of the directory refresh that resolved the four feeds below (m335). */
export const CHAINLINK_DIRECTORY_READ_AT_PT = '2026-12-24 06:48:19 PST';
export const CHAINLINK_DIRECTORY_TIMEOUT_MS = 10_000;

const PT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

/** The instant in California time, for example `2026-12-27 01:30:00 PST`. */
function ptTime(date) {
  const parts = PT_FORMAT.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

/**
 * Index every feed in one Chainlink reference data directory list by lower-case
 * feed address. One read of `feeds-mainnet.json` serves every feed lookup.
 */
export function indexChainlinkDirectory(directory) {
  const index = {};
  if (!Array.isArray(directory)) return index;
  for (const entry of directory) {
    if (entry === null || typeof entry !== 'object') continue;
    const address = String(entry.proxyAddress ?? entry.feedAddress ?? '').toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(address)) continue;
    const heartbeat = Number(entry.heartbeat);
    const threshold = Number(entry.threshold);
    index[address] = {
      address,
      name: String(entry.name ?? address),
      heartbeatSeconds: Number.isFinite(heartbeat) && heartbeat > 0 ? heartbeat : null,
      thresholdPercent: Number.isFinite(threshold) ? threshold : null,
    };
  }
  return index;
}

/**
 * One directory read for all Chainlink feeds. Fetches `feeds-mainnet.json` once
 * and returns both the raw feed list and the address index, with the UTC and
 * California read times. A failed read returns `ok: false` with the named
 * reason and an empty index: feeds stay UNKNOWN, never guessed.
 */
export async function readChainlinkDirectory(deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const timeoutMs = Math.max(100, deps.timeoutMs ?? CHAINLINK_DIRECTORY_TIMEOUT_MS);
  const url = deps.url ?? CHAINLINK_REFERENCE_DIRECTORY;
  const stamp = now();
  const base = {
    rows: [],
    index: {},
    readAtUtc: stamp.toISOString(),
    readAtPt: ptTime(stamp),
    source: url,
  };
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message.split('\n')[0] ?? error.message : String(error);
    return { ok: false, ...base, error: `request failed: ${detail}` };
  }
  if (!response.ok) {
    return { ok: false, ...base, error: `HTTP ${response.status}` };
  }
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, ...base, error: 'the body was not JSON' };
  }
  if (!Array.isArray(body)) {
    return { ok: false, ...base, error: 'the body was not a list of feeds' };
  }
  return { ok: true, ...base, rows: body, index: indexChainlinkDirectory(body), error: null };
}

/**
 * Sourced heartbeats and deviation thresholds, keyed by lower-case feed address.
 * Every entry names its source and read time. A feed not present here is
 * UNKNOWN: no heartbeat and no threshold are invented.
 */
export const CHAINLINK_HEARTBEATS = Object.freeze({
  '0x5424384b256154046e9667ddfaaa5e550145215e': { seconds: 3600, thresholdPercent: 0.5, source: 'Chainlink reference data directory, ETH / USD (Aave SVR), read 2026-12-23' },
  '0xb41e773f507f7a7ea890b1afb7d2b660c30c8b0a': { seconds: 3600, thresholdPercent: 0.5, source: 'Chainlink reference data directory, BTC / USD, read 2026-12-23' },
  '0xc7e9b623ed51f033b32ae7f1282b1ad62c28c183': { seconds: 3600, thresholdPercent: 1, source: 'Chainlink reference data directory, LINK / USD, read 2026-12-23' },
  '0x553303d460ee0afb37edff9be42922d8ff63220e': { seconds: 3600, thresholdPercent: 1, source: 'Chainlink reference data directory, UNI / USD, read 2026-12-23' },
  '0xf02c1e2a3b77c1cacc72f72b44f7d0a4c62e4a85': { seconds: 3600, thresholdPercent: 1, source: 'Chainlink reference data directory, AAVE / USD, read 2026-12-23' },
  '0x214ed9da11d2fbe465a6fc601a91e62ebec1a0d6': { seconds: 86400, thresholdPercent: 0.3, source: 'Chainlink reference data directory, XAU / USD, read 2026-12-23' },
  '0xcd627aa160a6fa45eb793d19ef54f5062f20f33f': { seconds: 86400, thresholdPercent: 1, source: 'Chainlink reference data directory, CRV / USD, read 2026-12-24 06:48:19 PST' },
  '0xdc3ea94cd0ac27d9a86c180091e7f78c683d3699': { seconds: 86400, thresholdPercent: 1, source: 'Chainlink reference data directory, SNX / USD, read 2026-12-24 06:48:19 PST' },
  '0x5c00128d4d1c2f4f652c267d7bcdd7ac99c16e16': { seconds: 86400, thresholdPercent: 2, source: 'Chainlink reference data directory, ENS / USD, read 2026-12-24 06:48:19 PST' },
  '0xc929ad75b72593967de83e7f7cda0493458261d9': { seconds: 86400, thresholdPercent: 1, source: 'Chainlink reference data directory, 1INCH / USD, read 2026-12-24 06:48:19 PST' },
  '0x66704dad467a7ca508b3be15865d9b9f3e186c90': { seconds: 86400, thresholdPercent: 0.5, source: 'Chainlink reference data directory, USDtb / USD, read 2026-12-24 06:48:19 PST' },
});

/** A feed address with no sourced heartbeat. */
export function heartbeatFor(feed) {
  const entry = CHAINLINK_HEARTBEATS[String(feed).toLowerCase()];
  if (entry === undefined) {
    return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: no sourced heartbeat or threshold' };
  }
  return { seconds: entry.seconds, thresholdPercent: entry.thresholdPercent, source: entry.source };
}

/**
 * Read heartbeat and threshold from a Chainlink reference data directory row.
 * Used only when the static table has no entry for the feed. A feed absent
 * from the directory stays UNKNOWN; no heartbeat is guessed (m330 fix).
 */
export function heartbeatFromDirectory(directory, feed, readAtPt = CHAINLINK_DIRECTORY_READ_AT_PT) {
  const needle = String(feed ?? '').toLowerCase();
  if (directory !== null && typeof directory === 'object' && !Array.isArray(directory)) {
    const hit = directory[needle];
    if (hit === undefined) {
      return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: feed absent from the Chainlink reference data directory' };
    }
    if (hit.heartbeatSeconds === null) {
      return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: directory row has no positive heartbeat' };
    }
    return {
      seconds: hit.heartbeatSeconds,
      thresholdPercent: hit.thresholdPercent,
      source: `Chainlink reference data directory, ${String(hit.name ?? feed)}, read ${readAtPt}`,
    };
  }
  if (!Array.isArray(directory)) {
    return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: directory not read' };
  }
  const row = directory.find((entry) => {
    if (entry === null || typeof entry !== 'object') return false;
    const address = String(entry.proxyAddress ?? entry.feedAddress ?? '').toLowerCase();
    return address !== '' && address === needle;
  });
  if (row === undefined) {
    return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: feed absent from the Chainlink reference data directory' };
  }
  const seconds = Number(row.heartbeat);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: directory row has no positive heartbeat' };
  }
  const threshold = Number(row.threshold);
  return {
    seconds,
    thresholdPercent: Number.isFinite(threshold) ? threshold : null,
    source: `Chainlink reference data directory, ${String(row.name ?? feed)}, read ${readAtPt}`,
  };
}

/** Age of a Chainlink answer in seconds. A future updatedAt is negative. */
export function chainlinkAgeSeconds(updatedAt, nowSeconds) {
  return Number(nowSeconds) - Number(updatedAt);
}

/**
 * Stale when the answer is too old or from the future. Returns null when the
 * heartbeat is not sourced, so the caller can report UNKNOWN instead of
 * guessing.
 */
export function chainlinkStale(ageSeconds, heartbeatSeconds) {
  if (heartbeatSeconds === null || heartbeatSeconds === undefined) return null;
  if (!Number.isFinite(heartbeatSeconds) || heartbeatSeconds <= 0) return null;
  if (!Number.isFinite(ageSeconds)) return null;
  return ageSeconds > heartbeatSeconds || ageSeconds < -60;
}

/** Scale a Chainlink answer to 8 decimals and return the gap to the Aave price in bps. */
export function chainlinkDeviationBps(aavePrice8, answer, decimals) {
  if (typeof aavePrice8 !== 'bigint' || aavePrice8 <= 0n) throw new Error('aave price must be a positive bigint');
  if (typeof answer !== 'bigint' || answer <= 0n) throw new Error('chainlink answer must be a positive bigint');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error('decimals must be an integer between 0 and 255');
  let linkUsd8;
  if (decimals === 8) linkUsd8 = answer;
  else if (decimals < 8) linkUsd8 = answer * 10n ** BigInt(8 - decimals);
  else linkUsd8 = answer / 10n ** BigInt(decimals - 8);
  const diff = linkUsd8 >= aavePrice8 ? linkUsd8 - aavePrice8 : aavePrice8 - linkUsd8;
  return Number((diff * 10000n) / aavePrice8);
}

/** Assets held as collateral or debt by one user, from Aave reserve data. */
export function heldAssetsFromReserveData(reserves, results) {
  const out = [];
  for (let i = 0; i < reserves.length; i += 1) {
    const result = results[i];
    if (result === undefined || result.status !== 'success') continue;
    const [aToken, stableDebt, variableDebt] = result.result;
    if (aToken > 0n || stableDebt > 0n || variableDebt > 0n) out.push(reserves[i]);
  }
  return out;
}

/**
 * Classify one feed read. A failed read is FAILED, a missing heartbeat is
 * UNKNOWN, a stale answer is STALE, a deviation above the sourced threshold is
 * DEVIATING, otherwise OK.
 */
export function classifyFeed(input) {
  const { readOk, error, updatedAt, nowSeconds, feed, aavePrice8, answer, decimals } = input;
  let hb = heartbeatFor(feed);
  if (hb.seconds === null && input.directory !== undefined) {
    hb = heartbeatFromDirectory(input.directory, feed, input.directoryReadAtPt);
  }
  if (!readOk) {
    return {
      status: 'FAILED',
      stale: true,
      ageSeconds: null,
      deviationBps: null,
      heartbeatSeconds: hb.seconds,
      thresholdPercent: hb.thresholdPercent,
      heartbeatSource: hb.source,
      error: error || 'feed read FAILED',
    };
  }
  const age = chainlinkAgeSeconds(updatedAt, nowSeconds);
  const stale = chainlinkStale(age, hb.seconds);
  let deviation = null;
  try {
    deviation = chainlinkDeviationBps(aavePrice8, answer, decimals);
  } catch {
    deviation = null;
  }
  const thresholdBps = hb.thresholdPercent === null ? null : Math.round(hb.thresholdPercent * 100);
  const deviating = thresholdBps !== null && deviation !== null && deviation > thresholdBps;
  let status = 'OK';
  if (stale === null) status = 'UNKNOWN';
  else if (stale === true) status = 'STALE';
  else if (deviating) status = 'DEVIATING';
  return {
    status,
    stale: stale === null ? null : stale,
    ageSeconds: age,
    deviationBps: deviation,
    heartbeatSeconds: hb.seconds,
    thresholdPercent: hb.thresholdPercent,
    thresholdBps,
    heartbeatSource: hb.source,
    error: null,
  };
}

function oracleRef(row) {
  const value = row?.feed ?? row?.asset ?? null;
  if (typeof value !== 'string' || value === '') return 'unknown feed';
  if (/^0x[0-9a-fA-F]{40}$/.test(value)) return `${value.slice(0, 10)}…`;
  return value;
}

/**
 * Turn one classified oracle feed row into a stale/deviation flag row with
 * one plain-word fix (m335). UNKNOWN on a non-collateral asset is reported as
 * UNKNOWN, not collateral (info), never as STALE or FAILED.
 */
export function oracleFeedFlag(row, options = {}) {
  const collateral = options.collateral !== false;
  const ref = oracleRef(row);
  const status = typeof row?.status === 'string' ? row.status : 'UNKNOWN';
  const ageSeconds = typeof row?.ageSeconds === 'number' ? row.ageSeconds : null;
  const deviationBps = typeof row?.deviationBps === 'number' ? row.deviationBps : null;
  const heartbeatSeconds = typeof row?.heartbeatSeconds === 'number' ? row.heartbeatSeconds : null;
  const thresholdPercent = typeof row?.thresholdPercent === 'number' ? row.thresholdPercent : null;
  const base = {
    feed: typeof row?.feed === 'string' ? row.feed : null,
    asset: typeof row?.asset === 'string' ? row.asset : null,
    status,
    ageSeconds,
    deviationBps,
    heartbeatSeconds,
    thresholdPercent,
    collateral,
  };
  if (status === 'OK') {
    return {
      ...base,
      flag: 'OK',
      level: 'info',
      message: `oracle OK for ${ref}: age ${ageSeconds === null ? 'not read' : `${ageSeconds} s`}, deviation ${deviationBps === null ? 'not read' : `${deviationBps} bps`}, heartbeat ${heartbeatSeconds === null ? 'not read' : `${heartbeatSeconds} s`}`,
      fix: null,
    };
  }
  if (status === 'STALE') {
    return {
      ...base,
      flag: 'STALE',
      level: 'error',
      message: `oracle STALE for ${ref}: age ${ageSeconds === null ? 'not read' : `${ageSeconds} s`} is above the sourced heartbeat ${heartbeatSeconds === null ? 'not read' : `${heartbeatSeconds} s`}`,
      fix: 'do not value collateral from a stale feed; use the Aave oracle price with a fresh pool mid and re-read',
    };
  }
  if (status === 'DEVIATING') {
    return {
      ...base,
      flag: 'DEVIATING',
      level: 'warn',
      message: `oracle DEVIATING for ${ref}: ${deviationBps === null ? 'deviation not read' : `${deviationBps} bps`} is above the ${thresholdPercent === null ? 'unknown' : `${thresholdPercent}%`} threshold`,
      fix: 're-quote the pool mid at the same block; the feed moved above its deviation threshold',
    };
  }
  if (status === 'FAILED') {
    return {
      ...base,
      flag: 'FAILED',
      level: 'warn',
      message: `oracle feed FAILED for ${ref}: ${typeof row?.error === 'string' && row.error !== '' ? row.error : 'feed read FAILED'}; the Aave oracle price read is a separate check and is never zero`,
      fix: 'read the adapter rate or underlying feed; the Aave oracle price read succeeded',
    };
  }
  if (!collateral) {
    return {
      ...base,
      flag: 'UNKNOWN_NOT_COLLATERAL',
      level: 'info',
      message: `oracle UNKNOWN, not collateral for ${ref}: no directory heartbeat and LT/bonus are 0; this asset cannot be seized as collateral`,
      fix: 'record the issuer heartbeat, or keep it marked UNKNOWN, not collateral',
    };
  }
  return {
    ...base,
    flag: 'UNKNOWN',
    level: 'warn',
    message: `oracle UNKNOWN for ${ref}: no sourced heartbeat, so stale cannot be told from fresh`,
    fix: 'read the heartbeat and threshold from the Chainlink reference data directory',
  };
}
