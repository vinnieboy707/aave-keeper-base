/**
 * Read-only every-block watch CLI for the 19 hot mainnet accounts.
 *
 *   npm run watch:every-block                  read the current head once
 *   npm run watch:every-block -- --blocks 3    read the last 3 blocks, one by one
 *   npm run watch:every-block -- --watch       keep reading every new head
 *   npm run watch:every-block -- --rpc <url>   use this host first/repeated
 *
 * It calls Multicall3 getUserAccountData at each block. A failed host read is
 * retried on the next host for the same block; if every host fails the block is
 * printed as FAILED and the script exits non-zero. It never signs and never
 * sends, so it takes no --confirm flag.
 */
import { createPublicClient, http, type Address } from 'viem';
import { mainnet } from 'viem/chains';
import { poolAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
import {
  EveryBlockWatcher,
  HOT_NINETEEN_ACCOUNTS,
  type BlockHealthHost,
  type HostHealthReading,
} from '../src/every-block-watch.js';
import { formatScaled } from '../src/health-exact.js';
import { decodeHealthFactors, headMulticall } from '../src/triggers.js';

const DEFAULT_HOSTS = [
  'https://ethereum-rpc.publicnode.com',
  'https://eth.llamarpc.com',
  'https://1rpc.io/eth',
];

function firstLine(error: unknown): string {
  if (error instanceof Error) return error.message.split('\n')[0] ?? error.name;
  return String(error);
}

function parseArgs(argv: readonly string[]): { watch: boolean; blocks: number; rpc: string[]; help: boolean } {
  let watch = false;
  let blocks = 1;
  let help = false;
  const rpc: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === '--watch') watch = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--blocks') {
      const raw = argv[i + 1];
      i += 1;
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 1 || value > 100) {
        throw new Error(`--blocks needs an integer from 1 to 100, got "${raw ?? ''}"`);
      }
      blocks = value;
    } else if (arg.startsWith('--blocks=')) {
      const value = Number(arg.slice('--blocks='.length));
      if (!Number.isInteger(value) || value < 1 || value > 100) {
        throw new Error(`--blocks needs an integer from 1 to 100, got "${arg}"`);
      }
      blocks = value;
    } else if (arg === '--rpc') {
      const raw = argv[i + 1];
      i += 1;
      if (raw === undefined || raw.trim() === '') throw new Error('--rpc needs a URL');
      rpc.push(raw.trim());
    } else if (arg.startsWith('--rpc=')) {
      const raw = arg.slice('--rpc='.length).trim();
      if (raw === '') throw new Error('--rpc needs a URL');
      rpc.push(raw);
    } else {
      throw new Error(`unknown argument "${arg}"`);
    }
  }
  return { watch, blocks, rpc, help };
}

function makeHost(url: string): { host: BlockHealthHost; client: ReturnType<typeof createPublicClient> } {
  const client = createPublicClient({ chain: mainnet, transport: http(url, { timeout: 15_000 }) });
  const pool = chainEntry(1).pool;
  const host: BlockHealthHost = {
    host: url,
    read: async (accounts, block): Promise<HostHealthReading[]> => {
      const call = headMulticall({ pool, users: accounts, accountDataAbi: poolAbi });
      const answer = await client.call({ to: call.to, data: call.data, blockNumber: BigInt(block) });
      if (answer.data === undefined || answer.data === '0x') {
        throw new Error(`no return data at block ${block}`);
      }
      const rows = decodeHealthFactors({ raw: answer.data, accountDataAbi: poolAbi, limit: accounts.length });
      return rows.map((row, index) => {
        const address = accounts[index];
        if (address === undefined) throw new Error(`missing account index ${index}`);
        if (!row.success) throw new Error(`getUserAccountData failed for ${address} at block ${block}`);
        return {
          address: address.toLowerCase() as Address,
          healthFactor: parseFloat(formatScaled(row.healthFactor, 18)),
          healthFactorRaw: row.healthFactor,
          debtUsd: row.debtUsd ?? 0,
          block,
          host: url,
        };
      });
    },
  };
  return { host, client };
}

function reportLine(result: Awaited<ReturnType<EveryBlockWatcher['handleBlock']>>): string {
  if (result.status === 'OK') {
    return `block ${result.block} OK host ${result.host} accounts ${result.readings.length} read ${result.ms} ms`;
  }
  const attempts = result.attempts.map((attempt) => `${attempt.host}=${attempt.ok ? 'ok' : attempt.error ?? 'FAILED'}`).join('; ');
  return `FAILED block ${result.block} after ${result.ms} ms: ${result.error} [${attempts}]`;
}

async function main(): Promise<void> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`FAILED: ${firstLine(error)}`);
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('usage: npm run watch:every-block -- [--blocks N] [--watch] [--rpc URL]...');
    return;
  }
  if (args.watch && args.blocks !== 1) {
    console.error('FAILED: --watch and --blocks cannot be combined');
    process.exitCode = 1;
    return;
  }
  const envRpc = process.env.ETHEREUM_RPC_URL?.trim();
  const urls =
    args.rpc.length > 0
      ? args.rpc
      : [...new Set([...(envRpc !== undefined && envRpc !== '' ? [envRpc] : []), ...DEFAULT_HOSTS])];
  const hosts = urls.map((url) => makeHost(url));
  const watcher = new EveryBlockWatcher({
    accounts: HOT_NINETEEN_ACCOUNTS,
    hosts: hosts.map((entry) => entry.host),
  });
  const readHead = async (): Promise<number> => {
    let lastError = 'no hosts configured';
    for (const entry of hosts) {
      try {
        return Number(await entry.client.getBlockNumber());
      } catch (error) {
        lastError = `${entry.host.host}: ${firstLine(error)}`;
      }
    }
    throw new Error(`all hosts failed to read the head: ${lastError}`);
  };
  let head: number;
  try {
    head = await readHead();
  } catch (error) {
    console.error(`FAILED: ${firstLine(error)}`);
    process.exitCode = 1;
    return;
  }
  if (!args.watch) {
    let failed = false;
    for (let block = head - args.blocks + 1; block <= head; block += 1) {
      const result = await watcher.handleBlock(block);
      console.log(reportLine(result));
      if (result.status === 'FAILED') failed = true;
    }
    if (failed) process.exitCode = 1;
    return;
  }
  let lastBlock = head - 1;
  for (;;) {
    let current = lastBlock;
    try {
      current = await readHead();
    } catch (error) {
      console.log(`FAILED: ${firstLine(error)}`);
      process.exitCode = 1;
    }
    if (current > lastBlock) {
      const stop = Math.min(current, lastBlock + 20);
      for (let block = lastBlock + 1; block <= stop; block += 1) {
        const result = await watcher.handleBlock(block);
        console.log(reportLine(result));
        if (result.status === 'FAILED') process.exitCode = 1;
      }
      lastBlock = stop;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

void main().catch((error: unknown) => {
  console.error(`FAILED: ${firstLine(error)}`);
  process.exitCode = 1;
});
