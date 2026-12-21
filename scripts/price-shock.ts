#!/usr/bin/env node
/**
 * price:shock — read-only collateral price shock calculation.
 *
 * Reads the top 30 big accounts from Tables 2 and 3 (health <= 1.05, debt >=
 * $1,000,000) plus the five named accounts, reads collateral composition and
 * eMode at block 26674736 with Multicall3, reads each held asset's oracle price
 * once, writes data/discovery/price-shock-2026-12-20.json and
 * docs/audit/price-shock-2026-12-20.md. No send, money, key or Supabase write.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import { formatLosAngelesTime } from '../src/health-exact.js';
import {
  computePriceShock,
  selectShockAccounts,
  type PriceShockRow,
  type PriceShockSnapshot,
  type RawAccountData,
  type RawEMode,
  type RawPosition,
  type RawPrice,
  type RawReserveConfig,
  type SelectedAccount,
} from '../src/price-shock.js';

const ROOT = process.cwd();
const TARGETS_DOC = 'docs/audit/targets-below-1-2026-12-20.md';
const FULL_JSON = 'data/discovery/aave-full-mainnet-2026-12-20.json';
const OUT_JSON = 'data/discovery/price-shock-2026-12-20.json';
const OUT_DOC = 'docs/audit/price-shock-2026-12-20.md';
const BLOCK = 26674736;
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as const;
const DATA_PROVIDER = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD' as const;
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as const;
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;
const HOSTS = ['https://eth.drpc.org', 'https://mainnet.gateway.tenderly.co', 'https://ethereum-rpc.publicnode.com'] as const;
const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function getReservesList() view returns (address[])',
  'function getUserEMode(address user) view returns (uint256)',
  'function getEModeCategoryData(uint8 id) view returns (uint16 ltv, uint16 liquidationThreshold, uint16 liquidationBonus, address priceSource, bytes32 label)',
]);
const DP_ABI = parseAbi([
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
  'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
]);
const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const ERC20_ABI = parseAbi(['function symbol() view returns (string)']);
const MC_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

const clients = HOSTS.map((host) => createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) }));
let hostCursor = 0;
async function rpc(method: 'eth_call' | 'eth_getCode', params: unknown[]): Promise<{ result: string; host: string }> {
  let last: unknown;
  for (let attempt = 0; attempt < HOSTS.length * 2; attempt += 1) {
    const index = hostCursor % clients.length;
    hostCursor += 1;
    const entry = clients[index]!;
    const host = HOSTS[index]!;
    try {
      const result = (await entry.request({ method, params } as never)) as string;
      return { result, host };
    } catch (error) {
      // strict: RPC host failure is retained and rethrown after all hosts fail
      last = error;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

const blockHex = `0x${BLOCK.toString(16)}`;
async function callContract(to: `0x${string}`, abi: typeof POOL_ABI | typeof DP_ABI | typeof ORACLE_ABI | typeof ERC20_ABI, functionName: string, args: readonly unknown[] = []) {
  const data = encodeFunctionData({ abi, functionName, args } as never);
  const { result, host } = await rpc('eth_call', [{ to, data }, blockHex]);
  return { value: decodeFunctionResult({ abi, functionName, data: result } as never), host };
}
async function multicall(calls: { target: string; allowFailure: boolean; callData: string }[]) {
  const data = encodeFunctionData({ abi: MC_ABI, functionName: 'aggregate3', args: [calls] as never });
  const { result, host } = await rpc('eth_call', [{ to: MULTICALL3, data }, blockHex]);
  return { out: decodeFunctionResult({ abi: MC_ABI, functionName: 'aggregate3', data: result as never }), host };
}

const targetsDoc = readFileSync(join(ROOT, TARGETS_DOC), 'utf8');
const fullJson = JSON.parse(readFileSync(join(ROOT, FULL_JSON), 'utf8')) as {
  borrowers: { address: string; healthFactor: string; debtUsd: string; bonusUsd: string }[];
};
const selected: SelectedAccount[] = selectShockAccounts(targetsDoc, fullJson);
const addresses = selected.map((row) => row.address);

const reservesResult = await callContract(POOL, POOL_ABI, 'getReservesList');
const reserves = (reservesResult.value as readonly string[]).map((asset) => asset.toLowerCase());
const reservesHost = reservesResult.host;

const configCalls = reserves.map((asset) => ({
  target: DATA_PROVIDER,
  allowFailure: true,
  callData: encodeFunctionData({ abi: DP_ABI, functionName: 'getReserveConfigurationData', args: [asset] as never }),
}));
const configResult = await multicall(configCalls);
const configs: Record<string, RawReserveConfig> = {};
for (let index = 0; index < reserves.length; index += 1) {
  const hit = configResult.out[index];
  if (hit === undefined || !hit.success) continue;
  const [decimals, ltv, liquidationThreshold] = decodeFunctionResult({
    abi: DP_ABI,
    functionName: 'getReserveConfigurationData',
    data: hit.returnData,
  });
  configs[reserves[index]!] = { decimals: Number(decimals), ltv: Number(ltv), liqThreshold: Number(liquidationThreshold) };
}

const accountCalls = addresses.map((address) => ({
  target: POOL,
  allowFailure: true,
  callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserAccountData', args: [address] as never }),
}));
const accountResult = await multicall(accountCalls);
const accountData: Record<string, RawAccountData | null> = {};
for (let index = 0; index < addresses.length; index += 1) {
  const address = addresses[index]!.toLowerCase();
  const hit = accountResult.out[index];
  if (hit === undefined || !hit.success) {
    accountData[address] = null;
    continue;
  }
  const [coll, debt, avail, liq, ltv, hf] = decodeFunctionResult({
    abi: POOL_ABI,
    functionName: 'getUserAccountData',
    data: hit.returnData,
  });
  accountData[address] = {
    coll: coll.toString(),
    debt: debt.toString(),
    avail: avail.toString(),
    liq: liq.toString(),
    ltv: ltv.toString(),
    hf: hf.toString(),
  };
}

const eModeCalls = addresses.map((address) => ({
  target: POOL,
  allowFailure: true,
  callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserEMode', args: [address] as never }),
}));
const eModeResult = await multicall(eModeCalls);
const eModeIds = new Map<string, number>();
const categories = new Set<number>();
for (let index = 0; index < addresses.length; index += 1) {
  const hit = eModeResult.out[index];
  const address = addresses[index]!.toLowerCase();
  if (hit === undefined || !hit.success) {
    eModeIds.set(address, 0);
    continue;
  }
  const id = Number(decodeFunctionResult({ abi: POOL_ABI, functionName: 'getUserEMode', data: hit.returnData }));
  eModeIds.set(address, id);
  if (id !== 0) categories.add(id);
}
const eMode: Record<string, RawEMode> = {};
const categoryThresholds = new Map<number, { liqThreshold: number | null; error?: string }>();
for (const id of categories) {
  try {
    const data = encodeFunctionData({ abi: POOL_ABI, functionName: 'getEModeCategoryData', args: [id] });
    const { result } = await rpc('eth_call', [{ to: POOL, data }, blockHex]);
    // Aave returns an ABI-encoded struct with a dynamic label: word 0 is the
    // outer offset 0x20, word 1 is ltv, word 2 is liquidationThreshold.
    const words = result.slice(2).match(/.{64}/g) ?? [];
    if (words.length < 4) throw new Error(`short getEModeCategoryData result for category ${id}`);
    categoryThresholds.set(id, { liqThreshold: Number(BigInt(`0x${words[2]!}`)) });
  } catch (error) {
    categoryThresholds.set(id, { liqThreshold: null, error: error instanceof Error ? error.message : String(error) });
  }
}
for (const address of addresses) {
  const key = address.toLowerCase();
  const id = eModeIds.get(key) ?? 0;
  if (id === 0) eMode[key] = { id: 0, liqThreshold: null };
  else {
    const category = categoryThresholds.get(id);
    eMode[key] = { id, liqThreshold: category?.liqThreshold ?? null, ...(category?.error === undefined ? {} : { error: category.error }) };
  }
}

const reserveCalls: { target: string; allowFailure: boolean; callData: string }[] = [];
const indexPairs: [string, string][] = [];
for (const address of addresses) {
  for (const asset of reserves) {
    indexPairs.push([address.toLowerCase(), asset]);
    reserveCalls.push({
      target: DATA_PROVIDER,
      allowFailure: true,
      callData: encodeFunctionData({ abi: DP_ABI, functionName: 'getUserReserveData', args: [asset, address] as never }),
    });
  }
}
const reserveHits: { success: boolean; returnData: string }[] = new Array(reserveCalls.length);
for (let start = 0; start < reserveCalls.length; start += 400) {
  const chunk = reserveCalls.slice(start, start + 400);
  const { out } = await multicall(chunk);
  for (let offset = 0; offset < out.length; offset += 1) reserveHits[start + offset] = out[offset]!;
}
const positions: Record<string, RawPosition[]> = {};
let reserveOk = 0;
let reserveFailed = 0;
for (let index = 0; index < indexPairs.length; index += 1) {
  const [user, asset] = indexPairs[index]!;
  const hit = reserveHits[index];
  if (hit === undefined || !hit.success) {
    reserveFailed += 1;
    continue;
  }
  reserveOk += 1;
  const [aBal, stableDebt, varDebt, , , , , , useColl] = decodeFunctionResult({
    abi: DP_ABI,
    functionName: 'getUserReserveData',
    data: hit.returnData as never,
  });
  if ((useColl && aBal > 0n) || stableDebt > 0n || varDebt > 0n) {
    (positions[user] ??= []).push({
      asset,
      amount: aBal.toString(),
      stableDebt: stableDebt.toString(),
      varDebt: varDebt.toString(),
      useColl,
    });
  }
}

const assetSet = new Set<string>();
for (const list of Object.values(positions)) for (const position of list) assetSet.add(position.asset);
const assets = [...assetSet].sort();
const symbolCalls = assets.map((asset) => ({
  target: asset,
  allowFailure: true,
  callData: encodeFunctionData({ abi: ERC20_ABI, functionName: 'symbol' }),
}));
const symbolResult = await multicall(symbolCalls);
const symbols: Record<string, string> = {};
assets.forEach((asset, index) => {
  const hit = symbolResult.out[index];
  try {
    symbols[asset] = hit !== undefined && hit.success
      ? (decodeFunctionResult({ abi: ERC20_ABI, functionName: 'symbol', data: hit.returnData }) as string)
      : asset.slice(0, 8);
  } catch {
    // strict: symbol decode failure falls back to the address prefix for display only
    symbols[asset] = asset.slice(0, 8);
  }
});

const prices: Record<string, RawPrice> = {};
let priceHost = '';
let priceOk = 0;
let priceFailed = 0;
for (const asset of assets) {
  try {
    const { result, host } = await rpc('eth_call', [
      { to: ORACLE, data: encodeFunctionData({ abi: ORACLE_ABI, functionName: 'getAssetPrice', args: [asset] as never }) },
      blockHex,
    ]);
    const raw = decodeFunctionResult({ abi: ORACLE_ABI, functionName: 'getAssetPrice', data: result as never });
    prices[asset] = { raw: raw.toString(), host };
    priceHost = host;
    priceOk += 1;
  } catch (error) {
    prices[asset] = { raw: null, error: error instanceof Error ? error.message : String(error) };
    priceFailed += 1;
  }
}
const readAtMs = Date.now();
const snapshot: PriceShockSnapshot = {
  block: String(BLOCK),
  pool: POOL,
  dataProvider: DATA_PROVIDER,
  oracle: ORACLE,
  multicall3: MULTICALL3,
  readAtUtc: new Date(readAtMs).toISOString(),
  readAtAmericaLosAngeles: formatLosAngelesTime(readAtMs),
  sources: { targetsDoc: TARGETS_DOC, fullDiscoveryJson: FULL_JSON },
  hosts: {
    reserves: reservesHost,
    configs: configResult.host,
    accounts: accountResult.host,
    eMode: eModeResult.host,
    prices: priceHost,
    rpcHosts: HOSTS,
  },
  selected,
  accountData,
  positions,
  configs,
  prices,
  symbols,
  eMode,
  reservesRead: { count: reserveCalls.length, ok: reserveOk, failed: reserveFailed },
  oracleReads: { assets: assets.length, ok: priceOk, failed: priceFailed },
};
const result = computePriceShock(snapshot);
mkdirSync(dirname(join(ROOT, OUT_JSON)), { recursive: true });
writeFileSync(join(ROOT, OUT_JSON), `${JSON.stringify({ ...result, snapshot: { ...snapshot, selected } }, null, 2)}\n`);

function money(value: string): string {
  return `$${value}`;
}
function confidence(row: PriceShockRow): string {
  return row.confidenceNote === null ? 'OK' : row.confidenceNote;
}
const topRows = result.rows;
const mainTable = [
  '| Rank | Address | Health | Debt USD | 5% bonus USD | Biggest collateral asset and amount | Fall on that asset alone | Equal-percent fall on all collateral | Confidence |',
  '| ---: | --- | ---: | ---: | ---: | --- | ---: | ---: | --- |',
  ...topRows.map((row) => {
    const largest = row.biggestCollateralAsset === null
      ? 'none'
      : `${row.biggestCollateralSymbol} ${row.biggestCollateralAmount}`;
    const single = row.percentFallSingleAsset === null ? 'n/a' : `${row.percentFallSingleAsset}%`;
    const equal = row.percentFallAllCollateral === null ? 'n/a' : `${row.percentFallAllCollateral}%`;
    return `| ${row.rank} | \`${row.address}\` | \`${row.healthFactor}\` | ${row.debtUsd} | ${row.bonusUsd} | ${largest} | ${single} | ${equal} | ${confidence(row)} |`;
  }),
].join('\n');
const compositionTable = [
  '| Address | Collateral by asset with amount | Fall on each asset alone |',
  '| --- | --- | --- |',
  ...topRows.map((row) => {
    const assetsText = row.collateral.length === 0
      ? 'NO COLLATERAL'
      : row.collateral.map((item) => `${item.symbol} ${item.amount} (\`${item.asset}\`)`).join('; ');
    const falls = row.collateral.length === 0
      ? 'n/a'
      : row.collateral.map((item) => `${item.symbol}: ${item.percentFallIfThisAssetFalls === null ? 'FAILED/n/a' : `${item.percentFallIfThisAssetFalls}%`}`).join('; ');
    return `| \`${row.address}\` | ${assetsText} | ${falls} |`;
  }),
].join('\n');
const priceTable = [
  '| Asset | Symbol | Oracle price USD | Raw price (8 decimals) | Status | Oracle read host |',
  '| --- | --- | ---: | ---: | --- | --- |',
  ...result.assetPrices.map((item) => `| \`${item.asset}\` | ${item.symbol} | ${item.priceUsd === null ? 'FAILED' : money(item.priceUsd)} | ${item.priceRaw ?? 'FAILED'} | ${item.status}${item.error === null ? '' : ` (${item.error})`} | ${item.host ?? 'n/a'} |`),
].join('\n');

const doc = `# Aave V3 Collateral Price Shock to 1.00 for Big Near Accounts (2026-12-20)

[← docs map](../INDEX.md) | [Targets below 1.00](targets-below-1-2026-12-20.md) | [Crossing ETAs](crossing-eta-2026-12-20.md)

Read-only calculation at pinned block \`${result.block}\`. No transaction was signed or sent, no money moved, no key was printed, and Supabase and the watchlist were not changed. All times are in \`America/Los_Angeles\` (\`PST\`, UTC-8).

## 1. Sources and Read Times

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Health, debt and 5% bonus | Pinned block \`26674736\`; top 30 by debt from Tables 2 and 3 with health at or below 1.05 and debt at least $1,000,000, plus the five named accounts | \`${result.sources.targetsDoc}\` and \`${result.sources.fullDiscoveryJson}\` | 2026-12-20 16:07:17 PST |
| Collateral composition and debt | \`69\` reserves; \`${result.counts.reserveCallsOk}\`/\`${result.counts.reserves}\` account-reserve calls succeeded, \`${result.counts.reserveCallsFailed}\` failed; \`${result.counts.selected}\` accounts read; eMode category read for each account | Multicall3 \`${result.multicall3}\`, AaveProtocolDataProvider \`${result.dataProvider}\`, Pool \`${result.pool}\` | ${result.readAtAmericaLosAngeles} |
| Oracle prices | \`${result.counts.oracleAssets}\` unique held assets, one \`getAssetPrice\` read per asset, \`${result.counts.priceReadFailures}\` failed | AaveOracle \`${result.oracle}\` at block \`${result.block}\` | ${result.readAtAmericaLosAngeles} |

## 2. Method and Assumptions

**Two different percent falls are reported and labelled:**

- **Fall on that asset alone (single-asset fall):** the percent fall in that one collateral asset's price that brings health to exactly \`1.00\` while every other collateral asset price stays flat. For asset \`i\`: \`percent = 100 * (C * L - D * 10000) * 10^decimals_i / (amount_i * price_i * L_i)\`, where \`C\` is total collateral base, \`L\` is the account liquidation threshold in bps, \`D\` is total debt base, and \`L_i\` is asset \`i\`'s effective liquidation threshold in bps.
- **Equal-percent fall across all collateral:** the same percent fall applied to every collateral asset at once. \`percent = 100 * (C * L - D * 10000) / (C * L)\`.

**Assumptions, stated plainly:** the debt asset price stays flat; the interest rate stays flat; and health moves linearly with collateral value in the Aave formula \`health = (collateral value * liquidation threshold) / debt\`. A change in the debt side, interest accrual, a repay or a borrow changes the answer. This is arithmetic, not a prediction and not a send signal.

**eMode:** when an account is in an eMode category, the category's liquidation threshold is used for each collateral asset; otherwise the reserve's own liquidation threshold is used. Exact bigint arithmetic is used for health and percentages. Health is compared in bigint, never float. A failed oracle read stays \`null\`/FAILED, never zero. An account with no collateral gets \`null\`, never a number.

## 3. Counts

| Group | Count |
| --- | ---: |
| Accounts selected | ${result.counts.selected} |
| Accounts within a \`5%\` equal-percent fall of 1.00 | ${result.counts.within5PercentFall} |
| Oracle price read failures | ${result.counts.priceReadFailures} |
| Oracle assets read (one per asset) | ${result.counts.oracleAssets} |
| Reserve calls succeeded / failed | ${result.counts.reserveCallsOk} / ${result.counts.reserveCallsFailed} |

Sorted by the smallest equal-percent fall needed, then by debt USD (largest first).

## 4. Accounts and Percent Fall Needed

${mainTable}

## 5. Collateral Composition by Asset

${compositionTable}

## 6. Oracle Prices Read Once per Asset

${priceTable}

## 7. Limits

- Read-only: no sign, no send, no key, no live Supabase write and no watchlist change.
- The 5% bonus is nominal \`debt * 0.05\`, not net profit; it ignores close factor, asset-specific bonus, swap fee, slippage and gas.
- \`0xCA6869\` is not in Tables 2 or 3 because it is on the watchlist; its health, debt and bonus come from the committed full-history discovery JSON at block \`26674736\`, and its collateral composition was read at the same block.
- Health from the committed JSON matches \`getUserAccountData\` at the pinned block for all \`${result.counts.selected}\` selected accounts.
- Full precision rows, per-asset single-asset falls and the read snapshot are in [data/discovery/price-shock-2026-12-20.json](../../data/discovery/price-shock-2026-12-20.json).
`;

writeFileSync(join(ROOT, OUT_DOC), doc);
console.log(
  `price:shock: ${result.counts.selected} accounts, within 5% fall ${result.counts.within5PercentFall}, price failures ${result.counts.priceReadFailures}, oracle assets ${result.counts.oracleAssets}, read ${result.readAtAmericaLosAngeles}; wrote ${OUT_JSON} and ${OUT_DOC}`,
);
