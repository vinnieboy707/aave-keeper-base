/**
 * Publishes the FlashLiquidator source to Basescan (Etherscan V2, chain 8453).
 *
 *   npm run verify:contract -- --address 0x...
 *
 * Requires BASESCAN_API_KEY (or ETHERSCAN_API_KEY) from basescan.org. The key is
 * sent only to the explorer API and is never printed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { log, redactSecrets } from '../src/logger.js';
import { createPublicClient, encodeAbiParameters, getAddress, http, isAddress, type Address } from 'viem';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig, resolveEnvChoice } from '../src/config.js';

const BALANCER_VAULT: Address = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
const SOURCE_PATH = 'contracts/FlashLiquidator.sol';
const CONTRACT_NAME = 'FlashLiquidator';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function compilerVersion(): string {
  const raw = execFileSync('npx', ['solcjs', '--version'], { encoding: 'utf8' });
  const match = raw.match(/(\d+\.\d+\.\d+\+commit\.[0-9a-f]+)/);
  if (match === null) throw new Error('could not determine the solc version');
  return `v${match[1]}`;
}

async function main(): Promise<void> {
  const addressArg = argument('--address');
  if (addressArg === undefined || !isAddress(addressArg, { strict: false })) {
    throw new Error('pass the deployed address: npm run verify:contract -- --address 0x...');
  }
  const address = getAddress(addressArg.toLowerCase());

  const explorer = resolveEnvChoice('Basescan key', ['BASESCAN_API_KEY', 'ETHERSCAN_API_KEY']);
  if (explorer.warning !== undefined) log.warn(explorer.warning);
  const apiKey = explorer.value;
  if (apiKey === undefined || apiKey === '') {
    throw new Error(
      'BASESCAN_API_KEY (or ETHERSCAN_API_KEY) is not set. Create one at https://basescan.org/myapikey and add it as a project secret; it is never printed.',
    );
  }

  const cfg = loadConfig();
  const api = process.env.VERIFY_API_URL ?? 'https://api.etherscan.io/v2/api';

  const source = readFileSync(SOURCE_PATH, 'utf8');
  const standardJson = {
    language: 'Solidity',
    sources: { [SOURCE_PATH]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };

  // The floor is read back from the deployment rather than duplicated as a
  // constant here: a constructor argument that does not match the bytecode would
  // make Etherscan publish a source that does not reproduce the deployed address.
  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0]) });
  const minProfitBps = await client.readContract({
    address,
    abi: flashLiquidatorAbi,
    functionName: 'minProfitBps',
  });

  const constructorArgs = encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }],
    [BALANCER_VAULT, cfg.poolAddress, cfg.swapRouter, cfg.oracle, minProfitBps],
  ).slice(2);

  const body = new URLSearchParams({
    apikey: apiKey,
    module: 'contract',
    action: 'verifysourcecode',
    chainid: '8453',
    codeformat: 'solidity-standard-json-input',
    contractaddress: address,
    contractname: `${SOURCE_PATH}:${CONTRACT_NAME}`,
    compilerversion: compilerVersion(),
    // Etherscan's parameter name is misspelled in their API.
    constructorArguements: constructorArgs,
    sourceCode: JSON.stringify(standardJson),
  });

  console.log('submitting', { address, api, compiler: compilerVersion(), constructorArgs: '(redacted)' });

  const submit = await fetch(api, { method: 'POST', body, signal: AbortSignal.timeout(30_000) });
  const submitted = (await submit.json()) as { status?: string; message?: string; result?: string };

  if (submitted.status !== '1' || submitted.result === undefined) {
    if (typeof submitted.result === 'string' && /already verified/i.test(submitted.result)) {
      console.log('already verified:', address);
      return;
    }
    throw new Error(`explorer rejected the submission: ${submitted.message ?? ''} ${String(submitted.result ?? '')}`.trim());
  }

  const guid = submitted.result;
  console.log('submitted, guid', guid);

  for (let attempt = 1; attempt <= 12; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const query = new URL(api);
    query.searchParams.set('chainid', '8453');
    query.searchParams.set('module', 'contract');
    query.searchParams.set('action', 'checkverifystatus');
    query.searchParams.set('guid', guid);
    query.searchParams.set('apikey', apiKey);

    const response = await fetch(query, { signal: AbortSignal.timeout(20_000) });
    const status = (await response.json()) as { status?: string; result?: string };
    const text = String(status.result ?? '');
    console.log(`check ${attempt}: ${text.split('\n')[0]}`);

    if (/pass|verified/i.test(text) && !/not yet/i.test(text)) {
      console.log('verified:', address);
      return;
    }
    if (/fail|error/i.test(text) && !/pending/i.test(text)) {
      throw new Error(`verification failed: ${text.split('\n')[0]}`);
    }
  }

  throw new Error('verification still pending after 60s; check basescan for the final status');
}

main().catch((err: unknown) => {
  console.error('verify failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
