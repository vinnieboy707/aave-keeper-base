// PURPOSE: Config — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * config — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { getAddress, isAddress, parseEther, zeroAddress, type Address, type Hex } from 'viem';
import { BASE_CHAIN_ID, chainEntry, contractChainRefusal, ETHEREUM_CHAIN_ID } from './chains.js';
import { MIN_SIGNER_ETH_DEFAULT } from './finish-plan.mjs';
import { log } from './logger.js';
import { TARGET_MIN_PROFIT_BPS } from './min-profit-bps.js';
import { triggerFlags, type TriggerFlags } from './triggers.js';
import { fileSecretValues, isPlaceholderValue, loadEnvLayers, secretLayer, userSecretsPath } from './secrets.js';
import { applyTuning } from './tuning.js';

export interface Config {
  /**
   * The chain this process is configured for: 8453 (Base, default) or 1
   * (Ethereum mainnet). Every address default, the client and the contract
   * routing follow it, and the RPC must answer as this id or the start refuses.
   */
  chainId: number;
  rpcUrls: string[];
  /** Which variable supplied `rpcUrls`: `BASE_RPC_URL` (Base only), `RPC_URL`, `RPC_URLS` or `default`. */
  rpcSource?: string;
  /** Optional websocket endpoint for the same chain; reads prefer it and fall
   *  back to `rpcUrls` when the socket drops. */
  wsRpcUrl?: string;
  /**
   * Every websocket endpoint in failover order: the explicit WS_RPC_URL entries
   * first, then (on chain 1) the wss twin of each HTTP endpoint. `wsRpcUrl` is
   * the first entry; a socket host that closes repeatedly goes into cooldown
   * and the next entry is used.
   */
  wsRpcUrls?: string[];
  /** Which variable supplied `wsRpcUrl`, when one did. */
  wsSource?: string;
  poolAddress: Address;
  dataProvider: Address;
  oracle: Address;
  /** Set to a deployed FlashLiquidator to liquidate with borrowed capital. */
  flashLiquidator?: Address;
  /** Expected runtime bytecode hash for that FlashLiquidator when the chain entry records one. */
  flashLiquidatorCodeHash?: Hex;
  /**
   * Which layer supplied `flashLiquidator`: the environment (shell or PM2), the
   * user secrets file, or the project `.env`. Printed once at startup, so the
   * question "which contract is this process calling" has one answer.
   */
  flashLiquidatorSource?: string;
  /**
   * The keeper's own profit floor, in basis points, and the number the start line
   * prints. It must equal the contract's `minProfitBps`, read from the chain at
   * startup: a lower value signs liquidations the contract will revert, and a
   * higher one refuses trades the contract would accept. See
   * `DEFAULT_PROFIT_FLOOR_BPS` for why this is one number and not three.
   */
  profitFloorBps: number;
  /**
   * Whether `profitFloorBps` came from the environment. When it did not, the
   * keeper adopts the contract's own `minProfitBps` instead, so an owner change
   * is obeyed without editing the keeper and without a restart halt.
   */
  profitFloorFromEnv: boolean;
  /**
   * Hard ceiling on one trade's debt repayment, in USD, independent of the
   * policy cap. `min(policy.maxDebtToCoverUsd, this)` is the cap the sizer sees.
   */
  autoMaxTradeUsd: number;
  /** Share of a route's measured exit depth the keeper may take, in bps. */
  depthShareBps: number;
  /**
   * Hot keeper address to authorise as the contract's operator at deploy time.
   * Only read by scripts/deploy.ts; the keeper itself trusts the on-chain value.
   */
  operatorAddress?: Address;
  /**
   * The cold owner, passed to the constructor as `owner_`. It receives every
   * profit and alone may pause or change the operator. It does not sign the
   * deploy, so its key never has to exist on a host and it needs no balance.
   */
  ownerAddress?: Address;
  /**
   * The funded wallet the deploy key must resolve to. It signs the one deploy
   * transaction and pays gas; it owns nothing. A deploy signed by any other
   * address is refused before anything is built.
   */
  deployerAddress?: Address;
  swapRouter: Address;
  swapFactory: Address;
  swapFeeTiers: number[];
  /**
   * The deeper weETH/WETH 0.05% pool selector. `false` by default: with it off
   * the keeper does not build or select the 0.05% path and today's runs are
   * unchanged. When on, the deeper path is built too and PathAllowlist picks it
   * only for an account whose quoted net through the deeper pool is strictly
   * higher than the allowlisted 0.01% net and clears the floor, and only when
   * the chain allows the deeper path.
   */
  weethDeeperPool: boolean;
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
  /**
   * The four head triggers: socket, multicall, oracle and rival. Off switches one
   * back to the polling path; it never stops the keeper.
   */
  triggers: TriggerFlags;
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
   * The pre-signed bundle send path. `false` by default: with it off, nothing
   * submits a bundle and the keeper's own send is unchanged. One key arms it.
   */
  bundleSend: boolean;
  /** Entries with net above this USD amount must use the same-block bundle (m341). */
  bundleAboveNetUsd: number;
  /** The hard ceiling per attempt, in wei. 0.001 ETH while the operator is small. */
  bundleMaxBidWei: bigint;
  /** The share of the expected net profit a bundle may pay, in bps. */
  bundleProfitShareBps: number;
  /** The measured bound on gas a liquidation of this kind has used. */
  bundleGasBound: bigint;
  /**
   * Priority fee we ask for, in gwei. Not the bid itself: the send path cuts it
   * to whatever the policy cap and the remaining profit allow.
   */
  priorityFeeGwei: number;
  maxBorrowers: number;
  concurrency: number;
  /**
   * Operational knobs overridden by `state/tuning.json`, as actually loaded.
   * Empty means the configured defaults are in force.
   */
  tuning: { knob: string; value: number }[];
  debug: boolean;
}

/**
 * The only default that is not in `src/chains.ts`: the Base endpoint list.
 *
 * Ordered by the m345 host-latency sweep on 23 Dec 2026, fastest healthy first
 * (median round trip over 10 timed `eth_blockNumber` calls from the Freebuff
 * cloud runner; full table in docs/research/latency-2026-12-23.md): dRPC
 * 52.4 ms, Tenderly 74.0 ms, publicnode 83.4 ms, Tatum 118.1 ms, Daybreak
 * 187.5 ms, Blockmachine 242.7 ms. The 14 Dec and 18 Dec 2026 sweeps made the
 * earlier lists. Failover needs endpoints that can do logs — borrower discovery
 * is a log scan — so a reads-only host (listed in `READS_ONLY_RPC`) is never in
 * this list. Blockreq answered HTTP 429 on 23 Dec 2026 and is not in the
 * default; Tatum was re-measured at one call per 15 s under its 5/min keyless
 * limit. A keyed `BASE_RPC_URL` still wins over every default here. Every
 * address default comes from the chain entry, so there is one table of
 * addresses and not two.
 */
const DEFAULTS = {
  rpcUrl:
    'https://base.drpc.org,https://gateway.tenderly.co/public/base,https://base-rpc.publicnode.com,https://base-mainnet.gateway.tatum.io,https://base.daybreak-rpc.network,https://rpc-base.blockmachine.io',
} as const;

/**
 * The live FlashLiquidator: v4, deployed 11 Dec 2026 at block 69,192,819.
 *
 * The string is the one in `data/executor-deployment.json`, checksummed. It is
 * the pin the operator, the deploy script and the docs answer to: a test reads
 * that record and refuses when this constant names anything else, so a wrong
 * contract is a red test and not a comment someone skims.
 */
export const LIVE_FLASH_LIQUIDATOR: Address = getAddress('0x112099031934f552A4e97c25E7F1746b02e89d91');

export interface EnvChoice {
  /** The variable that won. Undefined when none of the accepted names was set. */
  name: string | undefined;
  value: string | undefined;
  /** Accepted names that were set but lost, in precedence order. */
  ignored: string[];
  /** One operator-facing line when more than one accepted name was set. */
  warning: string | undefined;
}

export interface RpcEndpoints {
  rpcUrls: string[];
  rpcSource: string;
  wsRpcUrl?: string;
  wsRpcUrls: string[];
  wsSource?: string;
  warnings: string[];
}

/**
 * Resolve one setting from its accepted spellings. The first name wins.
 *
 * People do not remember variable names, and the two ways that goes wrong are
 * harmless-looking: a correct value under a name the code never reads, and two
 * values under different names where the ignored one is the one they meant. So
 * every accepted spelling is read, the order is explicit, and when more than one
 * is set the winner says so out loud.
 *
 * Placeholders are treated as absent, so a copied `.env.example` line such as
 * `BASE_WS_RPC_URL=<key>` cannot shadow a real value under another name.
 */
export function resolveEnvChoice(
  label: string,
  names: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): EnvChoice {
  const present = names
    .map((name) => ({ name, value: env[name]?.trim() ?? '' }))
    .filter((entry) => entry.value !== '' && !isPlaceholderValue(entry.value));
  const winner = present[0];
  const ignored = present.slice(1).map((entry) => entry.name);
  return {
    name: winner?.name,
    value: winner?.value,
    ignored,
    warning:
      winner === undefined || ignored.length === 0
        ? undefined
        : `using ${winner.name} as the ${label}; ignoring ${ignored.join(', ')} — ${winner.name} takes precedence`,
  };
}

/** The RPC list used when none of the accepted names is set. */
export const DEFAULT_RPC_URL = DEFAULTS.rpcUrl;

/** Chenzo's secret names are primary; legacy names stay fallbacks. */
export const KEEPER_KEY_NAMES = ['OPERATER_OF_KEEPER_PRIVATE_KEY', 'PRIVATE_KEY'] as const;
export const OWNER_KEY_NAMES = ['OWNER_PRIVATE_KEY', 'OWNER_KEY'] as const;
export const OWNER_WALLET_NAMES = ['OWNER_WALLET', 'OWNER_ADDRESS'] as const;

/** First non-empty, non-whitespace value from the accepted names. */
export function envFirst(env: NodeJS.ProcessEnv, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

/**
 * Choose one spelling by layer first, then by the accepted name order.
 *
 * `loadEnvLayers` copies file values into `process.env`, so plain name order
 * would let a file-supplied `BASE_RPC_URL` beat an explicit `RPC_URL` from the
 * shell or PM2. `secretLayer` remembers which layer supplied each value: the
 * real environment wins, then `.env.local`, the user file, the project `.env`
 * and the defaults. Within one layer, the accepted name order decides.
 */
const RPC_LAYER_RANK: Record<string, number> = {
  environment: 0,
  local: 1,
  user: 2,
  project: 3,
  default: 4,
};

function chooseRpcName(
  label: string,
  names: readonly string[],
  env: NodeJS.ProcessEnv,
): EnvChoice {
  const present = names
    .map((name, order) => ({
      name,
      order,
      layer: secretLayer(name, env) ?? 'environment',
      value: env[name]?.trim() ?? '',
    }))
    .filter((entry) => entry.value !== '' && !isPlaceholderValue(entry.value));
  const ranked = [...present].sort((a, b) => {
    const byLayer = (RPC_LAYER_RANK[a.layer] ?? 9) - (RPC_LAYER_RANK[b.layer] ?? 9);
    return byLayer !== 0 ? byLayer : a.order - b.order;
  });
  const winner = ranked[0];
  const ignored = present.filter((entry) => entry.name !== winner?.name).map((entry) => entry.name);
  return {
    name: winner?.name,
    value: winner?.value,
    ignored,
    warning:
      winner === undefined || ignored.length === 0
        ? undefined
        : `using ${winner.name} as the ${label}; ignoring ${ignored.join(', ')} — ${winner.name} takes precedence`,
  };
}

/**
 * Resolve the HTTP and websocket endpoints for a chain.
 *
 * `BASE_RPC_URL` and `BASE_WS_RPC_URL` are Base-only fallback names: on chain 1
 * they are not read at all, so a project `.env` written for Base cannot make a
 * mainnet run dial a Base endpoint. An explicit `RPC_URL` or `WS_RPC_URL` wins
 * over those fallback names on Base too. Chain 1 derives its websocket twin from
 * the chosen HTTP endpoint when no explicit websocket is set.
 */
export function resolveRpcEndpoints(
  chainId: number,
  entryRpcUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): RpcEndpoints {
  const isBase = chainId === BASE_CHAIN_ID;
  const rpcChoice = chooseRpcName(
    'HTTP RPC endpoint',
    isBase ? ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS'] : ['RPC_URL', 'RPC_URLS'],
    env,
  );
  const wsChoice = chooseRpcName(
    'websocket endpoint',
    isBase ? ['BASE_WS_RPC_URL', 'WS_RPC_URL'] : ['WS_RPC_URL'],
    env,
  );
  const fallback = isBase ? DEFAULTS.rpcUrl : entryRpcUrl;
  const rpcUrls = (rpcChoice.value ?? fallback)
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
  // Chain 1's head trigger needs a socket and no variable set one, so each HTTP
  // endpoint's own wss twin is derived: the same host, the same path, no key.
  // An explicit WS_RPC_URL (or BASE_WS_RPC_URL on Base) always wins and may
  // list several websocket endpoints separated by commas.
  const explicitWs = (wsChoice.value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
  const derivedWss =
    chainId === ETHEREUM_CHAIN_ID ? rpcUrls.map((url) => wsTwinOf(url)).filter((url): url is string => url !== undefined) : [];
  const wsRpcUrls: string[] = [];
  for (const url of [...explicitWs, ...derivedWss]) {
    if (url !== '' && !wsRpcUrls.includes(url)) wsRpcUrls.push(url);
  }
  const derivedWs = derivedWss[0];
  const warnings = [rpcChoice.warning, wsChoice.warning].filter(
    (warning): warning is string => warning !== undefined,
  );
  return {
    rpcUrls,
    rpcSource: rpcChoice.name ?? 'default',
    wsRpcUrl: wsRpcUrls[0],
    wsRpcUrls,
    wsSource: wsChoice.name ?? (derivedWs === undefined ? undefined : 'derived from the HTTP endpoint'),
    warnings,
  };
}

/** The wss twin of an https RPC URL: same host, same path, no key added. */
function wsTwinOf(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') return undefined;
  parsed.protocol = 'wss:';
  return parsed.toString();
}

/**
 * Fill unset variables from the layers below the environment. The order and the
 * parsing live in `src/secrets.ts`, the single resolver: real environment, then
 * `.env.local`, the user-level file, the project `.env`, then `.env.example`.
 */
export function loadDotEnv(): void {
  loadEnvLayers();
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

/**
 * The bundle threshold from the environment (m341). Default 1,000 USD; a
 * non-numeric value is fatal, and a negative value is clamped to 0 so every
 * positive entry needs the bundle. Never reads or prints a key value.
 */
export function bundleAboveNetUsdFromEnv(source: NodeJS.ProcessEnv = process.env): number {
  const raw = source.BUNDLE_ABOVE_NET_USD;
  if (raw === undefined || raw.trim() === '') return 1_000;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`BUNDLE_ABOVE_NET_USD must be a number, got "${raw}"`);
  return Math.max(0, Math.floor(value));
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

function address(name: string, fallback: string): Address {
  return normalizeAddress(str(name, fallback), name);
}

function optionalAddress(name: string): Address | undefined {
  const raw = process.env[name]?.trim();
  return raw === undefined || raw === '' ? undefined : normalizeAddress(raw, name);
}

/** The cold owner address, reading OWNER_WALLET first and OWNER_ADDRESS as fallback. */
export function ownerWalletFromEnv(env: NodeJS.ProcessEnv = process.env): Address | undefined {
  const raw = envFirst(env, OWNER_WALLET_NAMES);
  return raw === undefined ? undefined : normalizeAddress(raw, OWNER_WALLET_NAMES.join(' or '));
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
export function privateKeyFromEnv(raw: string | undefined, label = 'OPERATER_OF_KEEPER_PRIVATE_KEY or PRIVATE_KEY'): Hex | undefined {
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
  const keeper = privateKeyFromEnv(envFirst(env, KEEPER_KEY_NAMES), KEEPER_KEY_NAMES.join(' or '));
  return keeper === undefined ? undefined : { privateKey: keeper, source: 'PRIVATE_KEY' };
}

/**
 * Role sanity, independent of what is deployed.
 *
 * The owner is immutable, so the two ways to get this permanently wrong are to
 * deploy from the wrong key (the deployer becomes the owner) or to use one
 * address for both roles (a stolen keeper key then owns the contract). Both are
 * checked here, once, so every entry point reports the same reason.
 */
export function assessRoles(input: { owner?: Address; operator?: Address; signer?: Address }): {
  ok: boolean;
  reason?: string;
} {
  const { owner, operator, signer } = input;
  if (owner === undefined) {
    return { ok: false, reason: 'OWNER_ADDRESS is not configured (accepted names: OWNER_WALLET or OWNER_ADDRESS)' };
  }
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
export function insecureSecretFiles(
  files: readonly string[] = ['.env', '.env.local', userSecretsPath()],
): { file: string; mode: number }[] {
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

/**
 * The profit floor, in basis points — one number for a deploy, the keeper, preflight
 * and the contract.
 *
 * On the live Ethereum mainnet FlashLiquidator
 * (`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`), `minProfitBps` is a share of the
 * debt the pool actually repaid: profit after the swap must be at least that many
 * bps of that debt. `setMinProfitBps(0)` is accepted by the setter but removes the
 * on-chain positive-profit guard, so the owner's target from m122 is 1 bps, the
 * lowest non-zero value. `TARGET_MIN_PROFIT_BPS` in `src/min-profit-bps.ts`
 * enforces the owner step and this default is the same number, not a second copy.
 *
 * The chain read on 2026-12-18 still says 10 on mainnet; the owner transaction
 * `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm` waits on the cold owner.
 * The keeper and preflight do not trust this constant: with `PROFIT_FLOOR_BPS`
 * unset they adopt the chain's `minProfitBps` at startup; with it set they refuse
 * a mismatch. This value is the deploy floor and the pre-read assumption.
 * The Base pin `LIVE_FLASH_LIQUIDATOR` below keeps its record and checksummed
 * address `0xb157626af1AFC4438222895540Fad665D97C807d`; the active path is mainnet.
 */
export const DEFAULT_PROFIT_FLOOR_BPS = TARGET_MIN_PROFIT_BPS;

export interface ContractChoice {
  address?: Address;
  /** The file or environment that supplied it, for the one startup line. */
  source?: string;
}

const ENVIRONMENT_SOURCE = 'the environment (shell export or PM2)';

/**
 * The one contract address, and the one layer that supplied it.
 *
 * `FLASH_LIQUIDATOR` can arrive from four layers, and the layer that wins is the
 * one nobody looks at: a value exported into PM2's saved environment beats the
 * `.env` the operator just edited, and the user-level secrets file beats the
 * project `.env`. The symptom is a keeper that keeps calling the old contract
 * after a correct edit and a restart, with no line saying why.
 *
 * So this resolver does not pick a winner silently. It collects every active
 * value from every layer, and if two of them disagree it throws with both values
 * and both sources. Addresses are public, so naming them is safe; the point is
 * that a wrong contract is a wrong treasury, and that is not a warning.
 */
export function resolveContractAddress(
  env: NodeJS.ProcessEnv = process.env,
  options: { cwd?: string } = {},
): ContractChoice {
  const name = 'FLASH_LIQUIDATOR';
  const seen: { source: string; value: string }[] = [];

  const fromEnv = env[name]?.trim();
  // `loadEnvLayers` copies a file value into the environment, so a value that
  // came from a file must be reported as that file. `secretLayer` is the record
  // of which layer supplied it; only a real shell or PM2 export is `environment`.
  if (fromEnv !== undefined && fromEnv !== '' && !isPlaceholderValue(fromEnv)) {
    const origin = secretLayer(name, env);
    if (origin === undefined || origin === 'environment') {
      seen.push({ source: ENVIRONMENT_SOURCE, value: fromEnv });
    }
  }
  for (const entry of fileSecretValues(name, options)) {
    seen.push({ source: entry.file, value: entry.value });
  }

  if (seen.length === 0) return {};

  const byValue = new Map<string, { value: string; sources: string[] }>();
  for (const entry of seen) {
    const key = entry.value.toLowerCase();
    const existing = byValue.get(key);
    if (existing === undefined) byValue.set(key, { value: entry.value, sources: [entry.source] });
    else if (!existing.sources.includes(entry.source)) existing.sources.push(entry.source);
  }

  const found = [...byValue.values()];
  if (found.length > 1) {
    throw new Error(
      `${name} is set to ${found.length} different addresses, and the keeper will not guess which contract to call: ` +
        `${found.map((entry) => `${entry.value} in ${entry.sources.join(' and ')}`).join('; ')}. ` +
        'Delete every copy but one (a PM2 saved environment counts as a copy: `pm2 delete` then `pm2 start` reads the file again), then restart.',
    );
  }

  const only = found[0];
  if (only === undefined) return {};
  return { address: normalizeAddress(only.value, name), source: only.sources.join(' and ') };
}

/** CHAIN_ID, defaulting to Base. A non-integer or an unknown chain is refused. */
function requestedChainId(): number {
  const raw = str('CHAIN_ID', String(BASE_CHAIN_ID));
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`CHAIN_ID is "${raw}", which is not a chain id`);
  }
  return parsed;
}

/** `PROFIT_FLOOR_BPS`, bounded and whole; the default is the one number above. */
function profitFloorBpsFromEnv(): number {
  const raw = process.env.PROFIT_FLOOR_BPS?.trim();
  if (raw === undefined || raw === '') return DEFAULT_PROFIT_FLOOR_BPS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 10_000) {
    throw new Error(`PROFIT_FLOOR_BPS must be a whole number from 1 to 10000, got "${raw}"`);
  }
  return value;
}

/**
 * The default Borrow-log window, in blocks, by chain.
 *
 * Base builds 432,000 blocks a day and its host answers a 40,000-block range, so
 * a day of history is ten requests. Chain 1 builds about 7,200 a day and a public
 * host refuses a 432,000-block range outright: the keeper then failed with
 * "cannot build the borrower index" before it scanned anything. 5,000 blocks is
 * about 17 hours on chain 1 and fits one request.
 */
export function defaultScanBlocks(chainId: number): number {
  return chainId === ETHEREUM_CHAIN_ID ? 5_000 : 432_000;
}

export function loadConfig(options: { requireOperatorKey?: boolean } = {}): Config {
  loadDotEnv();
  const requireOperatorKey = options.requireOperatorKey !== false;

  // The chain decides every address default, so it is resolved before anything
  // that names an address. An unknown id refuses here with the chains that exist.
  const chainId = requestedChainId();
  const entry = chainEntry(chainId);

  const dryRun = !['0', 'false', 'no', 'off'].includes(str('DRY_RUN', 'true').toLowerCase());
  const minSignerEthWei = parseEther(str('MIN_SIGNER_ETH', MIN_SIGNER_ETH_DEFAULT));
  if (minSignerEthWei <= 0n) {
    throw new Error('MIN_SIGNER_ETH must be greater than 0; a zero operator gas reserve is refused');
  }
  const privateKey = requireOperatorKey
    ? privateKeyFromEnv(envFirst(process.env, KEEPER_KEY_NAMES), KEEPER_KEY_NAMES.join(' or '))
    : undefined;
  const keystoreFile = requireOperatorKey ? optionalStr('KEYSTORE_FILE') : undefined;
  if (requireOperatorKey && !dryRun && privateKey === undefined && keystoreFile === undefined) {
    throw new Error(
      'DRY_RUN=false requires PRIVATE_KEY (or OPERATER_OF_KEEPER_PRIVATE_KEY) or KEYSTORE_FILE. Run dry first, then add a funded keeper key ' +
        '(a keystore is preferred: it is encrypted at rest and stays owner-only).',
    );
  }

  // One place decides which spelling counts. BASE_RPC_URL and BASE_WS_RPC_URL
  // are Base-only fallbacks; an explicit RPC_URL or WS_RPC_URL wins for every
  // chain, and chain 1 derives its websocket twin from the HTTP endpoint.
  const rpc = resolveRpcEndpoints(chainId, entry.rpcUrl, process.env);
  for (const warning of rpc.warnings) log.warn(warning);
  // Throws when two layers hold two addresses. Called after `loadDotEnv`, so the
  // layer record is complete and a file value is named as the file it is in.
  const contract = resolveContractAddress();

  // One env var name, two deployments. A value that belongs to the other chain is
  // a real contract, so nothing reverts until the first send: it is refused here,
  // by name, with both chains printed.
  if (contract.address !== undefined) {
    const wrongChain = contractChainRefusal(contract.address, chainId);
    if (wrongChain !== undefined) throw new Error(wrongChain);
  }

  const flashLiquidator =
    contract.address ?? (entry.flashLiquidator.toLowerCase() === zeroAddress ? undefined : entry.flashLiquidator);
  const flashLiquidatorCodeHash =
    flashLiquidator !== undefined &&
    entry.flashLiquidatorCodeHash !== undefined &&
    flashLiquidator.toLowerCase() === entry.flashLiquidator.toLowerCase()
      ? entry.flashLiquidatorCodeHash
      : undefined;

  const cfg: Config = {
    chainId,
    rpcUrls: rpc.rpcUrls,
    rpcSource: rpc.rpcSource,
    wsRpcUrl: rpc.wsRpcUrl,
    wsRpcUrls: rpc.wsRpcUrls,
    wsSource: rpc.wsSource,
    poolAddress: address('POOL_ADDRESS', entry.pool),
    dataProvider: address('DATA_PROVIDER', entry.dataProvider),
    oracle: address('ORACLE', entry.oracle),
    // Every chain whose entry records a non-zero FlashLiquidator supplies the
    // address when the environment is silent: it is the contract `verify:chains`
    // read owner() and operator() from. A zero placeholder means direct funding
    // and no contract call until a real deployment is recorded.
    flashLiquidator,
    flashLiquidatorCodeHash,
    flashLiquidatorSource:
      contract.source ??
      (flashLiquidator !== undefined && flashLiquidator.toLowerCase() === entry.flashLiquidator.toLowerCase()
        ? 'the chain entry in src/chains.ts'
        : undefined),
    operatorAddress: optionalAddress('OPERATOR_ADDRESS'),
    ownerAddress: ownerWalletFromEnv(),
    deployerAddress: optionalAddress('DEPLOYER_ADDRESS'),
    swapRouter: address('SWAP_ROUTER', entry.swapRouter),
    swapFactory: address('SWAP_FACTORY', entry.swapFactory),
    swapFeeTiers: feeTiers(str('SWAP_FEE_TIERS', '100,500,3000,10000')),
    weethDeeperPool: bool('WEETH_DEEPER_POOL', false),
    weth: address('WETH', entry.weth),
    // Base builds a native block every 200ms (Denim, live 2026-11-05): 432,000
    // blocks per day, not the 43,200 of the old 2s cadence.
    // Base builds 432,000 blocks a day; chain 1 builds about 7,200. A Base-sized
    // window on mainnet asks a public host for 60 days of logs in one range,
    // which it refuses, so the default follows the chain: 5,000 blocks is about
    // 17 hours on chain 1 and stays inside one request.
    scanBlocks: BigInt(Math.max(0, Math.floor(num('SCAN_BLOCKS', defaultScanBlocks(entry.chainId))))),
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
    triggers: triggerFlags(),
    privateKey,
    keystoreFile,
    minSignerEthWei,
    closeFactorBps: BigInt(Math.min(10_000, Math.max(1, Math.floor(num('CLOSE_FACTOR_BPS', 5_000))))),
    // Operator assumption dated 2026-12-21: 30 bps is set aside for taker cost
    // on the deep Base majors. It is not a measured figure; raise it for thin
    // collateral or measure the route before treating it as a cost.
    slippageBps: Math.max(0, num('SLIPPAGE_BPS', 30)),
    profitFloorBps: profitFloorBpsFromEnv(),
    profitFloorFromEnv: process.env.PROFIT_FLOOR_BPS?.trim() !== undefined &&
      process.env.PROFIT_FLOOR_BPS?.trim() !== '',
    // Measured on 2026-12-10: the deepest exit we have is cbBTC/USDC at 6,251,370
    // USD and half of it, 3,125,685, is the largest trade the measured-depth rule
    // would allow. 10,000,000 is above that on purpose, so the measured depth and
    // the policy cap bind first and this constant never hides a profitable size.
    autoMaxTradeUsd: Math.max(0, num('AUTO_MAX_TRADE_USD', 10_000_000)),
    // Half the exit side is the most aggressive share the fork quotes proved:
    // cbETH's 10,000 USD ticket was 51% of a 19,445 USD pool and still cleared the
    // bonus. A larger share is a price-impact gamble the quotes did not take.
    depthShareBps: Math.min(10_000, Math.max(1, Number(num('DEPTH_SHARE_BPS', 5_000)))),
    // 2,500,000 is a policy ceiling, not a measured median. Measurements:
    // - median 1,140,000 gas over 4,081 Base receipts, blocks 54,050,000-
    //   67,079,583, read 2026-12-07 (docs/PROFIT-AUDIT-REAL.md:117);
    // - median 823,671 gas over 9 Base liquidations, blocks 66,176,414-
    //   66,176,501, read 2026-12-21 11:24:46 PST
    //   (data/base-gas-tips-2026-12-21.json).
    gasLimit: BigInt(Math.max(200_000, Math.floor(num('GAS_LIMIT', 2_500_000)))),
    bundleSend: bool('BUNDLE_SEND', false),
    bundleAboveNetUsd: bundleAboveNetUsdFromEnv(),
    bundleMaxBidWei: BigInt(Math.max(0, Math.floor(num('BUNDLE_MAX_BID_WEI', 1_000_000_000_000_000)))),
    bundleProfitShareBps: Math.min(2_000, Math.max(0, Math.floor(num('BUNDLE_PROFIT_SHARE_BPS', 1_500)))),
    // 9,229,457 = observed maximum 7,691,214 gas in
    // data/bundle-gas-mainnet-2026-12-21.json (20 events, 14 unique txs, window
    // blocks 26,408,300-26,624,300, read 2026-12-21 11:24:47 PST) plus 20%
    // headroom: ceil(7,691,214 * 12,000 / 10,000).
    bundleGasBound: BigInt(Math.max(200_000, Math.floor(num('BUNDLE_GAS_BOUND', 9_229_457)))),
    // Measured on Base in data/base-gas-tips-2026-12-21.json (blocks
    // 66,176,414-66,176,501, 9 transactions, read 2026-12-21 11:24:46 PST):
    // priority fees ranged 0.002-1.085510207 gwei, median 0.217605928 gwei.
    // viem's default (eth_maxPriorityFeePerGas, which answered 0.001 gwei)
    // underbids all of them, so the tip is set explicitly. 0.3 gwei clears the
    // measured median and burns 0.00075 ETH on a full 2.5M-gas liquidation; the
    // dollar version of that is read from the oracle at run time, not assumed
    // as a fixed rate here.
    priorityFeeGwei: Math.min(1000, Math.max(0, num('PRIORITY_FEE_GWEI', 0.3))),
    // 500 truncated a real index: 350 distinct borrowers appeared in a
    // 200,000-block window on 6 Dec 2026, so the one-day 432,000-block default
    // holds ~760 and the old cap stopped adding partway through the scan.
    maxBorrowers: Math.max(10, Math.floor(num('MAX_BORROWERS', 5_000))),
    concurrency: Math.max(1, Math.min(20, Math.floor(num('CONCURRENCY', 6)))),
    tuning: [],
    debug: bool('DEBUG', false),
  };

  if (cfg.rpcUrls.length === 0) throw new Error('BASE_RPC_URL (or RPC_URL) must contain at least one endpoint');
  // A plain http URL here would build a socket transport that can never connect,
  // and the keeper would fall back on every read without saying why.
  if (cfg.wsRpcUrl !== undefined && !/^wss?:\/\//i.test(cfg.wsRpcUrl)) {
    throw new Error('BASE_WS_RPC_URL (or WS_RPC_URL) must be a websocket URL (wss://…); put http endpoints in BASE_RPC_URL or RPC_URL');
  }
  for (const wsUrl of cfg.wsRpcUrls ?? []) {
    if (!/^wss?:\/\//i.test(wsUrl)) {
      throw new Error('BASE_WS_RPC_URL (or WS_RPC_URL) must be a websocket URL (wss://…); put http endpoints in BASE_RPC_URL or RPC_URL');
    }
  }

  // Operational tuning: a bounded overlay written by `ops:apply`. Money limits
  // live in policy.json and have no name in TUNABLES, so they cannot be reached
  // from here. An invalid file refuses the start rather than half-applying.
  const tuningFile = str('TUNING_FILE', 'state/tuning.json');
  const overlay: unknown = existsSync(tuningFile) ? JSON.parse(readFileSync(tuningFile, 'utf8')) : undefined;
  const tuned = applyTuning(
    {
      POLL_MS: cfg.pollMs,
      SWEEP_MS: cfg.sweepMs,
      HOT_HEALTH_FACTOR: cfg.hotHealthFactor,
      HOT_MAX: cfg.hotMax,
      ARM_TTL_MS: cfg.armTtlMs,
    },
    overlay,
  );
  cfg.pollMs = tuned.values.POLL_MS;
  cfg.sweepMs = tuned.values.SWEEP_MS;
  cfg.hotHealthFactor = tuned.values.HOT_HEALTH_FACTOR;
  cfg.hotMax = tuned.values.HOT_MAX;
  cfg.armTtlMs = tuned.values.ARM_TTL_MS;
  cfg.tuning = tuned.applied;

  return cfg;
}
