// PURPOSE: The only operational knobs an authorized adjustment may change.
/**
 * The only operational knobs an authorized adjustment may change.
 *
 * This module exists to make one sentence true: the AI monitor cannot touch a
 * money parameter. The allowlist is a literal object, so a limit from
 * policy.json has no name here to be addressed by — not by a typo, not by a
 * prompt, not by a compromised database row.
 *
 * Every value is bounded and validated exactly. Nothing is clamped at apply
 * time: an approved number is either inside its bound and takes effect, or the
 * change is refused.
 */
export const TUNABLES = {
  POLL_MS: { min: 100, max: 1_000, step: 50, what: 'hot watchlist tick' },
  SWEEP_MS: { min: 5_000, max: 120_000, step: 5_000, what: 'full sweep interval' },
  HOT_HEALTH_FACTOR: { min: 1, max: 1.1, step: 0.01, what: 'watchlist health-factor band' },
  HOT_MAX: { min: 8, max: 256, step: 8, what: 'watchlist reads per tick' },
  ARM_TTL_MS: { min: 500, max: 5_000, step: 100, what: 'pre-signed payload lifetime' },
} as const;

export type Tunable = keyof typeof TUNABLES;

export function isTunable(name: string): name is Tunable {
  return Object.hasOwn(TUNABLES, name);
}

export interface TuningCheck {
  ok: boolean;
  value?: number;
  reason?: string;
}

/**
 * Validates an exact proposed value. A knob outside the allowlist is refused
 * with the reason a reader needs: money parameters are never adjustable.
 */
export function checkTuning(name: string, value: unknown): TuningCheck {
  if (!isTunable(name)) {
    return { ok: false, reason: `${name} is not an adjustable knob; money parameters are never adjustable` };
  }
  const spec = TUNABLES[name];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, reason: `${name} must be a finite number` };
  }
  if (value < spec.min || value > spec.max) {
    return { ok: false, reason: `${name} must be between ${spec.min} and ${spec.max}, got ${value}` };
  }
  return { ok: true, value };
}

export interface AppliedTuning {
  values: Record<Tunable, number>;
  applied: { knob: Tunable; value: number }[];
}

/**
 * Applies a parsed `state/tuning.json` over the configured values.
 *
 * All or nothing: an unknown key, a wrong type or an out-of-bound value throws,
 * because honoring the valid half of a file would leave the operator believing
 * a change took effect when it did not.
 */
export function applyTuning(base: Record<Tunable, number>, overlay: unknown): AppliedTuning {
  const values = { ...base };
  const applied: { knob: Tunable; value: number }[] = [];
  if (overlay === undefined) return { values, applied };
  if (overlay === null || typeof overlay !== 'object' || Array.isArray(overlay)) {
    throw new Error('tuning file must be a JSON object of knob names to numbers');
  }

  for (const [name, raw] of Object.entries(overlay as Record<string, unknown>)) {
    if (!isTunable(name)) {
      throw new Error(`tuning: ${name} is not an adjustable knob; money parameters are never adjustable`);
    }
    const verdict = checkTuning(name, raw);
    if (!verdict.ok || verdict.value === undefined) {
      throw new Error(`tuning: ${verdict.reason ?? `${name} is invalid`}`);
    }
    values[name] = verdict.value;
    applied.push({ knob: name, value: verdict.value });
  }
  return { values, applied };
}
