#!/usr/bin/env node
// PURPOSE: Operator script that runs test fork for aave-keeper-base.
/**
 * Runs the live fork suites.
 *
 *   FORK_RPC_URL=https://base.drpc.org npm run test:fork
 *   MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run test:fork
 *
 * Two suites, one command:
 *
 *   1. Base: `contracts/test/*.fork.t.sol` through forge, against FORK_RPC_URL;
 *   2. Mainnet: `npm run fork:mainnet`, the full liquidation rehearsal against
 *      the deployed contract, against MAINNET_FORK_RPC_URL.
 *
 * A suite whose URL is not set prints SKIPPED and is not counted as a pass:
 * "no network" is not a passing integration test. When both URLs are set, both
 * run, and either failing fails this command.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const baseRpc = process.env.FORK_RPC_URL?.trim() ?? '';
const mainnetRpc = process.env.MAINNET_FORK_RPC_URL?.trim() ?? '';

if (baseRpc === '' && mainnetRpc === '') {
  console.log('SKIPPED: neither FORK_RPC_URL nor MAINNET_FORK_RPC_URL is set, so no fork suite ran.');
  console.log('Base:    FORK_RPC_URL=https://base.drpc.org npm run test:fork');
  console.log('Mainnet: MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run test:fork');
  process.exit(0);
}

const foundryBin = join(homedir(), '.foundry', 'bin');
const env = { ...process.env, PATH: `${foundryBin}:${process.env.PATH ?? ''}` };
const statuses = [];

if (baseRpc === '') {
  console.log('SKIPPED: FORK_RPC_URL is not set, so the live-Base fork suite did not run.');
} else {
  const forge = [join(foundryBin, 'forge'), 'forge'].find((candidate) => candidate === 'forge' || existsSync(candidate));
  if (forge === undefined) {
    console.error('forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup');
    process.exit(1);
  }
  console.log(`--- Base fork suite (${baseRpc}) ---`);
  const result = spawnSync(forge, ['test', '--match-path', 'contracts/test/*.fork.t.sol', '--fork-url', baseRpc, '-vv'], {
    stdio: 'inherit',
    env,
  });
  statuses.push({ name: 'Base fork suite', status: result.status ?? 1 });
}

if (mainnetRpc === '') {
  console.log('SKIPPED: MAINNET_FORK_RPC_URL is not set, so the mainnet fork rehearsal did not run.');
} else {
  console.log(`--- mainnet fork rehearsal (${mainnetRpc}) ---`);
  const result = spawnSync('npm', ['run', 'fork:mainnet'], { stdio: 'inherit', env });
  statuses.push({ name: 'mainnet fork rehearsal', status: result.status ?? 1 });
}

const failed = statuses.filter((entry) => entry.status !== 0);
for (const entry of statuses) console.log(`${entry.status === 0 ? 'PASS' : 'FAIL'} ${entry.name}`);
process.exit(failed.length > 0 ? 1 : 0);
