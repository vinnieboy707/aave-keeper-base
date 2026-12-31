// PURPOSE: Operator script that runs time chain paths for aave-keeper-base.
/**
 * Times the chain-path build against the configured RPC. Read-only, signs nothing.
 *
 *   CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npx tsx scripts/time-chain-paths.ts 3
 */
import { createPublicClient, http } from 'viem';
import { poolAbi, erc20Abi, uniswapFactoryAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig } from '../src/config.js';
import { SWAP_PATHS } from '../src/flash.js';
import { readChainPaths, readTokenSymbol, tokenSymbolBytes32Abi } from '../src/chain-paths.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const entry = chainEntry(cfg.chainId);
  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('no RPC endpoint is configured');
  const runs = Math.max(1, Number(process.argv[2] ?? 3));
  const client = createPublicClient({ chain: entry.viemChain, transport: http(rpcUrl, { retryCount: 2, timeout: 30_000 }) });
  const block = await client.getBlockNumber();
  const labels = SWAP_PATHS.map((path) => ({ label: path.label }));
  const reads = {
    reservesList: () => client.readContract({ address: entry.pool, abi: poolAbi, functionName: 'getReservesList' }),
    getCode: (address: `0x${string}`) => client.getCode({ address }),
    symbolOf: (address: `0x${string}`) =>
      readTokenSymbol({
        string: () => client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
        bytes32: () => client.readContract({ address, abi: tokenSymbolBytes32Abi, functionName: 'symbol' }),
      }),
    decimalsOf: (address: `0x${string}`) => client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
    getPool: async (from: `0x${string}`, to: `0x${string}`, fee: number) => {
      const pool = await client.readContract({ address: entry.swapFactory, abi: uniswapFactoryAbi, functionName: 'getPool', args: [from, to, fee] });
      return /^0x0+$/.test(pool) ? undefined : pool;
    },
  };
  const times: number[] = [];
  let built = 0;
  let dropped = 0;
  let failures = 0;
  for (let i = 0; i < runs; i += 1) {
    const started = performance.now();
    const out = await readChainPaths({ labels, reads });
    times.push(Math.round(performance.now() - started));
    built = out.plan.paths.length;
    dropped = out.plan.dropped.length;
    failures = out.failures.length;
  }
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(JSON.stringify({ chain: entry.name, chain_id: cfg.chainId, host: new URL(rpcUrl).host, block: String(block), runs: times, median_ms: median, paths: built, dropped, failures }));
}

main().catch((err: unknown) => {
  console.error('time-chain-paths failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
