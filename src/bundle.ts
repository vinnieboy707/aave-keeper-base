// PURPOSE: The pre-signed bundle send path.
/**
 * The pre-signed bundle send path.
 *
 * The measured facts this exists for, from `docs/COMPETITION-MAINNET.md` and the
 * stored read-only receipt scan `data/bundle-gas-mainnet-2026-12-21.json`
 * (20 events and 14 unique winning transactions, window blocks
 * 26,408,300-26,624,300, read 2026-12-21 11:24:47 PST): *
 * - The crossing and the win share one block in 10 of 20 events. A keeper that
 *   discovers the crossing inside the block has already lost those.
 * - 7 of 20 winners paid no priority fee at all, and 3 of those paid 0.075–0.131
 *   ETH straight to the block's fee recipient. A tip is not how a mainnet
 *   liquidation is bought; a coinbase transfer is.
 * - Titan built 10 of 14 measured blocks, and the Flashbots relay is
 *   permissionless. So the same signed bytes go to both, in parallel.
 * - The 14 unique winning transactions have a median gas used of 622,971
 *   (median per event 1,198,285) and a maximum of 7,691,214 against our flat
 *   2,500,000 bid floor. Pricing every attempt at 2.5M overstates the cost of
 *   the ones that fit and invites a bid the profit cannot pay for.
 *
 * What this file is: the decisions, and nothing that touches a key. The payload
 * is signed by the caller (`src/prepared.ts` holds the signer), the relay is an
 * injected `post`, and the clock is an argument. Every refusal is a rule with a
 * name, so a test can prove it fires.
 *
 * What this file is not: a second send path. `BUNDLE_SEND=false` is the default,
 * and the keeper's own `actOn` stays the only place that decides to send.
 */
import { getAddress, isAddress, zeroAddress, type Address, type Hex } from 'viem';

/** The two permissionless relays. Neither needs an account or a key. */
export const BUNDLE_RELAYS = ['https://relay.flashbots.net', 'https://rpc.titanbuilder.xyz'] as const;

/** The time one relay gets to answer one bundle before the attempt is FAILED. */
export const BUNDLE_RELAY_TIMEOUT_MS = 4_000;

/** The narrow fetch shape a relay call needs, so a test can stand in without a cast. */
export type RelayFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

/**
 * Posts one JSON-RPC bundle body to one relay with a timeout.
 *
 * Every failure throws: a transport error, a timeout, a non-2xx answer or a body
 * that is not JSON. A relay that did not answer is FAILED and never silently
 * accepted. `submitBundle` records the throw as FAILED and names it in the log.
 */
export async function postBundleRelay(
  relay: string,
  body: string,
  options: { fetchImpl?: RelayFetch; timeoutMs?: number } = {},
): Promise<unknown> {
  const doFetch: RelayFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? BUNDLE_RELAY_TIMEOUT_MS;
  const response = await doFetch(relay, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`relay ${relay} answered HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`relay ${relay} answered something that is not JSON: ${text.slice(0, 200)}`);
  }
}

/** The default net above which an entry must use the same-block bundle (m341). */
export const DEFAULT_BUNDLE_ABOVE_NET_USD = 1_000;

/**
 * The entry gate for the same-block bundle (m341, Chenzo yes 2026-12-24).
 *
 * An entry with net above `thresholdUsd` must not skip the bundle. It needs
 * both `BUNDLE_SEND=true` and a pre-signed armed payload: when either is off
 * the entry is refused, never sent by the plain path. At or below the
 * threshold the gate does not constrain the send. A bad threshold fails closed.
 */
export interface BundleEntryGate {
  required: boolean;
  ok: boolean;
  rule?: 'bundleRequired';
  reason?: string;
}

export function bundleEntryGate(input: {
  netUsd: number;
  thresholdUsd: number;
  bundleSend: boolean;
  bundleArmed: boolean;
}): BundleEntryGate {
  if (!Number.isFinite(input.thresholdUsd) || input.thresholdUsd < 0) {
    return {
      required: true,
      ok: false,
      rule: 'bundleRequired',
      reason: `bundle threshold is not a finite non-negative USD amount: ${String(input.thresholdUsd)}`,
    };
  }
  const net = Number.isFinite(input.netUsd) ? input.netUsd : Number.POSITIVE_INFINITY;
  if (net <= input.thresholdUsd) return { required: false, ok: true };
  if (!input.bundleSend) {
    return {
      required: true,
      ok: false,
      rule: 'bundleRequired',
      reason: `entry net $${Math.round(net)} is above $${Math.round(input.thresholdUsd)}; same-block bundle is required and BUNDLE_SEND is off`,
    };
  }
  if (!input.bundleArmed) {
    return {
      required: true,
      ok: false,
      rule: 'bundleRequired',
      reason: `entry net $${Math.round(net)} is above $${Math.round(input.thresholdUsd)}; same-block bundle is required and no pre-signed bundle is armed`,
    };
  }
  return { required: true, ok: true };
}

/** The share of the expected net profit a bundle may pay, in bps. 15% = 1500. */
export const BUNDLE_PROFIT_SHARE_BPS = 1_500;
/** Hard ceiling per attempt while the operator holds under 0.01 ETH. */
export const BUNDLE_MAX_BID_WEI = 1_000_000_000_000_000n;
/**
 * The measured bound on gas a liquidation of this kind has used: the observed
 * maximum 7,691,214 gas in `data/bundle-gas-mainnet-2026-12-21.json` (20 events,
 * 14 unique transactions, window blocks 26,408,300-26,624,300, read 2026-12-21)
 * plus 20% headroom: ceil(7,691,214 * 12,000 / 10,000) = 9,229,457.
 */
export const BUNDLE_MEASURED_GAS_BOUND = 9_229_457n;
/**
 * Gas the builder payment uses: a plain ETH transfer with no calldata. Source:
 * Ethereum Yellow Paper intrinsic gas rule, 21,000 gas for a value transfer
 * (G_transaction = 21,000; zero data bytes).
 */
export const BUNDLE_PAYMENT_GAS = 21_000n;
/**
 * The floor under the per-route estimate: a route may not be bid below this.
 * Derived from `data/bundle-gas-mainnet-2026-12-21.json` (20 events, 14 unique
 * transactions, window blocks 26,408,300-26,624,300, read 2026-12-21): the
 * unique-transaction median gas used is 622,971, rounded up to the next 50,000.
 */
export const BUNDLE_GAS_FLOOR = 650_000n;
/** Padding applied to the per-route estimate before the bid uses it. */
export const BUNDLE_GAS_PAD_BPS = 12_000;

export type BundleRefusal = { ok: false; rule: string; reason: string };

/**
 * The gas a bundle bids, from the route's own estimate.
 *
 * `max(estimate * 1.2, 650,000)`, and never the flat 2,500,000.
 *
 * A padded number is refused: an estimate of zero, a missing estimate, or an
 * estimate whose padded value is already at or above the measured bound means the
 * route was not measured, and a bid built on it is a guess. The keeper refuses
 * the attempt rather than submit a bid it cannot pay for.
 */
export function bundleGas(input: {
  estimate: bigint | undefined;
  measuredBound?: bigint;
  floor?: bigint;
  padBps?: number;
}): { ok: true; gas: bigint } | BundleRefusal {
  const bound = input.measuredBound ?? BUNDLE_MEASURED_GAS_BOUND;
  const floor = input.floor ?? BUNDLE_GAS_FLOOR;
  const padBps = input.padBps ?? BUNDLE_GAS_PAD_BPS;
  if (input.estimate === undefined || input.estimate <= 0n) {
    return {
      ok: false,
      rule: 'gas-unestimated',
      reason: 'the route has no gas estimate, and a padded number is not a bid',
    };
  }
  const padded = (input.estimate * BigInt(padBps)) / 10_000n;
  const gas = padded > floor ? padded : floor;
  if (input.estimate >= bound) {
    return {
      ok: false,
      rule: 'gas-above-bound',
      reason: `the route estimates ${input.estimate} gas, above the measured bound of ${bound}; refusing to bid on it`,
    };
  }
  if (gas >= bound) {
    return {
      ok: false,
      rule: 'gas-above-bound',
      reason: `the padded bid is ${gas} gas, at or above the measured bound of ${bound}; refusing to bid on it`,
    };
  }
  return { ok: true, gas };
}

export interface BundleBidOk {
  ok: true;
  bidWei: bigint;
  /** The bid in USD, for the record. */
  bidUsd: number;
  shareBps: number;
  /** Net profit after the bid, in USD. */
  netAfterBidUsd: number;
  /** True when the hard ceiling, not the share, set the bid. */
  capped: boolean;
}

/**
 * The bid: 15% of the expected net profit, capped at 0.001 ETH, and never so
 * large that what is left falls under the contract's floor.
 *
 * The cap is a refusal, not a clamp. A trade whose 15% is worth more than the
 * ceiling is a trade this operator has not funded the bidding for: clamping the
 * bid to the ceiling would under-pay the builder and lose the block anyway, so
 * the attempt is refused instead and the reason says which number did it.
 */
export function bundleBid(input: {
  netProfitUsd: number;
  ethUsd: number;
  floorUsd: number;
  shareBps?: number;
  capWei?: bigint;
}): BundleBidOk | BundleRefusal {
  const shareBps = input.shareBps ?? BUNDLE_PROFIT_SHARE_BPS;
  const capWei = input.capWei ?? BUNDLE_MAX_BID_WEI;
  if (!(input.netProfitUsd > 0) || !(input.ethUsd > 0)) {
    return {
      ok: false,
      rule: 'no-profit',
      reason: `expected net profit ${input.netProfitUsd} USD at ${input.ethUsd} USD per ETH is not a profit`,
    };
  }
  if (!Number.isFinite(input.floorUsd) || input.floorUsd < 0) {
    return {
      ok: false,
      rule: 'below-floor',
      reason: `floorUsd ${String(input.floorUsd)} must be a finite, non-negative USD amount`,
    };
  }
  const shareUsd = (input.netProfitUsd * shareBps) / 10_000;
  const shareWei = BigInt(Math.floor((shareUsd / input.ethUsd) * 1e18));
  if (shareWei > capWei) {
    return {
      ok: false,
      rule: 'bid-above-ceiling',
      reason:
        `${shareBps / 100}% of ${input.netProfitUsd.toFixed(2)} USD is ${shareWei} wei, ` +
        `above the ${capWei} wei ceiling for an operator under 0.01 ETH`,
    };
  }
  const bidUsd = (Number(shareWei) / 1e18) * input.ethUsd;
  const netAfterBidUsd = input.netProfitUsd - bidUsd;
  if (netAfterBidUsd < input.floorUsd) {
    return {
      ok: false,
      rule: 'below-floor',
      reason:
        `profit after the bid is ${netAfterBidUsd.toFixed(2)} USD, ` +
        `under the contract's floor of ${input.floorUsd.toFixed(2)} USD`,
    };
  }
  return { ok: true, bidWei: shareWei, bidUsd, shareBps, netAfterBidUsd, capped: false };
}

/**
 * The block range a signed payload is valid for.
 *
 * One block, exactly the block it was signed for. A payload is priced from a
 * position read at one head, so a different target block is a different trade:
 * the nonce may be right and the gas may be right, and the swap depth is not.
 * A payload past its TTL is refused for the same reason.
 */
export function bundleWindow(input: {
  signedBlock: number;
  targetBlock: number;
  signedAt: number;
  now: number;
  ttlMs: number;
}): { ok: true } | BundleRefusal {
  // A payload is priced against block N and is valid for block N+1, exactly.
  // Reusing it at N+2 is a different block with the same nonce: the position may
  // have moved, and a second attempt on that nonce cannot land anyway.
  if (input.targetBlock !== input.signedBlock + 1) {
    return {
      ok: false,
      rule: 'wrong-block',
      reason:
        `the payload was priced against block ${input.signedBlock} and is valid for ${input.signedBlock + 1}, ` +
        `not for ${input.targetBlock}`,
    };
  }
  const age = input.now - input.signedAt;
  if (age > input.ttlMs) {
    return {
      ok: false,
      rule: 'expired',
      reason: `the payload is ${age} ms old, the TTL is ${input.ttlMs} ms`,
    };
  }
  if (age < 0) {
    return { ok: false, rule: 'expired', reason: `the payload is dated ${-age} ms in the future` };
  }
  return { ok: true };
}

/**
 * One nonce, one submission.
 *
 * A bundle is submitted to two relays, and both may mine it. The nonce is claimed
 * before the first post and released only when neither relay reported the
 * transaction as included, so a second attempt on the same nonce is refused while
 * the first could still land. Two attempts with one nonce is one attempt that
 * burns gas and one that cannot land.
 */
export class NonceBook {
  private readonly claimed = new Map<number, { at: number; block: number }>();

  /** True when this call took the nonce; false when it was already claimed. */
  claim(nonce: number, at: number, block: number): boolean {
    if (this.claimed.has(nonce)) return false;
    this.claimed.set(nonce, { at, block });
    return true;
  }

  release(nonce: number): void {
    this.claimed.delete(nonce);
  }

  /**
   * Releases every claim whose target block has passed. A bundle accepted for
   * block N can no longer land once block N is mined, so its nonce is free.
   */
  expire(headBlock: number): number[] {
    const released: number[] = [];
    for (const [nonce, claim] of this.claimed) {
      if (headBlock >= claim.block) {
        this.claimed.delete(nonce);
        released.push(nonce);
      }
    }
    return released;
  }

  holder(nonce: number): { at: number; block: number } | undefined {
    return this.claimed.get(nonce);
  }

  get size(): number {
    return this.claimed.size;
  }
}

export interface RelayAnswer {
  relay: string;
  /** `accepted` means the relay took the bytes, not that the block included them. */
  status: 'accepted' | 'refused' | 'FAILED';
  ms: number;
  error?: string;
}

export interface BundleRecord {
  block: number;
  nonce: number;
  /** keccak256 of the signed liquidation bytes. */
  digest: Hex;
  gasBid: bigint;
  bidWei: bigint;
  bidUsd: number;
  relays: RelayAnswer[];
  /** True when any relay accepted the bytes. Not the same as included. */
  accepted: boolean;
  /** The builder that built the block, read after the fact. Empty when unread. */
  builder: string;
  included: boolean;
  gasUsed: string;
  paymentWei: string;
}

/**
 * Sends one signed bundle to every relay, in parallel, and records each answer.
 *
 * A relay that throws is `FAILED` with its error and does not stop the others:
 * the point of two relays is that one may be down, or may refuse a bundle for a
 * reason the other does not apply. `accepted: true` means at least one relay took
 * the bytes. It is not a fill, and this record never claims one.
 */
export async function submitBundle(input: {
  relays: readonly string[];
  body: string;
  post: (relay: string, body: string) => Promise<unknown>;
  now: () => number;
  onError?: (relay: string, message: string) => void;
}): Promise<RelayAnswer[]> {
  const answers = await Promise.all(
    input.relays.map(async (relay): Promise<RelayAnswer> => {
      const started = input.now();
      try {
        const answer = await input.post(relay, input.body);
        const message = relayMessage(answer);
        return message === undefined
          ? { relay, status: 'accepted', ms: input.now() - started }
          : { relay, status: 'refused', ms: input.now() - started, error: message };
      } catch (err) {
        const message = err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err);
        input.onError?.(relay, message ?? 'unknown');
        return { relay, status: 'FAILED', ms: input.now() - started, error: message ?? 'unknown' };
      }
    }),
  );
  return answers;
}

/** The relay's own error, when its answer carries one. Never guessed. */
function relayMessage(answer: unknown): string | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const record = answer as { error?: unknown; message?: unknown };
  const error = record.error ?? record.message;
  if (error === undefined || error === null) return undefined;
  return typeof error === 'string' ? error : JSON.stringify(error);
}

/**
 * The JSON-RPC body every relay accepts: `eth_sendBundle` with one block target.
 *
 * Flashbots reads `params[0].txs`, `blockNumber` and `minTimestamp`; Titan reads
 * the same shape. The payment transaction is the second element, and it pays the
 * block's fee recipient, not a tip.
 */
export function bundleBody(input: {
  txs: readonly Hex[];
  targetBlock: number;
  id?: number;
}): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: input.id ?? 1,
    method: 'eth_sendBundle',
    params: [
      {
        txs: input.txs,
        blockNumber: `0x${input.targetBlock.toString(16)}`,
        revertingTxHashes: [],
      },
    ],
  });
}

/**
 * The full ETH a bundle attempt needs: the builder payment value plus gas for
 * the liquidation and the payment, at the maximum fee the payload signed.
 */
export function bundleCostWei(input: {
  bidWei: bigint;
  gasBid: bigint;
  maxFeePerGas: bigint;
  paymentGas?: bigint;
}): bigint {
  return input.bidWei + (input.gasBid + (input.paymentGas ?? BUNDLE_PAYMENT_GAS)) * input.maxFeePerGas;
}

export type FeeRecipientCheck = { ok: true; address: Address } | { ok: false; reason: string };

/**
 * The builder payment recipient: a real address, checksummed, never zero.
 *
 * The parent block's fee recipient is where the bid goes. A malformed value or
 * the zero address must refuse the attempt before the payment is signed.
 */
export function resolveFeeRecipient(input: { miner: string }): FeeRecipientCheck {
  if (!isAddress(input.miner, { strict: false })) {
    return { ok: false, reason: `the parent block fee recipient "${input.miner}" is not an address` };
  }
  const address = getAddress(input.miner.toLowerCase());
  if (address === zeroAddress) {
    return { ok: false, reason: 'the parent block fee recipient is the zero address, so the payment would burn the bid' };
  }
  return { ok: true, address };
}

/** The block's fee recipient, the address the payment transaction pays. */
export function paymentTx(input: {
  feeRecipient: Address;
  bidWei: bigint;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  nonce: number;
  chainId: number;
}): {
  to: Address;
  value: bigint;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  nonce: number;
  chainId: number;
  type: 'eip1559';
  data: Hex;
} {
  return {
    to: input.feeRecipient,
    value: input.bidWei,
    gas: input.gas,
    maxFeePerGas: input.maxFeePerGas,
    maxPriorityFeePerGas: input.maxPriorityFeePerGas,
    nonce: input.nonce,
    chainId: input.chainId,
    type: 'eip1559',
    data: '0x',
  };
}
