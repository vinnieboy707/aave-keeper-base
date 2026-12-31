// PURPOSE: Lifecycle notices.
/**
 * Lifecycle notices.
 *
 * The alert channel already carries failures. These are the other three states a
 * person needs to hear about, and each has a different cadence: a quiet market is
 * information once every few hours, stability is a daily sentence, and a
 * resolution is worth saying immediately because it closes a loop someone opened.
 *
 * Pure by construction: no clock, no channel, no file. The caller passes `now`,
 * decides delivery, and owns the throttle window — which is what makes the
 * de-duplication testable instead of hopeful.
 */

export type NoticeLevel = 'info' | 'warn' | 'error';
export type NoticeKind = 'idle' | 'stable' | 'resolved' | 'blocked';

export interface Notice {
  kind: NoticeKind;
  level: NoticeLevel;
  title: string;
  message: string;
  /** Stable identity for throttling: the same key within the window is one notice. */
  key: string;
  at: string;
  next: string;
}

export interface SentNotice {
  key: string;
  at: string;
}

function minutes(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

/** "Nothing to do" is a result. It gets a sentence, not silence. */
export function idleNotice(input: {
  at: Date;
  passes: number;
  scanned: number;
  candidates: number;
  since: Date;
}): Notice {
  const span = Math.max(0, input.at.getTime() - input.since.getTime());
  return {
    kind: 'idle',
    level: 'info',
    title: 'Idle: nothing liquidatable',
    message:
      `${input.passes} pass(es) over ${input.scanned} borrower(s) in the last ${minutes(span)}: ` +
      `${input.candidates} candidate(s), nothing sent. A quiet log means nothing to do, not something broken.`,
    key: 'idle',
    at: input.at.toISOString(),
    next: 'No action. The next sweep runs on its own schedule.',
  };
}

/** The sentence that turns "still running" into evidence. */
export function stableNotice(input: {
  at: Date;
  hours: number;
  passes: number;
  executions: number;
  failures: number;
  unrecorded: number;
}): Notice {
  const clean = input.failures === 0 && input.unrecorded === 0;
  return {
    kind: 'stable',
    level: clean ? 'info' : 'warn',
    title: clean ? `Stable for ${input.hours}h` : `Running ${input.hours}h with ${input.failures} failure(s)`,
    message:
      `${input.passes} pass(es), ${input.executions} liquidation(s), ${input.failures} recorded failure(s), ` +
      `${input.unrecorded} unrecorded failure(s). ` +
      (clean ? 'Every stop has a record: the chain verifies end to end.' : 'A recorded failure is not a silent one, but it is not zero either.'),
    key: 'stable',
    at: input.at.toISOString(),
    next: clean ? 'No action. The next daily summary follows in 24h.' : 'Read the failures in `npm run telemetry`, then the matching playbook.',
  };
}

/** Closing the loop after an automatic recovery. */
export function resolvedNotice(input: {
  at: Date;
  failure: string;
  attempts: number;
  resolvedInMs: number;
  playbook: string;
  step?: string;
}): Notice {
  return {
    kind: 'resolved',
    level: 'info',
    title: `Recovered: ${input.failure}`,
    message:
      `The failure cleared after ${input.attempts} automatic attempt(s) in ${minutes(input.resolvedInMs)}` +
      `${input.step === undefined ? '' : ` at step "${input.step}"`}. Playbook: ${input.playbook}. ` +
      'The ramp continued from where it stopped; nothing was replayed that could spend twice.',
    key: `resolved:${input.failure}${input.step === undefined ? '' : `:${input.step}`}`,
    at: input.at.toISOString(),
    next: 'No action. The recovery is in the activation state and the usage log.',
  };
}

/** A step that cannot proceed without a person, stated plainly. */
export function blockedNotice(input: {
  at: Date;
  step: string;
  reason: string;
  playbook: string;
  doneSteps: number;
  totalSteps: number;
}): Notice {
  const remaining = Math.max(0, input.totalSteps - input.doneSteps);
  return {
    kind: 'blocked',
    level: 'warn',
    title: `Blocked at "${input.step}"`,
    message:
      `${input.reason} ${input.doneSteps}/${input.totalSteps} steps are done, ${remaining} remain, and every step that does not depend on ` +
      `"${input.step}" has already run. Playbook: ${input.playbook}.`,
    key: `blocked:${input.step}`,
    at: input.at.toISOString(),
    next: 'Fix the named item, then run `npm run activate -- --run --from ' + input.step + '`.',
  };
}

export function noticeText(notice: Notice): string {
  return `[${notice.level.toUpperCase()}] ${notice.title} — ${notice.message} Next: ${notice.next}`;
}

/**
 * True when this notice has not been sent under the same key inside the window.
 * A resolution is allowed through more often than an idle line because it
 * answers a question rather than repeating a status.
 */
export function shouldSend(previous: readonly SentNotice[], notice: Notice, windowMs: number, now: Date): boolean {
  if (!Number.isFinite(windowMs) || windowMs < 0) throw new Error('windowMs must be a non-negative number');
  const last = previous.filter((entry) => entry.key === notice.key).map((entry) => Date.parse(entry.at)).sort((a, b) => b - a)[0];
  if (last === undefined || !Number.isFinite(last)) return true;
  return now.getTime() - last >= windowMs;
}

/** Default cadence per kind: quiet status is rare, a resolution is immediate. */
export function windowFor(kind: NoticeKind): number {
  if (kind === 'idle') return 6 * 3_600_000;
  if (kind === 'stable') return 24 * 3_600_000;
  if (kind === 'resolved') return 60_000;
  return 3_600_000;
}
