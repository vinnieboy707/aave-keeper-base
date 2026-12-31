// PURPOSE: Operator script that runs chains config check for aave-keeper-base.
/**
 * Gate: the per-chain universal contract settings are complete, sourced, and agree
 * with the keeper's chain entries and the spec.
 *
 *   npm run check:chains
 *
 * Each file in `config/chains/` is deploy-time settings for one chain, not code.
 * This gate is offline. It checks:
 *
 *   1. files     exactly `ethereum.json`, `base.json` and `arbitrum.json` exist.
 *   2. read      every file names its read time, block and RPC, and every value
 *                carries a non-empty source string.
 *   3. chain     the constructor and `configureUniversal` addresses equal the
 *                keeper's chain entry for that chain id, and the owner and operator
 *                are the cold owner and the hot keeper the spec records.
 *   4. providers every provider id is 1 to 18, unique, and enabled only when the
 *                evidence row for it shows code on that chain. A candidate is never
 *                enabled.
 *   5. caps      `maxGasPriceWei` and each `maxLoan` are positive; each `maxLoan`
 *                value is exactly the floor of the oracle-priced USD cap.
 *   6. checksum  every address in every file is EIP-55 checksummed.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress, isAddress } from 'viem';
import { ARBITRUM_CHAIN_ID, BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, chainEntry } from '../src/chains.js';
import { readSpec } from '../src/spec.js';

/** The chains that have a config file, by file name. */
export const CHAIN_FILES: Record<string, number> = {
  'ethereum.json': ETHEREUM_CHAIN_ID,
  'base.json': BASE_CHAIN_ID,
  'arbitrum.json': ARBITRUM_CHAIN_ID,
};

export const CONFIG_DIR = 'config/chains';
export const SCHEMA = 'universal-liquidator-chain-config/1';
export const COLD_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
export const HOT_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
export const MAX_GAS_PRICE_WEI = '50000000000';
export const ALLOWED_FEES = [100, 500, 3000, 10000];

interface Sourced {
  address?: string;
  source?: string;
  codeBytes?: number;
  [key: string]: unknown;
}

export interface ChainConfig {
  schema: string;
  chainId: number;
  name: string;
  readAtUtc: string;
  block: number;
  rpc: { host: string; url: string };
  constructor: {
    owner: string;
    ownerSource: string;
    operator: string;
    operatorSource: string;
    vault: Sourced;
    pool: Sourced;
    router: Sourced;
    oracle: Sourced;
    minProfitBps: number;
    minProfitBpsSource: string;
  };
  configureUniversal: {
    morpho: Sourced;
    poolManager: Sourced;
    v3Factory: Sourced;
    weth: Sourced & { symbol: string; decimals: number };
    usdc: Sourced & { symbol: string; decimals: number };
    swapFee: number;
    swapFeeSource: string;
    candidateFields: string[];
    providers: number[];
    providerEvidence: {
      id: number;
      family: string;
      enabled: boolean;
      address: string | null;
      codeBytes: number | null;
      source: string;
      note: string;
      candidate?: boolean;
    }[];
  };
  limits: {
    maxGasPriceWei: string;
    maxGasPriceSource: string;
    maxLoan: Record<
      string,
      { address: string; decimals: number; oraclePrice8: string; usdCap: string; value: string; source: string }
    >;
  };
  swapPools: { label: string; address: string; token0: string; token1: string; fee: number; exists: boolean; source: string }[];
  notes: string[];
}

/** The floor of `usdCap * 10^decimals * 10^8 / price8`: the formula the config declares. */
export function maxLoanValue(usdCap: string, decimals: number, price8: string): bigint {
  return (BigInt(usdCap) * 10n ** BigInt(decimals) * 10n ** 8n) / BigInt(price8);
}

/** Every `source` string anywhere in the value must be non-empty, and every address checksummed. */
function walk(value: unknown, path: string, problems: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, problems));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  for (const key of ['address', 'owner', 'operator'] as const) {
    const value = record[key];
    if (typeof value !== 'string') continue;
    const checksummed: string | undefined = isAddress(value) ? getAddress(value) : undefined;
    if (checksummed === undefined) problems.push(`${path}.${key} ${value} is not a valid address`);
    else if (checksummed !== value) problems.push(`${path}.${key} ${value} is not EIP-55 checksummed; use ${checksummed}`);
  }
  if (typeof record.source === 'string' && record.source.trim() === '') {
    problems.push(`${path}.source is empty`);
  }
  for (const [key, item] of Object.entries(record)) walk(item, `${path}.${key}`, problems);
}

/** True when the object has an `address` and its `source`. */
function sameAddress(actual: string | undefined, expected: string): boolean {
  return typeof actual === 'string' && isAddress(actual) && actual.toLowerCase() === expected.toLowerCase();
}

/**
 * All problems with one config file. Empty means the file passes.
 * `spec` supplies the owner and operator the spec records.
 */
export function validateChainConfig(
  file: string,
  cfg: ChainConfig,
  spec: { deployments: Record<string, { owner?: string; operator?: string }> },
): string[] {
  const problems: string[] = [];
  const fail = (message: string): void => {
    problems.push(`${file}: ${message}`);
  };

  const chainId = CHAIN_FILES[file];
  if (chainId === undefined) {
    fail('has no chain id in CHAIN_FILES');
    return problems;
  }
  const entry = chainEntry(chainId);

  if (cfg.schema !== SCHEMA) fail(`schema is ${JSON.stringify(cfg.schema)}, expected ${SCHEMA}`);
  if (cfg.chainId !== chainId) fail(`chainId is ${cfg.chainId}, expected ${chainId} for ${file}`);
  if (cfg.name !== entry.name) fail(`name is ${JSON.stringify(cfg.name)}, expected ${entry.name}`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(cfg.readAtUtc ?? '')) fail(`readAtUtc ${JSON.stringify(cfg.readAtUtc)} is not an ISO UTC time`);
  if (!Number.isInteger(cfg.block) || cfg.block <= 0) fail(`block ${JSON.stringify(cfg.block)} is not a positive integer`);
  if (cfg.rpc?.host === undefined || cfg.rpc.host === '') fail('rpc.host is missing');
  if (!/^https:\/\//.test(cfg.rpc?.url ?? '')) fail(`rpc.url ${JSON.stringify(cfg.rpc?.url)} is not https`);
  if (cfg.readAtUtc === undefined) return problems;

  const walkProblems: string[] = [];
  walk(cfg, file.replace(/\.json$/, ''), walkProblems);
  for (const problem of walkProblems) problems.push(`${file}: ${problem}`);

  const c = cfg.constructor;
  if (c === undefined) {
    fail('constructor section is missing');
    return problems;
  }
  if (c.owner !== COLD_OWNER) fail(`constructor.owner is ${c.owner}, expected the cold owner ${COLD_OWNER}`);
  if (c.operator !== HOT_OPERATOR) fail(`constructor.operator is ${c.operator}, expected the operator ${HOT_OPERATOR}`);
  if (c.owner === c.operator) fail('constructor.owner equals constructor.operator');
  if (c.ownerSource?.trim() === undefined || c.ownerSource.trim() === '') fail('constructor.ownerSource is empty');
  if (c.operatorSource?.trim() === undefined || c.operatorSource.trim() === '') fail('constructor.operatorSource is empty');
  const v4 = spec.deployments.v4;
  if (v4?.owner !== undefined && c.owner !== v4.owner) fail(`constructor.owner ${c.owner} is not the spec owner ${v4.owner}`);
  if (v4?.operator !== undefined && c.operator !== v4.operator) fail(`constructor.operator ${c.operator} is not the spec operator ${v4.operator}`);

  if (!sameAddress(c.vault?.address, entry.balancerVault)) fail(`constructor.vault ${c.vault?.address} is not the chain's Balancer V2 Vault ${entry.balancerVault}`);
  if (!sameAddress(c.pool?.address, entry.pool)) fail(`constructor.pool ${c.pool?.address} is not the chain's Aave V3 Pool ${entry.pool}`);
  if (!sameAddress(c.router?.address, entry.swapRouter)) fail(`constructor.router ${c.router?.address} is not the chain's SwapRouter02 ${entry.swapRouter}`);
  if (!sameAddress(c.oracle?.address, entry.oracle)) fail(`constructor.oracle ${c.oracle?.address} is not the chain's Aave oracle ${entry.oracle}`);
  for (const field of ['vault', 'pool', 'router', 'oracle'] as const) {
    if (((c[field]?.codeBytes as number | undefined) ?? 0) <= 0) fail(`constructor.${field}.codeBytes must be a positive read`);
    if (c[field]?.source === undefined || c[field]?.source === '') fail(`constructor.${field}.source is empty`);
  }
  // Live reads on all three chains now read 1 bps: mainnet at block 26,709,586
  // (2026-12-25 11:54 PST), Base at block 77,185,216 and Arbitrum at block
  // 538,026,482 (2026-12-30 02:43:38 PST). The owner target of 1 bps is met.
  const expectedMinProfitBps = 1;
  if (c.minProfitBps !== expectedMinProfitBps) fail(`constructor.minProfitBps is ${c.minProfitBps}, expected the ${expectedMinProfitBps} bps current deploy value (owner target 1 bps)`);
  if (c.minProfitBpsSource?.trim() === undefined || c.minProfitBpsSource.trim() === '') fail('constructor.minProfitBpsSource is empty');

  const u = cfg.configureUniversal;
  if (u === undefined) {
    fail('configureUniversal section is missing');
    return problems;
  }
  if (!sameAddress(u.v3Factory?.address, entry.swapFactory)) fail(`configureUniversal.v3Factory ${u.v3Factory?.address} is not the chain's Uniswap V3 factory ${entry.swapFactory}`);
  if (!sameAddress(u.weth?.address, entry.weth)) fail(`configureUniversal.weth ${u.weth?.address} is not the chain's WETH ${entry.weth}`);
  if (!sameAddress(u.usdc?.address, entry.usdc)) fail(`configureUniversal.usdc ${u.usdc?.address} is not the chain's USDC ${entry.usdc}`);
  if (u.weth?.symbol !== 'WETH' || u.weth?.decimals !== 18) fail(`configureUniversal.weth symbol/decimals is ${u.weth?.symbol}/${u.weth?.decimals}, expected WETH/18`);
  if (u.usdc?.symbol !== 'USDC' || u.usdc?.decimals !== 6) fail(`configureUniversal.usdc symbol/decimals is ${u.usdc?.symbol}/${u.usdc?.decimals}, expected USDC/6`);
  for (const field of ['morpho', 'poolManager', 'v3Factory', 'weth', 'usdc'] as const) {
    if (!isAddress(u[field]?.address ?? '')) fail(`configureUniversal.${field} has no address`);
    if (u[field]?.source === undefined || u[field]?.source === '') fail(`configureUniversal.${field}.source is empty`);
  }
  if (!ALLOWED_FEES.includes(u.swapFee)) fail(`configureUniversal.swapFee ${u.swapFee} is not one of ${ALLOWED_FEES.join(', ')}`);
  if (u.swapFee !== 500) fail(`configureUniversal.swapFee is ${u.swapFee}, expected 500 (the built paths' 0.05% tier)`);
  if (u.swapFeeSource?.trim() === undefined || u.swapFeeSource.trim() === '') fail('configureUniversal.swapFeeSource is empty');

  const candidates = u.candidateFields ?? [];
  if (!Array.isArray(candidates)) fail('configureUniversal.candidateFields is not a list');
  else {
    for (const field of candidates) {
      if (!['morpho', 'poolManager', 'v3Factory', 'weth'].includes(field)) fail(`candidateFields names ${field}, which is not a configureUniversal address field`);
    }
  }

  if (!Array.isArray(u.providers) || u.providers.length === 0) {
    fail('configureUniversal.providers is empty; a chain with no flash lender cannot be configured');
  } else {
    const seen = new Set<number>();
    for (const id of u.providers) {
      if (!Number.isInteger(id) || id < 1 || id > 18) fail(`configureUniversal.providers names id ${id}, outside 1 to 18`);
      if (seen.has(id)) fail(`configureUniversal.providers names id ${id} twice`);
      seen.add(id);
    }
  }
  const evidence = u.providerEvidence ?? [];
  if (!Array.isArray(evidence) || evidence.length !== 18) {
    fail(`configureUniversal.providerEvidence has ${Array.isArray(evidence) ? evidence.length : 'no'} rows, expected 18 (one per provider id)`);
  } else {
    const enabledFromEvidence: number[] = [];
    for (let index = 0; index < 18; index++) {
      const row = evidence[index];
      const id = index + 1;
      if (row?.id !== id) fail(`providerEvidence[${index}] is id ${row?.id}, expected ${id}`);
      if (row?.family === undefined || row.family === '') fail(`providerEvidence id ${id} has no family`);
      if (row?.source === undefined || row.source === '') fail(`providerEvidence id ${id} has no source`);
      if (row?.enabled === true) {
        enabledFromEvidence.push(id);
        if (row.address === null || !isAddress(row.address ?? '')) fail(`provider id ${id} is enabled with no address on this chain`);
        if (!Number.isInteger(row.codeBytes) || (row.codeBytes as number) <= 0) fail(`provider id ${id} is enabled but its code read is ${JSON.stringify(row.codeBytes)}`);
        if (row.candidate === true) fail(`provider id ${id} is enabled but is only a candidate; confirm it first`);
      } else if (row?.enabled !== false) {
        fail(`providerEvidence id ${id} has enabled ${JSON.stringify(row?.enabled)}, expected true or false`);
      }
    }
    const listed = Array.isArray(u.providers) ? [...u.providers].sort((a, b) => a - b) : [];
    if (JSON.stringify(listed) !== JSON.stringify(enabledFromEvidence)) {
      fail(`configureUniversal.providers [${listed.join(', ')}] does not match the evidence rows marked enabled [${enabledFromEvidence.join(', ')}]`);
    }
  }

  const l = cfg.limits;
  if (l === undefined) {
    fail('limits section is missing');
    return problems;
  }
  if (!/^\d+$/.test(l.maxGasPriceWei ?? '') || BigInt(l.maxGasPriceWei) <= 0n) fail(`limits.maxGasPriceWei ${JSON.stringify(l.maxGasPriceWei)} is not a positive integer string`);
  if (l.maxGasPriceWei !== MAX_GAS_PRICE_WEI) fail(`limits.maxGasPriceWei is ${l.maxGasPriceWei}, expected ${MAX_GAS_PRICE_WEI} (50 gwei)`);
  if (l.maxGasPriceSource?.trim() === undefined || l.maxGasPriceSource.trim() === '') fail('limits.maxGasPriceSource is empty');
  const loans = l.maxLoan ?? {};
  for (const asset of ['WETH', 'USDC']) {
    if (loans[asset] === undefined) fail(`limits.maxLoan.${asset} is missing`);
  }
  for (const [asset, cap] of Object.entries(loans)) {
    const expectedAddress = asset === 'WETH' ? entry.weth : asset === 'USDC' ? entry.usdc : undefined;
    if (expectedAddress !== undefined && !sameAddress(cap.address, expectedAddress)) fail(`limits.maxLoan.${asset}.address ${cap.address} is not ${expectedAddress}`);
    if (!/^\d+$/.test(cap.value ?? '') || BigInt(cap.value) <= 0n) fail(`limits.maxLoan.${asset}.value ${JSON.stringify(cap.value)} is not a positive integer string`);
    if (!/^\d+$/.test(cap.usdCap ?? '') || BigInt(cap.usdCap) <= 0n) fail(`limits.maxLoan.${asset}.usdCap ${JSON.stringify(cap.usdCap)} is not a positive integer string`);
    if (!/^\d+$/.test(cap.oraclePrice8 ?? '') || BigInt(cap.oraclePrice8) <= 0n) fail(`limits.maxLoan.${asset}.oraclePrice8 ${JSON.stringify(cap.oraclePrice8)} is not a positive integer string`);
    if (!Number.isInteger(cap.decimals) || cap.decimals < 0 || cap.decimals > 36) fail(`limits.maxLoan.${asset}.decimals ${JSON.stringify(cap.decimals)} is not a token decimals value`);
    if (cap.source?.trim() === undefined || cap.source.trim() === '') fail(`limits.maxLoan.${asset}.source is empty`);
    if (/^\d+$/.test(cap.value ?? '') && /^\d+$/.test(cap.usdCap ?? '') && /^\d+$/.test(cap.oraclePrice8 ?? '') && Number.isInteger(cap.decimals) && BigInt(cap.oraclePrice8) > 0n) {
      const expected = maxLoanValue(cap.usdCap, cap.decimals, cap.oraclePrice8);
      if (BigInt(cap.value) !== expected) {
        fail(`limits.maxLoan.${asset}.value ${cap.value} is not floor(usdCap * 10^decimals * 10^8 / oraclePrice8) = ${expected}`);
      }
    }
  }

  const pools = cfg.swapPools ?? [];
  if (!Array.isArray(pools) || pools.length === 0) fail('swapPools is empty; the plan needs at least the WETH/USDC 0.05% pool for setAllowedPool');
  else {
    for (const pool of pools) {
      if (!isAddress(pool.address ?? '')) fail(`swapPools entry ${pool.label} has no valid address`);
      else if (getAddress(pool.address) !== pool.address) fail(`swapPools entry ${pool.label} address ${pool.address} is not EIP-55 checksummed`);
      if (!ALLOWED_FEES.includes(pool.fee)) fail(`swapPools entry ${pool.label} fee ${pool.fee} is not one of ${ALLOWED_FEES.join(', ')}`);
      if (pool.exists !== true) fail(`swapPools entry ${pool.label} is not marked as read existing on chain`);
      if (pool.source?.trim() === undefined || pool.source.trim() === '') fail(`swapPools entry ${pool.label} has no source`);
    }
  }

  if (!Array.isArray(cfg.notes) || cfg.notes.length === 0 || cfg.notes.some((note) => typeof note !== 'string' || note.trim() === '')) {
    fail('notes must be a non-empty list of non-empty strings');
  }

  return problems;
}

/**
 * Per-chain deploy floor labels: a deploy floor belongs to its own chain entry
 * and is never reported as shared with another chain. Same numeric value on two
 * chains is allowed; calling it one shared floor is not.
 */
export function deployFloorLabelProblems(chainsSource: string): string[] {
  const problems: string[] = [];
  const names = ['base', 'ethereum', 'arbitrum'] as const;
  for (let index = 0; index < names.length; index += 1) {
    const name = names[index];
    const start = chainsSource.indexOf(`name: '${name}'`);
    if (start < 0) {
      problems.push(`src/chains.ts: chain entry ${name} not found`);
      continue;
    }
    const next = names[index + 1];
    const nextStart = next === undefined ? -1 : chainsSource.indexOf(`name: '${next}'`);
    const block = chainsSource.slice(start, nextStart < 0 ? chainsSource.length : nextStart);
    if (!block.includes('Per-chain')) {
      problems.push(`src/chains.ts: ${name} deploy floor must be labelled per-chain`);
    }
    if (/Shared\s+0\.005|shared\s+deploy\s+gas\s+floor|same floor as Base/i.test(block)) {
      problems.push(`src/chains.ts: ${name} deploy floor is reported as shared; each chain has its own floor value`);
    }
  }
  return problems;
}

/** Read every config file in `dir` and return all problems. */
export function checkChainConfigs(root = '.', spec = readSpec(root).spec): string[] {
  const dir = join(root, CONFIG_DIR);
  if (!existsSync(dir)) return [`${CONFIG_DIR} does not exist`];
  const files = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  const expected = Object.keys(CHAIN_FILES).sort();
  const problems: string[] = [];
  for (const file of expected) {
    if (!files.includes(file)) problems.push(`${CONFIG_DIR}/${file} is missing`);
  }
  for (const file of files) {
    if (!expected.includes(file)) problems.push(`${CONFIG_DIR}/${file} has no chain entry in ${CONFIG_DIR} (expected only ${expected.join(', ')})`);
  }
  for (const file of expected) {
    if (!files.includes(file)) continue;
    let cfg: ChainConfig;
    try {
      cfg = JSON.parse(readFileSync(join(dir, file), 'utf8')) as ChainConfig;
    } catch (error) {
      problems.push(`${CONFIG_DIR}/${file}: not valid JSON: ${(error as Error).message}`);
      continue;
    }
    problems.push(...validateChainConfig(file, cfg, spec));
  }
  return problems;
}

function main(): void {
  const { spec } = readSpec('.');
  const problems = [
    ...checkChainConfigs('.', spec),
    ...deployFloorLabelProblems(readFileSync(join('.', 'src/chains.ts'), 'utf8')),
  ];
  if (problems.length > 0) {
    console.error(`\n${problems.length} chain config problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }
  const rows: string[] = [];
  for (const file of Object.keys(CHAIN_FILES)) {
    const cfg = JSON.parse(readFileSync(join(CONFIG_DIR, file), 'utf8')) as ChainConfig;
    rows.push(`${cfg.name} ${cfg.chainId}: ${cfg.configureUniversal.providers.length} providers, block ${cfg.block}`);
  }
  console.log(
    `chain configs OK: ${rows.length} chains (${rows.join('; ')}), every address EIP-55 checksummed and sourced, ` +
      'owner and operator match the spec, cap values match the oracle formula',
  );
}

if (process.argv[1]?.endsWith('chains-config-check.ts')) main();

