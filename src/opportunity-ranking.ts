/**
 * Gas-saving opportunity ranking (2026-12-29).
 *
 * Rules from the measured competitor bottlenecks:
 * - Arbitrum same-chain arbitrage is dead ground unless a measured gap is fresh
 *   and large. A candidate on Arbitrum without a measured gap, with a stale gap
 *   or with a net that is too small or too close to its floor is skipped, not
 *   sent.
 * - On Ethereum mainnet, liquidations rank ahead of tip-war arbitrage. A
 *   mainnet liquidation stays first even when a mainnet arbitrage shows a larger
 *   nominal net, because the arbitrage gives most of its gross to builders.
 *
 * Pure ranking only: no gas is spent, no key is read, nothing is signed or sent.
 */

export interface RankingConfig {
  /** Maximum age of an Arbitrum gap read, in milliseconds. */
  maxArbGapAgeMs: number;
  /** Minimum net USD for an Arbitrum gap to count as large. */
  minArbGapNetUsd: number;
  /** Minimum USD above the gap's own floor for an Arbitrum gap to count as large. */
  minArbGapOverFloorUsd: number;
}

export const DEFAULT_RANKING_CONFIG: Readonly<RankingConfig> = Object.freeze({
  maxArbGapAgeMs: 30_000,
  minArbGapNetUsd: 50,
  minArbGapOverFloorUsd: 25,
});

export interface MeasuredGap {
  measured: boolean;
  netUsd: number | null;
  floorUsd?: number | null;
  readAtMs?: number | null;
  block?: number | null;
}

export interface OpportunityCandidate {
  id: string;
  chain: 'ethereum' | 'base' | 'arbitrum' | string;
  kind: 'liquidation' | 'arbitrage';
  netUsd: number;
  gap?: MeasuredGap;
}

export interface RankedOpportunity {
  id: string;
  chain: string;
  kind: string;
  netUsd: number;
  tier: number;
  tierReason: string;
}

export interface SkippedOpportunity {
  id: string;
  chain: string;
  kind: string;
  rule: string;
  reason: string;
}

export type ArbitrumGapVerdict =
  | { ok: true }
  | {
      ok: false;
      rule: 'arbitrum_no_measured_gap' | 'arbitrum_gap_stale' | 'arbitrum_gap_small';
      reason: string;
    };

/** Whether an Arbitrum gap is measured, fresh and large enough to spend gas on. */
export function arbitrumGapVerdict(
  gap: MeasuredGap | undefined,
  cfg: RankingConfig,
  nowMs: number,
): ArbitrumGapVerdict {
  if (gap === undefined || gap.measured !== true || gap.netUsd === null || !Number.isFinite(gap.netUsd)) {
    return { ok: false, rule: 'arbitrum_no_measured_gap', reason: 'no measured Arbitrum gap; dead ground is skipped' };
  }
  if (gap.readAtMs === null || gap.readAtMs === undefined || !Number.isFinite(gap.readAtMs)) {
    return { ok: false, rule: 'arbitrum_gap_stale', reason: 'Arbitrum gap has no read time; it is not fresh' };
  }
  const ageMs = nowMs - gap.readAtMs;
  if (!(ageMs >= 0) || ageMs > cfg.maxArbGapAgeMs) {
    return {
      ok: false,
      rule: 'arbitrum_gap_stale',
      reason: `Arbitrum gap age ${ageMs} ms is outside 0..${cfg.maxArbGapAgeMs} ms`,
    };
  }
  const floorUsd = gap.floorUsd ?? 0;
  if (!Number.isFinite(floorUsd) || gap.netUsd < cfg.minArbGapNetUsd || gap.netUsd - floorUsd < cfg.minArbGapOverFloorUsd) {
    return {
      ok: false,
      rule: 'arbitrum_gap_small',
      reason:
        `Arbitrum gap net $${gap.netUsd} (floor $${floorUsd}) is below ` +
        `$${cfg.minArbGapNetUsd} net or $${cfg.minArbGapOverFloorUsd} over floor`,
    };
  }
  return { ok: true };
}

function tierFor(candidate: OpportunityCandidate): { tier: number; reason: string } {
  if (candidate.chain === 'ethereum' && candidate.kind === 'liquidation') {
    return { tier: 0, reason: 'mainnet liquidation ahead of tip-war arbitrage' };
  }
  if (candidate.kind === 'liquidation') {
    return { tier: 1, reason: 'non-mainnet liquidation' };
  }
  if (candidate.chain === 'ethereum' && candidate.kind === 'arbitrage') {
    return { tier: 2, reason: 'mainnet tip-war arbitrage deferred behind liquidations' };
  }
  return { tier: 3, reason: 'other arbitrage' };
}

export interface RankingResult {
  ranked: RankedOpportunity[];
  skipped: SkippedOpportunity[];
  counts: { candidates: number; ranked: number; skipped: number };
}

/** Rank candidates and list every skip with its named rule. Pure and deterministic. */
export function rankOpportunities(
  candidates: readonly OpportunityCandidate[],
  options: { nowMs: number; config?: Partial<RankingConfig> },
): RankingResult {
  const config: RankingConfig = { ...DEFAULT_RANKING_CONFIG, ...(options.config ?? {}) };
  const ranked: RankedOpportunity[] = [];
  const skipped: SkippedOpportunity[] = [];
  for (const candidate of candidates) {
    if (candidate.chain === 'arbitrum') {
      const verdict = arbitrumGapVerdict(candidate.gap, config, options.nowMs);
      if (!verdict.ok) {
        skipped.push({
          id: candidate.id,
          chain: candidate.chain,
          kind: candidate.kind,
          rule: verdict.rule,
          reason: verdict.reason,
        });
        continue;
      }
    }
    const tier = tierFor(candidate);
    ranked.push({
      id: candidate.id,
      chain: candidate.chain,
      kind: candidate.kind,
      netUsd: candidate.netUsd,
      tier: tier.tier,
      tierReason: tier.reason,
    });
  }
  ranked.sort((a, b) => a.tier - b.tier || b.netUsd - a.netUsd || a.id.localeCompare(b.id));
  return {
    ranked,
    skipped,
    counts: { candidates: candidates.length, ranked: ranked.length, skipped: skipped.length },
  };
}
