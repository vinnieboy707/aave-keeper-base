import { formatUnits, type Address } from 'viem';
import { dataProviderAbi, erc20Abi, oracleAbi, poolAbi } from './abi.js';
import { emptyBook, directionKey, rankDirections, type DirectionBook } from './direction.js';
import { maxLiquidatableDebt } from './liquidation-math.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';
import { log } from './logger.js';

/** Aave prices in the pool base currency: USD with 8 decimals. */
const BASE_UNIT = 1e8;
/** Log positions this close to liquidation so drift is visible before it triggers. */
const HF_LOG_THRESHOLD = 1.05;

/**
 * Whether a liquidation with this bonus can clear a contract-side profit floor.
 *
 * `FlashLiquidator._profitFloor` demands a percentage of the *seized
 * collateral's* oracle value, while a liquidation bonus is a percentage of the
 * *debt*: repaying one unit of debt seizes `1 + bonus` of collateral, and the swap
 * can return at most that seized value. So the trade can succeed only when
 * `(1 + bonus) x (1 - floor) > 1`.
 *
 * At a 5% bonus and a 5% floor the product is 0.9975: the liquidation reverts at
 * any slippage, including none. That is 58% of Base's liquidation events, so a
 * keeper that does not know the floor spends three failed attempts learning it
 * — and, on the pre-signed path, gas.
 *
 * Integer arithmetic: bps are exact, so there is no float tolerance to pick.
 */
export function clearsProfitFloor(
  bonusBps: number,
  minProfitBps: number,
): { ok: boolean; marginBps: number } {
  const bonus = Math.max(0, Math.floor(bonusBps));
  const floor = Math.min(10_000, Math.max(0, Math.floor(minProfitBps)));
  const numerator = (10_000 + bonus) * (10_000 - floor) - 100_000_000;
  // Equality clears: the contract requires the swap to return *at least*
  // `owed + floor`, so a trade that lands exactly on the floor is permitted.
  return { ok: numerator >= 0, marginBps: Math.round(numerator / 10_000) };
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
}

function toUsd(amount: bigint, decimals: number, priceUsd: number): number {
  return Number(formatUnits(amount, decimals)) * priceUsd;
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
  /** The contract's profit floor in bps of seized value; 0 means no floor. */
  private minProfitBps = 0;
  /**
   * The learned direction record, read at pricing time. A source rather than the
   * book itself because the keeper replaces the book as it learns.
   */
  private directionSource?: () => DirectionBook;
  /** The block the last fee read was priced against, when one has been read. */
  private lastHeadBlock?: bigint;

  /**
   * `maxDebtToCoverUsd` is the policy's per-trade cap. Pass it and every
   * opportunity is sized to the slice the keeper is allowed to take; leave it
   * out (analytics, replay) and the protocol maximum is reported instead.
   */
  constructor(client: KeeperClient, cfg: Config, walletAddress?: Address, maxDebtToCoverUsd?: number) {
    this.client = client;
    this.cfg = cfg;
    this.walletAddress = walletAddress;
    this.maxDebtToCoverUsd = maxDebtToCoverUsd;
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
            const [meta, price, data] = await Promise.all([
              this.reserveMeta(address),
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

        const protocolMax = maxLiquidatableDebt({
          healthFactor: account.healthFactor,
          reserveDebt: debtSide.debt,
          reserveDebtUsd: debtSide.debtUsd,
          reserveCollateralUsd: collateralSide.collateralUsd,
          totalDebtUsd: account.debtUsd,
          closeFactorBps: this.cfg.closeFactorBps,
        });
        const debtToCover = this.capDebt(protocolMax, debtSide);
        if (debtToCover === 0n) continue;

        const debtToCoverUsd = toUsd(debtToCover, debtSide.meta.decimals, debtSide.price);
        const bonusBps = Math.max(0, collateralSide.meta.liquidationBonusBps - 10_000);

        // The contract reverts this pair by construction when the bonus cannot
        // clear its floor. Refusing it here is the difference between a skip and
        // three failed attempts followed by a halt.
        if (this.minProfitBps > 0) {
          const floor = clearsProfitFloor(bonusBps, this.minProfitBps);
          if (!floor.ok) {
            log.debug(
              `skipping ${debtSide.asset.symbol}->${collateralSide.asset.symbol} for ${user}: ` +
                `${bonusBps} bps bonus cannot clear the contract's ${this.minProfitBps} bps floor ` +
                `(margin ${floor.marginBps} bps)`,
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
