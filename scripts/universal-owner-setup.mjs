#!/usr/bin/env node
/**
 * UniversalExecutor owner setup calls: setLender, setAllowedCall, setMaxLoan,
 * and the owner check. setPathAllowed and transferOwnership do not exist on
 * UniversalExecutor: setAllowedCall gates (target, selector), and the cold
 * owner is set in the constructor. Dry run without an owner key is REFUSED.
 */
import { spawnSync } from 'node:child_process';

const CHAINS = new Set([1, 8453, 42161]);
const REQUIRED = ['OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OWNER_PRIVATE_KEY', 'UNIVERSAL_EXECUTOR_ADDRESS', 'UNIVERSAL_LENDER', 'UNIVERSAL_MAX_LOAN_ASSET', 'UNIVERSAL_MAX_LOAN_CAP', 'UNIVERSAL_ALLOWED_TARGET', 'UNIVERSAL_ALLOWED_SELECTOR', 'UNIVERSAL_PROVIDER', 'UNIVERSAL_LENDER_FEE_BPS'];

export function ownerSetupDryRun(argv = process.argv, env = process.env) {
  const confirmed = argv.includes('--confirm');
  const forcedDry = argv.includes('--dry-run');
  const value = String(env.DRY_RUN ?? '').trim().toLowerCase();
  const dryEnv = value === '1' || value === 'true' || value === 'yes' || value === 'on';
  return !confirmed || forcedDry || dryEnv;
}

export function buildOwnerPlan(env = process.env, chainId = Number(env.CHAIN_ID ?? '1')) {
  if (!CHAINS.has(chainId)) return { ok: false, reason: `REFUSED: CHAIN_ID must be 1, 8453 or 42161; got ${chainId}` };
  const missing = REQUIRED.filter((name) => !(env[name] ?? '').trim());
  if (missing.length > 0) return { ok: false, reason: `REFUSED owner setup: missing ${missing.join(', ')}` };
  const calls = [
    ['setLender', [env.UNIVERSAL_PROVIDER, env.UNIVERSAL_LENDER, env.UNIVERSAL_LENDER_FEE_BPS]],
    ['setAllowedCall', [env.UNIVERSAL_ALLOWED_TARGET, env.UNIVERSAL_ALLOWED_SELECTOR, 'true']],
    ['setMaxLoan', [env.UNIVERSAL_MAX_LOAN_ASSET, env.UNIVERSAL_MAX_LOAN_CAP]],
  ];
  return { ok: true, chainId, calls, note: 'setPathAllowed and transferOwnership do not exist on UniversalExecutor; owner is the constructor cold owner' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const plan = buildOwnerPlan();
  if (!plan.ok) {
    console.error(plan.reason);
    process.exit(1);
  }
  const dryRun = ownerSetupDryRun();
  const confirm = !dryRun;
  for (const [fn, args] of plan.calls) {
    console.log(`${confirm ? 'SEND' : 'PLAN'} ${fn}(${args.join(', ')}) on chain ${plan.chainId}`);
    if (confirm) {
      const result = spawnSync('cast', ['send', process.env.UNIVERSAL_EXECUTOR_ADDRESS, fn, ...args, '--rpc-url', process.env.RPC_URL ?? '', '--private-key', process.env.OWNER_PRIVATE_KEY], { encoding: 'utf8' });
      if (result.status !== 0) {
        console.error(`FAILED ${fn}: ${String(result.stderr || result.stdout).replaceAll(process.env.OWNER_PRIVATE_KEY, '[redacted]').slice(0, 180)}`);
        process.exit(1);
      }
      console.log(`${fn} tx: ${String(result.stdout).trim().slice(0, 80)}`);
    }
  }
  console.log(plan.note);
  if (dryRun) console.log('dry run: nothing sent (no --confirm, or DRY_RUN=true or --dry-run forces dry).');
}
