/**
 * Rules for the first-send rehearsal: one simulated liquidation on a local
 * Ethereum mainnet fork, against the live FlashLiquidator.
 *
 * The rehearsal sends nothing on mainnet. It runs the 40 readiness checks with
 * the phone signer present, refuses on any failed check, requires the local
 * fork to answer chain 1 with the real contract code and roles, simulates the
 * liquidation call, sends it only to the local anvil fork, and then compares the
 * net after gas with the dollar floor (gas cost plus the policy margin, $0.01).
 *
 * Every refusal path returns one named code and a message. A refusal is never a
 * pass, and a failed read is never reported as zero.
 */
import { FINISH_CHAIN_ID, FINISH_CONTRACT, FINISH_OPERATOR, FINISH_OWNER } from './finish-plan.mjs';
import { parseReadiness, readinessRefusal as readinessGateRefusal } from './phone-command.js';

export const REHEARSAL_CHAIN_ID = FINISH_CHAIN_ID;
export const REHEARSAL_CONTRACT = FINISH_CONTRACT;
export const REHEARSAL_OWNER = FINISH_OWNER;
export const REHEARSAL_OPERATOR = FINISH_OPERATOR;
export const REHEARSAL_FORK_ENV = 'MAINNET_FORK_RPC_URL';
export const REHEARSAL_BLOCK_ENV = 'MAINNET_FORK_BLOCK';
export const REHEARSAL_FORK_PORT_ENV = 'MAINNET_FORK_PORT';
export const REHEARSAL_FORK_UNSET = 'FORK_RPC_UNSET';
export const USD8 = 100_000_000n;

export type RehearsalRefusalCode =
  | 'FORK_RPC_UNSET'
  | 'FORK_RPC_INVALID'
  | 'FORK_BLOCK_INVALID'
  | 'FORK_START_FAILED'
  | 'FORK_NOT_LOCAL'
  | 'READINESS_REFUSED'
  | 'FORK_READ_FAILED'
  | 'FORK_CHAIN_REFUSED'
  | 'CONTRACT_MISSING'
  | 'CONTRACT_STATE_REFUSED'
  | 'NO_LIQUIDATABLE_ACCOUNT'
  | 'NO_SWAP_PATH'
  | 'PATH_NOT_ALLOWED'
  | 'SIMULATION_REVERTED'
  | 'LIQUIDATION_REVERTED'
  | 'NO_LIQUIDATED_EVENT'
  | 'OWNER_NOT_PAID'
  | 'CONTRACT_BALANCE_NOT_EMPTY'
  | 'PROFIT_NOT_POSITIVE'
  | 'BONUS_NOT_POSITIVE'
  | 'FLOOR_POLICY_REFUSED'
  | 'NET_BELOW_FLOOR';

export interface ForkIdentityInput {
  chainId: number;
  blockNumber: bigint;
  codeBytes: number;
  owner?: string;
  operator?: string;
  paused?: boolean;
}

export interface PreparationFacts {
  accountFound: boolean;
  pathFound: boolean;
  pathAllowed: boolean;
  debtToCover: bigint;
  summary?: string;
}

export type SimulationResult = { ok: true } | { ok: false; error: string };

export interface LiquidationOutcome {
  receiptStatus: 'success' | 'reverted';
  liquidated: boolean;
  profitTokenWei: bigint;
  ownerDeltaTokenWei: bigint;
  contractBalanceWei: bigint;
  profitUsd8: bigint;
  gasCostUsd8: bigint;
  bonusUsd8: bigint;
  gasUsed: bigint;
  effectiveGasPriceWei: bigint;
  gasCostWei: bigint;
  collateralUsd8?: bigint;
  coveredUsd8?: bigint;
}

export interface StartedFork {
  localUrl: string;
  stop(): void;
}

export interface RehearsalDeps {
  env: NodeJS.ProcessEnv;
  now(): Date;
  log(line: string): void;
  logError(line: string): void;
  minProfitOverGasUsd8(): bigint;
  startFork(upstreamRpcUrl: string, blockNumber: bigint | undefined): Promise<StartedFork>;
  runReadiness(localForkUrl: string): { status: number | null; output: string };
  readForkIdentity(localForkUrl: string): Promise<ForkIdentityInput>;
  prepareFork(localForkUrl: string): Promise<PreparationFacts>;
  simulateLiquidation(localForkUrl: string): Promise<SimulationResult>;
  executeLiquidation(localForkUrl: string): Promise<LiquidationOutcome>;
}

const BANNER = [
  '================================================================',
  'FIRST-SEND REHEARSAL — LOCAL MAINNET FORK ONLY',
  'THIS SCRIPT SENDS NOTHING ON MAINNET. It signs nothing and broadcasts nothing on mainnet.',
  'One simulated liquidation runs on a local anvil fork of Ethereum mainnet.',
  '================================================================',
];

function refusal(code: RehearsalRefusalCode, detail: string): string {
  return `${code} — ${detail}`;
}

function plainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

/** Format an 8-decimal USD integer without a float; always shows at least two decimals. */
export function formatUsd8(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = abs / USD8;
  const fraction = (abs % USD8).toString().padStart(8, '0').replace(/0+$/, '');
  const cents = fraction.length < 2 ? fraction.padEnd(2, '0') : fraction;
  return `${sign}$${whole.toString()}.${cents}`;
}

/** Convert a policy USD number to the integer 8-decimal USD scale used here. */
export function usdToUsd8(value: number, name: string): bigint {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite, non-negative USD amount, got ${String(value)}`);
  }
  return BigInt(Math.round(value * 100_000_000));
}

function formatReadTime(date: Date): string {
  const utc = `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${utc} / ${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')} ${part('timeZoneName')}`;
}

function displayRpcSource(url: string): string {
  try {
    const parsed = new URL(url);
    const hasPath = parsed.pathname !== '' && parsed.pathname !== '/';
    if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '' || hasPath) {
      return `${parsed.protocol}//${parsed.host}/[redacted]`;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    // strict: display only; a malformed URL is shown as invalid and never echoed
    return '(invalid URL)';
  }
}

function forkEnvRefusal(env: NodeJS.ProcessEnv): string | undefined {
  const raw = env[REHEARSAL_FORK_ENV]?.trim() ?? '';
  if (raw === '') {
    return refusal(
      'FORK_RPC_UNSET',
      `${REHEARSAL_FORK_ENV} is not set. The first-send rehearsal needs a mainnet fork RPC; this is a refusal, not a pass. Set ${REHEARSAL_FORK_ENV}=https://ethereum-rpc.publicnode.com and run again.`,
    );
  }
  if (raw.includes(',')) {
    return refusal('FORK_RPC_INVALID', `${REHEARSAL_FORK_ENV} must be one URL, not a comma-separated list`);
  }
  if (
    !/^https:\/\/[^\s]+$/.test(raw) &&
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s]*)?$/.test(raw)
  ) {
    return refusal('FORK_RPC_INVALID', `${REHEARSAL_FORK_ENV} must be an https URL (a local http URL is accepted only for tests)`);
  }
  return undefined;
}

function blockInput(env: NodeJS.ProcessEnv): { block?: bigint; refusal?: string } {
  const raw = env[REHEARSAL_BLOCK_ENV]?.trim() ?? '';
  if (raw === '') return {};
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    return { refusal: refusal('FORK_BLOCK_INVALID', `${REHEARSAL_BLOCK_ENV} must be a positive whole block number, got ${raw}`) };
  }
  return { block: BigInt(raw) };
}

function localForkRefusal(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (error) {
    // strict: a malformed send target is refused loudly with a constant message
    return refusal('FORK_NOT_LOCAL', `send target ${displayRpcSource(url)} is not a valid URL: ${plainError(error)}`);
  }
  const localHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (!localHost || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    return refusal(
      'FORK_NOT_LOCAL',
      `send target ${displayRpcSource(url)} is not local; the rehearsal sends only to a local anvil fork and never to mainnet`,
    );
  }
  return undefined;
}

function readinessRefusal(input: { status: number | null; output: string }): string | undefined {
  const readiness = parseReadiness(input.output);
  const gate = readinessGateRefusal(readiness);
  if (gate === undefined && input.status === 0) return undefined;
  const detail =
    gate ??
    `preflight exited with status ${input.status === null ? 'null' : String(input.status)} without READINESS: PASS 40/40`;
  return refusal(
    'READINESS_REFUSED',
    `${detail}. The phone signer must be present and all 40 readiness checks must pass; no liquidation was simulated.`,
  );
}

function readinessReportLines(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(?:FAIL|WARN|READINESS:|preflight crashed:)/.test(line));
}

function forkIdentityRefusal(input: ForkIdentityInput): string | undefined {
  if (input.chainId !== REHEARSAL_CHAIN_ID) {
    return refusal('FORK_CHAIN_REFUSED', `fork chain id is ${input.chainId}, expected ${REHEARSAL_CHAIN_ID} (Ethereum mainnet)`);
  }
  if (input.codeBytes <= 0) {
    return refusal('CONTRACT_MISSING', `no contract code at ${REHEARSAL_CONTRACT} on the local fork`);
  }
  if (input.paused === undefined) {
    return refusal('CONTRACT_STATE_REFUSED', `paused() could not be read from ${REHEARSAL_CONTRACT}`);
  }
  if (input.paused) {
    return refusal('CONTRACT_STATE_REFUSED', `contract ${REHEARSAL_CONTRACT} is paused`);
  }
  if (input.owner === undefined || input.owner === '') {
    return refusal('CONTRACT_STATE_REFUSED', `owner() could not be read from ${REHEARSAL_CONTRACT}`);
  }
  if (input.owner.toLowerCase() !== REHEARSAL_OWNER.toLowerCase()) {
    return refusal('CONTRACT_STATE_REFUSED', `contract owner is ${input.owner}, expected ${REHEARSAL_OWNER}`);
  }
  if (input.operator === undefined || input.operator === '') {
    return refusal('CONTRACT_STATE_REFUSED', `operator() could not be read from ${REHEARSAL_CONTRACT}`);
  }
  if (input.operator.toLowerCase() !== REHEARSAL_OPERATOR.toLowerCase()) {
    return refusal('CONTRACT_STATE_REFUSED', `contract operator is ${input.operator}, expected ${REHEARSAL_OPERATOR}`);
  }
  return undefined;
}

function preparationRefusal(input: PreparationFacts): string | undefined {
  if (!input.accountFound) {
    return refusal('NO_LIQUIDATABLE_ACCOUNT', 'no watched account could be made liquidatable on the local fork');
  }
  if (!input.pathFound) {
    return refusal('NO_SWAP_PATH', 'no allowed swap path builds from the collateral asset to the debt asset');
  }
  if (!input.pathAllowed) {
    return refusal('PATH_NOT_ALLOWED', 'the contract does not allow the swap path the liquidation needs');
  }
  if (input.debtToCover <= 0n) {
    return refusal('NO_LIQUIDATABLE_ACCOUNT', 'the 50% close factor leaves 0 debt to cover');
  }
  return undefined;
}

function simulationRefusal(input: SimulationResult): string | undefined {
  if (input.ok) return undefined;
  const detail = input.error.trim() === '' ? 'eth_call of liquidate from the operator reverted' : input.error.trim();
  return refusal('SIMULATION_REVERTED', `eth_call of liquidate from the operator reverted on the local fork: ${detail}`);
}

function liquidationRefusal(outcome: LiquidationOutcome): string | undefined {
  if (outcome.receiptStatus !== 'success') {
    return refusal('LIQUIDATION_REVERTED', 'the fork liquidation transaction did not succeed');
  }
  if (!outcome.liquidated) {
    return refusal('NO_LIQUIDATED_EVENT', 'the transaction succeeded on the fork but emitted no Liquidated event');
  }
  if (outcome.ownerDeltaTokenWei !== outcome.profitTokenWei) {
    return refusal(
      'OWNER_NOT_PAID',
      `owner balance changed by ${outcome.ownerDeltaTokenWei}, the event says profit ${outcome.profitTokenWei}`,
    );
  }
  if (outcome.contractBalanceWei !== 0n) {
    return refusal('CONTRACT_BALANCE_NOT_EMPTY', `contract kept ${outcome.contractBalanceWei} wei after the liquidation`);
  }
  if (outcome.profitTokenWei <= 0n || outcome.profitUsd8 <= 0n) {
    return refusal(
      'PROFIT_NOT_POSITIVE',
      `the liquidation paid the owner nothing (profit ${outcome.profitTokenWei} token units, ${formatUsd8(outcome.profitUsd8)})`,
    );
  }
  if (outcome.bonusUsd8 <= 0n) {
    return refusal('BONUS_NOT_POSITIVE', `the gross bonus is ${formatUsd8(outcome.bonusUsd8)}; it must be positive`);
  }
  return undefined;
}

interface ProfitVerdict {
  ok: boolean;
  floorUsd8: bigint;
  netUsd8: bigint;
  refusal?: string;
}

function profitFloorVerdict(input: {
  gasCostUsd8: bigint;
  profitUsd8: bigint;
  bonusUsd8: bigint;
  minProfitOverGasUsd8: bigint;
}): ProfitVerdict {
  if (
    input.gasCostUsd8 < 0n ||
    input.profitUsd8 < 0n ||
    input.bonusUsd8 < 0n ||
    input.minProfitOverGasUsd8 < 0n
  ) {
    throw new Error('the floor check cannot use a negative USD amount');
  }
  const floorUsd8 = input.gasCostUsd8 + input.minProfitOverGasUsd8;
  const netUsd8 = input.profitUsd8 - input.gasCostUsd8;
  if (netUsd8 < floorUsd8) {
    return {
      ok: false,
      floorUsd8,
      netUsd8,
      refusal: refusal(
        'NET_BELOW_FLOOR',
        `net ${formatUsd8(netUsd8)} is below the floor ${formatUsd8(floorUsd8)} (gas ${formatUsd8(input.gasCostUsd8)} + ${formatUsd8(input.minProfitOverGasUsd8)} margin)`,
      ),
    };
  }
  return { ok: true, floorUsd8, netUsd8 };
}

/** Run the whole rehearsal. Returns 0 only when every refusal check passed. */
export async function runFirstSendRehearsal(deps: RehearsalDeps): Promise<number> {
  for (const line of BANNER) deps.log(line);

  const refuse = (reason: string): number => {
    deps.logError(`REFUSED: ${reason}`);
    return 1;
  };

  const forkReason = forkEnvRefusal(deps.env);
  if (forkReason !== undefined) return refuse(forkReason);

  const block = blockInput(deps.env);
  if (block.refusal !== undefined) return refuse(block.refusal);

  const upstream = (deps.env[REHEARSAL_FORK_ENV] ?? '').trim();
  deps.log(`fork source: ${displayRpcSource(upstream)}; local fork only; read ${formatReadTime(deps.now())}`);

  let started: StartedFork;
  try {
    started = await deps.startFork(upstream, block.block);
  } catch (error) {
    // strict: turned into REFUSED FORK_START_FAILED; no fork runs after this
    return refuse(refusal('FORK_START_FAILED', plainError(error)));
  }

  const localReason = localForkRefusal(started.localUrl);
  if (localReason !== undefined) {
    started.stop();
    return refuse(localReason);
  }

  try {
    let readiness: { status: number | null; output: string };
    try {
      readiness = deps.runReadiness(started.localUrl);
    } catch (error) {
      // strict: turned into REFUSED READINESS_REFUSED; no liquidation is simulated
      return refuse(refusal('READINESS_REFUSED', `preflight could not run: ${plainError(error)}`));
    }
    for (const line of readinessReportLines(readiness.output)) deps.log(line);
    const readinessReason = readinessRefusal(readiness);
    if (readinessReason !== undefined) return refuse(readinessReason);
    deps.log(
      `readiness: PASS 40/40, 0 skipped (source scripts/preflight.ts against ${displayRpcSource(started.localUrl)}; read ${formatReadTime(deps.now())})`,
    );

    let identity: ForkIdentityInput;
    try {
      identity = await deps.readForkIdentity(started.localUrl);
    } catch (error) {
      // strict: turned into REFUSED FORK_READ_FAILED; no identity is assumed
      return refuse(refusal('FORK_READ_FAILED', plainError(error)));
    }
    const identityReason = forkIdentityRefusal(identity);
    if (identityReason !== undefined) return refuse(identityReason);
    deps.log(
      `fork identity: chain ${identity.chainId}, block ${identity.blockNumber}, ${identity.codeBytes} bytes at ${REHEARSAL_CONTRACT}; source local anvil fork; read ${formatReadTime(deps.now())}`,
    );

    let facts: PreparationFacts;
    try {
      facts = await deps.prepareFork(started.localUrl);
    } catch (error) {
      // strict: turned into REFUSED FORK_READ_FAILED; no account or path is assumed
      return refuse(refusal('FORK_READ_FAILED', plainError(error)));
    }
    if (facts.summary !== undefined && facts.summary !== '') deps.log(`preparation: ${facts.summary}`);
    const prepReason = preparationRefusal(facts);
    if (prepReason !== undefined) return refuse(prepReason);

    let simulation: SimulationResult;
    try {
      simulation = await deps.simulateLiquidation(started.localUrl);
    } catch (error) {
      // strict: turned into REFUSED SIMULATION_REVERTED; nothing is sent
      return refuse(refusal('SIMULATION_REVERTED', plainError(error)));
    }
    const simReason = simulationRefusal(simulation);
    if (simReason !== undefined) return refuse(simReason);

    let outcome: LiquidationOutcome;
    try {
      outcome = await deps.executeLiquidation(started.localUrl);
    } catch (error) {
      // strict: turned into REFUSED LIQUIDATION_REVERTED; no receipt is assumed
      return refuse(refusal('LIQUIDATION_REVERTED', plainError(error)));
    }
    const outcomeReason = liquidationRefusal(outcome);
    if (outcomeReason !== undefined) return refuse(outcomeReason);

    let marginUsd8: bigint;
    try {
      marginUsd8 = deps.minProfitOverGasUsd8();
    } catch (error) {
      // strict: turned into REFUSED FLOOR_POLICY_REFUSED; no margin is assumed
      return refuse(refusal('FLOOR_POLICY_REFUSED', plainError(error)));
    }
    if (marginUsd8 < 0n) {
      return refuse(refusal('FLOOR_POLICY_REFUSED', `the policy profit margin cannot be negative (${marginUsd8} USD8)`));
    }

    const verdict = profitFloorVerdict({
      gasCostUsd8: outcome.gasCostUsd8,
      profitUsd8: outcome.profitUsd8,
      bonusUsd8: outcome.bonusUsd8,
      minProfitOverGasUsd8: marginUsd8,
    });
    const readAt = formatReadTime(deps.now());
    deps.log(`result (source local anvil fork at block ${identity.blockNumber}; read ${readAt}):`);
    deps.log(
      `  gas cost: ${outcome.gasUsed} gas * ${outcome.effectiveGasPriceWei} wei/gas = ${outcome.gasCostWei} wei = ${formatUsd8(outcome.gasCostUsd8)}`,
    );
    deps.log(
      `  bonus: ${formatUsd8(outcome.bonusUsd8)}` +
        (outcome.collateralUsd8 !== undefined && outcome.coveredUsd8 !== undefined
          ? ` (collateral ${formatUsd8(outcome.collateralUsd8)} - debt ${formatUsd8(outcome.coveredUsd8)})`
          : ''),
    );
    deps.log(
      `  floor: ${formatUsd8(verdict.floorUsd8)} (gas ${formatUsd8(outcome.gasCostUsd8)} + ${formatUsd8(marginUsd8)} margin)`,
    );
    deps.log(
      `  net: ${formatUsd8(verdict.netUsd8)} (profit ${formatUsd8(outcome.profitUsd8)} - gas ${formatUsd8(outcome.gasCostUsd8)})`,
    );
    if (!verdict.ok && verdict.refusal !== undefined) return refuse(verdict.refusal);

    deps.log(`REHEARSAL PASSED: one liquidation simulated on the local mainnet fork; nothing was sent on mainnet (read ${readAt}).`);
    return 0;
  } finally {
    started.stop();
  }
}
