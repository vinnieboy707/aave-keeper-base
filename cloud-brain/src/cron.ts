// PURPOSE: Cron schedule routing for the Cloud Brain Worker.
/**
 * Cron schedule routing for the Cloud Brain Worker.
 *
 * Three schedules:
 *  - every 5 minutes (FIVE_MIN_HEARTBEAT_CRON): keeper heartbeat check only, so
 *    a dead keeper alerts within 10 minutes (5-minute stale limit + schedule).
 *  - every 15 minutes (QUARTER_HOURLY_CRON): brain tick + keeper heartbeat check.
 *  - hourly at minute 7 (HOURLY_RELAY_CRON): brain tick + keeper heartbeat check + relay check.
 * An unknown expression is refused loudly and runs only the safe heartbeat check.
 */
import type { BrainEngine, TickSummary } from './brain.js';
import { checkKeeperHeartbeat, checkRelay, type KeeperHeartbeatCheck, type RelayCheck } from './heartbeat.js';
import { redactText } from './redact.js';
import type { Env, ReadResult, Storage, WatchSnapshot } from './types.js';

export const FIVE_MIN_HEARTBEAT_CRON = '*/5 * * * *';
export const QUARTER_HOURLY_CRON = '*/15 * * * *';
export const HOURLY_RELAY_CRON = '7 * * * *';
export const CRON_LAST_KEY = 'cron:last';

export interface CronTaskPlan {
  recognized: boolean;
  brainTick: boolean;
  heartbeat: boolean;
  relay: boolean;
}

export interface CronTickResult {
  ok: boolean;
  summary: TickSummary | null;
  failures: string[];
  received: ReadResult<WatchSnapshot>;
}

export interface CronRunResult {
  ok: boolean;
  cron: string;
  recognized: boolean;
  at: string;
  tasks: CronTaskPlan;
  brainTick: CronTickResult | null;
  heartbeat: KeeperHeartbeatCheck | null;
  relay: RelayCheck | null;
  failures: string[];
}

export function cronTasksFor(expression: string | undefined): CronTaskPlan {
  const expr = typeof expression === 'string' && expression.trim() !== '' ? expression.trim() : QUARTER_HOURLY_CRON;
  if (expr === HOURLY_RELAY_CRON) return { recognized: true, brainTick: true, heartbeat: true, relay: true };
  if (expr === QUARTER_HOURLY_CRON) return { recognized: true, brainTick: true, heartbeat: true, relay: false };
  if (expr === FIVE_MIN_HEARTBEAT_CRON) return { recognized: true, brainTick: false, heartbeat: true, relay: false };
  return { recognized: false, brainTick: false, heartbeat: true, relay: false };
}

export async function runCronTasks(args: {
  storage: Storage;
  engine: BrainEngine;
  env: Env;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  cron?: string;
  alert?: boolean;
}): Promise<CronRunResult> {
  const now = args.now ?? (() => new Date());
  const cron = typeof args.cron === 'string' && args.cron.trim() !== '' ? args.cron.trim() : QUARTER_HOURLY_CRON;
  const plan = cronTasksFor(cron);
  const failures: string[] = [];
  let brainTick: CronTickResult | null = null;
  let heartbeat: KeeperHeartbeatCheck | null = null;
  let relay: RelayCheck | null = null;

  if (!plan.recognized) {
    failures.push(redactText(`FAILED: unknown cron expression "${cron}"; ran the safe heartbeat check only.`, args.env));
  }

  if (plan.brainTick) {
    const tick = await args.engine.tick({ alert: args.alert !== false });
    brainTick = {
      ok: tick.received.ok && tick.failures.length === 0,
      summary: tick.summary,
      failures: tick.failures,
      received: tick.received,
    };
    failures.push(...tick.failures);
  }

  if (plan.heartbeat) {
    heartbeat = await checkKeeperHeartbeat({
      storage: args.storage,
      env: args.env,
      fetchImpl: args.fetchImpl,
      now,
      alert: args.alert,
    });
    if (!heartbeat.ok) failures.push(heartbeat.message);
  }

  if (plan.relay) {
    relay = await checkRelay({
      storage: args.storage,
      env: args.env,
      fetchImpl: args.fetchImpl,
      now,
      alert: args.alert,
    });
    if (!relay.ok) failures.push(relay.message);
  }

  const result: CronRunResult = {
    ok: failures.length === 0,
    cron,
    recognized: plan.recognized,
    at: now().toISOString(),
    tasks: plan,
    brainTick,
    heartbeat,
    relay,
    failures: failures.map((f) => redactText(f, args.env)),
  };

  try {
    await args.storage.put(CRON_LAST_KEY, result);
  } catch (err) {
    result.ok = false;
    result.failures.push(
      redactText(`FAILED: could not store the last cron result: ${err instanceof Error ? err.message : String(err)}`, args.env),
    );
  }
  return result;
}

export async function lastCronRun(storage: Storage): Promise<CronRunResult | null> {
  return (await storage.get<CronRunResult>(CRON_LAST_KEY)) ?? null;
}
