// PURPOSE: Operator script that runs rpc check for aave-keeper-base.
/**
 * Probes every default RPC endpoint the keeper and the deploy can fall back to.
 *
 *   npm run rpc:check
 *
 * A keeper that fails over onto a host that cannot answer `eth_getLogs` is
 * blind: borrower discovery is a log scan, and a reads-only host answers every
 * other call, so the gap shows up only at the scan. Each endpoint in the Base
 * default list (`src/config.ts`) and in every chain entry (`src/chains.ts`) is
 * asked for `eth_chainId` and for a real 100-block `eth_getLogs` over that
 * chain's Aave Pool. The row prints name, latency, chain id and PASS or FAIL.
 *
 * It is a network check, so it is not in `npm test` and not in `npm run verify`:
 * a public endpoint that is slow or throttled today must not turn a code change
 * red. Run it when a list changes and before a phone deploy.
 *
 * Exit 1 when an endpoint fails `eth_chainId`, answers the wrong chain id, fails
 * the log read, or is a reads-only host from `READS_ONLY_RPC` that someone put
 * back into a list. Nothing is signed and nothing is written: every call is a
 * read.
 */
import { BASE_CHAIN_ID, READS_ONLY_RPC, chainEntries, chainEntry } from '../src/chains.js';
import { DEFAULT_RPC_URL } from '../src/config.js';

/** The window the sweep used on 14 Dec 2026: 100 blocks over the Pool. */
const LOG_WINDOW_BLOCKS = 100n;
const TIMEOUT_MS = 10_000;
const JSON_RPC_ID = 1;

interface Answer {
  ok: boolean;
  latencyMs: number;
  result?: unknown;
  error?: string;
}

interface Target {
  /** Where the list lives, so a failure names the file to edit. */
  source: string;
  chainId: number;
  url: string;
  /** The chain's Aave Pool: the address the log read filters on. */
  pool: string;
  /** The reason this host must not be here, when it is a reads-only host. */
  readsOnly: string | undefined;
}

interface Row extends Target {
  /** The chain id the endpoint answered, or null when it did not answer. */
  answeredChainId: number | null;
  /** Latency of the log read, or of the chain-id read when that already failed. */
  latencyMs: number | null;
  pass: boolean;
  detail: string;
}

async function call(url: string, method: string, params: readonly unknown[]): Promise<Answer> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: JSON_RPC_ID, method, params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    if (!response.ok) return { ok: false, latencyMs, error: `HTTP ${response.status}` };
    const body = (await response.json()) as { result?: unknown; error?: { message?: unknown } };
    if (typeof body.error?.message === 'string') return { ok: false, latencyMs, error: body.error.message };
    if (body.result === undefined || body.result === null) return { ok: false, latencyMs, error: 'empty result' };
    return { ok: true, latencyMs, result: body.result };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { ok: false, latencyMs: Date.now() - started, error: reason };
  }
}

function hexBlock(value: bigint): string {
  return `0x${value.toString(16)}`;
}

function splitList(list: string): string[] {
  return list
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
}

async function probe(target: Target): Promise<Row> {
  const chainIdAnswer = await call(target.url, 'eth_chainId', []);
  const answeredChainId =
    chainIdAnswer.ok && typeof chainIdAnswer.result === 'string'
      ? (() => {
          try {
            return Number(BigInt(chainIdAnswer.result));
          } catch {
            // strict: an unparseable chain id prints as a wrong chain id, never a pass
            return null;
          }
        })()
      : null;

  if (target.readsOnly !== undefined) {
    return {
      ...target,
      answeredChainId,
      latencyMs: chainIdAnswer.ok ? chainIdAnswer.latencyMs : null,
      pass: false,
      detail: `reads only, cannot serve eth_getLogs: ${target.readsOnly}`,
    };
  }
  if (!chainIdAnswer.ok) {
    return {
      ...target,
      answeredChainId: null,
      latencyMs: null,
      pass: false,
      detail: `eth_chainId failed: ${chainIdAnswer.error ?? 'no answer'}`,
    };
  }
  if (answerIsWrong(answeredChainId, target.chainId)) {
    return {
      ...target,
      answeredChainId,
      latencyMs: chainIdAnswer.latencyMs,
      pass: false,
      detail: `wrong chain id: answered ${String(answeredChainId)}, expected ${target.chainId}`,
    };
  }

  const head = await call(target.url, 'eth_blockNumber', []);
  const latest =
    head.ok && typeof head.result === 'string' && /^0x[0-9a-fA-F]+$/.test(head.result)
      ? BigInt(head.result)
      : null;
  if (latest === null) {
    return {
      ...target,
      answeredChainId,
      latencyMs: chainIdAnswer.latencyMs,
      pass: false,
      detail: `eth_blockNumber failed: ${head.error ?? 'no block number in the answer'}`,
    };
  }

  const from = latest >= LOG_WINDOW_BLOCKS - 1n ? latest - (LOG_WINDOW_BLOCKS - 1n) : 0n;
  const logs = await call(target.url, 'eth_getLogs', [
    { address: target.pool, fromBlock: hexBlock(from), toBlock: hexBlock(latest) },
  ]);
  if (!logs.ok || !Array.isArray(logs.result)) {
    return {
      ...target,
      answeredChainId,
      latencyMs: logs.latencyMs,
      pass: false,
      detail: `eth_getLogs failed: ${logs.error ?? 'no log array in the answer'}`,
    };
  }
  return {
    ...target,
    answeredChainId,
    latencyMs: logs.latencyMs,
    pass: true,
    detail: `${LOG_WINDOW_BLOCKS} blocks over the Pool, ${logs.result.length} log(s)`,
  };
}

function answerIsWrong(answered: number | null, expected: number): boolean {
  return answered === null || answered !== expected;
}

function targets(): Target[] {
  const out: Target[] = [];
  const add = (source: string, chainId: number, url: string): void => {
    if (out.some((target) => target.chainId === chainId && target.url === url)) return;
    const readsOnly = READS_ONLY_RPC.find((entry) => entry.url === url);
    out.push({ source, chainId, url, pool: chainEntry(chainId).pool, readsOnly: readsOnly?.reason });
  };
  for (const url of splitList(DEFAULT_RPC_URL)) add('the Base default (src/config.ts)', BASE_CHAIN_ID, url);
  for (const entry of chainEntries()) {
    for (const url of splitList(entry.rpcUrl)) add(`the ${entry.name} entry (src/chains.ts)`, entry.chainId, url);
  }
  return out;
}

const rows: Row[] = [];
for (const target of targets()) rows.push(await probe(target));

console.log('');
console.log(`| endpoint | chain | latency | chain id | result |`);
console.log(`| --- | --- | --- | --- | --- |`);
for (const row of rows) {
  const latency = row.latencyMs === null ? 'no answer' : `${row.latencyMs} ms`;
  const answered = row.answeredChainId === null ? 'none' : String(row.answeredChainId);
  console.log(
    `| ${row.url} | ${row.chainId} | ${latency} | ${answered} | ${row.pass ? 'PASS' : 'FAIL'} — ${row.detail} |`,
  );
}
console.log('');

const failed = rows.filter((row) => !row.pass);
for (const row of failed) console.error(`FAIL ${row.url} from ${row.source}: ${row.detail}`);
if (failed.length > 0) {
  console.error(
    `${failed.length} of ${rows.length} endpoint(s) cannot serve the log path. ` +
      'A keeper that fails over onto one of them is blind to every liquidation in the window.',
  );
  process.exitCode = 1;
} else {
  console.log(
    `${rows.length} endpoint(s) answered eth_chainId and a ${LOG_WINDOW_BLOCKS}-block eth_getLogs over their Pool. ` +
      'Latency is one sample from this host; it is a floor, not a promise.',
  );
}
