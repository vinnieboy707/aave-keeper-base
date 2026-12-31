// PURPOSE: Operator script that runs universal verify for aave-keeper-base.
/**
 * Verifies the deployed UniversalExecutor source on Etherscan V2 through
 * `forge verify-contract`. Read-only: it sends only the verify request.
 *
 *   CHAIN_ID=1 npm run verify:universal -- --address 0x...
 *
 * The explorer key comes from ETHERSCAN_API_KEY only: one Etherscan V2 key
 * covers chain 1, Base (8453) and Arbitrum One (42161). No key value is printed.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { encodeAbiParameters, getAddress, isAddress, parseAbiParameters } from 'viem';
import { chainEntry } from '../src/chains.js';
import { loadConfig } from '../src/config.js';

const CHAINS = new Set([1, 8453, 42161]);

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function main(): void {
  const rawChain = process.env.CHAIN_ID?.trim() ?? '8453';
  const chainId = Number(rawChain);
  if (!Number.isSafeInteger(chainId) || !CHAINS.has(chainId)) {
    throw new Error(`CHAIN_ID must be 1, 8453 or 42161; got ${rawChain}`);
  }
  const rawAddress = argument('--address');
  if (rawAddress === undefined || !isAddress(rawAddress)) {
    throw new Error('pass --address 0x... for the deployed UniversalExecutor');
  }
  const address = getAddress(rawAddress);
  const cfg = loadConfig();
  if (cfg.ownerAddress === undefined || cfg.operatorAddress === undefined) {
    throw new Error('OWNER_ADDRESS and OPERATOR_ADDRESS are required to rebuild the constructor arguments');
  }
  const entry = chainEntry(chainId);
  const key = process.env.ETHERSCAN_API_KEY?.trim();
  if (key === undefined || key === '') {
    throw new Error('no explorer key: set ETHERSCAN_API_KEY (one key covers chain 1, 8453 and 42161)');
  }
  const encoded = encodeAbiParameters(
    parseAbiParameters('address, address, address, address, address, uint256'),
    [cfg.ownerAddress, cfg.operatorAddress, entry.pool, entry.swapRouter, entry.oracle, 1n],
  );
  const bin = readFileSync('contracts/build/contracts_UniversalExecutor_sol_UniversalExecutor.bin', 'utf8').trim();
  if (bin === '') throw new Error('UniversalExecutor artifact is empty: run npm run compile:contract');
  const forge = process.env.FORGE_BIN?.trim() || 'forge';
  const result = spawnSync(
    forge,
    [
      'verify-contract',
      '--chain',
      String(chainId),
      '--constructor-args',
      encoded,
      '--watch',
      address,
      'contracts/UniversalExecutor.sol:UniversalExecutor',
    ],
    { encoding: 'utf8', env: { ...process.env, ETHERSCAN_API_KEY: key } },
  );
  if (result.error !== undefined) throw new Error(`forge could not start: ${result.error.message}`);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (output !== '') console.log(output.split(key).join('[redacted]'));
  if (result.status !== 0) throw new Error(`forge verify-contract exited ${String(result.status ?? 'none')}`);
  console.log(`verify submitted for ${address} on chain ${chainId}`);
}

try {
  main();
} catch (error) {
  console.error(`FAILED: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
  process.exitCode = 1;
}
