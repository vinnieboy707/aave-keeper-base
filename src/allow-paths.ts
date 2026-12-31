// PURPOSE: The owner step that allows the keeper's swap paths, made chain-aware.
/**
 * The owner step that allows the keeper's swap paths, made chain-aware.
 *
 * Four laws, each with a test in `tests/allow-paths.test.ts`:
 *
 * 1. **The chain comes from config.** `CHAIN_ID` picks the chain entry, and the
 *    RPC must answer as that id. A wrong chain is refused by name.
 * 2. **A token is read, never remembered.** A path on chain 1 is built from the
 *    Aave pool's own reserve list, matched to the keeper's Base path by symbol.
 *    A symbol with no mainnet reserve is dropped with its reason, and a token
 *    with no code or no pool at the fee tier is a FAILED read, not a path.
 * 3. **The key is the contract owner.** A key that is not `owner()`, or that
 *    disagrees with `OWNER_ADDRESS`, is refused before any estimate.
 * 4. **The owner pays.** The balance must cover the estimated gas of every
 *    pending send before the first one is signed.
 */
import type { Address } from 'viem';
import { redactSecrets } from './logger.js';
import { AUDIT_PATH, appendAudit } from './policy.js';

/** Named ceiling for one owner call's estimated gas cost, in USD. DERIVED. */
export const DEFAULT_OWNER_GAS_CEILING_USD = 1.0;

/**
 * The named owner-call spend ceiling, read from OWNER_GAS_CEILING_USD (default
 * 1.00 USD). A blank value takes the default; a non-finite or non-positive value
 * is refused loudly so the ceiling is never silently zero or absent.
 */
export function ownerGasCeilingUsd(raw: string | undefined = process.env.OWNER_GAS_CEILING_USD): number {
  const text = raw?.trim();
  if (text === undefined || text === '') return DEFAULT_OWNER_GAS_CEILING_USD;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`OWNER_GAS_CEILING_USD must be a positive finite USD amount, got "${text}"`);
  }
  return value;
}

/** Refuses an owner call whose estimated gas cost in USD is above the ceiling. */
export function ownerSpendRefusal(input: {
  costEth: number;
  ethUsd: number | undefined;
  ceilingUsd: number;
}): string | undefined {
  if (!Number.isFinite(input.costEth) || input.costEth < 0) {
    return `refusing to sign: the estimated owner call cost ${String(input.costEth)} ETH is not a usable amount. Nothing was signed.`;
  }
  if (!Number.isFinite(input.ceilingUsd) || input.ceilingUsd <= 0) {
    return 'refusing to sign: OWNER_GAS_CEILING_USD must be a positive finite USD amount. Nothing was signed.';
  }
  if (input.ethUsd === undefined || !Number.isFinite(input.ethUsd) || input.ethUsd <= 0) {
    return (
      'refusing to sign: the ETH price could not be read, so the owner call cost in USD is unproven; ' +
      'the spend ceiling cannot be checked. Nothing was signed.'
    );
  }
  const costUsd = input.costEth * input.ethUsd;
  if (costUsd > input.ceilingUsd) {
    return (
      `refusing to sign: the estimated owner call cost is $${costUsd.toFixed(4)} USD, above the ` +
      `OWNER_GAS_CEILING_USD ceiling of $${input.ceilingUsd.toFixed(2)} USD. Nothing was signed.`
    );
  }
  return undefined;
}

/**
 * Whether an owner call is a dry run. A send needs --confirm, --dry-run always
 * forces dry, and DRY_RUN=true wins over --confirm. DRY_RUN=false alone never
 * sends without --confirm.
 */
export function ownerCallDryRun(input: { argv: readonly string[]; env: NodeJS.ProcessEnv }): boolean {
  const confirmed = input.argv.includes('--confirm');
  const forcedDry = input.argv.includes('--dry-run');
  const env = input.env.DRY_RUN?.trim().toLowerCase();
  const dryEnv = env === '1' || env === 'true' || env === 'yes' || env === 'on';
  return !confirmed || forcedDry || dryEnv;
}

/**
 * Records one script refusal in the hash-chained audit log and returns the
 * redacted message. An audit write failure throws rather than being swallowed.
 */
export function recordScriptRefusal(script: string, err: unknown, file: string = AUDIT_PATH): string {
  const raw = err instanceof Error ? err.message : String(err);
  const message = redactSecrets(raw);
  appendAudit({ event: 'refusal', script, error: message }, file);
  return message;
}

/** The fee a label names, in hundredths of a bip. */
const FEES: Record<string, number> = { '0.01%': 100, '0.05%': 500, '0.3%': 3000, '1%': 10000 };

export interface PathShape {
  symbols: string[];
  fees: number[];
}

/**
 * The symbols and fees a path label names.
 *
 * The label is the only part of a Base path that carries over to chain 1: the
 * addresses do not, and copying them would be the exact mistake this module
 * exists to stop. `WETH → USDC, 0.05%` gives `[WETH, USDC]` at 500; the two-hop
 * form gives its two fees.
 */
export function parsePathLabel(label: string): PathShape | undefined {
  const parts = label.split('→').map((part) => part.trim());
  if (parts.length < 2) return undefined;
  const symbols: string[] = [];
  const fees: number[] = [];
  for (const [index, part] of parts.entries()) {
    const words = part.replace(/,/g, ' ').split(/\s+/).filter((word) => word !== '');
    const name = words[0];
    if (name === undefined) return undefined;
    symbols.push(name);
    const feeWord = words.find((word) => word.endsWith('%'));
    if (feeWord !== undefined && index > 0) {
      const fee = FEES[feeWord];
      if (fee === undefined) return undefined;
      fees.push(fee);
    }
  }
  if (symbols.length !== fees.length + 1) return undefined;
  return { symbols, fees };
}

/**
 * The addresses and fees a label resolves to on this chain, before any pool is
 * checked. `undefined` when a symbol has no reserve here: that path has no twin.
 *
 * The hop list is separate from the plan because the plan needs the pools, and
 * the pools have to be read from those hops. Asking the planner first would ask
 * it a question that already needs its own answer.
 */
export function pathHops(input: {
  label: string;
  reserves: ReadonlyMap<string, Address>;
}): { symbols: string[]; addresses: Address[]; fees: number[] } | undefined {
  const shape = parsePathLabel(input.label);
  if (shape === undefined) return undefined;
  const addresses: Address[] = [];
  for (const symbol of shape.symbols) {
    const address = input.reserves.get(symbol);
    if (address === undefined) return undefined;
    addresses.push(address);
  }
  return { symbols: shape.symbols, addresses, fees: shape.fees };
}

/** One planned path: the symbol shape, and the chain-1 addresses it resolved to. */
export interface PlannedPath {
  label: string;
  symbols: string[];
  fees: number[];
  addresses: Address[];
}

export type PlanRow =
  | { status: 'ok'; path: PlannedPath }
  | { status: 'dropped'; label: string; reason: string }
  | { status: 'FAILED'; label: string; reason: string };

/**
 * Builds the chain-1 list from the keeper's own list.
 *
 * `reserves` is what the pool answered: a symbol to an address. A symbol that is
 * not there has no mainnet reserve, so the path is dropped and the reason says
 * so. A pool check is applied to every hop: a hop with no pool at its fee tier is
 * a FAILED read and the path is not built.
 */
export function planPaths(input: {
  basePaths: readonly { label: string }[];
  reserves: ReadonlyMap<string, Address>;
  poolAt: (tokenIn: Address, tokenOut: Address, fee: number) => Address | undefined;
}): PlanRow[] {
  const rows: PlanRow[] = [];
  for (const basePath of input.basePaths) {
    const shape = parsePathLabel(basePath.label);
    if (shape === undefined) {
      rows.push({ status: 'dropped', label: basePath.label, reason: 'the label does not name tokens and a fee' });
      continue;
    }
    const addresses: Address[] = [];
    let missing: string | undefined;
    for (const symbol of shape.symbols) {
      const address = input.reserves.get(symbol);
      if (address === undefined) {
        missing = symbol;
        break;
      }
      addresses.push(address);
    }
    if (missing !== undefined) {
      rows.push({
        status: 'dropped',
        label: basePath.label,
        reason: `${missing} is not a reserve on this chain, so the path has no mainnet twin`,
      });
      continue;
    }
    let missingPool: string | undefined;
    for (let index = 0; index < shape.fees.length; index += 1) {
      const from = addresses[index];
      const to = addresses[index + 1];
      const fee = shape.fees[index];
      if (from === undefined || to === undefined || fee === undefined) {
        missingPool = 'the hop is incomplete';
        break;
      }
      if (input.poolAt(from, to, fee) === undefined) {
        missingPool = `${shape.symbols[index]}/${shape.symbols[index + 1]} has no pool at ${fee}`;
        break;
      }
    }
    if (missingPool !== undefined) {
      rows.push({ status: 'dropped', label: basePath.label, reason: `no live Uniswap V3 pool: ${missingPool}` });
      continue;
    }
    rows.push({ status: 'ok', path: { label: basePath.label, symbols: shape.symbols, fees: shape.fees, addresses } });
  }
  return rows;
}

/** A reserve whose symbol or decimals could not be read is not a token. */
export function reserveRefusal(input: {
  symbol: string;
  address: Address;
  code: string | undefined;
  decimals: number | undefined;
}): string | undefined {
  const bytes = input.code === undefined ? 0 : Math.max(0, (input.code.length - 2) / 2);
  if (bytes === 0) {
    return `${input.symbol} ${input.address} has no code on this chain — a token you cannot read is a FAILED read, not a path`;
  }
  if (input.decimals === undefined || input.decimals === 0) {
    return `${input.symbol} ${input.address} answered no usable decimals — it is not a token the router can price`;
  }
  return undefined;
}

/** The chain the RPC answered must be the chain that was asked for. */
export function chainRefusal(input: { rpcChainId: number; wantedChainId: number; wantedName: string }): string | undefined {
  if (input.rpcChainId === input.wantedChainId) return undefined;
  return (
    `refusing to sign: the RPC reports chain ${input.rpcChainId}, expected ${input.wantedChainId} (${input.wantedName}). ` +
    'Nothing was signed.'
  );
}

/**
 * The key must be the contract's `owner()`, and must agree with `OWNER_ADDRESS`
 * when that is set. Both addresses are printed; the key never is.
 */
export function keyRefusals(input: {
  signer: Address;
  onChainOwner: Address;
  configuredOwner: Address | undefined;
  source: string;
  /** The owner-only call being refused; defaults to the allowlist step's name. */
  action?: string;
}): string[] {
  const refusals: string[] = [];
  const action = input.action ?? 'setPathAllowed';
  if (input.signer.toLowerCase() !== input.onChainOwner.toLowerCase()) {
    refusals.push(
      `refusing to sign: the key (${input.source}) controls ${input.signer}, but the contract owner is ${input.onChainOwner}. ${action} is owner-only.`,
    );
  }
  if (input.configuredOwner !== undefined && input.signer.toLowerCase() !== input.configuredOwner.toLowerCase()) {
    refusals.push(
      `refusing to sign: the key (${input.source}) controls ${input.signer}, but OWNER_ADDRESS is ${input.configuredOwner}.`,
    );
  }
  return refusals;
}

/** The owner pays for every pending send, so the balance must cover them all. */
export function gasRefusal(input: { balanceWei: bigint; costWei: bigint; chainName: string }): string | undefined {
  if (input.balanceWei >= input.costWei) return undefined;
  return (
    `refusing to sign: the owner holds ${input.balanceWei} wei, but the ${input.costWei} wei of estimated gas for the ` +
    `pending sends is more than that on ${input.chainName}. Fund the owner first.`
  );
}

/**
 * A token read that failed while building the paths is fatal: nothing is signed
 * or sent while any path check has failed, and every failure is named.
 */
export function pathFailuresRefusal(
  failures: readonly { symbol: string; reason: string }[],
): string | undefined {
  if (failures.length === 0) return undefined;
  const rows = failures.map((failure) => `${failure.symbol}: ${failure.reason}`).join('; ');
  return `${failures.length} path check(s) FAILED, so nothing is signed or sent: ${rows}`;
}

/** After the sends, the chain decides. A refused path is a failure, not a note. */
export function readBackRefusal(input: { allowed: number; total: number }): string | undefined {
  if (input.allowed === input.total) return undefined;
  return (
    `${input.total - input.allowed} of ${input.total} path(s) are still refused, so the keeper cannot swap that collateral. ` +
    'The allowlist is what decides, not the receipt.'
  );
}
