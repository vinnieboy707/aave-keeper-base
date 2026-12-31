// PURPOSE: Read-only collateral price-shock calculation for the largest near-line accounts.
/**
 * Read-only collateral price-shock calculation for the largest near-line accounts.
 *
 * Single-asset fall: percent fall in one collateral asset's price alone that
 * takes health to exactly 1.00, with all other collateral prices flat.
 * Equal-percent fall: percent fall applied to every collateral asset at once.
 * Both use exact bigint math and explicitly include the debt side. Health is
 * compared in bigint, never float; a failed price read stays null, never zero;
 * an account with no collateral gets null, never a number.
 */
import { formatScaled } from './health-exact.js';
import { parseHealth18 } from './crossing-eta.js';

export const PRICE_SHOCK_SCHEMA = 'price-shock/v1';
export const HEALTH_ONE_RAW = 10n ** 18n;
export const PERCENT_SCALE = 1_000_000n;
export const FIVE_PERCENT_RAW = 5n * PERCENT_SCALE;
export const BIG_ACCOUNT_PREFIXES = ['0xdA43ccE1', '0xCA6869', '0xee282645', '0xBA20c11a', '0x32073633'] as const;
export const MIN_BIG_DEBT_USD = '1000000';
export const MAX_BIG_ACCOUNTS = 30;

export interface SelectedAccount {
  address: string;
  healthFactor: string;
  debtUsd: string;
  bonusUsd: string;
  source: 'targets-table' | 'full-discovery-json';
}

export interface RawPosition {
  asset: string;
  amount: string;
  stableDebt: string;
  varDebt: string;
  useColl: boolean;
}

export interface RawReserveConfig {
  decimals: number;
  ltv: number;
  liqThreshold: number;
}

export interface RawPrice {
  raw: string | null;
  host?: string;
  error?: string;
}

export interface RawAccountData {
  coll: string;
  debt: string;
  liq: string;
  ltv: string;
  hf: string;
  avail?: string;
}

export interface RawEMode {
  id: number;
  liqThreshold: number | null;
  ltv?: number | null;
  error?: string;
}

export interface PriceShockSnapshot {
  block: string;
  pool: string;
  dataProvider: string;
  oracle: string;
  multicall3: string;
  readAtUtc: string;
  readAtAmericaLosAngeles: string;
  sources: { targetsDoc: string; fullDiscoveryJson: string };
  hosts: Record<string, unknown>;
  selected: SelectedAccount[];
  accountData: Record<string, RawAccountData | null>;
  positions: Record<string, RawPosition[]>;
  configs: Record<string, RawReserveConfig>;
  prices: Record<string, RawPrice>;
  symbols: Record<string, string>;
  eMode: Record<string, RawEMode>;
  reservesRead: { count: number; ok: number; failed: number };
  oracleReads: { assets: number; ok: number; failed: number };
}

export interface CollateralShock {
  asset: string;
  symbol: string;
  amount: string;
  amountRaw: string;
  decimals: number;
  liquidationThresholdBps: number;
  effectiveLiquidationThresholdBps: number | null;
  priceRaw: string | null;
  priceUsd: string | null;
  priceStatus: 'OK' | 'FAILED';
  priceError: string | null;
  valueUsd: string | null;
  percentFallIfThisAssetFalls: string | null;
}

export interface PriceShockRow {
  rank: number | null;
  address: string;
  healthFactor: string;
  healthAtOrBelowOne: boolean;
  debtUsd: string;
  bonusUsd: string;
  source: string;
  eModeCategory: number;
  eModeLiquidationThresholdBps: number | null;
  totalCollateralBaseUsd: string | null;
  liquidationThresholdBps: number | null;
  collateral: CollateralShock[];
  biggestCollateralAsset: string | null;
  biggestCollateralSymbol: string | null;
  biggestCollateralAmount: string | null;
  percentFallSingleAsset: string | null;
  percentFallAllCollateral: string | null;
  confidenceNote: string | null;
}

export interface PriceShockResult {
  schema: typeof PRICE_SHOCK_SCHEMA;
  readOnly: true;
  assumptions: string[];
  sources: PriceShockSnapshot['sources'];
  block: string;
  pool: string;
  dataProvider: string;
  oracle: string;
  multicall3: string;
  readAtUtc: string;
  readAtAmericaLosAngeles: string;
  hosts: Record<string, unknown>;
  counts: {
    selected: number;
    within5PercentFall: number;
    priceReadFailures: number;
    oracleAssets: number;
    reserves: number;
    reserveCallsOk: number;
    reserveCallsFailed: number;
  };
  assetPrices: {
    asset: string;
    symbol: string;
    priceRaw: string | null;
    priceUsd: string | null;
    status: 'OK' | 'FAILED';
    error: string | null;
    host: string | null;
  }[];
  rows: PriceShockRow[];
}

function parseDecimalToRaw(value: string, decimals: number): bigint {
  const text = value.trim().replaceAll(',', '');
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error(`not an unsigned decimal: ${value}`);
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(whole) * 10n ** BigInt(decimals) + (fraction === '' ? 0n : BigInt(fraction.padEnd(decimals, '0').slice(0, decimals)));
}

function percentScaled6(percentRaw: bigint): string {
  return formatScaled(percentRaw, 6);
}

function parseTargetRows(docText: string): SelectedAccount[] {
  const lines = docText.split('\n');
  const rows: SelectedAccount[] = [];
  let section: 0 | 2 | 3 = 0;
  for (const line of lines) {
    if (line.startsWith('## 4. Table 2')) {
      section = 2;
      continue;
    }
    if (line.startsWith('## 5. Table 3')) {
      section = 3;
      continue;
    }
    if (line.startsWith('## 6. Limits')) section = 0;
    if (section === 0) continue;
    const match = /^\| `(0x[0-9a-fA-F]{40})` \| `([0-9.]+)` \| ([0-9,.]+) \| ([0-9,.]+) \|/.exec(line);
    if (match === null) continue;
    rows.push({
      address: match[1]!,
      healthFactor: match[2]!,
      debtUsd: match[3]!.replaceAll(',', ''),
      bonusUsd: match[4]!.replaceAll(',', ''),
      source: 'targets-table',
    });
  }
  return rows;
}

/** Top 30 by debt (health <= 1.05, debt >= $1,000,000) from Tables 2 and 3, plus the five named accounts. */
export function selectShockAccounts(
  targetsDoc: string,
  fullDiscovery: { borrowers: readonly { address: string; healthFactor: string; debtUsd: string; bonusUsd: string }[] },
): SelectedAccount[] {
  const tableRows = parseTargetRows(targetsDoc).filter(
    (row) => parseHealth18(row.healthFactor) <= 1_050_000_000_000_000_000n && parseDecimalToRaw(row.debtUsd, 8) >= 1_000_000n * 10n ** 8n,
  );
  tableRows.sort((a, b) => {
    const debtA = parseDecimalToRaw(a.debtUsd, 8);
    const debtB = parseDecimalToRaw(b.debtUsd, 8);
    if (debtA !== debtB) return debtA > debtB ? -1 : 1;
    return a.address.toLowerCase().localeCompare(b.address.toLowerCase());
  });
  const top = tableRows.slice(0, MAX_BIG_ACCOUNTS);
  const selected = new Map<string, SelectedAccount>();
  for (const row of top) selected.set(row.address.toLowerCase(), row);
  for (const prefix of BIG_ACCOUNT_PREFIXES) {
    const key = prefix.toLowerCase();
    if ([...selected.keys()].some((address) => address.startsWith(key))) continue;
    const found = fullDiscovery.borrowers.find((row) => row.address.toLowerCase().startsWith(key));
    if (found === undefined) throw new Error(`named account ${prefix} is in neither selected tables nor the committed full discovery JSON`);
    selected.set(found.address.toLowerCase(), {
      address: found.address,
      healthFactor: found.healthFactor,
      debtUsd: found.debtUsd,
      bonusUsd: found.bonusUsd,
      source: 'full-discovery-json',
    });
  }
  return [...selected.values()];
}

function rowSortKey(row: PriceShockRow): bigint | null {
  if (row.percentFallAllCollateral === null) return null;
  const raw = row.percentFallAllCollateral.replace('.', '');
  return /^\d+$/.test(raw) ? BigInt(raw) : null;
}

/** Pure calculation from the saved snapshot: no network, no send, no key. */
export function computePriceShock(snapshot: PriceShockSnapshot): PriceShockResult {
  const rows: PriceShockRow[] = snapshot.selected.map((account) => {
    const address = account.address.toLowerCase();
    const healthRaw = parseHealth18(account.healthFactor, `health factor for ${address}`);
    const healthFactor = formatScaled(healthRaw, 18);
    const healthAtOrBelowOne = healthRaw <= HEALTH_ONE_RAW;
    const debtUsd = formatScaled(parseDecimalToRaw(account.debtUsd, 8), 8);
    const bonusUsd = formatScaled(parseDecimalToRaw(account.debtUsd, 8) * 5n, 10);
    const chain = snapshot.accountData[address] ?? null;
    const eMode = snapshot.eMode[address] ?? { id: 0, liqThreshold: null };
    const positions = (snapshot.positions[address] ?? []).filter((pos) => pos.useColl && BigInt(pos.amount) > 0n);
    const notes: string[] = [];
    if (chain === null) notes.push('account data read failed');
    let percentAll: string | null = null;
    let totalCollateralBaseUsd: string | null = null;
    let liquidationThresholdBps: number | null = null;
    let excessWeighted = 0n;
    let weightedTotal = 0n;
    let canComputeTotals = false;
    if (chain !== null && /^\d+$/.test(chain.coll) && /^\d+$/.test(chain.debt) && /^\d+$/.test(chain.liq)) {
      const collBase = BigInt(chain.coll);
      const debtBase = BigInt(chain.debt);
      const liqBps = BigInt(chain.liq);
      totalCollateralBaseUsd = formatScaled(collBase, 8);
      liquidationThresholdBps = Number(liqBps);
      weightedTotal = collBase * liqBps;
      const debtWeighted = debtBase * 10_000n; // the debt side is explicit
      excessWeighted = weightedTotal - debtWeighted;
      canComputeTotals = weightedTotal > 0n;
      if (healthAtOrBelowOne) {
        percentAll = positions.length === 0 ? null : percentScaled6(0n);
      } else if (weightedTotal > 0n && excessWeighted > 0n) {
        percentAll = percentScaled6((excessWeighted * 100n * PERCENT_SCALE) / weightedTotal);
      } else if (weightedTotal > 0n) {
        percentAll = percentScaled6(0n);
      }
    } else if (chain !== null) {
      notes.push('account data malformed');
    }
    if (eMode.error !== undefined) notes.push(`eMode read failed: ${eMode.error}`);

    const collateral: CollateralShock[] = positions.map((pos) => {
      const asset = pos.asset.toLowerCase();
      const cfg = snapshot.configs[asset];
      const price = snapshot.prices[asset];
      const symbol = snapshot.symbols[asset] ?? asset;
      const amountRaw = BigInt(pos.amount);
      const decimals = cfg?.decimals ?? 0;
      const amount = cfg === undefined ? pos.amount : formatScaled(amountRaw, cfg.decimals);
      const priceRaw = price !== undefined && typeof price.raw === 'string' && /^\d+$/.test(price.raw) && BigInt(price.raw) > 0n ? price.raw : null;
      const priceUsd = priceRaw === null ? null : formatScaled(BigInt(priceRaw), 8);
      const priceStatus: 'OK' | 'FAILED' = priceRaw === null ? 'FAILED' : 'OK';
      const priceError = priceRaw === null ? (price?.error ?? 'oracle returned no price') : null;
      if (priceRaw === null) notes.push(`oracle read failed for ${symbol} (${asset})`);
      const effectiveLiq =
        eMode.id !== 0 && eMode.liqThreshold !== null ? eMode.liqThreshold : cfg?.liqThreshold ?? null;
      if (cfg === undefined) notes.push(`reserve configuration missing for ${symbol} (${asset})`);
      if (effectiveLiq === null) notes.push(`liquidation threshold missing for ${symbol} (${asset})`);
      const valueRaw = priceRaw === null || cfg === undefined ? null : (amountRaw * BigInt(priceRaw)) / 10n ** BigInt(decimals);
      let percentAsset: string | null = null;
      if (!canComputeTotals || chain === null) {
        percentAsset = null;
      } else if (healthAtOrBelowOne) {
        percentAsset = percentScaled6(0n);
      } else if (priceRaw === null || effectiveLiq === null || cfg === undefined || excessWeighted <= 0n) {
        percentAsset = null;
      } else {
        const denominator = amountRaw * BigInt(priceRaw) * BigInt(effectiveLiq); // weighted base*bps*10^decimals
        if (denominator > 0n) {
          percentAsset = percentScaled6((excessWeighted * 100n * PERCENT_SCALE * 10n ** BigInt(decimals)) / denominator);
        }
      }
      return {
        asset,
        symbol,
        amount,
        amountRaw: amountRaw.toString(),
        decimals,
        liquidationThresholdBps: cfg?.liqThreshold ?? 0,
        effectiveLiquidationThresholdBps: effectiveLiq,
        priceRaw,
        priceUsd,
        priceStatus,
        priceError,
        valueUsd: valueRaw === null ? null : formatScaled(valueRaw, 8),
        percentFallIfThisAssetFalls: percentAsset,
      };
    });

    const rankedCollateral = [...collateral].sort((a, b) => {
      const valueA = a.valueUsd === null ? -1n : BigInt(a.valueUsd.replace('.', ''));
      const valueB = b.valueUsd === null ? -1n : BigInt(b.valueUsd.replace('.', ''));
      if (valueA !== valueB) return valueA > valueB ? -1 : 1;
      return a.asset.localeCompare(b.asset);
    });
    const biggest = rankedCollateral[0] ?? null;
    if (collateral.length === 0) {
      notes.push('no collateral');
      percentAll = null;
    }
    const row: PriceShockRow = {
      rank: null,
      address,
      healthFactor,
      healthAtOrBelowOne,
      debtUsd,
      bonusUsd,
      source: account.source,
      eModeCategory: eMode.id,
      eModeLiquidationThresholdBps: eMode.id === 0 ? null : eMode.liqThreshold,
      totalCollateralBaseUsd,
      liquidationThresholdBps,
      collateral,
      biggestCollateralAsset: biggest?.asset ?? null,
      biggestCollateralSymbol: biggest?.symbol ?? null,
      biggestCollateralAmount: biggest?.amount ?? null,
      percentFallSingleAsset: biggest?.percentFallIfThisAssetFalls ?? null,
      percentFallAllCollateral: percentAll,
      confidenceNote: notes.length === 0 ? null : notes.join('; '),
    };
    return row;
  });

  rows.sort((a, b) => {
    const keyA = rowSortKey(a);
    const keyB = rowSortKey(b);
    if (keyA === null && keyB !== null) return 1;
    if (keyA !== null && keyB === null) return -1;
    if (keyA !== null && keyB !== null && keyA !== keyB) return keyA < keyB ? -1 : 1;
    const debtA = parseDecimalToRaw(a.debtUsd, 8);
    const debtB = parseDecimalToRaw(b.debtUsd, 8);
    if (debtA !== debtB) return debtA > debtB ? -1 : 1;
    return a.address.localeCompare(b.address);
  });
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });

  const assetSet = new Set<string>();
  for (const row of rows) for (const item of row.collateral) assetSet.add(item.asset);
  const assetPrices = [...assetSet].sort().map((asset) => {
    const price = snapshot.prices[asset];
    const raw = price !== undefined && typeof price.raw === 'string' && /^\d+$/.test(price.raw) && BigInt(price.raw) > 0n ? price.raw : null;
    return {
      asset,
      symbol: snapshot.symbols[asset] ?? asset,
      priceRaw: raw,
      priceUsd: raw === null ? null : formatScaled(BigInt(raw), 8),
      status: (raw === null ? 'FAILED' : 'OK') as 'OK' | 'FAILED',
      error: raw === null ? (price?.error ?? 'oracle returned no price') : null,
      host: price?.host ?? null,
    };
  });
  const within5PercentFall = rows.filter((row) => {
    const key = rowSortKey(row);
    return key !== null && key <= FIVE_PERCENT_RAW;
  }).length;
  const priceReadFailures = assetPrices.filter((item) => item.status === 'FAILED').length;

  return {
    schema: PRICE_SHOCK_SCHEMA,
    readOnly: true,
    assumptions: [
      'Single-asset fall: percent fall in that one asset price that brings health to exactly 1.00 while every other collateral price stays flat.',
      'Equal-percent fall across all collateral: the same percent fall applied to every collateral asset held by the account at once.',
      'Assumes the debt asset price and the interest rate stay flat.',
      'Assumes health moves linearly with collateral value in the Aave formula: health = (collateral value * liquidation threshold) / debt.',
      'Uses the eMode category liquidation threshold when the account is in eMode; otherwise the reserve liquidation threshold.',
    ],
    sources: snapshot.sources,
    block: snapshot.block,
    pool: snapshot.pool,
    dataProvider: snapshot.dataProvider,
    oracle: snapshot.oracle,
    multicall3: snapshot.multicall3,
    readAtUtc: snapshot.readAtUtc,
    readAtAmericaLosAngeles: snapshot.readAtAmericaLosAngeles,
    hosts: snapshot.hosts,
    counts: {
      selected: rows.length,
      within5PercentFall,
      priceReadFailures,
      oracleAssets: assetPrices.length,
      reserves: snapshot.reservesRead.count,
      reserveCallsOk: snapshot.reservesRead.ok,
      reserveCallsFailed: snapshot.reservesRead.failed,
    },
    assetPrices,
    rows,
  };
}

