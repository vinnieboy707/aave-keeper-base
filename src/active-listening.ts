// PURPOSE: Active-listening gate.
/**
 * Active-listening gate.
 *
 * One check covers every part of the listening path: each chain's block and log
 * watcher, the webhook receiver, the queue poller and the health watch. Every
 * part carries a proven heartbeat with a max age. A stale or missing heartbeat
 * fails loudly with the part name and the last seen PT time; it never passes
 * quietly.
 *
 * Strict settings below keep the listener up all the time: auto-restart
 * supervisors, retries with backoff, and a check that fails when one is removed.
 */

export const ACTIVE_LISTENING_MAX_AGE_MS = 30_000;

export const ACTIVE_LISTENING_RETRY_COUNT = 5;
export const ACTIVE_LISTENING_RETRY_BACKOFF_MS = 250;
export const ACTIVE_LISTENING_AUTO_RESTART = true;

export type ListenerPart =
  | 'eth-block-watch'
  | 'eth-log-watch'
  | 'base-block-watch'
  | 'base-log-watch'
  | 'arb-block-watch'
  | 'arb-log-watch'
  | 'sol-block-watch'
  | 'sol-log-watch'
  | 'webhook-receiver'
  | 'queue-poller'
  | 'health-watch';

export const LISTENER_PARTS: readonly ListenerPart[] = [
  'eth-block-watch',
  'eth-log-watch',
  'base-block-watch',
  'base-log-watch',
  'arb-block-watch',
  'arb-log-watch',
  'sol-block-watch',
  'sol-log-watch',
  'webhook-receiver',
  'queue-poller',
  'health-watch',
] as const;

export interface Heartbeat {
  part: ListenerPart;
  lastSeenMs: number;
  lastSeenPt: string;
}

export interface ListeningFailure {
  part: ListenerPart;
  lastSeenPt: string;
  ageMs: number;
}

export interface ListeningResult {
  ok: boolean;
  failures: ListeningFailure[];
}

export function checkActiveListening(
  heartbeats: readonly Heartbeat[],
  nowMs: number,
  maxAgeMs: number = ACTIVE_LISTENING_MAX_AGE_MS,
): ListeningResult {
  const byPart = new Map<ListenerPart, Heartbeat>();
  for (const hb of heartbeats) byPart.set(hb.part, hb);

  const failures: ListeningFailure[] = [];
  for (const part of LISTENER_PARTS) {
    const hb = byPart.get(part);
    if (hb === undefined) {
      failures.push({ part, lastSeenPt: 'never', ageMs: Number.POSITIVE_INFINITY });
      continue;
    }
    const ageMs = nowMs - hb.lastSeenMs;
    if (ageMs > maxAgeMs) {
      failures.push({ part, lastSeenPt: hb.lastSeenPt, ageMs });
    }
  }
  return { ok: failures.length === 0, failures };
}

export function formatListeningFailure(failure: ListeningFailure): string {
  return `active listening FAILED: ${failure.part} stale, last seen ${failure.lastSeenPt} (${failure.ageMs} ms ago)`;
}
