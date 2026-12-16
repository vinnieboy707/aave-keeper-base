/**
 * The first self-repair action: when the keeper is down, run `keeper start`.
 *
 * This module only performs that one action. Other repairs (RPC switch, swap
 * pause, alert resend, log prune) are not part of this bite.
 */

export const KEEPER_REPAIR_ACTION = 'restart_keeper' as const;
export type KeeperRepairAction = typeof KEEPER_REPAIR_ACTION;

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
