// PURPOSE: Keeper — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * keeper — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import type { Address, Hex } from 'viem';
import {
  loadPredictionConfig,
  predictionScoresByAddress,
  predictFromWatch,
  tierForHealth,
} from './account-predictions.js';
import { dataProviderAbi, erc20Abi, flashLiquidatorAbi, oracleAbi, poolAbi, uniswapFactoryAbi } from './abi.js';
import {
  attemptOutcome,
  buildAttemptContext,
  writeAttempt,
  type AttemptContext,
  type FailedAttemptAudit,
} from './attempts.js';
import { act, fundingMode, sendAndCharge, type ActResult } from './execute.js';
import { BorrowerIndex } from './borrowers.js';
import { contestTip } from './competition.js';
import type { KeeperClient, KeeperWallet } from './chain.js';
import type { Config } from './config.js';
import { activeSwapPathLabels, PathAllowlist, sendSwapPathFor } from './flash.js';
import { readPoolLiquidity } from './pool-liquidity.js';
import {
  computeFeeBid,
  desiredTipWei,
  escalatedShareBps,
  gasUsd,
  gweiToWei,
  weiToGwei,
  type FeeBid,
} from './gas-bid.js';
import { bookedProfit, findPayout, payoutOutcome, verifyPayout } from './payout.js';
import { buildPayoutRow, writePayoutRow } from './payout-report.js';
import { requiredNetProfitUsd } from './profit-floor.js';
import { loadSanctions, sanctionsDigest } from './sanctions.js';
import {
  armedPathAllowed,
  armedStillValid,
  liquidateData,
  liquidateParams,
  minProfitUnits,
  signLiquidation,
  swapDeadline,
  type PreparedLiquidation,
} from './prepared.js';
import { guardedSubmit, keeperPreSendReads, preSendPreparedGuard, preSendPreflight, type PreSendInput } from './bundle-preflight.js';
import {
  BUNDLE_PAYMENT_GAS,
  BUNDLE_RELAYS,
  NonceBook,
  bundleBid,
  bundleBody,
  bundleCostWei,
  bundleEntryGate,
  bundleGas,
  bundleWindow,
  paymentTx,
  postBundleRelay,
  resolveFeeRecipient,
  submitBundle,
} from './bundle.js';
import { readL1FeeUsd } from './l1-fee.js';
import { landingVerdict } from './landing.js';
import {
  MarketReader,
  floorDisagreement,
  liveProfitFloorRefusal,
  rankByBonus,
  readLenderLiveBalance,
  refuseOversized,
  type AccountData,
  type AccountReadResult,
  type Opportunity,
} from './market.js';
import { lenderCapacityRefusal, lenderSourceFor } from './loan-source.js';
import { HotList, type HotFreshness } from './hot-list.js';
import {
  PathPlanCache,
  readChainPaths,
  readTokenSymbol,
  tokenSymbolBytes32Abi,
  unallowedRefusal,
} from './chain-paths.js';
import { loadPathCache, savePathCache, swapPathCacheFile } from './path-cache-file.js';
import { chainEntry } from './chains.js';
import { PriceWatch, type PriceMove, type PricePoint } from './oracle-feed.js';
import { EthUsdUnavailable } from './price-usd.js';
import { PUSH_FLOOR_MS, watchStatus } from './push-lane.js';
import {
  PRICE_ALERT_FILE,
  PriceFeed,
  PriceHook,
  WATCHLIST_FILE,
  buildDependencies,
  hookSendRefusal,
  loadAlertGuard,
  loadWatchlistFile,
  priceSourceAbi,
  readExposureBatch,
  readPriceSourcesBatched,
  saveAlertGuard,
  watchlistChainRefusal,
  type PriceSocket,
} from './price-hook.js';
import {
  appendAudit,
  evaluate,
  killSwitchEngaged,
  loadPolicy,
  loadState,
  policyDigest,
  recordFailure,
  recordRaceLoss,
  recordSend,
  recordSuccess,
  saveState,
} from './policy.js';
import { isOurFault } from './outcomes.js';
import {
  SHELF_LOOKBACK_BLOCKS,
  SHELF_PERCENTILE,
  SHELF_REFRESH_MS,
  ShelfBook,
  collectShelfFromHistory,
  shelfBidWei,
} from './tip-shelf.js';
import { alertChannelCount, alertConfigFromEnv, sendAlert, type AlertLevel } from './alerts.js';
import { brainHeartbeatFromEnv } from './brain-heartbeat.js';
import {
  buildKeeperMessage,
  createKeeperWebhook,
  missingWebhookWarning,
  notifyKeeper,
  webhookConfigFromEnv,
} from './webhook.js';
import {
  ExactHealthGuard,
  buildWatchlistWebhookEntries,
} from './health-exact.js';
import {
  CloseApproachGuard,
  closeApproachReadingFromRead,
  deliverCloseApproachAlerts,
} from './close-approach.js';
import { hubFromEnv, withHub } from './hub-loop.js';
import { createInstructionHandler, instructionPathsFromEnv } from './hub-instructions.js';
import { AUDIT_PATH } from './policy.js';
import { evaluateKeeperLiveSend, failureRecordFor } from './fire-guardrails.js';
import {
  RollPublisher,
  readAuditText,
  readRollData,
  type AttemptFeeLedgerInput,
  type RollSend,
  type RollTrade,
} from './roll.js';
import { writeAttemptFeeLedger, writeSendFeeLedger } from './fee-ledger.js';
import { emit, keeperVersion, LOOP_PROJECT } from './loop.js';
import { heartbeatPath, writeHeartbeat } from './heartbeat.js';
import { readSwapPause } from './swap-pause.js';
import { log, sleep, usd } from './logger.js';
import { mapLimit } from './limit.js';
import { WatchCheckWriter } from './watch-check.js';
import { DecisionThrottle } from './decisions.js';
import { authorizedLiquidation, checkCaps } from './caps.js';
import {
  directionKey,
  loadDirections,
  observe,
  pruneDirections,
  saveDirections,
  type DirectionBook,
} from './direction.js';
import {
  REPLAY_MAX_REVERTS,
  ReplayBook,
  chooseReplayChain,
  hotRoute,
  replayFloor,
  replayVerdict,
  routeKey,
  type HotRoute,
} from './replay.js';
import {
  replayStopReasonFromGate,
  replayStopReasonFromRefusal,
  replayStopReasonFromVerdict,
  type ReplayStopReason,
} from './replay-loop.js';
import { dualTime, losAngelesTime } from './clock.js';
import {
  GAS_ACCOUNT,
  INCOME_ACCOUNT,
  appendLedger,
  custodyAccount,
  doubleEntry,
} from './ledger.js';

/** One path build per chain and contract, kept for the life of the process. */
const pathPlans = new PathPlanCache();

/**
 * The BLIND line is written at most this often.
 *
 * A live push lane wakes the loop once per head, so an un-limited line here would
 * be its own flood. Once per thirty seconds is loud enough to be read and quiet
 * enough to survive an outage.
 */
const BLIND_REPORT_MS = 30_000;

export interface ExactWarnReading {
  healthFactorRaw?: bigint;
  collateralBase?: bigint;
  debtBase?: bigint;
  liquidationThresholdBps?: bigint;
  block?: number;
}

export type CouncilGateResult =
  | { ok: true; proposalId: string; changeHash: string; yes?: number; quorum?: number }
  | { ok: false; code: string; reason: string };

export interface RunOptions {
  once: boolean;
  signal?: AbortSignal;
  /** S3 live gate: must return an unsuperseded passed council trade for this chain and target. */
  councilGate?: (input: {
    chainId: number;
    user: Address;
    debtAsset: Address;
    collateralAsset: Address;
  }) => Promise<CouncilGateResult>;
  /** Chenzo's explicit live yes; required by fire rule 7 before any broadcast. */
  chenzoConfirmed?: boolean;
  /**
   * The hot list this keeper is watching, written on every hot tick. The head
   * trigger reads it so its multicall asks about the same accounts, not a
   * second opinion about who is hot.
   */
  hotBook?: HotList;
  /**
   * Woken by a trigger that pushed an account. The loop waits on it instead of
   * a plain sleep, so a crossing does not wait out the poll interval.
   */
  poke?: import('./hot-list.js').Poke;
  /**
   * The push lane, when one is running beside this loop.
   *
   * `live` gates the timers: while it is true the socket supplies each head and
   * each pool event, so the loop reads prices once per pushed head instead of on
   * a 100 ms timer and re-reads the watchlist only when a push names an account.
   * `blind` returns a reason when the lane cannot see, and that reason turns a
   * quiet pass into a FAILED one. A lane that is missing or off leaves every
   * timer exactly as it was.
   */
  push?: {
    live: () => boolean;
    blind: () => string | undefined;
    head: () => number | undefined;
    /**
     * The prices the newest head read carried in the same Multicall3 as the
     * accounts. `undefined` means no head has been read, so the loop reads the
     * oracle itself; `[]` means the read answered for no asset.
     */
    prices?: () => readonly { asset: Address; price: bigint }[] | undefined;
  };
  /**
   * The reserve list the price watch seeds, shared with the head read so it can
   * price every reserve in the same call. Written once, after the seed; a head
   * that arrives before it carries accounts only.
   */
  reserves?: { list: readonly Address[] };
  /** Installs the health-warning reporter; readings that arrived before it are flushed. */
  onHealthReady?: (
    reportHealth: (
      user: Address,
      healthFactor: number,
      debtUsd?: number,
      exact?: ExactWarnReading,
      at?: bigint,
    ) => void,
  ) => void;
}

/** Dry runs simulate the best few positions; live sends go one at a time. */
const MAX_SIMULATIONS = 3;
const HEARTBEAT_MS = 30_000;/** One head read per block while a bid is unresolved: Base seals every 2 s. */
const HEAD_READ_MS = 2_000;
/**
 * How often a live keeper tells the channel it is still alive. A keeper that only
 * speaks on trades is indistinguishable from a dead one during a quiet week, and
 * quiet weeks are the normal case here.
 */
const HEARTBEAT_ALERT_MS = 6 * 60 * 60_000;

function describe(opp: Opportunity): string {
  return (
    `${opp.user} · HF ${opp.healthFactor.toFixed(4)} · repay ${usd(opp.debtToCoverUsd)} of ` +
    `${opp.debtAsset.symbol} · seize ${opp.collateralAsset.symbol} (+${(opp.bonusBps / 100).toFixed(2)}%) ` +
    `· bonus ${usd(opp.grossBonusUsd)} − gas ${usd(opp.gasUsd)} − slip ${usd(opp.slippageUsd)} ` +
    `= net ${usd(opp.netUsd)}`
  );
}

export async function runKeeper(
  cfg: Config,
  client: KeeperClient,
  wallet: KeeperWallet | undefined,
  opts: RunOptions,
): Promise<void> {
  const policy = loadPolicy();
  const digest = policyDigest(policy);
  let state = loadState();

  /**
   * What each direction has actually paid, and the routes a win promoted.
   *
   * Both are runtime state, not configuration: the direction record lives beside
   * the daily budget and is pruned on every write, and the replay book lives only
   * in this process — the keeper already holds `state/keeper.lock`, so neither can
   * become a second writer spending the same budget.
   */
  let directions: DirectionBook = pruneDirections(loadDirections(), Date.now());
  const replay = new ReplayBook();

  /**
   * Writes one recorded stop for a replay loop: the reason, the route shape and
   * the same moment in UTC and America/Los_Angeles in both the audit chain and
   * the log line. Silent failure is not allowed, so the audit append throws
   * rather than dropping the record.
   */
  const recordReplayStop = (
    route: HotRoute,
    loop: number,
    reason: ReplayStopReason,
    detail: string,
    quote?: { netUsd: number; debtUsd: number; quoteId?: string },
  ): void => {
    const stamp = dualTime(Date.now());
    const netBps =
      quote !== undefined && quote.debtUsd > 0 ? (quote.netUsd / quote.debtUsd) * 10_000 : undefined;
    appendAudit({
      event: 'replay-stop',
      user: route.user,
      route: route.label,
      chainId: route.chainId,
      venue: route.venue,
      size: route.size,
      loop,
      reason,
      detail,
      ...(quote === undefined
        ? {}
        : {
            netUsd: quote.netUsd,
            ...(netBps === undefined ? {} : { netBps }),
            ...(quote.quoteId === undefined ? {} : { quoteId: quote.quoteId }),
          }),
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
    });
    log.info(`REPLAY STOP ${route.label} loop ${loop} (${reason}): ${detail}`, {
      user: route.user,
      chainId: route.chainId,
      venue: route.venue,
      size: route.size,
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
    });
  };

  const recordDirection = (opp: Opportunity, won: boolean): void => {
    const key = directionKey(opp.debtAsset.address, opp.collateralAsset.address);
    // A miss has no net to record: the median is over what wins actually paid.
    const netUsd = won ? opp.netUsd : Number.NaN;
    directions = pruneDirections(observe(directions, key, { won, netUsd }, Date.now()), Date.now());
    try {
      saveDirections(directions);
    } catch (err) {
      // Losing the record costs evidence, never a trade: the keeper continues on
      // what it already holds in memory.
      log.warn(
        `could not save the direction record: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
  };

  // Fail closed: screening on without a list is a configuration error, not a
  // quiet fallback to "nothing is sanctioned".
  const sanctionsList = policy.blockSanctionedBorrowers ? loadSanctions(cfg.sanctionsFile) : undefined;
  const isSanctioned = (address: Address): boolean => sanctionsList?.has(address.toLowerCase()) ?? false;

  // A malformed alert configuration is fatal (see alertConfigFromEnv); delivery
  // failures are logged but never interrupt a pass.
  const alerts = alertConfigFromEnv();
  const notify = (level: AlertLevel, message: string, meta?: Record<string, unknown>): void => {
    void sendAlert(alerts, { level, message, meta }).catch((err) => {
      log.warn(`alert delivery failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });
  };

  // The phone webhook, built once. `notifyKeeper` hands the event over and
  // returns at once: nothing on the trade path awaits it, so a slow or down relay
  // cannot delay a bid, and the webhook writes its own delivery failure to this
  // log with the reason. A half-configured pair throws here, like the alerts do.
  const webhookConfig = webhookConfigFromEnv();
  const webhookWarning = missingWebhookWarning(webhookConfig);
  if (webhookWarning !== undefined) log.warn(webhookWarning);
  // The project loop (docs/LOOP.md#the-hub): every event the webhook is handed
  // is also queued, signed by this host's device key, for the Chronos hub, and
  // the hub's halt and tune instructions are read back. Off unless
  // HUB_INGEST_URL and HUB_DEVICE_KEY_FILE are set; it never throws into this
  // loop and never holds a pass.
  const hub = hubFromEnv({
    dryRun: cfg.dryRun,
    chainId: cfg.chainId,
    version: keeperVersion(),
    log,
    handler: createInstructionHandler({
      ...instructionPathsFromEnv(),
      current: {
        POLL_MS: cfg.pollMs,
        SWEEP_MS: cfg.sweepMs,
        HOT_HEALTH_FACTOR: cfg.hotHealthFactor,
        HOT_MAX: cfg.hotMax,
        ARM_TTL_MS: cfg.armTtlMs,
      },
    }),
  });
  // Off-host liveness: Cloud Brain's cron alerts when this heartbeat stops. It
  // rides the same pass as the local heartbeat, throttled to two minutes, and
  // never blocks or throws into the loop. Off unless BRAIN_TOKEN is set.
  const brain = brainHeartbeatFromEnv({
    dryRun: cfg.dryRun,
    chainId: cfg.chainId,
    version: keeperVersion(),
    log,
  });
  const webhook = withHub(
    createKeeperWebhook(webhookConfig, {
      fallback: async (event, failure) => {
        if (alerts.webhookUrl === undefined) return;
        log.warn(`relay webhook failed (${failure.code}); using ALERT_WEBHOOK_URL as the fallback path`);
        await sendAlert(
          { webhookUrl: alerts.webhookUrl },
          {
            level: 'warn',
            message: `${buildKeeperMessage(event)} (relay ${failure.code})`,
            meta: { kind: event.kind, relay: failure.code },
          },
        );
      },
    }),
    hub,
  );

  // A live keeper whose alerts go nowhere is a keeper nobody can operate: a
  // halt, a failed send or a crash would be a line in a journal on a host no one
  // is watching. `preflight` reports this, but preflight is a manual step, so the
  // requirement is enforced where the process actually starts.
  if (!cfg.dryRun && alertChannelCount(alerts) === 0 && webhookConfig.url === undefined) {
    throw new Error(
      'live mode needs an alert channel: set ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID, ' +
        'or KEEPER_WEBHOOK_URL with KEEPER_WEBHOOK_TOKEN. Without one, a halt or a failed send is reported to nobody.',
    );
  }

  if (state.halted) {
    notify('error', 'refusing to start: policy state is halted', { reason: state.haltReason ?? 'unknown' });
    throw new Error(`policy state is halted: ${state.haltReason ?? 'unknown'}`);
  }

  // A dry run cannot sign, so policy capital rules are reported but not applied.
  if (cfg.dryRun && policy.requireFlashFunding && fundingMode(cfg) === 'direct') {
    log.info('dry run without FLASH_LIQUIDATOR: capital rules do not block simulations');
  }

  const head = await client.getBlockNumber();
  const startBlock = head > cfg.scanBlocks ? head - cfg.scanBlocks : 0n;

  const index = new BorrowerIndex(client, cfg, startBlock);
  const reader = new MarketReader(client, cfg, wallet?.account.address, policy.maxDebtToCoverUsd, undefined, {
    // The Vault's fee is measured, and the policy stop is the hard stop on it.
    measureFlashFee: true,
    maxFlashFeeBps: policy.maxFlashFeeBps,
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
    sliceCaps: {
      maxSliceWethUnits: policy.maxSliceWethUnits,
      maxSliceWeethUnits: policy.maxSliceWeethUnits,
      maxSliceDefaultUnits: policy.maxSliceDefaultUnits,
    },
  });
  // Read at pricing time: a direction the record has proven never pays is not
  // priced at all, rather than priced and then skipped at the send.
  reader.setDirectionSource(() => directions);

  /** The chosen flash lender for a send-time preflight, or undefined when none is known. */
  const lenderForGuard = (opp: Opportunity): PreSendInput['lender'] => {
    const source = lenderSourceFor(cfg.chainId, opp.loanSource);
    if (source === undefined) return undefined;
    return {
      source,
      debtAsset: opp.debtAsset.address,
      debtAssetSymbol: opp.debtAsset.symbol,
      amount: opp.debtToCover,
    };
  };

  /**
   * The on-chain swap-path allowlist, read before the first tick.
   *
   * v2 reverts `PathNotAllowed` for a path the owner has not allowed, and that
   * revert lands after the flash loan is live. So the keeper reads the list once
   * and prices only the directions that are on it. A failed read stops the
   * startup: an allowlist that silently loaded nothing would look identical to
   * "nothing is allowed", and the keeper would sit idle while claiming it ran.
   */
  /**
   * The paths this chain can actually build, from its own reserves.
   *
   * `SWAP_PATHS` is the Base list: its bytes are Base token addresses. Hashing it
   * on chain 1 read `pathsAllowed: 0` against a contract that holds fifteen
   * allowed mainnet paths, so the keeper started and took nothing. The list comes
   * from the chain now, through the same builder `npm run allow:paths` uses.
   */
  const pathEntry = chainEntry(cfg.chainId);
  const cacheFile = swapPathCacheFile();
  const liquidator = cfg.flashLiquidator;
  const cacheBlock = liquidator === undefined ? 0n : await client.getBlockNumber();
  const key =
    liquidator === undefined
      ? undefined
      : {
          chainId: cfg.chainId,
          contract: liquidator,
          block: cacheBlock,
          variant: cfg.weethDeeperPool ? 'weeth-deeper' : '',
        };
  const fromFile =
    key === undefined ? undefined : loadPathCache(cacheFile, key, Date.now());
  if (fromFile !== undefined && !fromFile.ok) {
    log.info('swap path cache not used', { reason: fromFile.reason });
  }
  const pathSource = fromFile?.ok === true ? 'file' : 'fresh';
  const builtPaths =
    cfg.flashLiquidator === undefined
      ? undefined
      : fromFile !== undefined && fromFile.ok
        ? {
            plan: { paths: fromFile.entry.paths, dropped: fromFile.entry.dropped, rows: [] },
            failures: fromFile.entry.failures,
            durationMs: 0,
            cached: true,
          }
        : await pathPlans.get(`${cfg.chainId}:${cfg.flashLiquidator}:${cacheBlock}:${cfg.weethDeeperPool ? 'weeth-deeper' : 'default'}`, () =>
          readChainPaths({
          labels: activeSwapPathLabels({ deeperPoolEnabled: cfg.weethDeeperPool }),
          reads: {
            reservesList: () =>
              client.readContract({ address: pathEntry.pool, abi: poolAbi, functionName: 'getReservesList' }),
            getCode: (address) => client.getCode({ address }),
            symbolOf: (address) =>
              readTokenSymbol({
                string: () => client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
                bytes32: () =>
                  client.readContract({ address, abi: tokenSymbolBytes32Abi, functionName: 'symbol' }),
              }),
            decimalsOf: (address) =>
              client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
            getPool: async (from, to, fee) => {
              const pool = await client.readContract({
                address: pathEntry.swapFactory,
                abi: uniswapFactoryAbi,
                functionName: 'getPool',
                args: [from, to, fee],
              });
              return /^0x0+$/.test(pool) ? undefined : pool;
            },
            // Pre-plan zero-liquidity guard: a hop pool with liquidity() 0 or a
            // failed liquidity read drops the path with the pool and block named.
            liquidityOf: async (pool) => {
              const block = await client.getBlockNumber();
              const read = await readPoolLiquidity({
                client,
                pool,
                blockNumber: block,
              });
              return read.ok ? { liquidity: read.liquidity, block } : { failed: read.reason, block };
            },
          },
          }),
        );
  if (builtPaths !== undefined && pathSource === 'fresh' && key !== undefined) {
    savePathCache(cacheFile, builtPaths.plan, builtPaths.failures, key, Date.now());
  }
  log.section('GATES');
  if (builtPaths !== undefined) {
    log.info('swap path build', {
      chain: pathEntry.name,
      paths: builtPaths.plan.paths.length,
      dropped: builtPaths.plan.dropped.length,
      ms: builtPaths.durationMs,
      cached: builtPaths.cached,
      source: pathSource,
    });
  }
  for (const failure of builtPaths?.failures ?? []) {
    log.error(`token not verified on ${pathEntry.name}: ${failure.symbol} — ${failure.reason}`);
  }
  if (builtPaths !== undefined && builtPaths.failures.length > 0) {
    throw new Error(
      `refusing to start: ${builtPaths.failures.length} token(s) on ${pathEntry.name} could not be verified. ` +
        'A token that cannot be read is a FAILED read, not a path. Nothing was signed.',
    );
  }
  for (const dropped of builtPaths?.plan.dropped ?? []) {
    log.info(`path dropped on ${pathEntry.name}: ${dropped.label} — ${dropped.reason}`);
  }
  const allowlist =
    cfg.flashLiquidator === undefined
      ? undefined
      : PathAllowlist.fromList(client, cfg.flashLiquidator, builtPaths?.plan.paths ?? [], {
          deeperPoolEnabled: cfg.weethDeeperPool,
        });
  const pathStatus = allowlist === undefined ? undefined : await allowlist.load();
  if (builtPaths !== undefined && pathStatus !== undefined) {
    const refusedHashes = pathStatus.refused.map((path) => path.hash);
    const unallowed = unallowedRefusal({
      allowedHashes: builtPaths.plan.paths.map((path) => path.hash).filter((hash) => !refusedHashes.includes(hash)),
      paths: builtPaths.plan.paths,
    });
    if (unallowed !== undefined) throw new Error(unallowed);
  }
  const inventory = await reader.reserveInventory();
  if (allowlist !== undefined) reader.setPathAllowlist(allowlist);
  log.info('swap paths and reserves', {
    contract: allowlist?.contractAddress,
    chain: pathEntry.name,
    pathsInList: allowlist?.all.length ?? 0,
    pathsAllowed: pathStatus?.allowed ?? 0,
    pathsRefused: pathStatus?.refused.length ?? 0,
    pathsDropped: builtPaths?.plan.dropped.length ?? 0,
    reserves: inventory.total,
    liquidatable: inventory.liquidatable,
    dead: inventory.dead.length,
  });
  for (const refused of pathStatus?.refused ?? []) {
    log.info(`path not allowed on chain, never used: ${refused.label}`);
  }
  const mode = fundingMode(cfg);

  /**
   * The contract's own profit floor, in bps of the debt the pool repaid.
   *
   * v2 measures `profit = swapOut - owed` after the swap and requires at least
   * `minProfitBps` of `covered`; v1 priced the floor from the seized collateral and
   * that is the number the keeper used to report as 500. It is read from the chain
   * rather than configured, so an owner change is obeyed without a redeploy.
   */
  const readProfitFloor = async (): Promise<number> => {
    if (cfg.flashLiquidator === undefined) return 0;
    const bps = await client.readContract({
      address: cfg.flashLiquidator,
      abi: flashLiquidatorAbi,
      functionName: 'minProfitBps',
    });
    return Number(bps);
  };

  /**
   * The floor on chain, or undefined when it could not be read.
   *
   * Read once here, then compared with the keeper's own floor before a single
   * position is priced. Two values for one number is the failure this stops: a
   * keeper floor below the contract's signs reverts, and one above it reports
   * "nothing to do" while a winnable position stays open. Equal is the only state
   * a live keeper starts in; a dry run says the same thing as a warning and keeps
   * going, because it signs nothing.
   */
  let contractFloorBps: number | undefined;
  if (mode === 'flash') {
    try {
      contractFloorBps = await readProfitFloor();
    } catch (err) {
      const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
      if (!cfg.dryRun) {
        throw new Error(
          `cannot read the profit floor from ${cfg.flashLiquidator}: ${message} — ` +
            'refusing to sign trades the contract will revert',
        );
      }
      log.warn(`cannot read the profit floor (dry run continues unfiltered): ${message}`);
    }
    if (contractFloorBps !== undefined) {
      // A zero contract floor disables the on-chain positive-profit check. In
      // live mode that is a hard refusal at startup; a dry run only warns.
      const zeroFloor = liveProfitFloorRefusal(contractFloorBps, cfg.dryRun);
      if (zeroFloor !== undefined) throw new Error(`refusing to start: ${zeroFloor}`);
      // The chain is the record. A keeper that hardcodes 300 keeps signing after
      // the owner lowers the floor to 10 and leaves 290 bps on the table, so an
      // unset PROFIT_FLOOR_BPS adopts the contract's number; only an explicit
      // value is compared, and a disagreement is still fatal.
      if (contractFloorBps < 1) {
        log.warn(`contract profit floor is ${contractFloorBps} bps (dry run signs nothing, so it continues unfiltered)`);
      } else if (!cfg.profitFloorFromEnv) {
        reader.setProfitFloor(contractFloorBps);
        log.info(
          `profit floor ${contractFloorBps} bps read from the contract ` +
            '(set PROFIT_FLOOR_BPS only to pin it)',
        );
      } else {
        const disagreement = floorDisagreement(cfg.profitFloorBps, contractFloorBps);
        if (disagreement !== undefined) {
          if (cfg.dryRun) log.warn(`${disagreement} (dry run signs nothing, so it continues)`);
          else throw new Error(`refusing to start: ${disagreement}`);
        }
        reader.setProfitFloor(Math.max(cfg.profitFloorBps, contractFloorBps));
      }
    }
  }
  // One position is re-read twice a second; this keeps its decision line to one
  // per cfg.decisionLogRepeatMs instead of ~170,000 a day.
  const decisionLog = new DecisionThrottle(cfg.decisionLogRepeatMs);

  log.section('STARTUP');
  log.info('keeper starting', {
    mode: cfg.dryRun ? 'DRY RUN — nothing is signed' : 'LIVE',
    funding:
      mode === 'flash'
        ? `flash loan via ${cfg.flashLiquidator} (FLASH_LIQUIDATOR from ${cfg.flashLiquidatorSource ?? 'an unreported layer'})`
        : 'wallet balance',
    policy: digest,
    profitFloorBps: reader.profitFloorBps,
    contractProfitFloorBps: contractFloorBps ?? 'not read',
    keeperProfitFloorBps: cfg.profitFloorBps,
    maxDebtToCoverUsd: policy.maxDebtToCoverUsd,
    maxDailyRepayUsd: policy.maxDailyRepayUsd,
    maxGasPriceGwei: policy.maxGasPriceGwei,
    maxPriorityFeeGwei: policy.maxPriorityFeeGwei,
    desiredTipGwei: cfg.priorityFeeGwei,
    repaidToday: state.repaidUsdToday,
    pool: cfg.poolAddress,
    wallet: wallet?.account.address ?? '(none, read-only)',
    scanFrom: Number(startBlock),
    head: Number(head),
    hotTickMs: cfg.pollMs,
    hotListOwner: opts.hotBook === undefined ? 'this keeper' : 'the runner and this keeper',
    sweepMs: cfg.sweepMs,
    hotHealthFactor: cfg.hotHealthFactor,
    sanctionedAddresses: sanctionsList === undefined ? 'screening off' : sanctionsList.size,
    sanctionsDigest: sanctionsList === undefined ? null : sanctionsDigest(sanctionsList),
    armedSends: cfg.armedSends && !cfg.dryRun && mode === 'flash',
    armHealthFactor: cfg.armHealthFactor,
    armTtlMs: cfg.armTtlMs,
    tuning: cfg.tuning.length === 0 ? 'defaults' : cfg.tuning.map((k) => `${k.knob}=${k.value}`).join(', '),
  });

  appendAudit({
    event: 'start',
    dryRun: cfg.dryRun,
    funding: mode,
    flashLiquidator: cfg.flashLiquidator ?? null,
    flashLiquidatorSource: cfg.flashLiquidatorSource ?? null,
    contractProfitFloorBps: contractFloorBps ?? null,
    keeperProfitFloorBps: cfg.profitFloorBps,
    policy: digest,
    wallet: wallet?.account.address ?? null,
    head: Number(head),
    tuning: cfg.tuning,
  });
  notify('info', cfg.dryRun ? 'keeper started in dry run' : 'keeper started live', { policy: digest, funding: mode });
  notifyKeeper(webhook, {
    kind: 'keeper_restart',
    subject: 'keeper',
    detail: `${cfg.dryRun ? 'dry run' : 'live'} pid ${process.pid} funding ${mode}`,
  });

  /**
   * Positions whose last reading was below cfg.hotHealthFactor. Only these are
   * re-read on the fast tick; a full sweep rebuilds the set. This is the whole
   * trick behind the latency: ~1,000 borrowers are far too many to read every
   * 200ms block, but the handful close to liquidation are not.
   */
  // One list, owned here and by `src/hot-list.ts`: a sweep, a head read and an
  // oracle read all write to it, so there is no second opinion about who is hot.
  const hot = opts.hotBook ?? new HotList();
  // Every account on the watchlist gets a webhook entry up front, not only the
  // accounts that become hot later.
  const watchlistForWebhooks = loadWatchlistFile(WATCHLIST_FILE);
  const watchlistWebhookEntries =
    watchlistForWebhooks.ok && watchlistChainRefusal(watchlistForWebhooks.watchlist, cfg.chainId) === undefined
      ? buildWatchlistWebhookEntries(watchlistForWebhooks.watchlist)
      : [];
  const healthWarnings = new ExactHealthGuard(watchlistWebhookEntries.map((entry) => entry.account));
  // Close-approach ladder for the watched mainnet accounts only. The watchlist
  // entries exist only when the keeper chain matches the chain-1 watchlist, so
  // a Base keeper registers no close-approach account and fires no phone alert.
  const closeApproach = new CloseApproachGuard(watchlistWebhookEntries.map((entry) => entry.account));
  if (watchlistWebhookEntries.length > 0) {
    log.info(
      `health webhooks: ${watchlistWebhookEntries.length} watchlist account(s) registered; ` +
        `${closeApproach.entryCount} close-approach account(s) registered`,
    );
  }
  // Current watch data feeds the alert tier and risk score. A broken prediction
  // file never stops the keeper: the health warning still fires without it.
  let predictionConfig: ReturnType<typeof loadPredictionConfig> | undefined;
  let predictionScores = new Map<Address, number>();
  try {
    const loaded = predictFromWatch();
    predictionConfig = loaded.config;
    predictionScores = predictionScoresByAddress(loaded.rows);
    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const row of loaded.rows) counts[row.tier] += 1;
    log.info(`account predictions: ${loaded.rows.length} account(s) scored from current watch data`, counts);
  } catch (err) {
    log.warn(
      `account predictions off: ${err instanceof Error ? err.message.split('\n')[0] : String(err)} — health warnings keep their bands`,
    );
  }
  const warnHealth = (
    user: Address,
    healthFactor: number,
    _debtUsd?: number,
    exact?: ExactWarnReading,
    at?: bigint,
  ): void => {
    const prediction: { tier?: 'critical' | 'high' | 'medium' | 'low'; riskScore?: number } = {};
    if (predictionConfig !== undefined) prediction.tier = tierForHealth(healthFactor, predictionConfig);
    const riskScore = predictionScores.get(user.toLowerCase() as Address);
    if (riskScore !== undefined) prediction.riskScore = riskScore;
    void (async () => {
      if (exact?.healthFactorRaw === undefined || exact.debtBase === undefined) {
        // A read without the raw pool words cannot make an exact threshold
        // decision, so it never falls back to a rounded float comparison.
        return;
      }
      const readBlock = exact.block ?? (at === undefined ? hotBlock() : Number(at));
      if (exact.debtBase <= 0n) {
        healthWarnings.reset(user);
        closeApproach.reset(user);
        return;
      }
      if (!Number.isInteger(readBlock) || readBlock < 1) {
        // A failed or incomplete read has no real block: never make an exact
        // threshold decision or send an alert from a zero or guessed block.
        log.warn(`health webhook for ${user} skipped: no real read block for the exact reading`);
        return;
      }
      const closeReading = closeApproachReadingFromRead({
        account: user,
        chainId: cfg.chainId,
        healthFactorRaw: exact.healthFactorRaw,
        debtBase: exact.debtBase,
        blockNumber: readBlock,
        readAt: Date.now(),
      });
      if (closeReading === undefined) {
        log.warn(`close-approach skipped for ${user}: the pool read has no complete health, debt, block and time`);
        return;
      }
      const closePayloads = closeApproach.observe(closeReading);
      if (closePayloads.length > 0) {
        void (async () => {
          await deliverCloseApproachAlerts(closePayloads, webhook, { log });
        })().catch((err: unknown) => {
          log.error(
            `close-approach webhook FAILED for ${user}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
          );
        });
      }
      if (exact.collateralBase === undefined || exact.liquidationThresholdBps === undefined) return;
      if (exact.healthFactorRaw > 106n * 10n ** 16n) {
        healthWarnings.reset(user);
        return;
      }
      const context = await reader.accountHealthContext(user, at);
      const payloads = healthWarnings.observe({
        account: user,
        chainId: cfg.chainId,
        collateralBase: exact.collateralBase,
        debtBase: exact.debtBase,
        liquidationThresholdBps: exact.liquidationThresholdBps,
        collateralToken: context.collateralToken,
        collateralDecimals: context.collateralDecimals,
        debtAsset: context.debtAsset,
        blockNumber: readBlock,
      });
      for (const payload of payloads) {
        notifyKeeper(webhook, {
          kind: 'health_warning',
          subject: `${payload.account} threshold ${payload.threshold}`,
          detail: `health ${payload.healthFactor} at threshold ${payload.threshold} block ${payload.blockNumber} ${payload.time}`,
          health: payload,
        });
      }
    })().catch((err: unknown) => {
      log.warn(
        `health webhook for ${user} FAILED: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    });
  };
  opts.onHealthReady?.(warnHealth);
  /** How long an entry stays usable, by the source that wrote it. */
  const freshness = (): HotFreshness => ({ armTtlMs: cfg.armTtlMs, sweepMs: cfg.sweepMs });
  /** The block this keeper last read; 0 before the first read. */
  const hotBlock = (): number => Number(reader.headBlockNumber ?? 0n);
  const inFlight = new Set<Address>();
  const pending = new Set<Promise<void>>();
  let sending = false;
  let pass = 0;
  /**
   * Executions this keeper has broadcast, seeded from the audit chain so a
   * restart cannot reset the roll and report the same window twice.
   */
  let rollCount = readRollData(readAuditText(AUDIT_PATH).split('\n')).sends.length;

  /**
   * Writes the block and the money the chain proved, so `npm run report` never
   * has to estimate a figure. A failure here loses one report line, never a send.
   */
  const appendTrade = (input: {
    hash: Hex;
    opp: Opportunity;
    status: 'success' | 'revert' | 'unconfirmed';
    receipt?: { blockNumber: bigint; gasUsed: bigint; effectiveGasPrice: bigint };
    profitRaw?: bigint;
    flashFeeRaw?: bigint;
    debtCoveredRaw?: bigint;
    ethUsd8?: string;
  }): RollTrade | undefined => {
    const trade: RollTrade = {
      route: routeKey(input.opp.user, input.opp.debtAsset.address, input.opp.collateralAsset.address),
      status: input.status,
      ...(input.receipt === undefined
        ? {}
        : {
            block: Number(input.receipt.blockNumber),
            gasUsed: input.receipt.gasUsed.toString(),
            gasCostWei: (input.receipt.gasUsed * input.receipt.effectiveGasPrice).toString(),
          }),
      ...(input.profitRaw === undefined ? {} : { profitRaw: input.profitRaw.toString() }),
      ...(input.flashFeeRaw === undefined ? {} : { flashFeeRaw: input.flashFeeRaw.toString() }),
      debtCoveredRaw: (input.debtCoveredRaw ?? input.opp.debtToCover).toString(),
      debtUsd8: String(Math.round(input.opp.debtToCoverUsd * 1e8)),
      ...(input.ethUsd8 === undefined ? {} : { ethUsd8: input.ethUsd8 }),
      floorBps: reader.profitFloorBps,
    };
    try {
      appendAudit({ event: 'trade', txHash: input.hash, user: input.opp.user, ...trade });
      return trade;
    } catch (err) {
      log.error(
        `could not record the trade for the roll report: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      return undefined;
    }
  };

  /**
   * Files the fee-ledger rows for a confirmed trade right after the trade line
   * lands. Never awaited by the send path: a Supabase outage costs the
   * idempotent retry through `npm run supabase:sync`, never a liquidation. A
   * failed write is loud (error log and alert), and the promise is tracked in
   * `pending` so a clean stop waits for the attempt.
   */
  const fileFeeLedger = (send: RollSend, trade: RollTrade): void => {
    const job = (async () => {
      const result = await writeSendFeeLedger(send, trade, { chain: chainEntry(cfg.chainId).name });
      if (result.ok) {
        log.info(`fee ledger rows written for ${send.hash}`, { rows: result.inserted });
        return;
      }
      const reason = result.error ?? 'unknown error';
      log.error(`fee ledger write FAILED for ${send.hash}: ${reason}; run npm run supabase:sync to retry`);
      notify('error', 'fee ledger write failed', { hash: send.hash, error: reason });
    })().catch((err: unknown) => {
      const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
      log.error(`fee ledger write FAILED for ${send.hash}: ${reason}; run npm run supabase:sync to retry`);
      notify('error', 'fee ledger write failed', { hash: send.hash, error: reason });
    });
    pending.add(job);
    void job
      .finally(() => pending.delete(job))
      .catch((err: unknown) => {
        log.warn(`fee ledger cleanup failed: ${err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err)}`);
      });
  };

  /** Exact 8-decimal USD integer from a float; a bad number is 0, never a throw. */
  const toUsd8Int = (value: number): bigint => BigInt(Math.round(Number.isFinite(value) ? value * 100_000_000 : 0));

  /**
   * Files one public fee-ledger row for a refused, unconfirmed or below-floor
   * attempt. Never awaited by the keeper flow and never throws into it: the
   * decision is already made, so a ledger outage is a loud error (log and alert)
   * and never changes what the keeper does. The job is tracked in `pending` so a
   * clean stop waits for it.
   */
  const fileAttemptLedger = (attempt: AttemptFeeLedgerInput): void => {
    const job = (async () => {
      try {
        const result = await writeAttemptFeeLedger(attempt, {
          chain: chainEntry(cfg.chainId).name,
        });
        if (result.ok) {
          log.info(`attempt fee ledger row written for ${attempt.id}`, { rows: result.inserted });
          return;
        }
        const reason = result.error ?? 'unknown error';
        log.error(
          `attempt fee ledger write FAILED for ${attempt.id}: ${reason}; run npm run supabase:sync to retry`,
        );
        notify('error', 'attempt fee ledger write failed', { id: attempt.id, error: reason });
      } catch (err) {
        const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
        log.error(
          `attempt fee ledger write FAILED for ${attempt.id}: ${reason}; run npm run supabase:sync to retry`,
        );
        notify('error', 'attempt fee ledger write failed', { id: attempt.id, error: reason });
      }
    })();
    pending.add(job);
    job.then(
      () => {
        pending.delete(job);
      },
      () => {
        pending.delete(job);
      },
    );
  };

  let attemptLedgerSeq = 0;

  /**
   * Tracks one pre-send refusal as an attempt row. The reason is the rule and
   * text the refusal already used; the net is 0 because no trade happened.
   */
  const fileRefusedAttempt = (opp: Opportunity, rule: string, detail: string): void => {
    attemptLedgerSeq += 1;
    const ts = new Date().toISOString();
    try {
      fileAttemptLedger({
        id: `refused:${rule}:${opp.user.toLowerCase()}:${Date.parse(ts)}:${attemptLedgerSeq}`,
        route: routeKey(opp.user, opp.debtAsset.address, opp.collateralAsset.address),
        sizeUsd: toUsd8Int(opp.debtToCoverUsd),
        gasUsd: toUsd8Int(opp.gasUsd),
        l1FeeUsd: toUsd8Int(opp.l1FeeUsd ?? 0),
        flashFeeUsd: toUsd8Int((opp.debtToCoverUsd * (opp.flashFeeBps ?? 0)) / 10_000),
        netUsd: 0n,
        reason: `refused (${rule}): ${detail}`,
        ts,
      });
    } catch (err) {
      const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
      log.error(`attempt fee ledger write FAILED for a refused attempt of ${opp.user}: ${reason}`);
      notify('error', 'attempt fee ledger write failed', { user: opp.user, rule, error: reason });
    }
  };

  /** ETH/USD at confirmation, 8 decimals; absent when no source can be read. */
  const ethUsd8 = async (): Promise<string | undefined> => {
    try {
      return String(Math.round((await reader.ethUsd()) * 1e8));
    } catch (err) {
      log.warn(
        `could not read the ETH price for the roll report: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      return undefined;
    }
  };

  /**
   * The roll. Built after the send decision, delivered off the tick path, and
   * never awaited by a send: a channel outage must not cost a liquidation.
   */
  const roll = new RollPublisher({
    readAudit: () => {
      try {
        return readFileSync(AUDIT_PATH, 'utf8');
      } catch (err) {
        log.warn(
          `roll report has no audit file to read: ${
            err instanceof Error ? err.message.split('\n')[0] : String(err)
          }`,
        );
        return '';
      }
    },
    deliver: async (text: string) => {
      await sendAlert(alerts, { level: 'info', message: text });
    },
    baseline: rollCount,
    floorBps: () => reader.profitFloorBps,
  });

  // A restart may leave a window crossed but never delivered. Flush the queue at
  // startup, off the tick path, so the first thing the channel hears is the
  // report it missed.
  void roll.note(rollCount).catch((err: unknown) => {
    log.warn(`roll note failed: ${err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err)}`);
  });
  let lastSweep = 0;
  let lastRefresh = 0;
  let lastHeartbeat = Date.now();
  let lastAlertHeartbeat = Date.now();
  let lastBeatFile = 0;
  const brainStartedAt = Date.now();
  /**
   * The file a self-repair pass reads. Its age and its pid are the only evidence
   * that this loop is alive: a quiet market writes nothing to the audit chain, so
   * a silent log would otherwise be mistaken for a dead process.
   */
  const beat = (beatPass: number): void => {
    try {
      writeHeartbeat(heartbeatPath(), { pid: process.pid, at: Date.now(), pass: beatPass, dryRun: cfg.dryRun });
    } catch (err) {
      // Losing the heartbeat costs self-repair its measurement, never a trade.
      log.warn(
        `could not write the heartbeat: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
    // The hub's heartbeat rides on this pass, so it says the loop is alive, not
    // just the process. It returns at once and never throws.
    hub.beat(beatPass);
    brain.beat({ pass: beatPass, uptimeS: Math.round((Date.now() - brainStartedAt) / 1000) });
  };
  let sweeping = false;
  let lastPricePoll = 0;
  /** The last pushed head the price read covered, so one head is one read. */
  let lastPriceHead: number | undefined;
  /** The last floor pass, so a push-driven pass does not repeat the read. */
  let lastFloorPass = 0;
  /** The last BLIND line, so the failure is loud without flooding the log. */
  let lastBlindReport = 0;
  /** True only while the socket is connected and delivering frames. */
  const pushLive = (): boolean => opts.push?.live() === true;
  let prices: PriceWatch | undefined;
  /** Consecutive lost races: the only evidence the keeper gets that its tip was low. */
  let tipLossStreak = 0;
  /**
   * Confirmed races per position. The ladder is driven by `tipLossStreak`, but
   * the decision to stop chasing is per position: losing two races elsewhere is
   * no reason to abandon an uncontested borrower.
   */
  const chase = new Map<Address, number>();

  /**
   * Bids broadcast and not yet resolved, one per borrower.
   *
   * This is the "never two outstanding" rule made structural: while an entry
   * exists, `actOn` will not send for that borrower and `armNext` will not sign
   * one, so the keeper cannot have two transactions racing for the same
   * liquidation. The entry is removed only when the receipt resolves it.
   */
  const outstanding = new Map<Address, { hash: Hex; submittedBlock?: bigint; sentAt: number }>();
  /** Confirmed payouts, so an overlapping send cannot count another tx's profit. */
  const confirmedPayouts: { hash: Hex; asset: Address; profit: bigint; block: bigint }[] = [];
  /** Bids already reported stale, so a warning is written once per hash. */
  const staleBids = new Set<Hex>();

  /** The observed tip shelf, refreshed off the tick path and read at bid time. */
  const shelf = new ShelfBook();
  /**
   * Rewrites every watch number on each pass, with its UTC read time.
   * Read stamps are monotonic so two reports in the same millisecond never reuse
   * a read time; the writer's clock follows the same ceiling so a report is never
   * stamped after its check time.
   */
  let lastWatchStamp = 0;
  const watchNow = (): string => {
    lastWatchStamp = Math.max(Date.now(), lastWatchStamp + 1);
    return new Date(lastWatchStamp).toISOString();
  };
  const watchCheck = new WatchCheckWriter(undefined, () => new Date(Math.max(Date.now(), lastWatchStamp)));
  let watchWriteTail: Promise<void> = Promise.resolve();
  const serializedWatch = async <T>(job: () => Promise<T>): Promise<T> => {
    const previous = watchWriteTail;
    let release!: () => void;
    watchWriteTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await job();
    } finally {
      release();
    }
  };
  const reportWatchFailure = (err: unknown): void => {
    const message =
      err instanceof Error
        ? (err.message.split('\n')[0] ?? err.message)
        : typeof err === 'object' && err !== null && 'error' in err && typeof err.error === 'string'
          ? err.error
          : String(err);
    log.error(`watch check FAILED; no send on stale numbers: ${message}`);
    appendAudit({ event: 'watch_check_failed', error: message });
    notify('error', 'watch check failed; no send on stale numbers', { error: message });
  };
  /**
   * Reads the block, prices and gas fresh, then writes the whole watch report.
   * Health, debt and net carry the read time of the pass that produced them;
   * readiness carries the time its status was decided. Every pass calls this,
   * including a sweep, an empty hot list, a push-served pass and a failed read.
   */
  const writeWatchReport = async (input: {
    startedAt: string;
    users: number;
    found: Opportunity[];
    failed: number;
    observed: Map<Address, AccountData>;
    accountsReadAt: string;
    netReadAt: string;
    blindReason?: string;
  }): Promise<void> => {
    await serializedWatch(async () => {
      const blockValue = Number(await client.getBlockNumber());
      const blockAt = watchNow();
      const assets = await reader.reserves();
      const priceMap = await reader.freshPrices(assets);
      const prices: Record<string, string> = {};
      for (const [asset, price] of priceMap) prices[asset] = price.toString();
      const pricesAt = watchNow();
      const gasRead = await reader.gasPrice(true);
      const gasAt = watchNow();
      const health: Record<string, number> = {};
      const debt: Record<string, number> = {};
      for (const [user, data] of input.observed) {
        health[user] = data.healthFactor;
        debt[user] = data.debtUsd;
      }
      const netUsd = input.found.length === 0 ? 0 : Math.max(...input.found.map((opp) => opp.netUsd));
      const readiness = watchStatus({
        blind: input.blindReason,
        checked: input.users,
        liquidatable: input.found.length,
      });
      const readinessAt = watchNow();
      watchCheck.write(
        {
          block: { value: blockValue, readAt: blockAt },
          prices: { value: prices, readAt: pricesAt },
          gas: { value: { gasPriceWei: gasRead.priceWei.toString(), ethUsd: gasRead.ethUsd }, readAt: gasAt },
          health: { value: health, readAt: input.accountsReadAt },
          debt: { value: debt, readAt: input.accountsReadAt },
          net: { value: netUsd, readAt: input.netReadAt },
          readiness: {
            value: { status: readiness.status, checked: input.users, liquidatable: input.found.length },
            readAt: readinessAt,
          },
        },
        input.startedAt,
      );
    });
  };
  let shelfRefreshing = false;
  let lastShelfRefresh = 0;
  /** Last head read for the landing check; at most one per block. */
  let lastHeadRead = 0;

  /** One account read, then the expensive reserve scan only if it is unhealthy. */
  const screen = async (
    user: Address,
    at?: bigint,
    known?: AccountData,
    fresh = false,
  ): Promise<Opportunity | undefined> => {
    const account = known ?? (await reader.accountData(user, at));
    warnHealth(user, account.healthFactor, account.debtUsd, account, at);
    if (account.healthFactor < cfg.hotHealthFactor) {
      hot.note({
        user,
        healthFactor: account.healthFactor,
        block: at === undefined ? hotBlock() : Number(at),
        at: Date.now(),
        source: 'sweep',
      });
    } else hot.remove(user);

    if (account.healthFactor >= 1) {
      decisionLog.forget(user);
      if (account.healthFactor < 1.05) {
        log.debug(`watching ${user}`, {
          healthFactor: account.healthFactor.toFixed(3),
          debtUsd: account.debtUsd.toFixed(2),
        });
      }
      return undefined;
    }
    // `at` pins the price read to the same block as the account read.
    return reader.assess(user, account, false, at, fresh);
  };

  const collect = async (
    users: Address[],
    concurrency: number,
    blocks?: ReadonlyMap<Address, bigint>,
    fresh = false,
  ): Promise<{
    found: Opportunity[];
    failed: number;
    observed: Map<Address, AccountData>;
    accountsReadAt: string;
    netReadAt: string;
  }> => {
    const found: Opportunity[] = [];
    const observed = new Map<Address, AccountData>();
    let failed = 0;
    let accountsReadAt = watchNow();
    let latestFoundAt: string | undefined;
    // One Multicall3 per block group, not one request per account. Trigger
    // entries carry their own block; sweep entries share the newest block.
    const groups = new Map<string, { at?: bigint; users: Address[] }>();
    for (const user of users) {
      const at = blocks?.get(user);
      const key = at === undefined ? 'latest' : at.toString();
      const group = groups.get(key);
      if (group === undefined) {
        groups.set(key, { ...(at === undefined ? {} : { at }), users: [user] });
      } else {
        group.users.push(user);
      }
    }
    const accounts = new Map<Address, AccountReadResult>();
    for (const group of groups.values()) {
      try {
        const batch = await reader.accountDataBatch(group.users, group.at);
        for (const [user, result] of batch) accounts.set(user, result);
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
        for (const user of group.users) accounts.set(user, { ok: false, reason: message });
      } finally {
        accountsReadAt = watchNow();
      }
    }
    await mapLimit(users, concurrency, async (user) => {
      try {
        const read = accounts.get(user);
        if (read === undefined || !read.ok) {
          throw new Error(read === undefined ? 'account read returned no row' : read.reason);
        }
        observed.set(user, read.data);
        const opp = await screen(user, blocks?.get(user), read.data, fresh);
        if (opp !== undefined) {
          found.push(opp);
          latestFoundAt = watchNow();
        }
      } catch (err) {
        failed += 1;
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
        log.warn(`assessment failed for ${user}: ${message}`);
        notifyKeeper(webhook, { kind: 'health_read_failed', subject: String(user), detail: message });
      }
    });
    const netReadAt = found.length > 0 && latestFoundAt !== undefined ? latestFoundAt : watchNow();
    return { found, failed, observed, accountsReadAt, netReadAt };
  };

  /**
   * Only a position that is still liquidatable after our attempt is our fault.
   * Everything else is a lost race or an unreadable position, and neither may
   * move the three-strike breaker.
   */
  const punishOrForgive = async (user: Address, message: string, hash?: Hex): Promise<void> => {
    const account = await reader.accountData(user).catch((err: unknown) => {
      log.warn(
        `position ${user} unreadable after the attempt (${err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err)}); counted unclassified`,
      );
      return undefined;
    });

    if (!isOurFault(account)) {
      // Only a confirmed race is counted; an unreadable position is no evidence
      // that anyone beat us.
      const outcome = account === undefined ? 'unclassified' : 'race';
      if (outcome === 'race') {
        state = recordRaceLoss(state);
        saveState(state);
        tipLossStreak += 1;
        chase.set(user, (chase.get(user) ?? 0) + 1);
        log.info(`lost the race for ${user} (${state.raceLosses} total): ${message}`, {
          tipShareBps: escalatedShareBps(
            policy.tipShareBps,
            policy.tipEscalationStepBps,
            tipLossStreak,
            policy.maxTipShareBps,
          ),
        });
      } else {
        log.warn(`liquidation failure, position unreadable so not counted: ${message}`);
      }
      appendAudit({ event: 'failure', user, txHash: hash, outcome, error: message });
      return;
    }

    state = recordFailure(policy, state);
    saveState(state);
    appendAudit({ event: 'failure', user, txHash: hash, outcome: 'fault', error: message });
    log.error(`liquidation failed: ${message}`);
    notify('error', 'liquidation failed', { user, hash, error: message });
    if (state.halted) {
      notify('error', 'halting after consecutive failures', {
        failures: state.consecutiveFailures,
        error: message,
      });
    }
  };

  /**
   * Confirmation is deliberately off the tick path: waiting for a receipt takes
   * a block or more, and the keeper must keep watching while it waits.
   */
  /**
   * The address the contract pays: its immutable owner. Read from the contract
   * rather than assumed, because policy requires the owner and the keeper to be
   * different addresses and the payout check compares balances across the send.
   */
  const payeeAddress = async (): Promise<Address | undefined> => {
    if (cfg.flashLiquidator === undefined) return undefined;
    return client
      .readContract({
        address: cfg.flashLiquidator,
        abi: flashLiquidatorAbi,
        functionName: 'owner',
      })
      .catch((err: unknown) => {
        log.warn(
          `cannot read the contract owner: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
        return undefined;
      });
  };

  const confirm = async (
    hash: Hex,
    opp: Opportunity,
    balanceBefore: bigint,
    id: string,
    sentSeq: number,
    sentAt: number,
    extraGasWei: bigint,
    snapshotBlock: bigint,
    attempt: AttemptContext | undefined,
  ): Promise<void> => {
    let failure: string | undefined;
    const receipt = await client.waitForTransactionReceipt({ hash }).catch((err: unknown) => {
      const error: string = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
      failure = error;
      return undefined;
    });

    const attemptContext: AttemptContext =
      attempt ??
      buildAttemptContext({
        path: mode === 'flash' ? 'simulated' : 'direct',
        chain: cfg.chainId,
        block: 0,
        quoteTime: new Date(sentAt).toISOString(),
        gasUsd: 0,
        l1FeeUsd: 0,
        user: opp.user,
        debtSymbol: opp.debtAsset.symbol,
        collateralSymbol: opp.collateralAsset.symbol,
        debtToCover: opp.debtToCover,
        debtToCoverUsd: opp.debtToCoverUsd,
        grossBonusUsd: opp.grossBonusUsd,
        slippageUsd: opp.slippageUsd,
        flashFeeBps: opp.flashFeeBps,
        swapFeeBps: opp.swapFeeBps,
      });

    const persistAttempt = (input: {
      netUsd: number;
      block: number;
      gasUsd: number;
      l1FeeUsd: number;
      reason?: string;
      audit?: FailedAttemptAudit;
    }): void => {
      const failed = attemptOutcome(input.netUsd) === 'FAILED';
      try {
        writeAttempt({
          ...attemptContext,
          block: input.block,
          gasUsd: input.gasUsd,
          l1FeeUsd: input.l1FeeUsd,
          netUsd: input.netUsd,
          id: hash,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
          ...(failed && input.audit !== undefined ? { audit: input.audit } : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
        log.error(`attempt record write FAILED for ${hash}: ${message}`);
        appendAudit({ event: 'attempt_write_failed', txHash: hash, error: message });
        notify('error', 'attempt record write failed', { hash, error: message });
      }
      const gasUsd8 = toUsd8Int(input.gasUsd);
      const l1FeeUsd8 = toUsd8Int(input.l1FeeUsd);
      const netUsd8 = toUsd8Int(input.netUsd);
      if (netUsd8 <= 0n) {
        const fallbackReason =
          `net USD ${input.netUsd.toFixed(4)} is zero or below after gas and L1 fee`;
        fileAttemptLedger({
          id: hash,
          route: routeKey(opp.user, opp.debtAsset.address, opp.collateralAsset.address),
          sizeUsd: toUsd8Int(opp.debtToCoverUsd),
          gasUsd: gasUsd8,
          l1FeeUsd: l1FeeUsd8,
          flashFeeUsd: toUsd8Int(attemptContext.flashFeeUsd),
          netUsd: netUsd8,
          reason: input.reason === undefined || input.reason.trim() === '' ? fallbackReason : input.reason,
          ts: new Date(sentAt).toISOString(),
        });
      }
    };

    /**
     * Records what the chain proved, and nothing it did not.
     *
     * The intent's postings were the policy floor and the worst-case gas. This is
     * the actual: the profit the contract reported and the gas the receipt says
     * was burned. Neither is a forecast, so the books cannot drift on an estimate.
     */
    const post = (status: 'posted' | 'failed', mined: NonNullable<typeof receipt>, profit: bigint): void => {
      appendLedger({
        kind: 'outcome',
        id,
        action: 'liquidation',
        status,
        txHash: hash,
        postings: [
          ...doubleEntry({
            debit: custodyAccount(opp.debtAsset.symbol),
            credit: INCOME_ACCOUNT,
            currency: opp.debtAsset.symbol,
            amount: profit,
          }),
          ...doubleEntry({
            debit: GAS_ACCOUNT,
            credit: custodyAccount('ETH'),
            currency: 'ETH',
            amount: mined.gasUsed * mined.effectiveGasPrice + extraGasWei,
          }),
        ],
        ref: { user: opp.user, block: Number(mined.blockNumber), gasUsed: mined.gasUsed.toString() },
      });
    };

    if (receipt === undefined) {
      // No receipt is a known unknown: the transaction may still land, so the
      // books record the attempt and post nothing. `npm run reconcile` is what
      // turns that into a visible difference instead of a silent hope.
      appendLedger({
        kind: 'outcome',
        id,
        action: 'liquidation',
        status: 'unconfirmed',
        txHash: hash,
        reason: failure ?? 'receipt unavailable',
      });
      recordDirection(opp, false);
      appendTrade({ hash, opp, status: 'unconfirmed' });
      persistAttempt({
        netUsd: 0,
        block: Number(snapshotBlock),
        gasUsd: 0,
        l1FeeUsd: attemptContext.l1FeeUsd,
        reason: failure ?? 'receipt unavailable',
        audit: {
          cause: `receipt unavailable: ${failure ?? 'unknown'}`,
          change:
            'The attempt is recorded FAILED; no retry runs on the same opportunity and reconcile resolves the unknown.',
        },
      });
      await punishOrForgive(opp.user, failure ?? 'receipt unavailable', hash);
      return;
    }

    if (receipt.status !== 'success') {
      // A revert still burns gas, and gas is a real movement of operating funds.
      post('failed', receipt, 0n);
      const revertEthUsd8 = await ethUsd8();
      const revertEthUsd = revertEthUsd8 === undefined ? undefined : Number(revertEthUsd8) / 1e8;
      const revertGasUsd =
        revertEthUsd === undefined
          ? 0
          : (Number(receipt.gasUsed * receipt.effectiveGasPrice) * revertEthUsd) / 1e18;
      persistAttempt({
        netUsd: revertEthUsd === undefined ? -1 : -(revertGasUsd + attemptContext.l1FeeUsd),
        block: Number(receipt.blockNumber),
        gasUsd: revertGasUsd,
        l1FeeUsd: attemptContext.l1FeeUsd,
        reason: `reverted in block ${receipt.blockNumber}`,
        audit: {
          cause: `transaction reverted in block ${receipt.blockNumber}: ${hash}`,
          change:
            'The route gets its revert penalty (2 s pause, retired on the second); the attempt is recorded FAILED.',
        },
      });
      appendTrade({ hash, opp, status: 'revert', receipt, ethUsd8: revertEthUsd8 });
      // The route's own evidence: one revert buys a 2 s pause, two retire it.
      const revertedRoute = routeKey(opp.user, opp.debtAsset.address, opp.collateralAsset.address);
      const priorRoute = replay.get(revertedRoute);
      const revertsBefore = priorRoute?.reverts ?? 0;
      replay.reverted(revertedRoute, Date.now());
      if (priorRoute !== undefined && revertsBefore + 1 >= REPLAY_MAX_REVERTS) {
        recordReplayStop(
          priorRoute,
          priorRoute.attempts,
          'two_reverts',
          `route reverted ${revertsBefore + 1} times in a row; retiring it rather than paying for a third`,
        );
      }
      void emit(LOOP_PROJECT, 'revert', 'warn', opp.user, {
        txHash: hash,
        reason: `reverted in block ${receipt.blockNumber}`,
        twoRevertRule:
          revertsBefore + 1 >= REPLAY_MAX_REVERTS
            ? 'second of two: the route is retired'
            : 'first of two: the route pauses for 2 s',
      })
        .then((sent) => {
          if (!sent.ok) log.warn(`shared log revert row not written: ${sent.reason}`);
        })
        .catch((err: unknown) => {
          log.warn(`shared log revert row failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        });
      notifyKeeper(webhook, {
        kind: 'revert',
        subject: opp.user,
        detail: `block ${receipt.blockNumber} tx ${hash.slice(0, 12)}`,
      });
      recordDirection(opp, false);
      await punishOrForgive(opp.user, `reverted in block ${receipt.blockNumber}`, hash);
      return;
    }

    const confirmedEthUsd8 = await ethUsd8();
    const confirmedEthUsd = confirmedEthUsd8 === undefined ? undefined : Number(confirmedEthUsd8) / 1e8;
    const receiptGasUsd =
      confirmedEthUsd === undefined
        ? 0
        : (Number(receipt.gasUsed * receipt.effectiveGasPrice) * confirmedEthUsd) / 1e18;
    const extraGasUsd =
      confirmedEthUsd === undefined ? 0 : (Number(extraGasWei) * confirmedEthUsd) / 1e18;
    const l1FeeUsd = attemptContext.l1FeeUsd;
    const gasCostUsd =
      confirmedEthUsd === undefined ? 0 : receiptGasUsd + Math.max(0, extraGasUsd - l1FeeUsd);
    const persistSuccessAttempt = (profitRaw: bigint | undefined, reasonIfZero: string): void => {
      const profitUsd =
        profitRaw === undefined || opp.debtToCover === 0n
          ? 0
          : (Number(profitRaw) * opp.debtToCoverUsd) / Number(opp.debtToCover);
      const netUsd = confirmedEthUsd === undefined ? 0 : profitUsd - gasCostUsd - l1FeeUsd;
      const cause =
        confirmedEthUsd === undefined
          ? 'ETH/USD unavailable at confirmation, so net USD cannot be proven above zero'
          : profitRaw === undefined || profitRaw <= 0n
            ? reasonIfZero
            : `net USD ${netUsd.toFixed(4)} is zero or below after gas and L1 fee`;
      persistAttempt({
        netUsd,
        block: Number(receipt.blockNumber),
        gasUsd: gasCostUsd,
        l1FeeUsd,
        ...(netUsd <= 0
          ? {
              reason: cause,
              audit: {
                cause,
                change:
                  'The attempt is recorded FAILED; the route is re-priced before any repeat and no success is counted.',
              },
            }
          : {}),
      });
    };

    state = recordSuccess(state);
    saveState(state);
    hot.remove(opp.user);
    chase.delete(opp.user);
    tipLossStreak = 0;

    // A liquidation only partly closes a position, so the same borrower is often
    // still liquidatable in the next block. The win promotes its route; the next
    // tick re-reads it instead of waiting for a sweep to rediscover it.
    replay.remember(
      hotRoute(
        {
          user: opp.user,
          debtAsset: opp.debtAsset.address,
          collateralAsset: opp.collateralAsset.address,
          debtSymbol: opp.debtAsset.symbol,
          collateralSymbol: opp.collateralAsset.symbol,
          netUsd: opp.netUsd,
          chainId: cfg.chainId,
          venue: opp.loanSource ?? mode,
          size: opp.debtToCover.toString(),
        },
        Date.now(),
      ),
    );
    recordDirection(opp, true);

    // The flash loan is proven repaid by the transaction succeeding at all:
    // Balancer checks its balance in the same transaction and reverts otherwise.
    // What still has to be proven is that the profit reached this wallet.
    let payoutVerified: boolean | undefined;
    let payoutProfit: bigint | undefined;
    let payoutCollateral: bigint | undefined;
    let payoutFlashFee: bigint | undefined;
    if (mode === 'flash' && cfg.flashLiquidator !== undefined && wallet !== undefined) {
      const payout = findPayout(receipt.logs, cfg.flashLiquidator, opp.user);
      if (payout !== undefined) {
        confirmedPayouts.push({
          hash,
          asset: opp.debtAsset.address,
          profit: payout.profit,
          block: receipt.blockNumber,
        });
      }
      const otherProfit = confirmedPayouts
        .filter(
          (entry) =>
            entry.hash !== hash &&
            entry.asset.toLowerCase() === opp.debtAsset.address.toLowerCase() &&
            entry.block > snapshotBlock &&
            entry.block <= receipt.blockNumber,
        )
        .reduce((sum, entry) => sum + entry.profit, 0n);
      // The same address the pre-send snapshot came from. A failed read is
      // FAILED with its reason, never silently reused as the before balance.
      const payee = await payeeAddress();
      let balanceAfter = balanceBefore;
      let afterRead:
        | { ok: true; amount: string; source: string }
        | { ok: false; reason: string };
      if (payee === undefined) {
        afterRead = { ok: false, reason: 'contract owner could not be read after the receipt' };
      } else {
        try {
          const value = await client.readContract({
            address: opp.debtAsset.address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [payee],
          });
          balanceAfter = value;
          afterRead = {
            ok: true,
            amount: value.toString(),
            source: 'eth_call balanceOf(owner) after receipt',
          };
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message.split('\n')[0] ?? String(err) : String(err);
          log.warn(`could not read the payout balance: ${reason}`);
          afterRead = { ok: false, reason };
        }
      }

      const verdict = verifyPayout({
        payout,
        requestedDebt: opp.debtToCover,
        minProfit: minProfitUnits(policy, opp),
        balanceBefore,
        balanceAfter,
        otherProfit,
        maxFlashFeeBps: policy.maxFlashFeeBps,
        ...(payee === undefined ? {} : { payee }),
        ...(cfg.ownerAddress === undefined ? {} : { expectedOwner: cfg.ownerAddress }),
      });
      const outcome = payoutOutcome(verdict);
      const booked = bookedProfit(payout, verdict);
      payoutVerified = verdict.ok;
      // Profit counts only after the owner-wallet delta proves the gain is his.
      // An unverified receipt books no profit, so reports cannot count it.
      payoutProfit = verdict.ok && payout !== undefined ? booked : undefined;
      payoutCollateral = payout?.collateralSeized;
      payoutFlashFee = payout?.flashFee;
      post('posted', receipt, booked);

      const payoutOwner = payee ?? cfg.ownerAddress;
      if (payoutOwner === undefined) {
        const reason = 'payout ledger row not written: owner wallet address is unknown';
        log.error(reason);
        appendAudit({ event: 'payout_row_failed', txHash: hash, error: reason });
        notify('error', 'payout ledger row failed', { hash, error: reason });
      } else {
        try {
          const row = buildPayoutRow({
            id,
            txHash: hash,
            ownerWallet: payoutOwner,
            payout,
            requestedDebt: opp.debtToCover,
            minProfit: minProfitUnits(policy, opp),
            maxFlashFeeBps: policy.maxFlashFeeBps,
            balanceBefore: {
              ok: true,
              amount: balanceBefore.toString(),
              source: 'eth_call balanceOf(owner) before send',
            },
            balanceAfter: afterRead,
            otherProfit,
            ...(cfg.ownerAddress === undefined ? {} : { expectedOwner: cfg.ownerAddress }),
            readAtLosAngeles: losAngelesTime(new Date()),
          });
          writePayoutRow(row);
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message.split('\n')[0] ?? String(err) : String(err);
          log.error(`payout ledger row FAILED for ${hash}: ${reason}`);
          appendAudit({ event: 'payout_row_failed', txHash: hash, error: reason });
          notify('error', 'payout ledger row failed', { hash, error: reason });
        }
      }

      appendAudit({
        event: 'payout',
        user: opp.user,
        txHash: hash,
        verified: verdict.ok,
        reason: verdict.reason ?? null,
        profit: payout === undefined ? null : payout.profit.toString(),
        bookedProfit: booked.toString(),
        flashFee: payout === undefined ? null : payout.flashFee.toString(),
        debtCovered: payout === undefined ? null : payout.debtCovered.toString(),
        checks: verdict.checks,
        failed: outcome.failed,
        fault: outcome.fault,
      });
      persistSuccessAttempt(payoutProfit, 'confirmed transaction reported no payout profit');

      if (outcome.alert) {
        log.error(`payout unverified for ${opp.user}: ${verdict.reason}`);
        notify('error', 'payout could not be verified', {
          user: opp.user,
          hash,
          reason: verdict.reason,
          failed: outcome.failed,
          fault: outcome.fault,
        });
        // A shortfall is money already earned or lost: the transaction is final,
        // so halting over it would only forfeit the next liquidation — three wins
        // would end the run. Only a structural anomaly, a receipt that does not
        // describe the transaction we sent, counts as an execution fault.
        if (outcome.fault && policy.requirePayoutVerification) {
          state = recordFailure(policy, state);
          saveState(state);
          if (state.halted) {
            notify('error', 'halting after an unverified payout', {
              failures: state.consecutiveFailures,
              hash,
            });
          }
          return;
        }
      }
    } else {
      // Direct funding is refused live by policy.requireFlashFunding, so this is a
      // dry-run-only path; if a send ever happens here, its gas is still real.
      post('posted', receipt, 0n);
      persistSuccessAttempt(0n, 'direct-funded send confirmed with no flash payout');
    }

    appendAudit({
      event: 'executed',
      user: opp.user,
      txHash: hash,
      block: Number(receipt.blockNumber),
      gasUsed: receipt.gasUsed.toString(),
      payoutVerified: payoutVerified ?? null,
      profit: payoutProfit === undefined ? null : payoutProfit.toString(),
    });
    const trade = appendTrade({
      hash,
      opp,
      status: 'success',
      receipt,
      profitRaw: payoutProfit,
      flashFeeRaw: payoutFlashFee,
      ethUsd8: confirmedEthUsd8,
    });
    if (trade === undefined) {
      log.error(`fee ledger rows NOT written for ${hash}: the trade audit line could not be recorded`);
      notify('error', 'fee ledger write failed', { hash, error: 'trade audit line missing' });
    } else {
      fileFeeLedger(
        { seq: sentSeq, ts: new Date(sentAt).toISOString(), hash, user: opp.user },
        trade,
      );
    }
    log.section('SENDS');
    log.success(`liquidation confirmed in block ${receipt.blockNumber}`, {
      user: opp.user,
      hash,
      gasUsed: receipt.gasUsed.toString(),
      payoutVerified: payoutVerified ?? 'n/a (not flash)',
      profit: payoutProfit === undefined ? undefined : payoutProfit.toString(),
    });
    void emit(LOOP_PROJECT, 'fill', 'info', opp.user, {
      txHash: hash,
      path: `${opp.debtAsset.symbol}>${opp.collateralAsset.symbol}`,
      amountIn: opp.debtToCover.toString(),
      amountOut: (payoutCollateral ?? 0n).toString(),
      gasUsed: receipt.gasUsed.toString(),
      profit: (payoutProfit ?? 0n).toString(),
    })
      .then((sent) => {
        if (!sent.ok) log.warn(`shared log fill row not written: ${sent.reason}`);
      })
      .catch((err: unknown) => {
        log.warn(`shared log fill row failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      });
    notify('info', 'liquidation executed', {
      user: opp.user,
      debtUsd: Number(opp.debtToCoverUsd.toFixed(2)),
      netUsd: Number(opp.netUsd.toFixed(2)),
      payoutVerified: payoutVerified ?? null,
    });

    // Hit it again now, not on the next sweep. The attempt succeeded and every
    // gate passed, so its route is promoted and the replay starts at once. The
    // outstanding bid is cleared first so this immediate pass is not refused by
    // its own just-confirmed transaction. The pass re-reads the position and
    // builds a fresh quote; a stale quote is never reused.
    outstanding.delete(opp.user);
    void replayPass().catch((err: unknown) => {
      log.warn(`replay pass failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });
  };

  /**
   * True while the swap pause holds. One line per repeat window, not one per tick.
   */
  const swapsPaused = (): boolean => {
    const pause = readSwapPause();
    if (!pause.paused) return false;
    const now = Date.now();
    if (decisionLog.shouldLog('swap-pause', 'skip', pause.reason, now)) {
      log.warn(`swaps are paused on this host (${pause.reason}); no route is selected and no loan is taken`);
      appendAudit({ event: 'skip', reason: `swaps paused: ${pause.reason}`, rule: 'swap-pause' });
    }
    return true;
  };

  /** One nonce, one submission: claimed while a bundle could still land. */
  const bundleNonces = new NonceBook();

  /**
   * Submits the pre-signed payload as a bundle to both permissionless relays.
   *
   * The payment is a transfer to the last block's fee recipient, signed here
   * with the next nonce: a bundle cannot tip its way in, it pays the builder.
   * The relays are the read-only public endpoints; neither needs an account.
   *
   * A refused guard returns nothing and the caller's normal path is used. Every
   * relay answer is recorded in the audit chain, FAILED included.
   */
  const sendBundle = async (
    prepared: PreparedLiquidation,
    opp: Opportunity,
    l1Usd = 0,
  ): Promise<{ hash: Hex; spendGasUsd: number; extraGasWei: bigint; attempt: AttemptContext }> => {
    const target = cfg.flashLiquidator;
    if (target === undefined) throw new Error('bundle send without FLASH_LIQUIDATOR');
    const lender = lenderForGuard(opp);
    if (lender === undefined) {
      throw new Error(
        `bundle refused (lender_capacity): the opportunity names no known flash lender (${opp.loanSource ?? 'none'}) for chain ${cfg.chainId}`,
      );
    }
    const parent = await client.getBlock({ blockTag: 'latest', includeTransactions: false }).catch((err: unknown) => {
      log.warn(
        `bundle: cannot read the parent block, nothing is sent: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      return undefined;
    });
    if (parent === undefined) throw new Error('bundle: parent block unreadable');
    const recipient = resolveFeeRecipient({ miner: parent.miner });
    if (!recipient.ok) throw new Error(`bundle refused: ${recipient.reason}`);
    const payTo = recipient.address;
    const targetBlock = Number(parent.number) + 1;
    const window = bundleWindow({
      signedBlock: prepared.signedBlock ?? -1,
      targetBlock,
      signedAt: prepared.signedAt,
      now: Date.now(),
      ttlMs: cfg.armTtlMs,
    });
    if (!window.ok) throw new Error(`bundle refused: ${window.reason}`);

    const ethUsd = await reader.ethUsd();
    const bid = bundleBid({
      netProfitUsd: opp.netUsd,
      ethUsd,
      floorUsd: requiredNetProfitUsd(
        opp.gasUsd + (opp.l1FeeUsd ?? 0),
        policy.minProfitOverGasUsd,
      ),
      shareBps: cfg.bundleProfitShareBps,
      capWei: cfg.bundleMaxBidWei,
    });
    if (!bid.ok) throw new Error(`bundle refused: ${bid.reason}`);
    if (wallet === undefined) throw new Error('bundle send without a wallet');
    const paymentGasUsd = gasUsd(BUNDLE_PAYMENT_GAS, prepared.bid.maxFeePerGas, ethUsd);
    // The whole bundle spend: execution gas, the builder payment and the gas to
    // send it, plus the L1 data fee. Checking execution gas alone lets a bundle
    // pass maxGasUsd or maxDailyGasUsd while spending more than either.
    const spend = checkCaps(
      policy,
      { debtUsd: opp.debtToCoverUsd, gasUsd: prepared.bid.worstCaseGasUsd + bid.bidUsd + paymentGasUsd + l1Usd },
      state,
    );
    if (!spend.ok) throw new Error(`bundle refused (${spend.rule}): ${spend.reason}`);
    bundleNonces.expire(Number(parent.number));
    if (!bundleNonces.claim(prepared.nonce, Date.now(), targetBlock)) {
      throw new Error(
        `bundle refused: nonce ${prepared.nonce} is already claimed for a submission at block ${bundleNonces.holder(prepared.nonce)?.block ?? 0}`,
      );
    }

    // The payment is a transfer to the builder that built the last block, signed
    // with the next nonce. A bundle pays its builder; it does not tip.
    const payment = await wallet.account.signTransaction(
      paymentTx({
        feeRecipient: payTo,
        bidWei: bid.bidWei,
        gas: 21_000n,
        maxFeePerGas: prepared.bid.maxFeePerGas,
        maxPriorityFeePerGas: 0n,
        nonce: prepared.nonce + 1,
        chainId: cfg.chainId,
      }),
    );
    const body = bundleBody({ txs: [prepared.serialized, payment], targetBlock });

    // Every check `act()` ran before its send runs here too, before the relay is
    // contacted: the chain, the contract and its code, the operator role, the
    // nonce, the gas, and an `eth_call` of the signed call at the target block.
    // The record carries the milliseconds each check took.
    const account = wallet.account;
    const gasBid = prepared.gasBid ?? cfg.gasLimit;
    const guarded = await guardedSubmit({
      preflight: async () =>
        preSendPreflight({
          expectedChainId: cfg.chainId,
          contract: target,
          ...(cfg.flashLiquidatorCodeHash === undefined ? {} : { expectedCodeHash: cfg.flashLiquidatorCodeHash }),
          operatorContract: target,
          signer: account.address,
          payloadNonce: prepared.nonce,
          gasCostWei: bundleCostWei({ bidWei: bid.bidWei, gasBid, maxFeePerGas: prepared.bid.maxFeePerGas }),
          reserveWei: cfg.minSignerEthWei,
          lender,
          targetBlock,
          simulate: async () => {
            const answer = await client.call({
              account,
              to: target,
              data: prepared.data ?? '0x',
              blockNumber: BigInt(targetBlock),
            });
            return answer.data ?? '0x';
          },
          reads: keeperPreSendReads(client),
        }),
      post: () =>
        submitBundle({
          relays: BUNDLE_RELAYS,
          body,
          now: () => Date.now(),
          post: (relay, payload) => postBundleRelay(relay, payload),
          onError: (relay, message) => log.error(`bundle: ${relay} FAILED: ${message}`),
        }),
    });

    if (!guarded.posted) {
      // One record per refusal, the same shape as the accepted event, so one
      // reader sees every attempt and why it stopped.
      appendAudit({
        event: 'bundle',
        block: targetBlock,
        nonce: prepared.nonce,
        digest: prepared.digest,
        gasBid: gasBid.toString(),
        bidWei: bid.bidWei.toString(),
        bidUsd: Number(bid.bidUsd.toFixed(4)),
        feeRecipient: payTo,
        paymentWei: bid.bidWei.toString(),
        relays: [],
        accepted: false,
        refused: guarded.record.code,
        reason: guarded.record.failed ?? '',
        preflightMs: guarded.record.ms,
        preflightChecks: guarded.record.checks,
        slowest: guarded.record.slowest,
        included: false,
        builder: '',
        gasUsed: '',
      });
      bundleNonces.release(prepared.nonce);
      throw new Error(
        `bundle refused before the relay (${guarded.record.code}): ${guarded.record.failed ?? 'unknown'}`,
      );
    }
    const answers = guarded.answers;
    const accepted = answers.some((answer) => answer.status === 'accepted');
    appendAudit({
      event: 'bundle',
      block: targetBlock,
      nonce: prepared.nonce,
      digest: prepared.digest,
      gasBid: gasBid.toString(),
      bidWei: bid.bidWei.toString(),
      bidUsd: Number(bid.bidUsd.toFixed(4)),
      feeRecipient: payTo,
      paymentWei: bid.bidWei.toString(),
      relays: answers,
      accepted,
      preflightMs: guarded.record.ms,
      preflightChecks: guarded.record.checks,
      slowest: guarded.record.slowest,
      included: false,
      builder: '',
      gasUsed: '',
    });
    if (!accepted) {
      bundleNonces.release(prepared.nonce);
      throw new Error(
        `no relay accepted the bundle: ${answers
          .map((answer) => `${answer.relay} ${answer.status}${answer.error === undefined ? '' : ` (${answer.error})`}`)
          .join(', ')}`,
      );
    }
    log.info(`bundle accepted by ${answers.filter((answer) => answer.status === 'accepted').length} relay(s) for block ${targetBlock}`, {
      bidWei: bid.bidWei.toString(),
      bidUsd: Number(bid.bidUsd.toFixed(4)),
      feeRecipient: payTo,
      relays: answers.map((answer) => `${answer.relay.split('//')[1] ?? answer.relay}: ${answer.status}`),
    });
    const extraGasWei = bid.bidWei + BUNDLE_PAYMENT_GAS * prepared.bid.maxFeePerGas;
    const attempt = buildAttemptContext({
      path: 'bundle',
      chain: cfg.chainId,
      block: targetBlock,
      quoteTime: new Date(prepared.signedAt).toISOString(),
      gasUsd: prepared.bid.worstCaseGasUsd + bid.bidUsd + paymentGasUsd,
      l1FeeUsd: 0,
      user: opp.user,
      debtSymbol: opp.debtAsset.symbol,
      collateralSymbol: opp.collateralAsset.symbol,
      debtToCover: opp.debtToCover,
      debtToCoverUsd: opp.debtToCoverUsd,
      grossBonusUsd: opp.grossBonusUsd,
      slippageUsd: opp.slippageUsd,
      flashFeeBps: opp.flashFeeBps,
      swapFeeBps: opp.swapFeeBps,
    });
    return {
      hash: prepared.digest,
      spendGasUsd: prepared.bid.worstCaseGasUsd + bid.bidUsd + paymentGasUsd,
      extraGasWei,
      attempt,
    };
  };

  /** Returns how many decision lines were actually emitted, for the tick log. */
  const actOn = async (
    found: Opportunity[],
    simulate: boolean,
    hook?: (opp: Opportunity, rule: string, reason: string) => void,
  ): Promise<number> => {
    // The local swap pause, and nothing after it runs while it holds: no route is
    // selected, no loan is taken, nothing is signed. The file is set by
    // `npm run repair` and only a person removes it.
    if (swapsPaused()) return 0;
    if (found.length === 0) return 0;
    const ordered = rankByBonus(found);
    // An unreadable gas price is not "free gas". Falling back to zeros would
    // pass every fee ceiling and inflate net profit, so this tick refuses to
    // act instead, and says why in the audit chain.
    const gas = await reader.gasPrice().catch((err: unknown) => {
      const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
      log.warn(`gas price unreadable — not acting on ${ordered.length} opportunit(ies) this tick: ${message}`);
      appendAudit({ event: 'gas_unavailable', opportunities: ordered.length, error: message });
      notify('warn', 'gas price unreadable, opportunities skipped this tick', { error: message });
      notifyKeeper(webhook, { kind: 'gas_problem', subject: 'gas price', detail: message });
      const first = ordered[0];
      if (first !== undefined) hook?.(first, 'gas_unavailable', message);
      return undefined;
    });
    if (gas === undefined) return 0;
    const now = Date.now();

    let emitted = 0;
    const viable: Opportunity[] = [];
    for (const opp of ordered) {
      const decision = evaluate(policy, opp, state, {
        gwei: gas.gwei,
        now,
        funding: mode,
        dryRun: cfg.dryRun,
        sanctioned: sanctionsList === undefined ? undefined : isSanctioned,
      });
      const kind = decision.allowed ? 'candidate' : 'skip';
      const rule = decision.allowed ? 'allowed' : decision.rule ?? 'policy';

      // A position that stays liquidatable is re-read every tick. Its decision
      // is logged and audited once per repeat window, not once per tick.
      const shouldLog = decisionLog.shouldLog(opp.user, kind, rule, now);

      if (decision.allowed) {
        viable.push(opp);
        if (shouldLog) {
          emitted += 1;
          log.info(`CANDIDATE ${describe(opp)}`);
          notifyKeeper(webhook, {
            kind: 'liquidation_found',
            subject: opp.user,
            detail: `HF ${opp.healthFactor.toFixed(4)} net ${usd(opp.netUsd)}`,
          });
          appendAudit({
            event: 'candidate',
            user: opp.user,
            netUsd: opp.netUsd,
            debtUsd: opp.debtToCoverUsd,
            rule,
          });
        }
      } else {
        hook?.(opp, rule, decision.reason ?? 'policy rejected');
        if (shouldLog) {
          emitted += 1;
          log.info(`SKIP ${describe(opp)} — ${decision.reason ?? 'policy rejected'}`);
          appendAudit({
            event: 'skip',
            user: opp.user,
            reason: decision.reason ?? 'policy rejected',
            rule,
          });
        }
      }
    }
    if (viable.length === 0) return emitted;

    if (cfg.dryRun) {
      if (!simulate) return emitted;
      for (const opp of viable.slice(0, MAX_SIMULATIONS)) {
        try {
          await act(cfg, client, wallet, { policy, state }, opp, false, undefined, allowlist);
        } catch (err) {
          const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
          log.warn(`[dry run] ${message}`);
          hook?.(opp, 'simulation', message);
        }
      }
      return emitted;
    }

    if (wallet === undefined) {
      const reason = 'live mode without a wallet — nothing can be sent';
      log.warn(reason);
      const first = viable[0];
      if (first !== undefined) {
        fileRefusedAttempt(first, 'wallet', reason);
        hook?.(first, 'wallet', reason);
      }
      return emitted;
    }

    const best = viable[0];
    if (best === undefined || sending || inFlight.has(best.user) || outstanding.has(best.user)) return emitted;

    // S3 live gate: no live send leaves without a passed, unsuperseded council
    // trade for this chain and this keeper target. A missing or unreadable vote
    // is refused, never treated as consent.
    if (opts.councilGate !== undefined) {
      let council: CouncilGateResult;
      try {
        council = await opts.councilGate({
          chainId: cfg.chainId,
          user: best.user,
          debtAsset: best.debtAsset.address,
          collateralAsset: best.collateralAsset.address,
        });
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? 'unknown') : String(err);
        council = { ok: false, code: 'S3_COUNCIL_READ_FAILED', reason: message };
      }
      if (!council.ok) {
        const reason = `council gate ${council.code}: ${council.reason}`;
        log.info(`SKIP ${describe(best)} — ${reason}`);
        appendAudit({ event: 'refused', rule: 'council', user: best.user, reason, code: council.code });
        notifyKeeper(webhook, { kind: 'send_refused', subject: best.user, detail: reason });
        fileRefusedAttempt(best, 'council', reason);
        hook?.(best, 'council', reason);
        return emitted;
      }
      appendAudit({
        event: 'council_approved',
        user: best.user,
        proposalId: council.proposalId,
        changeHash: council.changeHash,
        yes: council.yes,
        quorum: council.quorum,
      });
    }

    // The contract pays its immutable owner, not the signer: policy requires those
    // to be different addresses, so reading this wallet's balance would show a zero
    // delta on every success and halt the keeper after three wins. Refuse to send
    // blind when the payee cannot be read.
    const payee = mode === 'flash' ? await payeeAddress() : undefined;
    if (mode === 'flash' && payee === undefined) {
      const reason = 'the contract owner could not be read, so the payout cannot be checked; refusing to send blind';
      log.error(`send REFUSED (payee): ${reason}`);
      appendAudit({ event: 'refused', rule: 'payee', user: best.user, reason });
      notifyKeeper(webhook, { kind: 'balance_problem', subject: 'contract owner', detail: reason });
      fileRefusedAttempt(best, 'payee', reason);
      hook?.(best, 'payee', reason);
      return emitted;
    }

    // Payout is reconciled against that balance, so a send without a pre-send
    // snapshot could not be verified afterwards. Refuse to send blind.
    let balanceBefore: bigint | undefined = 0n;
    let snapshotBlock = 0n;
    if (mode === 'flash' && wallet !== undefined && payee !== undefined) {
      // The snapshot block and the before-balance read must name one block: the
      // other-profit filter counts confirmed payouts above snapshotBlock, so an
      // unpinned read can take in a payout that landed after the block read. A
      // failed block read refuses the send instead of falling back to zero or
      // a stale head.
      const head = await client.getBlockNumber().catch((err: unknown) => {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
        const reason = `cannot read the block for the payout snapshot, refusing to send: ${message}`;
        log.warn(reason);
        notifyKeeper(webhook, { kind: 'balance_problem', subject: 'payout snapshot block', detail: message });
        fileRefusedAttempt(best, 'balance', reason);
        hook?.(best, 'balance', message);
        return undefined;
      });
      if (head === undefined) {
        balanceBefore = undefined;
      } else {
        snapshotBlock = head;
        balanceBefore = await client
          .readContract({
            address: best.debtAsset.address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [payee],
            blockNumber: snapshotBlock,
          })
          .catch((err: unknown) => {
            const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
            const reason = `cannot read the payout balance before sending, refusing to send: ${message}`;
            log.warn(reason);
            notifyKeeper(webhook, { kind: 'balance_problem', subject: 'payout balance', detail: message });
            fileRefusedAttempt(best, 'balance', reason);
            hook?.(best, 'balance', message);
            return undefined;
          });
      }
    }
    if (balanceBefore === undefined) return emitted;

    sending = true;
    inFlight.add(best.user);
    try {
      // The budget is charged only once a hash proves the transaction was
      // broadcast. A simulation-time failure — usually a lost race — spends no
      // gas, so charging it would burn the day's budget for nothing.
      const charge = (fee: FeeBid, via: 'armed' | 'simulated') => (sent: ActResult) => {
        // Charge what the send path returned: the worst case actually signed,
        // plus the L1 data fee, plus any bundle builder payment and its gas.
        state = recordSend(state, best, Date.now(), sent.spendGasUsd);
        saveState(state);
        appendAudit({
          event: 'send',
          user: best.user,
          via,
          debtUsd: best.debtToCoverUsd,
          netUsd: best.netUsd,
          tipGwei: weiToGwei(fee.maxPriorityFeePerGas),
          maxFeeGwei: weiToGwei(fee.maxFeePerGas),
          worstCaseNetUsd: fee.worstCaseNetUsd,
        });
      };

      /**
       * Writes the proposal before it becomes a transaction.
       *
       * The postings are the authorisation, not a forecast: the policy profit
       * floor and the worst-case gas the bid allows. An intent posts nothing, so
       * an estimate can never move the books — only the outcome does.
       */
      const propose = (fee: FeeBid): string => {
        const id = `liq:${best.user.toLowerCase()}:${Date.now().toString(36)}`;
        appendLedger({
          kind: 'intent',
          id,
          action: 'liquidation',
          postings: [
            ...doubleEntry({
              debit: custodyAccount(best.debtAsset.symbol),
              credit: INCOME_ACCOUNT,
              currency: best.debtAsset.symbol,
              amount: minProfitUnits(policy, best),
            }),
            ...doubleEntry({
              debit: GAS_ACCOUNT,
              credit: custodyAccount('ETH'),
              currency: 'ETH',
              amount: fee.maxFeePerGas * cfg.gasLimit,
            }),
          ],
          ref: {
            user: best.user,
            debtUsd: best.debtToCoverUsd,
            netUsd: best.netUsd,
            basis: 'policy profit floor and worst-case gas, not a forecast',
          },
        });
        return id;
      };

      /** A proposal that produced no transaction is closed, so it never looks pending. */
      const discard = (id: string, reason: string): void => {
        appendLedger({ kind: 'void', id, action: 'liquidation', reason });
      };

      /**
       * Intent, then broadcast. A hash is the only proof a transaction exists, so
       * an intent that produced none is voided rather than left open forever.
       */
      const broadcast = async (
        fee: FeeBid,
        via: 'armed' | 'simulated',
        send: (l1Usd: number, l1Wei: bigint) => Promise<ActResult | undefined>,
        /** The signed bytes, when they exist before the send (the armed path). */
        signedPayload?: Hex,
      ): Promise<{ hash: Hex; id: string; extraGasWei: bigint; attempt?: AttemptContext } | undefined> => {
        // A pre-signed payload was authorised against the state at signing time;
        // sends charged since then can have moved the day's budget under it, and
        // the payload itself carries its own worst-case gas. Both are re-checked
        // against the bid about to be broadcast, not the estimate that chose it,
        // and the L1 data fee is part of what the budget has to hold.
        let l1Usd = 0;
        let l1Wei = 0n;
        if (signedPayload !== undefined) {
          const reading = await readL1FeeUsd(client, signedPayload, fee.ethUsd, cfg.chainId);
          if (reading.source === 'fallback') {
            log.warn(`cannot read the L1 fee (${reading.reason ?? 'unknown'}); charging the ${reading.usd} USD fallback`);
          }
          l1Usd = reading.usd;
          l1Wei = reading.wei;
        }
        // Fire guardrails (m374): the live sender refuses unless every rule
        // holds. A refusal writes audit, refused attempt and failure record
        // rows, and no send runs.
        const nowMs = Date.now();
        let operatorBalanceWei: bigint;
        try {
          operatorBalanceWei = await client.getBalance({ address: wallet.account.address });
        } catch (err) {
          const reason = `fire guardrail balance read failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
          log.error(`send REFUSED (gas_cap): ${reason}`);
          appendAudit({ event: 'refused', rule: 'gas-caps', code: 'gas_cap', user: best.user, reason });
          notifyKeeper(webhook, { kind: 'balance_problem', subject: 'operator balance', detail: reason });
          fileRefusedAttempt(best, 'gas_cap', reason);
          hook?.(best, 'gas_cap', reason);
          return undefined;
        }
        const lenderGuard = best.loanSource === undefined ? undefined : lenderSourceFor(cfg.chainId, best.loanSource);
        const walletBalanceUsd = (Number(operatorBalanceWei) / 1e18) * fee.ethUsd;
        const fire = evaluateKeeperLiveSend({
          nowMs,
          argv: process.argv,
          env: { ...process.env, DRY_RUN: cfg.dryRun ? 'true' : 'false' },
          dryRun: cfg.dryRun,
          chenzoConfirmed: opts.chenzoConfirmed === true || process.argv.includes('--confirm'),
          stopFlag: killSwitchEngaged(),
          heartbeatAgeMs: nowMs - lastHeartbeat,
          operatorBalanceWei,
          ethUsd: fee.ethUsd,
          attemptGasUsd: fee.worstCaseGasUsd,
          gasUsdToday: state.gasUsdToday ?? 0,
          routeAllowed: mode !== 'flash' ? true : best.swapPath !== undefined || (allowlist?.allowed.length ?? 0) > 0,
          lenderAllowed: lenderGuard !== undefined && lenderGuard.contractSupport,
          lenderDocsIngested: lenderGuard !== undefined,
          forkDryRunPassed: best.ticketUsd !== undefined && best.depthUsd !== undefined,
          profitRecipient: undefined,
          owner: cfg.ownerAddress ?? '',
          sizeUsd: best.debtToCoverUsd,
          poolDepthUsd: best.depthUsd,
          lenderLimitUsd: best.hardCapUsd,
          sizeMultiplier: 1,
          health: walletBalanceUsd < fee.worstCaseGasUsd ? 'dead' : 'alive',
          consecutiveFailures: state.consecutiveFailures,
          pairBlacklisted: false,
        });
        if (!fire.ok) {
          const reason = `fire guardrail ${fire.rule} (${fire.code}): ${fire.reason}`;
          log.error(`send REFUSED (${fire.code}): ${reason}`);
          appendAudit({ event: 'refused', rule: fire.rule, code: fire.code, user: best.user, reason });
          notifyKeeper(webhook, { kind: 'send_refused', subject: best.user, detail: reason });
          fileRefusedAttempt(best, fire.code, reason);
          try {
            mkdirSync('state/runner', { recursive: true });
            const record = failureRecordFor({
              nowMs,
              code: fire.code,
              reason,
              pairKey: `${best.debtAsset.symbol}/${best.collateralAsset.symbol}`,
              health: 'alive',
            });
            appendFileSync('state/runner/failures.jsonl', `${JSON.stringify(record)}\n`);
          } catch (err) {
            log.error(`FAILED fire guardrail failure record: ${err instanceof Error ? err.message : String(err)}`);
          }
          hook?.(best, fire.rule, reason);
          return undefined;
        }
        const spend = checkCaps(
          policy,
          { debtUsd: best.debtToCoverUsd, gasUsd: fee.worstCaseGasUsd + l1Usd },
          state,
        );
        if (!spend.ok) {
          log.info(`SKIP ${describe(best)} — ${spend.reason}`);
          appendAudit({ event: 'skip', user: best.user, reason: spend.reason, rule: spend.rule });
          notifyKeeper(webhook, {
            kind: 'send_refused',
            subject: best.user,
            detail: `${spend.rule}: ${spend.reason}`,
          });
          // The armed path falls back to a fresh simulated bid below, so only
          // the simulated path's cap refusal ends the attempt here.
          if (via === 'simulated') fileRefusedAttempt(best, spend.rule, spend.reason);
          hook?.(best, spend.rule, spend.reason);
          return undefined;
        }
        const id = propose(fee);
        let sent: ActResult | undefined;
        try {
          sent = await sendAndCharge(() => send(l1Usd, l1Wei), charge(fee, via));
        } catch (err) {
          const message = err instanceof Error ? (err.message.split('\n')[0] ?? 'unknown') : String(err);
          discard(id, `send failed: ${message}`);
          throw err;
        }
        if (sent === undefined) {
          const reason = 'not broadcast: the send path returned without a hash';
          discard(id, reason);
          if (via === 'simulated') fileRefusedAttempt(best, 'not_broadcast', reason);
          return undefined;
        }
        return { hash: sent.hash, id, extraGasWei: sent.extraGasWei ?? 0n, attempt: sent.attempt };
      };

      let sent: { hash: Hex; id: string; extraGasWei: bigint; attempt?: AttemptContext } | undefined;

      // Fast path: the transaction was signed before the threshold was crossed,
      // so only a broadcast is left. It is checked against the read that just
      // decided to act, and dropped rather than forced when it can no longer be
      // valid — a stale payload must not cost a reverted block.
      const prepared = armed?.user === best.user ? armed : undefined;
      // Re-read the contract's allowlist and validate the payload before the
      // bundle threshold gate: an unusable armed payload is not armed, so an
      // entry above the threshold cannot pass the gate and fall back to act().
      let armedUse: { ok: boolean } = { ok: false };
      let armedDrop = '';
      if (prepared !== undefined) {
        const path = await armedPathAllowed(client, cfg, prepared);
        const verdict = armedStillValid(
          prepared,
          {
            healthFactor: best.healthFactor,
            debtToCoverUsd: best.debtToCoverUsd,
            pathAllowed: path.ok,
          },
          Date.now(),
          cfg.armTtlMs,
        );
        if (!path.ok) armedDrop = path.reason;
        else if (!verdict.ok) armedDrop = 'armed payload is no longer valid (expired, health recovered, debt changed or path revoked)';
        if (armedDrop !== '') log.info(`pre-signed payload dropped: ${armedDrop}`);
        armedUse = verdict;
      }
      // m341 entry policy: an entry above the net threshold must use the
      // same-block bundle. With BUNDLE_SEND off or no usable armed payload it
      // is refused here, never sent by the plain path.
      const bundleGate = bundleEntryGate({
        netUsd: best.netUsd,
        thresholdUsd: cfg.bundleAboveNetUsd ?? policy.bundleAboveNetUsd,
        bundleSend: cfg.bundleSend,
        bundleArmed: prepared !== undefined && armedUse.ok,
      });
      if (!bundleGate.ok) {
        const rule = bundleGate.rule ?? 'bundleRequired';
        const reason = bundleGate.reason ?? 'entry above the bundle threshold cannot skip the same-block bundle';
        log.info(`SKIP ${describe(best)} — ${reason}`);
        appendAudit({ event: 'skip', user: best.user, reason, rule });
        notifyKeeper(webhook, { kind: 'send_refused', subject: best.user, detail: `${rule}: ${reason}` });
        fileRefusedAttempt(best, rule, reason);
        hook?.(best, rule, reason);
        return emitted;
      }
      if (prepared !== undefined) {
        if (armedUse.ok) {
          log.info('pre-signed send', {
            user: best.user,
            nonce: prepared.nonce,
            ageMs: Date.now() - prepared.signedAt,
            tipGwei: weiToGwei(prepared.bid.maxPriorityFeePerGas),
          });
          sent = await broadcast(
            prepared.bid,
            'armed',
            async (l1Usd, l1Wei) => {
              // BUNDLE_SEND picks the relay path; off, the old broadcast stands.
              if (cfg.bundleSend) {
                const bundle = await sendBundle(prepared, best, l1Usd);
                return {
                  ...bundle,
                  spendGasUsd: bundle.spendGasUsd + l1Usd,
                  extraGasWei: bundle.extraGasWei + l1Wei,
                  attempt: { ...bundle.attempt, l1FeeUsd: l1Usd },
                };
              }
              const lender = lenderForGuard(best);
              if (lender === undefined) {
                throw new Error(
                  `send refused (lender_capacity): the opportunity names no known flash lender (${best.loanSource ?? 'none'}) for chain ${cfg.chainId}`,
                );
              }
              await preSendPreparedGuard({
                expectedChainId: cfg.chainId,
                contract: cfg.flashLiquidator,
                ...(cfg.flashLiquidatorCodeHash === undefined ? {} : { expectedCodeHash: cfg.flashLiquidatorCodeHash }),
                signer: wallet.account.address,
                nonce: prepared.nonce,
                gasBid: prepared.gasBid,
                gasLimit: cfg.gasLimit,
                maxFeePerGas: prepared.bid.maxFeePerGas,
                reserveWei: cfg.minSignerEthWei,
                lender,
                simulate: async (contract) => {
                  const answer = await client.call({
                    account: wallet.account,
                    to: contract,
                    data: prepared.data ?? '0x',
                  });
                  return answer.data ?? '0x';
                },
                reads: keeperPreSendReads(client),
              });
              // The wallet carries the write transport: on mainnet that is the
              // single Flashbots Protect endpoint, never the read RPCs.
              const hash = await wallet.sendRawTransaction({ serializedTransaction: prepared.serialized });
              const attempt = buildAttemptContext({
                path: 'simulated',
                chain: cfg.chainId,
                block: 0,
                quoteTime: new Date(prepared.signedAt).toISOString(),
                gasUsd: prepared.bid.worstCaseGasUsd,
                l1FeeUsd: l1Usd,
                user: best.user,
                debtSymbol: best.debtAsset.symbol,
                collateralSymbol: best.collateralAsset.symbol,
                debtToCover: best.debtToCover,
                debtToCoverUsd: best.debtToCoverUsd,
                grossBonusUsd: best.grossBonusUsd,
                slippageUsd: best.slippageUsd,
                flashFeeBps: best.flashFeeBps,
                swapFeeBps: best.swapFeeBps,
              });
              return {
                hash,
                spendGasUsd: prepared.bid.worstCaseGasUsd + l1Usd,
                extraGasWei: l1Wei,
                attempt,
              };
            },
            prepared.serialized,
          ).catch((err: unknown) => {
            // A rejected raw transaction (nonce taken, protocol error) must not
            // block the normal path, but it must be loud: an audit line and a
            // refused attempt row so the rejection is never seen as a dry run.
            const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
            const reason = `pre-signed send rejected, falling back to simulation: ${message}`;
            log.warn(reason);
            appendAudit({ event: 'refused', rule: 'armed_send', user: best.user, reason });
            fileRefusedAttempt(best, 'armed_send', reason);
            return undefined;
          });
        } else {
          log.info(`pre-signed transaction unusable: ${armedDrop}`);
        }
        armed = undefined;
      }

      if (sent === undefined) {
        // The bid is built from the live base fee, never from the cached gas price
        // used for the profit estimate: the tip has to describe this block.
        const bid = await bidFor(best, false, (rule, reason) => {
          fileRefusedAttempt(best, rule, reason);
          hook?.(best, rule, reason);
        }).catch(
          (err: unknown) => {
            const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
            const reason = `cannot read the base fee, not sending: ${message}`;
            log.warn(reason);
            fileRefusedAttempt(best, 'base_fee', reason);
            hook?.(best, 'base_fee', message);
            return undefined;
          },
        );
        if (bid === undefined) return emitted;

        log.info('fee bid', {
          user: best.user,
          tipGwei: weiToGwei(bid.maxPriorityFeePerGas),
          maxFeeGwei: weiToGwei(bid.maxFeePerGas),
          worstCaseGasUsd: Number(bid.worstCaseGasUsd.toFixed(4)),
          worstCaseNetUsd: Number(bid.worstCaseNetUsd.toFixed(2)),
        });

        sent = await broadcast(bid, 'simulated', () =>
          act(cfg, client, wallet, { policy, state }, best, true, bid, allowlist),
        );
      }

      if (sent === undefined) {
        state = recordSuccess(state);
        saveState(state);
        return emitted;
      }
      const sentAt = Date.now();
      appendAudit({ event: 'sent', user: best.user, txHash: sent.hash }, AUDIT_PATH, new Date(sentAt).toISOString());
      notifyKeeper(webhook, {
        kind: 'liquidation_sent',
        subject: best.user,
        detail: `tx ${sent.hash.slice(0, 12)} net ${usd(best.netUsd)}`,
      });
      rollCount += 1;
      const sentSeq = rollCount;
      // One outstanding bid per opportunity: recorded before the receipt is
      // awaited, cleared only when it resolves. The age is measured from the
      // block the bid was priced against; on the armed path that can be one
      // re-sign old, which errs toward abandoning early rather than late.
      const sentTx = sent;
      outstanding.set(best.user, {
        hash: sentTx.hash,
        submittedBlock: reader.headBlockNumber,
        sentAt,
      });
      const job = confirm(
        sentTx.hash,
        best,
        balanceBefore,
        sentTx.id,
        sentSeq,
        sentAt,
        sentTx.extraGasWei,
        snapshotBlock,
        sentTx.attempt,
      ).finally(() => {
        outstanding.delete(best.user);
        staleBids.delete(sentTx.hash);
        // The roll is closed only after the receipt, so success and revert are
        // recorded facts rather than guesses. Not awaited: a slow report must not
        // delay the next send.
        void roll.note(rollCount).catch((err: unknown) => {
    log.warn(`roll note failed: ${err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err)}`);
  });
      });
      pending.add(job);
      void job
        .finally(() => pending.delete(job))
        .catch((err: unknown) => {
          log.warn(`send job cleanup failed: ${err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err)}`);
        });
    } catch (err) {
      const message = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
      const error: string = message === '' ? 'send failed without a message' : message;
      fileRefusedAttempt(best, 'send_failed', error);
      hook?.(best, 'send_failed', message);
      await punishOrForgive(best.user, message);
    } finally {
      sending = false;
      inFlight.delete(best.user);
    }
    return emitted;
  };

  /**
   * Builds the fee bid for one opportunity: fresh base fee, live ETH price, the
   * observed tip shelf, and the policy and profit ceilings. Returns undefined
   * when no profitable bid exists, which is a skip, not a failure.
   */
  const bidFor = async (
    opp: Opportunity,
    quiet = false,
    onRefusal?: (rule: string, reason: string) => void,
  ): Promise<FeeBid | undefined> => {
    let baseFeeWei: bigint;
    let ethUsd: number;
    try {
      [baseFeeWei, ethUsd] = await Promise.all([reader.baseFeeWei(), reader.ethUsd()]);
    } catch (err) {
      // No ETH price means no gas in dollars, and a cap checked against a gas
      // cost in dollars cannot pass without one. The send is refused by name,
      // written to the audit chain and reported, and the pass carries on.
      const noPrice = err instanceof EthUsdUnavailable;
      const reason = noPrice
        ? err.message.split('\n')[0] ?? 'ETH/USD is unavailable'
        : `the base fee could not be read: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
      if (noPrice) {
        log.error(`send REFUSED (eth_usd_unavailable): ${reason}`);
        appendAudit({ event: 'refused', rule: 'eth_usd_unavailable', user: opp.user, reason });
        notifyKeeper(webhook, { kind: 'gas_problem', subject: 'eth_usd_unavailable', detail: reason });
      } else {
        log.warn(`no fee bid for ${opp.user}: ${reason}`);
      }
      onRefusal?.(noPrice ? 'eth_usd_unavailable' : 'base_fee', reason);
      return undefined;
    }

    if (wallet === undefined) {
      onRefusal?.('wallet', 'no operator wallet, so the gas balance cannot be read');
      return undefined;
    }
    let operatorBalanceWei: bigint;
    try {
      operatorBalanceWei = await client.getBalance({ address: wallet.account.address });
    } catch (err) {
      const reason =
        `operator balance could not be read: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
      log.error(`no fee bid for ${opp.user}: ${reason}`);
      appendAudit({ event: 'refused', rule: 'balance', user: opp.user, reason });
      notifyKeeper(webhook, { kind: 'balance_problem', subject: 'operator balance', detail: reason });
      onRefusal?.('balance', reason);
      return undefined;
    }

    // The tip tracks the observed clearing price. `desiredTipWei` is the floor,
    // not the bid: the shelf is what landed transactions were offering for their
    // place in the last blocks, decayed toward the floor when the chain goes quiet
    // or the refresh fails. `computeFeeBid` still cuts it to the profit floor and
    // the policy ceiling, so a high shelf is a clamp when the trade is thin.
    const operatorTipWei = desiredTipWei(policy, cfg.priorityFeeGwei);
    const shelfTipWei = shelf.targetWei(Date.now(), operatorTipWei);
    const targetTipWei = shelfTipWei > operatorTipWei ? shelfTipWei : operatorTipWei;
    const tip = contestTip(policy, {
      armed: armed?.user === opp.user,
      netUsd: opp.netUsd,
      gasCostUsd: opp.gasUsd + (opp.l1FeeUsd ?? 0),
      minProfitOverGasUsd: policy.minProfitOverGasUsd,
      raceLosses: tipLossStreak,
      chaseAttempts: chase.get(opp.user) ?? 0,
      gasLimit: cfg.gasLimit,
      ethUsd,
      operatorTipWei: targetTipWei,
    });
    if (!tip.pursue) {
      onRefusal?.('contest', tip.reason);
      if (quiet) {
        log.debug(`not contesting ${opp.user}: ${tip.reason}`);
      } else {
        log.info(`SKIP ${describe(opp)} — ${tip.reason}`);
        appendAudit({ event: 'skip', user: opp.user, reason: tip.reason, rule: 'contest' });
      }
      return undefined;
    }
    if (!quiet) {
      log.debug(`contest ${tip.stage}: ${tip.reason}`, {
        operatorTipGwei: weiToGwei(operatorTipWei),
        shelfTipGwei: weiToGwei(shelfTipWei),
        targetTipGwei: weiToGwei(targetTipWei),
        ladderTipGwei: weiToGwei(tip.desiredTipWei),
      });
    }

    // Bid *at* the shelf, not above it. The share-based ladder is an escalation
    // on evidence — a confirmed race we lost — so it may raise the bid only once
    // there is evidence. On a fresh opportunity the shelf is the whole bid, even
    // when the trade is fat enough to afford more: paying above the observed
    // clearing price buys the same block for more.
    const tipToOfferWei = shelfBidWei({
      shelfWei: shelf.observedWei(Date.now(), operatorTipWei),
      operatorFloorWei: operatorTipWei,
      ladderWei: tip.desiredTipWei,
      lostRaces: tipLossStreak,
    });

    const result = computeFeeBid({
      netUsd: opp.netUsd,
      minProfitOverGasUsd: policy.minProfitOverGasUsd,
      gasLimit: cfg.gasLimit,
      ethUsd,
      baseFeeWei,
      desiredTipWei: tipToOfferWei,
      policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
      policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
      operatorBalanceWei,
      operatorReserveWei: cfg.minSignerEthWei,
    });

    if (!result.ok) {
      onRefusal?.(result.rule, result.reason);
      if (quiet) {
        log.debug(`no fee bid for ${opp.user}: ${result.reason}`);
      } else if (result.rule === 'feeBudget' && operatorBalanceWei <= cfg.minSignerEthWei) {
        log.error(`send REFUSED (balanceShort): ${result.reason}`);
        appendAudit({ event: 'refused', rule: 'balanceShort', user: opp.user, reason: result.reason });
        notifyKeeper(webhook, { kind: 'balance_problem', subject: 'operator balance', detail: result.reason });
      } else {
        log.info(`SKIP ${describe(opp)} — no profitable fee bid: ${result.reason}`);
        appendAudit({ event: 'skip', user: opp.user, reason: result.reason, rule: result.rule });
      }
      return undefined;
    }

    const bid = result.bid;

    // The estimate priced gas at the quoted price; what gets signed is
    // `maxFeePerGas` over the whole gas limit. That worst case is the number the
    // per-trade and daily gas caps exist to bound — checking only the estimate let
    // a bid pass a $25 cap while signing several times that.
    const spend = checkCaps(policy, { debtUsd: opp.debtToCoverUsd, gasUsd: bid.worstCaseGasUsd }, state);
    if (!spend.ok) {
      onRefusal?.(spend.rule, spend.reason);
      if (quiet) {
        log.debug(`no fee bid for ${opp.user}: ${spend.reason}`);
      } else {
        log.info(`SKIP ${describe(opp)} — ${spend.reason}`);
        appendAudit({ event: 'skip', user: opp.user, reason: spend.reason, rule: spend.rule });
      }
      return undefined;
    }

    if (bid.clampedBy !== undefined) {
      // A clamp is a loss of competitiveness, not a normal outcome: the operator's
      // tip is unreachable under the policy cap, or the trade is too thin to pay it.
      (quiet ? log.debug : log.warn)(`fee bid clamped by ${bid.clampedBy}`, {
        user: opp.user,
        wantedGwei: cfg.priorityFeeGwei,
        bidGwei: weiToGwei(bid.maxPriorityFeePerGas),
        maxFeeGwei: weiToGwei(bid.maxFeePerGas),
        worstCaseNetUsd: Number(bid.worstCaseNetUsd.toFixed(2)),
      });
    }
    return bid;
  };

  /**
   * Refreshes the tip shelf from recent blocks, off the tick path.
   *
   * Cheap and never on a send: twenty block bodies every six seconds. A failed
   * refresh keeps the book it has, and every sample in it decays, so a dead RPC
   * lowers the bid toward the operator floor instead of freezing it at the last
   * contested price.
   */
  const refreshShelf = (): void => {
    if (shelfRefreshing) return;
    if (shelf.blocksSeen > 0 && Date.now() - lastShelfRefresh < Math.max(SHELF_REFRESH_MS, cfg.pollMs)) return;
    shelfRefreshing = true;
    lastShelfRefresh = Date.now();
    void (async () => {
      // One block number per refresh, and none at all while the socket supplies it.
      const pushedHead = pushLive() ? opts.push?.head() : undefined;
      const head = pushedHead !== undefined ? BigInt(pushedHead) : await client.getBlockNumber();
      // One request for the whole window: `eth_feeHistory` answers the tip at
      // the shelf percentile for each of the last 20 blocks, so the refresh no
      // longer reads twenty block bodies.
      return collectShelfFromHistory(
        shelf,
        async (lookback) => {
          const history = await client.getFeeHistory({
            blockCount: lookback,
            // A pushed head pins the window to that block; otherwise the node
            // picks its newest, which is the same block the shelf describes.
            ...(head === undefined ? {} : { blockNumber: head }),
            rewardPercentiles: [Math.round(SHELF_PERCENTILE * 100)],
          });
          return { oldestBlock: history.oldestBlock, baseFeePerGas: history.baseFeePerGas, reward: history.reward };
        },
        SHELF_LOOKBACK_BLOCKS,
      );
    })()
      .then((refresh) => {
        log.debug('tip shelf refreshed', {
          head: Number(refresh.head),
          blocks: refresh.blocks,
          samples: refresh.samples,
          shelfGwei: refresh.shelfGwei,
        });
      })
      .catch((err: unknown) => {
        log.warn(
          `tip shelf refresh failed, keeping the decayed estimate: ${
            err instanceof Error ? err.message.split('\n')[0] : String(err)
          }`,
        );
      })
      .finally(() => {
        shelfRefreshing = false;
      });
  };

  /**
   * A bid that missed its first two blocks is abandoned, not replaced.
   *
   * The entry stays in `outstanding` until the receipt resolves it, so no second
   * bid can be built for the same opportunity while the first might still land.
   * The chase counter moves so the contest policy stops pricing the position.
   */
  const expireStaleBids = async (): Promise<void> => {
    if (
      (outstanding.size === 0 && bundleNonces.size === 0) ||
      Date.now() - lastHeadRead < Math.max(HEAD_READ_MS, cfg.pollMs)
    ) {
      return;
    }
    lastHeadRead = Date.now();
    // The liquidity of a bid is judged against the chain, not the clock: Base
    // seals every 2 s, so the head is read at most once per block while a bid is
    // unresolved. A failed read leaves the bid pending rather than abandoning it.
    // The pushed head is the head, when there is one: asking the RPC for a number
    // the socket already delivered is the poll this lane removes.
    const pushedHead = pushLive() ? opts.push?.head() : undefined;
    const head =
      pushedHead !== undefined
        ? BigInt(pushedHead)
        : await client.getBlockNumber().catch((err: unknown) => {
            log.debug(
              `cannot read the head to age the outstanding bid: ${
                err instanceof Error ? err.message.split('\n')[0] : String(err)
              }`,
            );
            return undefined;
          });
    if (head === undefined) return;
    const released = bundleNonces.expire(Number(head));
    if (released.length > 0) {
      log.info('bundle nonce released after its target block passed', {
        nonces: released,
        head: Number(head),
      });
    }
    for (const [user, bid] of outstanding) {
      if (bid.submittedBlock === undefined || staleBids.has(bid.hash)) continue;
      const verdict = landingVerdict({ submittedBlock: bid.submittedBlock, headBlock: head });
      if (verdict.state !== 'stale') continue;
      staleBids.add(bid.hash);
      chase.set(user, (chase.get(user) ?? 0) + 1);
      log.warn(`bid ${bid.hash} for ${user} did not land: ${verdict.reason}`, {
        ageBlocks: Number(verdict.ageBlocks),
        ageMs: Date.now() - bid.sentAt,
      });
      appendAudit({
        event: 'stale-bid',
        user,
        txHash: bid.hash,
        ageBlocks: Number(verdict.ageBlocks),
        reason: verdict.reason,
      });
    }
  };

  /**
   * Re-reads the routes a win promoted.
   *
   * Nothing here is cached: the account, the pair, the base fee and both caps are
   * read again on this tick, and the send goes through `actOn`, so the ledger, the
   * audit chain and the per-send cap charge are the same ones every other trade
   * uses. A route stops at the first verdict that says the trade changed shape.
   */
  const replayPass = async (): Promise<void> => {
    if (cfg.dryRun) return;
    const allRoutes = replay.active(Date.now());
    if (allRoutes.length === 0) return;
    // Mainnet is first, then Base, then Arbitrum, but only for this keeper's
    // chain. A route on another chain cannot be sent through this configuration.
    const chain = chooseReplayChain([...new Set(allRoutes.map((route) => route.chainId))]);
    if (chain === undefined || chain !== cfg.chainId) return;
    const routes = allRoutes.filter((route) => route.chainId === chain);

    for (const route of routes) {
      if (sending || opts.signal?.aborted === true) return;
      if (outstanding.has(route.user)) continue;
      const loop = route.attempts + 1;

      let account: AccountData | undefined;
      try {
        account = await reader.accountData(route.user);
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
        log.warn(`replay could not read the position for ${route.user}: ${message}`);
        recordReplayStop(route, loop, 'quote_failed', `fresh account read failed: ${message}`);
        replay.forget(route.key);
        continue;
      }
      if (account.healthFactor >= 1) {
        recordReplayStop(
          route,
          loop,
          'quote_failed',
          `position is healthy at HF ${account.healthFactor.toFixed(4)}; no fresh liquidation quote exists`,
        );
        replay.forget(route.key);
        continue;
      }

      // A fresh assessment: prices, reserve scan, flash fee and gas are re-read
      // for this loop. Nothing from the winning quote is reused.
      let opp: Opportunity | undefined;
      try {
        opp = await reader.assess(route.user, account, false, undefined, true);
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
        log.warn(`replay could not price a fresh quote for ${route.user}: ${message}`);
        recordReplayStop(route, loop, 'quote_failed', `fresh quote failed: ${message}`);
        replay.forget(route.key);
        continue;
      }
      if (opp === undefined) {
        recordReplayStop(route, loop, 'quote_failed', 'fresh assessment returned no opportunity');
        replay.forget(route.key);
        continue;
      }

      // The replay stays on the exact chain, venue, route and size that won.
      if (routeKey(opp.user, opp.debtAsset.address, opp.collateralAsset.address) !== route.key) {
        recordReplayStop(route, loop, 'route_changed', 'the fresh quote is for a different pair');
        replay.forget(route.key);
        continue;
      }
      const venue = opp.loanSource ?? mode;
      if (venue !== route.venue) {
        recordReplayStop(route, loop, 'venue_changed', `fresh quote venue ${venue} is not the won venue ${route.venue}`);
        replay.forget(route.key);
        continue;
      }
      if (opp.debtToCover.toString() !== route.size) {
        recordReplayStop(
          route,
          loop,
          'size_changed',
          `fresh quote size ${opp.debtToCover.toString()} is not the won size ${route.size}`,
        );
        replay.forget(route.key);
        continue;
      }

      // The zero line (net above zero after gas and swap cost) is checked before paying for a bid,
      // then again against the bid's worst-case net after all costs.
      const preFloor = replayFloor(
        opp.netUsd,
        opp.debtToCoverUsd,
        policy,
        opp.gasUsd + (opp.l1FeeUsd ?? 0),
      );
      if (!preFloor.ok) {
        recordReplayStop(route, loop, replayStopReasonFromVerdict(preFloor.rule, preFloor.reason), preFloor.reason, {
          netUsd: opp.netUsd,
          debtUsd: opp.debtToCoverUsd,
        });
        replay.forget(route.key);
        continue;
      }

      let refusal: { rule: string; reason: string } | undefined;
      const bid = await bidFor(opp, true, (rule, reason) => {
        refusal = { rule, reason };
      });
      if (bid === undefined) {
        const rule = refusal?.rule ?? 'feeBudget';
        const reason = refusal?.reason ?? 'no priced bid for the fresh quote';
        recordReplayStop(route, loop, replayStopReasonFromRefusal(rule, reason), reason, {
          netUsd: opp.netUsd,
          debtUsd: opp.debtToCoverUsd,
        });
        replay.forget(route.key);
        continue;
      }

      const quoteAtMs = Date.now();
      const quoteReadAt = new Date(quoteAtMs).toISOString();
      const quoteId = `replay:${quoteAtMs}:${route.key}:${opp.debtToCover.toString()}:${opp.netUsd}`;
      // The bid's worst-case net is the conservative profit after gas; the
      // replay must clear the zero line on that number, not only on the estimate.
      const replayNetUsd = Math.min(opp.netUsd, bid.worstCaseNetUsd);
      const floor = replayFloor(replayNetUsd, opp.debtToCoverUsd, policy, bid.worstCaseGasUsd);
      if (!floor.ok) {
        recordReplayStop(route, loop, replayStopReasonFromVerdict(floor.rule, floor.reason), floor.reason, {
          netUsd: replayNetUsd,
          debtUsd: opp.debtToCoverUsd,
          quoteId,
        });
        replay.forget(route.key);
        continue;
      }

      const verdict = replayVerdict({
        route,
        quote: {
          netUsd: replayNetUsd,
          worstCaseGasUsd: bid.worstCaseGasUsd,
          debtUsd: opp.debtToCoverUsd,
          quoteId,
          readAt: quoteReadAt,
        },
        policy,
        state,
        now: Date.now(),
      });
      if (!verdict.replay) {
        // A backoff keeps the route for the tick after its pause; every other
        // verdict is a recorded stop and retires the route.
        if (verdict.rule === 'backoff') {
          log.debug(`replay waiting (${verdict.rule}): ${verdict.reason}`);
          continue;
        }
        recordReplayStop(route, loop, replayStopReasonFromVerdict(verdict.rule, verdict.reason), verdict.reason, {
          netUsd: replayNetUsd,
          debtUsd: opp.debtToCoverUsd,
          quoteId,
        });
        replay.forget(route.key);
        continue;
      }

      replay.markQuote(route.key, quoteId, quoteReadAt);
      replay.attempt(route.key);
      const attempt = replay.get(route.key)?.attempts ?? loop;
      const stamp = dualTime(quoteAtMs);
      appendAudit({
        event: 'replay',
        user: opp.user,
        route: route.label,
        chainId: route.chainId,
        venue,
        size: route.size,
        attempt,
        netUsd: replayNetUsd,
        netBps: floor.netBps,
        worstCaseGasUsd: bid.worstCaseGasUsd,
        quoteId,
        quoteTime: quoteReadAt,
        quoteTimeLosAngeles: stamp.losAngeles,
        atUtc: stamp.utc,
        atLosAngeles: stamp.losAngeles,
        reason: 'passed every gate',
      });
      log.info(`REPLAY ${describe(opp)}`, {
        route: route.label,
        chainId: route.chainId,
        venue,
        size: route.size,
        attempt,
        quoteId,
        atUtc: stamp.utc,
        atLosAngeles: stamp.losAngeles,
      });

      // `actOn` re-evaluates every policy gate on the fresh quote and returns
      // its refusal through the hook, so a gate failure is recorded as a stop.
      let skipped: { rule: string; reason: string } | undefined;
      await actOn([opp], false, (_o, rule, reason) => {
        skipped = { rule, reason };
      });
      if (skipped !== undefined) {
        recordReplayStop(
          route,
          attempt,
          replayStopReasonFromGate(skipped.rule, skipped.reason),
          skipped.reason,
          { netUsd: replayNetUsd, debtUsd: opp.debtToCoverUsd, quoteId },
        );
        replay.forget(route.key);
      }
    }
  };

  /**
   * The signature held for the next crossing. Only one is kept: a signed
   * transaction consumes a nonce, so two of them could never both land.
   */
  let armed: PreparedLiquidation | undefined;
  let arming = false;

  /**
   * Signs the best position that is close to, but not yet past, the threshold.
   * The payload is refreshed every armTtlMs so its fee ceiling still describes
   * the live base fee when the trigger comes.
   */
  const armNext = async (wallet: KeeperWallet): Promise<void> => {
    // Signing in advance is work toward a send: a paused host arms nothing.
    if (swapsPaused()) return;
    const candidate = hot
      .entries(Date.now(), freshness())
      .filter(
        (entry) =>
          entry.healthFactor >= 1 &&
          entry.healthFactor < cfg.armHealthFactor &&
          !isSanctioned(entry.user) &&
          !outstanding.has(entry.user),
      )
      .map((entry) => [entry.user, entry.healthFactor] as const)[0];

    if (candidate === undefined) {
      armed = undefined;
      return;
    }

    const user = candidate[0];
    const account = await reader.accountData(user);
    if (account.healthFactor < 1 || account.healthFactor >= cfg.armHealthFactor) {
      if (armed?.user === user) armed = undefined;
      return;
    }

    // The expensive reserve scan is the price of an accurate payload; it runs at
    // most once per TTL and only while a position is inside the arming band.
    const opp = await reader.assess(user, account, true);
    if (opp === undefined) return;

    const bid = await bidFor(opp, true);
    if (bid === undefined) return;

    // The same size guard as the live path. An armed payload is a signature, so
    // a size above the measured depth or the hard cap must be refused before
    // one is built.
    refuseOversized(opp);

    const swapPath = await sendSwapPathFor(
      client,
      cfg,
      opp.collateralAsset.address,
      opp.debtAsset.address,
      allowlist,
      opp.swapPath,
    );
    // The route's own gas estimate, not the flat 2,500,000 ceiling. Only the
    // bundle path needs it, and a failed estimate refuses the arming rather than
    // falling back to a padded number.
    let bundleGasFor: bigint | undefined;
    if (cfg.bundleSend && cfg.flashLiquidator !== undefined) {
      const now = Date.now();
      const estimate = await client
        .estimateGas({
          account: wallet.account,
          to: cfg.flashLiquidator,
          data: liquidateData(liquidateParams(opp, swapPath, swapDeadline(now))),
        })
        .catch((err: unknown) => {
          log.warn(
            `bundle gas estimate failed, nothing is armed: ${
              err instanceof Error ? err.message.split('\n')[0] : String(err)
            }`,
          );
          return undefined;
        });
      const sized = bundleGas({ estimate, measuredBound: cfg.bundleGasBound });
      if (!sized.ok) {
        log.warn(`bundle refused: ${sized.reason}`);
        return;
      }
      bundleGasFor = sized.gas;
    }

    const nonce = await client.getTransactionCount({ address: wallet.account.address, blockTag: 'pending' });
    const lender = lenderForGuard(opp);
    if (lender === undefined) {
      log.warn(
        `arming skipped (lender_capacity): the opportunity names no known flash lender (${opp.loanSource ?? 'none'}) for chain ${cfg.chainId}`,
      );
      return;
    }
    try {
      const held = await readLenderLiveBalance(client, lender.source, lender.debtAsset);
      const refusal = lenderCapacityRefusal({
        name: lender.source.name,
        symbol: lender.debtAssetSymbol,
        held,
        amount: lender.amount,
      });
      if (refusal !== undefined) {
        log.warn(`arming skipped (lender_capacity): ${refusal}`);
        return;
      }
    } catch (err) {
      log.warn(
        `arming skipped (lender_capacity): cannot read the ${lender.source.name} live balance of ${lender.debtAssetSymbol}: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      return;
    }
    // The cap gate runs here, so a payload over the caps can never be armed.
    const prepared = await signLiquidation(
      wallet,
      cfg,
      authorizedLiquidation({ policy, state }, opp),
      bid,
      swapPath,
      nonce,
      Date.now(),
      { gas: bundleGasFor, signedBlock: cfg.bundleSend ? hotBlock() : undefined },
    );

    armed = prepared;
    log.debug('armed a pre-signed liquidation', {
      user,
      nonce,
      healthFactor: account.healthFactor.toFixed(4),
      tipGwei: weiToGwei(bid.maxPriorityFeePerGas),
    });
  };

  /** Starts arming without letting it delay the watchlist tick. */
  const kickArm = (): void => {
    if (!cfg.armedSends || cfg.dryRun || mode !== 'flash') return;
    const signer = wallet;
    if (signer === undefined || arming || sending) return;
    // A fresh signature is already armed; re-signing it would only burn a nonce.
    if (armed !== undefined && Date.now() - armed.signedAt < cfg.armTtlMs) return;

    arming = true;
    void armNext(signer)
      .catch((err: unknown) => {
        log.debug(`arming skipped: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      })
      .finally(() => {
        arming = false;
      });
  };

  const sweep = async (): Promise<void> => {
    if (Date.now() - lastRefresh >= cfg.refreshMs) {
      const firstScan = lastRefresh === 0;
      try {
        const added = await index.refresh();
        lastRefresh = Date.now();

        // The owner can change the floor at any time. Re-read it on the same
        // cadence as discovery so a raised floor stops new attempts instead of
        // being discovered one revert at a time.
        if (mode === 'flash' && !cfg.dryRun) {
          try {
            const chainFloor = await readProfitFloor();
            const zeroFloor = liveProfitFloorRefusal(chainFloor, cfg.dryRun);
            if (zeroFloor !== undefined) throw new Error(zeroFloor);
            if (chainFloor < 1) {
              log.warn(`contract profit floor is ${chainFloor} bps; not adopting a zero floor`);
            } else if (!cfg.profitFloorFromEnv) {
              if (chainFloor !== reader.profitFloorBps) {
                log.info(`profit floor moved on chain to ${chainFloor} bps, adopting it`);
              }
              reader.setProfitFloor(chainFloor);
            } else {
              const disagreement = floorDisagreement(cfg.profitFloorBps, chainFloor);
              if (disagreement !== undefined) {
                log.warn(`${disagreement} The stricter value is used until this keeper restarts.`);
                reader.setProfitFloor(Math.max(cfg.profitFloorBps, chainFloor));
              }
            }
          } catch (err) {
            const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
            // A zero floor is a hard refusal, not a warning: do not keep running live.
            if (!cfg.dryRun && message.includes('refusing live: a zero floor')) throw err;
            log.warn(
              `profit floor refresh failed, keeping ${reader.profitFloorBps} bps: ${message}`,
            );
          }
        }
        log.info('borrower index refreshed', { added, tracked: index.borrowers.size });

        // A lending pool always has outstanding debt. Zero borrowers over a long
        // scan means the index or the RPC is wrong, not that everyone repaid.
        if (index.borrowers.size === 0 && cfg.scanBlocks >= 5_000n) {
          throw new Error(
            `scanned ${cfg.scanBlocks} blocks and found 0 borrowers, which cannot be true for a live lending pool`,
          );
        }
      } catch (err) {
        const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
        // A zero contract floor in live mode is a hard refusal; never swallow it.
        if (!cfg.dryRun && message.includes('refusing live: a zero floor')) throw err;
        // An empty index looks exactly like "no liquidations exist", which is the
        // most dangerous lie this bot can tell. Stop instead of reporting calm.
        if (firstScan || index.borrowers.size === 0) {
          throw new Error(`cannot build the borrower index, refusing to run blind: ${message}`);
        }
        log.error(`borrower refresh failed; continuing with ${index.borrowers.size} known borrowers: ${message}`);
      }
    }

    const users = [...index.borrowers];
    const startedAt = Date.now();
    const startedAtIso = new Date(startedAt).toISOString();
    const { found, failed, observed, accountsReadAt, netReadAt } = await collect(users, cfg.concurrency);

    // Half the reads failing is an RPC problem, not a quiet market. Say so loudly
    // and stop the sweep rather than reporting "0 liquidatable".
    const readsFailing = users.length > 0 && failed / users.length > 0.5;
    const blindReason = readsFailing
      ? `position reads are failing (${failed}/${users.length} this sweep)`
      : opts.push?.blind();
    try {
      await writeWatchReport({
        startedAt: startedAtIso,
        users: users.length,
        found,
        failed,
        observed,
        accountsReadAt,
        netReadAt,
        ...(blindReason === undefined ? {} : { blindReason }),
      });
    } catch (err) {
      reportWatchFailure(err);
      if (readsFailing) {
        throw new Error(`position reads are failing (${failed}/${users.length} this sweep), RPC is not trustworthy right now`);
      }
      return;
    }
    if (readsFailing) {
      throw new Error(`position reads are failing (${failed}/${users.length} this sweep), RPC is not trustworthy right now`);
    }

    await actOn(found, true);
    log.info('sweep complete', {
      borrowers: users.length,
      hot: hot.size,
      liquidatable: found.length,
      failedReads: failed,
      repaidToday: state.repaidUsdToday,
      ms: Date.now() - startedAt,
      // The same rule as the fast path: a blind watch makes this a FAILED sweep,
      // not a quiet one, even when every read that ran answered zero.
      watch: watchStatus({ blind: opts.push?.blind(), checked: users.length, liquidatable: found.length }).status,
    });
  };

  /** Starts the full sweep unless one is already running. */
  const kickSweep = (): void => {
    if (sweeping) return;
    sweeping = true;
    void sweep()
      .catch((err) => {
        log.error(`sweep failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      })
      .finally(() => {
        sweeping = false;
        lastSweep = Date.now();
      });
  };

  const pollPrices = async (): Promise<PriceMove[]> => {
    if (prices === undefined) return [];
    try {
      return await prices.poll();
    } catch (err) {
      // A failed read is not evidence that nothing moved, but it must not kill
      // the loop either; the timed sweep is the backstop.
      log.warn(`oracle poll failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return [];
    }
  };

  /**
   * The same move detection from the prices the head call already fetched.
   *
   * This is the whole point of the merge: a block costs one Multicall3, so the
   * price read adds no request of its own. A failure here is logged and reported
   * as no move, and the sweep remains the backstop, exactly as with `pollPrices`.
   */
  const observePrices = (points: readonly { asset: Address; price: bigint }[]): PriceMove[] => {
    if (prices === undefined) return [];
    try {
      return prices.observe(points);
    } catch (err) {
      log.warn(`oracle observe failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return [];
    }
  };

  /**
   * The fast path: re-read only the positions near the threshold. If one has
   * crossed, it is acted on in this tick, not after the next full sweep.
   */
  const hotPass = async (): Promise<void> => {
    const now = Date.now();
    const startedAt = new Date(now).toISOString();
    const stale = hot.prune(now, freshness());
    if (stale > 0) log.debug(`hot list: dropped ${stale} stale entr(ies)`);
    if (hot.size === 0) {
      try {
        await writeWatchReport({
          startedAt,
          users: 0,
          found: [],
          failed: 0,
          observed: new Map(),
          accountsReadAt: watchNow(),
          netReadAt: watchNow(),
          ...(opts.push?.blind() === undefined ? {} : { blindReason: opts.push?.blind() }),
        });
      } catch (err) {
        const failure = { error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err) };
        reportWatchFailure(failure);
      }
      return;
    }
    const fresh = hot.entries(now, freshness()).slice(0, cfg.hotMax);
    const users = fresh.map((entry) => entry.user);
    // A trigger pushed these at a block; the read that decides is pinned to that
    // same block, so "hot at block N" is checked against block N and not a
    // newest-head position that has already moved.
    const blocks = new Map<Address, bigint>();
    for (const entry of fresh) {
      if (entry.source !== 'sweep' && entry.block > 0) blocks.set(entry.user, BigInt(entry.block));
    }

    const { found, failed, observed, accountsReadAt, netReadAt } = await collect(
      users,
      Math.min(cfg.concurrency, 16),
      blocks,
      true,
    );
    if (failed === users.length) {
      // Transient RPC trouble on the watchlist: retry next tick rather than
      // tearing down the process. The sweep is the integrity check.
      try {
        await writeWatchReport({
          startedAt,
          users: users.length,
          found: [],
          failed,
          observed,
          accountsReadAt,
          netReadAt,
          blindReason: `all ${users.length} watchlist reads failed`,
        });
      } catch (err) {
        const failure = { error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err) };
        reportWatchFailure(failure);
      }
      log.error(`all ${users.length} watchlist reads failed; retrying next tick`);
      return;
    }

    // Every number the report carries is read fresh in this pass: block,
    // prices, gas, health, debt, net and readiness. A failed or stale read
    // refuses the whole check and no send is made on it.
    try {
      await writeWatchReport({
        startedAt,
        users: users.length,
        found,
        failed,
        observed,
        accountsReadAt,
        netReadAt,
        ...(opts.push?.blind() === undefined ? {} : { blindReason: opts.push?.blind() }),
      });
    } catch (err) {
      const failure = { error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err) };
      reportWatchFailure(failure);
      return;
    }

    const emitted = await actOn(found, false);
    if (emitted > 0) log.info('hot pass', { checked: users.length, liquidatable: found.length, logged: emitted });
  };

  /** Every guard that stops a hook-triggered send is logged and alerted, never silent. */
  const onHookRefusal = (opp: Opportunity, rule: string, reason: string): void => {
    log.error(`price hook: send REFUSED for ${opp.user} (${rule}): ${reason}`);
    notify('error', `optimal range send refused (${rule}): ${reason}`, { user: opp.user, rule });
    notifyKeeper(webhook, {
      kind: 'send_refused',
      subject: `optimal_range ${opp.user}`,
      detail: `${rule}: ${reason}`,
    });
    appendAudit({ event: 'price-hook-refused', user: opp.user, rule, reason });
  };

  /**
   * Triggers the existing send path when the price hook fires.
   *
   * Nothing is bypassed: the chain and the contract's operator() are re-read
   * here, then `actOn` evaluates the same policy gate, bid, caps, simulation,
   * nonce and path allowlist every other send uses. A refusal on any of them is
   * logged and alerted. The hook itself holds no key and signs nothing.
   */
  const sendFromHook = async (opp: Opportunity, detail: { line: string }): Promise<void> => {
    if (swapsPaused()) {
      onHookRefusal(opp, 'swap-pause', 'swaps are paused on this host');
      return;
    }
    let rpcChainId: number | undefined;
    try {
      rpcChainId = await client.getChainId();
    } catch (err) {
      log.warn(
        `price hook: chain id read FAILED: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
      rpcChainId = undefined;
    }
    let contractOperator: Address | undefined;
    if (cfg.flashLiquidator !== undefined) {
      try {
        contractOperator = await client.readContract({
          address: cfg.flashLiquidator,
          abi: flashLiquidatorAbi,
          functionName: 'operator',
        });
      } catch (err) {
        log.warn(
          `price hook: operator() read FAILED: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
        contractOperator = undefined;
      }
    }
    const refusal = hookSendRefusal({
      expectedChainId: cfg.chainId,
      rpcChainId,
      signer: wallet?.account.address,
      contract: cfg.flashLiquidator,
      contractOperator,
      signs: !cfg.dryRun,
    });
    if (refusal !== undefined) {
      onHookRefusal(opp, refusal.rule, refusal.reason);
      return;
    }
    log.info(`price hook: triggering the existing send path for ${opp.user} — ${detail.line}`);
    await actOn([opp], true, (refusedOpp, rule, reason) => onHookRefusal(refusedOpp, rule, reason));
  };

  // The shelf describes the market the first bids will meet; the loop keeps it
  // fresh. A failure here is not fatal: the book starts empty and bids at the
  // operator floor until the first refresh succeeds.
  refreshShelf();

  // Build the index and the watchlist before the fast loop starts; a failure
  // here means we would be watching nothing, so it is fatal.
  //
  // The first sweep can take minutes. Write a heartbeat before it starts, so
  // self-repair measures a live keeper with a young heartbeat instead of
  // reporting "heartbeat absent" and having no age to judge.
  beat(0);
  await sweep();
  lastSweep = Date.now();

  // Arm the price fast path once the index exists. A failure here degrades to
  // the timed sweep rather than stopping the keeper: the sweep still sees every
  // price move, just up to sweepMs later.
  let priceFeed: PriceFeed | undefined;
  if (!opts.once) {
    try {
      prices = new PriceWatch(client, cfg);
      const list = await reader.reserves();
      const count = await prices.seed(list);
      // The head read prices these reserves in the same call it reads accounts.
      if (opts.reserves !== undefined) opts.reserves.list = list;
      log.info('oracle watch armed', {
        reserves: count,
        pollMs: cfg.oraclePaceMs,
        moveBps: cfg.oracleMoveBps,
        inHeadCall: opts.push !== undefined,
      });
    } catch (err) {
      log.warn(
        `oracle watch unavailable, falling back to the timed sweep: ${
          err instanceof Error ? err.message.split('\n')[0] : String(err)
        }`,
      );
      prices = undefined;
    }
  }

  // The price hook: watchlist reserves, their price sources, the holdings map
  // and the 12 h alert guard. Any failure leaves the timer path and the existing
  // hot scan untouched and says why.
  if (!opts.once) {
    try {
      const loaded = loadWatchlistFile(WATCHLIST_FILE);
      if (!loaded.ok) {
        log.warn(`price hook off: ${loaded.reason} — the timer path and hot scan keep watching`);
      } else {
        const wrongChain = watchlistChainRefusal(loaded.watchlist, cfg.chainId);
        if (wrongChain !== undefined) {
          log.warn(`price hook off: ${wrongChain} — the timer path and hot scan keep watching`);
        } else {
          const reserves = await reader.reserves();
          const readExposure = async (asset: Address, user: Address, blockNumber?: bigint) => {
            const data = await client.readContract({
              address: cfg.dataProvider,
              abi: dataProviderAbi,
              functionName: 'getUserReserveData',
              args: [asset, user],
              ...(blockNumber === undefined ? {} : { blockNumber }),
            });
            const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = data;
            return { aToken, stableDebt, variableDebt, usageAsCollateral };
          };
          const mapped = await buildDependencies({
            accounts: loaded.watchlist.accounts,
            reserves,
            readExposure: (asset, user) => readExposure(asset, user),
            readExposureBatch: (pairs) =>
              readExposureBatch({
                pairs,
                dataProvider: cfg.dataProvider,
                call: async (to, data, blockNumber) => {
                  const answer = await client.call({
                    to,
                    data,
                    ...(blockNumber === undefined ? {} : { blockNumber }),
                  });
                  return answer.data;
                },
                readSingle: (asset, user, blockNumber) => readExposure(asset, user, blockNumber),
                getBlockNumber: () => client.getBlockNumber(),
                log: { warn: (line) => log.warn(line) },
              }),
            log: { warn: (line) => log.warn(line) },
          });
          if (!mapped.ok) {
            log.warn(`price hook off: ${mapped.reason} — the timer path and hot scan keep watching`);
          } else {
            const watched = reserves.filter((asset) => mapped.dependencies.has(asset.toLowerCase()));
            if (watched.length === 0) {
              log.warn(
                'price hook off: no watched account depends on a mapped reserve — the timer path and hot scan keep watching',
              );
            } else {
              let sourceBlock: bigint | undefined;
              try {
                sourceBlock = await client.getBlockNumber();
              } catch (err) {
                log.warn(
                  `price hook: block number read FAILED before price source batch (${
                    err instanceof Error ? err.message.split('\n')[0] : String(err)
                  }) — reading price sources without a pinned block`,
                );
              }
              const sourceBatch = await readPriceSourcesBatched({
                client: { call: async (args) => ({ data: (await client.call(args)).data }) },
                oracle: cfg.oracle,
                assets: watched,
                ...(sourceBlock === undefined ? {} : { blockNumber: sourceBlock }),
                fallback: (asset, blockNumber) =>
                  client.readContract({
                    address: cfg.oracle,
                    abi: priceSourceAbi,
                    functionName: 'getSourceOfAsset',
                    args: [asset],
                    ...(blockNumber === undefined ? {} : { blockNumber }),
                  }),
                log: { warn: (line) => log.warn(line) },
              });
              const sources = sourceBatch.sources;
              const guard = loadAlertGuard(PRICE_ALERT_FILE, Date.now(), { warn: (line) => log.warn(line) });
              const hook = new PriceHook({
                chainId: cfg.chainId,
                dependencies: mapped.dependencies,
                block: () => hotBlock(),
                readAccount: async (user) => {
                  const account = await reader.accountData(user);
                  warnHealth(user, account.healthFactor, account.debtUsd, account);
                  return account;
                },
                quote: (user, account) => reader.assess(user, account, true),
                floorUsd: (opp) =>
                  requiredNetProfitUsd(
                    opp === undefined ? 0 : opp.gasUsd + (opp.l1FeeUsd ?? 0),
                    policy.minProfitOverGasUsd,
                  ),
                floorBps: () => reader.profitFloorBps,
                guard,
                saveGuard: () => saveAlertGuard(PRICE_ALERT_FILE, guard, { warn: (line) => log.warn(line) }),
                now: () => Date.now(),
                log: {
                  info: (message, meta) => log.info(message, meta),
                  warn: (message, meta) => log.warn(message, meta),
                  error: (message, meta) => log.error(message, meta),
                },
                onCrossing: ({ user, healthFactor, block, at }) => {
                  hot.push({ user, healthFactor, block, at, source: 'price' });
                  opts.poke?.wake();
                },
                audit: (event) => appendAudit(event),
                alert: (line, detail) => {
                  notify('warn', line, {
                    user: detail.user,
                    healthFactor: detail.healthFactor,
                    debtUsd: detail.debtUsd,
                    netUsd: detail.netUsd,
                    floorUsd: detail.floorUsd,
                    floorBps: detail.floorBps,
                    transport: detail.transport,
                  });
                  notifyKeeper(webhook, { kind: 'optimal_range', subject: detail.user, detail: line });
                },
                onOptimal: (opp, detail) => sendFromHook(opp, detail),
              });
              const pollMs = Math.max(1_000, cfg.oraclePaceMs);
              const feed = new PriceFeed({
                url: cfg.wsRpcUrl,
                urls: cfg.wsRpcUrls,
                connect: (url) => priceSocketFor(url),
                readPrices: async () => {
                  const results = await client.multicall({
                    contracts: watched.map((asset) => ({
                      address: cfg.oracle,
                      abi: oracleAbi,
                      functionName: 'getAssetPrice' as const,
                      args: [asset] as const,
                    })),
                    allowFailure: true,
                  });
                  const points: PricePoint[] = [];
                  let failed = 0;
                  for (let index = 0; index < results.length; index += 1) {
                    const result = results[index];
                    const asset = watched[index];
                    if (
                      asset === undefined ||
                      result === undefined ||
                      result.status !== 'success' ||
                      result.result <= 0n
                    ) {
                      failed += 1;
                      continue;
                    }
                    points.push({ asset, price: result.result });
                  }
                  if (failed > 0) {
                    log.warn(
                      `price hook: price read FAILED for ${failed} of ${watched.length} reserve(s) — those prices are left out, never zero`,
                    );
                  }
                  if (points.length === 0) throw new Error(`all ${watched.length} reserve prices failed to read`);
                  return points;
                },
                sources,
                allAssets: watched,
                pollMs,
                log: {
                  info: (line) => log.info(line),
                  warn: (line) => log.warn(line),
                  error: (line) => log.error(line),
                },
                onTick: (tick) => {
                  void hook.onPrices(tick.assets, tick.transport).catch((err: unknown) => {
                    log.error(
                      `price hook: tick handling FAILED (${tick.transport}): ${
                        err instanceof Error ? err.message.split('\n')[0] : String(err)
                      } — the timer path carries the watchlist`,
                    );
                  });
                },
              });
              feed.start();
              priceFeed = feed;
              log.info('price hook armed', {
                chain: cfg.chainId,
                watchlistAccounts: loaded.watchlist.accounts.length,
                reserves: watched.length,
                priceSources: sources.size,
                pollMs,
                socket:
                  cfg.wsRpcUrl === undefined
                    ? 'HTTP polling only'
                    : 'websocket subscription with HTTP polling fallback',
              });
            }
          }
        }
      }
    } catch (err) {
      log.warn(
        `price hook off: ${err instanceof Error ? err.message.split('\n')[0] : String(err)} — the timer path and hot scan keep watching`,
      );
    }
  }

  /** The keeper is going down. One phone line, whichever way it stops. */
  const stopped = (reason: string): void => {
    notifyKeeper(webhook, { kind: 'keeper_down', subject: 'keeper', detail: reason });
  };

  if (opts.once) {
    await Promise.all(pending);
    beat(1);
    appendAudit({ event: 'stop', passes: 1 });
    log.info('keeper stopped', { passes: 1 });
    stopped('once: the single pass finished');
    return;
  }

  try {
    while (opts.signal?.aborted !== true) {
    const startedAt = Date.now();
    pass += 1;

    if (killSwitchEngaged()) {
      appendAudit({ event: 'kill-switch', pass });
      notify('error', 'kill switch engaged, keeper stopped', { pass });
      // A hub halt writes this file: let its close and the held events go first,
      // for a few seconds at most. Nothing on this path sends a transaction.
      await hub.settle();
      throw new Error('kill switch present (STOP file); refusing to continue');
    }

    if (state.halted) {
      appendAudit({ event: 'halted', pass, reason: state.haltReason ?? 'unknown' });
      throw new Error(`halted after ${state.consecutiveFailures} consecutive failures: ${state.haltReason ?? 'unknown'}`);
    }

    // The full sweep runs in the background so the watchlist keeps ticking
    // while ~1,000 positions are re-read.
    if (startedAt - lastSweep >= cfg.sweepMs) kickSweep();

    // A blind watch is a failure of the watch, never a quiet market. Without
    // this line a dead socket and a market with nothing to take look identical,
    // and the keeper would report calm while it could not see anything. The line
    // is rate-limited because the loop runs once per head, and the audit keeps
    // the same fact so the gap is visible after the fact.
    const blind = opts.push?.blind?.();
    if (blind !== undefined && startedAt - lastBlindReport >= BLIND_REPORT_MS) {
      lastBlindReport = startedAt;
      log.error(watchStatus({ blind, checked: hot.size, liquidatable: 0 }).line);
      appendAudit({ event: 'blind', pass, reason: blind, watch: 'FAILED' });
    }

    // Price fast path. A feed move is the only thing that can push a position
    // that is not already on the watchlist under 1.0 between sweeps, so a move
    // re-reads the watchlist at once and, when it is material, starts a sweep
    // now instead of waiting up to sweepMs for one.
    //
    // With the push lane live the socket says when a block exists, so the read is
    // one per pushed head instead of one per 100 ms tick. A head already read at
    // this block is not read twice. The moment the lane stops being live the
    // timer below takes the cadence back, at its full rate.
    let moves: PriceMove[] = [];
    const pushedHead = pushLive() ? opts.push?.head() : undefined;
    if (pushedHead !== undefined) {
      if (lastPriceHead !== pushedHead) {
        lastPriceHead = pushedHead;
        lastPricePoll = startedAt;
        // The head read carried the prices, so this block costs one call. A head
        // with no price rows is a read that answered nothing, and that is not
        // "nothing moved": the oracle is asked directly once for this block.
        const points = opts.push?.prices?.();
        if (points !== undefined && points.length > 0) {
          moves = observePrices(points);
        } else {
          if (points !== undefined) {
            log.debug('the head read carried no usable price; reading the oracle again');
          }
          moves = await pollPrices();
        }
      }
    } else if (startedAt - lastPricePoll >= cfg.oraclePaceMs) {
      lastPricePoll = startedAt;
      moves = await pollPrices();
    }

    // Arm the next signature off the tick path.
    kickArm();

    // The heartbeat a self-repair pass measures. At most once per 5 s: a 100 ms
    // tick must not turn into ten file writes a second.
    if (startedAt - lastBeatFile >= 5_000) {
      lastBeatFile = startedAt;
      beat(pass);
    }

    // Re-read the routes a win promoted, before the sweep gets a chance to notice.
    await replayPass();

    // A bid that missed its first two blocks is a loss; the shelf is refreshed
    // for the next one. Neither waits for the sweep.
    await expireStaleBids();
    refreshShelf();

    // The work a pass owes.
    //
    // A pass driven by a bare head has already read the watchlist: the head
    // multicall asked about every hot account at that block in one request. So
    // the loop reads only what a push named (a crossing or a pool event) and the
    // slow floor, instead of re-reading the same accounts once per head. Without
    // a live lane the floor is zero, which is the old behaviour: every pass.
    const floorMs = pushLive() ? Math.max(PUSH_FLOOR_MS, cfg.pollMs) : 0;
    const onFloor = floorMs === 0 || startedAt - lastFloorPass >= floorMs;
    if (onFloor) lastFloorPass = startedAt;
    const wake = opts.poke?.reason ?? 'timer';
    const readHot =
      floorMs === 0 || onFloor || wake === 'cross' || wake === 'pool' || wake === 'oracle' || moves.length > 0;

    if (moves.length > 0) {
      const material = moves.filter((move) => Math.abs(move.bps) >= cfg.oracleMoveBps);
      const largest = moves.reduce((a, b) => (Math.abs(b.bps) > Math.abs(a.bps) ? b : a));
      log.info('oracle move', {
        changed: moves.length,
        material: material.length,
        largestBps: largest.bps,
        asset: largest.asset,
      });
      appendAudit({
        event: 'oracle-move',
        changed: moves.length,
        material: material.length,
        moves: moves.map((move) => ({
          asset: move.asset,
          from: move.from.toString(),
          to: move.price.toString(),
          bps: move.bps,
        })),
      });
      if (readHot) await hotPass();
      if (material.length > 0) kickSweep();
    } else if (readHot) {
      await hotPass();
    } else {
      // Served by the push lane: the head read covered the watchlist at this
      // block, so this pass owes nothing but the price read above. The watch
      // report is still rewritten on every pass.
      log.debug('pass served by the push lane');
      const startedAtIso = new Date(startedAt).toISOString();
      try {
        const fresh = hot.entries(Date.now(), freshness()).slice(0, cfg.hotMax);
        const users = fresh.map((entry) => entry.user);
        const read =
          users.length === 0
            ? {
                found: [] as Opportunity[],
                failed: 0,
                observed: new Map<Address, AccountData>(),
                accountsReadAt: watchNow(),
                netReadAt: watchNow(),
              }
            : await collect(users, Math.min(cfg.concurrency, 16), undefined, true);
        const allFailed = users.length > 0 && read.failed === users.length;
        const blindReason = allFailed
          ? `all ${users.length} watchlist reads failed`
          : opts.push?.blind();
        await writeWatchReport({
          startedAt: startedAtIso,
          users: users.length,
          found: read.found,
          failed: read.failed,
          observed: read.observed,
          accountsReadAt: read.accountsReadAt,
          netReadAt: read.netReadAt,
          ...(blindReason === undefined ? {} : { blindReason }),
        });
      } catch (err) {
        const failure = { error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err) };
        reportWatchFailure(failure);
      }
    }

    if (startedAt - lastHeartbeat >= HEARTBEAT_MS) {
      lastHeartbeat = startedAt;
      log.info('heartbeat', {
        pass,
        hot: hot.size,
        sweeping,
        lastSweepMsAgo: Date.now() - lastSweep,
        repaidToday: state.repaidUsdToday,
      });
      if (!cfg.dryRun && startedAt - lastAlertHeartbeat >= HEARTBEAT_ALERT_MS) {
        lastAlertHeartbeat = startedAt;
        notify('info', 'keeper alive', {
          pass,
          hot: hot.size,
          repaidToday: state.repaidUsdToday,
          lastSweepMsAgo: Date.now() - lastSweep,
          profitFloorBps: reader.profitFloorBps,
        });
      }
    }

    // A trigger that pushed an account wakes this loop at once; otherwise the
    // pass runs on the poll interval, so the timer path is unchanged.
    //
    // A live lane sets the pace: the loop waits for a wake, up to the floor. It
    // must NOT wait the 100 ms tick here, or a loop woken by every head would
    // time out between heads and double the pass count for nothing.
    const budget = floorMs === 0 ? cfg.pollMs : floorMs;
    const wait = budget - (Date.now() - startedAt);
    if (opts.poke !== undefined) await opts.poke.wait(Math.max(0, wait));
    else if (wait > 0) await sleep(wait);
    }
  } finally {
    priceFeed?.stop();
  }

  await Promise.all(pending);
  appendAudit({ event: 'stop', passes: pass });
  log.info('keeper stopped', { passes: pass });
  stopped(`the loop stopped after ${pass} pass(es)`);
}

/**
 * The websocket the price feed subscribes on, from the runtime's own global.
 * A key in the URL is never logged: only the feed's own reason lines print, and
 * they never include the endpoint.
 */
function priceSocketFor(url: string): PriceSocket {
  const socket = new WebSocket(url);
  return {
    onOpen: (handler) => socket.addEventListener('open', () => handler()),
    onMessage: (handler) =>
      socket.addEventListener('message', (event) => {
        const data = (event as MessageEvent).data;
        handler(typeof data === 'string' ? data : '');
      }),
    onClose: (handler) => socket.addEventListener('close', () => handler()),
    onError: (handler) => socket.addEventListener('error', () => handler('the price socket reported an error')),
    isOpen: () => socket.readyState === WebSocket.OPEN,
    send: (data) => {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Sent before connected.');
      socket.send(data);
    },
    close: () => socket.close(),
  };
}
