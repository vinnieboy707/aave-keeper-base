// PURPOSE: The checks that must pass before a bundle reaches a relay.
/**
 * The checks that must pass before a bundle reaches a relay.
 *
 * The bundle path posts a signed transaction directly, so it does not pass
 * through `act()`. `act()` refused to send unless the chain, the contract, the
 * operator role and the simulation all held; without that, a signed payload could
 * reach a relay with no proof that our key is the operator, that the contract is
 * the one in the chain entry, or that the call would succeed.
 *
 * This file is those checks, in the order that costs least first, with the
 * milliseconds each one took and the total the path paid. A refusal returns a
 * record with a code, the block, the nonce and what failed; the caller writes it
 * as an audit event and posts nothing. The relay function is never reached on a
 * refusal, which is proved by `guardedSubmit` below: the post is a callback that
 * only runs after a passing record.
 *
 * Nothing here signs. The reads and the `eth_call` are injected, so the whole file
 * is testable offline and the measurement is real.
 */
import { keccak256, type Address, type Hex } from 'viem';
import { flashLiquidatorAbi } from './abi.js';
import type { KeeperClient } from './chain.js';
import { lenderCapacityRefusal, type LoanSource } from './loan-source.js';
import { readLenderLiveBalance } from './market.js';

/** Every refusal the bundle path can produce before a post. */
export type PreflightCode =
  | 'chain'
  | 'contract'
  | 'contract-code'
  | 'operator'
  | 'nonce'
  | 'gas'
  | 'budget'
  | 'simulate'
  | 'lender_capacity';

export interface CheckTiming {
  code: PreflightCode;
  ok: boolean;
  ms: number;
}

export interface PreflightRecord {
  ok: boolean;
  /** `ok` when every check passed; the first code that failed otherwise. */
  code: PreflightCode | 'ok';
  block: number;
  nonce: number;
  /** The message for the operator, present only on a refusal. */
  failed?: string;
  /** Milliseconds inside each check, in the order they ran. */
  checks: CheckTiming[];
  /** Milliseconds from the first check to the last, measured here. */
  ms: number;
  /** True when `ms` is over the budget for the crossing-to-post window. */
  overBudget: boolean;
  /** The check that took the longest, named on every record. */
  slowest: PreflightCode | 'none';
}

/** The budget for every check before the post, in milliseconds. */
export const PREFLIGHT_BUDGET_MS = 200;

export interface PreflightInput {
  /** The chain this process is configured for. */
  expectedChainId: number;
  /** The chain the RPC answered with. Absent when that read failed. */
  rpcChainId?: number;
  /** The contract from the chain entry. */
  expectedContract: Address;
  /** The contract the payload is addressed to. */
  payloadContract: Address;
  /** The code at the contract. `undefined` or `0x` is no contract. */
  contractCode?: Hex;
  /** Expected runtime bytecode hash; a mismatch refuses as `contract-code`. */
  expectedCodeHash?: Hex;
  /** The address the key signs as. */
  signer: Address;
  /** `operator()` read from the contract. Absent when that read failed. */
  contractOperator?: Address;
  /** The nonce the keeper believes is next. Absent when that read failed. */
  expectedNonce: number | undefined;
  /** The nonce inside the signed payload. */
  payloadNonce: number;
  /** Set to false only for direct funding, where the Pool has no operator role. Defaults to true. */
  requireOperator?: boolean;
  /** The owner's balance, and what this attempt's gas costs. */
  ownerBalanceWei?: bigint;
  gasCostWei?: bigint;
  /** Wei that must remain in the signer after the attempt (the operator reserve). */
  reserveWei?: bigint;
  targetBlock: number;
  /** `eth_call` of the signed transaction at the target block. */
  simulate: () => Promise<Hex>;
  /** Chosen flash lender to re-read after simulation, immediately before signing or posting. */
  lender?: {
    name: string;
    symbol: string;
    debtAsset: Address;
    amount: bigint;
    balance: () => Promise<bigint>;
  };
  /** The clock, in milliseconds. Defaults to the wall clock. */
  now?: () => number;
}

/**
 * Runs every check and returns one record.
 *
 * Order: chain, contract, code, operator, nonce, gas, simulation, then the chosen
 * lender capacity when one is supplied. The cheap reads come first so a wrong
 * RPC or a wrong address never pays for an `eth_call`. The lender re-read is
 * last so it is as close to the signature or relay post as the flow allows.
 */
export async function bundlePreflight(input: PreflightInput): Promise<PreflightRecord> {
  const now = input.now ?? (() => performance.now());
  const started = now();
  const checks: CheckTiming[] = [];
  const record = (code: PreflightCode | 'ok', failed?: string): PreflightRecord => {
    const ms = now() - started;
    const slowest = checks.reduce<CheckTiming | undefined>(
      (worst, check) => (worst === undefined || check.ms > worst.ms ? check : worst),
      undefined,
    );
    return {
      ok: code === 'ok',
      code,
      block: input.targetBlock,
      nonce: input.payloadNonce,
      ...(failed === undefined ? {} : { failed }),
      checks,
      ms,
      overBudget: ms > PREFLIGHT_BUDGET_MS,
      slowest: slowest?.code ?? 'none',
    };
  };

  /** One check: times the body, records it, returns the refusal when it fails. */
  const run = async (
    code: PreflightCode,
    body: () => Promise<string | undefined> | string | undefined,
  ): Promise<string | undefined> => {
    const at = now();
    let failed: string | undefined;
    try {
      failed = await body();
    } catch (err) {
      // strict: the failure text is kept in failed and returned as the check row
      failed = `${code} read FAILED: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
    }
    checks.push({ code, ok: failed === undefined, ms: now() - at });
    return failed;
  };

  let failed = await run('chain', () => {
    if (input.rpcChainId === undefined) return 'the chain id could not be read, so the chain is unproven';
    if (input.rpcChainId !== input.expectedChainId) {
      return `the RPC reports chain ${input.rpcChainId}, expected ${input.expectedChainId}`;
    }
    return undefined;
  });
  if (failed !== undefined) return record('chain', failed);

  failed = await run('contract', () =>
    input.payloadContract.toLowerCase() === input.expectedContract.toLowerCase()
      ? undefined
      : `the payload is addressed to ${input.payloadContract}, but the chain entry names ${input.expectedContract}`,
  );
  if (failed !== undefined) return record('contract', failed);

  failed = await run('contract-code', () => {
    if (input.contractCode === undefined || input.contractCode === '0x') {
      return `there is no contract code at ${input.expectedContract}`;
    }
    if (input.expectedCodeHash !== undefined) {
      const got = keccak256(input.contractCode);
      if (got.toLowerCase() !== input.expectedCodeHash.toLowerCase()) {
        return `the code at ${input.expectedContract} hashes to ${got}, expected ${input.expectedCodeHash}`;
      }
    }
    return undefined;
  });
  if (failed !== undefined) return record('contract-code', failed);

  if (input.requireOperator !== false) {
    failed = await run('operator', () => {
      if (input.contractOperator === undefined) return 'operator() could not be read, so the role is unproven';
      if (input.signer.toLowerCase() === input.contractOperator.toLowerCase()) return undefined;
      return (
        `the signing key is ${input.signer}, but ${input.expectedContract} names ${input.contractOperator} as operator; ` +
        'the owner must call setOperator, or the keeper must use the operator key'
      );
    });
    if (failed !== undefined) return record('operator', failed);
  }

  failed = await run('nonce', () => {
    if (input.expectedNonce === undefined) {
      return 'the signer nonce could not be read, so the payload nonce is unproven';
    }
    return input.payloadNonce === input.expectedNonce
      ? undefined
      : `the payload carries nonce ${input.payloadNonce}, but the chain says ${input.expectedNonce} is next`;
  });
  if (failed !== undefined) return record('nonce', failed);

  failed = await run('gas', () => {
    if (input.ownerBalanceWei === undefined || input.gasCostWei === undefined) {
      return 'the balance or the gas cost could not be read, so the payment is unproven';
    }
    const reserveWei = input.reserveWei ?? 0n;
    const requiredWei = input.gasCostWei + reserveWei;
    if (input.ownerBalanceWei < requiredWei) {
      return reserveWei > 0n
        ? `the signer holds ${input.ownerBalanceWei} wei, under the ${input.gasCostWei} wei this attempt can cost plus the ${reserveWei} wei reserve`
        : `the signer holds ${input.ownerBalanceWei} wei, under the ${input.gasCostWei} wei this attempt can cost`;
    }
    return undefined;
  });
  if (failed !== undefined) return record('gas', failed);

  failed = await run('simulate', async () => {
    try {
      await input.simulate();
      return undefined;
    } catch (err) {
      // strict: the revert reason is returned as this check's failure message
      const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
      const where = input.targetBlock > 0 ? ` at block ${input.targetBlock}` : '';
      return `the signed call reverts${where}: ${message}`;
    }
  });
  if (failed !== undefined) return record('simulate', failed);

  if (input.lender !== undefined) {
    const lender = input.lender;
    failed = await run('lender_capacity', async () => {
      let held: bigint;
      try {
        held = await lender.balance();
      } catch (err) {
        // strict: the read failure is returned as the check failure, never treated as a balance
        const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
        return `cannot read the chosen ${lender.name} live balance of ${lender.debtAsset}: ${message}`;
      }
      return lenderCapacityRefusal({
        name: lender.name,
        symbol: lender.symbol,
        held,
        amount: lender.amount,
      });
    });
    if (failed !== undefined) return record('lender_capacity', failed);
  }

  return record('ok');
}

/** The fresh reads a pre-send check needs from a chain client. */
export interface PreSendReads {
  chainId: () => Promise<number>;
  code: (contract: Address) => Promise<Hex | undefined>;
  operator: (contract: Address) => Promise<Address>;
  nonce: (signer: Address) => Promise<number>;
  balance: (signer: Address) => Promise<bigint>;
  lenderBalance: (source: LoanSource, debtAsset: Address) => Promise<bigint>;
}

/** Reads the shared pre-send checks from the keeper's chain client. */
export function keeperPreSendReads(client: KeeperClient): PreSendReads {
  return {
    chainId: () => client.getChainId(),
    code: (contract) => client.getCode({ address: contract }),
    operator: (contract) =>
      client.readContract({ address: contract, abi: flashLiquidatorAbi, functionName: 'operator' }),
    nonce: (signer) => client.getTransactionCount({ address: signer, blockTag: 'pending' }),
    balance: (signer) => client.getBalance({ address: signer }),
    lenderBalance: (source, debtAsset) => readLenderLiveBalance(client, source, debtAsset),
  };
}

export interface PreSendInput {
  /** Chain id from config. */
  expectedChainId: number;
  /** The contract whose code must exist and, on the flash path, whose operator() must match. */
  contract: Address;
  /** Expected runtime bytecode hash for the configured FlashLiquidator. */
  expectedCodeHash?: Hex;
  /** The FlashLiquidator whose operator() is compared with the signer. Omit only for direct funding, where the Pool has no operator role. */
  operatorContract?: Address;
  signer: Address;
  /** The nonce the transaction will be signed with. */
  payloadNonce: number;
  /** The most this send can cost in gas. */
  gasCostWei: bigint;
  /** Wei that must remain in the signer after the send (the operator reserve). */
  reserveWei?: bigint;
  /** Block for the simulation; 0 when unknown. */
  targetBlock?: number;
  simulate: () => Promise<Hex>;
  /** Chosen flash lender to re-read after simulation and before signing. Omit only for direct funding. */
  lender?: {
    source: LoanSource;
    debtAsset: Address;
    debtAssetSymbol: string;
    amount: bigint;
  };
  reads: PreSendReads;
  now?: () => number;
}

/**
 * The fresh check every send runs before it signs or broadcasts: chain id,
 * contract code, operator role (when a FlashLiquidator exists), nonce, balance
 * and simulation. Reads are injected so offline tests drive every refusal.
 */
export async function preSendPreflight(input: PreSendInput): Promise<PreflightRecord> {
  const readOrUndefined = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await read();
    // strict: the caller turns undefined into a named preflight refusal with the check code; the read detail is not available here
    } catch {
      return undefined;
    }
  };
  const rpcChainId = await readOrUndefined(input.reads.chainId);
  const contractCode = await readOrUndefined(() => input.reads.code(input.contract));
  const operatorContract = input.operatorContract;
  const contractOperator =
    operatorContract === undefined
      ? undefined
      : await readOrUndefined(() => input.reads.operator(operatorContract));
  const expectedNonce = await readOrUndefined(() => input.reads.nonce(input.signer));
  const ownerBalanceWei = await readOrUndefined(() => input.reads.balance(input.signer));
  const lenderInput = input.lender;
  const lender =
    lenderInput === undefined
      ? undefined
      : {
          name: lenderInput.source.name,
          symbol: lenderInput.debtAssetSymbol,
          debtAsset: lenderInput.debtAsset,
          amount: lenderInput.amount,
          balance: () => input.reads.lenderBalance(lenderInput.source, lenderInput.debtAsset),
        };
  return bundlePreflight({
    expectedChainId: input.expectedChainId,
    rpcChainId,
    expectedContract: input.contract,
    payloadContract: input.contract,
    contractCode,
    ...(input.expectedCodeHash === undefined ? {} : { expectedCodeHash: input.expectedCodeHash }),
    signer: input.signer,
    contractOperator,
    requireOperator: operatorContract !== undefined,
    expectedNonce,
    payloadNonce: input.payloadNonce,
    ownerBalanceWei,
    gasCostWei: input.gasCostWei,
    reserveWei: input.reserveWei,
    targetBlock: input.targetBlock ?? 0,
    simulate: input.simulate,
    ...(lender === undefined ? {} : { lender }),
    now: input.now,
  });
}

/** Runs the fresh pre-send check and throws a plain refusal before any signing. */
export async function preSendGuard(input: PreSendInput): Promise<PreflightRecord> {
  const record = await preSendPreflight(input);
  if (!record.ok) {
    throw new Error(`send refused (${record.code}): ${record.failed ?? 'preflight failed'}`);
  }
  return record;
}

export interface PreparedSendGuardInput {
  expectedChainId: number;
  /** The configured FlashLiquidator; undefined refuses because the operator role is unproven. */
  contract: Address | undefined;
  /** Expected runtime bytecode hash for the configured FlashLiquidator. */
  expectedCodeHash?: Hex;
  signer: Address;
  nonce: number;
  gasBid: bigint | undefined;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  /** Wei that must remain in the signer after the attempt (the operator reserve). */
  reserveWei?: bigint;
  /** The chosen flash lender, re-read after simulation and before the raw broadcast. */
  lender: NonNullable<PreSendInput['lender']>;
  simulate: (contract: Address) => Promise<Hex>;
  reads: PreSendReads;
  now?: () => number;
}

/** Fresh pre-send check for a raw pre-signed payload before sendRawTransaction. */
export async function preSendPreparedGuard(input: PreparedSendGuardInput): Promise<PreflightRecord> {
  const contract = input.contract;
  if (contract === undefined) {
    throw new Error(
      'send refused (contract): FLASH_LIQUIDATOR is not set, so the signing key cannot be proven to be operator() and nothing was broadcast',
    );
  }
  return preSendGuard({
    expectedChainId: input.expectedChainId,
    contract,
    ...(input.expectedCodeHash === undefined ? {} : { expectedCodeHash: input.expectedCodeHash }),
    operatorContract: contract,
    signer: input.signer,
    payloadNonce: input.nonce,
    gasCostWei: (input.gasBid ?? input.gasLimit) * input.maxFeePerGas,
    reserveWei: input.reserveWei,
    lender: input.lender,
    simulate: () => input.simulate(contract),
    reads: input.reads,
    now: input.now,
  });
}

/**
 * The one way a bundle reaches a relay: the checks run first, and the post is a
 * callback that only a passing record reaches.
 *
 * A refusal returns no relay answers at all. That is the property the tests
 * assert: with the flag on, a non-operator key or a reverting call never contacts
 * a relay, because the post function is not called.
 */
export async function guardedSubmit<T>(input: {
  preflight: () => Promise<PreflightRecord>;
  post: () => Promise<T>;
}): Promise<{ record: PreflightRecord; posted: false; answers?: undefined } | { record: PreflightRecord; posted: true; answers: T }> {
  const record = await input.preflight();
  if (!record.ok) return { record, posted: false };
  // A passing preflight that took longer than the 200 ms budget is still a
  // refusal: the target block may already be gone. The post callback never runs.
  if (record.overBudget) {
    return {
      record: {
        ...record,
        ok: false,
        code: 'budget',
        failed: `preflight took ${record.ms} ms, over the ${PREFLIGHT_BUDGET_MS} ms budget`,
      },
      posted: false,
    };
  }
  const answers = await input.post();
  return { record, posted: true, answers };
}
