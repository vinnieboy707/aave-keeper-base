// PURPOSE: Operator script that runs watch for aave-keeper-base.
/**
 * The live watch, read-only.
 *
 *   npm run watch                    30 seconds over the socket, with the poll floor
 *   npm run watch -- --seconds 60    a longer window
 *
 * The socket URL is `BASE_WS_URL`, then `BASE_WS_RPC_URL`, then `WS_RPC_URL`. With
 * none set the watch polls only, and says so once.
 *
 * On every head the pass reads the gas price and the operator's balance and
 * answers one question: could the executor pay the worst-case gas right now? A
 * yes is a hit, and every hit records the transport that produced it (`ws` or
 * `poll`) so the socket's worth can be measured. Nothing is signed or sent.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { RpcPool } from '../src/rpc-pool.js';
import { socketUrlRefusal } from '../src/triggers.js';
import { LiveWatch, type Socket, type Transport, type WatchHit } from '../src/ws-watch.js';

const RECORD_PATH = 'data/executor-deployment.json';
const GAS_LIMIT = 65_000n;
const GAS_HEADROOM = 2n;

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const SECONDS = Math.max(1, Number(argument('seconds') ?? 30));
const WS_URL =
  process.env.BASE_WS_URL?.trim() ||
  process.env.BASE_WS_RPC_URL?.trim() ||
  process.env.WS_RPC_URL?.trim() ||
  undefined;

/** A non-websocket env URL is refused and becomes a poller, never a socket retry loop. */
export function watchSocketUrl(raw: string | undefined): { url: string | undefined; refusal: string | undefined } {
  const candidate = raw?.trim() || undefined;
  if (candidate === undefined) return { url: undefined, refusal: undefined };
  const refusal = socketUrlRefusal(candidate);
  if (refusal !== undefined) return { url: undefined, refusal };
  return { url: candidate, refusal: undefined };
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    // strict: a display host only; an unparseable URL is shown as such
    return 'an unparseable URL';
  }
}

function operator(): string {
  const raw = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as { allowedDestinations?: string[] };
  const first = raw.allowedDestinations?.[0];
  if (first === undefined) throw new Error(`${RECORD_PATH} has no allowlisted destination`);
  return first;
}

function connect(url: string): Socket {
  const socket = new WebSocket(url);
  return {
    onOpen: (handler) => socket.addEventListener('open', () => handler()),
    onMessage: (handler) => socket.addEventListener('message', (event) => handler(String(event.data))),
    onClose: (handler) => socket.addEventListener('close', () => handler()),
    onError: (handler) => socket.addEventListener('error', () => handler('the socket errored')),
    send: (data) => socket.send(data),
    close: () => socket.close(),
  };
}

async function main(): Promise<void> {
  const subject = operator();
  const pool = new RpcPool({
    onEvent: (event) => console.log(`rpc: ${event.kind} ${event.host}: ${event.message}`),
  });
  const heads: Record<Transport, number> = { ws: 0, poll: 0 };

  const socket = watchSocketUrl(WS_URL);
  console.log('watch: read-only; nothing is signed and nothing is sent');
  if (socket.refusal !== undefined) console.log(`watch: ${socket.refusal}`);
  console.log(
    socket.url === undefined
      ? 'watch: no socket URL (BASE_WS_URL, BASE_WS_RPC_URL, WS_RPC_URL); polling only'
      : `watch: socket host ${hostOf(socket.url)}`,
  );
  console.log(`watch: RPC order ${pool.hosts.map((host) => `${host.name} (logs ${host.logs})`).join(' -> ')}`);

  const pass = async (transport: Transport, head?: string): Promise<WatchHit | undefined> => {
    heads[transport] += 1;
    const block = head ?? (await pool.request<string>('eth_blockNumber', [])).value;
    const gasPrice = BigInt((await pool.request<string>('eth_gasPrice', [])).value);
    const balance = BigInt((await pool.request<string>('eth_getBalance', [subject, 'latest'])).value);
    const worstWei = GAS_LIMIT * gasPrice * GAS_HEADROOM;
    if (balance < worstWei) return undefined;
    return {
      transport,
      head: block,
      subject,
      detail: {
        balanceWei: balance.toString(),
        gasPriceWei: gasPrice.toString(),
        worstCaseWei: worstWei.toString(),
      },
    };
  };

  const watch = new LiveWatch({
    url: socket.url,
    connect,
    pass,
    pollMs: 5_000,
    onHit: (hit) => console.log(`HIT ${hit.transport} at head ${hit.head}: ${hit.subject} can pay ${hit.detail.worstCaseWei} wei`),
  });

  watch.start();
  await new Promise<void>((resolve) => setTimeout(resolve, SECONDS * 1_000));
  watch.stop();

  console.log(`heads: ws ${heads.ws}, poll ${heads.poll}`);
  console.log(`hits: ws ${watch.transports.ws}, poll ${watch.transports.poll}`);
  console.log(`answered by: ${pool.answeredHosts.join(', ') || 'no host'}`);
  if (pool.events.length === 0) {
    console.log('logs plan: not probed in this run (no paid-only call was made)');
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(`watch: stopped: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    process.exitCode = 1;
  });
}
