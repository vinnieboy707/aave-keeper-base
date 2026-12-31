// PURPOSE: Death-loop detection for every auto-healing system.
/**
 * Death-loop detection for every auto-healing system.
 *
 * An auto-healer that keeps taking the same action after the same failure is a
 * death loop: restarts, RPC switches or socket reconnects that repeat without a
 * state change. This module is the one shared detector. It never performs an
 * action and never sends or signs anything.
 *
 * Three shapes are named:
 *
 * 1. `restart_storm` / `action_storm`: more than `maxEvents` actions for the same
 *    key inside `windowMs` (the default allows 3 inside one hour).
 * 2. `same_failure_no_change`: the same failure signature repeats
 *    `maxSameSignature` times inside the window with no new state.
 * 3. `fallback_bounce`: a fallback returns to a host it already left, or repeats
 *    the same from -> to transition `maxBounces` times inside the window.
 *
 * A detected loop is a stop signal: the caller refuses the action or breaks its
 * retry path and reports the fault as past auto-healing. A success clears the
 * history in the caller, so a recovered host is never a loop.
 */

export type DeathLoopCode =
  | 'restart_storm'
  | 'action_storm'
  | 'same_failure_no_change'
  | 'fallback_bounce';

export interface LoopEvent {
  /** Epoch milliseconds. */
  at: number;
  /** Which healer: restart_keeper, switch_rpc, rpc_fallback, websocket, ... */
  key: string;
  /** The failure signature: same signature means no state changed. */
  signature: string;
  /** Optional host or target the fallback left. */
  from?: string;
  /** Optional host or target the fallback moved to. */
  to?: string;
}

export interface DeathLoopPolicy {
  /** Maximum actions for one key inside the window before a loop is detected. */
  maxEvents: number;
  /** Sliding window in milliseconds. */
  windowMs: number;
  /** Same failure signature repeated this many times inside the window. */
  maxSameSignature: number;
  /** Same fallback transition repeated this many times inside the window. */
  maxBounces: number;
}

export const DEFAULT_DEATH_LOOP_POLICY: DeathLoopPolicy = {
  maxEvents: 3,
  windowMs: 3_600_000,
  maxSameSignature: 3,
  maxBounces: 3,
};

export interface DeathLoopVerdict {
  detected: boolean;
  code?: DeathLoopCode;
  message: string;
  evidence: Record<string, string | number | boolean>;
}

function normalisePolicy(overrides: Partial<DeathLoopPolicy> | undefined): DeathLoopPolicy {
  const policy = { ...DEFAULT_DEATH_LOOP_POLICY, ...overrides };
  for (const key of ['maxEvents', 'windowMs', 'maxSameSignature', 'maxBounces'] as const) {
    const value = policy[key];
    if (!Number.isFinite(value) || value < 1 || !Number.isInteger(value)) {
      throw new Error(`death-loop: ${key} must be a positive integer`);
    }
  }
  return policy;
}

/** Drop events older than the longest window this detector uses. */
export function pruneLoopHistory(history: readonly LoopEvent[], now: number, keepMs = 7 * 86_400_000): LoopEvent[] {
  if (!Number.isFinite(now)) throw new Error('death-loop: now must be a finite epoch time');
  return history.filter((event) => Number.isFinite(event.at) && event.at <= now && now - event.at <= keepMs);
}

/**
 * Check whether adding `candidate` to `history` completes a death loop. The
 * candidate is not added by this function; the caller records it only when it
 * actually takes the action.
 */
export function detectActionLoop(
  history: readonly LoopEvent[],
  candidate: LoopEvent,
  overrides?: Partial<DeathLoopPolicy>,
): DeathLoopVerdict {
  const policy = normalisePolicy(overrides);
  if (!Number.isFinite(candidate.at)) throw new Error('death-loop: candidate.at must be a finite epoch time');
  const recent = pruneLoopHistory(history, candidate.at, policy.windowMs).filter((event) => event.key === candidate.key);
  const events = [...recent, candidate];
  const baseEvidence: Record<string, string | number | boolean> = {
    key: candidate.key,
    eventsInWindow: events.length,
    windowMs: policy.windowMs,
    maxEvents: policy.maxEvents,
    maxSameSignature: policy.maxSameSignature,
    maxBounces: policy.maxBounces,
  };

  const sameSignature = events.filter((event) => event.signature === candidate.signature).length;

  if (candidate.from !== undefined && candidate.to !== undefined && candidate.from !== candidate.to) {
    const transitions = events.filter(
      (event): event is LoopEvent & { from: string; to: string } =>
        event.from !== undefined && event.to !== undefined && event.from !== event.to,
    );
    const samePair = transitions.filter(
      (event) => event.from === candidate.from && event.to === candidate.to,
    ).length;
    if (samePair >= policy.maxBounces) {
      return {
        detected: true,
        code: 'fallback_bounce',
        message:
          `death loop detected: fallback ${candidate.from} -> ${candidate.to} repeated ` +
          `${samePair} time(s) inside ${policy.windowMs} ms`,
        evidence: { ...baseEvidence, from: candidate.from, to: candidate.to, samePair },
      };
    }
    const last = transitions[transitions.length - 1];
    const before = transitions[transitions.length - 3];
    if (
      last !== undefined &&
      before !== undefined &&
      last.from === before.from &&
      last.to === before.to &&
      transitions.length >= 3
    ) {
      return {
        detected: true,
        code: 'fallback_bounce',
        message:
          `death loop detected: fallback alternates ${last.from} -> ${last.to} -> ` +
          `${last.to} <- ${last.from} and returned to ${last.to}`,
        evidence: { ...baseEvidence, from: last.from, to: last.to, transitions: transitions.length },
      };
    }
  }

  if (events.length > policy.maxEvents) {
    const code: DeathLoopCode = candidate.key === 'restart_keeper' ? 'restart_storm' : 'action_storm';
    return {
      detected: true,
      code,
      message:
        `death loop detected: ${candidate.key} would run ${events.length} time(s) inside ` +
        `${policy.windowMs} ms; the limit is ${policy.maxEvents}`,
      evidence: baseEvidence,
    };
  }

  if (sameSignature >= policy.maxSameSignature) {
    return {
      detected: true,
      code: 'same_failure_no_change',
      message:
        `death loop detected: ${candidate.key} repeated the same failure signature ` +
        `${sameSignature} time(s) inside ${policy.windowMs} ms with no state change`,
      evidence: { ...baseEvidence, sameSignature },
    };
  }

  return { detected: false, message: 'no death loop detected', evidence: baseEvidence };
}
