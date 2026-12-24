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
});

/** A feed address with no sourced heartbeat. */
export function heartbeatFor(feed) {
  const entry = CHAINLINK_HEARTBEATS[String(feed).toLowerCase()];
  if (entry === undefined) {
    return { seconds: null, thresholdPercent: null, source: 'UNKNOWN: no sourced heartbeat or threshold' };
  }
  return { seconds: entry.seconds, thresholdPercent: entry.thresholdPercent, source: entry.source };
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
  const hb = heartbeatFor(feed);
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
