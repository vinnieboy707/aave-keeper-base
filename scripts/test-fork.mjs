#!/usr/bin/env node
/**
 * Runs the fork suites.
 *
 *   npm run test:fork                      Ethereum mainnet suite (always runs)
 *   FORK_RPC_URL=... npm run test:fork     Base suite as well
 *
 * The mainnet suite liquidates a real borrower at a pinned block, so it needs an
 * endpoint that serves that block's state. `https://ethereum-rpc.publicnode.com`
 * is asked first, as requested; it refuses historical state without a personal
 * token ("Archive requests require a personal token"), so the next keyless host
 * is tried and the one actually used is printed. A suite that cannot run says
 * FAILED with the reason — it never reports a skip as a pass.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const FOUNDRY_BIN = join(homedir(), '.foundry', 'bin');
const BASE_SUITE = 'contracts/test/FlashLiquidator.fork.t.sol';
const MAINNET_SUITE = 'contracts/test/FlashLiquidator.mainnet.fork.t.sol';
/** Keep in step with PINNED_BLOCK in the mainnet suite. */
const MAINNET_PIN = 26_622_427;
const AAVE_POOL_MAINNET = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
/** Keyless, archive-capable hosts, in the order they are tried. */
const MAINNET_HOSTS = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'];

const forge = [
  join(FOUNDRY_BIN, 'forge'),
  'forge', // resolved on PATH below if the default location is absent
].find((candidate) => candidate === 'forge' || existsSync(candidate));

if (forge === undefined || (forge !== 'forge' && !existsSync(forge))) {
  console.error('forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup');
  process.exit(1);
}

function run(args) {
  return spawnSync(forge, args, {
    stdio: 'inherit',
    env: { ...process.env, PATH: `${FOUNDRY_BIN}:${process.env.PATH ?? ''}` },
  });
}

/** Can this endpoint serve state at the pinned block? Code is enough to tell. */
async function servesBlock(url, block) {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'eth_getCode',
    params: [AAVE_POOL_MAINNET, `0x${block.toString(16)}`],
  });
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    const json = await response.json();
    if (json.error !== undefined) return { ok: false, reason: String(json.error.message ?? json.error) };
    if (typeof json.result !== 'string' || json.result === '0x') {
      return { ok: false, reason: 'no code at the Aave Pool at this block' };
    }
    return { ok: true, code: (json.result.length - 2) / 2 };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function mainnetHost() {
  for (const url of MAINNET_HOSTS) {
    const probe = await servesBlock(url, MAINNET_PIN);
    if (probe.ok) {
      console.log(`mainnet fork: ${url} serves block ${MAINNET_PIN} (${probe.code} bytes of Pool code)`);
      return url;
    }
    console.log(`mainnet fork: ${url} refused block ${MAINNET_PIN}: ${probe.reason}`);
  }
  return undefined;
}

async function main() {
  let failed = false;

  const host = await mainnetHost();
  if (host === undefined) {
    console.error(
      `\nFAILED: no keyless host served block ${MAINNET_PIN}, so the mainnet liquidation fork test did not run. ` +
        'Tried: ' +
        MAINNET_HOSTS.join(', '),
    );
    failed = true;
  } else {
    console.log(`\n--- mainnet fork suite at block ${MAINNET_PIN} ---`);
    const result = run(['test', '--match-path', MAINNET_SUITE, '--fork-url', host, '--fork-block-number', String(MAINNET_PIN), '-vv']);
    if (result.status !== 0) {
      console.error(`FAILED: ${MAINNET_SUITE} did not pass (exit ${result.status ?? 'killed'})`);
      failed = true;
    } else {
      console.log(`PASS: ${MAINNET_SUITE} liquidated a real mainnet borrower on a fork at block ${MAINNET_PIN}`);
    }
  }

  const baseRpc = process.env.FORK_RPC_URL?.trim();
  if (baseRpc === undefined || baseRpc === '') {
    console.log(
      '\nSKIPPED: FORK_RPC_URL is not set, so the live-Base fork suite did not run.\n' +
        'Run it with: FORK_RPC_URL=https://mainnet.base.org npm run test:fork',
    );
  } else {
    console.log('\n--- Base fork suite ---');
    const result = run(['test', '--match-path', BASE_SUITE, '--fork-url', baseRpc, '-vv']);
    if (result.status !== 0) {
      console.error(`FAILED: ${BASE_SUITE} did not pass (exit ${result.status ?? 'killed'})`);
      failed = true;
    }
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('test:fork FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
