import { existsSync, readFileSync, statSync } from 'node:fs';
import { getAddress, isAddress, parseEther, zeroAddress, type Address, type Hex } from 'viem';
import { BASE_CHAIN_ID, chainEntry, type ChainEntry } from './chains.js';

export interface Config {
  /** The chain every address below belongs to. A deploy refuses on a mismatch. */
  chainId: number;
  rpcUrls: string[];
  poolAddress: Address;
  /** Balancer V2 Vault: the flash-loan source for this chain. */
  balancerVault: Address;
  dataProvider: Address;
  oracle: Address;
  /** Set to a deployed FlashLiquidator to liquidate with borrowed capital. */
  flashLiquidator?: Address;
  /**
   * Hot keeper address to authorise as the contract's operator at deploy time.
   * Only read by scripts/deploy.ts; the keeper itself trusts the on-chain value.
   */
  operatorAddress?: Address;
  /**
       * The intended cold owner, passed to the constructor. The deployer owns nothing, so this
   * pins who may deploy: a deploy from any other key is refused rather than
   * silently making a hot key the owner forever.
   */
  ownerAddress?: Address;
  /**
   * The funded wallet that signs the deploy and pays gas. It owns nothing: the
   * owner is OWNER_ADDRESS, passed to the constructor. Only scripts/deploy.ts
   * and the readiness checks read it.
   */
  deployerAddress?: Address;
  swapRouter: Address;
  swapFactory: Address;
  swapFeeTiers: number[];
  weth: Address;
  scanBlocks: bigint;
  refreshMs: number;
  /** Fast watchlist tick: re-reads only positions near the threshold. */
  pollMs: number;
  /** Full sweep over every tracked borrower, run in the background. */
  sweepMs: number;
  /** Oracle fast path: one Multicall3 price read over every reserve. */
  oraclePaceMs: number;
  /** Price move, in bps, that also starts an immediate full sweep. */
  oracleMoveBps: number;
  /** OFAC designated-address list used when policy.blockSanctionedBorrowers is on. */
  sanctionsFile: string;
  /** Positions below this health factor join the fast watchlist. */
  hotHealthFactor: number;
  /**
   * Pre-sign a liquidation while a position sits between 1.0 and this health
   * factor, so the crossing tick only has to broadcast.
   */
  armHealthFactor: number;
  /** How long a signed transaction stays usable before it is re-signed. */
  armTtlMs: number;
  /** Set false to always pay the simulation round trip before sending. */
  armedSends: boolean;
  /** Cap on watchlist reads per tick, lowest health factor first. */
  hotMax: number;
  /** Repeat interval for the same position + decision log and audit line. */
  decisionLogRepeatMs: number;
  dryRun: boolean;
  privateKey?: Hex;
  /**
   * Encrypted v3 keystore for the keeper key, decrypted by `attachKeeperSigner`.
   * Kept separate from `privateKey` so `loadConfig` stays synchronous and no
   * key exists in the config until a signer is actually needed.
   */
  keystoreFile?: string;
  /**
   * Gas budget the signer must hold, enforced by preflight and the deploy gate.
   * A keeper below this cannot pay for its own sends, so a deploy that would
   * leave it below the floor is refused even if the deploy itself is affordable.
   */
  minSignerEthWei: bigint;
  closeFactorBps: bigint;
  slippageBps: number;
  gasLimit: bigint;
  /**
   * Priority fee we ask for, in gwei. Not the bid itself: the send path cuts it
   * to whatever the policy cap and the remaining profit allow.
   */
  priorityFeeGwei: number;
  maxBorrowers: number;
  concurrency: number;
  debug: boolean;
}

/**
 * The addresses a chain entry must have, or an explicit refusal.
 *
 * No fallback to another chain's address: a Base Aave oracle used on chain 1
 * would price every position from the wrong contract and the keeper would send
 * liquidations computed from numbers that mean nothing there.
 */
function chainAddress(
  name: string,
  fallback: Address | undefined,
  chain: ChainEntry,
  label: string,
  deployOnly = false,
): Address {
  const raw = optionalStr(name);
  if (raw !== undefined) return normalizeAddress(raw, name);
  if (fallback !== undefined) return fallback;
  // A deploy reads only pool, vault and router; the rest is zeroed here so the
  // deploy never silently inherits a live-run value it does not use.
  if (deployOnly) return zeroAddress;
  throw new Error(
    `chain ${chain.chainId} (${chain.name}) has no verified ${label}: set ${name}, or add it to src/chains.ts ` +
      'after reading the address on chain. The keeper never falls back to another chain\'s address.',
  );
}

/** Minimal .env loader so the bot runs without a dotenv dependency. */
function loadDotEnv(file = '.env'): void {
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2) {
      const first = value[0];
      const last = value[value.length - 1];
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function str(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function optionalStr(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

/** Accepts any casing; returns the canonical checksummed form. */
function normalizeAddress(raw: string, label: string): Address {
  if (!isAddress(raw, { strict: false })) throw new Error(`${label} is not a valid address: "${raw}"`);
  return getAddress(raw.toLowerCase());
}

function optionalAddress(name: string): Address | undefined {
  const raw = process.env[name]?.trim();
  return raw === undefined || raw === '' ? undefined : normalizeAddress(raw, name);
}

/**
 * Normalizes PRIVATE_KEY to the one shape the rest of the code signs with.
 *
 * Wallets disagree about the prefix: MetaMask and most exports hand you 64 hex
 * characters with no `0x`, while viem's `privateKeyToAccount` requires the
 * prefix. Refusing the bare form rejected a perfectly valid key that MetaMask
 * had just exported, so both forms are accepted here and the result is always
 * `0x` + 64 lowercase hex. Everything downstream reads `cfg.privateKey` and
 * never the raw variable, so this is the only place the format is decided.
 */
export function privateKeyFromEnv(raw: string | undefined, label = 'PRIVATE_KEY'): Hex | undefined {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed === '') return undefined;
  const body = trimmed.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(body)) {
    throw new Error(`${label} must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix`);
  }
  return `0x${body.toLowerCase()}` as Hex;
}

/**
 * The key the deploy signs with, and which variable it came from.
 *
 * Two names, one job each: `PRIVATE_KEY` is the hot keeper and must stay the
 * operator; `DEPLOY_KEY` is the cold owner and exists for the single deploy
 * transaction. Reading them separately means deploying never overwrites the
 * keeper key, and forgetting to remove `DEPLOY_KEY` cannot make the keeper sign
 * as the owner — the worst case is a cold key left in the environment, which is
 * why `deploy.ts` tells you to delete it on success and the runbook repeats it.
 *
 * Falling back to `PRIVATE_KEY` keeps the single-key setup working for a deploy
 * where the owner *is* the keeper, which the role gate then accepts explicitly.
 */
export function deployKeyFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): { privateKey: Hex; source: 'DEPLOY_KEY' | 'PRIVATE_KEY' } | undefined {
  const dedicated = privateKeyFromEnv(env.DEPLOY_KEY, 'DEPLOY_KEY');
  if (dedicated !== undefined) return { privateKey: dedicated, source: 'DEPLOY_KEY' };
  const keeper = privateKeyFromEnv(env.PRIVATE_KEY);
  return keeper === undefined ? undefined : { privateKey: keeper, source: 'PRIVATE_KEY' };
}

/**
 * Role sanity, independent of what is deployed.
 *
 * The owner is immutable, so the two ways to get this permanently wrong are to
 * deploy from a key that is not the configured deployer, or to use one
 * address for both roles (a stolen keeper key then owns the contract). Both are
 * checked here, once, so every entry point reports the same reason.
 */
export function assessRoles(input: { owner?: Address; operator?: Address; signer?: Address }): {
  ok: boolean;
  reason?: string;
} {
  const { owner, operator, signer } = input;
  if (owner === undefined) return { ok: false, reason: 'OWNER_ADDRESS is not configured' };
  if (operator === undefined) return { ok: false, reason: 'OPERATOR_ADDRESS is not configured' };
  if (owner.toLowerCase() === operator.toLowerCase()) {
    return {
      ok: false,
      reason: 'owner and operator are the same address: a stolen keeper key would own the contract',
    };
  }
  if (
    signer !== undefined &&
    signer.toLowerCase() !== owner.toLowerCase() &&
    signer.toLowerCase() !== operator.toLowerCase()
  ) {
    return { ok: false, reason: `signer ${signer} is neither the configured owner nor the configured operator` };
  }
  return { ok: true };
}

/**
 * Is the cold deploy key still sitting in the environment after the deploy?
 *
 * `DEPLOY_KEY` is needed exactly once. Afterwards it is a cold key in a host
 * that runs a networked process, which is the exposure the owner/operator split
 * exists to remove. Nothing here can delete a platform secret — that is the
 * point of this check: make forgetting loud and blocking instead of silent.
 */
export function assessDeployKeyResidue(input: { deployed: boolean; deployKeySet: boolean }): {
  ok: boolean;
  detail: string;
} {
  if (!input.deployKeySet) {
    return { ok: true, detail: 'DEPLOY_KEY is absent — no cold key in the keeper environment' };
  }
  if (!input.deployed) {
    return { ok: true, detail: 'DEPLOY_KEY is set and still needed; delete it after the deploy' };
  }
  return {
    ok: false,
    detail:
      'DEPLOY_KEY is still set after the deploy — delete it from Settings → Project settings → Secrets. ' +
      'The keeper signs with PRIVATE_KEY; the cold owner key must not stay in this environment',
  };
}

/**
 * Secret files another local user could read.
 *
 * A key in a 0644 `.env` is readable by every account on the host, which turns
 * one compromised shell into a compromised treasury. Anything the keeper loads
 * a secret from must be owner-only; the callers treat a hit as a hard failure,
 * not a warning.
 */
export function insecureSecretFiles(files: readonly string[] = ['.env', '.env.local']): { file: string; mode: number }[] {
  const out: { file: string; mode: number }[] = [];
  for (const file of files) {
    if (!existsSync(file)) continue;
    const mode = statSync(file).mode & 0o777;
    if ((mode & 0o077) !== 0) out.push({ file, mode });
  }
  return out;
}

function feeTiers(raw: string): number[] {
  const tiers = raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v !== '')
    .map((v) => {
      const fee = Number(v);
      if (!Number.isInteger(fee) || fee <= 0 || fee > 1_000_000) {
        throw new Error(`SWAP_FEE_TIERS entry must be an integer fee in hundredths of a bip, got "${v}"`);
      }
      return fee;
    });
  if (tiers.length === 0) throw new Error('SWAP_FEE_TIERS must list at least one Uniswap fee tier');
  return tiers;
}

export function loadConfig(options: { purpose?: 'keeper' | 'deploy' } = {}): Config {
  loadDotEnv();

  // Base by default, because that is what every existing command and test runs
  // against. A deploy passes no purpose change of its own: it reads CHAIN_ID.
  const chainId = Math.trunc(num('CHAIN_ID', BASE_CHAIN_ID));
  const chain = chainEntry(chainId);
  const deployOnly = options.purpose === 'deploy';

  const dryRun = !['0', 'false', 'no', 'off'].includes(str('DRY_RUN', 'true').toLowerCase());
  const privateKey = privateKeyFromEnv(process.env.PRIVATE_KEY);
  const keystoreFile = optionalStr('KEYSTORE_FILE');
  if (!dryRun && privateKey === undefined && keystoreFile === undefined) {
    throw new Error(
      'DRY_RUN=false requires PRIVATE_KEY or KEYSTORE_FILE. Run dry first, then add a funded keeper key ' +
        '(a keystore is preferred: it is encrypted at rest and stays owner-only).',
    );
  }

  const cfg: Config = {
    chainId,
    rpcUrls: str('RPC_URL', chain.rpcUrl)
      .split(',')
      .map((url) => url.trim())
      .filter((url) => url !== ''),
    poolAddress: chainAddress('POOL_ADDRESS', chain.pool, chain, 'Aave V3 Pool'),
    balancerVault: chainAddress('BALANCER_VAULT', chain.balancerVault, chain, 'Balancer V2 Vault'),
    dataProvider: chainAddress('DATA_PROVIDER', chain.dataProvider, chain, 'Aave data provider', deployOnly),
    oracle: chainAddress('ORACLE', chain.oracle, chain, 'Aave oracle', deployOnly),
    flashLiquidator: optionalAddress('FLASH_LIQUIDATOR'),
    operatorAddress: optionalAddress('OPERATOR_ADDRESS'),
    ownerAddress: optionalAddress('OWNER_ADDRESS'),
    deployerAddress: optionalAddress('DEPLOYER_ADDRESS'),
    swapRouter: chainAddress('SWAP_ROUTER', chain.swapRouter, chain, 'Uniswap SwapRouter02'),
    swapFactory: chainAddress('SWAP_FACTORY', chain.swapFactory, chain, 'Uniswap V3 factory', deployOnly),
    swapFeeTiers: feeTiers(str('SWAP_FEE_TIERS', '100,500,3000,10000')),
    weth: chainAddress('WETH', chain.weth, chain, 'WETH'),
    // One day of this chain's blocks: 432,000 on Base (200ms blocks, Denim live
    // 2026-11-05), 7,200 on Ethereum mainnet (12s blocks).
    scanBlocks: BigInt(Math.max(0, Math.floor(num('SCAN_BLOCKS', Number(chain.scanBlocks))))),
    refreshMs: Math.max(15_000, num('REFRESH_MS', 600_000)),
    // One block is 200ms, so a 200ms poll is a full block behind. The hot tick
    // must run several times per block to have any chance of landing first.
    pollMs: Math.max(50, num('POLL_MS', 100)),
    sweepMs: Math.max(1_000, num('SWEEP_MS', 15_000)),
    // The price fast path reads every reserve price in one Multicall3 call; all
    // 15 Base reserves measured at 25-30ms against mainnet.base.org.
    oraclePaceMs: Math.max(25, num('ORACLE_POLL_MS', 100)),
    oracleMoveBps: Math.max(1, num('ORACLE_MOVE_BPS', 10)),
    sanctionsFile: str('SANCTIONS_FILE', 'data/sanctions.txt'),
    hotHealthFactor: Math.min(1.2, Math.max(1, num('HOT_HEALTH_FACTOR', 1.05))),
    // Arm just above the threshold: deep enough to have the signature ready when
    // it crosses, shallow enough that the payload is still worth signing.
    armHealthFactor: Math.min(1.2, Math.max(1.0001, num('ARM_HEALTH_FACTOR', 1.02))),
    // A signed EIP-1559 transaction is only mineable while the base fee stays
    // under its maxFeePerGas, so an old signature is re-signed instead of kept.
    armTtlMs: Math.min(60_000, Math.max(200, num('ARM_TTL_MS', 1200))),
    armedSends: bool('ARMED_SENDS', true),
    hotMax: Math.max(8, Math.floor(num('HOT_MAX', 64))),
    decisionLogRepeatMs: Math.max(1_000, num('DECISION_LOG_REPEAT_MS', 300_000)),
    dryRun,
    privateKey,
    keystoreFile,
    minSignerEthWei: parseEther(str('MIN_SIGNER_ETH', '0.005')),
    closeFactorBps: BigInt(Math.min(10_000, Math.max(1, Math.floor(num('CLOSE_FACTOR_BPS', 5_000))))),
    slippageBps: Math.max(0, num('SLIPPAGE_BPS', 30)),
    // Measured: median Base liquidation used 1,663,253 gas, and the replay's
    // median was 2,093,919. A 1.2M limit reverts out-of-gas on the real ones.
    gasLimit: BigInt(Math.max(200_000, Math.floor(num('GAS_LIMIT', Number(chain.defaultGasLimit))))),
    // Measured on Base: liquidations in blocks 66,176,414-66,176,501 cleared at
    // tips of 0.002-1.0855 gwei (median 0.1535). viem's default
    // (eth_maxPriorityFeePerGas, which answered 0.001 gwei) underbids all of them,
    // so the tip is set explicitly. 0.3 gwei clears the median cluster and costs
    // about 1 USD on a full 2.5M-gas liquidation at 1400 USD/ETH.
    priorityFeeGwei: Math.min(1000, Math.max(0, num('PRIORITY_FEE_GWEI', 0.3))),
    maxBorrowers: Math.max(10, Math.floor(num('MAX_BORROWERS', 500))),
    concurrency: Math.max(1, Math.min(20, Math.floor(num('CONCURRENCY', 6)))),
    debug: bool('DEBUG', false),
  };

  if (cfg.rpcUrls.length === 0) throw new Error('RPC_URL must contain at least one endpoint');

  return cfg;
}
