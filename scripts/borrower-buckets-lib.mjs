// PURPOSE: Operator script that runs borrower buckets lib for aave-keeper-base.
/**
 * Shared read-only helpers for the borrower-buckets scripts: loading the scan
 * and enrichment checkpoints, decoding reserve configuration words, building
 * each account's collateral and debt positions, and choosing the best usable
 * collateral at the planned close size.
 *
 * No network, no key, no signing, no state write.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export const EXPECTED_DIGEST = '0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388';
export const LIST_GZ = 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz';
export const SCAN_CHECKPOINT = 'state/borrowers-buckets/scan-checkpoint.json';
export const ENRICH_CHECKPOINT = 'state/borrowers-buckets/enrich-checkpoint.json';
export const HEALTH_ONE_RAW = 10n ** 18n;
export const MAX_HEALTH_RAW = (1n << 256n) - 1n;
export const MS_PER_HOUR = 3_600_000n;

/** A known name for the one reserve whose symbol() returns bytes32 (MKR). */
const SYMBOL_FALLBACK = new Map([['0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2', 'MKR']]);

export function lower(value) {
  return String(value).toLowerCase();
}

export function formatScaled(raw, decimals) {
  if (typeof raw !== 'bigint' || raw < 0n) throw new Error(`raw value must be a non-negative bigint, got ${String(raw)}`);
  const text = raw.toString().padStart(decimals + 1, '0');
  return decimals === 0 ? text : `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

export function loadScanAndEnrich(root = process.cwd()) {
  const cp = JSON.parse(readFileSync(join(root, SCAN_CHECKPOINT), 'utf8'));
  if (cp.digest !== EXPECTED_DIGEST) throw new Error('FAILED scan checkpoint digest mismatch');
  const enrich = JSON.parse(readFileSync(join(root, ENRICH_CHECKPOINT), 'utf8'));
  if (enrich.digest !== EXPECTED_DIGEST) throw new Error('FAILED enrich checkpoint digest mismatch');
  if (enrich.block !== cp.b1.number) throw new Error(`FAILED enrich block ${enrich.block} vs scan B1 ${cp.b1.number}`);
  const raw = gunzipSync(readFileSync(join(root, LIST_GZ))).toString('utf8');
  const addrs = [...new Set(raw.split('\n').map((line) => line.trim().toLowerCase()).filter((line) => line !== ''))].sort();
  if (addrs.length !== cp.count) throw new Error(`FAILED borrower count ${addrs.length} vs checkpoint ${cp.count}`);
  const digest = `0x${createHash('sha256').update(addrs.join('\n')).digest('hex')}`;
  if (digest !== EXPECTED_DIGEST) throw new Error(`FAILED borrower digest ${digest}`);
  const BATCH = 250;
  const rows = (pass) => {
    const done = cp.passes[String(pass)].done;
    const out = {};
    for (const [key, entry] of Object.entries(done)) {
      const start = Number(key) * BATCH;
      entry.rows.forEach((row, offset) => {
        out[addrs[start + offset]] = row;
      });
    }
    return out;
  };
  return { cp, enrich, addrs, r0: rows(0), r1: rows(1) };
}

export function bucketOf(scan, address) {
  const a0 = scan.r0[address];
  const a1 = scan.r1[address];
  if (!a0 || !a1 || a0.ok !== true || a1.ok !== true) return 'FAILED';
  const debt = BigInt(a1.d);
  const h1 = BigInt(a1.h);
  const h0 = BigInt(a0.h);
  if (debt === 0n) return 'D_zero_debt';
  if (h1 < HEALTH_ONE_RAW) return 'A';
  if (h0 === MAX_HEALTH_RAW || BigInt(a0.d) === 0n) return 'D_prior_zero_debt';
  if (h0 <= h1) return 'D_flat_or_rising';
  const etaHours = Number(h1 - HEALTH_ONE_RAW) / Number(h0 - h1);
  if (etaHours <= 168) return 'B7';
  if (etaHours <= 720) return 'B30';
  return 'C';
}

/** Decode the Aave V3 ReserveConfigurationMap word. */
export function decodeReserveConfig(raw) {
  const v = BigInt(raw);
  return {
    ltv: Number((v >> 0n) & 0xffffn),
    liquidationThreshold: Number((v >> 16n) & 0xffffn),
    bonusBps: Number((v >> 32n) & 0xffffn),
    decimals: Number((v >> 48n) & 0xffn),
    active: ((v >> 56n) & 1n) === 1n,
    frozen: ((v >> 57n) & 1n) === 1n,
    borrowing: ((v >> 58n) & 1n) === 1n,
    stableBorrowing: ((v >> 59n) & 1n) === 1n,
    paused: ((v >> 60n) & 1n) === 1n,
    reserveFactor: Number((v >> 64n) & 0xffffn),
    borrowCap: Number((v >> 80n) & 0xffffn),
    supplyCap: Number((v >> 116n) & 0xffffn),
    liquidationProtocolFeeBps: Number((v >> 152n) & 0xffffn),
    emodeCategory: Number((v >> 168n) & 0xffn),
  };
}

export function reservesList(enrich) {
  return enrich.globals.reserves.map((row, index) => {
    const cfg = decodeReserveConfig(row.configRaw);
    return {
      index,
      asset: row.asset,
      symbol: row.symbol ?? SYMBOL_FALLBACK.get(lower(row.asset)) ?? `UNKNOWN_${lower(row.asset).slice(0, 8)}`,
      decimals: row.decimals ?? cfg.decimals,
      price8: BigInt(row.price8),
      source: row.source,
      ...cfg,
    };
  });
}

/**
 * Turn the user's configuration bits and reserve balance rows into collateral
 * and debt positions valued in Aave base currency (8-decimal USD).
 */
export function accountPositions(enrich, reserves, address, info) {
  const config = BigInt(info.config);
  const emode = Number(info.emode);
  const emodeBonusBps = emode !== 0 && enrich.globals.emodes[String(emode)] ? Number(enrich.globals.emodes[String(emode)].liquidationBonus) : null;
  const collateral = [];
  const debt = [];
  for (let i = 0; i < reserves.length; i += 1) {
    const bits = Number((config >> BigInt(2 * i)) & 3n);
    if (bits === 0) continue;
    const reserve = reserves[i];
    const row = enrich.reserveData[`${address}:${i}`];
    if (!row || row.ok !== true) continue;
    const at = BigInt(row.aToken);
    const stable = BigInt(row.stableDebt);
    const variable = BigInt(row.variableDebt);
    const unit = 10n ** BigInt(reserve.decimals);
    if ((bits & 2) !== 0 && at > 0n && row.usageAsCollateral === true) {
      const usdBase = (at * reserve.price8) / unit;
      const bonusBps = emode !== 0 && emodeBonusBps !== null && emodeBonusBps !== 0 ? emodeBonusBps : reserve.bonusBps;
      const grossBonusPct = (bonusBps - 10000) / 100;
      const netRatePct = bonusBps <= 10000 ? 0 : ((bonusBps - 10000) * (10000 - reserve.liquidationProtocolFeeBps)) / 1_000_000;
      collateral.push({
        index: i,
        asset: reserve.asset,
        symbol: reserve.symbol,
        decimals: reserve.decimals,
        price8: reserve.price8,
        amountRaw: at,
        usdBase,
        usd: Number(usdBase) / 1e8,
        bonusBps,
        reserveBonusBps: reserve.bonusBps,
        emodeBonusBps,
        grossBonusPct,
        netRatePct,
        frozen: reserve.frozen,
        paused: reserve.paused,
        emodeOverridden: emode !== 0 && emodeBonusBps !== null && emodeBonusBps !== 0 && emodeBonusBps < reserve.bonusBps,
      });
    }
    if ((bits & 1) !== 0 && stable + variable > 0n) {
      const amountRaw = stable + variable;
      const usdBase = (amountRaw * reserve.price8) / unit;
      debt.push({
        index: i,
        asset: reserve.asset,
        symbol: reserve.symbol,
        decimals: reserve.decimals,
        price8: reserve.price8,
        amountRaw,
        stableRaw: stable,
        variableRaw: variable,
        usdBase,
        usd: Number(usdBase) / 1e8,
      });
    }
  }
  collateral.sort((a, b) => (b.netRatePct - a.netRatePct) || (b.usd - a.usd) || a.symbol.localeCompare(b.symbol));
  debt.sort((a, b) => (b.usd - a.usd) || a.symbol.localeCompare(b.symbol));
  return { emode, emodeBonusBps, collateral, debt };
}

/**
 * Planned close size and best usable collateral for one account.
 * Close factor is 1.0 when HF <= 0.95 or the chosen collateral holding or the
 * largest debt position is below $2,000; otherwise 0.5.
 */
export function planLiquidation(scan, address, positions) {
  const a1 = scan.r1[address];
  const debtBase = BigInt(a1.d);
  const healthRaw = BigInt(a1.h);
  const health = Number(healthRaw) / 1e18;
  const largestDebt = positions.debt[0] ?? null;
  const topRate = positions.collateral[0] ?? null;
  if (largestDebt === null || topRate === null) {
    return { ok: false, error: 'no debt or no collateral position' };
  }
  const fullClose =
    healthRaw <= 950_000_000_000_000_000n ||
    largestDebt.usdBase < 2000n * 100_000_000n ||
    topRate.usdBase < 2000n * 100_000_000n;
  const closeFactor = fullClose ? 1 : 0.5;
  const repayBase = fullClose ? debtBase : debtBase / 2n;
  const repayUsd = Number(repayBase) / 1e8;
  // Pick the highest net-rate holding that can cover the seizure at the planned size.
  let chosen = null;
  for (const holding of positions.collateral) {
    const seizedBase = (repayBase * BigInt(Math.round((100 + holding.netRatePct) * 1_000_000))) / 100_000_000n;
    if (holding.usdBase >= seizedBase) {
      chosen = { holding, seizedBase, capacityCover: true };
      break;
    }
  }
  if (chosen === null) {
    const holding = [...positions.collateral].sort((a, b) => (b.usdBase > a.usdBase ? 1 : b.usdBase < a.usdBase ? -1 : 0))[0];
    const seizedBase = (repayBase * BigInt(Math.round((100 + holding.netRatePct) * 1_000_000))) / 100_000_000n;
    chosen = { holding, seizedBase, capacityCover: false };
  }
  const { holding, seizedBase, capacityCover } = chosen;
  const netRatePct = holding.netRatePct;
  const seizedUsd = Number(seizedBase) / 1e8;
  // Token units of the seized collateral at the Aave oracle price.
  const amountIn = (seizedBase * 10n ** BigInt(holding.decimals)) / holding.price8;
  const sameAsset = positions.debt.length === 1 && lower(positions.debt[0].asset) === lower(holding.asset);
  return {
    ok: true,
    health,
    closeFactor,
    fullClose,
    repayBase,
    repayUsd,
    chosen: holding,
    seizedBase,
    seizedUsd,
    amountIn: amountIn > 0n ? amountIn : 1n,
    amountInDustFallback: amountIn === 0n,
    capacityCover,
    netRatePct,
    sameAsset,
    largestDebt,
  };
}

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
