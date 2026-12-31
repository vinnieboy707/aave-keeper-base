// PURPOSE: Six-link debt loop check.
/**
 * Six-link debt loop check.
 *
 * One confirmed liquidation has to close the whole loop, not only the
 * transaction: the borrower was unhealthy, the oracle price was fresh, the
 * liquidation call landed, the swap path filled, the owner received the credit
 * and the gas spent still left profit above the floor. Each link is checked
 * from its own read with a source, UTC time and Pacific time. Any failed link
 * fails the whole check and raises one alert, so a broken link cannot hide
 * behind five passing ones.
 */
import { ptTimeStamp } from './terminal-style.js';

export const DEBT_LOOP_LINKS = [
  'borrowerHealth',
  'oraclePrice',
  'liquidationCall',
  'swapPath',
  'ownerCredit',
  'gasSpent',
] as const;

export type DebtLoopLinkName = (typeof DEBT_LOOP_LINKS)[number];

export interface DebtLoopSourceRead {
  source: string;
  /** UTC ISO read time for this link. */
  readUtc: string;
}

export interface DebtLoopEvidence {
  /** Transaction hash of the confirmed liquidation. */
  txHash: string;
  /** Block number of the confirmed liquidation. */
  block: number;
  /** UTC ISO time the six links were evaluated. */
  evaluatedAtUtc: string;
  borrowerHealth: DebtLoopSourceRead & {
    user: string;
    /** Health factor before the liquidation. */
    healthBefore: number;
    /** Health factor after the liquidation. */
    healthAfter: number;
  };
  oraclePrice: DebtLoopSourceRead & {
    asset: string;
    priceUsd: number;
    /** Oldest allowed oracle read age at evaluation time. */
    maxAgeSeconds: number;
  };
  liquidationCall: DebtLoopSourceRead & {
    status: 'success' | 'reverted' | 'missing';
    eventFound: boolean;
    liquidator: string;
    contract: string;
    /** Debt covered by the liquidation event, in debt-asset base units. */
    debtCoveredRaw: string;
    /** Debt the keeper asked to cover, in debt-asset base units. */
    requestedDebtRaw: string;
  };
  swapPath: DebtLoopSourceRead & {
    allowed: boolean;
    /** Number of swap events in the receipt. */
    swaps: number;
    collateralOutRaw: string;
    minOutRaw: string;
  };
  ownerCredit: DebtLoopSourceRead & {
    owner: string;
    asset: string;
    balanceBeforeRaw: string;
    balanceAfterRaw: string;
    expectedProfitRaw: string;
  };
  gasSpent: DebtLoopSourceRead & {
    gasUsed: string;
    effectiveGasPriceWei: string;
    gasCostWei: string;
    gasCapWei: string;
    netProfitRaw: string;
    minProfitRaw: string;
  };
}

export interface DebtLoopLinkResult {
  link: DebtLoopLinkName;
  ok: boolean;
  detail: string;
  source: string;
  readUtc: string;
  readPt: string;
}

export interface DebtLoopAlert {
  level: 'error';
  message: string;
  fix: string;
}

export interface DebtLoopVerdict {
  ok: boolean;
  txHash: string;
  block: number;
  links: DebtLoopLinkResult[];
  failed: DebtLoopLinkName[];
  /** Present when any link or the receipt metadata failed. */
  alert?: DebtLoopAlert;
}

const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function validUtc(value: unknown): value is string {
  return typeof value === 'string' && UTC_ISO.test(value) && Number.isFinite(Date.parse(value));
}

function raw(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  return BigInt(value);
}

function readProblems(read: Partial<DebtLoopSourceRead> | undefined): string[] {
  const problems: string[] = [];
  if (read === undefined) return ['read is missing'];
  if (typeof read.source !== 'string' || read.source.trim() === '') problems.push('source is missing');
  if (!validUtc(read.readUtc)) problems.push('readUtc is missing or not UTC ISO');
  return problems;
}

function linkResult(
  link: DebtLoopLinkName,
  read: Partial<DebtLoopSourceRead> | undefined,
  problems: string[],
  okDetail: string,
): DebtLoopLinkResult {
  const source = typeof read?.source === 'string' ? read.source : 'MISSING';
  const readUtc = validUtc(read?.readUtc) ? read.readUtc : 'MISSING';
  const readPt = validUtc(read?.readUtc) ? ptTimeStamp(new Date(read.readUtc)) : 'MISSING';
  const detail = problems.length === 0 ? okDetail : `FAILED ${problems.join('; ')}`;
  return { link, ok: problems.length === 0, detail, source, readUtc, readPt };
}

/** Evaluates all six links. Any failed link fails the loop and raises one alert. */
export function evaluateDebtLoop(input: DebtLoopEvidence, nowUtc: string = input.evaluatedAtUtc): DebtLoopVerdict {
  const receiptProblems: string[] = [];
  if (typeof input.txHash !== 'string' || input.txHash.trim() === '') receiptProblems.push('txHash is missing');
  if (!Number.isInteger(input.block) || input.block <= 0) receiptProblems.push('block must be a positive integer');
  if (!validUtc(input.evaluatedAtUtc)) receiptProblems.push('evaluatedAtUtc is missing or not UTC ISO');
  const evaluatedMs = validUtc(input.evaluatedAtUtc) ? Date.parse(input.evaluatedAtUtc) : NaN;
  if (validUtc(input.evaluatedAtUtc) && !validUtc(nowUtc)) receiptProblems.push('nowUtc is not UTC ISO');
  if (validUtc(nowUtc) && validUtc(input.evaluatedAtUtc) && Date.parse(input.evaluatedAtUtc) > Date.parse(nowUtc)) {
    receiptProblems.push('evaluatedAtUtc is in the future');
  }

  const healthProblems = readProblems(input.borrowerHealth);
  const before = input.borrowerHealth?.healthBefore;
  const after = input.borrowerHealth?.healthAfter;
  if (typeof input.borrowerHealth?.user !== 'string' || input.borrowerHealth.user.trim() === '') {
    healthProblems.push('user is missing');
  }
  if (typeof before !== 'number' || !Number.isFinite(before) || before <= 0) {
    healthProblems.push('healthBefore must be a positive number');
  }
  if (typeof after !== 'number' || !Number.isFinite(after) || after <= 0) {
    healthProblems.push('healthAfter must be a positive number');
  }
  if (healthProblems.length === 0 && typeof before === 'number' && typeof after === 'number') {
    if (before >= 1) healthProblems.push(`borrower was not liquidatable before the call (health ${before.toFixed(4)} >= 1.0000)`);
    if (after <= before) healthProblems.push(`health did not improve after the call (${before.toFixed(4)} -> ${after.toFixed(4)})`);
  }
  const health = linkResult(
    'borrowerHealth',
    input.borrowerHealth,
    healthProblems,
    `before ${typeof before === 'number' ? before.toFixed(4) : '?'} -> after ${typeof after === 'number' ? after.toFixed(4) : '?'}`,
  );

  const priceProblems = readProblems(input.oraclePrice);
  const price = input.oraclePrice?.priceUsd;
  const maxAge = input.oraclePrice?.maxAgeSeconds;
  if (typeof input.oraclePrice?.asset !== 'string' || input.oraclePrice.asset.trim() === '') {
    priceProblems.push('asset is missing');
  }
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    priceProblems.push('priceUsd must be a positive number');
  }
  if (typeof maxAge !== 'number' || !Number.isFinite(maxAge) || maxAge <= 0) {
    priceProblems.push('maxAgeSeconds must be a positive number');
  }
  if (readProblems(input.oraclePrice).length === 0 && validUtc(input.oraclePrice.readUtc)) {
    const ageMs = evaluatedMs - Date.parse(input.oraclePrice.readUtc);
    if (!Number.isFinite(ageMs) || ageMs < 0) {
      priceProblems.push('oracle read time is after the evaluation time');
    } else if (typeof maxAge === 'number' && Number.isFinite(maxAge) && ageMs > maxAge * 1000) {
      priceProblems.push(`oracle price is stale (${(ageMs / 1000).toFixed(1)}s > ${maxAge}s)`);
    }
  }
  const oracle = linkResult(
    'oraclePrice',
    input.oraclePrice,
    priceProblems,
    `priceUsd ${typeof price === 'number' ? price.toFixed(2) : '?'} asset ${input.oraclePrice?.asset ?? '?'}`,
  );

  const callProblems = readProblems(input.liquidationCall);
  if (input.liquidationCall?.status !== 'success') {
    callProblems.push(`liquidation status is ${String(input.liquidationCall?.status ?? 'missing')}, not success`);
  }
  if (input.liquidationCall?.eventFound !== true) callProblems.push('liquidation event is missing from the receipt');
  const liquidator = typeof input.liquidationCall?.liquidator === 'string' ? input.liquidationCall.liquidator.trim() : '';
  const contract = typeof input.liquidationCall?.contract === 'string' ? input.liquidationCall.contract.trim() : '';
  if (liquidator === '' || contract === '') callProblems.push('liquidator or contract is missing');
  else if (liquidator.toLowerCase() !== contract.toLowerCase()) callProblems.push('liquidator is not our contract');
  const covered = raw(input.liquidationCall?.debtCoveredRaw);
  const requested = raw(input.liquidationCall?.requestedDebtRaw);
  if (covered === undefined || covered <= 0n) callProblems.push('debtCoveredRaw must be a positive integer string');
  if (requested === undefined || requested <= 0n) callProblems.push('requestedDebtRaw must be a positive integer string');
  if (covered !== undefined && requested !== undefined && covered > requested) {
    callProblems.push(`debt covered ${covered.toString()} exceeds requested ${requested.toString()}`);
  }
  const call = linkResult(
    'liquidationCall',
    input.liquidationCall,
    callProblems,
    `debtCoveredRaw ${input.liquidationCall?.debtCoveredRaw ?? '?'} of requested ${input.liquidationCall?.requestedDebtRaw ?? '?'} liquidator ${liquidator}`,
  );

  const swapProblems = readProblems(input.swapPath);
  if (input.swapPath?.allowed !== true) swapProblems.push('swap path is not allowed');
  const swaps = input.swapPath?.swaps;
  if (typeof swaps !== 'number' || !Number.isInteger(swaps) || swaps < 1) swapProblems.push('swaps must be at least 1');
  const out = raw(input.swapPath?.collateralOutRaw);
  const minOut = raw(input.swapPath?.minOutRaw);
  if (out === undefined || out <= 0n) swapProblems.push('collateralOutRaw must be a positive integer string');
  if (minOut === undefined || minOut <= 0n) swapProblems.push('minOutRaw must be a positive integer string');
  if (out !== undefined && minOut !== undefined && out < minOut) {
    swapProblems.push(`collateral out ${out.toString()} is below min out ${minOut.toString()}`);
  }
  const swap = linkResult(
    'swapPath',
    input.swapPath,
    swapProblems,
    `allowed swaps ${typeof swaps === 'number' ? swaps : '?'} out ${input.swapPath?.collateralOutRaw ?? '?'} >= min ${input.swapPath?.minOutRaw ?? '?'}`,
  );

  const creditProblems = readProblems(input.ownerCredit);
  if (typeof input.ownerCredit?.owner !== 'string' || input.ownerCredit.owner.trim() === '') creditProblems.push('owner is missing');
  if (typeof input.ownerCredit?.asset !== 'string' || input.ownerCredit.asset.trim() === '') creditProblems.push('asset is missing');
  const balanceBefore = raw(input.ownerCredit?.balanceBeforeRaw);
  const balanceAfter = raw(input.ownerCredit?.balanceAfterRaw);
  const expectedProfit = raw(input.ownerCredit?.expectedProfitRaw);
  if (balanceBefore === undefined) creditProblems.push('balanceBeforeRaw must be a non-negative integer string');
  if (balanceAfter === undefined) creditProblems.push('balanceAfterRaw must be a non-negative integer string');
  if (expectedProfit === undefined || expectedProfit <= 0n) creditProblems.push('expectedProfitRaw must be a positive integer string');
  let creditDelta: bigint | undefined;
  if (balanceBefore !== undefined && balanceAfter !== undefined) {
    creditDelta = balanceAfter - balanceBefore;
    if (creditDelta < 0n) creditProblems.push(`owner balance fell by ${(-creditDelta).toString()}`);
    else if (expectedProfit !== undefined && expectedProfit > 0n && creditDelta < expectedProfit) {
      creditProblems.push(`owner credit ${creditDelta.toString()} is below expected profit ${expectedProfit.toString()}`);
    }
  }
  const credit = linkResult(
    'ownerCredit',
    input.ownerCredit,
    creditProblems,
    `delta ${creditDelta === undefined ? '?' : creditDelta.toString()} >= expected ${input.ownerCredit?.expectedProfitRaw ?? '?'}`,
  );

  const gasProblems = readProblems(input.gasSpent);
  const gasUsed = raw(input.gasSpent?.gasUsed);
  const gasPrice = raw(input.gasSpent?.effectiveGasPriceWei);
  const gasCost = raw(input.gasSpent?.gasCostWei);
  const gasCap = raw(input.gasSpent?.gasCapWei);
  const netProfit = raw(input.gasSpent?.netProfitRaw);
  const minProfit = raw(input.gasSpent?.minProfitRaw);
  if (gasUsed === undefined || gasUsed <= 0n) gasProblems.push('gasUsed must be a positive integer string');
  if (gasPrice === undefined || gasPrice <= 0n) gasProblems.push('effectiveGasPriceWei must be a positive integer string');
  if (gasCost === undefined) gasProblems.push('gasCostWei must be a non-negative integer string');
  if (gasCap === undefined || gasCap <= 0n) gasProblems.push('gasCapWei must be a positive integer string');
  if (netProfit === undefined || netProfit <= 0n) gasProblems.push('netProfitRaw must be a positive integer string');
  if (minProfit === undefined || minProfit < 0n) gasProblems.push('minProfitRaw must be a non-negative integer string');
  if (gasUsed !== undefined && gasPrice !== undefined && gasCost !== undefined) {
    const expectedCost = gasUsed * gasPrice;
    if (gasCost !== expectedCost) {
      gasProblems.push(`gasCostWei ${gasCost.toString()} does not equal gasUsed * effectiveGasPriceWei ${expectedCost.toString()}`);
    }
  }
  if (gasCost !== undefined && gasCap !== undefined && gasCost > gasCap) {
    gasProblems.push(`gas cost ${gasCost.toString()} exceeds cap ${gasCap.toString()}`);
  }
  if (netProfit !== undefined && minProfit !== undefined && netProfit > 0n && netProfit < minProfit) {
    gasProblems.push(`net profit ${netProfit.toString()} is below floor ${minProfit.toString()}`);
  }
  const gas = linkResult(
    'gasSpent',
    input.gasSpent,
    gasProblems,
    `gasUsed ${input.gasSpent?.gasUsed ?? '?'} cost ${input.gasSpent?.gasCostWei ?? '?'} <= cap ${input.gasSpent?.gasCapWei ?? '?'} net ${input.gasSpent?.netProfitRaw ?? '?'} >= floor ${input.gasSpent?.minProfitRaw ?? '?'}`,
  );

  const links = [health, oracle, call, swap, credit, gas];
  const failed = links.filter((link) => !link.ok).map((link) => link.link);
  const problems: string[] = [];
  if (receiptProblems.length > 0) problems.push(`receipt: ${receiptProblems.join('; ')}`);
  for (const link of links) {
    if (!link.ok) problems.push(`${link.link}: ${link.detail}`);
  }
  const ok = problems.length === 0;
  return {
    ok,
    txHash: typeof input.txHash === 'string' ? input.txHash : '',
    block: typeof input.block === 'number' ? input.block : 0,
    links,
    failed,
    ...(ok
      ? {}
      : {
          alert: {
            level: 'error' as const,
            message: `Debt loop broken: ${problems.join(' | ')}`,
            fix: 'Fix each failed link, then rerun npm run debt-loop on the next receipt; no live send until all six links pass.',
          },
        }),
  };
}

/** Plain or styled report lines: one line per link with value, source, UTC and PT. */
export function formatDebtLoopReport(verdict: DebtLoopVerdict, color = false): string[] {
  const esc = color ? '\u001b[' : '';
  const reset = color ? '\u001b[0m' : '';
  const header = color ? `${esc}1m== DEBT LOOP CHECK ==${reset}` : '== DEBT LOOP CHECK ==';
  const lines = [header, `tx ${verdict.txHash || 'MISSING'} block ${String(verdict.block)}`];
  for (const link of verdict.links) {
    const status = link.ok ? (color ? `${esc}32m[PASS]${reset}` : '[PASS]') : color ? `${esc}31m[FAIL]${reset}` : '[FAIL]';
    lines.push(
      `${status} ${link.link.padEnd(16)} ${link.detail} | source=${link.source} | read_utc=${link.readUtc} | read_pt=${link.readPt}`,
    );
  }
  const summary = verdict.ok
    ? `DEBT LOOP PASS: all six links pass`
    : `DEBT LOOP FAILED: ${verdict.failed.length > 0 ? verdict.failed.join(', ') : 'receipt metadata failed'}`;
  lines.push(color ? `${esc}${verdict.ok ? '32' : '31'}m${summary}${reset}` : summary);
  return lines;
}
