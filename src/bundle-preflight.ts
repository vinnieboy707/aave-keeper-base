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
import type { Address, Hex } from 'viem';

/** Every refusal the bundle path can produce before a post. */
export type PreflightCode =
  | 'chain'
  | 'contract'
  | 'contract-code'
  | 'operator'
  | 'nonce'
  | 'gas'
  | 'simulate';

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
  /** The address the key signs as. */
  signer: Address;
  /** `operator()` read from the contract. Absent when that read failed. */
  contractOperator?: Address;
  /** The nonce the keeper believes is next. */
  expectedNonce: number;
  /** The nonce inside the signed payload. */
  payloadNonce: number;
  /** The owner's balance, and what this attempt's gas costs. */
  ownerBalanceWei?: bigint;
  gasCostWei?: bigint;
  targetBlock: number;
  /** `eth_call` of the signed transaction at the target block. */
  simulate: () => Promise<Hex>;
  /** The clock, in milliseconds. Defaults to the wall clock. */
  now?: () => number;
}

/**
 * Runs every check and returns one record.
 *
 * Order: chain, contract, code, operator, nonce, gas, simulation. The cheap reads
 * come first so a wrong RPC or a wrong address never pays for an `eth_call`.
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

  failed = await run('contract-code', () =>
    input.contractCode === undefined || input.contractCode === '0x'
      ? `there is no contract code at ${input.expectedContract}`
      : undefined,
  );
  if (failed !== undefined) return record('contract-code', failed);

  failed = await run('operator', () => {
    if (input.contractOperator === undefined) return 'operator() could not be read, so the role is unproven';
    if (input.signer.toLowerCase() === input.contractOperator.toLowerCase()) return undefined;
    return (
      `the signing key is ${input.signer}, but ${input.expectedContract} names ${input.contractOperator} as operator; ` +
      'the owner must call setOperator, or the keeper must use the operator key'
    );
  });
  if (failed !== undefined) return record('operator', failed);

  failed = await run('nonce', () =>
    input.payloadNonce === input.expectedNonce
      ? undefined
      : `the payload carries nonce ${input.payloadNonce}, but the chain says ${input.expectedNonce} is next`,
  );
  if (failed !== undefined) return record('nonce', failed);

  failed = await run('gas', () => {
    if (input.ownerBalanceWei === undefined || input.gasCostWei === undefined) {
      return 'the balance or the gas cost could not be read, so the payment is unproven';
    }
    if (input.ownerBalanceWei < input.gasCostWei) {
      return `the signer holds ${input.ownerBalanceWei} wei, under the ${input.gasCostWei} wei this attempt can cost`;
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
      return `the signed call reverts at block ${input.targetBlock}: ${message}`;
    }
  });
  if (failed !== undefined) return record('simulate', failed);

  return record('ok');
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
  const answers = await input.post();
  return { record, posted: true, answers };
}
