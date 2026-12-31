// PURPOSE: Self-repair: the keeper's own health, as five rules.
/**
 * Self-repair: the keeper's own health, as five rules.
 *
 * Each rule has one trip condition, one action, one off switch and one named
 * refusal for every reason it must not act. The module is a decision engine: it
 * reads a snapshot of measurements and returns decisions. It performs nothing,
 * holds no key, and cannot sign, send or change a contract value — the actions it
 * can ask for are a process restart, a recorded RPC choice, a local swap flag, an
 * alert resend and a log prune. Money stays out: no rule touches a trade, a
 * calldata field, a cap or a recipient.
 *
 * Three laws, and each one is a test:
 *
 * 1. **No action on a guess.** A rule that cannot measure refuses by name
 *    (`no_measurement`), and every decision carries the numbers it came from.
 * 2. **An off switch beats a true condition.** The master switch, the per-rule
 *    switch and the CLI `--off` list are checked first, so a tripped rule stays
 *    quiet when it is switched off, and says so.
 * 3. **Another rule can forbid an action.** A restart refuses while a send is in
 *    flight and while the process is still alive; a prune refuses the hash-chained
 *    audit file. Those refusals are the safety, not the accident.
 *
 * The chain is read-only from here, and the on-chain pause stays the owner's:
 * `pause_swaps` sets a local flag on this host, and nothing in this module can
 * call `setPaused`.
 */

import { detectActionLoop, type LoopEvent } from './death-loop.js';
import { nextRpcHost } from './keeper-repair.js';

export type RepairRuleId = 'restart_keeper' | 'switch_rpc' | 'pause_swaps' | 'resend_alert' | 'prune_logs';

/** The order every report uses, so a missing rule is visible. */
export const REPAIR_RULES: readonly RepairRuleId[] = [
  'restart_keeper',
  'switch_rpc',
  'pause_swaps',
  'resend_alert',
  'prune_logs',
];

export type RepairActionKind = 'restart' | 'switch-rpc' | 'pause-swaps' | 'resend-alert' | 'prune-log';

export interface RepairAction {
  kind: RepairActionKind;
  /** A pid, a host name, a channel name or a file path. Never a URL and never a key. */
  target: string;
  /** What the executor must do, exactly. */
  detail: Record<string, string | number | boolean>;
}

export type RepairVerdict = 'fire' | 'refused';

export interface RepairDecision {
  rule: RepairRuleId;
  verdict: RepairVerdict;
  /** The trip condition, or the reason it refused. Always one of the named codes. */
  code: string;
  message: string;
  /** The measurements the verdict came from. Never empty. */
  evidence: Record<string, string | number | boolean>;
  /** Present only when the verdict is `fire`. */
  action?: RepairAction;
}

export interface RepairConfig {
  /** The master off switch. False refuses every rule with `repair_off`. */
  enabled: boolean;
  /** The per-rule off switch. False refuses that rule with `rule_off`. */
  rules: Record<RepairRuleId, boolean>;
  /** A heartbeat older than this is the restart trip condition. */
  restartAfterMs: number;
  restartCooldownMs: number;
  /** Restarts allowed inside `restartWindowMs` before a restart death loop is declared. */
  restartMaxInWindow: number;
  restartWindowMs: number;
  /** RPC fallback transitions allowed inside `switchWindowMs` before a bounce loop is declared. */
  switchMaxBounces: number;
  switchWindowMs: number;
  /** No restart within this window after a money event: one path per send. */
  restartQuietMs: number;
  /** Consecutive failed probes of the current host before a switch. */
  rpcFailures: number;
  rpcCooldownMs: number;
  /** Route failures inside the window before swaps are paused. */
  swapFailures: number;
  swapWindowMs: number;
  swapCooldownMs: number;
  /** Consecutive failed deliveries before a channel is resent. */
  alertFailures: number;
  alertCooldownMs: number;
  /** A log file above this many bytes is pruned down to `logKeepBytes`. */
  logCapBytes: number;
  logKeepBytes: number;
  logCooldownMs: number;
}

export const DEFAULT_REPAIR_CONFIG: RepairConfig = {
  enabled: true,
  rules: {
    restart_keeper: true,
    switch_rpc: true,
    pause_swaps: true,
    resend_alert: true,
    prune_logs: true,
  },
  restartAfterMs: 120_000,
  restartCooldownMs: 900_000,
  restartMaxInWindow: 3,
  restartWindowMs: 3_600_000,
  switchMaxBounces: 3,
  switchWindowMs: 600_000,
  restartQuietMs: 60_000,
  rpcFailures: 2,
  rpcCooldownMs: 120_000,
  swapFailures: 2,
  swapWindowMs: 900_000,
  swapCooldownMs: 3_600_000,
  alertFailures: 2,
  alertCooldownMs: 900_000,
  logCapBytes: 8 * 1024 * 1024,
  logKeepBytes: 2 * 1024 * 1024,
  logCooldownMs: 3_600_000,
};

/** What the repair pass measured. Every field is a fact, not an inference. */
export interface RepairObservation {
  /** Milliseconds since the epoch, from one clock for the whole pass. */
  now: number;
  /** The keeper's heartbeat file, or `undefined` when there is none. */
  heartbeat?: { pid: number; at: number; pass: number };
  /** Whether the recorded pid answers signal 0. Injected, so tests need no process. */
  keeperAlive: boolean;
  /**
   * The supervisor that can start the keeper again. systemd on a server, PM2 on a
   * phone: both are named, and neither is invented.
   */
  supervisor?: { kind: 'systemd' | 'pm2'; name: string };
  /** The last money event the keeper wrote, in milliseconds, when one exists. */
  lastMoneyEventAt?: number;
  /** Repair actions already taken, by rule: the time each last fired. */
  lastFired: Partial<Record<RepairRuleId, number>>;
  /** Prior restart and RPC-switch actions, for death-loop detection. */
  loopHistory?: readonly LoopEvent[];
  /** Read-only RPC measurements, from the pool's own answers. */
  rpc: {
    current: string;
    /** Host names in pool order. */
    order: string[];
    consecutiveFailures: number;
    hosts: { name: string; lastResult: 'ok' | 'failed' | 'untried' }[];
  };
  /** Route outcomes, counted from the audit chain inside the window. */
  swaps: {
    paused: boolean;
    failures: number;
    windowMs: number;
    lastFailureAt?: number;
  };
  /** One entry per configured channel, with the health check's verdict. */
  alerts: {
    channel: string;
    configured: boolean;
    health: 'ok' | 'dead' | 'unknown';
    consecutiveFailures: number;
    lastAttemptAt?: number;
  }[];
  /** Log files this host holds, with their size and what kind of file it is. */
  logs: {
    path: string;
    bytes: number;
    kind: 'audit-chain' | 'plain';
  }[];
}

/** A number from the environment, or the documented default when it is unusable. */
function numberFrom(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  problems: string[],
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < minimum || !Number.isInteger(value)) {
    problems.push(`${name}=${raw} is not an integer of at least ${minimum}; using ${fallback}`);
    return fallback;
  }
  return value;
}

function flagFrom(env: NodeJS.ProcessEnv, name: string, fallback: boolean, problems: string[]): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === 'on' || raw === '1') return true;
  if (raw === 'false' || raw === 'off' || raw === '0') return false;
  problems.push(`${name}=${raw} is not on or off; using ${fallback ? 'on' : 'off'}`);
  return fallback;
}

/**
 * The configuration from the environment. `REPAIR_OFF` lists rule ids to switch
 * off; an unknown name is a problem, not a silent no-op, because a misspelled off
 * switch that does nothing is worse than no switch at all.
 */
export function repairConfigFromEnv(env: NodeJS.ProcessEnv = process.env): {
  config: RepairConfig;
  problems: string[];
} {
  const problems: string[] = [];
  const rules = { ...DEFAULT_REPAIR_CONFIG.rules };
  const listed = (env.REPAIR_OFF ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  for (const name of listed) {
    if (!REPAIR_RULES.includes(name as RepairRuleId)) {
      problems.push(`REPAIR_OFF names ${name}, which is not one of ${REPAIR_RULES.join(', ')}`);
      continue;
    }
    rules[name as RepairRuleId] = false;
  }
  const config: RepairConfig = {
    enabled: flagFrom(env, 'REPAIR_ENABLED', DEFAULT_REPAIR_CONFIG.enabled, problems),
    rules,
    restartAfterMs: numberFrom(env, 'REPAIR_RESTART_AFTER_MS', DEFAULT_REPAIR_CONFIG.restartAfterMs, 1_000, problems),
    restartCooldownMs: numberFrom(
      env,
      'REPAIR_RESTART_COOLDOWN_MS',
      DEFAULT_REPAIR_CONFIG.restartCooldownMs,
      0,
      problems,
    ),
    restartMaxInWindow: DEFAULT_REPAIR_CONFIG.restartMaxInWindow,
    restartWindowMs: DEFAULT_REPAIR_CONFIG.restartWindowMs,
    switchMaxBounces: DEFAULT_REPAIR_CONFIG.switchMaxBounces,
    switchWindowMs: DEFAULT_REPAIR_CONFIG.switchWindowMs,
    restartQuietMs: numberFrom(env, 'REPAIR_RESTART_QUIET_MS', DEFAULT_REPAIR_CONFIG.restartQuietMs, 0, problems),
    rpcFailures: numberFrom(env, 'REPAIR_RPC_FAILURES', DEFAULT_REPAIR_CONFIG.rpcFailures, 1, problems),
    rpcCooldownMs: numberFrom(env, 'REPAIR_RPC_COOLDOWN_MS', DEFAULT_REPAIR_CONFIG.rpcCooldownMs, 0, problems),
    swapFailures: numberFrom(env, 'REPAIR_SWAP_FAILURES', DEFAULT_REPAIR_CONFIG.swapFailures, 1, problems),
    swapWindowMs: numberFrom(env, 'REPAIR_SWAP_WINDOW_MS', DEFAULT_REPAIR_CONFIG.swapWindowMs, 1, problems),
    swapCooldownMs: numberFrom(env, 'REPAIR_SWAP_COOLDOWN_MS', DEFAULT_REPAIR_CONFIG.swapCooldownMs, 0, problems),
    alertFailures: numberFrom(env, 'REPAIR_ALERT_FAILURES', DEFAULT_REPAIR_CONFIG.alertFailures, 1, problems),
    alertCooldownMs: numberFrom(env, 'REPAIR_ALERT_COOLDOWN_MS', DEFAULT_REPAIR_CONFIG.alertCooldownMs, 0, problems),
    logCapBytes: numberFrom(env, 'REPAIR_LOG_CAP_BYTES', DEFAULT_REPAIR_CONFIG.logCapBytes, 1_024, problems),
    logKeepBytes: numberFrom(env, 'REPAIR_LOG_KEEP_BYTES', DEFAULT_REPAIR_CONFIG.logKeepBytes, 1_024, problems),
    logCooldownMs: numberFrom(env, 'REPAIR_LOG_COOLDOWN_MS', DEFAULT_REPAIR_CONFIG.logCooldownMs, 0, problems),
  };
  return { config, problems };
}

function refused(
  rule: RepairRuleId,
  code: string,
  message: string,
  evidence: Record<string, string | number | boolean>,
): RepairDecision {
  return { rule, verdict: 'refused', code, message, evidence };
}

function fired(
  rule: RepairRuleId,
  code: string,
  message: string,
  evidence: Record<string, string | number | boolean>,
  action: RepairAction,
): RepairDecision {
  return { rule, verdict: 'fire', code, message, evidence, action };
}

/** The off switches, in order: the master first, then the rule's own. */
function switchedOff(rule: RepairRuleId, config: RepairConfig): RepairDecision | undefined {
  if (!config.enabled) {
    return refused(rule, 'repair_off', 'self-repair is switched off for this host (REPAIR_ENABLED)', {
      enabled: false,
    });
  }
  if (!config.rules[rule]) {
    return refused(rule, 'rule_off', `${rule} is switched off (REPAIR_OFF or --off)`, { rule, enabled: true });
  }
  return undefined;
}

function cooldownLeft(observation: RepairObservation, rule: RepairRuleId, windowMs: number): number {
  const last = observation.lastFired[rule];
  if (last === undefined) return 0;
  return Math.max(0, windowMs - (observation.now - last));
}

/** A send is in flight inside the quiet window after the last money event. */
function moneyInFlight(observation: RepairObservation, quietMs: number): boolean {
  const last = observation.lastMoneyEventAt;
  return last !== undefined && observation.now - last < quietMs;
}

/**
 * Rule 1: restart the keeper.
 *
 * Trip: the heartbeat is older than `restartAfterMs` and the recorded pid is not
 * alive — a dead process, measured twice.
 *
 * Refuses when the heartbeat is fresh (nothing is wrong), when the pid is alive
 * (a slow or hung keeper must not become a second signer sharing one key and one
 * daily budget), when a send is in flight, when no supervisor can start it again,
 * and inside the cooldown.
 */
function restartDecision(o: RepairObservation, c: RepairConfig): RepairDecision {
  const off = switchedOff('restart_keeper', c);
  if (off !== undefined) return off;
  if (o.heartbeat === undefined) {
    return refused('restart_keeper', 'no_measurement', 'no heartbeat was ever written, so there is no age to judge', {
      heartbeat: 'absent',
      thresholdMs: c.restartAfterMs,
    });
  }
  const ageMs = Math.max(0, o.now - o.heartbeat.at);
  const evidence = {
    ageMs,
    thresholdMs: c.restartAfterMs,
    pid: o.heartbeat.pid,
    alive: o.keeperAlive,
    pass: o.heartbeat.pass,
  };
  if (ageMs < c.restartAfterMs) {
    return refused('restart_keeper', 'heartbeat_fresh', `heartbeat is ${ageMs} ms old; the threshold is ${c.restartAfterMs} ms`, evidence);
  }
  if (o.keeperAlive) {
    return refused(
      'restart_keeper',
      'keeper_alive',
      `pid ${o.heartbeat.pid} is alive with a ${ageMs} ms old heartbeat: a slow keeper needs a person, not a second process on the same key`,
      evidence,
    );
  }
  if (moneyInFlight(o, c.restartQuietMs)) {
    return refused('restart_keeper', 'money_in_flight', 'a money event is inside the quiet window; a restart now would split one send across two processes', {
      ...evidence,
      lastMoneyEventAt: o.lastMoneyEventAt ?? 'none',
      quietMs: c.restartQuietMs,
    });
  }
  if (o.supervisor === undefined || o.supervisor.name.trim() === '') {
    return refused(
      'restart_keeper',
      'no_supervisor',
      'no supervisor is configured (KEEPER_UNIT or PM2_APP_NAME), so this host cannot start the keeper again',
      { ...evidence, supervisor: 'none' },
    );
  }
  const loop = detectActionLoop(
    o.loopHistory ?? [],
    {
      at: o.now,
      key: 'restart_keeper',
      signature: `dead-pid:${o.heartbeat.pid}:pass:${o.heartbeat.pass}`,
      to: `${o.supervisor.kind}:${o.supervisor.name}`,
    },
    { maxEvents: c.restartMaxInWindow, windowMs: c.restartWindowMs, maxSameSignature: c.restartMaxInWindow },
  );
  if (loop.detected) {
    return refused('restart_keeper', 'death_loop', loop.message, {
      ...evidence,
      loopCode: loop.code ?? 'unknown',
      ...loop.evidence,
    });
  }
  const left = cooldownLeft(o, 'restart_keeper', c.restartCooldownMs);
  if (left > 0) {
    return refused('restart_keeper', 'restart_cooldown', `the last restart was inside the ${c.restartCooldownMs} ms cooldown; ${left} ms left`, {
      ...evidence,
      cooldownLeftMs: left,
    });
  }
  return fired(
    'restart_keeper',
    'stale_heartbeat',
    `heartbeat is ${ageMs} ms old and pid ${o.heartbeat.pid} is gone; asking ${o.supervisor.kind} to restart ${o.supervisor.name}`,
    { ...evidence, supervisor: `${o.supervisor.kind}:${o.supervisor.name}` },
    {
      kind: 'restart',
      target: o.supervisor.name,
      detail: { pid: o.heartbeat.pid, staleForMs: ageMs, supervisor: o.supervisor.kind },
    },
  );
}

/**
 * Rule 2: switch to the next RPC host.
 *
 * Trip: the current host has failed `rpcFailures` probes in a row.
 *
 * Refuses below the threshold (one blip is not evidence), when the current host is
 * not in the pool, when there is no next host, when the next host is measured
 * down, while a send is in flight, and inside the cooldown.
 */
function switchRpcDecision(o: RepairObservation, c: RepairConfig): RepairDecision {
  const off = switchedOff('switch_rpc', c);
  if (off !== undefined) return off;
  const evidence = {
    current: o.rpc.current,
    failures: o.rpc.consecutiveFailures,
    threshold: c.rpcFailures,
    hosts: o.rpc.order.length,
  };
  if (o.rpc.order.length === 0) {
    return refused('switch_rpc', 'no_measurement', 'the pool has no hosts, so there is no order to switch inside', {
      ...evidence,
      current: 'none',
    });
  }
  const index = o.rpc.order.indexOf(o.rpc.current);
  if (index < 0) {
    return refused('switch_rpc', 'no_measurement', `the current host ${o.rpc.current} is not in the pool order`, evidence);
  }
  if (o.rpc.consecutiveFailures < c.rpcFailures) {
    return refused('switch_rpc', 'failures_below_threshold', `${o.rpc.consecutiveFailures} failure(s); the threshold is ${c.rpcFailures}`, evidence);
  }
  const next = nextRpcHost(o.rpc.current, o.rpc.consecutiveFailures, o.rpc.order.join(','));
  if (next === o.rpc.current) {
    return refused('switch_rpc', 'no_next_host', `${o.rpc.current} is the last host in the configured speed order`, evidence);
  }
  const measured = o.rpc.hosts.find((host) => host.name === next);
  if (measured?.lastResult === 'failed') {
    return refused('switch_rpc', 'next_host_down', `${next} is measured down, so switching to it would be a guess`, {
      ...evidence,
      next,
    });
  }
  const loop = detectActionLoop(
    o.loopHistory ?? [],
    {
      at: o.now,
      key: 'switch_rpc',
      signature: `host-failed:${o.rpc.current}`,
      from: o.rpc.current,
      to: next,
    },
    { maxBounces: c.switchMaxBounces, windowMs: c.switchWindowMs },
  );
  if (loop.detected) {
    const code = loop.code === 'fallback_bounce' ? 'fallback_bounce' : 'death_loop';
    return refused('switch_rpc', code, loop.message, {
      ...evidence,
      next,
      loopCode: loop.code ?? 'unknown',
      ...loop.evidence,
    });
  }
  if (moneyInFlight(o, c.restartQuietMs)) {
    return refused('switch_rpc', 'money_in_flight', 'a send is in flight; changing transport under it is refused', {
      ...evidence,
      next,
      quietMs: c.restartQuietMs,
    });
  }
  const left = cooldownLeft(o, 'switch_rpc', c.rpcCooldownMs);
  if (left > 0) {
    return refused('switch_rpc', 'switch_cooldown', `the last switch was inside the ${c.rpcCooldownMs} ms cooldown; ${left} ms left`, {
      ...evidence,
      next,
      cooldownLeftMs: left,
    });
  }
  return fired('switch_rpc', 'host_failures', `${o.rpc.current} failed ${o.rpc.consecutiveFailures} probes in a row; moving to ${next}`, evidence, {
    kind: 'switch-rpc',
    target: next,
    detail: { from: o.rpc.current, to: next, failures: o.rpc.consecutiveFailures },
  });
}

/**
 * Rule 3: pause swaps.
 *
 * Trip: `swapFailures` route failures inside `swapWindowMs`, with the newest one
 * still inside the window.
 *
 * Refuses when swaps are already paused, below the threshold, on old evidence,
 * while a send is in flight, and inside the cooldown. The action is a local flag
 * file: the on-chain pause is the owner's, and this module has no such call.
 */
function pauseSwapsDecision(o: RepairObservation, c: RepairConfig): RepairDecision {
  const off = switchedOff('pause_swaps', c);
  if (off !== undefined) return off;
  const evidence = {
    failures: o.swaps.failures,
    threshold: c.swapFailures,
    windowMs: c.swapWindowMs,
    paused: o.swaps.paused,
    lastFailureAt: o.swaps.lastFailureAt ?? 'none',
  };
  if (o.swaps.paused) {
    return refused('pause_swaps', 'already_paused', 'swaps are already paused on this host', evidence);
  }
  if (o.swaps.failures < c.swapFailures) {
    return refused('pause_swaps', 'failures_below_threshold', `${o.swaps.failures} route failure(s); the threshold is ${c.swapFailures}`, evidence);
  }
  if (o.swaps.lastFailureAt === undefined) {
    return refused('pause_swaps', 'no_measurement', 'failures were counted but the newest one has no time', evidence);
  }
  const sinceLast = o.now - o.swaps.lastFailureAt;
  if (sinceLast > o.swaps.windowMs || sinceLast > c.swapWindowMs) {
    return refused('pause_swaps', 'evidence_stale', `the newest failure is ${sinceLast} ms old and the window is ${c.swapWindowMs} ms`, {
      ...evidence,
      sinceLastMs: sinceLast,
    });
  }
  if (moneyInFlight(o, c.restartQuietMs)) {
    return refused('pause_swaps', 'money_in_flight', 'a send is in flight; the route must not change under it', {
      ...evidence,
      quietMs: c.restartQuietMs,
    });
  }
  const left = cooldownLeft(o, 'pause_swaps', c.swapCooldownMs);
  if (left > 0) {
    return refused('pause_swaps', 'pause_cooldown', `swaps were paused inside the ${c.swapCooldownMs} ms cooldown; ${left} ms left`, {
      ...evidence,
      cooldownLeftMs: left,
    });
  }
  return fired('pause_swaps', 'route_failure_streak', `${o.swaps.failures} route failures inside ${c.swapWindowMs} ms; pausing the swap leg on this host`, evidence, {
    kind: 'pause-swaps',
    target: 'local',
    detail: { failures: o.swaps.failures, windowMs: c.swapWindowMs, scope: 'local flag; the on-chain pause stays the owner’s' },
  });
}

/**
 * Rule 4: resend a dead alert channel.
 *
 * Trip: a configured channel whose health check failed `alertFailures` times and
 * whose last attempt is older than the resend backoff.
 *
 * Refuses a channel that is healthy, a channel that is not configured (there is no
 * credential to resend with), a channel the check cannot validate (a generic
 * webhook) — that is the guess this module refuses — and inside the backoff.
 */
export function resendAlertDecisions(o: RepairObservation, c: RepairConfig): RepairDecision[] {
  const off = switchedOff('resend_alert', c);
  if (off !== undefined) return [off];
  if (o.alerts.length === 0) {
    return [refused('resend_alert', 'no_channel', 'no alert channel is configured or measured', { channels: 0 })];
  }
  const decisions: RepairDecision[] = [];
  for (const channel of o.alerts) {
    const evidence = {
      channel: channel.channel,
      health: channel.health,
      failures: channel.consecutiveFailures,
      threshold: c.alertFailures,
      lastAttemptAt: channel.lastAttemptAt ?? 'none',
    };
    if (!channel.configured) {
      decisions.push(refused('resend_alert', 'channel_unconfigured', `${channel.channel} has no credential, so there is nothing to resend with`, evidence));
      continue;
    }
    if (channel.health === 'ok') {
      decisions.push(refused('resend_alert', 'channel_ok', `${channel.channel} answered its health check`, evidence));
      continue;
    }
    if (channel.health === 'unknown') {
      decisions.push(refused('resend_alert', 'channel_unvalidated', `${channel.channel} cannot be checked without sending, so a resend would be a guess`, evidence));
      continue;
    }
    if (channel.consecutiveFailures < c.alertFailures) {
      decisions.push(refused('resend_alert', 'failures_below_threshold', `${channel.channel} failed ${channel.consecutiveFailures} time(s); the threshold is ${c.alertFailures}`, evidence));
      continue;
    }
    const sinceAttempt = channel.lastAttemptAt === undefined ? Number.POSITIVE_INFINITY : o.now - channel.lastAttemptAt;
    if (sinceAttempt < c.alertCooldownMs) {
      decisions.push(refused('resend_alert', 'resend_backoff', `${channel.channel} was attempted ${sinceAttempt} ms ago; the backoff is ${c.alertCooldownMs} ms`, {
        ...evidence,
        sinceAttemptMs: sinceAttempt,
      }));
      continue;
    }
    decisions.push(fired('resend_alert', 'channel_dead', `${channel.channel} failed ${channel.consecutiveFailures} checks; resending`, evidence, {
      kind: 'resend-alert',
      target: channel.channel,
      detail: { channel: channel.channel, failures: channel.consecutiveFailures },
    }));
  }
  return decisions;
}

/**
 * Rule 5: prune one log file to the size cap.
 *
 * Trip: a plain log file above `logCapBytes`.
 *
 * Refuses a file inside the cap, the hash-chained audit file (truncating it would
 * break the chain every gate verifies), a keep size that would leave the file over
 * the cap, and the cooldown. The action keeps the newest `logKeepBytes` from a line
 * boundary, so no line is half-written.
 */
function pruneLogDecisions(o: RepairObservation, c: RepairConfig): RepairDecision[] {
  const off = switchedOff('prune_logs', c);
  if (off !== undefined) return [off];
  if (o.logs.length === 0) {
    return [refused('prune_logs', 'no_log', 'no log file was measured', { logs: 0, capBytes: c.logCapBytes })];
  }
  const decisions: RepairDecision[] = [];
  for (const log of o.logs) {
    const evidence = {
      path: log.path,
      bytes: log.bytes,
      capBytes: c.logCapBytes,
      keepBytes: c.logKeepBytes,
      kind: log.kind,
    };
    if (log.kind === 'audit-chain') {
      decisions.push(refused('prune_logs', 'audit_chain_protected', `${log.path} is the hash-chained audit file; it is never truncated`, evidence));
      continue;
    }
    if (log.bytes <= c.logCapBytes) {
      decisions.push(refused('prune_logs', 'log_within_cap', `${log.path} is ${log.bytes} bytes; the cap is ${c.logCapBytes}`, evidence));
      continue;
    }
    if (c.logKeepBytes >= c.logCapBytes) {
      decisions.push(refused('prune_logs', 'cap_below_keep', `keeping ${c.logKeepBytes} bytes cannot bring a file under a ${c.logCapBytes} byte cap`, evidence));
      continue;
    }
    const left = cooldownLeft(o, 'prune_logs', c.logCooldownMs);
    if (left > 0) {
      decisions.push(refused('prune_logs', 'prune_cooldown', `a prune ran inside the ${c.logCooldownMs} ms cooldown; ${left} ms left`, {
        ...evidence,
        cooldownLeftMs: left,
      }));
      continue;
    }
    decisions.push(fired('prune_logs', 'log_over_cap', `${log.path} is ${log.bytes} bytes, over the ${c.logCapBytes} byte cap; keeping the newest ${c.logKeepBytes}`, evidence, {
      kind: 'prune-log',
      target: log.path,
      detail: { bytes: log.bytes, capBytes: c.logCapBytes, keepBytes: c.logKeepBytes },
    }));
  }
  return decisions;
}

/** Every rule, in the report order. One decision per rule at least. */
export function decide(observation: RepairObservation, config: RepairConfig = DEFAULT_REPAIR_CONFIG): RepairDecision[] {
  return [
    restartDecision(observation, config),
    switchRpcDecision(observation, config),
    pauseSwapsDecision(observation, config),
    ...resendAlertDecisions(observation, config),
    ...pruneLogDecisions(observation, config),
  ];
}

/** How many decisions would act, and how many refused. */
export function summarise(decisions: readonly RepairDecision[]): { fire: number; refused: number } {
  let fire = 0;
  let refused = 0;
  for (const decision of decisions) {
    if (decision.verdict === 'fire') fire += 1;
    else refused += 1;
  }
  return { fire, refused };
}
