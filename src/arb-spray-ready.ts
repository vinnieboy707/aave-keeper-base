// PURPOSE: Front-runner readiness for the small flash-loan spray runner.
/**
 * Front-runner readiness for the small flash-loan spray runner.
 *
 * The readiness check reads the target contract fresh from chain at one pinned
 * block before anything relies on its address. A missing contract, a contract
 * that does not answer the canonical FlashLiquidator views, or a read failure is
 * reported as `FAILED stale address` and exits non-zero in the CLI. It never
 * reads a key, never signs and never sends.
 *
 * The pure evaluator takes one snapshot so the tests can break each condition:
 * code present, owner and operator nonzero and different, profit floor in range,
 * gas cap set and at least the block gas price, loan cap at least the $100 loan,
 * not paused, Aave provider 1 enabled, both executable pools allowed, and the
 * router, factory, WETH, Aave pool and oracle matching the chain pair.
 */
import { zeroAddress, type Address } from 'viem';
import type { ArbExecutablePair } from './arbitrage.js';
import { dualTime } from './clock.js';

export type SprayReadyChain = 'ethereum' | 'base' | 'arbitrum';

export interface SprayExpectedWiring {
  router: Address;
  v3Factory: Address;
  weth: Address;
  pool: Address;
  oracle: Address;
  poolA: Address;
  poolB: Address;
}

export interface SprayReadinessSnapshot {
  chain: SprayReadyChain;
  chainId: number;
  contract: Address;
  blockNumber: bigint;
  readAtMs: number;
  codeBytes: number;
  gasPriceWei: bigint;
  amountIn: bigint;
  owner: Address;
  operator: Address;
  minProfitBps: bigint;
  maxGasPrice: bigint;
  maxLoan: bigint;
  paused: boolean;
  providerEnabled: boolean;
  allowedPoolA: boolean;
  allowedPoolB: boolean;
  router: Address;
  v3Factory: Address;
  weth: Address;
  pool: Address;
  oracle: Address;
  expected: SprayExpectedWiring;
}

export interface SprayReadinessState {
  owner: Address;
  operator: Address;
  minProfitBps: bigint;
  maxGasPrice: bigint;
  maxLoan: bigint;
  paused: boolean;
  providerEnabled: boolean;
  allowedPoolA: boolean;
  allowedPoolB: boolean;
  router: Address;
  v3Factory: Address;
  weth: Address;
  pool: Address;
  oracle: Address;
}

export interface SprayReadinessResult {
  ok: boolean;
  ready: boolean;
  stale: boolean;
  chain: SprayReadyChain;
  chainId: number;
  contract: Address;
  blockNumber: bigint | null;
  readAtUtc: string;
  readAtLosAngeles: string;
  codeBytes: number;
  state: SprayReadinessState | null;
  problems: string[];
  reason: string;
}

/** Minimal fresh-read reader. Every view is pinned to the same block. */
export interface SprayReadinessReader {
  blockNumber: () => Promise<bigint>;
  code: (blockNumber: bigint) => Promise<`0x${string}` | undefined>;
  gasPrice: () => Promise<bigint>;
  owner: (blockNumber: bigint) => Promise<Address>;
  operator: (blockNumber: bigint) => Promise<Address>;
  minProfitBps: (blockNumber: bigint) => Promise<bigint>;
  maxGasPrice: (blockNumber: bigint) => Promise<bigint>;
  maxLoan: (blockNumber: bigint, asset: Address) => Promise<bigint>;
  paused: (blockNumber: bigint) => Promise<boolean>;
  providerEnabled: (blockNumber: bigint, provider: number) => Promise<boolean>;
  allowedPool: (blockNumber: bigint, pool: Address) => Promise<boolean>;
  assetPrice: (blockNumber: bigint, asset: Address) => Promise<bigint>;
  router: (blockNumber: bigint) => Promise<Address>;
  v3Factory: (blockNumber: bigint) => Promise<Address>;
  weth: (blockNumber: bigint) => Promise<Address>;
  pool: (blockNumber: bigint) => Promise<Address>;
  oracle: (blockNumber: bigint) => Promise<Address>;
}

export interface SprayReadinessInput {
  chain: SprayReadyChain;
  chainId: number;
  contract: Address;
  pair: ArbExecutablePair;
  sizeUsd: number;
  baseDecimals: number;
  minProfitBpsMax?: bigint;
}

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function firstLine(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(/\r?\n/)[0] ?? error.name;
}

export function expectedWiring(pair: ArbExecutablePair): SprayExpectedWiring {
  return {
    router: pair.router,
    v3Factory: pair.factory,
    weth: pair.base,
    pool: pair.aavePool,
    oracle: pair.oracle,
    poolA: pair.venueA.pool,
    poolB: pair.venueB.pool,
  };
}

/** Evaluate one fresh snapshot. Every failed condition is named; none is guessed. */
export function evaluateSprayReadiness(snapshot: SprayReadinessSnapshot): SprayReadinessResult {
  const stamp = dualTime(snapshot.readAtMs);
  const state: SprayReadinessState = {
    owner: snapshot.owner,
    operator: snapshot.operator,
    minProfitBps: snapshot.minProfitBps,
    maxGasPrice: snapshot.maxGasPrice,
    maxLoan: snapshot.maxLoan,
    paused: snapshot.paused,
    providerEnabled: snapshot.providerEnabled,
    allowedPoolA: snapshot.allowedPoolA,
    allowedPoolB: snapshot.allowedPoolB,
    router: snapshot.router,
    v3Factory: snapshot.v3Factory,
    weth: snapshot.weth,
    pool: snapshot.pool,
    oracle: snapshot.oracle,
  };
  const base = {
    chain: snapshot.chain,
    chainId: snapshot.chainId,
    contract: snapshot.contract,
    blockNumber: snapshot.blockNumber,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
    codeBytes: snapshot.codeBytes,
    state,
  };

  if (!Number.isInteger(snapshot.codeBytes) || snapshot.codeBytes <= 0) {
    const reason = `FAILED stale address ${snapshot.contract}: no contract code on ${snapshot.chain} block ${snapshot.blockNumber}`;
    return { ...base, ok: false, ready: false, stale: true, problems: [reason], reason };
  }

  const problems: string[] = [];
  if (sameAddress(snapshot.owner, zeroAddress)) problems.push('owner() is zero');
  if (sameAddress(snapshot.operator, zeroAddress)) problems.push('operator() is zero');
  if (!sameAddress(snapshot.owner, zeroAddress) && sameAddress(snapshot.owner, snapshot.operator)) {
    problems.push(`owner() and operator() are the same wallet ${snapshot.operator} (one key would own and trade)`);
  }
  if (snapshot.minProfitBps > 10_000n) problems.push(`minProfitBps ${snapshot.minProfitBps} is above 10,000`);
  if (snapshot.maxGasPrice === 0n) problems.push('maxGasPrice is 0 (GasCapUnset)');
  else if (snapshot.maxGasPrice < snapshot.gasPriceWei) {
    problems.push(`maxGasPrice ${snapshot.maxGasPrice} is below the block gas price ${snapshot.gasPriceWei}`);
  }
  if (snapshot.maxLoan < snapshot.amountIn) {
    problems.push(`maxLoan(WETH) ${snapshot.maxLoan} is below the $100 loan ${snapshot.amountIn}`);
  }
  if (snapshot.paused) problems.push('paused() is true');
  if (!snapshot.providerEnabled) problems.push('providerEnabled(1 Aave) is false');
  if (!snapshot.allowedPoolA) problems.push(`allowedPool(${snapshot.expected.poolA}) is false`);
  if (!snapshot.allowedPoolB) problems.push(`allowedPool(${snapshot.expected.poolB}) is false`);
  if (!sameAddress(snapshot.router, snapshot.expected.router)) {
    problems.push(`router() ${snapshot.router} is not the expected SwapRouter02 ${snapshot.expected.router}`);
  }
  if (!sameAddress(snapshot.v3Factory, snapshot.expected.v3Factory)) {
    problems.push(`v3Factory() ${snapshot.v3Factory} is not the expected factory ${snapshot.expected.v3Factory}`);
  }
  if (!sameAddress(snapshot.weth, snapshot.expected.weth)) {
    problems.push(`weth() ${snapshot.weth} is not the expected WETH ${snapshot.expected.weth}`);
  }
  if (!sameAddress(snapshot.pool, snapshot.expected.pool)) {
    problems.push(`pool() ${snapshot.pool} is not the expected Aave pool ${snapshot.expected.pool}`);
  }
  if (!sameAddress(snapshot.oracle, snapshot.expected.oracle)) {
    problems.push(`oracle() ${snapshot.oracle} is not the expected Aave oracle ${snapshot.expected.oracle}`);
  }

  if (problems.length > 0) {
    return {
      ...base,
      ok: false,
      ready: false,
      stale: false,
      problems,
      reason: `NOT READY: ${problems.join('; ')}`,
    };
  }
  return {
    ...base,
    ok: true,
    ready: true,
    stale: false,
    problems: [],
    reason:
      `READY: ${snapshot.contract} on ${snapshot.chain} answers canonical FlashLiquidator views at block ${snapshot.blockNumber}; ` +
      `operator ${snapshot.operator}, minProfitBps ${snapshot.minProfitBps}, maxGasPrice ${snapshot.maxGasPrice}, ` +
      `maxLoan ${snapshot.maxLoan}, not paused, Aave enabled, both executable pools allowed, wiring matches`,
  };
}

/**
 * Read the contract fresh from chain at one pinned block and evaluate it.
 * Missing code or a failed view read is `FAILED stale address ...`.
 */
export async function readSprayReadiness(
  reader: SprayReadinessReader,
  input: SprayReadinessInput,
): Promise<SprayReadinessResult> {
  const fallbackStamp = dualTime(Date.now());
  const fail = (reason: string, stale: boolean, blockNumber: bigint | null, codeBytes = 0): SprayReadinessResult => ({
    ok: false,
    ready: false,
    stale,
    chain: input.chain,
    chainId: input.chainId,
    contract: input.contract,
    blockNumber,
    readAtUtc: fallbackStamp.utc,
    readAtLosAngeles: fallbackStamp.losAngeles,
    codeBytes,
    state: null,
    problems: [reason],
    reason,
  });

  let blockNumber: bigint;
  try {
    blockNumber = await reader.blockNumber();
  } catch (error) {
    return fail(`FAILED could not read the latest block on ${input.chain}: ${firstLine(error)}`, false, null);
  }
  if (!Number.isFinite(Number(blockNumber)) || blockNumber <= 0n) {
    return fail(`FAILED invalid block number ${String(blockNumber)} on ${input.chain}`, false, null);
  }

  let code: `0x${string}` | undefined;
  try {
    code = await reader.code(blockNumber);
  } catch (error) {
    return fail(`FAILED stale address ${input.contract}: code read failed at block ${blockNumber}: ${firstLine(error)}`, true, blockNumber);
  }
  if (code === undefined || code === '0x') {
    return fail(`FAILED stale address ${input.contract}: no contract code on ${input.chain} at block ${blockNumber}`, true, blockNumber);
  }
  const codeBytes = Math.max(0, Math.floor((code.length - 2) / 2));
  if (codeBytes <= 0) {
    return fail(`FAILED stale address ${input.contract}: empty contract code on ${input.chain} at block ${blockNumber}`, true, blockNumber);
  }

  try {
    const [
      gasPriceWei,
      owner,
      operator,
      minProfitBps,
      maxGasPrice,
      maxLoan,
      paused,
      providerEnabled,
      allowedPoolA,
      allowedPoolB,
      basePriceRaw,
      router,
      v3Factory,
      weth,
      pool,
      oracle,
    ] = await Promise.all([
      reader.gasPrice(),
      reader.owner(blockNumber),
      reader.operator(blockNumber),
      reader.minProfitBps(blockNumber),
      reader.maxGasPrice(blockNumber),
      reader.maxLoan(blockNumber, input.pair.base),
      reader.paused(blockNumber),
      reader.providerEnabled(blockNumber, 1),
      reader.allowedPool(blockNumber, input.pair.venueA.pool),
      reader.allowedPool(blockNumber, input.pair.venueB.pool),
      reader.assetPrice(blockNumber, input.pair.base),
      reader.router(blockNumber),
      reader.v3Factory(blockNumber),
      reader.weth(blockNumber),
      reader.pool(blockNumber),
      reader.oracle(blockNumber),
    ]);
    if (!Number.isFinite(input.sizeUsd) || input.sizeUsd <= 0) {
      return fail(`FAILED sizeUsd must be a finite positive number, got ${String(input.sizeUsd)}`, false, blockNumber, codeBytes);
    }
    if (!Number.isInteger(input.baseDecimals) || input.baseDecimals < 0 || input.baseDecimals > 36) {
      return fail(`FAILED baseDecimals must be a whole number from 0 to 36, got ${String(input.baseDecimals)}`, false, blockNumber, codeBytes);
    }
    if (basePriceRaw <= 0n) {
      return fail(`FAILED base asset oracle price at block ${blockNumber} is zero; it is never treated as zero dollars`, false, blockNumber, codeBytes);
    }
    const amountIn = (BigInt(Math.round(input.sizeUsd * 1e8)) * 10n ** BigInt(input.baseDecimals)) / basePriceRaw;
    if (amountIn <= 0n) {
      return fail(`FAILED $${input.sizeUsd} is too small to buy one base unit at oracle price ${basePriceRaw}`, false, blockNumber, codeBytes);
    }
    return evaluateSprayReadiness({
      chain: input.chain,
      chainId: input.chainId,
      contract: input.contract,
      blockNumber,
      readAtMs: Date.now(),
      codeBytes,
      gasPriceWei,
      amountIn,
      owner,
      operator,
      minProfitBps,
      maxGasPrice,
      maxLoan,
      paused,
      providerEnabled,
      allowedPoolA,
      allowedPoolB,
      router,
      v3Factory,
      weth,
      pool,
      oracle,
      expected: expectedWiring(input.pair),
    });
  } catch (error) {
    return fail(
      `FAILED stale address ${input.contract}: canonical FlashLiquidator view read failed at block ${blockNumber}: ${firstLine(error)}`,
      true,
      blockNumber,
      codeBytes,
    );
  }
}

export function formatSprayReadiness(result: SprayReadinessResult): string[] {
  const lines = [
    `--- spray front-runner readiness (read-only) ---`,
    `chain ${result.chain} (${result.chainId}) · contract ${result.contract} · block ${result.blockNumber === null ? 'FAILED' : String(result.blockNumber)}`,
    `read ${result.readAtLosAngeles} (${result.readAtUtc}) · code bytes ${result.codeBytes}`,
  ];
  if (result.state !== null) {
    const s = result.state;
    lines.push(
      `owner ${s.owner} · operator ${s.operator}`,
      `minProfitBps ${s.minProfitBps} · maxGasPrice ${s.maxGasPrice} · maxLoan ${s.maxLoan}`,
      `paused ${String(s.paused)} · providerEnabled(1) ${String(s.providerEnabled)} · allowedPool A ${String(s.allowedPoolA)} · allowedPool B ${String(s.allowedPoolB)}`,
      `router ${s.router} · v3Factory ${s.v3Factory} · weth ${s.weth}`,
      `pool ${s.pool} · oracle ${s.oracle}`,
    );
  }
  if (result.problems.length > 0) {
    for (const problem of result.problems) lines.push(`  - ${problem}`);
  }
  lines.push(`${result.ok ? 'READY' : 'NOT READY'} · ${result.reason}`);
  return lines;
}
