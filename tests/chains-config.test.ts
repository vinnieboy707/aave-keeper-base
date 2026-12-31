// PURPOSE: Test file that checks chains config.test for aave-keeper-base.
/**
 * The per-chain universal contract settings, proved both ways.
 *
 * The first test asserts the real three files pass every rule. Each case after it
 * doctors exactly one field of a real config and asserts the rule that exists for
 * it fails: a chain id, an address from another chain, a lost role, an enabled
 * provider with no code, a candidate switched on, a cap that does not match the
 * oracle formula, a bad fee tier, an unchecksummed address, a missing source.
 *
 * The gate is offline: it compares the files with `src/chains.ts` and the spec,
 * not with a live RPC. The values themselves were read on chain; each value's
 * `source` carries the block, the RPC and the time.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, describe, it } from 'node:test';
import {
  CHAIN_FILES,
  CONFIG_DIR,
  COLD_OWNER,
  HOT_OPERATOR,
  checkChainConfigs,
  maxLoanValue,
  validateChainConfig,
  type ChainConfig,
} from '../scripts/chains-config-check.js';
import { readSpec } from '../src/spec.js';

const { spec } = readSpec('.');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TSX_LOADER = pathToFileURL(join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
const GATE = join(ROOT, 'scripts', 'chains-config-check.ts');
const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function load(file: string): ChainConfig {
  return JSON.parse(readFileSync(join(CONFIG_DIR, file), 'utf8')) as ChainConfig;
}

function problems(file: string, cfg: ChainConfig): string[] {
  return validateChainConfig(file, cfg, spec);
}

describe('config/chains files', () => {
  it('passes the gate on this tree', () => {
    assert.deepEqual(checkChainConfigs('.'), []);
  });

  it('has one checked file for each of the three EVM chains, and no other', () => {
    assert.deepEqual(Object.keys(CHAIN_FILES).sort(), ['arbitrum.json', 'base.json', 'ethereum.json']);
    assert.deepEqual(load('ethereum.json').chainId, 1);
    assert.deepEqual(load('base.json').chainId, 8453);
    assert.deepEqual(load('arbitrum.json').chainId, 42161);
  });

  it('names the Aave V3 Pool, the wrapped native token, the swap router and fee, and the caps for each chain', () => {
    const eth = load('ethereum.json');
    assert.equal(eth.constructor.pool.address, '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2');
    assert.equal(eth.constructor.vault.address, '0xBA12222222228d8Ba445958a75a0704d566BF2C8');
    assert.equal(eth.constructor.router.address, '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45');
    assert.equal(eth.constructor.oracle.address, '0x54586bE62E3c3580375aE3723C145253060Ca0C2');
    assert.equal(eth.configureUniversal.weth.address, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2');
    assert.equal(eth.configureUniversal.swapFee, 500);
    assert.equal(eth.configureUniversal.providers.length, 17);
    assert.equal(eth.configureUniversal.providers.includes(9), false, 'Equalizer has no mainnet deployment');
    assert.equal(eth.limits.maxGasPriceWei, '50000000000');
    assert.equal(eth.limits.maxLoan.WETH!.value, '3359366181663773132595');
    assert.equal(eth.limits.maxLoan.USDC!.value, '5000700098013');

    const base = load('base.json');
    assert.equal(base.constructor.pool.address, '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5');
    assert.deepEqual(base.configureUniversal.providers, [1, 2, 3, 4, 5, 6, 8, 12, 13, 14]);
    assert.equal(base.limits.maxLoan.WETH!.value, '3348593849993210660336');
    assert.equal(base.limits.maxLoan.USDC!.value, '5000793976059');

    const arb = load('arbitrum.json');
    assert.equal(arb.constructor.pool.address, '0x794a61358D6845594F94dc1DB02A252b5b4814aD');
    assert.equal(arb.constructor.router.address, '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45');
    assert.deepEqual(arb.configureUniversal.providers, [1, 2, 4, 12, 13]);
    assert.deepEqual(arb.configureUniversal.candidateFields, ['morpho', 'poolManager']);
    assert.equal(arb.limits.maxLoan.WETH!.value, '3348513020141723623516');
    assert.equal(arb.limits.maxLoan.USDC!.value, '5000555761767');
  });

  it('carries the cold owner and the hot operator in every file, never the same key', () => {
    for (const file of Object.keys(CHAIN_FILES)) {
      const cfg = load(file);
      assert.equal(cfg.constructor.owner, COLD_OWNER);
      assert.equal(cfg.constructor.operator, HOT_OPERATOR);
      assert.notEqual(cfg.constructor.owner, cfg.constructor.operator);
      assert.equal(cfg.constructor.minProfitBps, 1, `${file} minProfitBps must be the live 1 bps`);
    }
  });

  it('gives every non-zero value a source string with a read time or a stated setting', () => {
    for (const file of Object.keys(CHAIN_FILES)) {
      const cfg = load(file);
      assert.match(cfg.readAtUtc, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert.ok(cfg.block > 0);
      assert.match(cfg.rpc.url, /^https:\/\//);
      for (const note of cfg.notes) assert.ok(note.trim().length > 0);
    }
  });
});

describe('the chain config gate refuses a bad input', () => {
  it('refuses a chain id that does not match the file name', () => {
    const cfg = load('base.json');
    cfg.chainId = 1;
    assert.ok(problems('base.json', cfg).some((line) => line.includes('chainId is 1, expected 8453')));
  });

  it("refuses another chain's pool address", () => {
    const cfg = load('ethereum.json');
    cfg.constructor.pool.address = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
    assert.ok(problems('ethereum.json', cfg).some((line) => line.includes('constructor.pool') && line.includes('Aave V3 Pool')));
  });

  it('refuses another chain wrapped native token and swap router', () => {
    const cfg = load('arbitrum.json');
    cfg.configureUniversal.weth.address = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
    cfg.constructor.router.address = '0x2626664c2603336E57B271c5C0b26F421741e481';
    const lines = problems('arbitrum.json', cfg).join('\n');
    assert.match(lines, /configureUniversal\.weth .* is not the chain's WETH/);
    assert.match(lines, /constructor\.router .* is not the chain's SwapRouter02/);
  });

  it('refuses an owner that is not the cold owner, the operator as owner, and an owner equal to the operator', () => {
    const cfg = load('ethereum.json');
    cfg.constructor.owner = cfg.constructor.operator;
    const lines = problems('ethereum.json', cfg).join('\n');
    assert.match(lines, /constructor\.owner is 0x7e0E.* expected the cold owner/);
    assert.match(lines, /constructor\.owner .* is not the spec owner/);
    assert.match(lines, /constructor\.owner equals constructor\.operator/);
  });

  it('refuses an operator that is not the hot keeper', () => {
    const cfg = load('base.json');
    cfg.constructor.operator = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0';
    const lines = problems('base.json', cfg).join('\n');
    assert.match(lines, /constructor\.operator is 0xB2B33E94.* expected the operator/);
    assert.match(lines, /constructor\.operator .* is not the spec operator/);
  });

  it('refuses a profit floor other than the 1 bps current deploy value', () => {
    const cfg = load('ethereum.json');
    cfg.constructor.minProfitBps = 500;
    assert.ok(problems('ethereum.json', cfg).some((line) => line.includes('expected the 1 bps current deploy value (owner target 1 bps)')));
  });

  it('refuses a swap fee the contract would reject as a dynamic fee, and a fee that is not the built tier', () => {
    const cfg = load('base.json');
    cfg.configureUniversal.swapFee = 250;
    const lines = problems('base.json', cfg).join('\n');
    assert.match(lines, /swapFee 250 is not one of 100, 500, 3000, 10000/);
    assert.match(lines, /swapFee is 250, expected 500/);
    const cfg2 = load('base.json');
    cfg2.configureUniversal.swapFee = 3000;
    assert.match(problems('base.json', cfg2).join('\n'), /swapFee is 3000, expected 500/);
  });

  it('refuses an empty provider list, an id outside 1 to 18, and a duplicate id', () => {
    const empty = load('ethereum.json');
    empty.configureUniversal.providers = [];
    assert.match(problems('ethereum.json', empty).join('\n'), /providers is empty/);

    const out = load('ethereum.json');
    out.configureUniversal.providers = [...out.configureUniversal.providers, 19];
    assert.match(problems('ethereum.json', out).join('\n'), /names id 19, outside 1 to 18/);

    const dup = load('ethereum.json');
    dup.configureUniversal.providers = [...dup.configureUniversal.providers, 2];
    const lines = problems('ethereum.json', dup).join('\n');
    assert.match(lines, /names id 2 twice/);
    assert.match(lines, /does not match the evidence rows marked enabled/);
  });

  it('refuses an enabled provider with no code on that chain', () => {
    const cfg = load('ethereum.json');
    cfg.configureUniversal.providers = [...cfg.configureUniversal.providers, 9].sort((a, b) => a - b);
    const row = cfg.configureUniversal.providerEvidence[8]!;
    row.enabled = true;
    const lines = problems('ethereum.json', cfg).join('\n');
    assert.match(lines, /provider id 9 is enabled with no address on this chain/);
    assert.match(lines, /provider id 9 is enabled but its code read is null/);
  });

  it('refuses a candidate provider that was switched on', () => {
    const cfg = load('arbitrum.json');
    cfg.configureUniversal.providers = [1, 2, 4, 12, 13, 14];
    const row = cfg.configureUniversal.providerEvidence[13]!;
    row.enabled = true;
    row.address = '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32';
    row.codeBytes = 24009;
    const lines = problems('arbitrum.json', cfg).join('\n');
    assert.match(lines, /provider id 14 is enabled but is only a candidate; confirm it first/);
  });

  it('refuses a provider list that disagrees with the evidence rows', () => {
    const cfg = load('base.json');
    cfg.configureUniversal.providers = cfg.configureUniversal.providers.filter((id) => id !== 14);
    const lines = problems('base.json', cfg).join('\n');
    assert.match(lines, /does not match the evidence rows marked enabled/);
  });

  it('refuses a gas cap of zero or a missing cap', () => {
    const zero = load('ethereum.json');
    zero.limits.maxGasPriceWei = '0';
    const lines = problems('ethereum.json', zero).join('\n');
    assert.match(lines, /maxGasPriceWei "0" is not a positive integer string/);
    assert.match(lines, /maxGasPriceWei is 0, expected 50000000000/);

    const raised = load('ethereum.json');
    raised.limits.maxGasPriceWei = '250000000000';
    assert.ok(problems('ethereum.json', raised).some((line) => line.includes('expected 50000000000 (50 gwei)')));
  });

  it('refuses a maxLoan value that is zero, missing, or not the oracle-priced USD cap', () => {
    const zero = load('ethereum.json');
    zero.limits.maxLoan.USDC!.value = '0';
    assert.match(problems('ethereum.json', zero).join('\n'), /maxLoan\.USDC\.value "0" is not a positive integer string/);

    const missing = load('ethereum.json');
    delete (missing.limits.maxLoan as Record<string, unknown>).WETH;
    assert.ok(problems('ethereum.json', missing).some((line) => line.includes('maxLoan.WETH is missing')));

    const wrong = load('ethereum.json');
    wrong.limits.maxLoan.WETH!.value = '3359366181663773132596';
    assert.match(problems('ethereum.json', wrong).join('\n'), /maxLoan\.WETH\.value .* is not floor\(usdCap \* 10\^decimals \* 10\^8 \/ oraclePrice8\)/);

    // The formula itself: $5,000,000 of USDC at 6 decimals and $0.99986 is 5,000,700,098,013 units.
    assert.equal(maxLoanValue('5000000', 6, '99986000'), 5_000_700_098_013n);
    // $5,000,000 of WETH at 18 decimals and $1,488.376 is 3,359.366181663773132595 WETH.
    assert.equal(maxLoanValue('5000000', 18, '148837600000'), 3_359_366_181_663_773_132_595n);
  });

  it('refuses a pool entry that was not read existing, or at an unsupported fee', () => {
    const cfg = load('base.json');
    cfg.swapPools[0]!.exists = false;
    cfg.swapPools[0]!.fee = 250;
    const lines = problems('base.json', cfg).join('\n');
    assert.match(lines, /not marked as read existing on chain/);
    assert.match(lines, /fee 250 is not one of 100, 500, 3000, 10000/);
  });

  it('refuses an unchecksummed or malformed address anywhere in the file', () => {
    const cfg = load('ethereum.json');
    cfg.constructor.vault.address = String(cfg.constructor.vault.address).toLowerCase();
    assert.match(problems('ethereum.json', cfg).join('\n'), /ethereum\.constructor\.vault\.address .* is not EIP-55 checksummed/);

    const bad = load('ethereum.json');
    bad.configureUniversal.morpho.address = '0x1234';
    assert.ok(problems('ethereum.json', bad).some((line) => line.includes('morpho.address') || line.includes('configureUniversal.morpho has no address')));
  });

  it('refuses an empty source string', () => {
    const cfg = load('base.json');
    cfg.limits.maxGasPriceSource = '   ';
    cfg.constructor.pool.source = '';
    const lines = problems('base.json', cfg).join('\n');
    assert.match(lines, /limits\.maxGasPriceSource is empty/);
    assert.match(lines, /constructor\.pool\.source is empty/);
  });

  it('refuses an empty note list and a wrong schema', () => {
    const cfg = load('arbitrum.json');
    cfg.notes = [];
    cfg.schema = 'chain-config/0';
    const lines = problems('arbitrum.json', cfg).join('\n');
    assert.match(lines, /notes must be a non-empty list/);
    assert.match(lines, /schema is "chain-config\/0"/);
  });

  it('CLI main() exits 1 and names the shared-floor problem, and exits 0 on the clean tree', () => {
    const root = mkdtempSync(join(tmpdir(), 'chains-config-cli-'));
    roots.push(root);
    mkdirSync(join(root, 'src'), { recursive: true });
    cpSync(join(ROOT, CONFIG_DIR), join(root, CONFIG_DIR), { recursive: true });
    cpSync(join(ROOT, 'spec'), join(root, 'spec'), { recursive: true });
    const clean = readFileSync(join(ROOT, 'src', 'chains.ts'), 'utf8');
    const run = (source: string) => {
      writeFileSync(join(root, 'src', 'chains.ts'), source);
      return spawnSync(process.execPath, ['--import', TSX_LOADER, GATE], { cwd: root, encoding: 'utf8' });
    };
    const ok = run(clean);
    assert.equal(ok.status, 0, `clean fixture must pass; stderr: ${ok.stderr}`);
    assert.match(ok.stdout, /chain configs OK: 3 chains/);
    const bad = run(
      clean.replace(
        'Per-chain Base deploy gas floor',
        'Shared 0.005 ETH deploy gas floor approved by the owner on 2026-12-13',
      ),
    );
    assert.equal(bad.status, 1, 'a shared-floor fixture must make the CLI exit 1');
    assert.match(bad.stderr, /src\/chains\.ts: base deploy floor is reported as shared; each chain has its own floor value/);
    assert.match(bad.stderr, /2 chain config problem\(s\):/);
  });

  it('refuses a missing file and a stray file in the directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'chains-config-'));
    roots.push(root);
    mkdirSync(join(root, CONFIG_DIR), { recursive: true });
    for (const file of ['ethereum.json', 'base.json']) {
      writeFileSync(join(root, CONFIG_DIR, file), readFileSync(join(CONFIG_DIR, file)));
    }
    writeFileSync(join(root, CONFIG_DIR, 'solana.json'), '{}');
    const lines = checkChainConfigs(root, spec).join('\n');
    assert.match(lines, /config\/chains\/arbitrum\.json is missing/);
    assert.match(lines, /config\/chains\/solana\.json has no chain entry/);
  });
});
