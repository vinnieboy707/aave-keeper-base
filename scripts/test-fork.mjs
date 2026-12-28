#!/usr/bin/env node
/**
 * Runs the live fork suites on every chain.
 *
 *   FORK_RPC_URL=https://base.gateway.tenderly.co \
 *     MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com \
 *     ARBITRUM_FORK_RPC_URL=https://arb1.arbitrum.io/rpc \
 *     npm run test:fork
 *
 * Four suites, one command, each with its own chain URL:
 *
 *   1. Base: `contracts/test/*.fork.t.sol` (Base chain files) through forge,
 *      against FORK_RPC_URL;
 *   2. Mainnet: `UniversalLiquidation.fork.t.sol` and
 *      `LenderConformanceMainnet.fork.t.sol` through forge, against
 *      MAINNET_FORK_RPC_URL, then `npm run fork:mainnet`, the full liquidation
 *      rehearsal against the deployed contract;
 *   3. Arbitrum: `UniversalLiquidationArbitrum.fork.t.sol` through forge,
 *      against ARBITRUM_FORK_RPC_URL;
 *   4. UniversalExecutor: one forge run with FORK_RPC_URL_MAINNET,
 *      FORK_RPC_URL_BASE and FORK_RPC_URL_ARBITRUM, each taken from the same
 *      three URLs.
 *
 * A suite whose URL is not set prints SKIPPED and is not counted as a pass:
 * "no network" is not a passing integration test. When a URL is set and its
 * suite fails, this command exits 1.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const baseRpc = process.env.FORK_RPC_URL?.trim() ?? '';
const mainnetRpc = process.env.MAINNET_FORK_RPC_URL?.trim() ?? '';
const arbitrumRpc = process.env.ARBITRUM_FORK_RPC_URL?.trim() ?? '';

if (baseRpc === '' && mainnetRpc === '' && arbitrumRpc === '') {
  console.log('SKIPPED: neither FORK_RPC_URL nor MAINNET_FORK_RPC_URL is set, and ARBITRUM_FORK_RPC_URL is unset too, so no fork suite ran.');
  console.log('Base:     FORK_RPC_URL=https://base.gateway.tenderly.co npm run test:fork');
  console.log('Mainnet:  MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run test:fork');
  console.log('Arbitrum: ARBITRUM_FORK_RPC_URL=https://arb1.arbitrum.io/rpc npm run test:fork');
  process.exit(0);
}

const foundryBin = join(homedir(), '.foundry', 'bin');
const env = { ...process.env, PATH: `${foundryBin}:${process.env.PATH ?? ''}` };
const forge = [join(foundryBin, 'forge'), 'forge'].find((candidate) => candidate === 'forge' || existsSync(candidate));
const statuses = [];

function runForge(name, args, extraEnv = {}) {
  if (forge === undefined) {
    console.error('forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup');
    process.exit(1);
  }
  console.log(`--- ${name} ---`);
  const result = spawnSync(forge, args, { stdio: 'inherit', env: { ...env, ...extraEnv } });
  statuses.push({ name, status: result.status ?? 1 });
}

if (baseRpc === '') {
  console.log('SKIPPED: FORK_RPC_URL is not set, so the live-Base fork suite did not run.');
} else {
  runForge(
    'Base fork suite',
    [
      'test',
      '--fork-url',
      baseRpc,
      '--match-path',
      'contracts/test/*.fork.t.sol',
      '--no-match-path',
      'contracts/test/{UniversalLiquidation,UniversalLiquidationArbitrum,UniversalExecutor,LenderConformanceMainnet}.fork.t.sol',
    ],
    { FORK_RPC_URL: baseRpc },
  );
}

if (mainnetRpc === '') {
  console.log('SKIPPED: MAINNET_FORK_RPC_URL is not set, so the mainnet fork suites did not run.');
} else {
  runForge(
    'Mainnet liquidateRoute fork suite',
    ['test', '--fork-url', mainnetRpc, '--match-path', 'contracts/test/UniversalLiquidation.fork.t.sol'],
    { FORK_RPC_URL: mainnetRpc },
  );
  runForge(
    'Mainnet lender conformance fork suite',
    ['test', '--fork-url', mainnetRpc, '--match-path', 'contracts/test/LenderConformanceMainnet.fork.t.sol'],
    { FORK_RPC_URL: mainnetRpc },
  );
  console.log('--- mainnet fork rehearsal ---');
  const rehearsal = spawnSync('npm', ['run', 'fork:mainnet'], { stdio: 'inherit', env });
  statuses.push({ name: 'mainnet fork rehearsal', status: rehearsal.status ?? 1 });
}

if (arbitrumRpc === '') {
  console.log('SKIPPED: ARBITRUM_FORK_RPC_URL is not set, so the Arbitrum fork suite did not run.');
} else {
  runForge(
    'Arbitrum liquidateRoute fork suite',
    ['test', '--fork-url', arbitrumRpc, '--match-path', 'contracts/test/UniversalLiquidationArbitrum.fork.t.sol'],
    { FORK_RPC_URL_ARBITRUM: arbitrumRpc },
  );
}

if (baseRpc !== '' || mainnetRpc !== '' || arbitrumRpc !== '') {
  const forkEnv = {};
  if (mainnetRpc !== '') forkEnv.FORK_RPC_URL_MAINNET = mainnetRpc;
  if (baseRpc !== '') forkEnv.FORK_RPC_URL_BASE = baseRpc;
  if (arbitrumRpc !== '') forkEnv.FORK_RPC_URL_ARBITRUM = arbitrumRpc;
  runForge('UniversalExecutor chain fork suites', ['test', '--match-path', 'contracts/test/UniversalExecutor.fork.t.sol'], forkEnv);
}

const failed = statuses.filter((entry) => entry.status !== 0);
for (const entry of statuses) console.log(`${entry.status === 0 ? 'PASS' : 'FAIL'} ${entry.name}`);
process.exit(failed.length > 0 ? 1 : 0);
