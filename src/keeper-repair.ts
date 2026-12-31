// PURPOSE: Self-repair actions in this module: restart a down keeper, choose the next.
/**
 * Self-repair actions in this module: restart a down keeper, choose the next
 * RPC host after two failures, pause swaps when sends are unsafe, prune old
 * keeper log lines, and resend a dead alert channel once.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_RPC_URL } from './config.js';
import { redactSecrets } from './logger.js';
import { SWAP_PAUSE_PATH } from './swap-pause.js';

export const KEEPER_REPAIR_ACTION = 'restart_keeper' as const;
export type KeeperRepairAction = typeof KEEPER_REPAIR_ACTION;

export const SWAP_PAUSE_ACTION = 'pause_swaps' as const;
export type SwapPauseRepairAction = typeof SWAP_PAUSE_ACTION;

export const LOG_PRUNE_ACTION = 'prune_logs' as const;
export type LogPruneRepairAction = typeof LOG_PRUNE_ACTION;

export const RPC_SWITCH_FAILURES = 2;

export const ALERT_RESEND_ACTION = 'resend_alert' as const;
export type AlertResendRepairAction = typeof ALERT_RESEND_ACTION;
export const KEEPER_LOG_PATH = 'logs/keeper.log';

export interface RepairCommandResult {
  status: number | null;
  error?: string;
}

export interface KeeperRepairDeps {
  /** Runs one command. The caller injects the real runner; tests inject a fake. */
  run: (command: string, args: readonly string[]) => RepairCommandResult;
}

export type KeeperRepairResult =
  | { acted: false; reason: 'keeper_alive'; message: string }
  | { acted: false; reason: 'keeper start failed' | 'keeper live failed'; message: string }
  | {
      acted: true;
      action: KeeperRepairAction;
      command: 'keeper start' | 'keeper live';
      message: string;
    };

/** If the keeper is down, restart it in its last mode; otherwise leave it alone. */
export function restartKeeperWhenDown(
  input: { keeperAlive: boolean; mode?: 'dry' | 'live' },
  deps: KeeperRepairDeps,
): KeeperRepairResult {
  if (input.keeperAlive) {
    return { acted: false, reason: 'keeper_alive', message: 'keeper is alive; no restart needed' };
  }
  const live = input.mode === 'live';
  const argument = live ? 'live' : 'start';
  const command = live ? 'keeper live' : 'keeper start';
  const result = deps.run('keeper', [argument]);
  if (result.status === 0) {
    return {
      acted: true,
      action: KEEPER_REPAIR_ACTION,
      command,
      message: `keeper was down; ran ${command}`,
    };
  }
  const why = result.error ?? `exit ${result.status === null ? 'null' : String(result.status)}`;
  const reason = live ? 'keeper live failed' : 'keeper start failed';
  return { acted: false, reason, message: `${command} failed: ${why}` };
}

export interface SendSafety {
  contractPaused: boolean;
  operatorMatches: boolean;
  gasOverBudget: boolean;
}

export interface SwapPauseDeps {
  /** The keeper's pause file; tests pass a temp path. */
  pauseFile?: string;
  /** Clock, for a deterministic pause timestamp. */
  now?: () => number;
}

export type SwapPauseResult =
  | { paused: false; acted: false; reason: 'sends_safe'; message: string }
  | {
      paused: true;
      acted: true;
      action: SwapPauseRepairAction;
      pauseFile: string;
      blockers: string[];
      message: string;
    };

/**
 * When sends are unsafe, write the keeper's local swap pause. The keeper's
 * send path reads this file through readSwapPause and blocks sends. A safe
 * check never clears an existing pause; only a person removes the file.
 */
export function pauseSwapsWhenUnsafe(
  input: SendSafety,
  deps: SwapPauseDeps = {},
): SwapPauseResult {
  const blockers: string[] = [];
  if (input.contractPaused) blockers.push('contract_paused');
  if (!input.operatorMatches) blockers.push('operator_mismatch');
  if (input.gasOverBudget) blockers.push('gas_over_budget');
  if (blockers.length === 0) {
    return { paused: false, acted: false, reason: 'sends_safe', message: 'sends are safe; swaps stay open' };
  }
  const file = deps.pauseFile ?? SWAP_PAUSE_PATH;
  const at = (deps.now ?? Date.now)();
  const payload = {
    at,
    reason: 'sends_unsafe',
    blockers,
    note: 'local pause; only a person clears it by removing the file',
  };
  const dir = dirname(file);
  if (dir !== '' && dir !== '.') mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  return {
    paused: true,
    acted: true,
    action: SWAP_PAUSE_ACTION,
    pauseFile: file,
    blockers,
    message: `swaps paused: ${blockers.join(', ')}`,
  };
}

export interface LogPruneInput {
  logFile: string;
  /** Prune only when the file is larger than this many bytes. */
  maxBytes: number;
  /** Keep at most this many newest bytes, aligned to a line boundary. */
  keepBytes: number;
}

export type LogPruneResult =
  | { pruned: false; action: undefined; droppedLines: 0; keptLines: number; bytes: number; message: string }
  | {
      pruned: true;
      action: LogPruneRepairAction;
      droppedLines: number;
      keptLines: number;
      bytes: number;
      message: string;
    };

function countLogLines(text: string): number {
  if (text === '') return 0;
  return text.replace(/\n$/, '').split('\n').length;
}

/**
 * When the keeper log is over `maxBytes`, drop old lines and keep the newest
 * lines up to `keepBytes` bytes. A smaller log is left untouched, and the newest
 * line always survives because the cut lands after a newline inside the tail.
 */
export function pruneKeeperLog(input: LogPruneInput): LogPruneResult {
  const text = readFileSync(input.logFile, 'utf8');
  const bytes = Buffer.byteLength(text, 'utf8');
  const keptLines = countLogLines(text);
  if (bytes <= input.maxBytes) {
    return {
      pruned: false,
      action: undefined,
      droppedLines: 0,
      keptLines,
      bytes,
      message: `keeper log is ${bytes} bytes, at or below the ${input.maxBytes} byte limit`,
    };
  }
  const keep = Math.max(1, Math.min(input.keepBytes, input.maxBytes));
  const tail = Buffer.from(text, 'utf8').subarray(Math.max(0, bytes - keep));
  const newline = tail.indexOf(0x0a);
  const kept = (newline === -1 ? tail : tail.subarray(newline + 1)).toString('utf8');
  writeFileSync(input.logFile, kept, { mode: 0o600 });
  const afterLines = countLogLines(kept);
  return {
    pruned: true,
    action: LOG_PRUNE_ACTION,
    droppedLines: Math.max(0, keptLines - afterLines),
    keptLines: afterLines,
    bytes: Buffer.byteLength(kept, 'utf8'),
    message: `pruned old keeper log lines; kept ${afterLines} newest line(s)`,
  };
}

function rpcHostName(value: string): string {
  const trimmed = value.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const authority = (trimmed.split('/')[0] ?? '').split('?')[0] ?? '';
  return authority.split('@').at(-1)?.replace(/\/+$/, '') ?? '';
}

/**
 * Pure selector: keep the current RPC host until two failures in a row, then
 * return the next host from the configured speed order. A host not in the order,
 * or the last host in the order, stays current. No file or network access.
 */
export function nextRpcHost(activeHost: string, failureCount: number, configuredOrder: string = DEFAULT_RPC_URL): string {
  const current = rpcHostName(activeHost);
  if (failureCount < RPC_SWITCH_FAILURES) return current;
  const order = configuredOrder.split(',').map(rpcHostName).filter((host) => host !== '');
  const index = order.indexOf(current);
  if (index < 0) return current;
  return order[index + 1] ?? current;
}

export interface AlertSendResult {
  ok: boolean;
  error?: string;
}

export interface AlertResendDeps {
  /** The keeper log; tests pass a temp path. */
  logFile?: string;
  /** Clock, for a deterministic failure timestamp. */
  now?: () => number;
}

export type AlertResendResult =
  | {
      resent: true;
      action: AlertResendRepairAction;
      channel: string;
      attempts: 1 | 2;
      message: string;
    }
  | {
      resent: false;
      action: AlertResendRepairAction;
      channel: string;
      attempts: 2;
      failureLogged: true;
      message: string;
    };

async function attemptAlertSend(
  channel: string,
  send: () => Promise<AlertSendResult>,
): Promise<AlertSendResult> {
  try {
    return await send();
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    console.warn(`alert resend on ${channel} threw: ${redactSecrets(why)}`);
    return { ok: false, error: why };
  }
}

/**
 * Send to a dead alert channel, retry once if it fails, and write the final
 * failure to the keeper log with the channel name. A send that succeeds on the
 * retry is reported as resent; a send that fails twice is logged and returned
 * as a failure without throwing.
 */
export async function resendDeadAlertChannel(
  channel: string,
  send: () => Promise<AlertSendResult>,
  deps: AlertResendDeps = {},
): Promise<AlertResendResult> {
  let result = await attemptAlertSend(channel, send);
  let attempts: 1 | 2 = 1;
  if (!result.ok) {
    attempts = 2;
    result = await attemptAlertSend(channel, send);
  }
  if (result.ok) {
    return {
      resent: true,
      action: ALERT_RESEND_ACTION,
      channel,
      attempts,
      message: attempts === 2
        ? `alert resend on ${channel} succeeded on retry`
        : `alert on ${channel} was already reachable`,
    };
  }
  const logFile = deps.logFile ?? KEEPER_LOG_PATH;
  const at = (deps.now ?? Date.now)();
  const error = redactSecrets(result.error ?? 'send failed');
  const line = `${JSON.stringify({ at, event: 'alert_resend_failed', channel, attempts, error })}\n`;
  const dir = dirname(logFile);
  if (dir !== '' && dir !== '.') mkdirSync(dir, { recursive: true });
  appendFileSync(logFile, line, { mode: 0o600 });
  return {
    resent: false,
    action: ALERT_RESEND_ACTION,
    channel,
    attempts: 2,
    failureLogged: true,
    message: `alert resend on ${channel} failed twice; wrote the failure to ${logFile}`,
  };
}
