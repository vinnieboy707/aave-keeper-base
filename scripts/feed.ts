// PURPOSE: Operator script that runs feed for aave-keeper-base.
/**
 * Streams swaps for the pools the ranking surfaced, instead of scanning them.
 *
 *   BASE_RPC_URL=wss://… npm run feed               # live health line every 5s
 *   BASE_RPC_URL=https://… npm run feed -- --once   # 15 seconds, one snapshot
 *
 * The first subscription set is the pools from `state/pool-board.json` whose
 * price sits at least 10 bps away from their pair's reference pool — the six
 * divergent pools the sampled scan found. A keyed endpoint is required: public
 * Base endpoints throttle `eth_getLogs`, and a feed that silently misses logs is
 * worse than one that refuses to start. `--allow-public` exists for a smoke test
 * on a public endpoint, and says so in the output.
 *
 * Read-only: it subscribes, prints, and exits. Nothing is signed or sent.
 */
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createPublicClient, http, parseAbi, parseAbiItem, webSocket, type Address } from 'viem';
import { base } from 'viem/chains';
import { EventFeed, type FeedPool } from '../src/event-feed.js';
import { loadUniverse } from '../src/flash-universe.js';

const BOARD_PATH = 'state/pool-board.json';
const DIVERGENCE_BPS = 10;
const PUBLIC_HOSTS = ['base-rpc.publicnode.com', 'mainnet.base.org', 'base.llamarpc.com'];

const swapEvent = parseAbiItem(
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
);
const poolAbi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)']);

interface BoardPool {
  id: string;
  pair: string;
  priceBpsVsReference?: number;
}

/** Hides credentials before any URL is printed. */
export function redactUrl(raw: string): string {
  if (!URL.canParse(raw)) return '<unparseable rpc url>';
  const url = new URL(raw);
  if (url.username !== '' || url.password !== '') {
    url.username = '***';
    url.password = '***';
  }
  for (const key of url.searchParams.keys()) {
    if (/key|token|secret|apikey/i.test(key)) url.searchParams.set(key, '***');
  }
  return url.toString();
}

function isPublicEndpoint(raw: string): boolean {
  if (!URL.canParse(raw)) return true;
  const host = new URL(raw).hostname;
  return PUBLIC_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));
}

/** Parse the scheme case-insensitively so WSS:// is a websocket, not an HTTP endpoint. */
export function feedTransportKind(rpc: string): 'ws' | 'http' {
  let protocol = '';
  try {
    protocol = new URL(rpc).protocol.toLowerCase();
  } catch {
    // strict: an unparseable URL falls through to the HTTP transport, which then fails on the host
    protocol = '';
  }
  return protocol === 'ws:' || protocol === 'wss:' ? 'ws' : 'http';
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const once = args.includes('--once');
  const allowPublic = args.includes('--allow-public');
  const rpc = (process.env.BASE_RPC_URL ?? process.env.RPC_URL ?? '').trim();
  if (rpc === '') throw new Error('BASE_RPC_URL is required: the feed subscribes, it cannot scan a public endpoint');
  if (isPublicEndpoint(rpc) && !allowPublic) {
    throw new Error(
      `refusing the public endpoint ${redactUrl(rpc)}: a subscription needs a keyed endpoint, or pass --allow-public for a smoke test`,
    );
  }
  if (!existsSync(BOARD_PATH)) throw new Error('state/pool-board.json is missing: run npm run pools first');

  const board = JSON.parse(readFileSync(BOARD_PATH, 'utf8')) as {
    ranked?: BoardPool[];
    dropped?: BoardPool[];
  };
  const universe = loadUniverse();
  const bySymbol = new Map<string, { address: Address; decimals: number }>();
  for (const provider of universe.providers) {
    for (const asset of provider.assets) bySymbol.set(asset.symbol, { address: asset.address, decimals: asset.decimals });
  }

  const selected = [...(board.ranked ?? []), ...(board.dropped ?? [])].filter(
    (pool) => Math.abs(pool.priceBpsVsReference ?? 0) >= DIVERGENCE_BPS,
  );
  if (selected.length === 0) throw new Error(`no pool in ${BOARD_PATH} diverges by ${DIVERGENCE_BPS} bps or more`);

  const transport = feedTransportKind(rpc) === 'ws' ? webSocket(rpc) : http(rpc, { timeout: 30_000, retryCount: 2 });
  const client = createPublicClient({ chain: base, transport });

  const pools: FeedPool[] = [];
  for (const pool of selected) {
    const [token0, token1] = await Promise.all([
      client.readContract({ address: pool.id as Address, abi: poolAbi, functionName: 'token0' }),
      client.readContract({ address: pool.id as Address, abi: poolAbi, functionName: 'token1' }),
    ]);
    const symbols = pool.pair.split('/');
    const find = (address: string) =>
      [...bySymbol.entries()].find(([, token]) => token.address.toLowerCase() === address.toLowerCase())?.[1];
    const t0 = find(token0) ?? bySymbol.get(symbols[0] ?? '');
    const t1 = find(token1) ?? bySymbol.get(symbols[1] ?? '');
    if (t0 === undefined || t1 === undefined) continue;
    pools.push({
      id: pool.id,
      address: pool.id,
      venue: 'uniswap-v3',
      token0: { address: token0, decimals: t0.decimals },
      token1: { address: token1, decimals: t1.decimals },
    });
  }

  console.log(`feed: ${pools.length} pools from ${redactUrl(rpc)} (public=${isPublicEndpoint(rpc)})`);
  for (const pool of pools) console.log(`  ${pool.id} ${pool.token0.address}/${pool.token1.address}`);

  const feed = new EventFeed({
    pools,
    subscribe: (pool, handlers) => {
      const unwatch = client.watchContractEvent({
        address: pool.address as Address,
        abi: [swapEvent],
        eventName: 'Swap',
        pollingInterval: 2_000,
        onLogs: (logs) => {
          for (const log of logs) {
            handlers.onSwap({
              poolId: pool.id,
              block: Number(log.blockNumber ?? 0n),
              txHash: log.transactionHash ?? '0x',
              amount0: log.args.amount0 ?? 0n,
              amount1: log.args.amount1 ?? 0n,
              sqrtPriceX96: log.args.sqrtPriceX96 ?? 0n,
            });
          }
        },
        onError: (error) => handlers.onError?.(error instanceof Error ? error : new Error(String(error))),
      });
      return unwatch;
    },
    onHealth: (health) => {
      if (once) return;
      console.log(health.line);
    },
  });

  feed.start();
  if (once) {
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    console.log(feed.health().line);
    feed.stop();
    return;
  }
  const timer = setInterval(() => console.log(feed.health().line), 5_000);
  const shutdown = () => {
    clearInterval(timer);
    feed.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
