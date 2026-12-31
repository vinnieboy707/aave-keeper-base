// PURPOSE: Execute — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * execute — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { encodeFunctionData, type Address, type Hex } from 'viem';
import { erc20Abi, flashLiquidatorAbi, poolAbi } from './abi.js';
import { buildAttemptContext, writeAttempt, type AttemptContext } from './attempts.js';
import { requireCaps, type SigningAuthority } from './caps.js';
import { keeperPreSendReads, preSendGuard, type PreSendInput } from './bundle-preflight.js';
import { ARBITRUM_CHAIN_ID } from './chains.js';
import type { KeeperClient, KeeperWallet } from './chain.js';
import type { Config } from './config.js';
import { arbitrumPriorityFee } from './arb-priority.js';
import { gweiToWei } from './gas-bid.js';
import { sendSwapPathFor, type PathAllowlist } from './flash.js';
import type { FeeBid } from './gas-bid.js';
import { L1_FEE_FALLBACK_USD, readL1FeeUsd, representativePayload } from './l1-fee.js';
import { refuseOversized } from './market.js';
import type { Opportunity } from './market.js';
import { liquidateArgs, liquidateData, liquidateParams, swapDeadline } from './prepared.js';
import { lenderSourceFor } from './loan-source.js';
import { log, usd } from './logger.js';

// The profit-floor maths moved next to the pre-signed path so both send paths
// size the on-chain guard from the same function. Re-exported for existing
// callers and tests.
export { minProfitUnits } from './prepared.js';

/** flash = borrow the debt asset for the transaction; direct = the wallet must already hold it. */
export function fundingMode(cfg: Config): 'flash' | 'direct' {
  return cfg.flashLiquidator === undefined ? 'direct' : 'flash';
}

/**
 * Runs a send, then charges for it only if a hash came back.
 *
 * A simulation failure means nothing was broadcast and no gas was spent, so it
 * must not consume the day's repayment budget — losing races at simulation time
 * would otherwise drain the budget without a single transaction. A hash is the
 * only proof that gas is actually at risk.
 */
/** A sent transaction, with the gas this send must be charged for. */
export interface ActResult {
  hash: Hex;
  /** Worst-case execution gas plus the measured L1 data fee, in USD. */
  spendGasUsd: number;
  /** Extra wei outside the receipt gas: the L1 data fee or the bundle payment. */
  extraGasWei?: bigint;
  /** Quote context the keeper confirmation uses to write the live attempt. */
  attempt?: AttemptContext;
}

export async function sendAndCharge(
  send: () => Promise<ActResult | undefined>,
  charge: (sent: ActResult) => void,
): Promise<ActResult | undefined> {
  const sent = await send();
  if (sent === undefined) return undefined;
  charge(sent);
  return sent;
}

/**
 * The EIP-1559 fields handed to viem. They go on the simulation call and travel
 * into the returned write request: `simulateContract` copies the whole call
 * request into `request` (viem's simulateContract spreads `callRequest`), and
 * `writeContract` only estimates fees for fields that are undefined. So the bid
 * we pass here is the bid that is signed, not the RPC's
 * `eth_maxPriorityFeePerGas` guess.
 */
function feeFields(bid: FeeBid | undefined): { maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint } {
  return bid === undefined ? {} : { maxFeePerGas: bid.maxFeePerGas, maxPriorityFeePerGas: bid.maxPriorityFeePerGas };
}

/**
 * A send needs a bid priced in dollars, and there is no default that is safe.
 *
 * `gasUsd` of zero passes every cap, so a missing ETH price must stop the send by
 * name rather than price the gas at nothing. The name is the same one the price
 * module uses, so one grep finds the whole refusal.
 */
function requirePricedBid(bid: FeeBid | undefined): FeeBid {
  if (bid === undefined || !(bid.ethUsd > 0) || !Number.isFinite(bid.worstCaseGasUsd)) {
    throw new Error('send refused (eth_usd_unavailable): the bid carries no ETH price');
  }
  return bid;
}

/** The chosen flash lender for the fresh pre-sign capacity check. */
function lenderForSigning(cfg: Config, opp: Opportunity): NonNullable<PreSendInput['lender']> {
  const source = lenderSourceFor(cfg.chainId, opp.loanSource);
  if (source === undefined) {
    throw new Error(
      `send refused (lender_capacity): the opportunity names no known flash lender (${opp.loanSource ?? 'none'}) for chain ${cfg.chainId}`,
    );
  }
  return {
    source,
    debtAsset: opp.debtAsset.address,
    debtAssetSymbol: opp.debtAsset.symbol,
    amount: opp.debtToCover,
  };
}

/**
 * Take the opportunity once: send = false simulates, send = true signs.
 * Both funding modes go through here so the keeper loop has one call.
 *
 * The cap gate runs first, on the amount this call is about to encode. A dry-run
 * simulation is refused too: building an over-cap calldata is the step the caps
 * exist to prevent, and "it was only a simulation" is how an unguarded builder
 * gets reused by a real one.
 *
 * Returns the transaction hash without waiting for it, so a 2s receipt never
 * stalls the watchlist. Confirmation, success and failure accounting happen in
 * the keeper, off the tick path.
 */
export async function act(
  cfg: Config,
  client: KeeperClient,
  wallet: KeeperWallet | undefined,
  authority: SigningAuthority,
  opp: Opportunity,
  send: boolean,
  bid?: FeeBid,
  allowlist?: PathAllowlist,
): Promise<ActResult | undefined> {
  // Arbitrum One orders by Priority Gas Auction. Before any send, the tip must
  // fit the configurable maxPriorityFeePerGas and stay strictly below the
  // expected net profit after gas for this attempt. A refusal names the cap.
  if (send && cfg.chainId === ARBITRUM_CHAIN_ID) {
    const priced = requirePricedBid(bid);
    if (!(cfg.priorityFeeGwei >= 0) || !Number.isFinite(cfg.priorityFeeGwei)) {
      throw new Error('send refused (priority_fee_cap): PRIORITY_FEE_GWEI is not a non-negative number');
    }
    const verdict = arbitrumPriorityFee({
      configuredMaxPriorityFeeWei: gweiToWei(cfg.priorityFeeGwei),
      offeredPriorityFeeWei: priced.maxPriorityFeePerGas,
      gasLimit: cfg.gasLimit,
      ethUsd: priced.ethUsd,
      expectedNetProfitAfterGasUsd: opp.netUsd,
      policyMaxPriorityFeeWei: gweiToWei(authority.policy.maxPriorityFeeGwei),
    });
    if (!verdict.ok) throw new Error(`send refused (${verdict.rule}): ${verdict.reason}`);
  }
  if (fundingMode(cfg) === 'direct' && authority.policy.requireFlashFunding) {
    throw new Error('send refused (requireFlashFunding): policy requires flash funding and a direct wallet send is not allowed');
  }
  requireCaps(authority.policy, { debtUsd: opp.debtToCoverUsd, gasUsd: opp.gasUsd }, authority.state, authority.override);
  return fundingMode(cfg) === 'flash'
    ? actFlash(cfg, client, wallet, authority, opp, send, bid, allowlist)
    : actDirect(cfg, client, wallet, authority, opp, send, bid);
}

/**
 * The L1 data fee for the transaction this call is about to send, in USD.
 *
 * The simulated path does not expose the signed bytes before broadcast, so the
 * payload is built from the same call request: same `to`, same calldata, same
 * gas and fee fields, zero signature. It cannot be broadcast and it has the size
 * the L1 fee is charged for.
 */
async function l1FeeUsd(
  client: KeeperClient,
  to: Address,
  data: Hex,
  gas: bigint,
  bid: FeeBid | undefined,
  ethUsd: number,
  chainId: number,
): Promise<{ usd: number; wei: bigint }> {
  const payload = representativePayload({
    to,
    data,
    gas,
    maxFeePerGas: bid?.maxFeePerGas ?? 0n,
    maxPriorityFeePerGas: bid?.maxPriorityFeePerGas ?? 0n,
    chainId,
  });
  const reading = await readL1FeeUsd(client, payload, ethUsd, chainId);
  if (reading.source === 'fallback') {
    log.warn(`cannot read the L1 fee (${reading.reason ?? 'unknown'}); charging the ${reading.usd} USD fallback to the daily budget`);
  }
  return { usd: reading.usd, wei: reading.wei };
}

/**
 * The L1 data fee for a dry-run simulation, priced from the same quote's ETH/USD
 * value. A chain other than Ethereum with no ETH price uses the measured L1
 * fallback ceiling rather than pretending the L1 cost is zero.
 */
async function dryRunL1Fee(
  client: KeeperClient,
  cfg: Config,
  opp: Opportunity,
  bid: FeeBid | undefined,
  to: Address,
  data: Hex,
): Promise<{ usd: number; wei: bigint }> {
  const ethUsd = bid?.ethUsd ?? opp.ethUsd;
  if (ethUsd !== undefined && Number.isFinite(ethUsd) && ethUsd > 0) {
    return l1FeeUsd(client, to, data, cfg.gasLimit, bid, ethUsd, cfg.chainId);
  }
  if (cfg.chainId === 1) return { usd: 0, wei: 0n };
  log.warn('dry-run quote has no ETH/USD value; charging the L1 fee fallback ceiling');
  return { usd: L1_FEE_FALLBACK_USD, wei: 0n };
}

/** Records one dry-run attempt, including a failed one, never silently dropping it. */
async function recordDryRunAttempt(input: {
  cfg: Config;
  client: KeeperClient;
  opp: Opportunity;
  bid: FeeBid | undefined;
  path: 'direct' | 'simulated';
  block: number;
  quoteTime: string;
  to: Address;
  data: Hex;
}): Promise<void> {
  const { cfg, client, opp, bid, path, block, quoteTime, to, data } = input;
  const l1 = await dryRunL1Fee(client, cfg, opp, bid, to, data);
  const context = buildAttemptContext({
    path,
    chain: cfg.chainId,
    block,
    quoteTime,
    gasUsd: opp.gasUsd,
    l1FeeUsd: l1.usd,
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
  const netUsd = opp.netUsd + (opp.l1FeeUsd ?? 0) - l1.usd;
  const failed = !(netUsd > 0);
  writeAttempt({
    ...context,
    netUsd,
    id: `sim:${block}:${opp.user}`,
    ...(failed
      ? {
          audit: {
            cause: `dry-run net after gas, L1 fee and slippage is ${netUsd} USD (zero or below)`,
            change: 'record the dry-run attempt as FAILED and send nothing',
          },
        }
      : {}),
  });
}

async function actFlash(
  cfg: Config,
  client: KeeperClient,
  wallet: KeeperWallet | undefined,
  authority: SigningAuthority,
  opp: Opportunity,
  send: boolean,
  bid?: FeeBid,
  allowlist?: PathAllowlist,
): Promise<ActResult | undefined> {
  const target = cfg.flashLiquidator;
  if (target === undefined) throw new Error('flash mode without FLASH_LIQUIDATOR');
  const quoteTime = new Date().toISOString();

  if (wallet === undefined) {
    if (send) throw new Error('send refused (wallet): no signer key, nothing was signed');
    log.info('[dry run] no PRIVATE_KEY set, so the flash call has no sender to simulate from');
    return undefined;
  }

  // The size guard runs before the path is built. A route above the measured
  // exit depth or above the hard cap keeps the bonus but pays it away in
  // slippage, so the attempt is refused here with the asset, the binding limit
  // and both numbers, and no calldata exists.
  refuseOversized(opp);

  const swapPath = await sendSwapPathFor(
    client,
    cfg,
    opp.collateralAsset.address,
    opp.debtAsset.address,
    allowlist,
    opp.swapPath,
  );
  const params = liquidateParams(opp, swapPath, swapDeadline(Date.now()));

  log.info('preparing flash liquidation', {
    contract: target,
    route: opp.collateralAsset.symbol + '->' + opp.debtAsset.symbol,
    debtToCover: params.debtToCover.toString(),
  });

  const fees = feeFields(bid);
  const { request } = await client.simulateContract({
    address: target,
    abi: flashLiquidatorAbi,
    functionName: 'liquidate',
    args: [liquidateArgs(params)],
    account: wallet.account,
    gas: cfg.gasLimit,
    ...fees,
  });

  if (!send) {
    log.info('[dry run] flash simulation succeeded — the liquidation would repay itself');
    const block = Number(await client.getBlockNumber());
    await recordDryRunAttempt({
      cfg,
      client,
      opp,
      bid,
      path: 'simulated',
      block,
      quoteTime,
      to: target,
      data: liquidateData(params),
    });
    return undefined;
  }

  // The L1 data fee is read on the payload about to be signed, then charged to
  // the same budget the execution gas is charged to. Without it a day's spend
  // could come in one L1 fee over `maxDailyGasUsd` per send.
  //
  // A send with no priced bid has no gas in dollars, and a cap compared against
  // zero dollars passes anything. Refuse by name instead of signing.
  const priced = requirePricedBid(bid);
  const ethUsd = priced.ethUsd;
  const l1 = ethUsd > 0 ? await l1FeeUsd(client, target, liquidateData(params), cfg.gasLimit, bid, ethUsd, cfg.chainId) : { usd: 0, wei: 0n };
  const l1Usd = l1.usd;
  const spendGasUsd = (bid?.worstCaseGasUsd ?? 0) + l1Usd;
  requireCaps(
    authority.policy,
    { debtUsd: opp.debtToCoverUsd, gasUsd: spendGasUsd },
    authority.state,
    authority.override,
  );

  const nonce = await client.getTransactionCount({ address: wallet.account.address, blockTag: 'pending' });
  const lender = lenderForSigning(cfg, opp);
  await preSendGuard({
    expectedChainId: cfg.chainId,
    contract: target,
    ...(cfg.flashLiquidatorCodeHash === undefined ? {} : { expectedCodeHash: cfg.flashLiquidatorCodeHash }),
    operatorContract: target,
    signer: wallet.account.address,
    payloadNonce: nonce,
    gasCostWei: cfg.gasLimit * priced.maxFeePerGas,
    reserveWei: cfg.minSignerEthWei,
    lender,
    simulate: async () => {
      const answer = await client.call({ account: wallet.account, to: target, data: liquidateData(params) });
      return answer.data ?? '0x';
    },
    reads: keeperPreSendReads(client),
  });
  const hash = await wallet.writeContract({ ...request, nonce });
  log.info(`liquidate sent: ${hash}`, { l1FeeUsd: Number(l1Usd.toFixed(4)), spendGasUsd: Number(spendGasUsd.toFixed(4)) });
  const attempt = buildAttemptContext({
    path: 'simulated',
    chain: cfg.chainId,
    block: 0,
    quoteTime,
    gasUsd: bid?.worstCaseGasUsd ?? 0,
    l1FeeUsd: l1Usd,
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
  return { hash, spendGasUsd, extraGasWei: l1.wei, attempt };
}

async function actDirect(
  cfg: Config,
  client: KeeperClient,
  wallet: KeeperWallet | undefined,
  authority: SigningAuthority,
  opp: Opportunity,
  send: boolean,
  bid?: FeeBid,
): Promise<ActResult | undefined> {
  const quoteTime = new Date().toISOString();
  if (wallet === undefined) {
    if (send) throw new Error('send refused (wallet): no signer key, nothing was signed');
    log.info('[dry run] no PRIVATE_KEY set, so the call has no sender to simulate from');
    return undefined;
  }

  if (!opp.affordable) {
    const message = `wallet does not hold ${usd(opp.debtToCoverUsd)} of ${opp.debtAsset.symbol}`;
    if (send) throw new Error(`${message}; deploy a FlashLiquidator or fund the wallet`);
    log.info(`[dry run] ${message}; set FLASH_LIQUIDATOR to liquidate without capital`);
    return undefined;
  }

  const args = [
    opp.collateralAsset.address,
    opp.debtAsset.address,
    opp.user,
    opp.debtToCover,
    false,
  ] as const;
  const directData = encodeFunctionData({ abi: poolAbi, functionName: 'liquidationCall', args });

  // A send with no priced bid has no gas in dollars, and a cap compared against
  // zero dollars passes anything. Refuse by name before the approve goes out.
  if (send) bid = requirePricedBid(bid);
  const fees = feeFields(bid);
  let l1Usd = 0;
  let l1Wei = 0n;
  let spendGasUsd = 0;

  if (send) {
    const priced = requirePricedBid(bid);
    // The L1 charge and the caps run before the approve. A refusal after the
    // approval would leave a stray allowance with no liquidation behind it.
    const l1 =
      priced.ethUsd > 0
        ? await l1FeeUsd(
            client,
            cfg.poolAddress,
            directData,
            cfg.gasLimit,
            bid,
            priced.ethUsd,
            cfg.chainId,
          )
        : { usd: 0, wei: 0n };
    l1Usd = l1.usd;
    l1Wei = l1.wei;
    spendGasUsd = (bid?.worstCaseGasUsd ?? 0) + l1Usd;
    requireCaps(
      authority.policy,
      { debtUsd: opp.debtToCoverUsd, gasUsd: spendGasUsd },
      authority.state,
      authority.override,
    );

    const allowance = await client.readContract({
      address: opp.debtAsset.address,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [wallet.account.address, cfg.poolAddress],
    });

    if (allowance < opp.debtToCover) {
      // Approve the repayment, not an unlimited allowance. The Pool only ever
      // pulls `debtToCover`, and this transaction is sent before the liquidation
      // is simulated: an approval that survives a failed liquidation must be the
      // size of one repayment, never the wallet's whole balance.
      const approveNonce = await client.getTransactionCount({ address: wallet.account.address, blockTag: 'pending' });
      await preSendGuard({
        expectedChainId: cfg.chainId,
        contract: opp.debtAsset.address,
        signer: wallet.account.address,
        payloadNonce: approveNonce,
        // The same gas and balance check the swap uses, for the whole path: the
        // approve and the swap after it, both at cfg.gasLimit and the bid's max
        // fee. A wallet that can pay only one is refused before the approve.
        gasCostWei: cfg.gasLimit * priced.maxFeePerGas * 2n,
        reserveWei: cfg.minSignerEthWei,
        simulate: async () => {
          const answer = await client.call({
            account: wallet.account,
            to: opp.debtAsset.address,
            data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [cfg.poolAddress, opp.debtToCover] }),
          });
          return answer.data ?? '0x';
        },
        reads: keeperPreSendReads(client),
      });
      log.info(`approving ${opp.debtAsset.symbol} for the Aave Pool`);
      const approveHash = await wallet.writeContract({
        address: opp.debtAsset.address,
        abi: erc20Abi,
        functionName: 'approve',
        args: [cfg.poolAddress, opp.debtToCover],
        gas: cfg.gasLimit,
        ...fees,
        nonce: approveNonce,
      });
      const approved = await client.waitForTransactionReceipt({ hash: approveHash });
      if (approved.status !== 'success') throw new Error(`approve reverted (${approveHash})`);
    }
  }
  const { request } = await client.simulateContract({
    address: cfg.poolAddress,
    abi: poolAbi,
    functionName: 'liquidationCall',
    args,
    account: wallet.account,
    gas: cfg.gasLimit,
    ...fees,
  });

  if (!send) {
    log.info('[dry run] direct liquidation simulation succeeded');
    const block = Number(await client.getBlockNumber());
    await recordDryRunAttempt({
      cfg,
      client,
      opp,
      bid,
      path: 'direct',
      block,
      quoteTime,
      to: cfg.poolAddress,
      data: directData,
    });
    return undefined;
  }

  const nonce = await client.getTransactionCount({ address: wallet.account.address, blockTag: 'pending' });
  await preSendGuard({
    expectedChainId: cfg.chainId,
    contract: cfg.poolAddress,
    signer: wallet.account.address,
    payloadNonce: nonce,
    gasCostWei: cfg.gasLimit * requirePricedBid(bid).maxFeePerGas,
    reserveWei: cfg.minSignerEthWei,
    simulate: async () => {
      const answer = await client.call({
        account: wallet.account,
        to: cfg.poolAddress,
        data: directData,
      });
      return answer.data ?? '0x';
    },
    reads: keeperPreSendReads(client),
  });
  const hash = await wallet.writeContract({ ...request, nonce });
  log.info(`liquidationCall sent: ${hash}`, { l1FeeUsd: Number(l1Usd.toFixed(4)) });
  const attempt = buildAttemptContext({
    path: 'direct',
    chain: cfg.chainId,
    block: 0,
    quoteTime,
    gasUsd: bid?.worstCaseGasUsd ?? 0,
    l1FeeUsd: l1Usd,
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
  return { hash, spendGasUsd, extraGasWei: l1Wei, attempt };
}
