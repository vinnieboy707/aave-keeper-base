// PURPOSE: Off-host keeper heartbeat to the Honeycomb Cloud Brain Worker.
/**
 * Off-host keeper heartbeat to the Honeycomb Cloud Brain Worker.
 *
 * Cloud Brain runs outside this host: its cron checks the KV heartbeat every
 * 15 minutes and alerts when the last beat is older than 300,000 ms. Without a
 * writer that watcher can only report a missing heartbeat, so this module is the
 * writer. It posts `{ at, state }` to `POST /_heartbeat` with the bearer token
 * and never sits on the send path.
 *
 * Five rules, each pinned by `tests/brain-heartbeat.test.ts`:
 *
 * 1. **Off unless BRAIN_TOKEN is set.** A half-configured URL is a logged
 *    reason, never a start failure.
 * 2. **Never blocks, never throws.** `beat` returns at once; the network runs
 *    behind it with a short timeout and every fault is counted and logged.
 * 3. **Throttled.** At most one write per `BRAIN_HEARTBEAT_MS` (default 120,000
 *    ms), which stays under Cloud Brain's 2-minute KV throttle, and a failed
 *    attempt is retried at the next interval, not on every pass.
 * 4. **The token stays in the header.** It is never put in a URL, a log line or
 *    the status object; error text is scrubbed before it is stored or printed.
 * 5. **No money path.** This module has no signer and no chain call. It only
 *    reports that the loop is alive.
 */
import { redactSecrets } from './logger.js';
import { budgetedFetch } from './rate-budget.js';

export const BRAIN_TOKEN_NAME = 'BRAIN_TOKEN';
export const DEFAULT_BRAIN_URL = 'https://honeycomb-cloud-brain.chronos707.workers.dev';
export const DEFAULT_BRAIN_HEARTBEAT_MS = 120_000;
export const MIN_BRAIN_HEARTBEAT_MS = 30_000;
export const MAX_BRAIN_HEARTBEAT_MS = 240_000;
export const DEFAULT_BRAIN_TIMEOUT_MS = 3_000;
const RETRY_LOG_MS = 600_000;

export interface BrainLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface BrainHeartbeatConfig {
  url: string;
  token: string;
  heartbeatMs: number;
}

export type BrainConfigResult = { enabled: true; config: BrainHeartbeatConfig } | { enabled: false; reason: string };

export interface BrainHeartbeatFacts {
  pass: number;
  uptimeS: number;
}

export interface BrainHeartbeatStatus {
  enabled: boolean;
  sent: number;
  failed: number;
  beats: number;
  lastSentAt: number | null;
  lastError: string | null;
  reason: string | null;
}

export interface BrainHeartbeatPublisher {
  beat(facts: BrainHeartbeatFacts): void;
  flush(): Promise<void>;
  status(): BrainHeartbeatStatus;
}

export interface BrainHeartbeatOptions {
  config: BrainHeartbeatConfig;
  version: string;
  chainId: number;
  dryRun: boolean;
  log: BrainLog;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

function bounded(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw?.trim() ?? '');
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), min), max);
}

function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.split(/\r?\n/)[0] ?? text;
}

function brainUrlOk(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const parsed = new URL(value);
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') return false;
  if (parsed.protocol === 'https:') return true;
  return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
}

/** `BRAIN_TOKEN` is the only accepted token name; `BRAIN_URL` defaults to the deployed Worker. */
export function brainConfigFromEnv(env: NodeJS.ProcessEnv = process.env): BrainConfigResult {
  const token = env.BRAIN_TOKEN?.trim() ?? '';
  if (token === '') return { enabled: false, reason: `${BRAIN_TOKEN_NAME} is not set` };
  const rawUrl = env.BRAIN_URL?.trim() ?? '';
  const url = (rawUrl === '' ? DEFAULT_BRAIN_URL : rawUrl).replace(/\/+$/, '');
  if (!brainUrlOk(url)) {
    return { enabled: false, reason: 'BRAIN_URL must be an https URL, or http on 127.0.0.1 or localhost' };
  }
  return {
    enabled: true,
    config: {
      url,
      token,
      heartbeatMs: bounded(env.BRAIN_HEARTBEAT_MS, DEFAULT_BRAIN_HEARTBEAT_MS, MIN_BRAIN_HEARTBEAT_MS, MAX_BRAIN_HEARTBEAT_MS),
    },
  };
}

function disabledBrainHeartbeat(reason: string): BrainHeartbeatPublisher {
  return {
    beat: () => undefined,
    flush: async () => undefined,
    status: () => ({ enabled: false, sent: 0, failed: 0, beats: 0, lastSentAt: null, lastError: null, reason }),
  };
}

/**
 * The publisher. The token lives in this closure and leaves only in the
 * Authorization header. Every transport or HTTP fault is a counted result.
 */
export function createBrainHeartbeat(options: BrainHeartbeatOptions): BrainHeartbeatPublisher {
  const { config, version, chainId, dryRun, log } = options;
  const fetchImpl = options.fetchImpl ?? ((url: string, init?: RequestInit) => budgetedFetch('workers-cloud-brain', url, init));
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_BRAIN_TIMEOUT_MS;

  let sent = 0;
  let failed = 0;
  let beats = 0;
  let lastSentAt: number | null = null;
  let lastError: string | null = null;
  let lastAttemptAt = Number.NEGATIVE_INFINITY;
  let lastWarnAt = Number.NEGATIVE_INFINITY;
  let failedSinceLog = false;
  let held: BrainHeartbeatFacts | undefined;
  let inFlight: Promise<void> | undefined;

  const scrub = (text: unknown): string => {
    const redacted = redactSecrets(String(text).split(config.token).join('***'));
    return (redacted.split(/\r?\n/)[0] ?? redacted).slice(0, 200);
  };

  const noteFailure = (why: string): void => {
    failed += 1;
    lastError = scrub(why);
    failedSinceLog = true;
    const at = now();
    if (at - lastWarnAt >= RETRY_LOG_MS) {
      lastWarnAt = at;
      log.warn(`brain: heartbeat failed: ${lastError}; retrying every ${config.heartbeatMs} ms`);
    }
  };

  const send = (facts: BrainHeartbeatFacts): void => {
    const at = now();
    const body = JSON.stringify({
      at: new Date(at).toISOString(),
      state: { pass: facts.pass, version, chainId, dryRun, uptimeS: facts.uptimeS },
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const task = (async (): Promise<void> => {
      try {
        const response = await fetchImpl(`${config.url}/_heartbeat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
          body,
          signal: controller.signal,
        });
        if (response.ok) {
          sent += 1;
          lastSentAt = at;
          lastError = null;
          if (failedSinceLog) {
            failedSinceLog = false;
            log.info('brain: heartbeat restored');
          }
          return;
        }
        noteFailure(`HTTP ${response.status}`);
      } catch (err) {
        // A transport fault is a counted failure; the keeper never sees it.
        failed += 1;
        lastError = scrub(controller.signal.aborted ? `no answer within ${timeoutMs} ms` : `unreachable: ${firstLine(err)}`);
        failedSinceLog = true;
        const warnAt = now();
        if (warnAt - lastWarnAt >= RETRY_LOG_MS) {
          lastWarnAt = warnAt;
          log.warn(`brain: heartbeat failed: ${lastError}; retrying every ${config.heartbeatMs} ms`);
        }
      } finally {
        clearTimeout(timer);
      }
    })();
    inFlight = task.finally(() => {
      inFlight = undefined;
      kick();
    });
    void inFlight;
  };

  const kick = (): void => {
    if (inFlight !== undefined || held === undefined) return;
    const at = now();
    if (at - lastAttemptAt < config.heartbeatMs) return;
    lastAttemptAt = at;
    const facts = held;
    held = undefined;
    send(facts);
  };

  return {
    beat: (facts) => {
      beats += 1;
      held = facts;
      kick();
    },
    flush: async () => {
      const current = inFlight;
      if (current === undefined) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          current,
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, timeoutMs + 100);
          }),
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
    status: () => ({ enabled: true, sent, failed, beats, lastSentAt, lastError, reason: null }),
  };
}

/**
 * The keeper's entry: the publisher when `BRAIN_TOKEN` is set, otherwise the
 * do-nothing one with the reason. Never throws.
 */
export function brainHeartbeatFromEnv(
  options: { version: string; chainId: number; dryRun: boolean; log: BrainLog; fetchImpl?: typeof fetch; now?: () => number },
  env: NodeJS.ProcessEnv = process.env,
): BrainHeartbeatPublisher {
  const found = brainConfigFromEnv(env);
  if (!found.enabled) {
    const configured = (env.BRAIN_TOKEN?.trim() ?? '') !== '' || (env.BRAIN_URL?.trim() ?? '') !== '';
    if (configured) options.log.warn(`brain: off — ${found.reason}`);
    return disabledBrainHeartbeat(found.reason);
  }
  options.log.info(`brain: on, heartbeat to ${found.config.url} every ${found.config.heartbeatMs} ms`);
  return createBrainHeartbeat({
    config: found.config,
    version: options.version,
    chainId: options.chainId,
    dryRun: options.dryRun,
    log: options.log,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
}
