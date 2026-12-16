/**
 * Self-repair actions started in this module: restart a down keeper, and pause
 * swaps when sends are unsafe. Other repairs (RPC switch, alert resend, log
 * prune) are not part of this bite.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SWAP_PAUSE_PATH } from './swap-pause.js';

export const KEEPER_REPAIR_ACTION = 'restart_keeper' as const;
export type KeeperRepairAction = typeof KEEPER_REPAIR_ACTION;

export const SWAP_PAUSE_ACTION = 'pause_swaps' as const;
export type SwapPauseRepairAction = typeof SWAP_PAUSE_ACTION;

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
  | { acted: false; reason: 'keeper start failed'; message: string }
  | {
      acted: true;
      action: KeeperRepairAction;
      command: 'keeper start';
      message: string;
    };

/** If the keeper is down, call `keeper start`; otherwise leave it alone. */
export function restartKeeperWhenDown(
  input: { keeperAlive: boolean },
  deps: KeeperRepairDeps,
): KeeperRepairResult {
  if (input.keeperAlive) {
    return { acted: false, reason: 'keeper_alive', message: 'keeper is alive; no restart needed' };
  }
  const result = deps.run('keeper', ['start']);
  if (result.status === 0) {
    return {
      acted: true,
      action: KEEPER_REPAIR_ACTION,
      command: 'keeper start',
      message: 'keeper was down; ran keeper start',
    };
  }
  const why = result.error ?? `exit ${result.status === null ? 'null' : String(result.status)}`;
  return { acted: false, reason: 'keeper start failed', message: `keeper start failed: ${why}` };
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
