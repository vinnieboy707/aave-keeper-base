// PURPOSE: Operator script that runs repair for aave-keeper-base.
/**
 * Self-repair, run by an operator or a timer: measure the keeper's own health,
 * decide with `src/self-repair.ts`, and either print what it would do (the
 * default) or do it (`--execute`).
 *
 *   npm run repair                 dry run: measure, decide, print. Nothing happens.
 *   npm run repair -- --execute    perform the actions the rules fired.
 *   npm run repair -- --off restart_keeper,prune_logs   switch rules off for this run
 *
 * Nothing here signs, sends a transaction, changes a contract value or prints a
 * key. The only network calls are one read-only `eth_blockNumber` probe and an
 * alert-channel health check. Every action is local: a supervisor restart, a
 * recorded RPC choice, a swap-pause flag, an alert resend, a log prune. Each one
 * writes an audit line and one row to the shared log, so an action that happened
 * is never only in a terminal.
 *
 * The state it reads lives in `state/` (git-ignored runtime output): the keeper's
 * heartbeat and lock, the audit chain's tail, and this tool's own counters.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  alertConfigFromEnv,
  isDiscordWebhook,
  sendAlert,
  validateAlerts,
  type AlertCheck,
  type AlertConfig,
  type AlertEvent,
} from '../src/alerts.js';
import { heartbeatPath, readHeartbeat, type Heartbeat } from '../src/heartbeat.js';
import { pruneLoopHistory, type LoopEvent } from '../src/death-loop.js';
import { resendDeadAlertChannel } from '../src/keeper-repair.js';
import { PAST_AUTO_HEAL_CODES, reportPastAutoHeal } from '../src/past-auto-heal.js';
import { isProcessAlive } from '../src/lock.js';
import { emit, LOOP_PROJECT } from '../src/loop.js';
import { appendAudit, AUDIT_PATH } from '../src/policy.js';
import { BASE_CHAIN_ID, chainEntry } from '../src/chains.js';
import { resolveRpcEndpoints } from '../src/config.js';
import { RpcPool } from '../src/rpc-pool.js';
import {
  decide,
  repairConfigFromEnv,
  summarise,
  REPAIR_RULES,
  type RepairAction,
  type RepairConfig,
  type RepairDecision,
  type RepairObservation,
  type RepairRuleId,
} from '../src/self-repair.js';

const LOCK_PATH = process.env.KEEPER_LOCK_FILE?.trim() ?? 'state/keeper.lock';
const REPAIR_STATE_PATH = 'state/repair-state.json';
const RPC_PREFERENCE_PATH = 'state/rpc-preference.json';
const SWAP_PAUSE_PATH = 'state/swap-pause.json';
const AUDIT_TAIL_BYTES = 512 * 1024;
/** Events that mean value was about to move or did move. */
const MONEY_EVENTS = new Set(['sent', 'payout', 'confirmed', 'armed', 'prepared']);
const EXECUTE = process.argv.includes('--execute');

function offNames(): string[] {
  const listed: string[] = [];
  for (let index = 0; index < process.argv.length; index += 1) {
    if (process.argv[index] !== '--off') continue;
    const value = process.argv[index + 1];
    if (value === undefined) continue;
    listed.push(...value.split(',').map((part) => part.trim()).filter((part) => part !== ''));
  }
  return listed;
}

interface RepairState {
  lastFired: Partial<Record<RepairRuleId, number>>;
  rpc: { failures: number; current: string };
  alerts: Record<string, { failures: number; lastAttemptAt?: number }>;
  history: LoopEvent[];
}

function emptyState(): RepairState {
  return { lastFired: {}, rpc: { failures: 0, current: '' }, alerts: {}, history: [] };
}

function isRuleId(value: string): value is RepairRuleId {
  return REPAIR_RULES.includes(value as RepairRuleId);
}

/** The tool's own record. A damaged file starts clean and says so. */
function loadRepairState(path: string): RepairState {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    // strict: no record yet is the first run, which starts from empty state
    return emptyState();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn(`repair: ${path} is not JSON; starting from empty state`);
    return emptyState();
  }
  if (typeof parsed !== 'object' || parsed === null) return emptyState();
  const record = parsed as Partial<RepairState>;
  const lastFired: Partial<Record<RepairRuleId, number>> = {};
  if (typeof record.lastFired === 'object' && record.lastFired !== null) {
    for (const [key, value] of Object.entries(record.lastFired)) {
      if (isRuleId(key) && typeof value === 'number' && Number.isFinite(value)) lastFired[key] = value;
    }
  }
  const rpc = record.rpc;
  const state: RepairState = {
    lastFired,
    rpc: {
      failures: typeof rpc?.failures === 'number' && rpc.failures >= 0 ? rpc.failures : 0,
      current: typeof rpc?.current === 'string' ? rpc.current : '',
    },
    alerts: {},
    history: [],
  };
  if (Array.isArray(record.history)) {
    for (const item of record.history) {
      if (item === null || typeof item !== 'object') continue;
      const event = item as { at?: unknown; key?: unknown; signature?: unknown; from?: unknown; to?: unknown };
      if (typeof event.at !== 'number' || !Number.isFinite(event.at)) continue;
      if (typeof event.key !== 'string' || event.key === '') continue;
      if (typeof event.signature !== 'string' || event.signature === '') continue;
      state.history.push({
        at: event.at,
        key: event.key,
        signature: event.signature,
        ...(typeof event.from === 'string' ? { from: event.from } : {}),
        ...(typeof event.to === 'string' ? { to: event.to } : {}),
      });
    }
  }
  if (typeof record.alerts === 'object' && record.alerts !== null) {
    for (const [channel, value] of Object.entries(record.alerts)) {
      if (value === null || typeof value !== 'object') continue;
      const entry = value as { failures?: unknown; lastAttemptAt?: unknown };
      state.alerts[channel] = {
        failures: typeof entry.failures === 'number' && entry.failures >= 0 ? entry.failures : 0,
        ...(typeof entry.lastAttemptAt === 'number' ? { lastAttemptAt: entry.lastAttemptAt } : {}),
      };
    }
  }
  return state;
}

function ensureDir(path: string): void {
  const dir = path.slice(0, path.lastIndexOf('/'));
  if (dir !== '' && !existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Every state write creates its directory first: a fresh host has no `state/` yet. */
function writeState(path: string, body: string): void {
  ensureDir(path);
  writeFileSync(path, body);
}

function saveRepairState(path: string, state: RepairState): void {
  writeState(path, `${JSON.stringify(state, null, 2)}\n`);
}

/** The last bytes of a file, so a long audit chain is not read whole on every pass. */
function readTail(path: string, bytes: number): string {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    // strict: a missing audit chain leaves no tail, which the caller reports as no money event
    return '';
  }
  if (text.length <= bytes) return text;
  const tail = text.slice(text.length - bytes);
  const newline = tail.indexOf('\n');
  return newline === -1 ? tail : tail.slice(newline + 1);
}

interface AuditFacts {
  lastMoneyEventAt?: number;
  lastMoneyEvent?: string;
  routeFailures: number;
  lastRouteFailureAt?: number;
  lines: number;
}

/** What the audit chain proves about sends and route failures, inside the window. */
function auditFacts(path: string, now: number, windowMs: number): AuditFacts {
  const facts: AuditFacts = { routeFailures: 0, lines: 0 };
  for (const line of readTail(path, AUDIT_TAIL_BYTES).split('\n')) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      // strict: one unreadable audit line is skipped; the audit chain gate judges the file
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) continue;
    const record = parsed as { event?: unknown; ts?: unknown; outcome?: unknown };
    if (typeof record.ts !== 'string') continue;
    const at = Date.parse(record.ts);
    if (!Number.isFinite(at)) continue;
    facts.lines += 1;
    const event = typeof record.event === 'string' ? record.event : '';
    if (MONEY_EVENTS.has(event) && (facts.lastMoneyEventAt === undefined || at > facts.lastMoneyEventAt)) {
      facts.lastMoneyEventAt = at;
      facts.lastMoneyEvent = event;
    }
    // The swap leg is the step that reverts for a price reason, and the keeper
    // records a revert as its own fault. Only those count here.
    if (event === 'failure' && record.outcome === 'fault' && now - at <= windowMs) {
      facts.routeFailures += 1;
      if (facts.lastRouteFailureAt === undefined || at > facts.lastRouteFailureAt) facts.lastRouteFailureAt = at;
    }
  }
  return facts;
}

interface LogFact {
  path: string;
  bytes: number;
  kind: 'audit-chain' | 'plain';
}

/** Every log file this host holds, with its size and whether it is the chain. */
function logFacts(dir: string, auditPath: string): LogFact[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    // strict: no log directory means no log to prune, reported by name in the rule
    return [];
  }
  const auditBase = auditPath.split('/').pop() ?? '';
  const facts: LogFact[] = [];
  for (const name of names) {
    if (!/\.(jsonl|log)$/.test(name)) continue;
    const path = `${dir}/${name}`;
    let bytes: number;
    try {
      const stat = statSync(path);
      if (!stat.isFile()) continue;
      bytes = stat.size;
    } catch {
      // strict: a file that vanished between listing and stat is not measured
      continue;
    }
    const chained = name === auditBase || name.includes('.legacy-');
    facts.push({ path, bytes, kind: chained ? 'audit-chain' : 'plain' });
  }
  return facts;
}

interface Supervisor {
  kind: 'systemd' | 'pm2';
  name: string;
}

/**
 * The supervisor that owns the keeper. Two are supported: a systemd unit on a
 * server, PM2 on a phone. Naming both is a configuration problem, not a
 * preference: the host cannot be sure which one restarts the keeper.
 */
function supervisorFromEnv(env: NodeJS.ProcessEnv, problems: string[]): Supervisor | undefined {
  const unit = env.KEEPER_UNIT?.trim();
  const app = env.PM2_APP_NAME?.trim();
  const hasUnit = unit !== undefined && unit !== '';
  const hasApp = app !== undefined && app !== '';
  if (hasUnit && hasApp) {
    problems.push('KEEPER_UNIT and PM2_APP_NAME are both set; name exactly one supervisor for this host');
    return undefined;
  }
  if (unit !== undefined && hasUnit) return { kind: 'systemd', name: unit };
  if (app !== undefined && hasApp) return { kind: 'pm2', name: app };
  return undefined;
}

function healthOf(check: AlertCheck, cfg: ReturnType<typeof alertConfigFromEnv>): 'ok' | 'dead' | 'unknown' {
  if (!check.ok) return 'dead';
  // A generic webhook is only proven by sending, so it is not a measurement.
  if (check.channel === 'webhook' && cfg.webhookUrl !== undefined && !isDiscordWebhook(cfg.webhookUrl)) return 'unknown';
  return 'ok';
}

interface Probe {
  current: string;
  order: string[];
  hosts: { name: string; lastResult: 'ok' | 'failed' | 'untried' }[];
  failures: number;
  note: string;
}

/**
 * The pool for the chain this host runs. Base keeps its built-in order; every
 * other chain uses the same endpoint list the keeper reads (`RPC_URL` or the
 * chain entry), so repair probes chain 1 instead of Base.
 */
function repairRpcPool(preference: string | undefined): RpcPool {
  const raw = process.env.CHAIN_ID?.trim();
  const chainId = raw === undefined || raw === '' ? BASE_CHAIN_ID : Number(raw);
  if (!Number.isInteger(chainId)) throw new Error(`CHAIN_ID ${raw ?? ''} is not a chain id number`);
  if (chainId === BASE_CHAIN_ID) return new RpcPool({ env: process.env, first: preference });
  const urls = resolveRpcEndpoints(chainId, chainEntry(chainId).rpcUrl, process.env).rpcUrls;
  return new RpcPool({ env: process.env, first: preference, urls });
}

/** One read-only probe of the current host. The failure count is kept between passes. */
async function probeRpc(state: RepairState, preference: string | undefined): Promise<Probe> {
  const pool = repairRpcPool(preference);
  const order = pool.hosts.map((host) => host.name);
  // A current host saved for another chain is not this chain's host; report the
  // first host this probe will try instead of a stale Base name.
  const current = order.includes(state.rpc.current) ? state.rpc.current : (order[0] ?? 'no host');
  let failures = state.rpc.failures;
  let note = `probe answered by ${current}`;
  try {
    const answer = await pool.request<string>('eth_blockNumber', []);
    failures = 0;
    note = `probe answered by ${answer.host} at block ${answer.value}`;
    state.rpc = { failures: 0, current: answer.host };
  } catch (err) {
    failures += 1;
    note = `probe failed on ${current}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
    console.warn(`repair: ${note}`);
    state.rpc = { failures, current };
  }
  const hosts = order.map((name) => ({
    name,
    lastResult: (name === state.rpc.current && failures === 0
      ? 'ok'
      : name === state.rpc.current && failures > 0
        ? 'failed'
        : 'untried') as 'ok' | 'failed' | 'untried',
  }));
  return { current: state.rpc.current, order, hosts, failures, note };
}

function readPreference(): string | undefined {
  if (!existsSync(RPC_PREFERENCE_PATH)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(RPC_PREFERENCE_PATH, 'utf8'));
  } catch {
    console.warn(`repair: ${RPC_PREFERENCE_PATH} is not JSON; using the pool order`);
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const host = (parsed as { host?: unknown }).host;
  return typeof host === 'string' && host !== '' ? host : undefined;
}

function readPid(path: string): number | undefined {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    // strict: no lock file means no pid to check, which the rule sees as not alive
    return undefined;
  }
  const pid = Number(raw.trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

async function alertObservation(state: RepairState): Promise<RepairObservation['alerts']> {
  const cfg = alertConfigFromEnv();
  let checks: AlertCheck[];
  try {
    checks = await validateAlerts(cfg);
  } catch (err) {
    console.warn(`repair: alert check failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    checks = [];
  }
  if (checks.length === 0) return [];
  return checks.map((check) => {
    const health = healthOf(check, cfg);
    // The status and the verdict, never the message body: a check can carry a
    // rendered alert, and this line is what an operator reads on a phone.
    console.log(`self-repair: alert ${check.channel} (${check.target}): ${health} — ${check.detail}`);
    const previous = state.alerts[check.channel];
    return {
      channel: check.channel,
      configured: true,
      health,
      consecutiveFailures: health === 'ok' ? 0 : (previous?.failures ?? 0) + 1,
      ...(previous?.lastAttemptAt === undefined ? {} : { lastAttemptAt: previous.lastAttemptAt }),
    };
  });
}

/** Keeps the newest `keepBytes` from a line boundary. Returns what it dropped. */
function pruneFile(path: string, keepBytes: number): { droppedBytes: number; droppedLines: number; keptBytes: number } {
  const text = readFileSync(path, 'utf8');
  if (text.length <= keepBytes) return { droppedBytes: 0, droppedLines: 0, keptBytes: text.length };
  const head = text.slice(text.length - keepBytes);
  const newline = head.indexOf('\n');
  const kept = newline === -1 ? head : head.slice(newline + 1);
  const dropped = text.slice(0, text.length - kept.length);
  writeFileSync(path, kept);
  return {
    droppedBytes: dropped.length,
    droppedLines: dropped.split('\n').filter((line) => line.trim() !== '').length,
    keptBytes: kept.length,
  };
}

export interface Performed {
  done: boolean;
  note: string;
}

export interface PerformDeps {
  /** Alert sender; tests inject a fake and never reach the network. */
  sendAlert?: (config: AlertConfig, event: AlertEvent) => Promise<void>;
  /** Alert configuration; tests inject a stub. */
  alertConfig?: () => AlertConfig;
  /** Keeper log for a failed resend; tests pass a temp path. */
  logFile?: string;
  /** Keeper mode marker for restart; tests pass a temp path. */
  modeFile?: string;
  /** Process runner for restart; tests inject a fake and never start a keeper. */
  runCommand?: (
    command: string,
    args: readonly string[],
  ) => { status: number | null; stderr?: string | null };
}

export async function perform(
  decision: RepairDecision,
  config: RepairConfig,
  deps: PerformDeps = {},
): Promise<Performed> {
  const action = decision.action;
  if (action === undefined) return { done: false, note: 'no action attached' };
  switch (action.kind) {
    case 'restart': {
      const modeFile = deps.modeFile ?? 'state/keeper-mode';
      const mode = existsSync(modeFile) ? readFileSync(modeFile, 'utf8').trim() : 'dry';
      const live = mode === 'live';
      const argument = live ? 'live' : 'start';
      const command = live ? 'keeper live' : 'keeper start';
      const run = deps.runCommand ?? ((bin, args) => spawnSync(bin, [...args], { encoding: 'utf8' }));
      const result = run('keeper', [argument]);
      const status = result.status ?? 1;
      return {
        done: status === 0,
        note:
          status === 0
            ? `ran ${command} for ${action.target}`
            : `${command} failed with status ${status}: ${(result.stderr ?? '').split('\n')[0]}`,
      };
    }
    case 'switch-rpc': {
      writeState(RPC_PREFERENCE_PATH, `${JSON.stringify({ host: action.target, at: Date.now() }, null, 2)}\n`);
      return { done: true, note: `recorded ${action.target} as the first host for the next probe` };
    }
    case 'pause-swaps': {
      const payload = {
        at: Date.now(),
        reason: decision.code,
        failures: action.detail.failures ?? 0,
        note: 'local flag; the on-chain pause stays the owner’s',
      };
      writeState(SWAP_PAUSE_PATH, `${JSON.stringify(payload, null, 2)}\n`);
      return {
        done: true,
        note: `wrote ${SWAP_PAUSE_PATH}; the keeper does not read this flag yet (see docs/SELF-REPAIR.md)`,
      };
    }
    case 'resend-alert': {
      const channel = action.target;
      const send = deps.sendAlert ?? sendAlert;
      const readConfig = deps.alertConfig ?? alertConfigFromEnv;
      const result = await resendDeadAlertChannel(
        channel,
        async () => {
          await send(readConfig(), {
            level: 'warn',
            message: `self-repair: alert channel ${channel} failed ${action.detail.failures ?? 0} health checks and is being resent`,
            meta: { rule: decision.rule, code: decision.code, channel },
          });
          return { ok: true };
        },
        deps.logFile === undefined ? {} : { logFile: deps.logFile },
      );
      if (result.resent) {
        return {
          done: true,
          note: result.attempts === 2 ? `resent on ${channel} after one retry` : `resent on ${channel}`,
        };
      }
      return {
        done: false,
        note: `resend on ${channel} failed after retry; failure written to keeper log`,
      };
    }
    case 'prune-log': {
      const pruned = pruneFile(action.target, Number(action.detail.keepBytes ?? config.logKeepBytes));
      return {
        done: true,
        note: `pruned ${action.target}: dropped ${pruned.droppedLines} line(s) / ${pruned.droppedBytes} bytes, kept ${pruned.keptBytes}`,
      };
    }
    default: {
      const unreachable: never = action.kind;
      return { done: false, note: `unknown action ${String(unreachable)}` };
    }
  }
}

function printDecision(decision: RepairDecision, performed: Performed | undefined): void {
  const label = decision.verdict === 'refused' ? 'REFUSED' : EXECUTE ? (performed?.done === true ? 'DID  ' : 'FAILED') : 'WOULD';
  console.log(`${label} ${decision.rule} ${decision.code}: ${decision.message}`);
  const evidence = Object.entries(decision.evidence)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');
  console.log(`      evidence: ${evidence}`);
  if (decision.action !== undefined) {
    const detail: RepairAction = decision.action;
    console.log(`      action: ${detail.kind} -> ${detail.target}`);
  }
  if (performed !== undefined) console.log(`      ${performed.note}`);
}

async function main(): Promise<void> {
  const { config: fromEnv, problems } = repairConfigFromEnv(process.env);
  const rules = { ...fromEnv.rules };
  for (const name of offNames()) {
    if (!isRuleId(name)) {
      problems.push(`--off names ${name}, which is not one of ${REPAIR_RULES.join(', ')}`);
      continue;
    }
    rules[name] = false;
  }
  const config: RepairConfig = { ...fromEnv, rules };
  const supervisor = supervisorFromEnv(process.env, problems);

  const now = Date.now();
  const state = loadRepairState(REPAIR_STATE_PATH);
  const preference = readPreference();
  const probe = await probeRpc(state, preference);
  const heartbeat: Heartbeat | undefined = readHeartbeat(heartbeatPath());
  const pid = heartbeat?.pid ?? readPid(LOCK_PATH);
  const alive = pid === undefined ? false : isProcessAlive(pid);
  const facts = auditFacts(AUDIT_PATH, now, config.swapWindowMs);
  const alerts = await alertObservation(state);

  const observation: RepairObservation = {
    now,
    ...(heartbeat === undefined ? {} : { heartbeat: { pid: heartbeat.pid, at: heartbeat.at, pass: heartbeat.pass } }),
    keeperAlive: alive,
    ...(supervisor === undefined ? {} : { supervisor }),
    ...(facts.lastMoneyEventAt === undefined ? {} : { lastMoneyEventAt: facts.lastMoneyEventAt }),
    lastFired: state.lastFired,
    loopHistory: state.history,
    rpc: { current: probe.current, order: probe.order, consecutiveFailures: probe.failures, hosts: probe.hosts },
    swaps: {
      paused: existsSync(SWAP_PAUSE_PATH),
      failures: facts.routeFailures,
      windowMs: config.swapWindowMs,
      ...(facts.lastRouteFailureAt === undefined ? {} : { lastFailureAt: facts.lastRouteFailureAt }),
    },
    alerts,
    logs: logFacts('logs', AUDIT_PATH),
  };

  console.log(
    EXECUTE
      ? 'self-repair: EXECUTE — each fired action is performed and written to the audit chain'
      : 'self-repair: dry run — nothing is performed; add --execute to act',
  );
  console.log(
    `self-repair: rules ${REPAIR_RULES.map((rule) => `${rule}=${config.enabled && rules[rule] ? 'on' : 'off'}`).join(' ')}`,
  );
  console.log(
    `self-repair: heartbeat ${heartbeat === undefined ? 'absent' : `${now - heartbeat.at} ms old, pid ${heartbeat.pid} ${alive ? 'alive' : 'gone'}`}`,
  );
  console.log(`self-repair: rpc ${probe.note}`);
  console.log(
    `self-repair: audit tail ${facts.lines} line(s), ${facts.routeFailures} route failure(s) in ${config.swapWindowMs} ms`,
  );
  console.log(
    supervisor === undefined
      ? 'self-repair: no supervisor (KEEPER_UNIT or PM2_APP_NAME), so restart_keeper can only refuse (no_supervisor)'
      : `self-repair: supervisor ${supervisor.kind} ${supervisor.name}`,
  );

  for (const problem of problems) console.log(`self-repair: config: ${problem}`);
  if (problems.length > 0) {
    console.error('self-repair: a configuration problem is a refusal, not a default: fix the value and run again');
    process.exitCode = 1;
    return;
  }

  const decisions = decide(observation, config);
  const pastAutoHeal: { decision: RepairDecision; performed: Performed | undefined }[] = [];
  for (const decision of decisions) {
    let performed: Performed | undefined;
    if (decision.verdict === 'fire') {
      if (EXECUTE) {
        if (decision.action === undefined) {
          performed = { done: false, note: 'no action attached; nothing was done' };
        } else {
          performed = await perform(decision, config);
          if (performed.done) state.lastFired[decision.rule] = now;
        }
      }
      if (EXECUTE) {
        if (decision.rule === 'restart_keeper') {
          state.history.push({
            at: now,
            key: 'restart_keeper',
            signature: `dead-pid:${observation.heartbeat?.pid ?? 'none'}:pass:${observation.heartbeat?.pass ?? 'none'}`,
            ...(decision.action === undefined ? {} : { to: decision.action.target }),
          });
        } else if (decision.rule === 'switch_rpc' && decision.action !== undefined) {
          const from = String(decision.action.detail.from ?? probe.current);
          const to = String(decision.action.detail.to ?? decision.action.target);
          state.history.push({ at: now, key: 'switch_rpc', signature: `host-failed:${from}`, from, to });
        }
        state.history = pruneLoopHistory(state.history, now);
        appendAudit({
          event: 'repair',
          rule: decision.rule,
          code: decision.code,
          target: decision.action?.target ?? 'none',
          done: performed?.done === true,
          detail: decision.action?.detail ?? {},
        });
        const sent = await emit(LOOP_PROJECT, 'self_repair', 'warn', decision.rule, {
          code: decision.code,
          target: decision.action?.target ?? 'none',
          done: performed?.done === true,
          evidence: decision.evidence,
        });
        if (!sent.ok) console.log(`self-repair: the shared log did not take the row (${sent.reason})`);
      }
    }
    const past =
      PAST_AUTO_HEAL_CODES.includes(decision.code) ||
      (EXECUTE && decision.verdict === 'fire' && performed !== undefined && !performed.done);
    if (past) {
      pastAutoHeal.push({ decision, performed });
      if (!EXECUTE) {
        console.log(`PAST AUTO-HEAL (dry run, nothing sent): ${decision.rule} ${decision.code}: ${decision.message}`);
      }
    }
    printDecision(decision, performed);
  }

  for (const item of pastAutoHeal) {
    if (!EXECUTE) continue;
    const result = await reportPastAutoHeal({
      name: `${item.decision.rule} ${item.decision.code}`,
      rule: item.decision.rule,
      code: item.decision.code,
      message: item.performed !== undefined && !item.performed.done
        ? `${item.decision.message} — action failed: ${item.performed.note}`
        : item.decision.message,
      evidence: item.decision.evidence,
      side: 'chenzo',
      at: now,
    });
    console.log(
      `self-repair: PAST AUTO-HEAL reported to Chenzo (ledger ${result.ledgerPath}, alert ${result.alertOk ? 'sent' : `FAILED: ${result.alertError ?? 'unknown'}`})`,
    );
  }

  // One alert per pass that changed something, so a person hears about a repair
  // that worked as well as one that failed.
  const fired = decisions.filter((decision) => decision.verdict === 'fire');
  if (EXECUTE && fired.length > 0) {
    const counts = summarise(decisions);
    try {
      await sendAlert(alertConfigFromEnv(), {
        level: 'warn',
        message: `self-repair acted: ${fired.map((decision) => decision.rule).join(', ')} (${counts.fire} fired, ${counts.refused} refused)`,
        meta: { rules: fired.map((decision) => `${decision.rule}:${decision.code}`) },
      });
    } catch (err) {
      console.log(
        `self-repair: the summary alert failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
  }

  saveRepairState(REPAIR_STATE_PATH, state);
  const counts = summarise(decisions);
  console.log(
    `self-repair: ${decisions.length} decision(s), ${counts.fire} would act, ${counts.refused} refused — ` +
      `${EXECUTE ? 'performed what fired' : 'nothing was performed'}`,
  );
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((err: unknown) => {
    console.error(`self-repair: stopped: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    process.exitCode = 1;
  });
}
