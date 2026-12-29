/**
 * Private submission path and configurable builder tip (2026-12-29).
 *
 * Two modes, both off by default through `PRIVATE_SUBMISSION=false`:
 * - `protect`: the fixed Flashbots Protect Fast Mode write URL from
 *   `src/write-path.ts`. No builder tip is paid on this path.
 * - `bundle`: an `eth_sendBundle` body for Flashbots and Titan. The builder tip
 *   is a share of expected net profit, set by `BUILDER_TIP_SHARE_BPS`. It
 *   defaults to 0 (off), is capped at 2000 bps (20%), and refuses when the
 *   share would pass the existing per-attempt ceiling or drop profit below the
 *   floor. A configured positive share requires a signed payment transaction;
 *   it is never silently dropped.
 *
 * This module only plans. It holds no key, signs nothing and sends nothing.
 */
import type { Hex } from 'viem';
import { BUNDLE_MAX_BID_WEI, BUNDLE_RELAYS, bundleBid, bundleBody } from './bundle.js';
import { MAINNET_WRITE_URL, assertMainnetWriteUrl } from './write-path.js';

/** Off unless the operator turns it on. */
export const DEFAULT_BUILDER_TIP_SHARE_BPS = 0;
/** Hard cap on the configured share of profit: 20%. */
export const MAX_BUILDER_TIP_SHARE_BPS = 2_000;

export interface PrivateSubmissionConfig {
  enabled: boolean;
  mode: 'protect' | 'bundle';
  builderTipShareBps: number;
  maxBidWei: bigint;
}

function parseBool(raw: string | undefined, name: string, fallback: boolean): boolean {
  const value = raw?.trim().toLowerCase();
  if (value === undefined || value === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`${name} must be true or false, got "${raw ?? ''}"`);
}

/** Read the private submission settings from the environment, with safe defaults. */
export function privateSubmissionConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PrivateSubmissionConfig {
  const enabled = parseBool(env.PRIVATE_SUBMISSION, 'PRIVATE_SUBMISSION', false);
  const modeRaw = env.PRIVATE_SUBMISSION_MODE?.trim().toLowerCase();
  const mode = modeRaw === undefined || modeRaw === '' ? 'protect' : modeRaw;
  if (mode !== 'protect' && mode !== 'bundle') {
    throw new Error(`PRIVATE_SUBMISSION_MODE must be protect or bundle, got "${env.PRIVATE_SUBMISSION_MODE ?? ''}"`);
  }
  const shareRaw = env.BUILDER_TIP_SHARE_BPS?.trim();
  const share = shareRaw === undefined || shareRaw === '' ? DEFAULT_BUILDER_TIP_SHARE_BPS : Number(shareRaw);
  if (!Number.isInteger(share) || share < 0 || share > MAX_BUILDER_TIP_SHARE_BPS) {
    throw new Error(
      `BUILDER_TIP_SHARE_BPS must be an integer from 0 to ${MAX_BUILDER_TIP_SHARE_BPS}, got "${env.BUILDER_TIP_SHARE_BPS ?? ''}"`,
    );
  }
  return { enabled, mode, builderTipShareBps: share, maxBidWei: BUNDLE_MAX_BID_WEI };
}

export type PrivateSubmissionPlan =
  | {
      ok: true;
      mode: 'protect';
      endpoint: string;
      builderTipWei: 0n;
      tipEnabled: false;
    }
  | {
      ok: true;
      mode: 'bundle';
      relays: readonly string[];
      body: string;
      builderTipWei: bigint;
      builderTipUsd: number;
      tipEnabled: boolean;
      txs: readonly Hex[];
    }
  | { ok: false; rule: string; reason: string };

/** Build the private submission plan. No signing and no network call. */
export function planPrivateSubmission(input: {
  cfg: PrivateSubmissionConfig;
  targetBlock: number;
  signedLiquidationTxs: readonly Hex[];
  signedPaymentTx?: Hex;
  netProfitUsd: number;
  ethUsd: number;
  floorUsd: number;
}): PrivateSubmissionPlan {
  const { cfg } = input;
  if (!cfg.enabled) {
    return {
      ok: false,
      rule: 'private-submission-off',
      reason: 'PRIVATE_SUBMISSION=false (default); the public write path stays in charge',
    };
  }
  if (cfg.mode === 'protect') {
    if (cfg.builderTipShareBps > 0) {
      return {
        ok: false,
        rule: 'tip-requires-bundle',
        reason: 'a builder tip is only paid in bundle mode; set PRIVATE_SUBMISSION_MODE=bundle or BUILDER_TIP_SHARE_BPS=0',
      };
    }
    try {
      assertMainnetWriteUrl(MAINNET_WRITE_URL);
    } catch (error) {
      return {
        ok: false,
        rule: 'invalid-protect-url',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    return { ok: true, mode: 'protect', endpoint: MAINNET_WRITE_URL, builderTipWei: 0n, tipEnabled: false };
  }
  if (input.signedLiquidationTxs.length === 0) {
    return { ok: false, rule: 'missing-liquidation-tx', reason: 'bundle mode needs at least one signed liquidation tx' };
  }
  const bid = bundleBid({
    netProfitUsd: input.netProfitUsd,
    ethUsd: input.ethUsd,
    floorUsd: input.floorUsd,
    shareBps: cfg.builderTipShareBps,
    capWei: cfg.maxBidWei,
  });
  if (!bid.ok) return { ok: false, rule: bid.rule, reason: bid.reason };
  if (cfg.builderTipShareBps > 0 && input.signedPaymentTx === undefined) {
    return {
      ok: false,
      rule: 'builder-payment-missing',
      reason: `builder tip share ${cfg.builderTipShareBps} bps is on, so a signed payment transaction is required`,
    };
  }
  const tipEnabled = cfg.builderTipShareBps > 0 && bid.bidWei > 0n;
  const txs: Hex[] =
    tipEnabled && input.signedPaymentTx !== undefined
      ? [...input.signedLiquidationTxs, input.signedPaymentTx]
      : [...input.signedLiquidationTxs];
  const body = bundleBody({ txs, targetBlock: input.targetBlock });
  return {
    ok: true,
    mode: 'bundle',
    relays: [...BUNDLE_RELAYS],
    body,
    builderTipWei: bid.bidWei,
    builderTipUsd: bid.bidUsd,
    tipEnabled,
    txs,
  };
}
