/**
 * The prepare-only deploy plan for the universal contract.
 *
 * The first block runs the real script against the real configs and artifact and
 * checks the plan's order and content. The second block proves each guard refuses
 * when its input is missing or wrong: no config file, no artifact, an artifact
 * with a missing function or a wrong constructor, empty bytecode, an empty spec
 * path list, candidate addresses not accepted, zero caps, an empty provider list.
 *
 * Nothing here signs, sends or calls an RPC; the script's own source is checked
 * for the symbols that would be needed to do any of those.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { encodeDeployData } from 'viem';
import {
  ARTIFACT_ABI_PATH,
  ARTIFACT_BIN_PATH,
  constructorArgs,
  formatPlan,
  planRefusals,
  readArtifact,
  type Artifact,
} from '../scripts/deploy-universal.js';
import { CONFIG_DIR, type ChainConfig } from '../scripts/chains-config-check.js';
import { readSpec } from '../src/spec.js';

const { spec } = readSpec('.');
const script = readFileSync('scripts/deploy-universal.ts', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };

function load(file: string): ChainConfig {
  return JSON.parse(readFileSync(`${CONFIG_DIR}/${file}`, 'utf8')) as ChainConfig;
}

function realArtifact(): Artifact {
  const artifact = readArtifact('.');
  assert.ok(artifact, 'the artifact is missing; run npm run compile:contract');
  return artifact;
}

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/deploy-universal.ts', ...args], {
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('deploy:universal plan (prepare only)', () => {
  it('is wired as an npm script and reads no key, signs nothing and sends nothing', () => {
    assert.equal(pkg.scripts?.['deploy:universal'], 'tsx scripts/deploy-universal.ts');
    for (const banned of [
      'privateKeyToAccount',
      'privateKeyFromEnv',
      'resolveSigner',
      'sendTransaction',
      'writeContract',
      'eth_sendRawTransaction',
      'walletClient',
      'OWNER_KEY',
      'DEPLOY_KEY',
    ]) {
      assert.equal(script.includes(banned), false, `deploy-universal.ts must not name ${banned}`);
    }
    assert.ok(script.includes('PREPARE ONLY'), 'the plan must say it is prepare only');
    assert.equal(script.includes('createPublicClient'), false, 'the plan calls no RPC');
  });

  it('prints the Base plan: constructor, ordered owner calls, 16 built paths, verify and readiness', () => {
    const { status, stdout, stderr } = runCli(['--chain', 'base']);
    assert.equal(status, 0, stderr);
    assert.ok(stdout.startsWith('PREPARE ONLY'), 'the first line must say prepare only');
    assert.match(stdout, /Chain: base \(chain 8453\) — config config\/chains\/base\.json/);
    assert.match(stdout, /Read:  2026-12-21T10:47:58Z at block 73298514 via base\.drpc\.org/);
    assert.match(stdout, /FlashLiquidator\(owner, operator, vault, pool, router, oracle, minProfitBps\)/);
    assert.match(stdout, /owner\s+0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a/);
    assert.match(stdout, /pool\s+\(Aave V3\)\s+0xA238Dd80C259a72e81d7e4664a9801593F98d1c5/);
    assert.match(stdout, /minProfitBps\s+10/);

    const configureAt = stdout.indexOf('1. configureUniversal(');
    const gasAt = stdout.indexOf('2. setMaxGasPrice(50000000000)');
    const wethCapAt = stdout.indexOf('setMaxLoan(0x4200000000000000000000000000000000000006, 3348593849993210660336)');
    const usdcCapAt = stdout.indexOf('setMaxLoan(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, 5000793976059)');
    const targetAt = stdout.indexOf('4. setSwapTarget(0x2626664c2603336E57B271c5C0b26F421741e481, true)');
    const poolAt = stdout.indexOf('5. setAllowedPool(0xd0b53D9277642d899DF5C87A3966A349A798F224, true)');
    const pathsAt = stdout.indexOf('7. setPathAllowed(path, true) for each of the 16 built paths');
    const operatorAt = stdout.indexOf('8. setOperator(0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f)');
    const verifyAt = stdout.indexOf('Step 2 — verify the source on the explorer');
    const readyAt = stdout.indexOf('Step 3 — record and re-run readiness');
    for (const [name, index] of [
      ['configureUniversal', configureAt],
      ['setMaxGasPrice', gasAt],
      ['setMaxLoan WETH', wethCapAt],
      ['setMaxLoan USDC', usdcCapAt],
      ['setSwapTarget', targetAt],
      ['setAllowedPool', poolAt],
      ['setPathAllowed', pathsAt],
      ['setOperator', operatorAt],
      ['verify', verifyAt],
      ['readiness', readyAt],
    ] as const) {
      assert.ok(index > 0, `the plan does not name ${name}:\n${stdout}`);
    }
    assert.ok(configureAt < gasAt && gasAt < wethCapAt && wethCapAt < usdcCapAt, 'cap calls must follow configureUniversal');
    assert.ok(usdcCapAt < targetAt && targetAt < poolAt && poolAt < pathsAt && pathsAt < operatorAt, 'owner calls must be in order');
    assert.ok(operatorAt < verifyAt && verifyAt < readyAt, 'verify then readiness must follow the owner calls');
    assert.match(stdout, /configureUniversal\(morpho, poolManager, v3Factory, weth, swapFee, providers\)/);
    assert.match(stdout, /providers\s+\[1, 2, 3, 4, 5, 6, 8, 12, 13, 14\]/);
    assert.equal((stdout.match(/^       - .*keccak256 0x/gm) ?? []).length, 16, 'exactly the 16 allowed paths are listed to allow');
    assert.match(stdout, /NOT in the 16: weETH → WETH, 0\.05%/);
    assert.match(stdout, /Ownership needs no later call: owner is immutable/);
    assert.match(stdout, /PREPARE ONLY: stop here/);
  });

  it('prints the Ethereum mainnet plan with its own pool, router, oracle and caps', () => {
    const { status, stdout, stderr } = runCli(['--chain', 'ethereum']);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /Chain: ethereum \(chain 1\)/);
    assert.match(stdout, /pool\s+\(Aave V3\)\s+0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2/);
    assert.match(stdout, /router \(SwapRouter02\)\s+0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45/);
    assert.match(stdout, /setMaxLoan\(0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2, 3359366181663773132595\)/);
    assert.match(stdout, /setMaxLoan\(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48, 5000700098013\)/);
    assert.match(stdout, /setAllowedPool\(0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640, true\)/);
    assert.match(stdout, /providers\s+\[1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18\]/);
    assert.equal(stdout.includes('CANDIDATE'), false, 'Ethereum has no candidate fields');
  });

  it('defaults to Ethereum mainnet when no --chain is given', () => {
    const { status, stdout } = runCli([]);
    assert.equal(status, 0);
    assert.match(stdout, /Chain: ethereum \(chain 1\)/);
  });

  it('prints the Arbitrum plan directly now the venue addresses are confirmed', () => {
    const direct = runCli(['--chain', 'arbitrum']);
    assert.equal(direct.status, 0, direct.stderr);
    assert.match(direct.stdout, /morpho\s+0x6c247b1F6182318877311737BaC0844bAa518F5e/);
    assert.match(direct.stdout, /poolManager\s+0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32/);
    assert.equal(direct.stdout.includes('CANDIDATE'), false, 'confirmed venue addresses are not candidates');
    assert.match(direct.stdout, /providers\s+\[1, 2, 3, 4, 12, 13, 14\]/);
    assert.match(direct.stdout, /setMaxLoan\(0x82aF49447D8a07e3bd95BD0d56f35241523fBab1, 3348513020141723623516\)/);

    const accepted = runCli(['--chain', 'arbitrum', '--accept-candidates']);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, /providers\s+\[1, 2, 3, 4, 12, 13, 14\]/);
  });

  it('refuses an unknown chain name and a chain id that is not configured', () => {
    const unknown = runCli(['--chain', 'solana']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /unknown chain "solana"; known: ethereum, base, arbitrum/);
    const other = runCli(['--chain', '10']);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /unknown chain "10"/);
  });

  it('encodes the same deploy data the plan header describes', () => {
    const cfg = load('base.json');
    const artifact = realArtifact();
    const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: constructorArgs(cfg) });
    assert.ok(data.startsWith(artifact.bytecode.slice(0, 200)), 'deploy data must start with the artifact bytecode');
    const plan = formatPlan(cfg, spec, artifact);
    assert.ok(plan.includes(`${data.length / 2 - 1} bytes`), 'the plan states the encoded initcode size');
    assert.equal(artifact.bytecode.length, 2 + 48674 * 2, 'the artifact is the 48,674-byte universal creation code');
  });
});

describe('deploy:universal refuses a missing or wrong guard input', () => {
  it('names the artifact files the plan reads', () => {
    assert.equal(ARTIFACT_ABI_PATH, 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi');
    assert.equal(ARTIFACT_BIN_PATH, 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.bin');
  });

  it('refuses when the chain config file is missing', () => {
    const lines = planRefusals('ethereum.json', null, realArtifact(), spec);
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? '', /config\/chains\/ethereum\.json is missing/);
  });

  it('refuses when the artifact is missing', () => {
    const lines = planRefusals('base.json', load('base.json'), null, spec);
    assert.match(lines.join('\n'), /artifact is missing .*: run npm run compile:contract first/);
  });

  it('refuses an artifact with a missing function the plan names', () => {
    const artifact = realArtifact();
    for (const name of ['setMaxLoan', 'liquidateBatch', 'setCoinbaseBribeBps', 'setAllowedPool', 'setPathAllowed']) {
      const trimmed: Artifact = {
        abi: artifact.abi.filter((entry) => !(entry.type === 'function' && entry.name === name)),
        bytecode: artifact.bytecode,
      };
      const lines = planRefusals('base.json', load('base.json'), trimmed, spec);
      assert.match(lines.join('\n'), new RegExp(`artifact ABI has no ${name} function: a stale artifact`), `missing ${name} must refuse`);
    }
  });

  it('refuses an artifact whose constructor is not the 7-argument universal constructor', () => {
    const artifact = realArtifact();
    const noCtor: Artifact = { abi: artifact.abi.filter((entry) => entry.type !== 'constructor'), bytecode: artifact.bytecode };
    assert.match(planRefusals('base.json', load('base.json'), noCtor, spec).join('\n'), /constructor takes 0 inputs, expected 7/);
    const renamed: Artifact = {
      abi: artifact.abi.map((entry) =>
        entry.type === 'constructor' ? { ...entry, inputs: (entry.inputs ?? []).map((input, index) => ({ ...input, name: index === 0 ? 'owner' : input.name })) } : entry,
      ),
      bytecode: artifact.bytecode,
    };
    assert.match(planRefusals('base.json', load('base.json'), renamed, spec).join('\n'), /expected \(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_\)/);
  });

  it('refuses an empty artifact bytecode', () => {
    const artifact = realArtifact();
    const lines = planRefusals('base.json', load('base.json'), { abi: artifact.abi, bytecode: '0x' }, spec);
    assert.match(lines.join('\n'), /artifact bytecode is empty/);
  });

  it('refuses when the spec has no built paths to list', () => {
    const lines = planRefusals('base.json', load('base.json'), realArtifact(), { ...spec, swapPaths: [] });
    assert.match(lines.join('\n'), /spec swapPaths is empty/);
  });

  it('refuses zero or missing caps, providers, and constructor addresses through the config rules', () => {
    const zeroGas = load('base.json');
    zeroGas.limits.maxGasPriceWei = '0';
    assert.match(planRefusals('base.json', zeroGas, realArtifact(), spec).join('\n'), /maxGasPriceWei "0" is not a positive integer string/);

    const zeroLoan = load('base.json');
    zeroLoan.limits.maxLoan.USDC!.value = '0';
    assert.match(planRefusals('base.json', zeroLoan, realArtifact(), spec).join('\n'), /maxLoan\.USDC\.value "0" is not a positive integer string/);

    const noProviders = load('base.json');
    noProviders.configureUniversal.providers = [];
    assert.match(planRefusals('base.json', noProviders, realArtifact(), spec).join('\n'), /providers is empty/);

    const zeroPool = load('base.json');
    (zeroPool.constructor.pool as { address: string }).address = '0x0000000000000000000000000000000000000000';
    const lines = planRefusals('base.json', zeroPool, realArtifact(), spec).join('\n');
    assert.match(lines, /constructor\.pool .* is not the chain's Aave V3 Pool/);
  });

  it('returns only config problems, not a later artifact complaint, when the config itself is invalid', () => {
    const bad = load('ethereum.json');
    bad.constructor.owner = '0x00000000000000000000000000000000000000ff';
    const lines = planRefusals('ethereum.json', bad, null, spec);
    assert.ok(lines.length > 0);
    assert.equal(lines.some((line) => line.includes('artifact is missing')), false);
    assert.ok(lines.every((line) => line.includes('ethereum.json')));
  });

  it('prints no plan for a chain with candidate addresses unless they are accepted', () => {
    const cfg = load('arbitrum.json');
    const artifact = realArtifact();
    assert.equal(planRefusals('arbitrum.json', cfg, artifact, spec).length, 0, 'confirmed Arbitrum config has no candidates');
    const withCandidate = structuredClone(cfg);
    withCandidate.configureUniversal.candidateFields = ['morpho'];
    const refused = planRefusals('arbitrum.json', withCandidate, artifact, spec);
    assert.equal(refused.length, 1);
    assert.match(refused[0] ?? '', /morpho are candidates/);
    assert.equal(planRefusals('arbitrum.json', withCandidate, artifact, spec, { acceptCandidates: true }).length, 0);
  });
});
