// PURPOSE: Decisions — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * decisions — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
export type DecisionKind = 'candidate' | 'skip';

/**
 * Suppresses repeated log and audit lines for the same position and decision.
 *
 * The hot tick re-reads a watchlist position twice a second. Without a throttle
 * a single liquidatable position writes ~170,000 lines a day, which buries
 * everything else in the log and the audit trail.
 *
 * The key is user + kind + rule, never the rendered message: the message
 * interpolates health factor and gas price, which change on every read, so a
 * message-keyed throttle would never suppress anything.
 */
export class DecisionThrottle {
  private readonly seen = new Map<string, number>();
  private readonly repeatMs: number;

  constructor(repeatMs: number) {
    this.repeatMs = Math.max(0, repeatMs);
  }

  /** True when this decision should be logged now; call once per decision. */
  shouldLog(user: string, kind: DecisionKind, rule: string, now: number): boolean {
    const key = `${user.toLowerCase()}:${kind}:${rule}`;
    const last = this.seen.get(key);
    if (last !== undefined && now - last < this.repeatMs) return false;
    this.seen.set(key, now);
    return true;
  }

  /** The position is healthy again, so its next appearance is news. */
  forget(user: string): void {
    const prefix = `${user.toLowerCase()}:`;
    for (const key of this.seen.keys()) {
      if (key.startsWith(prefix)) this.seen.delete(key);
    }
  }

  get size(): number {
    return this.seen.size;
  }
}
