// PURPOSE: Market — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * market — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseAbi, zeroAddress, type Address } from 'viem';
import { dataProviderAbi, erc20Abi, poolAbi, uniswapFactoryAbi } from './abi.js';
import { emptyBook, directionKey, rankDirections, type DirectionBook } from './direction.js';
import {
  decodePathHops,
  WEETH_ALLOWED_POOL_LABEL,
  WEETH_DEEPER_POOL_LABEL,
  type AllowedPath,
  type PathAllowlist,
} from './flash.js';
import {
  chooseLoanSource,
  describeLoanChoice,
  lenderChainFor,
  liveLoanSources,
  type LoanSource,
} from './loan-source.js';
import {
  DEFAULT_MAX_FLASH_FEE_BPS,
  FLASH_FEE_MAX_AGE_MS,
  readBalancerFlashFeeBps,
} from './flash-fee.js';
import {
  decodeLiquidationProtocolFeeBps,
  dustRuleRefusal,
  maxLiquidatableDebt,
  netLiquidationBonus,
} from './liquidation-math.js';
import { DEFAULT_MIN_PROFIT_OVER_GAS_USD, profitFloorVerdict, requiredNetProfitUsd } from './profit-floor.js';
import { readMulticall3, readOraclePrices, type MulticallCall, type MulticallRow } from './oracle-batch.js';
import {
  DEFAULT_DEPTH_SHARE_BPS,
  DEFAULT_SLICE_CAPS,
  excessDepthImpactBps,
  sizeRefusalLine,
  sizeTrade,
  sliceCapDebtUsd,
  type BindingLimit,
  type SliceCaps,
} from './sizing.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';
import { readL1FeeUsd, representativePayload } from './l1-fee.js';
import { log } from './logger.js';
import { formatScaled } from './health-exact.js';
import {
  EthUsdUnavailable,
  createEthUsdPrice,
  priceConfigFromEnv,
  type EthPriceCode,
  type EthUsdPrice,
  type EthUsdReading,
} from './price-usd.js';

/** Aave prices in the pool base currency: USD with 8 decimals. */
const BASE_UNIT = 1e8;

/** Aave V3 Pool reserve view, used only to find the aToken that holds the liquidity. */
const reserveDataAbi = parseAbi([
  'function getReserveData(address asset) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))',
]);

/** Lenders whose loan liquidity sits in an aToken, not in the pool contract itself. */
const AAVE_STYLE_LENDERS = new Set(['aave-v3', 'aave-v3-batch', 'spark']);
/** Log positions this close to liquidation so drift is visible before it triggers. */
const HF_LOG_THRESHOLD = 1.05;

/**
 * Whether a liquidation with this bonus can clear the contract's profit floor.
 *
 * The live contract is v4, where the floor is net profit as a share of the debt
 * the pool actually repaid: after the swap, `profit = swapOut - owed` must be at
 * least `minProfitBps` of `covered` (`FlashLiquidatorV2._profitFloor`). The bonus
 * is also a share of the debt — repaying one unit seizes `1 + bonus` of collateral
 * — so the two are directly comparable: the route may cost up to
 * `bonus - floor` and the run still passes.
 *
 * `costBps` is what the keeper assumes the route costs: swap fee plus price
 * impact, from the configured `SLIPPAGE_BPS`. Leaving it out asks the optimistic
 * question "would this pass at the oracle price", so the caller must pass it.
 *
 * The old rule here — `(1 + bonus)(1 - floor) > 1` — was correct for v1, where the
 * floor was priced from the seized collateral and a 5% bonus paid only 476 bps of
 * that value. That rule now over-rejects and under-explains; v1 is not the
 * contract the keeper calls.
 */
export function clearsProfitFloor(
  bonusBps: number,
  minProfitBps: number,
  costBps = 0,
): { ok: boolean; marginBps: number } {
  const bonus = Math.max(0, Math.floor(bonusBps));
  const floor = Math.min(10_000, Math.max(0, Math.floor(minProfitBps)));
  const cost = Math.max(0, Math.floor(costBps));
  // Equality clears: the contract requires `profit >= floor`, not `>`.
  const marginBps = bonus - cost - floor;
  return { ok: marginBps >= 0, marginBps };
}

/**
 * The keeper's floor against the contract's, as one verdict.
 *
 * Two values for one number is the bug this exists to stop. A keeper floor below
 * the contract's signs liquidations the contract reverts, and the gas is lost. A
 * keeper floor above it refuses trades the contract would accept, so the keeper
 * reports "nothing to do" while a position it could have won stays open. Both are
 * disagreements, and both stop the keeper; equal is the only state it runs in.
 *
 * Returns the reason it is not equal, or `undefined` when it is.
 */
export function floorDisagreement(keeperBps: number, contractBps: number): string | undefined {
  if (keeperBps === contractBps) return undefined;
  if (keeperBps < contractBps) {
    return (
      `the keeper's floor is ${keeperBps} bps but the contract enforces ${contractBps} bps: ` +
      'every run this keeper starts below the contract floor reverts after the swap and pays gas for nothing. ' +
      `Set PROFIT_FLOOR_BPS=${contractBps}, or delete it to adopt the contract's value, and restart.`
    );
  }
  return (
    `the keeper's floor is ${keeperBps} bps but the contract enforces ${contractBps} bps: ` +
    `this keeper would skip trades the contract accepts. Set PROFIT_FLOOR_BPS=${contractBps} and restart, ` +
    'or delete it to adopt the contract value, or raise the contract floor with setMinProfitBps from the owner wallet.'
  );
}

/**
 * A zero contract floor disables the on-chain positive-profit check. In live
 * mode that is a hard refusal; a dry run signs nothing, so it only warns.
 */
export function liveProfitFloorRefusal(bps: number, dryRun: boolean): string | undefined {
  if (Number.isInteger(bps) && bps >= 1) return undefined;
  if (dryRun) return undefined;
  return (
    `the contract's profit floor is ${String(bps)} bps; refusing live: a zero floor disables the on-chain ` +
    'positive-profit check. The owner must call setMinProfitBps(1) first.'
  );
}

export interface Asset {
  symbol: string;
  address: Address;
}

export interface AccountData {
  healthFactor: number;
  debtUsd: number;
  /** Exact raw values from getUserAccountData, when read from chain. */
  collateralBase?: bigint;
  debtBase?: bigint;
  liquidationThresholdBps?: bigint;
  healthFactorRaw?: bigint;
  /** Full 18-decimal health string when the read came from chain. */
  healthFactorExact?: string;
}

/** One account read that either answered or failed with its reason. */
export type AccountReadResult =
  | { ok: true; data: AccountData }
  | { ok: false; reason: string };

/** One `eth_call` batch carries at most this many sub-calls. */
export const READ_BATCH_SIZE = 250;

function short(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.split('\n')[0] ?? message;
}

/**
 * Reads one lender's live balance of the debt asset, without the quote cache.
 *
 * Aave-style pools hold the liquidity in their aToken, so the reserve data
 * resolves that address first; every other lender holds the asset itself. A
 * failed read or a missing aToken throws, so the caller refuses the lender and
 * never treats an unreadable balance as enough.
 */
export async function readLenderLiveBalance(
  client: KeeperClient,
  source: LoanSource,
  debtAsset: Address,
): Promise<bigint> {
  let holder: Address = source.address;
  if (AAVE_STYLE_LENDERS.has(source.id)) {
    const reserve = await client.readContract({
      address: source.address,
      abi: reserveDataAbi,
      functionName: 'getReserveData',
      args: [debtAsset],
    });
    const decoded = reserve as unknown;
    const named =
      !Array.isArray(decoded) && decoded !== null && typeof decoded === 'object'
        ? (decoded as { aTokenAddress?: Address }).aTokenAddress
        : undefined;
    const tuple = Array.isArray(decoded)
      ? (decoded as readonly unknown[])
      : Object.values(decoded as Record<string, unknown>);
    const aToken = named ?? (tuple[8] as Address | undefined);
    if (aToken === undefined || aToken.toLowerCase() === zeroAddress.toLowerCase()) {
      throw new Error(`getReserveData(${debtAsset}) on ${source.address} returned no aTokenAddress`);
    }
    holder = aToken;
  }
  const held = await client.readContract({
    address: debtAsset,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [holder],
  });
  return held;
}

export interface Opportunity {
  user: Address;
  healthFactor: number;
  debtAsset: Asset;
  collateralAsset: Asset;
  debtToCover: bigint;
  debtToCoverUsd: number;
  bonusBps: number;
  grossBonusUsd: number;
  gasUsd: number;
  /** The ETH/USD value used for this quote's gas and L1 fee. */
  ethUsd?: number;
  /** The L1 data fee already subtracted from `netUsd`. */
  l1FeeUsd?: number;
  slippageUsd: number;
  netUsd: number;
  walletBalance: bigint;
  affordable: boolean;
  /**
   * The measured limits, filled by `assess` and absent on an opportunity built
   * from history (a replay or a script, where there is no live route to measure).
   * An absent limit is unbounded for `refuseOversized`: the refusal only speaks
   * about numbers that were actually measured.
   */
  /** The limit that decided the size: depth, hard cap, lender or protocol max. */
  binding?: BindingLimit;
  /** The measured exit side of the route's last pool, in USD. */
  depthUsd?: number;
  /**
   * The depth ceiling the sizer applied, in USD of debt repaid: the configured
   * share of the exit side, raised to the measured ticket when the pool is at
   * least that deep. `refuseOversized` compares against this same number, so the
   * attempt guard cannot refuse a size the sizer itself chose.
   */
  depthLimitUsd?: number;
  /** The measured safe size for this asset, in USD. A floor, not a ceiling. */
  ticketUsd?: number;
  /** The operator's per-trade ceiling from the policy and `AUTO_MAX_TRADE_USD`. */
  hardCapUsd?: number;
  /** The lender that pays for the debt asset, and what it charges. */
  loanSource?: string;
  flashFeeBps?: number;
  /** The route's pool fee, in bps of the swap, when a route was measured. */
  swapFeeBps?: number;
  /** The one-line lender choice, for the log and the audit trail. */
  loanLine?: string;
  /**
   * The swap path this price was computed with, when the allowlist named one.
   * The send path uses these exact bytes so sizing and execution choose the same
   * pool, including the deeper weETH/WETH 0.05% path when the selector picks it.
   */
  swapPath?: AllowedPath;
}

interface ReserveMeta {
  symbol: string;
  decimals: number;
  liquidationBonusBps: number;
  /**
   * The reserve's liquidation threshold in bps. Zero means no position in this
   * reserve can ever be liquidated, so no path and no capital is spent on it.
   */
  liquidationThresholdBps: number;
  /** Active flag from getReserveConfigurationData. */
  isActive: boolean;
  /** Frozen flag from getReserveConfigurationData. */
  isFrozen: boolean;
}

function toUsd(amount: bigint, decimals: number, priceUsd: number): number {
  return Number(formatUnits(amount, decimals)) * priceUsd;
}

/**
 * The size each pool was measured to absorb with its bonus still intact, in USD
 * of debt repaid. Measured on a Base fork at block 68,568,292 by
 * `contracts/test/PairQuotes.fork.t.sol`: a 100,000 USD ticket loses the bonus for
 * every asset except cbBTC, so this is the safe ticket, not the pool's depth.
 *
 * A value here is permission to trade the asset; an absence is a refusal. That
 * direction is deliberate: an asset nobody measured is an asset nobody knows the
 * cost of, and guessing it is how a bonus becomes a loss.
 */
export const TICKET_USD: Record<string, number> = {
  cbETH: 10_000,
  wstETH: 10_000,
  weETH: 10_000,
  EURC: 10_000,
  AAVE: 10_000,
  cbBTC: 100_000,
};

/** The measured ticket for an asset, or the reason it cannot be traded. */
export function ticketFor(
  symbol: string,
  table: Record<string, number> = TICKET_USD,
): { ok: true; usd: number } | { ok: false; reason: string } {
  const usd = table[symbol];
  if (usd === undefined || usd <= 0) {
    return { ok: false, reason: `no measured ticket for ${symbol}: refusing to trade it` };
  }
  return { ok: true, usd };
}

/**
 * The operator's absolute per-trade ceiling, in USD, when `AUTO_MAX_TRADE_USD`
 * is not set. 10M is above the deepest measured exit on Base (cbBTC/USDC at
 * 6.25M, of which half is 3.1M), so the measured depth binds first and this is a
 * backstop rather than the thing that decides the trade.
 */
export const DEFAULT_AUTO_MAX_TRADE_USD = 10_000_000;

/**
 * Ranks clearing targets by live liquidation bonus first, then by net.
 *
 * Every candidate here already cleared the swap cost, gas and safety gates.
 * Chenzo's rule is to take the highest liquidation bonus available that still
 * clears its costs, not merely the largest net. Ties on bonus go to the larger
 * net so the order is stable.
 */
export function rankByBonus<T extends { bonusBps: number; netUsd: number }>(candidates: readonly T[]): T[] {
  return [...candidates].sort((a, b) => b.bonusBps - a.bonusBps || b.netUsd - a.netUsd);
}

/**
 * Whether the position holds the collateral this repayment needs.
 *
 * Aave caps the seizure at the collateral the position actually holds, so a size
 * that needs more is not a smaller trade: the swap would be priced on collateral
 * that is not there, could not return the loan, and the whole call would revert
 * after the flash loan is live. The keeper checks the seize before the route is
 * built. The 0.1% slack covers oracle rounding, not a real shortfall.
 *
 * This replaces `refuseAboveTicket`, which capped the seize at the measured
 * ticket. That guard was wrong once the sizer learned to trade above the ticket
 * on a deep pool, and nothing in the send path called it: it was a claim, not a
 * control.
 */
export function seizeFitsCollateral(input: {
  debtUsd: number;
  bonusBps: number;
  collateralUsd: number;
}): { ok: true } | { ok: false; reason: string } {
  for (const [name, value] of [
    ['debtUsd', input.debtUsd],
    ['bonusBps', input.bonusBps],
    ['collateralUsd', input.collateralUsd],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) {
      return { ok: false, reason: `${name} must be a finite, non-negative number, got ${String(value)}` };
    }
  }
  const seizeUsd = (input.debtUsd * (10_000 + input.bonusBps)) / 10_000;
  if (seizeUsd > input.collateralUsd * 1.001) {
    return {
      ok: false,
      reason:
        `repaying $${Math.round(input.debtUsd)} needs $${Math.round(seizeUsd)} of collateral at a ` +
        `${input.bonusBps} bps bonus, and the position holds $${Math.round(input.collateralUsd)}`,
    };
  }
  return { ok: true };
}

/**
 * The last check before a route is built, against the measured limits.
 *
 * `assess` already sizes to the smallest limit it measured, so an attempt above
 * one means the payload was sized elsewhere: a replay on a moved pool, a hand
 * built call, a bug. It throws with the asset, the limit that bound and both
 * numbers, because that line is what tells an operator whether to raise a cap or
 * accept a smaller trade.
 */
export function refuseOversized(opp: Opportunity): void {
  const limits: { binding: BindingLimit; usd: number }[] = [
    { binding: 'measured-depth', usd: opp.depthLimitUsd ?? Number.POSITIVE_INFINITY },
    { binding: 'hard-cap', usd: opp.hardCapUsd ?? Number.POSITIVE_INFINITY },
  ];
  let smallest = limits[0]!;
  for (const limit of limits) {
    if (limit.usd < smallest.usd) smallest = limit;
  }
  if (opp.debtToCoverUsd > smallest.usd) {
    throw new Error(
      `${opp.collateralAsset.symbol} attempt $${Math.round(opp.debtToCoverUsd)} is above the ` +
        `${smallest.binding} limit $${Math.round(smallest.usd)}: refusing before any route is built`,
    );
  }
}

/**
 * Reads pool state and turns it into liquidation opportunities with a profit
 * estimate. Prices come from the Aave oracle, so they are the same numbers the
 * protocol uses to decide whether a position is unhealthy.
 */
/** The sizing knobs, injected rather than read from the environment here. */
export interface SizingOptions {
  autoMaxTradeUsd?: number;
  depthShareBps?: number;
  loanSources?: LoanSource[];
  /** Required net over gas in USD: policy.minProfitOverGasUsd. */
  minProfitOverGasUsd?: number;
  /**
   * Read the Vault's live flash fee instead of assuming 0. The keeper sets this;
   * analytics and tests that price a fixed world leave it off, so `assess` stays
   * reproducible without a chain.
   */
  measureFlashFee?: boolean;
  /** The policy stop for a measured flash fee, in bps. */
  maxFlashFeeBps?: number;
  /** Depth-capped slice units per pool; omitted uses DEFAULT_SLICE_CAPS (m341). */
  sliceCaps?: SliceCaps;
}

/**
 * One operator sentence per way the ETH price read can fail.
 *
 * The record is keyed by the price module's own code union, so a new code cannot
 * reach a send refusal without a sentence here: the typecheck stops it. This is
 * also where the codes are handled, which is why the caller is not the only
 * module that names them.
 */
const ETH_PRICE_REASONS: Record<EthPriceCode, string> = {
  ok: 'a price was read',
  cached: 'a price was read',
  no_key: 'no key is set for that source',
  http_status: 'the source answered with an error status or did not answer',
  bad_body: 'the source answered without a usable price',
  not_positive: 'the source answered zero or a negative price',
  timeout: 'the source did not answer in time',
  unavailable: 'no source answered',
};

export class MarketReader {
  private readonly client: KeeperClient;
  private readonly cfg: Config;
  private readonly walletAddress?: Address;
  private readonly meta = new Map<Address, { at: number; value: ReserveMeta }>();
  private readonly prices = new Map<Address, { at: number; value: number }>();
  /** Every reserve's price from one batched read, so a scan does not price per reserve. */
  private priceBatch?: { at: number; prices: Map<Address, bigint> };
  private reserveList?: { at: number; value: Address[] };
  private readonly tokenDecimalCache = new Map<string, { at: number; value: number }>();
  private gas?: { at: number; priceWei: bigint; gasUsd: number; ethUsd: number };
  private readonly maxDebtToCoverUsd?: number;
  /** The contract's profit floor in bps of the debt repaid; 0 means no floor. */
  private minProfitBps = 0;
  /**
   * The learned direction record, read at pricing time. A source rather than the
   * book itself because the keeper replaces the book as it learns.
   */
  private directionSource?: () => DirectionBook;
  /** The block the last fee read was priced against, when one has been read. */
  private lastHeadBlock?: bigint;
  /** The on-chain swap-path allowlist, when the keeper has loaded one. */
  private pathAllowlist?: PathAllowlist;
  /** Assets refused for having no measured ticket, so the reason is said once. */
  private readonly noTicketLogged = new Set<string>();

  /** Assets already reported as dead, so the log says it once and not per tick. */
  private readonly deadLogged = new Set<string>();
  /** Debt/collateral pairs already reported as having no allowed path. */
  private readonly noPathLogged = new Set<string>();
  /** Pairs already reported as needing more collateral than the position holds. */
  private readonly noFitLogged = new Set<string>();

  /**
   * The ticket table this reader sizes with. The production default is the
   * measured one; it is a field, not a constant read at the call site, so a test
   * can size a made-up asset without editing the table the keeper runs on.
   */
  private readonly tickets: Record<string, number>;
  /** Share of the measured exit side the keeper may take, in bps. */
  private readonly depthShareBps: number;
  /** The operator's absolute per-trade ceiling, in USD. */
  private readonly autoMaxTradeUsd: number;
  /** The lenders to rank, with the support the deployed contract really has. */
  private readonly loanSources: LoanSource[];
  /** True when the list was injected, so it is used exactly as given. */
  private readonly fixedSources: boolean;
  /** Whether the Vault's fee is read per refresh, or the documented 0 is used. */
  private readonly measureFlashFee: boolean;
  /** The policy stop for a measured flash fee, in bps. */
  private readonly maxFlashFeeBps: number;
  /** Depth-capped slice units per pool (m341). */
  private readonly sliceCaps: SliceCaps;
  /** The dollar floor margin over gas, from policy.minProfitOverGasUsd. */
  private readonly minProfitOverGasUsd: number;
  /** The last flash fee reading, with the time it was taken. */
  private flashFee?: { at: number; bps: number; source: 'measured' | 'assumed' };
  /** One log line per failure class, not per tick. */
  private readonly flashFeeLogged = new Set<string>();
  /** Aave liquidation protocol fee per debt asset, in bps, with the time read. */
  private readonly protocolFee = new Map<Address, { at: number; bps: number }>();
  /** Pairs refused or unreadable on the protocol fee, said once per pair. */
  private readonly protocolFeeLogged = new Set<string>();
  /** Pairs refused by Aave's dust guard, said once per pair. */
  private readonly dustLogged = new Set<string>();
  /** Measured exit depth per collateral asset, in USD, with the route's fee. */
  private readonly depth = new Map<Address, { at: number; usd: number; feeBps: number }>();
  /** Measured capacity per lender and debt asset, in USD. */
  private readonly lender = new Map<string, { at: number; usd: number }>();
  /** Assets whose size decision has been logged, so a tick is not a flood. */
  private readonly sizeLogged = new Set<string>();
  /** Debt assets whose lender choice has been logged once. */
  private readonly loanLogged = new Set<string>();
  /** Pools whose balance could not be read, so the failure is said once. */
  private readonly depthFailed = new Set<string>();
  /** Pairs with no route to measure, said once. */
  private readonly noRouteLogged = new Set<string>();
  /** Lender and debt assets whose live balance is unreadable, said once. */
  private readonly lenderUnreadable = new Set<string>();
  /** The per-account deeper weETH/WETH selector flag; off by default. */
  private readonly weethDeeperPool: boolean;
  /** Pairs whose deeper path was refused because the chain does not allow it, said once. */
  private readonly deeperRefusedLogged = new Set<string>();

  /**
   * `maxDebtToCoverUsd` is the policy's per-trade cap. Pass it and every
   * opportunity is sized to the slice the keeper is allowed to take; leave it
   * out (analytics, replay) and the protocol maximum is reported instead.
   *
   * `tickets` exists so a test can install its own table. A caller that leaves it
   * out gets `TICKET_USD`, which is the point: no caller can widen a ticket by
   * forgetting an argument.
   */
  constructor(
    client: KeeperClient,
    cfg: Config,
    walletAddress?: Address,
    maxDebtToCoverUsd?: number,
    tickets: Record<string, number> = TICKET_USD,
    sizing?: SizingOptions,
  ) {
    this.client = client;
    this.cfg = cfg;
    this.walletAddress = walletAddress;
    this.maxDebtToCoverUsd = maxDebtToCoverUsd;
    this.tickets = tickets;
    // The knobs live on the config once the keeper wires them; read through a
    // narrow view so this module compiles against a config that predates them.
    const knobs = cfg as Config & Partial<{ autoMaxTradeUsd: number; depthShareBps: number }>;
    this.depthShareBps = sizing?.depthShareBps ?? knobs.depthShareBps ?? DEFAULT_DEPTH_SHARE_BPS;
    this.autoMaxTradeUsd = sizing?.autoMaxTradeUsd ?? knobs.autoMaxTradeUsd ?? DEFAULT_AUTO_MAX_TRADE_USD;
    const lenderChain = lenderChainFor(cfg.chainId);
    this.loanSources =
      sizing?.loanSources ?? (lenderChain === undefined ? [] : liveLoanSources({ chain: lenderChain }));
    this.fixedSources = sizing?.loanSources !== undefined;
    this.measureFlashFee = sizing?.measureFlashFee === true;
    this.maxFlashFeeBps = sizing?.maxFlashFeeBps ?? DEFAULT_MAX_FLASH_FEE_BPS;
    this.sliceCaps = sizing?.sliceCaps ?? DEFAULT_SLICE_CAPS;
    this.minProfitOverGasUsd = sizing?.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD;
    this.weethDeeperPool = (cfg as Config & Partial<{ weethDeeperPool: boolean }>).weethDeeperPool === true;
  }

  /**
   * The ETH/USD reader, once per process.
   *
   * Built on first use from the environment, with the oracle as the last
   * fallback. A test injects its own through `useEthPrice`, so the order and the
   * cache are provable without a network.
   */
  private ethPriceReader?: EthUsdPrice;

  useEthPrice(reader: EthUsdPrice): void {
    this.ethPriceReader = reader;
  }

  private get ethPrice(): EthUsdPrice {
    if (this.ethPriceReader === undefined) {
      this.ethPriceReader = createEthUsdPrice({
        ...priceConfigFromEnv(),
        // The fallback is the pool's own view of ETH, read from the oracle. It is
        // not priced through `ethUsd` again, so there is no loop.
        oracle: () => this.priceUsd(this.cfg.weth),
      });
    }
    return this.ethPriceReader;
  }

  /**
   * ETH in dollars, with its source and read time.
   *
   * This is the one number every gas-in-USD figure is built from. It throws a
   * named `EthUsdUnavailable` when no source answers, because a gas cost in
   * dollars without a price is not a smaller cost: it is no cost at all, and a
   * cap that compares against it would pass a send it should refuse.
   */
  async ethUsd(): Promise<number> {
    const result = await this.ethPrice.read();
    if (!result.ok) {
      throw new EthUsdUnavailable(result.code, `${ETH_PRICE_REASONS[result.code]}; ${result.detail}`);
    }
    return result.reading.usd;
  }

  /** The last ETH/USD this host holds, or `undefined`. Never a stale or guessed one. */
  ethUsdReading(): EthUsdReading | undefined {
    return this.ethPrice.cached();
  }

  /**
   * The Vault's flash fee in bps, read at most once per `FLASH_FEE_MAX_AGE_MS`.
   *
   * A failed read is not free: the borrow is priced at `maxFlashFeeBps`, the
   * policy stop, until a read succeeds. Assuming 0 there is how a governance
   * change would turn into a reverted liquidation with the loan already live.
   */
  private async flashFeeBps(fresh = false): Promise<number> {
    if (!this.measureFlashFee) return 0;
    const now = Date.now();
    const cached = this.flashFee;
    if (!fresh && cached !== undefined && now - cached.at < FLASH_FEE_MAX_AGE_MS) return cached.bps;

    const reading = await readBalancerFlashFeeBps(this.client);
    if (reading.ok) {
      if (cached === undefined || cached.bps !== reading.bps || cached.source !== 'measured') {
        log.info(`Balancer flash fee: ${reading.bps} bps, collector ${reading.collector}`);
      }
      this.flashFee = { at: now, bps: reading.bps, source: 'measured' };
      return reading.bps;
    }

    if (!this.flashFeeLogged.has('unreadable')) {
      this.flashFeeLogged.add('unreadable');
      log.warn(
        `cannot read the Balancer flash fee (${reading.reason}); pricing the borrow at the ${this.maxFlashFeeBps} bps stop until a read succeeds`,
      );
    }
    this.flashFee = { at: now, bps: this.maxFlashFeeBps, source: 'assumed' };
    return this.maxFlashFeeBps;
  }

  /** The lenders to rank this tick, with the measured Balancer fee. */
  private sourcesWith(feeBps: number): LoanSource[] {
    // An injected list is a caller's fixed world (analytics, tests) and is used
    // as given: re-pricing it here would silently override what it measured.
    if (!this.measureFlashFee || this.fixedSources) return this.loanSources;
    const chain = lenderChainFor(this.cfg.chainId);
    if (chain === undefined) return this.loanSources;
    const measured = liveLoanSources({ chain, balancerFlashFeeBps: feeBps });
    return this.loanSources.map((source) => measured.find((entry) => entry.id === source.id) ?? source);
  }

  /**
   * Sets the contract's profit floor, read from the chain by the keeper.
   * A floor a pair cannot clear is refused in `assess`, because the contract
   * would revert it — the difference between a skip and three failed sends.
   */
  setProfitFloor(bps: number): void {
    if (!Number.isFinite(bps) || !Number.isInteger(bps) || bps < 1 || bps > 10_000) {
      throw new Error(`the contract's profit floor must be at least 1 bps (1..10000), got ${String(bps)}`);
    }
    this.minProfitBps = bps;
  }

  get profitFloorBps(): number {
    return this.minProfitBps;
  }

  /**
   * Installs the direction record. A direction the record has proven never pays
   * is dropped before it is priced, so the keeper does not pay for the reads that
   * would only be skipped at the send.
   */
  setDirectionSource(source: () => DirectionBook): void {
    this.directionSource = source;
  }

  /**
   * Installs the on-chain swap-path allowlist.
   *
   * Without it the keeper can price a pair it can never execute: the contract
   * gates the swap on `allowedPath[keccak256(path)]` and reverts `PathNotAllowed`
   * after the flash loan is live. With it, a pair with no allowed exit is skipped
   * before it costs a read, and said once at info level so the reason is visible.
   */
  setPathAllowlist(allowlist: PathAllowlist): void {
    this.pathAllowlist = allowlist;
  }

  /**
   * How many reserves the keeper prices, and which it never will.
   *
   * A reserve with a zero liquidation threshold cannot be liquidated by anyone,
   * so a path for it would be spent on nothing. Reported at startup so the count
   * the keeper acts on is a number, not an assumption.
   */
  async reserveInventory(): Promise<{ total: number; liquidatable: number; dead: Address[] }> {
    const list = await this.reserves();
    const dead: Address[] = [];
    const metas = await this.reserveMetas(list);
    for (const asset of list) {
      const read = metas.get(asset);
      if (read === undefined || !read.ok) {
        log.debug(
          `reserve ${asset} configuration unreadable, left out of the inventory: ${
            read === undefined ? 'no configuration answer' : read.reason
          }`,
        );
        continue;
      }
      if (read.meta.liquidationThresholdBps === 0) dead.push(asset);
    }
    return { total: list.length, liquidatable: list.length - dead.length, dead };
  }

  /**
   * Cuts the protocol's maximum repayable debt down to the policy cap.
   *
   * Without this, a position whose maximum exceeds the cap is priced at the
   * larger amount and then refused by `policy.evaluate`, so the keeper skips it
   * entirely instead of taking the slice it is allowed to take. Aave accepts a
   * smaller `debtToCover` on the same position, so nothing is lost by asking for
   * only the cap.
   */
  private capDebt(amount: bigint, side: { meta: { decimals: number }; price: number }): bigint {
    const cap = this.maxDebtToCoverUsd;
    if (cap === undefined || cap <= 0 || side.price <= 0) return amount;
    const capE6 = BigInt(Math.round(cap * 1_000_000));
    const priceE6 = BigInt(Math.round(side.price * 1_000_000));
    if (priceE6 === 0n) return amount;
    const units = (capE6 * 10n ** BigInt(side.meta.decimals)) / priceE6;
    return units < amount ? units : amount;
  }

  /** Debt units worth `usd`, for a ticket that is quoted in dollars. */
  private debtForUsd(side: { meta: { decimals: number }; price: number }, usd: number): bigint {
    if (side.price <= 0 || usd <= 0) return 0n;
    const usdE6 = BigInt(Math.round(usd * 1_000_000));
    const priceE6 = BigInt(Math.round(side.price * 1_000_000));
    if (priceE6 === 0n) return 0n;
    return (usdE6 * 10n ** BigInt(side.meta.decimals)) / priceE6;
  }

  /**
   * One account's health. `at` pins the read to a block, which is how a trigger
   * account is judged at the head that found it rather than at the newest head.
   */
  async accountData(user: Address, at?: bigint): Promise<AccountData> {
    const [collateralBase, debtBase, , liquidationThresholdBps, , healthFactor] = await this.client.readContract({
      address: this.cfg.poolAddress,
      abi: poolAbi,
      functionName: 'getUserAccountData',
      args: [user],
      ...(at === undefined ? {} : { blockNumber: at }),
    });

    return {
      debtUsd: Number(debtBase) / BASE_UNIT,
      healthFactor: Number(healthFactor) / 1e18,
      collateralBase,
      debtBase,
      liquidationThresholdBps,
      healthFactorRaw: healthFactor,
      healthFactorExact: formatScaled(healthFactor, 18),
    };
  }

  /** Token decimals read from the token's own decimals(), never assumed. */
  private async tokenDecimals(token: Address): Promise<number> {
    const key = token.toLowerCase();
    const cached = this.tokenDecimalCache.get(key);
    if (cached !== undefined && Date.now() - cached.at < 600_000) return cached.value;
    const raw = await this.client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'decimals',
    });
    const value = parseInt(String(raw), 10);
    if (!isFinite(value) || value < 0 || value > 18) {
      throw new Error(`token ${token} answered invalid decimals ${String(raw)}`);
    }
    this.tokenDecimalCache.set(key, { at: Date.now(), value });
    return value;
  }

  /**
   * Collateral token, its on-chain decimals, and debt asset for one account.
   * Used by the exact health webhook payload; decimals always come from the
   * collateral token's decimals() call.
   */
  async accountHealthContext(
    user: Address,
    at?: bigint,
  ): Promise<{ collateralToken: Address; collateralDecimals: number; debtAsset: Address }> {
    const assets = await this.reserves();
    const [positions, metas, prices] = await Promise.all([
      this.reservePositions(assets, user, at),
      this.reserveMetas(assets),
      this.pricesFor(assets, at),
    ]);
    let collateralToken: Address | undefined;
    let collateralValue = 0n;
    let debtAsset: Address | undefined;
    let debtValue = 0n;
    for (const asset of assets) {
      const position = positions.get(asset);
      const meta = metas.get(asset);
      if (position === undefined || !position.ok || meta === undefined || !meta.ok) continue;
      const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = position.data;
      const price = prices.get(asset) ?? 0n;
      const scale = 10n ** BigInt(meta.meta.decimals);
      if (usageAsCollateral && aToken > 0n) {
        const value = (aToken * price) / scale;
        if (collateralToken === undefined || value > collateralValue) {
          collateralToken = asset;
          collateralValue = value;
        }
      }
      const debt = stableDebt + variableDebt;
      if (debt > 0n) {
        const value = (debt * price) / scale;
        if (debtAsset === undefined || value > debtValue) {
          debtAsset = asset;
          debtValue = value;
        }
      }
    }
    if (collateralToken === undefined || debtAsset === undefined) {
      throw new Error(`account ${user} has no collateral or debt reserve to build the health payload`);
    }
    const collateralDecimals = await this.tokenDecimals(collateralToken);
    return { collateralToken, collateralDecimals, debtAsset };
  }

  /**
   * Many accounts' health in one or a few Multicall3 calls, grouped by block.
   *
   * A mainnet hot pass reads up to 64 accounts, so one call per account was 64
   * round trips before the scan even started. The chunks are bounded so a sweep
   * of 5,000 borrowers stays one `eth_call` per 250 accounts, never one giant
   * request. A failed aggregate is loud and falls back to the individual reads;
   * a failed row is a failed read with its reason, never a health factor of zero.
   */
  async accountDataBatch(users: readonly Address[], at?: bigint): Promise<Map<Address, AccountReadResult>> {
    const out = new Map<Address, AccountReadResult>();
    const list = [...users];
    for (let start = 0; start < list.length; start += READ_BATCH_SIZE) {
      const chunk = list.slice(start, start + READ_BATCH_SIZE);
      const calls: MulticallCall[] = chunk.map((user) => ({
        target: this.cfg.poolAddress,
        allowFailure: true,
        callData: encodeFunctionData({ abi: poolAbi, functionName: 'getUserAccountData', args: [user] }),
      }));
      let rows: readonly MulticallRow[];
      try {
        rows = await readMulticall3({
          client: this.client,
          calls,
          ...(at === undefined ? {} : { blockNumber: at }),
        });
      } catch (err) {
        log.warn(
          `account multicall3 FAILED at block ${at === undefined ? 'latest' : at.toString()} (${short(err)}); ` +
            `falling back to ${chunk.length} separate getUserAccountData call(s)`,
        );
        for (const user of chunk) {
          try {
            out.set(user, { ok: true, data: await this.accountData(user, at) });
          } catch (fallbackErr) {
            out.set(user, { ok: false, reason: short(fallbackErr) });
          }
        }
        continue;
      }
      for (const [index, user] of chunk.entries()) {
        const row = rows[index];
        if (row === undefined) {
          out.set(user, { ok: false, reason: 'the aggregate answer has no row for this account' });
          continue;
        }
        if (!row.success) {
          out.set(user, { ok: false, reason: 'getUserAccountData reverted inside the multicall' });
          continue;
        }
        try {
          const [collateralBase, debtBase, , liquidationThresholdBps, , healthFactor] = decodeFunctionResult({
            abi: poolAbi,
            functionName: 'getUserAccountData',
            data: row.returnData,
          });
          out.set(user, {
            ok: true,
            data: {
              debtUsd: Number(debtBase) / BASE_UNIT,
              healthFactor: Number(healthFactor) / 1e18,
              collateralBase,
              debtBase,
              liquidationThresholdBps,
              healthFactorRaw: healthFactor,
              healthFactorExact: formatScaled(healthFactor, 18),
            },
          });
        } catch (err) {
          out.set(user, { ok: false, reason: short(err) });
        }
      }
    }
    return out;
  }

  /**
   * Every reserve's price, from one call, at the block the account was read at.
   *
   * The batch replaces one `getAssetPrice` per reserve. It keeps the old 30 s
   * cache, so a second account inside the window costs nothing, and it caches
   * only what answered: an asset whose price failed stays absent and is excluded
   * from every position until the next read, which is the same refusal the
   * per-reserve path gave. A failed asset is never a price of zero.
   */
  private async pricesFor(assets: readonly Address[], at?: bigint, fresh = false): Promise<Map<Address, bigint>> {
    const cached = this.priceBatch;
    if (!fresh && cached !== undefined && Date.now() - cached.at < 30_000) return cached.prices;

    const batch = await readOraclePrices({
      client: this.client,
      oracle: this.cfg.oracle,
      assets,
      ...(at === undefined ? {} : { blockNumber: at }),
    });
    for (const failure of batch.failed) {
      log.warn(`oracle price FAILED for ${failure.asset} (${failure.reason}); that reserve is excluded from the position`);
    }
    this.priceBatch = { at: Date.now(), prices: batch.prices };
    return batch.prices;
  }

  async priceUsd(asset: Address): Promise<number> {
    const hit = this.prices.get(asset);
    if (hit !== undefined && Date.now() - hit.at < 30_000) return hit.value;

    // The reserve scan already asked the oracle for every reserve in one
    // Multicall3 call. Use that answer before making a single-asset request.
    const cached = this.priceBatch;
    if (cached !== undefined && Date.now() - cached.at < 30_000) {
      const raw = cached.prices.get(asset);
      if (raw !== undefined) return Number(raw) / BASE_UNIT;
    }

    // One call asks for every reserve price, not one call per item. The target
    // asset is included if the cached reserve list does not name it. If the
    // reserve list cannot be read, the target is still priced alone.
    const assets: Address[] = [asset];
    try {
      const reserves = await this.reserves();
      if (reserves.length > 0) {
        const lower = asset.toLowerCase();
        assets.splice(0, assets.length, ...reserves);
        if (!reserves.some((reserve) => reserve.toLowerCase() === lower)) assets.push(asset);
      }
    } catch (err) {
      log.warn(
        `oracle reserve list FAILED (${err instanceof Error ? err.message.split('\n')[0] : String(err)}); ` +
          `reading the ${asset} price alone`,
      );
    }
    const batch = await readOraclePrices({
      client: this.client,
      oracle: this.cfg.oracle,
      assets,
    });
    for (const failure of batch.failed) {
      log.warn(`oracle price FAILED for ${failure.asset} (${failure.reason}); that reserve is excluded from the position`);
    }
    const at = Date.now();
    this.priceBatch = { at, prices: batch.prices };
    for (const [priced, raw] of batch.prices) {
      this.prices.set(priced, { at, value: Number(raw) / BASE_UNIT });
    }
    let raw = batch.prices.get(asset);
    if (raw === undefined) {
      // A failed row falls back to the single-asset call; a second failure
      // still throws and is never a price of zero.
      const single = await readOraclePrices({
        client: this.client,
        oracle: this.cfg.oracle,
        assets: [asset],
      });
      raw = single.prices.get(asset);
      if (raw === undefined) {
        throw new Error(
          `oracle price FAILED for ${asset}: ${single.failed[0]?.reason ?? 'the oracle answered no price'}`,
        );
      }
      this.priceBatch.prices.set(asset, raw);
    }
    const value = Number(raw) / BASE_UNIT;
    this.prices.set(asset, { at: Date.now(), value });
    return value;
  }

  /**
   * The base fee of the newest block. Read fresh at bid time rather than cached:
   * a fee bid has to describe the block the transaction will compete for, and
   * Base seals one every 200ms, so any cache is already several blocks stale.
   */
  /**
   * The block the most recent base-fee read came from. A bid is priced against
   * this block, so it is also what decides whether the bid landed in time.
   */
  get headBlockNumber(): bigint | undefined {
    return this.lastHeadBlock;
  }

  async baseFeeWei(): Promise<bigint> {
    const block = await this.client.getBlock({ blockTag: 'latest', includeTransactions: false });
    this.lastHeadBlock = block.number;
    const baseFee = block.baseFeePerGas;
    if (baseFee === undefined || baseFee === null) {
      // A chain without 1559 fees cannot express a priority-fee bid; guessing 0
      // would build a bid that can never be included.
      throw new Error('latest block has no baseFeePerGas, refusing to build a fee bid');
    }
    return baseFee;
  }

  async gasPrice(
    fresh = false,
  ): Promise<{ priceWei: bigint; gasUsd: number; gwei: number; ethUsd: number }> {
    if (!fresh && this.gas !== undefined && Date.now() - this.gas.at < 15_000) {
      return {
        priceWei: this.gas.priceWei,
        gasUsd: this.gas.gasUsd,
        gwei: Number(this.gas.priceWei) / 1e9,
        ethUsd: this.gas.ethUsd,
      };
    }

    const priceWei = await this.client.getGasPrice();
    // A failed price read throws here, so this never caches a gas cost of zero.
    const ethUsd = await this.ethUsd();
    const gasUsd = (Number(this.cfg.gasLimit) * Number(priceWei) * ethUsd) / 1e18;

    this.gas = { at: Date.now(), priceWei, gasUsd, ethUsd };
    return { priceWei, gasUsd, gwei: Number(priceWei) / 1e9, ethUsd };
  }

  /**
   * Aave's liquidation protocol fee for a reserve, decoded from the Pool
   * configuration word. Read once per five minutes; a failed read is a refusal,
   * never a zero fee.
   */
  private async liquidationProtocolFeeBps(asset: Address): Promise<number> {
    const hit = this.protocolFee.get(asset);
    if (hit !== undefined && Date.now() - hit.at < 300_000) return hit.bps;
    const word = await this.client.readContract({
      address: this.cfg.poolAddress,
      abi: poolAbi,
      functionName: 'getConfiguration',
      args: [asset],
    });
    const bps = decodeLiquidationProtocolFeeBps(word);
    this.protocolFee.set(asset, { at: Date.now(), bps });
    return bps;
  }

  /** Fresh oracle prices for one watch check; never the 30 s cache. */
  async freshPrices(assets: readonly Address[], at?: bigint): Promise<Map<Address, bigint>> {
    return this.pricesFor(assets, at, true);
  }

  /**
   * Every reserve in the pool, discovered on chain and cached for ten minutes.
   *
   * Public so the price watch can seed from the same read instead of asking the
   * pool for `getReservesList` a second time.
   */
  async reserves(): Promise<Address[]> {
    if (this.reserveList !== undefined && Date.now() - this.reserveList.at < 600_000) {
      return this.reserveList.value;
    }

    const list = await this.client.readContract({
      address: this.cfg.poolAddress,
      abi: poolAbi,
      functionName: 'getReservesList',
    });
    const value = [...list];
    this.reserveList = { at: Date.now(), value };
    log.debug(`pool has ${value.length} reserves`);
    return value;
  }

  private async reserveMeta(asset: Address): Promise<ReserveMeta> {
    const hit = this.meta.get(asset);
    if (hit !== undefined && Date.now() - hit.at < 300_000) return hit.value;

    const [config, symbol] = await Promise.all([
      this.client.readContract({
        address: this.cfg.dataProvider,
        abi: dataProviderAbi,
        functionName: 'getReserveConfigurationData',
        args: [asset],
      }),
      this.client.readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' }).catch((err: unknown) => {
        log.warn(
          `cannot read the symbol of ${asset}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}; using its short address as the display label`,
        );
        return asset.slice(0, 6);
      }),
    ]);

    const value: ReserveMeta = {
      symbol,
      decimals: Number(config[0]),
      liquidationBonusBps: Number(config[3]),
      liquidationThresholdBps: Number(config[2]),
      isActive: config[8] === true,
      isFrozen: config[9] === true,
    };
    this.meta.set(asset, { at: Date.now(), value });
    return value;
  }

  /**
   * Reserve configuration and symbol, batched: two Multicall3 rows per reserve
   * instead of two requests per reserve. Cached for five minutes like the single
   * read. A failed aggregate falls back to the individual reads and says so; a
   * failed configuration row is a failed reserve, never a zero threshold.
   */
  private async reserveMetas(
    assets: readonly Address[],
  ): Promise<Map<Address, { ok: true; meta: ReserveMeta } | { ok: false; reason: string }>> {
    const out = new Map<Address, { ok: true; meta: ReserveMeta } | { ok: false; reason: string }>();
    const missing: Address[] = [];
    const now = Date.now();
    for (const asset of assets) {
      const hit = this.meta.get(asset);
      if (hit !== undefined && now - hit.at < 300_000) out.set(asset, { ok: true, meta: hit.value });
      else missing.push(asset);
    }
    if (missing.length === 0) return out;

    const calls: MulticallCall[] = [];
    for (const asset of missing) {
      calls.push({
        target: this.cfg.dataProvider,
        allowFailure: true,
        callData: encodeFunctionData({
          abi: dataProviderAbi,
          functionName: 'getReserveConfigurationData',
          args: [asset],
        }),
      });
      calls.push({
        target: asset,
        allowFailure: true,
        callData: encodeFunctionData({ abi: erc20Abi, functionName: 'symbol', args: [] }),
      });
    }

    try {
      const rows = await readMulticall3({ client: this.client, calls });
      for (const [index, asset] of missing.entries()) {
        const configRow = rows[index * 2];
        const symbolRow = rows[index * 2 + 1];
        if (configRow === undefined || !configRow.success) {
          out.set(asset, {
            ok: false,
            reason: 'getReserveConfigurationData reverted inside the multicall',
          });
          continue;
        }
        try {
          const config = decodeFunctionResult({
            abi: dataProviderAbi,
            functionName: 'getReserveConfigurationData',
            data: configRow.returnData,
          });
          let symbol = asset.slice(0, 6);
          if (symbolRow !== undefined && symbolRow.success) {
            try {
              symbol = decodeFunctionResult({
                abi: erc20Abi,
                functionName: 'symbol',
                data: symbolRow.returnData,
              });
            } catch (err) {
              log.debug(`reserve ${asset} symbol unreadable, using the address label: ${short(err)}`);
              symbol = asset.slice(0, 6);
            }
          }
          const value: ReserveMeta = {
            symbol,
            decimals: Number(config[0]),
            liquidationBonusBps: Number(config[3]),
            liquidationThresholdBps: Number(config[2]),
            isActive: config[8] === true,
            isFrozen: config[9] === true,
          };
          this.meta.set(asset, { at: Date.now(), value });
          out.set(asset, { ok: true, meta: value });
        } catch (err) {
          out.set(asset, { ok: false, reason: short(err) });
        }
      }
    } catch (err) {
      log.warn(
        `reserve metadata multicall3 FAILED (${short(err)}); ` +
          `falling back to ${missing.length} separate reserve read(s)`,
      );
      for (const asset of missing) {
        try {
          out.set(asset, { ok: true, meta: await this.reserveMeta(asset) });
        } catch (fallbackErr) {
          out.set(asset, { ok: false, reason: short(fallbackErr) });
        }
      }
    }
    return out;
  }

  /**
   * Every reserve's user position, one Multicall3 call per 250 reserves, pinned
   * to the block the account was read at. A failed row is a failed reserve with
   * its reason; a failed aggregate falls back to the individual reads loudly.
   */
  private async reservePositions(
    assets: readonly Address[],
    user: Address,
    at?: bigint,
  ): Promise<
    Map<
      Address,
      | { ok: true; data: readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, number, boolean] }
      | { ok: false; reason: string }
    >
  > {
    const out = new Map<
      Address,
      | { ok: true; data: readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, number, boolean] }
      | { ok: false; reason: string }
    >();
    const list = [...assets];
    for (let start = 0; start < list.length; start += READ_BATCH_SIZE) {
      const chunk = list.slice(start, start + READ_BATCH_SIZE);
      const calls: MulticallCall[] = chunk.map((asset) => ({
        target: this.cfg.dataProvider,
        allowFailure: true,
        callData: encodeFunctionData({
          abi: dataProviderAbi,
          functionName: 'getUserReserveData',
          args: [asset, user],
        }),
      }));
      let rows: readonly MulticallRow[];
      try {
        rows = await readMulticall3({
          client: this.client,
          calls,
          ...(at === undefined ? {} : { blockNumber: at }),
        });
      } catch (err) {
        log.warn(
          `reserve position multicall3 FAILED at block ${at === undefined ? 'latest' : at.toString()} (${short(err)}); ` +
            `falling back to ${chunk.length} separate getUserReserveData call(s)`,
        );
        for (const asset of chunk) {
          try {
            const data = await this.client.readContract({
              address: this.cfg.dataProvider,
              abi: dataProviderAbi,
              functionName: 'getUserReserveData',
              args: [asset, user],
              ...(at === undefined ? {} : { blockNumber: at }),
            });
            out.set(asset, { ok: true, data });
          } catch (fallbackErr) {
            out.set(asset, { ok: false, reason: short(fallbackErr) });
          }
        }
        continue;
      }
      for (const [index, asset] of chunk.entries()) {
        const row = rows[index];
        if (row === undefined) {
          out.set(asset, { ok: false, reason: 'the aggregate answer has no row for this reserve' });
          continue;
        }
        if (!row.success) {
          out.set(asset, { ok: false, reason: 'getUserReserveData reverted inside the multicall' });
          continue;
        }
        try {
          const data = decodeFunctionResult({
            abi: dataProviderAbi,
            functionName: 'getUserReserveData',
            data: row.returnData,
          });
          out.set(asset, { ok: true, data });
        } catch (err) {
          out.set(asset, { ok: false, reason: short(err) });
        }
      }
    }
    return out;
  }

  /**
   * The measured exit side of the route, in USD, and what its hops cost in bps.
   *
   * The last hop is the pool that pays out the debt asset, so that pool's balance
   * of that token is what caps the trade: a two-hop path can be deep on the first
   * hop and empty on the last. Cached for a minute because a pool balance moves
   * per block, not per tick, and every pair of a position would otherwise re-read
   * the same pool.
   *
   * A failed read is depth zero, which refuses the trade. Reading it as "deep"
   * would size a trade against liquidity the keeper did not see.
   */
  private async exitDepthUsd(
    path: AllowedPath,
    debtSide: { meta: { decimals: number }; price: number; asset: Asset },
  ): Promise<{ usd: number; feeBps: number }> {
    const hops = decodePathHops(path.bytes);
    const last = hops?.[hops.length - 1];
    if (hops === undefined || last === undefined) return { usd: 0, feeBps: 0 };
    const feeBps = hops.reduce((sum, hop) => sum + hop.fee / 100, 0);

    // Keyed by the route, not the debt asset. Two collaterals that both pay out
    // into the same debt asset are different pools with different depth, and one
    // measurement must never answer for the other: a cbBTC measurement read for
    // cbETH would size a trade into a pool twenty times thinner.
    const cached = this.depth.get(path.hash);
    if (cached !== undefined && Date.now() - cached.at < 60_000) {
      return { usd: cached.usd, feeBps: cached.feeBps };
    }

    try {
      const pool = await this.client.readContract({
        address: this.cfg.swapFactory,
        abi: uniswapFactoryAbi,
        functionName: 'getPool',
        args: [last.tokenIn, last.tokenOut, last.fee],
      });
      if (pool === zeroAddress) {
        this.noteDepthFailure(last.tokenOut, `no pool at ${last.fee / 10_000}% for the last hop`);
        return { usd: 0, feeBps };
      }
      const held = await this.client.readContract({
        address: last.tokenOut,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [pool],
      });
      const usd = toUsd(held, debtSide.meta.decimals, debtSide.price);
      this.depth.set(path.hash, { at: Date.now(), usd, feeBps });
      return { usd, feeBps };
    } catch (err) {
      const reason = err instanceof Error ? err.message.split('\n')[0] ?? String(err) : String(err);
      const id = last.tokenOut.toLowerCase();
      if (!this.depthFailed.has(id)) {
        this.depthFailed.add(id);
        log.warn(`cannot measure the exit depth for a route through ${last.tokenOut}: ${reason}; that route is refused`);
      }
      return { usd: 0, feeBps };
    }
  }

  private noteDepthFailure(key: Address, reason: string): void {
    const id = key.toLowerCase();
    if (this.depthFailed.has(id)) return;
    this.depthFailed.add(id);
    log.warn(`cannot measure the exit depth for a route through ${key}: ${reason}; that route is refused`);
  }

  /**
   * What one flash lender can fill right now, in USD of the debt asset.
   *
   * Each lender is measured against its own live holding of the debt asset: an
   * Aave-style pool is read through its aToken (the pool contract does not hold
   * the liquidity), every other lender through its own contract or pool
   * balance. One lender's balance never speaks for another. An unreadable
   * balance is not "unlimited": that lender is refused with a warning and the
   * ranking moves to the next funded lender.
   */
  private async lenderCapacityUsd(
    source: LoanSource,
    debtSide: { meta: { decimals: number }; price: number; asset: Asset },
  ): Promise<number> {
    const debt = debtSide.asset.address.toLowerCase();
    const key = `${source.id}:${debt}`;
    const cached = this.lender.get(key);
    if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.usd;

    try {
      const held = await readLenderLiveBalance(this.client, source, debtSide.asset.address);
      const usd = toUsd(held, debtSide.meta.decimals, debtSide.price);
      this.lender.set(key, { at: Date.now(), usd });
      return usd;
    } catch (err) {
      const id = key;
      if (!this.lenderUnreadable.has(id)) {
        this.lenderUnreadable.add(id);
        log.warn(
          `cannot read the ${source.name} balance of ${debtSide.asset.symbol}, so ${source.name} is refused for this asset until the read succeeds: ${
            err instanceof Error ? err.message.split('\n')[0] : String(err)
          }`,
        );
      }
      this.lender.set(key, { at: Date.now(), usd: 0 });
      return 0;
    }
  }

  /**
   * Returns the opportunity for a user, or undefined when the position is
   * healthy or has no collateral/debt pair we can act on.
   *
   * `known` lets the caller pass an account read it just made, so the fast
   * watchlist path does not pay for the same `getUserAccountData` twice.
   *
   * `allowHealthy` is for arming a pre-signed transaction: a position that is
   * still above 1.0 has no other purpose here, so this is the only path that
   * prices a healthy one.
   */
  async assess(
    user: Address,
    known?: AccountData,
    allowHealthy = false,
    at?: bigint,
    fresh = false,
  ): Promise<Opportunity | undefined> {
    const account = known ?? (await this.accountData(user));

    if (account.healthFactor >= 1 && !allowHealthy) {
      if (account.healthFactor < HF_LOG_THRESHOLD) {
        log.debug(`watching ${user}`, {
          healthFactor: account.healthFactor.toFixed(3),
          debtUsd: account.debtUsd.toFixed(2),
        });
      }
      return undefined;
    }

    const addresses = await this.reserves();
    // One call for every reserve's price, at the block this account was read at.
    const pricesUsd = await this.pricesFor(addresses, at, fresh);
    const metas = await this.reserveMetas(addresses);
    let failedReserves = 0;
    let unpricedReserves = 0;

    // Only unhealthy users get the expensive per-reserve scan. A single reserve
    // that reverts (deprecated feed, odd token) drops out loudly; every reserve
    // failing means the reads are broken and we must not report "no opportunity".
    const active: Address[] = [];
    for (const address of addresses) {
      const metaRead = metas.get(address);
      if (metaRead === undefined || !metaRead.ok) {
        failedReserves += 1;
        log.warn(
          `reserve ${address} unreadable for ${user}, excluded from this position: ${
            metaRead === undefined ? 'no configuration answer' : metaRead.reason
          }`,
        );
        continue;
      }
      const meta = metaRead.meta;
      if (meta.liquidationThresholdBps === 0) {
        const key = address.toLowerCase();
        if (!this.deadLogged.has(key)) {
          this.deadLogged.add(key);
          log.debug(
            `reserve ${meta.symbol} has a zero liquidation threshold: it can never be liquidated, skipped`,
          );
        }
        continue;
      }
      // A reserve with no price is unreadable, not worthless: it is excluded
      // and counted, and if every reserve is that, the scan throws below instead
      // of reporting a healthy position.
      if (!pricesUsd.has(address)) {
        failedReserves += 1;
        unpricedReserves += 1;
        log.warn(`no oracle price for reserve ${address} for ${user}, excluded from this position`);
        continue;
      }
      active.push(address);
    }

    // A stale (failed) or zero oracle price makes the whole account unreadable
    // for this block. Pricing it from the other reserves would use a partial
    // position the protocol does not agree with, so skip the account instead.
    if (unpricedReserves > 0 && active.length > 0) {
      log.warn(
        `oracle price unavailable for ${unpricedReserves} reserve(s) for ${user}; skipping this account for block ${
          at === undefined ? 'latest' : at.toString()
        }`,
      );
      return undefined;
    }

    const positionReads = await this.reservePositions(active, user, at);
    const positions: {
      asset: Asset;
      meta: ReserveMeta;
      price: number;
      debt: bigint;
      collateral: bigint;
      usageAsCollateral: boolean;
      debtUsd: number;
      collateralUsd: number;
    }[] = [];
    for (const address of active) {
      const metaRead = metas.get(address);
      const priced = pricesUsd.get(address);
      const positionRead = positionReads.get(address);
      if (metaRead === undefined || !metaRead.ok || priced === undefined) continue;
      if (positionRead === undefined || !positionRead.ok) {
        failedReserves += 1;
        log.warn(
          `reserve ${address} unreadable for ${user}, excluded from this position: ${
            positionRead === undefined ? 'no position answer' : positionRead.reason
          }`,
        );
        continue;
      }
      const meta = metaRead.meta;
      const price = Number(priced) / BASE_UNIT;
      const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = positionRead.data;
      const debt = stableDebt + variableDebt;
      positions.push({
        asset: { symbol: meta.symbol, address },
        meta,
        price,
        debt,
        collateral: aToken,
        usageAsCollateral,
        debtUsd: toUsd(debt, meta.decimals, price),
        collateralUsd: toUsd(aToken, meta.decimals, price),
      });
    }

    if (positions.length === 0 && failedReserves > 0) {
      throw new Error(
        `all ${addresses.length} reserves failed to read for ${user}; refusing to report a healthy position`,
      );
    }

    const debtSides = positions.filter((p) => p.debt > 0n).sort((a, b) => b.debtUsd - a.debtUsd);
    // m321 (Chenzo, 2026-12-23): frozen reserves stay out. A frozen collateral
    // cannot be seized reliably, so only active, unfrozen collateral is ranked.
    const collateralSides = positions
      .filter((p) => p.collateral > 0n && p.usageAsCollateral && p.meta.isActive && !p.meta.isFrozen)
      .sort((a, b) => b.collateralUsd - a.collateralUsd);

    if (debtSides.length === 0 || collateralSides.length === 0) return undefined;

    const { gasUsd, ethUsd } = await this.gasPrice(fresh);
    const chainId = this.cfg.chainId ?? 1;
    const l1Payload = representativePayload({
      to: this.cfg.flashLiquidator ?? this.cfg.poolAddress,
      data: encodeFunctionData({
        abi: poolAbi,
        functionName: 'liquidationCall',
        args: [zeroAddress, zeroAddress, user, 1n << 64n, false],
      }),
      gas: this.cfg.gasLimit,
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      chainId,
    });
    const l1FeeUsd = (await readL1FeeUsd(this.client, l1Payload, ethUsd, chainId)).usd;
    const slippageBps = this.cfg.slippageBps;

    // Every debt/collateral pair the position offers is priced and the most
    // profitable wins. Taking the largest debt and the largest collateral
    // independently can miss the pair whose bonus pays more.
    // Every direction the position offers, priced by net after costs. Ranked at
    // the end rather than tracked as a running maximum, so the ranking rule is
    // one named function (`rankDirections`) instead of a comparison buried in a
    // double loop.
    const candidates: {
      key: string;
      netUsd: number;
      bonusBps: number;
      value: Omit<Opportunity, 'walletBalance' | 'affordable'>;
    }[] = [];
    for (const debtSide of debtSides) {
      for (const collateralSide of collateralSides) {
        if (debtSide.asset.address === collateralSide.asset.address) continue;

        // The contract refuses an unlisted path after the loan is live. A pair
        // with no allowed exit is skipped here, once, with the reason. The
        // deeper weETH/WETH path is never returned by `resolve`, so it needs the
        // allowlisted 0.01% path and the per-account selector to be used at all.
        const basePath = this.pathAllowlist?.resolve(collateralSide.asset.address, debtSide.asset.address);
        if (this.pathAllowlist !== undefined && basePath === undefined) {
          const key = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
          if (!this.noPathLogged.has(key)) {
            this.noPathLogged.add(key);
            log.info(
              `no allowed swap path ${key}: the contract would revert PathNotAllowed, so this pair is skipped`,
            );
          }
          continue;
        }

        const protocolMax = maxLiquidatableDebt({
          healthFactor: account.healthFactor,
          reserveDebt: debtSide.debt,
          reserveDebtUsd: debtSide.debtUsd,
          reserveCollateralUsd: collateralSide.collateralUsd,
          totalDebtUsd: account.debtUsd,
          closeFactorBps: this.cfg.closeFactorBps,
        });
        const initialDebtToCover = this.capDebt(protocolMax, debtSide);
        if (initialDebtToCover === 0n) continue;
        let measuredProtocolFeeBps: number;
        try {
          measuredProtocolFeeBps = await this.liquidationProtocolFeeBps(debtSide.asset.address);
        } catch (err) {
          const pair = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
          if (!this.protocolFeeLogged.has(pair)) {
            this.protocolFeeLogged.add(pair);
            log.warn(`${pair} skipped: cannot read the Aave liquidation protocol fee (${short(err)}); refusing to assume zero`);
          }
          continue;
        }
        const bonus = netLiquidationBonus({
          liquidationBonusBps: 10_000 + Math.max(0, collateralSide.meta.liquidationBonusBps - 10_000),
          protocolFeeBps: measuredProtocolFeeBps,
        });
        const grossBonusBps = bonus.grossBonusBps;
        const bonusBps = bonus.netBonusBps;

        // The ticket is evidence, not a ceiling. It says this asset's exit was
        // measured safe at that size, so an asset without one is refused. The
        // size comes from `sizeTrade`: the smallest of the measured exit depth,
        // the hard cap, what the lender can fill and what Aave lets this position
        // repay. The floor enters as a rate, so a larger trade clears it more
        // easily, not less.
        const ticket = ticketFor(collateralSide.asset.symbol, this.tickets);
        if (!ticket.ok) {
          if (!this.noTicketLogged.has(collateralSide.asset.symbol)) {
            this.noTicketLogged.add(collateralSide.asset.symbol);
            log.info(`${ticket.reason}: ${collateralSide.asset.symbol} is never priced or sent`);
          }
          continue;
        }

        // The live flash fee, before anything is sized: a fee above the policy
        // stop is a refusal, not a smaller trade, and it must be said once.
        const measuredFlashFeeBps = await this.flashFeeBps(fresh);
        if (measuredFlashFeeBps > this.maxFlashFeeBps) {
          const id = `flash-fee:${debtSide.asset.symbol}`;
          if (!this.flashFeeLogged.has(id)) {
            this.flashFeeLogged.add(id);
            log.info(
              `refusing ${collateralSide.asset.symbol}->${debtSide.asset.symbol}: the Balancer flash fee is ${measuredFlashFeeBps} bps, above the ${this.maxFlashFeeBps} bps policy stop`,
            );
          }
          continue;
        }
        const sources = this.sourcesWith(measuredFlashFeeBps);
        const initialDebtUsd = toUsd(initialDebtToCover, debtSide.meta.decimals, debtSide.price);
        const quotes = await Promise.all(
          sources.map(async (source) => ({
            source,
            capacityUsd: await this.lenderCapacityUsd(source, debtSide),
          })),
        );
        const loan = chooseLoanSource({ amountUsd: initialDebtUsd, quotes });
        // The chosen lender's own live capacity caps the size. When no lender
        // fills the protocol maximum, the largest live capacity is the ceiling
        // the sizer can still cut down to.
        const lenderUsd = loan.ok
          ? loan.candidate.capacityUsd
          : Math.max(0, ...quotes.map((quote) => quote.capacityUsd));
        // The fee of the lender the keeper would use. Before a lender is chosen
        // (a size no vault can fill) the cheapest supported fee is the honest
        // number: it is what the trade would pay if it could be filled at all.
        const cheapestSupported = sources
          .filter((source) => source.contractSupport)
          .map((source) => source.feeBps);
        const flashFeeBps = loan.ok
          ? loan.candidate.source.feeBps
          : Math.min(...(cheapestSupported.length > 0 ? cheapestSupported : [0]));
        if (!this.loanLogged.has(debtSide.asset.symbol)) {
          this.loanLogged.add(debtSide.asset.symbol);
          log.info(describeLoanChoice(loan, initialDebtUsd));
        }

        const hardCapUsd = Math.min(this.maxDebtToCoverUsd ?? Infinity, this.autoMaxTradeUsd);
        // The ticket is a floor on confidence, and a size the operator's own cap
        // or the lender cannot reach is a smaller trade, not a less safe one: a
        // slice below the ticket is still inside the measurement, so the floor
        // moves with those two ceilings. Loose-profit rule (Chenzo, 2027-01-02):
        // a pool thinner than the measured ticket is taken whenever its net
        // after gas and swap cost is above zero.
        const ticketFloorUsd = Math.min(ticket.usd, hardCapUsd);

        // Price one path for this account. Both the allowlisted 0.01% pool and
        // the deeper 0.05% pool go through the same sizing, cost and floor math,
        // so the per-account selector compares two nets computed the same way.
        const pricePath = async (
          path: AllowedPath | undefined,
        ): Promise<{ key: string; netUsd: number; bonusBps: number; value: Omit<Opportunity, 'walletBalance' | 'affordable'> } | undefined> => {
          let debtToCover = initialDebtToCover;
          let debtToCoverUsd = initialDebtUsd;
          // With no allowlist there is no route to measure, so the ticket is the
          // whole ceiling: pass a depth whose allowed share is the ticket, so an
          // unmeasured route is never sized past the number that was measured.
          const route =
            path === undefined
              ? { usd: (ticket.usd * 10_000) / this.depthShareBps, feeBps: 0 }
              : await this.exitDepthUsd(path, debtSide);
          if (path === undefined) {
            const pair = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
            if (!this.noRouteLogged.has(pair)) {
              this.noRouteLogged.add(pair);
              log.debug(`no allowed route to measure depth on for ${pair}: sizing to the measured ticket`);
            }
          }

          // The depth ceiling is the share of the exit side, but never below the
          // size the fork quote already proved: a pool still at least as deep as
          // the ticket cannot be harmed by taking the ticket, and cbETH's measured
          // 10,000 sits at 51% of a 19,445 pool, so half of it would be a smaller
          // trade than the one that was measured. A pool thinner than the ticket
          // keeps its shrunken ceiling and is taken while its net is above zero.
          const depthCeilingUsd = Math.max(
            (route.usd * this.depthShareBps) / 10_000,
            route.usd >= ticket.usd ? ticket.usd : 0,
          );
          const loanCapUsd = Number.isFinite(lenderUsd) ? lenderUsd : hardCapUsd;
          // Depth-capped slicing (m341): the pool slice is capped in collateral
          // units, converted to debt USD with the oracle price and the bonus.
          const sliceCapUsd = sliceCapDebtUsd({
            symbol: collateralSide.asset.symbol,
            collateralPriceUsd: collateralSide.price,
            bonusBps: grossBonusBps,
            caps: this.sliceCaps,
          });
          const plannedUsd = Math.min(initialDebtUsd, depthCeilingUsd, sliceCapUsd, hardCapUsd, loanCapUsd);
          const impactBps = excessDepthImpactBps({
            tradeUsd: plannedUsd,
            depthUsd: route.usd,
            shareBps: this.depthShareBps,
          });
          const sized = sizeTrade({
            limits: {
              protocolMaxUsd: initialDebtUsd,
              ticketUsd: ticketFloorUsd,
              depthUsd: depthCeilingUsd,
              // Already scaled above, so the sizer must not scale it twice.
              depthShareBps: 10_000,
              sliceCapUsd,
              hardCapUsd,
              // An unreadable capacity is not a ceiling: the contract's flash loan
              // fails at simulation, before a signature, so let the hard cap
              // decide and keep the refusal about a number that was measured.
              lenderUsd: Number.isFinite(lenderUsd) ? lenderUsd : hardCapUsd,
            },
            costs: {
              bonusBps,
              poolFeeBps: route.feeBps,
              flashFeeBps,
              slippageBps,
              impactBps,
              floorBps: this.minProfitBps,
              gasUsd,
              l1FeeUsd,
              minProfitOverGasUsd: this.minProfitOverGasUsd,
            },
          });
          if (!sized.ok) {
            const id = `refuse:${collateralSide.asset.symbol}:${sized.binding}`;
            if (!this.sizeLogged.has(id)) {
              this.sizeLogged.add(id);
              log.info(sizeRefusalLine(collateralSide.asset.symbol, sized) ?? sized.reason);
            }
            return undefined;
          }

          if (sized.debtUsd < debtToCoverUsd) {
            const units = this.debtForUsd(debtSide, sized.debtUsd);
            debtToCover = units < debtToCover ? units : debtToCover;
            if (debtToCover === 0n) return undefined;
            debtToCoverUsd = toUsd(debtToCover, debtSide.meta.decimals, debtSide.price);
          }

          // One line per asset and limit: which number decided the size, and what
          // the two measured numbers behind it were.
          const sizeLine = `size:${collateralSide.asset.symbol}:${sized.binding}`;
          if (!this.sizeLogged.has(sizeLine)) {
            this.sizeLogged.add(sizeLine);
            log.info(
              `sized ${collateralSide.asset.symbol}->${debtSide.asset.symbol} at $${Math.round(debtToCoverUsd)}: ` +
                `binds on ${sized.binding} (depth $${Math.round(route.usd)}, ` +
                `slice cap $${Math.round(sliceCapUsd)}, hard cap $${Math.round(hardCapUsd)}, lender $${Math.round(lenderUsd)})`,
            );
          }

          const grossBonusUsd = (debtToCoverUsd * grossBonusBps) / 10_000;
          const slippageUsd = (debtToCoverUsd * slippageBps) / 10_000;
          const gasCostUsd = gasUsd + l1FeeUsd;
          const netUsd = (debtToCoverUsd * sized.marginBps) / 10_000 - gasCostUsd;
          // The zero line after the token-unit rounding above: a trade with net
          // zero or below after gas and swap cost is never returned.
          const netFloor = profitFloorVerdict({
            netUsd,
            gasCostUsd,
            minProfitOverGasUsd: this.minProfitOverGasUsd,
          });
          if (!netFloor.ok) {
            const id = `refuse:${collateralSide.asset.symbol}:profit-floor`;
            if (!this.sizeLogged.has(id)) {
              this.sizeLogged.add(id);
              log.info(`${collateralSide.asset.symbol}->${debtSide.asset.symbol} skipped: ${netFloor.reason}`);
            }
            return undefined;
          }

          // Aave seizes at most the collateral that is actually there. A pair that
          // needs more would be capped on chain and pay less than it was priced at,
          // so the swap could not return the loan. Said once per pair, not dropped
          // in silence: a liquidatable position that yields nothing needs a reason.
          const fit = seizeFitsCollateral({
            debtUsd: debtToCoverUsd,
            bonusBps: grossBonusBps,
            collateralUsd: collateralSide.collateralUsd,
          });
          if (!fit.ok) {
            const pair = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
            if (!this.noFitLogged.has(pair)) {
              this.noFitLogged.add(pair);
              log.info(`${pair} skipped: ${fit.reason}; Aave caps the seize, so the swap could not repay`);
            }
            return undefined;
          }

          // Aave V3.3+ dust guard: a partial close must leave both remaining
          // reserve debt and remaining reserve collateral >= 1000e8 base units.
          // The gross seized amount includes the protocol fee, as Aave compares it.
          const base8 = (usd: number, floor: boolean): bigint => {
            const scaled = usd * BASE_UNIT;
            const safe = Number.isFinite(scaled) && scaled >= 0 ? scaled : 0;
            return BigInt(floor ? Math.floor(safe) : Math.round(safe));
          };
          const collateralRemovedUsd = (debtToCoverUsd * (10_000 + grossBonusBps)) / 10_000;
          const dust = dustRuleRefusal({
            debtBeforeUsd8: base8(debtSide.debtUsd, true),
            debtCoveredUsd8: base8(debtToCoverUsd, true),
            collateralBeforeUsd8: base8(collateralSide.collateralUsd, true),
            collateralRemovedUsd8: base8(collateralRemovedUsd, false),
          });
          if (!dust.ok) {
            const pair = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
            if (!this.dustLogged.has(pair)) {
              this.dustLogged.add(pair);
              log.info(`${pair} skipped: dust_leftover: ${dust.reason}`);
            }
            return undefined;
          }

          return {
            key: directionKey(debtSide.asset.address, collateralSide.asset.address),
            netUsd,
            bonusBps,
            value: {
              user,
              healthFactor: account.healthFactor,
              debtAsset: debtSide.asset,
              collateralAsset: collateralSide.asset,
              debtToCover,
              debtToCoverUsd,
              bonusBps,
              grossBonusUsd,
              gasUsd,
              ethUsd,
              l1FeeUsd,
              slippageUsd,
              netUsd,
              binding: sized.binding,
              depthUsd: route.usd,
              // The ceiling the sizer actually applied, not the raw share: a pool
              // just above the ticket sizes at the ticket, and the attempt guard
              // must read the same number or it refuses the sizer's own output.
              depthLimitUsd: depthCeilingUsd,
              ticketUsd: ticket.usd,
              hardCapUsd,
              loanSource: loan.ok ? loan.candidate.source.name : 'none',
              flashFeeBps,
              swapFeeBps: route.feeBps,
              loanLine: describeLoanChoice(loan, debtToCoverUsd),
              ...(path === undefined ? {} : { swapPath: path }),
            },
          };
        };

        let chosen = await pricePath(basePath);
        if (
          this.weethDeeperPool &&
          basePath?.label === WEETH_ALLOWED_POOL_LABEL &&
          this.pathAllowlist !== undefined &&
          chosen !== undefined
        ) {
          const deeperPath = this.pathAllowlist.resolveDeeper(
            collateralSide.asset.address,
            debtSide.asset.address,
          );
          if (deeperPath !== undefined) {
            const deeper = await pricePath(deeperPath);
            if (deeper !== undefined) {
              const choice = this.pathAllowlist.chooseForAccount({
                account: user,
                tokenIn: collateralSide.asset.address,
                tokenOut: debtSide.asset.address,
                allowlistedNetUsd: chosen.netUsd,
                deeperNetUsd: deeper.netUsd,
                floorUsd: requiredNetProfitUsd(gasUsd + l1FeeUsd, this.minProfitOverGasUsd),
              });
              if (choice.refusedDeeper !== undefined) {
                const key = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}:deeper-refused`;
                if (!this.deeperRefusedLogged.has(key)) {
                  this.deeperRefusedLogged.add(key);
                  log.info(choice.refusedDeeper);
                }
              }
              if (choice.choice === '0.05%' && choice.path?.label === WEETH_DEEPER_POOL_LABEL) {
                chosen = deeper;
              }
            }
          }
        }
        if (chosen === undefined) continue;
        candidates.push(chosen);
      }
    }

    const allowed = rankDirections(this.directionSource?.() ?? emptyBook(), candidates);
    const best = rankByBonus(allowed)[0]?.value;
    if (best === undefined) return undefined;

    const walletBalance =
      this.walletAddress === undefined
        ? 0n
        : await this.client.readContract({
            address: best.debtAsset.address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [this.walletAddress],
          });

    return { ...best, walletBalance, affordable: walletBalance >= best.debtToCover };
  }
}
