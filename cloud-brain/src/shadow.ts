// PURPOSE: Shadow profit ledger.
/**
 * Shadow profit ledger.
 *
 * For each account below 1.05 health, compute what our contract would have
 * paid: liquidation bonus minus gas minus the flip (swap + flash fee). Log
 * missed profit when an account crosses 1.00 while the keeper is unfunded or
 * not watching. A missing input is FAILED, never zero.
 */
import type { ShadowEntry, WatchAccount, WatchSnapshot } from './types.js';
import { crossingAccounts } from './foresight.js';

export const SHADOW_WATCH_HEALTH = 1.05;
export const CLOSE_FACTOR_HF_THRESHOLD = 0.95;

export interface ShadowInput {
  address: string;
  health: number;
  debtUsd: number;
  /** Aave liquidation bonus in bps (10500 = 5% bonus above the debt). */
  bonusBps: number;
  gasUsd: number;
  flipCostUsd: number;
}

export interface ShadowComputation {
  address: string;
  health: number;
  closeFactor: number;
  debtToCoverUsd: number;
  grossBonusUsd: number;
  gasUsd: number;
  flipCostUsd: number;
  /** bonus - gas - flip. Can be negative; that is a real signal, not zero. */
  netUsd: number;
}

function requireFinite(name: string, value: number, opts: { min?: number } = {}): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`FAILED: shadow profit input ${name} is not a finite number`);
  }
  if (opts.min !== undefined && value < opts.min) {
    throw new Error(`FAILED: shadow profit input ${name}=${value} is below ${opts.min}`);
  }
}

export function shadowProfit(input: ShadowInput): ShadowComputation {
  requireFinite('health', input.health, { min: 0 });
  requireFinite('debtUsd', input.debtUsd, { min: 0 });
  requireFinite('bonusBps', input.bonusBps, { min: 10_000 });
  requireFinite('gasUsd', input.gasUsd, { min: 0 });
  requireFinite('flipCostUsd', input.flipCostUsd, { min: 0 });

  // Aave V3 close factor: whole reserve debt at or below 0.95, otherwise 50%.
  // Mirrors src/liquidation-math.ts (CLOSE_FACTOR_HF_THRESHOLD).
  const closeFactor = input.health <= CLOSE_FACTOR_HF_THRESHOLD ? 1 : 0.5;
  const debtToCoverUsd = input.debtUsd * closeFactor;
  const grossBonusUsd = (debtToCoverUsd * (input.bonusBps - 10_000)) / 10_000;
  const netUsd = grossBonusUsd - input.gasUsd - input.flipCostUsd;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  return {
    address: input.address,
    health: input.health,
    closeFactor,
    debtToCoverUsd: round(debtToCoverUsd),
    grossBonusUsd: round(grossBonusUsd),
    gasUsd: input.gasUsd,
    flipCostUsd: input.flipCostUsd,
    netUsd: round(netUsd),
  };
}

/** Accounts below 1.05 health, with the shadow payout computed where inputs exist. */
export function shadowForSnapshot(
  snapshot: WatchSnapshot,
  defaults: { gasUsd: number; flipCostUsd: number; bonusBps: number },
): { rows: Array<ShadowComputation | { address: string; health: number; status: 'FAILED'; error: string }> } {
  const rows: Array<ShadowComputation | { address: string; health: number; status: 'FAILED'; error: string }> = [];
  for (const account of snapshot.accounts) {
    if (account.health >= SHADOW_WATCH_HEALTH) continue;
    if (account.debtUsd === undefined) {
      rows.push({ address: account.address, health: account.health, status: 'FAILED', error: 'FAILED: debtUsd missing from watch read' });
      continue;
    }
    try {
      rows.push(
        shadowProfit({
          address: account.address,
          health: account.health,
          debtUsd: account.debtUsd,
          bonusBps: account.bonusBps ?? defaults.bonusBps,
          gasUsd: account.gasUsd ?? defaults.gasUsd,
          flipCostUsd: account.flipCostUsd ?? defaults.flipCostUsd,
        }),
      );
    } catch (err) {
      rows.push({ address: account.address, health: account.health, status: 'FAILED', error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { rows };
}

export interface MissedResult {
  entries: ShadowEntry[];
  failures: Array<{ address: string; error: string }>;
}

export function detectMissedProfit(
  prev: WatchSnapshot | null,
  cur: WatchSnapshot,
  defaults: { gasUsd: number; flipCostUsd: number; bonusBps: number },
): MissedResult {
  const entries: ShadowEntry[] = [];
  const failures: Array<{ address: string; error: string }> = [];
  const crossings = crossingAccounts(prev, cur);

  for (const account of crossings) {
    const unfunded = cur.keeperFunded === false;
    const unwatched = cur.watching === false || account.watched === false;
    if (!unfunded && !unwatched) continue; // keeper was funded and watching: not missed
    const reason = unfunded && unwatched ? 'unfunded+unwatched' : unfunded ? 'unfunded' : 'unwatched';

    if (account.debtUsd === undefined) {
      failures.push({ address: account.address, error: 'FAILED: debtUsd missing; missed profit cannot be computed (not zero)' });
      continue;
    }
    const inputs = {
      address: account.address,
      health: account.health,
      debtUsd: account.debtUsd,
      bonusBps: account.bonusBps ?? defaults.bonusBps,
      gasUsd: account.gasUsd ?? defaults.gasUsd,
      flipCostUsd: account.flipCostUsd ?? defaults.flipCostUsd,
    };
    try {
      const calc = shadowProfit(inputs);
      entries.push({
        id: `${account.address.toLowerCase()}:${cur.readAt}`,
        address: account.address,
        crossedAt: cur.readAt,
        health: account.health,
        debtUsd: inputs.debtUsd,
        bonusBps: inputs.bonusBps,
        gasUsd: inputs.gasUsd,
        flipCostUsd: inputs.flipCostUsd,
        netUsd: calc.netUsd,
        reason,
        source: cur.source,
        readAt: cur.readAt,
      });
    } catch (err) {
      failures.push({ address: account.address, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { entries, failures };
}

export function mergeShadow(existing: ShadowEntry[], fresh: ShadowEntry[]): ShadowEntry[] {
  const seen = new Set(existing.map((e) => e.id));
  const merged = [...existing];
  for (const entry of fresh) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    merged.push(entry);
  }
  return merged;
}

/** Ranked fix list: biggest missed payout first. */
export function rankShadow(entries: ShadowEntry[]): ShadowEntry[] {
  return [...entries].sort((a, b) => b.netUsd - a.netUsd);
}

export function shadowTotalUsd(entries: ShadowEntry[]): number {
  return Math.round(entries.reduce((sum, e) => sum + e.netUsd, 0) * 1e6) / 1e6;
}

export type { WatchAccount };
