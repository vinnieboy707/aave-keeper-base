// PURPOSE: Fatal — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * fatal — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { socketSendBeforeOpen } from './chain.js';
import { redactSecrets } from './logger.js';

export { socketSendBeforeOpen };

/**
 * Process-level failure handling.
 *
 * A 24/7 keeper that dies without a record is indistinguishable from a quiet
 * market. Every uncaught exception and unhandled rejection is written to the
 * audit chain, persisted as a halt so the next start refuses to run blind,
 * alerted on the configured channel, and then exits non-zero.
 *
 * Nothing here may throw: this runs while the process is already failing, so
 * every step is best-effort and the exit code is not optional.
 */

/** What the handler needs. Injected so the behaviour is testable without a process. */
export interface FatalSink {
  audit(event: Record<string, unknown>): void;
  halt(reason: string): void;
  alert(event: { level: 'error'; message: string; meta?: Record<string, unknown> }): Promise<void>;
  log(message: string): void;
  exit(code: number): void;
}

/** The events a fatal install subscribes to. `process` satisfies this. */
export interface FatalEmitter {
  on(event: string, listener: (value: unknown) => void): unknown;
}

export const DEFAULT_ALERT_TIMEOUT_MS = 5000;

/** One line, because a stack trace in an alert body is unreadable on a phone. */
export function describeFatal(err: unknown): string {
  if (err instanceof Error) return err.message.split('\n')[0] ?? err.name;
  return String(err);
}

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  return Promise.race([
    promise,
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref?.();
    }),
  ]);
}

export interface FatalOptions {
  /** Milliseconds to wait for the alert before exiting anyway. */
  timeoutMs?: number;
  /** Persist a halt so the next start refuses to run. Default true. */
  halt?: boolean;
}

/**
 * Records and reports one fatal error, then exits 1.
 *
 * The order matters: the audit line is written before the alert, so a failure
 * that also breaks alert delivery is still provable from the chain.
 */
export async function handleFatal(
  sink: FatalSink,
  kind: string,
  err: unknown,
  options: FatalOptions = {},
): Promise<void> {
  // Redacted once, here: this string goes to four sinks, and the halt reason and
  // the alert body are not redacted anywhere else. A keyed RPC endpoint lives in
  // the URL of a viem request error, so an unredacted crash message writes it to
  // state/policy-state.json and to the alert channel.
  const message = redactSecrets(`${kind}: ${describeFatal(err)}`);
  const socketRace = socketSendBeforeOpen(err);

  try {
    sink.log(
      socketRace
        ? `recoverable WebSocket race ignored (${message}); the HTTP fallback carries the keeper`
        : message,
    );
  } catch {
    // strict: the process is already dying; a logger failure has nowhere else to go
  }
  try {
    sink.audit({ event: socketRace ? 'socket-race' : 'fatal', kind, error: message });
  } catch {
    // strict: the process is already dying; the halt and alert below still report the crash
  }
  if (socketRace) return;
  if (options.halt !== false) {
    try {
      sink.halt(message);
    } catch {
      // strict: the process is already dying; the alert below still reports the crash
    }
  }
  try {
    await withTimeout(
      sink.alert({ level: 'error', message: `keeper crashed: ${message}`, meta: { kind } }),
      options.timeoutMs ?? DEFAULT_ALERT_TIMEOUT_MS,
    );
  } catch {
    // strict: the process is already dying; the audit row and exit code still stand
  }

  sink.exit(1);
}

/**
 * Installs the handlers once. A second failure while the first is being handled
 * exits immediately: a crash loop must not spend five seconds per iteration
 * refusing to die.
 */
export function installFatalHandlers(sink: FatalSink, emitter: FatalEmitter = process): void {
  let handling = false;

  const onFatal = (kind: string) => (err: unknown): void => {
    if (socketSendBeforeOpen(err)) {
      void handleFatal(sink, kind, err).catch((failure: unknown) => {
        sink.log(`${kind} handler failed: ${describeFatal(failure)}`);
        sink.exit(1);
      });
      return;
    }
    if (handling) {
      try {
        sink.log(`${kind} while already handling a fatal error: ${describeFatal(err)}`);
  } catch {
        // strict: nothing left to report with; the exit below is the report
      }
      sink.exit(1);
      return;
    }
    handling = true;
    void handleFatal(sink, kind, err).catch((failure: unknown) => {
      sink.log(`${kind} handler failed: ${describeFatal(failure)}`);
      sink.exit(1);
    });
  };

  emitter.on('uncaughtException', onFatal('uncaughtException'));
  emitter.on('unhandledRejection', onFatal('unhandledRejection'));
}
