import { formatUnits, type Address } from 'viem';
import { dataProviderAbi, erc20Abi, oracleAbi, poolAbi } from './abi.js';
import { emptyBook, directionKey, rankDirections, type DirectionBook } from './direction.js';
import type { PathAllowlist } from './flash.js';
import { maxLiquidatableDebt } from './liquidation-math.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';
import { log } from './logger.js';

/** Aave prices in the pool base currency: USD with 8 decimals. */
const BASE_UNIT = 1e8;
/** Log positions this close to liquidation so drift is visible before it triggers. */
const HF_LOG_THRESHOLD = 1.05;

/**
 * Whether a liquidation with this bonus can clear the contract's profit floor.
 *
 * The live contract is v2, where the floor is net profit as a share of the debt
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
      `Set PROFIT_FLOOR_BPS=${contractBps} (or delete it, the default is ${contractBps}) and restart.`
    );
  }
  return (
    `the keeper's floor is ${keeperBps} bps but the contract enforces ${contractBps} bps: ` +
    `this keeper would skip trades the contract accepts. Set PROFIT_FLOOR_BPS=${contractBps} and restart, ` +
    'or raise the contract floor with setMinProfitBps from the owner wallet and set it here too.'
  );
}

export interface Asset {
  symbol: string;
  address: Address;
}

export interface AccountData {
  healthFactor: number;
  debtUsd: number;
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
  slippageUsd: number;
  netUsd: number;
  walletBalance: bigint;
  affordable: boolean;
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
 * The last check before a route is built.
 *
 * `assess` already sizes every trade to its ticket, so an attempt above one means
 * something was sized elsewhere: a replay, a hand-built payload, or a bug. It
 * throws with the asset and both numbers rather than letting the swap pay the
 * slippage that turns a 750 bps bonus into a loss.
 */
export function refuseAboveTicket(symbol: string, seizeUsd: number): void {
  const ticket = ticketFor(symbol);
  if (!ticket.ok) return;
  if (seizeUsd > ticket.usd) {
    throw new Error(
      `${symbol} ticket is $${ticket.usd}, this attempt seizes $${Math.round(seizeUsd)}: ` +
        'refusing before any route is built',
    );
  }
}

/**
 * Reads pool state and turns it into liquidation opportunities with a profit
 * estimate. Prices come from the Aave oracle, so they are the same numbers the
 * protocol uses to decide whether a position is unhealthy.
 */
export class MarketReader {
  private readonly client: KeeperClient;
  private readonly cfg: Config;
  private readonly walletAddress?: Address;
  private readonly meta = new Map<Address, { at: number; value: ReserveMeta }>();
  private readonly prices = new Map<Address, { at: number; value: number }>();
  private reserveList?: { at: number; value: Address[] };
  private gas?: { at: number; priceWei: bigint; gasUsd: number };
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
  /** Assets clamped to their ticket, so the slice is said once, not every loop. */
  private readonly ticketClamped = new Set<string>();
  /** Assets already reported as dead, so the log says it once and not per tick. */
  private readonly deadLogged = new Set<string>();
  /** Debt/collateral pairs already reported as having no allowed path. */
  private readonly noPathLogged = new Set<string>();

  /**
   * The ticket table this reader sizes with. The production default is the
   * measured one; it is a field, not a constant read at the call site, so a test
   * can size a made-up asset without editing the table the keeper runs on.
   */
  private readonly tickets: Record<string, number>;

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
  ) {
    this.client = client;
    this.cfg = cfg;
    this.walletAddress = walletAddress;
    this.maxDebtToCoverUsd = maxDebtToCoverUsd;
    this.tickets = tickets;
  }

  /**
   * Sets the contract's profit floor, read from the chain by the keeper.
   * A floor a pair cannot clear is refused in `assess`, because the contract
   * would revert it — the difference between a skip and three failed sends.
   */
  setProfitFloor(bps: number): void {
    if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) {
      throw new Error(`the contract's profit floor must be 0..10000 bps, got ${String(bps)}`);
    }
    this.minProfitBps = Math.floor(bps);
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
    for (const asset of list) {
      const meta = await this.reserveMeta(asset).catch((err: unknown) => {
        log.debug(
          `reserve ${asset} configuration unreadable, left out of the inventory: ${
            err instanceof Error ? err.message.split('\n')[0] : String(err)
          }`,
        );
        return undefined;
      });
      if (meta === undefined) continue;
      if (meta.liquidationThresholdBps === 0) dead.push(asset);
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

  async accountData(user: Address): Promise<AccountData> {
    const [collateralBase, debtBase, , , , healthFactor] = await this.client.readContract({
      address: this.cfg.poolAddress,
      abi: poolAbi,
      functionName: 'getUserAccountData',
      args: [user],
    });

    void collateralBase;
    return {
      debtUsd: Number(debtBase) / BASE_UNIT,
      healthFactor: Number(healthFactor) / 1e18,
    };
  }

  async priceUsd(asset: Address): Promise<number> {
    const hit = this.prices.get(asset);
    if (hit !== undefined && Date.now() - hit.at < 30_000) return hit.value;

    const raw = await this.client.readContract({
      address: this.cfg.oracle,
      abi: oracleAbi,
      functionName: 'getAssetPrice',
      args: [asset],
    });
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

  async gasPrice(): Promise<{ priceWei: bigint; gasUsd: number; gwei: number }> {
    if (this.gas !== undefined && Date.now() - this.gas.at < 15_000) {
      return {
        priceWei: this.gas.priceWei,
        gasUsd: this.gas.gasUsd,
        gwei: Number(this.gas.priceWei) / 1e9,
      };
    }

    const priceWei = await this.client.getGasPrice();
    const ethUsd = await this.priceUsd(this.cfg.weth);
    const gasUsd = (Number(this.cfg.gasLimit) * Number(priceWei) * ethUsd) / 1e18;

    this.gas = { at: Date.now(), priceWei, gasUsd };
    return { priceWei, gasUsd, gwei: Number(priceWei) / 1e9 };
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
      this.client
        .readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' })
        // strict: display label only; pricing reads the reserve configuration
        .catch(() => asset.slice(0, 6)),
    ]);

    const value: ReserveMeta = {
      symbol,
      decimals: Number(config[0]),
      liquidationBonusBps: Number(config[3]),
      liquidationThresholdBps: Number(config[2]),
    };
    this.meta.set(asset, { at: Date.now(), value });
    return value;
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
  async assess(user: Address, known?: AccountData, allowHealthy = false): Promise<Opportunity | undefined> {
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
    let failedReserves = 0;

    // Only unhealthy users get the expensive per-reserve scan. A single reserve
    // that reverts (deprecated feed, odd token) drops out loudly; every reserve
    // failing means the reads are broken and we must not report "no opportunity".
    const positions = (
      await Promise.all(
        addresses.map(async (address) => {
          try {
            // The configuration comes first: a reserve no one can liquidate is
            // not worth a price read or a position read at all.
            const meta = await this.reserveMeta(address);
            if (meta.liquidationThresholdBps === 0) {
              const key = address.toLowerCase();
              if (!this.deadLogged.has(key)) {
                this.deadLogged.add(key);
                log.debug(
                  `reserve ${meta.symbol} has a zero liquidation threshold: it can never be liquidated, skipped`,
                );
              }
              return undefined;
            }
            const [price, data] = await Promise.all([
              this.priceUsd(address),
              this.client.readContract({
                address: this.cfg.dataProvider,
                abi: dataProviderAbi,
                functionName: 'getUserReserveData',
                args: [address, user],
              }),
            ]);
            const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = data;
            const debt = stableDebt + variableDebt;
            return {
              asset: { symbol: meta.symbol, address },
              meta,
              price,
              debt,
              collateral: aToken,
              usageAsCollateral,
              debtUsd: toUsd(debt, meta.decimals, price),
              collateralUsd: toUsd(aToken, meta.decimals, price),
            };
          } catch (err) {
            failedReserves += 1;
            log.warn(
              `reserve ${address} unreadable for ${user}, excluded from this position: ${
                err instanceof Error ? err.message.split('\n')[0] : String(err)
              }`,
            );
            return undefined;
          }
        }),
      )
    ).filter((p) => p !== undefined);

    if (positions.length === 0 && failedReserves > 0) {
      throw new Error(
        `all ${addresses.length} reserves failed to read for ${user}; refusing to report a healthy position`,
      );
    }

    const debtSides = positions.filter((p) => p.debt > 0n).sort((a, b) => b.debtUsd - a.debtUsd);
    const collateralSides = positions
      .filter((p) => p.collateral > 0n && p.usageAsCollateral)
      .sort((a, b) => b.collateralUsd - a.collateralUsd);

    if (debtSides.length === 0 || collateralSides.length === 0) return undefined;

    const { gasUsd } = await this.gasPrice();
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
      value: Omit<Opportunity, 'walletBalance' | 'affordable'>;
    }[] = [];
    for (const debtSide of debtSides) {
      for (const collateralSide of collateralSides) {
        if (debtSide.asset.address === collateralSide.asset.address) continue;

        // The contract refuses an unlisted path after the loan is live. A pair
        // with no allowed exit is skipped here, once, with the reason.
        if (this.pathAllowlist !== undefined) {
          const hit = this.pathAllowlist.resolve(collateralSide.asset.address, debtSide.asset.address);
          if (hit === undefined) {
            const key = `${collateralSide.asset.symbol}->${debtSide.asset.symbol}`;
            if (!this.noPathLogged.has(key)) {
              this.noPathLogged.add(key);
              log.info(
                `no allowed swap path ${key}: the contract would revert PathNotAllowed, so this pair is skipped`,
              );
            }
            continue;
          }
        }

        const protocolMax = maxLiquidatableDebt({
          healthFactor: account.healthFactor,
          reserveDebt: debtSide.debt,
          reserveDebtUsd: debtSide.debtUsd,
          reserveCollateralUsd: collateralSide.collateralUsd,
          totalDebtUsd: account.debtUsd,
          closeFactorBps: this.cfg.closeFactorBps,
        });
        let debtToCover = this.capDebt(protocolMax, debtSide);
        if (debtToCover === 0n) continue;

        let debtToCoverUsd = toUsd(debtToCover, debtSide.meta.decimals, debtSide.price);
        const bonusBps = Math.max(0, collateralSide.meta.liquidationBonusBps - 10_000);

        // The ticket is what the exit pool was measured to absorb, so a trade
        // above it pays more slippage than the bonus. The keeper takes the slice
        // the pool can pay for instead of skipping a real position, and says so
        // once per asset so the number is visible in the log.
        const ticket = ticketFor(collateralSide.asset.symbol, this.tickets);
        if (!ticket.ok) {
          if (!this.noTicketLogged.has(collateralSide.asset.symbol)) {
            this.noTicketLogged.add(collateralSide.asset.symbol);
            log.info(`${ticket.reason}: ${collateralSide.asset.symbol} is never priced or sent`);
          }
          continue;
        }
        const maxDebtUsd = (ticket.usd * 10_000) / (10_000 + bonusBps);
        if (debtToCoverUsd > maxDebtUsd) {
          const clamped = this.debtForUsd(debtSide, maxDebtUsd);
          debtToCover = clamped < debtToCover ? clamped : debtToCover;
          if (debtToCover === 0n) continue;
          debtToCoverUsd = toUsd(debtToCover, debtSide.meta.decimals, debtSide.price);
          if (!this.ticketClamped.has(collateralSide.asset.symbol)) {
            this.ticketClamped.add(collateralSide.asset.symbol);
            log.debug(
              `clamped to the ${collateralSide.asset.symbol} ticket of $${ticket.usd}: ` +
                `seizing $${Math.round(debtToCoverUsd)} of debt at a ${bonusBps} bps bonus`,
            );
          }
        }

        // The contract reverts this pair by construction when the bonus cannot
        // clear its floor. Refusing it here is the difference between a skip and
        // three failed attempts followed by a halt.
        if (this.minProfitBps > 0) {
          const floor = clearsProfitFloor(bonusBps, this.minProfitBps, slippageBps);
          if (!floor.ok) {
            log.debug(
              `skipping ${debtSide.asset.symbol}->${collateralSide.asset.symbol} for ${user}: ` +
                `${bonusBps} bps bonus cannot clear the contract's ${this.minProfitBps} bps floor ` +
                `after a ${slippageBps} bps route cost (margin ${floor.marginBps} bps)`,
            );
            continue;
          }
        }

        const grossBonusUsd = (debtToCoverUsd * bonusBps) / 10_000;
        const slippageUsd = (debtToCoverUsd * slippageBps) / 10_000;
        const netUsd = grossBonusUsd - gasUsd - slippageUsd;

        // Aave seizes at most the collateral that is actually there. A pair that
        // needs more would be capped on chain and pay less than it was priced at.
        const seizeUsd = (debtToCoverUsd * (10_000 + bonusBps)) / 10_000;
        if (seizeUsd > collateralSide.collateralUsd * 1.001) continue;

        candidates.push({
          key: directionKey(debtSide.asset.address, collateralSide.asset.address),
          netUsd,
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
            slippageUsd,
            netUsd,
          },
        });
      }
    }

    const best = rankDirections(this.directionSource?.() ?? emptyBook(), candidates)[0]?.value;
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
