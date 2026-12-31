// PURPOSE: Foresight engine.
/**
 * Foresight engine.
 *
 * Takes two watch reads, computes each account's health rate of change per
 * hour, and predicts the clock time it crosses health 1.00. Every prediction is
 * stored and later scored against what really happened. A prediction without a
 * rate (first read, or not falling) is stored with predictedCrossAt = null and
 * scored as missed if it crosses anyway.
 */
import type { Prediction, WatchAccount, WatchSnapshot } from './types.js';

export const HEALTH_CROSS = 1.0;
/** A prediction whose clock time passed by this much without a crossing is a miss. */
export const SCORE_GRACE_MS = 30 * 60 * 1000;
export const MAX_PREDICTIONS = 500;

const lower = (a: string) => a.toLowerCase();

export function ratesPerHour(prev: WatchSnapshot | null, cur: WatchSnapshot): Map<string, number> {
  const rates = new Map<string, number>();
  if (!prev) return rates;
  const dtMs = Date.parse(cur.readAt) - Date.parse(prev.readAt);
  if (!Number.isFinite(dtMs) || dtMs <= 0) return rates;
  const dtHours = dtMs / 3_600_000;
  const before = new Map(prev.accounts.map((a) => [lower(a.address), a.health]));
  for (const account of cur.accounts) {
    const prevHealth = before.get(lower(account.address));
    if (prevHealth === undefined) continue;
    rates.set(lower(account.address), (account.health - prevHealth) / dtHours);
  }
  return rates;
}

/**
 * Clock time an account crosses 1.00 at the current rate. Returns null when the
 * health is not falling (rate >= 0) or there is no rate yet.
 */
export function predictCrossTime(health: number, ratePerHour: number, atMs: number): string | null {
  if (!Number.isFinite(health) || !Number.isFinite(ratePerHour)) return null;
  if (health <= HEALTH_CROSS) return new Date(atMs).toISOString();
  if (ratePerHour >= 0) return null;
  const hours = (health - HEALTH_CROSS) / -ratePerHour;
  if (!Number.isFinite(hours) || hours < 0) return null;
  return new Date(atMs + hours * 3_600_000).toISOString();
}

export function makePredictions(prev: WatchSnapshot | null, cur: WatchSnapshot): Prediction[] {
  const rates = ratesPerHour(prev, cur);
  const atMs = Date.parse(cur.readAt);
  if (!Number.isFinite(atMs)) return [];
  const out: Prediction[] = [];
  for (const account of cur.accounts) {
    const id = lower(account.address);
    if (!rates.has(id)) continue; // No rate yet: not a prediction, never guess.
    const rate = rates.get(id)!;
    const predictedCrossAt = predictCrossTime(account.health, rate, atMs);
    out.push({
      id: `${id}:${cur.readAt}`,
      address: account.address,
      madeAt: cur.readAt,
      healthAtPrediction: account.health,
      ratePerHour: rate,
      predictedCrossAt,
      source: cur.source,
      readAt: cur.readAt,
      status: predictedCrossAt === null ? 'void' : 'open',
      actualCrossAt: null,
      scoredAt: predictedCrossAt === null ? cur.readAt : undefined,
      errorMinutes: null,
    });
  }
  return out;
}

/** Score open predictions against the latest read. */
export function scorePredictions(
  predictions: Prediction[],
  cur: WatchSnapshot,
  graceMs = SCORE_GRACE_MS,
): { scored: Prediction[]; changed: number } {
  const byAddress = new Map(cur.accounts.map((a) => [lower(a.address), a]));
  const nowMs = Date.parse(cur.readAt);
  let changed = 0;
  const scored = predictions.map((p) => {
    if (p.status !== 'open') return p;
    const account = byAddress.get(lower(p.address));
    if (!account) {
      if (nowMs > Date.parse(p.madeAt) + graceMs) {
        changed += 1;
        return { ...p, status: 'void' as const, scoredAt: cur.readAt, actualCrossAt: null, errorMinutes: null };
      }
      return p;
    }
    if (account.health <= HEALTH_CROSS) {
      changed += 1;
      const actualMs = Date.parse(cur.readAt);
      const errorMinutes = p.predictedCrossAt
        ? (actualMs - Date.parse(p.predictedCrossAt)) / 60_000
        : null;
      return {
        ...p,
        status: 'hit' as const,
        actualCrossAt: cur.readAt,
        scoredAt: cur.readAt,
        errorMinutes,
      };
    }
    if (p.predictedCrossAt && nowMs > Date.parse(p.predictedCrossAt) + graceMs) {
      changed += 1;
      return { ...p, status: 'missed' as const, scoredAt: cur.readAt, actualCrossAt: null, errorMinutes: null };
    }
    return p;
  });
  return { scored, changed };
}

export interface PredictionStats {
  total: number;
  open: number;
  hit: number;
  missed: number;
  void: number;
  hitRate: number | null;
  meanAbsErrorMinutes: number | null;
  source: string;
  readAt: string;
}

export function predictionStats(predictions: Prediction[], source: string, readAt: string): PredictionStats {
  const total = predictions.length;
  const open = predictions.filter((p) => p.status === 'open').length;
  const hit = predictions.filter((p) => p.status === 'hit').length;
  const missed = predictions.filter((p) => p.status === 'missed').length;
  const voided = predictions.filter((p) => p.status === 'void').length;
  const errors = predictions
    .filter((p) => p.status === 'hit' && typeof p.errorMinutes === 'number' && Number.isFinite(p.errorMinutes))
    .map((p) => Math.abs(p.errorMinutes as number));
  const decided = hit + missed;
  return {
    total,
    open,
    hit,
    missed,
    void: voided,
    hitRate: decided > 0 ? hit / decided : null,
    meanAbsErrorMinutes: errors.length > 0 ? errors.reduce((a, b) => a + b, 0) / errors.length : null,
    source,
    readAt,
  };
}

export function applyForesight(
  previous: Prediction[],
  prevSnapshot: WatchSnapshot | null,
  cur: WatchSnapshot,
): { predictions: Prediction[]; made: number; scored: number } {
  const { scored: rescored, changed } = scorePredictions(previous, cur);
  const fresh = makePredictions(prevSnapshot, cur);
  const all = [...rescored, ...fresh].slice(-MAX_PREDICTIONS);
  return { predictions: all, made: fresh.length, scored: changed };
}

export function crossingAccounts(prev: WatchSnapshot | null, cur: WatchSnapshot): WatchAccount[] {
  if (!prev) return [];
  const before = new Map(prev.accounts.map((a) => [lower(a.address), a.health]));
  return cur.accounts.filter((a) => {
    const h = before.get(lower(a.address));
    return h !== undefined && h > HEALTH_CROSS && a.health <= HEALTH_CROSS;
  });
}
