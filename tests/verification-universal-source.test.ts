import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters } from 'viem';
import { flashLiquidatorAbi } from '../src/abi.js';

const require = createRequire(import.meta.url);
const solc = require('solc') as { compile(input: string): string };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const MAINNET_ARGS: readonly [`0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, bigint] = [
  '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
  '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
  '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  1n,
];
const MAINNET_ARGS_HEX = encodeAbiParameters(
  [{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }],
  MAINNET_ARGS,
).slice(2);

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function compileSolidity(sourcePath: string, contractName: string): { creationBytes: number; runtimeBytes: number } {
  const source = read(sourcePath);
  const input = {
    language: 'Solidity',
    sources: { [sourcePath]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'cancun',
      outputSelection: { '*': { '*': ['evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input))) as {
    errors?: Array<{ severity: string; formattedMessage?: string; message?: string }>;
    contracts?: Record<string, Record<string, { evm: { bytecode: { object: string }; deployedBytecode: { object: string } } }>>;
  };
  const errors = (output.errors ?? []).filter((entry) => entry.severity === 'error');
  assert.equal(errors.length, 0, `solc errors: ${errors.map((entry) => entry.formattedMessage ?? entry.message).join('\n')}`);
  const compiled = output.contracts?.[sourcePath]?.[contractName];
  assert.ok(compiled !== undefined, `solc output must contain ${sourcePath}:${contractName}`);
  return {
    creationBytes: compiled.evm.bytecode.object.length / 2,
    runtimeBytes: compiled.evm.deployedBytecode.object.length / 2,
  };
}

test('universal verification pack: keyless checker passes and proves the artifact and mainnet args', () => {
  const run = spawnSync(process.execPath, ['docs/verification/check-universal-source.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  assert.equal(run.status, 0, `check-universal-source.mjs must exit 0:\n${output}`);
  assert.match(output, /SOURCE INPUT READY \(NOT DEPLOYED\)/);
  assert.match(output, /creation bytes\s+: 48674 \(equals contracts\/build\/contracts_FlashLiquidator_sol_FlashLiquidator\.bin\)/);
  assert.match(output, /runtime bytes\s+: 22591/);
  assert.match(output, /optimizer enabled 200 runs, evmVersion cancun, 0 errors, 1 allowed transient-storage warning\(s\)/);
  assert.match(output, /minProfitBps = .*1/);
  const typedNames: string[] = flashLiquidatorAbi
    .filter((item) => item.type === 'function')
    .map((item) => item.name as string);
  for (const name of ['liquidate', 'liquidateRoute', 'execute', 'configureUniversal']) {
    assert.ok(typedNames.includes(name), `the typed keeper ABI must keep ${name}`);
  }
  assert.ok(output.includes('args hex length : 448 chars (224 bytes), initcode 48898 bytes'));
  assert.ok(output.includes(MAINNET_ARGS_HEX), 'checker output must carry the current mainnet args hex');
});

test('ETHERSCAN.md universal-build section holds the new standard input, minProfitBps 1 args and exact verify step', () => {
  const standard = JSON.parse(read('docs/verification/flash-liquidator-universal.standard-input.json')) as {
    language: string;
    sources: Record<string, { content: string }>;
    settings: { optimizer: { enabled: boolean; runs: number }; evmVersion: string };
  };
  assert.equal(standard.language, 'Solidity');
  assert.deepEqual(Object.keys(standard.sources), ['contracts/FlashLiquidator.sol']);
  assert.equal(standard.sources['contracts/FlashLiquidator.sol']?.content, read('contracts/FlashLiquidator.sol'));
  assert.deepEqual(standard.settings.optimizer, { enabled: true, runs: 200 });
  assert.equal(standard.settings.evmVersion, 'cancun');

  const doc = read('docs/verification/ETHERSCAN.md');
  const heading = '## Universal build for the next deploy';
  const start = doc.indexOf(heading);
  assert.ok(start >= 0, `ETHERSCAN.md must have the section "${heading}"`);
  const next = doc.indexOf('\n## ', start + heading.length);
  const section = doc.slice(start, next < 0 ? undefined : next);
  assert.ok(section.includes('[flash-liquidator-universal.standard-input.json](flash-liquidator-universal.standard-input.json)'));
  assert.ok(section.includes('[check-universal-source.mjs](check-universal-source.mjs)'));
  assert.match(section, /\| 7 \| `uint256` \| `minProfitBps` \| `1` \|/);
  assert.ok(section.includes('`v0.8.26+commit.8a97fa7a`'));
  assert.ok(section.includes('optimizer enabled, `200` runs'));
  assert.ok(section.includes('`cancun`'));
  assert.ok(section.includes(MAINNET_ARGS_HEX), 'the universal section must carry the current 448-char args hex');
  assert.ok(section.includes('contractaddress=$FLASH_LIQUIDATOR'), 'the verify command must use the post-deploy address variable');
  assert.ok(section.includes("sourceCode@docs/verification/flash-liquidator-universal.standard-input.json"));
  assert.ok(section.includes('constructorArguments=') && section.includes('constructorArguements='));
  assert.ok(section.includes('forge verify-contract --chain 1'));
  assert.equal(section.includes('0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'), false, 'the new-build section must not carry the live legacy address');
  assert.match(section, /Nothing (was|has been) submitted/);

  const plan = read('docs/UNIVERSAL-DEPLOY-PLAN.md');
  assert.ok(plan.includes('[docs/verification/ETHERSCAN.md](verification/ETHERSCAN.md)'));
  assert.ok(plan.includes('Universal build for the next deploy'));
  assert.ok(plan.includes('docs/verification/flash-liquidator-universal.standard-input.json'));
});

test('UNIVERSAL-CONTRACT.md lists all contract test files and matches the UniversalExecutor sizes', () => {
  const doc = read('docs/UNIVERSAL-CONTRACT.md');
  const files = readdirSync(join(ROOT, 'contracts', 'test')).filter((name) => name.endsWith('.t.sol')).sort();
  assert.equal(files.length, 17, 'contracts/test must have 17 .t.sol files');
  assert.ok(doc.includes('| 17 test files |'), 'UNIVERSAL-CONTRACT.md inventory must state 17 test files');
  const listRow = doc.split('\n').find((line) => line.includes('| 17 test files |')) ?? '';
  for (const file of files) {
    assert.ok(listRow.includes(file), `UNIVERSAL-CONTRACT.md test inventory must list ${file}`);
  }

  const executorSource = read('contracts/UniversalExecutor.sol');
  const executorFileBytes = Buffer.byteLength(executorSource);
  const executor = compileSolidity('contracts/UniversalExecutor.sol', 'UniversalExecutor');
  assert.equal(executorFileBytes, 28454, 'UniversalExecutor.sol file size changed; update the doc and this guard');
  assert.equal(executor.creationBytes, 20202, 'UniversalExecutor creation size changed; update the doc and this guard');
  assert.equal(executor.runtimeBytes, 19491, 'UniversalExecutor runtime size changed; update the doc and this guard');
  assert.ok(
    doc.includes(`28,454 bytes; \`UniversalExecutor\` runtime 19,491 B, creation 20,202 B (EIP-170 margin 5,085 B)`),
    'UNIVERSAL-CONTRACT.md must state the current UniversalExecutor file, runtime, creation and margin sizes',
  );
  assert.equal(doc.includes('28,322 bytes'), false, 'UNIVERSAL-CONTRACT.md must not keep the stale UniversalExecutor size');
  assert.equal(doc.includes('19,509 B'), false, 'UNIVERSAL-CONTRACT.md must not keep the stale UniversalExecutor runtime size');
});

test('docs-site contract page and built dist state the current FlashLiquidator and UniversalCallbacks sizes', () => {
  const content = read('docs-site/content/keeper/contract.md');
  assert.ok(content.includes('Size is 22,591 B against the 24,576 B EIP-170 limit'), 'docs-site contract page must state runtime 22,591 B');
  assert.ok(content.includes('It is 24,403 B, leaving 173 B of margin.'), 'docs-site contract page must state UniversalCallbacks 24,403 B / 173 B margin');
  assert.equal(content.includes('22,681'), false, 'docs-site contract page must not keep the stale 22,681 B runtime');
  assert.equal(content.includes('24,220'), false, 'docs-site contract page must not keep the stale 24,220 B runtime');
  const dist = read('docs-site/dist/keeper/contract/index.html');
  assert.ok(dist.includes('22,591 B'), 'docs-site dist contract page must be rebuilt with 22,591 B');
  assert.ok(dist.includes('24,403 B'), 'docs-site dist contract page must be rebuilt with 24,403 B');
});

test('MAINNET-DEPLOY.md records the current universal deploy gas and labels the legacy 7,678-byte estimate', () => {
  const doc = read('docs/MAINNET-DEPLOY.md');
  assert.ok(
    doc.includes('| Deploy gas (current universal bytecode, measured 2026-12-27) | 10,503,750 |'),
    'MAINNET-DEPLOY.md must record the current universal deploy gas 10,503,750',
  );
  assert.ok(
    doc.includes('| Deploy gas (legacy 7,678-byte build, measured 2026-12-13) | 1,176,570 |'),
    'MAINNET-DEPLOY.md must label the 1,176,570 gas as the legacy 7,678-byte build',
  );
  assert.equal(
    doc.includes('| Deploy gas (measured) | 1,176,570 |'),
    false,
    'MAINNET-DEPLOY.md must not present the legacy 1,176,570 gas as the current deploy gas',
  );
  assert.ok(doc.includes('measured deploy gas 10,503,750'), 'the 2026-12-28 attempt record must use the current universal gas');
  assert.ok(doc.includes('## Deploy attempt, 2026-12-28 17:22 PST'), 'MAINNET-DEPLOY.md must record the held 2026-12-28 evening attempt');
  assert.ok(doc.includes('held before send'), 'the held attempt heading must say it was held before send');
  const held = doc.slice(doc.indexOf('## Deploy attempt, 2026-12-28 17:22 PST'));
  assert.ok(held.includes('DEPLOY_MAX_USD=2.10 npm run deploy:contract -- --confirm'), 'the held deploy command must stay ready in the record');
  assert.ok(held.includes('No transaction was built, signed or sent'), 'the held attempt must state that nothing was sent');
});

test('docs-site has the contract page source and a matching build check wiring', () => {
  assert.ok(existsSync(join(ROOT, 'docs-site/dist/keeper/contract/index.html')));
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['docs:site'], 'node scripts/docs-site-build.mjs');
  assert.equal(pkg.scripts['check:site'], 'node scripts/docs-site-check.mjs');
});
