// PURPOSE: Operator script that runs arb spray ready for aave-keeper-base.
/**
 * Front-runner readiness check for the small flash-loan spray runner
 * (npm run spray:ready).
 *
 * Read-only. Reads the target contract fresh from chain at one pinned block and
 * prints READY or NOT READY with every condition: code present, operator and
 * owner set, profit floor, gas cap, loan cap, pause, Aave provider and both
 * executable pools allowed, and the router, factory, WETH, Aave pool and oracle
 * matching the chain pair. A missing address or a contract that does not answer
 * the canonical views is `FAILED stale address ...` and exits 1.
 *
 *   npm run spray:ready -- --chain ethereum
 *   npm run spray:ready -- --chain ethereum --contract 0xNewContract --json
 *
 * It never reads a key, never signs and never sends.
 */
import { createPublicClient, http, parseAbi, type Address } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { arbExecutablePairForChain, type ArbExecutablePair } from '../src/arbitrage.js';
import { chainEntry } from '../src/chains.js';
import { flashLiquidatorAbi } from '../src/abi.js';
import {
  formatSprayReadiness,
  readSprayReadiness,
  type SprayReadinessReader,
  type SprayReadyChain,
} from '../src/arb-spray-ready.js';
import { redactSecrets } from '../src/logger.js';
import { loadEnvLayers } from '../src/secrets.js';

const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

interface Args {
  chain: SprayReadyChain;
  contract?: Address;
  rpcUrl?: string;
  sizeUsd: number;
  json: boolean;
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function parseArgs(argv: readonly string[]): Args {
  const valueFlags = new Set(['--chain', '--contract', '--rpc-url', '--size-usd']);
  const switchFlags = new Set(['--json']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (switchFlags.has(token)) continue;
    if (valueFlags.has(token)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} needs a value`);
      index += 1;
      continue;
    }
    throw new Error(token.startsWith('--') ? `unknown option ${token}` : `unexpected positional argument ${token}`);
  }
  const rawChain = (argValue(argv, '--chain') ?? 'ethereum').toLowerCase();
  if (rawChain !== 'ethereum' && rawChain !== 'base' && rawChain !== 'arbitrum') {
    throw new Error(`--chain must be ethereum, base or arbitrum; got ${JSON.stringify(rawChain)}`);
  }
  const contractRaw = argValue(argv, '--contract');
  if (contractRaw !== undefined && !/^0x[0-9a-fA-F]{40}$/.test(contractRaw)) {
    throw new Error(`--contract must be a 20-byte hex address, got ${contractRaw}`);
  }
  const sizeRaw = argValue(argv, '--size-usd');
  const sizeUsd = sizeRaw === undefined ? 100 : Number(sizeRaw);
  if (!Number.isFinite(sizeUsd) || sizeUsd <= 0) {
    throw new Error(`--size-usd must be a finite positive number, got ${String(sizeRaw)}`);
  }
  return {
    chain: rawChain,
    ...(contractRaw === undefined ? {} : { contract: contractRaw as Address }),
    ...(argValue(argv, '--rpc-url') === undefined ? {} : { rpcUrl: argValue(argv, '--rpc-url') }),
    sizeUsd,
    json: argv.includes('--json'),
  };
}

function chainIdOf(chain: SprayReadyChain): 1 | 8453 | 42161 {
  if (chain === 'ethereum') return 1;
  if (chain === 'base') return 8453;
  return 42161;
}

function viemChainOf(chain: SprayReadyChain): typeof mainnet | typeof base | typeof arbitrum {
  if (chain === 'ethereum') return mainnet;
  if (chain === 'base') return base;
  return arbitrum;
}

function rpcUrlFor(args: Args, pair: ArbExecutablePair): string {
  const fromEnv =
    args.chain === 'ethereum'
      ? process.env.ETHEREUM_RPC_URL
      : args.chain === 'base'
        ? process.env.BASE_RPC_URL
        : process.env.ARBITRUM_RPC_URL;
  const raw = args.rpcUrl ?? (fromEnv?.trim() || `https://${pair.rpcHost}`);
  if (!URL.canParse(raw)) throw new Error(`RPC URL is not valid: ${raw}`);
  const url = new URL(raw);
  if (url.protocol !== 'https:') {
    throw new Error(`spray readiness uses a public https RPC only; got ${url.protocol}`);
  }
  return raw;
}

async function main(): Promise<void> {
  loadEnvLayers();
  const args = parseArgs(process.argv.slice(2));
  const chainId = chainIdOf(args.chain);
  const pair = arbExecutablePairForChain(chainId);
  if (pair === undefined) throw new Error(`no executable pair is configured for ${args.chain}`);
  const entry = chainEntry(chainId);
  const target = args.contract ?? entry.flashLiquidator;
  const rpcUrl = rpcUrlFor(args, pair);
  const rpcHost = new URL(rpcUrl).host;
  const client = createPublicClient({
    chain: viemChainOf(args.chain),
    transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
  });

  const reader: SprayReadinessReader = {
    blockNumber: () => client.getBlockNumber(),
    code: (blockNumber) => client.getCode({ address: target, blockNumber }),
    gasPrice: () => client.getGasPrice(),
    owner: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'owner', blockNumber }),
    operator: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'operator', blockNumber }),
    minProfitBps: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'minProfitBps', blockNumber }),
    maxGasPrice: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'maxGasPrice', blockNumber }),
    maxLoan: (blockNumber, asset) =>
      client.readContract({
        address: target,
        abi: flashLiquidatorAbi,
        functionName: 'maxLoan',
        args: [asset],
        blockNumber,
      }),
    paused: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'paused', blockNumber }),
    providerEnabled: (blockNumber, provider) =>
      client.readContract({
        address: target,
        abi: flashLiquidatorAbi,
        functionName: 'providerEnabled',
        args: [provider],
        blockNumber,
      }),
    allowedPool: (blockNumber, pool) =>
      client.readContract({
        address: target,
        abi: flashLiquidatorAbi,
        functionName: 'allowedPool',
        args: [pool],
        blockNumber,
      }),
    assetPrice: (blockNumber, asset) =>
      client.readContract({
        address: pair.oracle,
        abi: oracleAbi,
        functionName: 'getAssetPrice',
        args: [asset],
        blockNumber,
      }),
    router: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'router', blockNumber }),
    v3Factory: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'v3Factory', blockNumber }),
    weth: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'weth', blockNumber }),
    pool: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'pool', blockNumber }),
    oracle: (blockNumber) =>
      client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'oracle', blockNumber }),
  };

  const result = await readSprayReadiness(reader, {
    chain: args.chain,
    chainId,
    contract: target,
    pair,
    sizeUsd: args.sizeUsd,
    baseDecimals: pair.baseDecimals,
  });
  if (args.json) {
    console.log(JSON.stringify({ rpcHost, source: args.contract === undefined ? 'chain config' : '--contract override', result }, null, 2));
  } else {
    console.log('--- arbitrage spray front-runner readiness (read-only) ---');
    console.log(`rpc ${rpcHost} · contract source ${args.contract === undefined ? 'chain config' : '--contract override'} · size $${args.sizeUsd}`);
    for (const line of formatSprayReadiness(result)) console.log(line);
    if (result.stale) console.error(`FAILED stale address: ${result.reason}`);
  }
  if (!result.ok) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? error.name) : String(error);
  console.error(`spray readiness FAILED: ${redactSecrets(message)}`);
  process.exitCode = 1;
});
