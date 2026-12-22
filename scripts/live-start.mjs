#!/usr/bin/env node
/**
 * Live start: stop any old keeper, then start LIVE on Ethereum mainnet RPC and
 * run keeper:alive. A missing secret is refused by name. --dry-run prints the
 * refusal or plan only and changes nothing. No key value is printed.
 */
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const REQUIRED = ['OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OPERATOR_PRIVATE_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'];
const MAINNET_RPC = 'https://ethereum-rpc.publicnode.com';

export function missingSecrets(env = process.env) {
  return REQUIRED.filter((name) => !(env[name] ?? '').trim());
}

export function buildLiveStart(env = process.env) {
  const missing = missingSecrets(env);
  if (missing.length > 0) return { ok: false, reason: `REFUSED live start: missing ${missing.join(', ')}` };
  return { ok: true, env: { ...env, CHAIN_ID: '1', DRY_RUN: 'false', RPC_URL: MAINNET_RPC, LIVE: '1' }, command: 'bash deploy/termux/finish-mainnet.sh' };
}

/** Stops the old keeper from state/keeper.pid when that pid is a keeper process. */
export function stopOldKeeper(pidFile = 'state/keeper.pid', kill = process.kill) {
  if (!existsSync(pidFile)) return { stopped: false, pid: null, reason: 'no old keeper pid file' };
  const pid = Number(readFileSync(pidFile, 'utf8').trim());
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) return { stopped: false, pid: null, reason: 'pending/refused: invalid pid file' };
  try {
    kill(pid, 'SIGTERM');
    unlinkSync(pidFile);
    return { stopped: true, pid, reason: 'SIGTERM sent to old keeper' };
  } catch (error) {
    // strict: a failed stop is returned to the caller as a FAILED reason
    return { stopped: false, pid, reason: `FAILED stop old keeper: ${error instanceof Error ? error.message : String(error)}` };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dry = process.argv.includes('--dry-run');
  const plan = buildLiveStart();
  if (!plan.ok) {
    console.error(plan.reason);
    process.exit(1);
  }
  if (dry) {
    console.log(`live start plan: CHAIN_ID=1 DRY_RUN=false RPC_URL=${MAINNET_RPC} ${plan.command} then npm run keeper:alive`);
    process.exit(0);
  }
  const stopped = stopOldKeeper();
  console.log(stopped.stopped ? `stopped old keeper pid ${stopped.pid}` : `old keeper: ${stopped.reason}`);
  if (stopped.reason.startsWith('FAILED')) process.exit(1);
  const run = spawnSync('bash', ['deploy/termux/finish-mainnet.sh'], { stdio: 'inherit', env: plan.env });
  if (run.status !== 0) process.exit(run.status ?? 1);
  const alive = spawnSync('npm', ['run', 'keeper:alive'], { stdio: 'inherit', env: plan.env });
  process.exit(alive.status ?? 1);
}
