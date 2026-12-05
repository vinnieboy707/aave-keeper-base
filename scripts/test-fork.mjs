#!/usr/bin/env node
/**
 * Runs the live-Base fork suite.
 *
 *   FORK_RPC_URL=https://mainnet.base.org npm run test:fork
 *
 * With no RPC configured this prints SKIPPED and exits 0, because "no network"
 * is not a passing integration test. The distinction is printed, never implied:
 * CI without a fork URL will not claim the live protocols were exercised.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const rpc = process.env.FORK_RPC_URL?.trim();
if (rpc === undefined || rpc === '') {
  console.log('SKIPPED: FORK_RPC_URL is not set, so the live-Base fork suite did not run.');
  console.log('Run it with: FORK_RPC_URL=https://mainnet.base.org npm run test:fork');
  process.exit(0);
}

const forge = [
  join(homedir(), '.foundry', 'bin', 'forge'),
  'forge', // resolved on PATH below if the default location is absent
].find((candidate) => candidate === 'forge' || existsSync(candidate));

if (forge === undefined || (forge !== 'forge' && !existsSync(forge))) {
  console.error('forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup');
  process.exit(1);
}

const result = spawnSync(
  forge,
  ['test', '--match-path', 'contracts/test/FlashLiquidator.fork.t.sol', '--fork-url', rpc, '-vv'],
  { stdio: 'inherit', env: { ...process.env, PATH: `${join(homedir(), '.foundry', 'bin')}:${process.env.PATH ?? ''}` } },
);

process.exit(result.status ?? 1);
