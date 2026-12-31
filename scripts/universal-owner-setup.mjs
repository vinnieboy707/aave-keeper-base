#!/usr/bin/env node
// PURPOSE: Operator script that runs universal owner setup for aave-keeper-base.
/**
 * Plan-only owner setup for the universal FlashLiquidator (`contracts/FlashLiquidator.sol`).
 *
 * The old UniversalExecutor calls `setLender` and `setAllowedCall` do not exist
 * on the universal FlashLiquidator. This script prints only the real owner calls
 * read from `config/chains/<chain>.json` and `spec/keeper.spec.json`:
 * configureUniversal, setMaxGasPrice, setMaxLoan, setSwapTarget, setAllowedPool,
 * setAllowedV4Pool, setPathAllowed and setOperator. Ownership needs no call: the
 * cold owner is a constructor argument and is immutable.
 *
 * It never sends. `--confirm` is refused: run the calls from the cold owner per
 * docs/UNIVERSAL-DEPLOY-PLAN.md. Dry run without a key is the only mode.
 */
import { readFileSync } from 'node:fs';

const CHAIN_FILES = {
  1: 'config/chains/ethereum.json',
  8453: 'config/chains/base.json',
  42161: 'config/chains/arbitrum.json',
};
const REQUIRED = ['OWNER_ADDRESS', 'OPERATOR_ADDRESS'];

export function ownerSetupDryRun(argv = process.argv, env = process.env) {
  const confirmed = argv.includes('--confirm');
  const forcedDry = argv.includes('--dry-run');
  const value = String(env.DRY_RUN ?? '').trim().toLowerCase();
  const dryEnv = value === '1' || value === 'true' || value === 'yes' || value === 'on';
  return !confirmed || forcedDry || dryEnv;
}

function configFor(chainId) {
  const file = CHAIN_FILES[chainId];
  if (file === undefined) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  // strict: missing or malformed chain config refuses the plan and names the file
  } catch {
    return undefined;
  }
}

function specPaths() {
  try {
    const spec = JSON.parse(readFileSync('spec/keeper.spec.json', 'utf8'));
    return Array.isArray(spec.swapPaths) ? spec.swapPaths : [];
  // strict: a missing spec refuses path calls; the plan still names no invented path
  } catch {
    return [];
  }
}

export function buildOwnerPlan(env = process.env, chainId = Number(env.CHAIN_ID ?? '1')) {
  if (!Object.prototype.hasOwnProperty.call(CHAIN_FILES, chainId)) {
    return { ok: false, reason: `REFUSED: CHAIN_ID must be 1, 8453 or 42161; got ${chainId}` };
  }
  const missing = REQUIRED.filter((name) => !(env[name] ?? '').trim());
  if (missing.length > 0) return { ok: false, reason: `REFUSED owner setup: missing ${missing.join(', ')}` };
  const cfg = configFor(chainId);
  if (cfg === undefined) return { ok: false, reason: `REFUSED owner setup: ${CHAIN_FILES[chainId]} is missing or invalid` };
  if (String(env.OWNER_ADDRESS).toLowerCase() !== String(cfg.constructor.owner).toLowerCase()) {
    return { ok: false, reason: `REFUSED owner setup: OWNER_ADDRESS must be the cold owner ${cfg.constructor.owner}` };
  }
  if (String(env.OPERATOR_ADDRESS).toLowerCase() !== String(cfg.constructor.operator).toLowerCase()) {
    return { ok: false, reason: `REFUSED owner setup: OPERATOR_ADDRESS must be the operator ${cfg.constructor.operator}` };
  }
  const c = cfg.constructor;
  const u = cfg.configureUniversal;
  const calls = [
    [
      'configureUniversal',
      [u.morpho.address, u.poolManager.address, u.v3Factory.address, u.weth.address, String(u.swapFee), [...u.providers].sort((a, b) => a - b).join(',')],
    ],
    ['setMaxGasPrice', [String(cfg.limits.maxGasPriceWei)]],
  ];
  for (const [asset, cap] of Object.entries(cfg.limits.maxLoan)) {
    calls.push(['setMaxLoan', [cap.address, cap.value, asset]]);
  }
  calls.push(['setSwapTarget', [c.router.address, 'true']]);
  calls.push(['setSwapTarget', [u.poolManager.address, 'true']]);
  for (const pool of cfg.swapPools) calls.push(['setAllowedPool', [pool.address, 'true']]);
  calls.push(['setAllowedV4Pool', ['(none confirmed in config: V4 legs stay refused until a confirmed pool key is allowlisted)']]);
  for (const path of specPaths().filter((item) => item.allowed)) {
    calls.push(['setPathAllowed', [path.bytes, 'true', path.label, path.hash]]);
  }
  calls.push(['setOperator', [c.operator]]);
  return {
    ok: true,
    chainId,
    calls,
    note:
      'owner is the immutable constructor cold owner; FlashLiquidator has no setLender, setAllowedCall or transferOwnership call. ' +
      'The path bytes in the spec are the Base paths; on chain 1 or Arbitrum resolve them with CHAIN_ID=<id> npm run allow:paths -- --dry-run before the owner sends setPathAllowed.',
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const plan = buildOwnerPlan();
  if (!plan.ok) {
    console.error(plan.reason);
    process.exit(1);
  }
  const dryRun = ownerSetupDryRun();
  if (!dryRun) {
    console.error('REFUSED: universal-owner-setup.mjs is plan-only; it sends nothing. Run the calls from the cold owner per docs/UNIVERSAL-DEPLOY-PLAN.md.');
    process.exit(1);
  }
  for (const [fn, args] of plan.calls) {
    console.log(`PLAN ${fn}(${args.join(', ')}) on chain ${plan.chainId}`);
  }
  console.log(plan.note);
  console.log('dry run: nothing sent (no --confirm, or DRY_RUN=true or --dry-run forces dry).');
}
