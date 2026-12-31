// PURPOSE: Operator script that runs deploy universal for aave-keeper-base.
/**
 * The prepare-only deploy plan for the universal `FlashLiquidator`.
 *
 *   npm run deploy:universal                     plan for Ethereum mainnet (chain 1)
 *   npm run deploy:universal -- --chain base     plan for Base (chain 8453)
 *   npm run deploy:universal -- --chain arbitrum --accept-candidates
 *
 * This script signs nothing, sends nothing and calls no RPC. It reads the chain's
 * checked config from `config/chains/`, the compiler artifact and the spec, then
 * prints the constructor arguments and the owner setup calls in order:
 *
 *   0. deploy FlashLiquidator(owner, operator, vault, pool, router, oracle, minProfitBps)
 *   1. configureUniversal(morpho, poolManager, v3Factory, weth, swapFee, providers)
 *   2. setMaxGasPrice(maxGasPriceWei)
 *   3. setMaxLoan(asset, cap) for every asset in the config
 *   4. setSwapTarget(router, true) and setSwapTarget(poolManager, true) — both already
 *      true from the constructor and configureUniversal; the step confirms them
 *   5. setAllowedPool(pool, true) for every swap pool in the config
 *   6. setAllowedV4Pool(v4KeyHash(leg), true) — none in the config: V4 legs stay
 *      refused until a confirmed pool key is allowlisted
 *   7. setPathAllowed(path, true) for each of the 16 built paths in the spec
 *   8. setOperator(operator) — already the constructor value; confirm
 *
 * Ownership needs no call: `owner` is immutable and is the cold owner from the
 * constructor. There is no `transferOwnership`.
 *
 * A guard input that is missing or wrong is a refusal, collected with every other
 * problem, exit 1. Candidate addresses (Arbitrum morpho and poolManager) are
 * refused until `--accept-candidates` is passed on purpose.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeDeployData, type Abi, type Address, type Hex } from 'viem';
import { CHAIN_FILES, CONFIG_DIR, validateChainConfig, type ChainConfig } from './chains-config-check.js';
import { readSpec, type Spec } from '../src/spec.js';

const ARTIFACT_BASE = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
export const ARTIFACT_ABI_PATH = `${ARTIFACT_BASE}.abi`;
export const ARTIFACT_BIN_PATH = `${ARTIFACT_BASE}.bin`;
export const PLAN_MARKER = 'PREPARE ONLY';

/** The artifact the plan encodes against. */
export interface Artifact {
  abi: Abi;
  bytecode: Hex;
}

/** Read the compiler artifact, or `undefined` when either file is missing or unreadable. */
export function readArtifact(root = '.'): Artifact | undefined {
  const abiPath = join(root, ARTIFACT_ABI_PATH);
  const binPath = join(root, ARTIFACT_BIN_PATH);
  if (!existsSync(abiPath) || !existsSync(binPath)) return undefined;
  try {
    const abi = JSON.parse(readFileSync(abiPath, 'utf8')) as Abi;
    const raw = readFileSync(binPath, 'utf8').trim().replace(/^0x/, '');
    if (!Array.isArray(abi)) return undefined;
    return { abi, bytecode: `0x${raw}` as Hex };
  // strict: the artifact read or parse failure returns undefined; planRefusals refuses and names the artifact paths
  } catch {
    return undefined;
  }
}

/** The seven constructor arguments the plan expects. */
export function constructorArgs(cfg: ChainConfig): readonly [Address, Address, Address, Address, Address, Address, bigint] {
  return [
    cfg.constructor.owner as Address,
    cfg.constructor.operator as Address,
    cfg.constructor.vault.address as Address,
    cfg.constructor.pool.address as Address,
    cfg.constructor.router.address as Address,
    cfg.constructor.oracle.address as Address,
    BigInt(cfg.constructor.minProfitBps),
  ] as const;
}

/** Functions the plan names; the artifact must have every one of them. */
const REQUIRED_FUNCTIONS = [
  'configureUniversal',
  'setMaxGasPrice',
  'setMaxLoan',
  'setSwapTarget',
  'setAllowedPool',
  'setAllowedV4Pool',
  'v4KeyHash',
  'setPathAllowed',
  'setOperator',
  'liquidateBatch',
  'setCoinbaseBribeBps',
] as const;

/**
 * Every reason this input cannot produce a deploy plan. Empty means the plan can
 * be printed. `cfg` is `null` when the chain's config file is missing.
 */
export function planRefusals(
  file: string,
  cfg: ChainConfig | null,
  artifact: Artifact | null,
  spec: Spec,
  options: { acceptCandidates?: boolean } = {},
): string[] {
  if (cfg === null) {
    return [`${CONFIG_DIR}/${file} is missing: no checked settings for this chain; refusing to plan`];
  }
  const problems: string[] = [...validateChainConfig(file, cfg, spec)];
  if (problems.length > 0) return problems;

  const candidates = cfg.configureUniversal.candidateFields ?? [];
  if (candidates.length > 0 && options.acceptCandidates !== true) {
    problems.push(
      `${file}: configureUniversal fields ${candidates.join(', ')} are candidates, not confirmed deployments; ` +
        'confirm them on chain, then pass --accept-candidates',
    );
  }

  if (artifact === null) {
    problems.push(`artifact is missing (${ARTIFACT_ABI_PATH} / ${ARTIFACT_BIN_PATH}): run npm run compile:contract first`);
    return problems;
  }
  const abi = artifact.abi as Abi;
  const fnNames = new Set(abi.filter((entry) => entry.type === 'function').map((entry) => entry.name));
  for (const name of REQUIRED_FUNCTIONS) {
    if (!fnNames.has(name)) problems.push(`artifact ABI has no ${name} function: a stale artifact; run npm run compile:contract`);
  }
  const ctor = abi.find((entry) => entry.type === 'constructor');
  const ctorInputs = ctor !== undefined && ctor.type === 'constructor' ? ctor.inputs ?? [] : [];
  if (ctorInputs.length !== 7) {
    problems.push(`artifact constructor takes ${ctorInputs.length} inputs, expected 7 (owner, operator, vault, pool, router, oracle, minProfitBps)`);
  } else {
    const names = ctorInputs.map((input) => input.name);
    const expected = ['owner_', 'operator_', 'vault_', 'pool_', 'router_', 'oracle_', 'minProfitBps_'];
    if (JSON.stringify(names) !== JSON.stringify(expected)) {
      problems.push(`artifact constructor inputs are (${names.join(', ')}), expected (${expected.join(', ')})`);
    }
  }
  if (!/^0x[0-9a-fA-F]+$/.test(artifact.bytecode) || artifact.bytecode.length <= 2) {
    problems.push(`artifact bytecode is empty (${ARTIFACT_BIN_PATH}): run npm run compile:contract first`);
  }
  if (!Array.isArray(spec.swapPaths) || spec.swapPaths.length === 0) {
    problems.push('spec swapPaths is empty: the built paths to allowlist cannot be listed');
  }
  if (problems.length === 0) {
    try {
      encodeDeployData({ abi, bytecode: artifact.bytecode, args: constructorArgs(cfg) });
    } catch (error) {
      problems.push(`constructor arguments do not encode against the artifact ABI: ${(error as Error).message}`);
    }
  }
  return problems;
}

/** The human-readable plan. `cfg` and `artifact` must already pass `planRefusals`. */
export function formatPlan(cfg: ChainConfig, spec: Spec, artifact: Artifact): string {
  const c = cfg.constructor;
  const u = cfg.configureUniversal;
  const lines: string[] = [];
  const push = (line = ''): void => {
    lines.push(line);
  };

  const deployData = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: constructorArgs(cfg) });
  const providers = [...u.providers].sort((a, b) => a - b);

  push(`${PLAN_MARKER} — nothing was signed, nothing was sent, this script calls no RPC.`);
  push();
  push(`Chain: ${cfg.name} (chain ${cfg.chainId}) — config ${CONFIG_DIR}/${Object.keys(CHAIN_FILES).find((file) => CHAIN_FILES[file] === cfg.chainId) ?? ''}`);
  push(`Read:  ${cfg.readAtUtc} at block ${cfg.block} via ${cfg.rpc.host}`);
  push(`Artifact: ${ARTIFACT_BIN_PATH} (${(artifact.bytecode.length - 2) / 2} bytes creation code)`);
  push();
  push('Step 0 — deploy (any funded EOA; owner and operator are constructor arguments, so the deployer owns nothing)');
  push('  FlashLiquidator(owner, operator, vault, pool, router, oracle, minProfitBps)');
  push(`    owner                     ${c.owner}   (cold owner, immutable, receives all profit)`);
  push(`    operator                  ${c.operator}   (hot keeper)`);
  push(`    vault  (Balancer V2)      ${c.vault.address}`);
  push(`    pool   (Aave V3)          ${c.pool.address}`);
  push(`    router (SwapRouter02)     ${c.router.address}`);
  push(`    oracle (Aave oracle)      ${c.oracle.address}`);
  push(`    minProfitBps              ${c.minProfitBps}   (current config/live value; owner target 1 bps)`);
  push(`  encoded initcode: ${deployData.length / 2 - 1} bytes (artifact bytecode + ABI-encoded constructor arguments)`);
  push('  The constructor deploys UniversalCallbacks (same file, delegatecall module) and seeds swapTargetAllowed[router] = true.');
  push('  Ownership needs no later call: owner is immutable and is the cold owner above.');
  push();
  push(`Step 1 — owner setup from the cold owner ${c.owner}, in this order (each call is owner-only):`);
  push('  1. configureUniversal(morpho, poolManager, v3Factory, weth, swapFee, providers)   — once; a second call reverts AlreadyConfigured');
  push(`       morpho        ${u.morpho.address}${(u.candidateFields ?? []).includes('morpho') ? '   [CANDIDATE — confirmed with --accept-candidates]' : ''}`);
  push(`       poolManager   ${u.poolManager.address}${(u.candidateFields ?? []).includes('poolManager') ? '   [CANDIDATE — confirmed with --accept-candidates]' : ''}`);
  push(`       v3Factory     ${u.v3Factory.address}`);
  push(`       weth          ${u.weth.address}`);
  push(`       swapFee       ${u.swapFee}`);
  push(`       providers     [${providers.join(', ')}]   (${providers.length} enabled; disabled ids stay refused with ProviderNotEnabled)`);
  push('       Also seeds swapTargetAllowed[poolManager] = true.');
  push(`  2. setMaxGasPrice(${cfg.limits.maxGasPriceWei})   — 50 gwei`);
  for (const [asset, cap] of Object.entries(cfg.limits.maxLoan)) {
    push(`  3. setMaxLoan(${cap.address}, ${cap.value})   — ${asset}, $${BigInt(cap.usdCap).toLocaleString('en-US')} at oracle price ${cap.oraclePrice8}`);
  }
  push(`  4. setSwapTarget(${c.router.address}, true)   — router; already true from the constructor, confirm it reads back true`);
  push(`     setSwapTarget(${u.poolManager.address}, true)   — PoolManager; already true from configureUniversal, confirm`);
  for (const pool of cfg.swapPools) {
    push(`  5. setAllowedPool(${pool.address}, true)   — ${pool.label}`);
  }
  push('  6. setAllowedV4Pool(v4KeyHash(leg), true)   — no V4 pool key is in the config: V4 legs stay refused with V4PoolNotAllowed');
  push('       until a confirmed V4 pool key is allowlisted with the hash v4KeyHash(leg) returns for that leg');
  const allowedPaths = spec.swapPaths.filter((path) => path.allowed);
  const refusedPaths = spec.swapPaths.filter((path) => !path.allowed);
  push(`  7. setPathAllowed(path, true) for each of the ${allowedPaths.length} built paths (spec swapPaths, allowed: true):`);
  for (const path of allowedPaths) {
    push(`       - ${path.label}   keccak256 ${path.hash}`);
  }
  for (const path of refusedPaths) {
    push(`       NOT in the 16: ${path.label}   keccak256 ${path.hash}   (recorded allowed: false on v4; do not allow unless the owner decides to)`);
  }
  if (cfg.chainId === 8453) {
    push('       The bytes above are the Base paths; on Base they are used as they are.');
  } else {
    push(`       The bytes in the spec are the Base paths. On chain ${cfg.chainId} the same labels resolve to chain-${cfg.chainId} words from the Aave`);
    push(`       reserve list and the V3 factory: run \`CHAIN_ID=${cfg.chainId} npm run allow:paths -- --dry-run\` to read, verify and price them,`);
    push('       then the owner sends them.');
  }
  push(`  8. setOperator(${c.operator})   — already the constructor value; confirm it reads back`);
  push('  Optional owner control (defaults need no call): coinbaseBribeBps = 0 (off, max 2000 = 20% of WETH');
  push('  liquidation profit); liquidateBatch accepts up to 16 routes. Profit pays only the immutable owner.');
  push();
  push('Step 2 — verify the source on the explorer for this chain (Etherscan V2, chain ' + cfg.chainId + '):');
  push('  standard-json with solc 0.8.26, optimizer 200 runs, file contracts/FlashLiquidator.sol (holds both');
  push('  FlashLiquidator and the constructor-deployed UniversalCallbacks), and the ABI-encoded constructor arguments above.');
  push('  Foundry: `forge verify-contract --chain ' + cfg.chainId + ' <address> contracts/FlashLiquidator.sol:FlashLiquidator --constructor-args <encoded>`');
  push('  Read the code back and compare its keccak256 with the compiled artifact before recording the address.');
  push();
  push('Step 3 — record and re-run readiness:');
  push(`  Put the deployed address in src/chains.ts chain ${cfg.chainId} (flashLiquidator), then run:`);
  push(`    CHAIN_ID=${cfg.chainId} npm run ready        (compile, check:config, keys:check, preflight)`);
  push('  Read back from the chain: configureUniversal ran, every cap is set, every path and pool is allowed,');
  push('  operator() is the hot keeper, owner() is the cold owner, paused() is false.');
  push();
  push(`${PLAN_MARKER}: stop here. To deploy, follow docs/UNIVERSAL-DEPLOY-PLAN.md; no script in this run sends anything.`);
  return lines.join('\n') + '\n';
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function main(): void {
  const chainArg = (argument('--chain') ?? 'ethereum').toLowerCase();
  const fileEntry = Object.entries(CHAIN_FILES).find(([file, id]) => file.replace(/\.json$/, '') === chainArg || String(id) === chainArg);
  if (fileEntry === undefined) {
    console.error(`deploy:universal: unknown chain ${JSON.stringify(chainArg)}; known: ${Object.keys(CHAIN_FILES).map((file) => file.replace(/\.json$/, '')).join(', ')}`);
    process.exitCode = 1;
    return;
  }
  const [file] = fileEntry;
  const { spec } = readSpec('.');
  let cfg: ChainConfig | null = null;
  if (existsSync(join(CONFIG_DIR, file))) {
    try {
      cfg = JSON.parse(readFileSync(join(CONFIG_DIR, file), 'utf8')) as ChainConfig;
    } catch (error) {
      console.error(`deploy:universal: ${CONFIG_DIR}/${file} is not valid JSON: ${(error as Error).message}`);
      process.exitCode = 1;
      return;
    }
  }
  const artifact = readArtifact('.') ?? null;
  const refusals = planRefusals(file, cfg, artifact, spec, { acceptCandidates: process.argv.includes('--accept-candidates') });
  if (refusals.length > 0) {
    console.error(`\ndeploy:universal refused (${refusals.length} problem${refusals.length === 1 ? '' : 's'}):`);
    for (const refusal of refusals) console.error(`- ${refusal}`);
    process.exitCode = 1;
    return;
  }
  // `planRefusals` returned empty, so cfg and artifact are not null.
  process.stdout.write(formatPlan(cfg as ChainConfig, spec, artifact as Artifact));
}

if (process.argv[1]?.endsWith('deploy-universal.ts')) main();

