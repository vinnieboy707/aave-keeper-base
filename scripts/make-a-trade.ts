/**
 * Does lowering the profit floor buy volume, and could a slow keeper take it?
 *
 *   npm run make:trade
 *
 * Three measurements, all read-only, all on the free public endpoint:
 *
 *   1. every Aave V3 Base `LiquidationCall` in the last 30 days, priced with the
 *      pool's own oracle, capped at the policy's $2,500 per trade, and netted
 *      after gas and swap cost at five floors: 500, 300, 200, 100 and 50 bps;
 *   2. whether each position was still liquidatable one and two blocks later,
 *      which is the only part of this market a keeper that needs 2.9 seconds
 *      can reach;
 *   3. the venues the deployed contract can call, which is a fact about the
 *      ABI, not a measurement.
 *
 * Nothing here signs, sends or needs a key. The output is a JSON file under
 * `state/` and a table on stdout.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { keccak256, toHex } from 'viem';

/** Free, no key. The script is read-only, so the public endpoint is enough. */
const DEFAULT_RPC = 'https://base-rpc.publicnode.com';

/**
 * An HTTP endpoint only. A `wss://` value in `BASE_RPC_URL` is for the keeper's
 * socket transport, and `fetch` cannot open a websocket, so it is skipped
 * rather than reported as a network fault.
 */
function pickRpc(): string {
  const first = (process.env.BASE_RPC_URL ?? '').split(',')[0]?.trim() ?? '';
  return /^https?:\/\//i.test(first) ? first : DEFAULT_RPC;
}

const RPC = pickRpc();
const POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
const ORACLE = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156';
const DATA_PROVIDER = '0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac';

/** Base seals a block every 200 ms: 432,000 a day, the figure `src/config.ts` uses. */
const BLOCKS_PER_DAY = 432_000;
const DAYS = 30;
/**
 * Base is read in pages. The keeper's own log reader uses 2,000 blocks because
 * it must not fall behind on a busy chain; here the whole month is read once, and
 * 2,000-block pages would need 6,480 requests, which the free endpoint rate-limits.
 * A 50,000-block page is served and covers the same blocks in 260 requests.
 */
const WINDOW = 50_000;

/** Aave V3.1 added `liquidator`, which is why the topic is not the V3.0 one. */
const LIQUIDATION_CALL = 'LiquidationCall(address,address,address,uint256,uint256,address,bool)';
const LIQUIDATION_TOPIC = keccak256(toHex(LIQUIDATION_CALL));

/** Selectors from the signature, never from memory. */
const selector = (signature: string): string => keccak256(toHex(signature)).slice(0, 10);
const GET_USER_ACCOUNT_DATA = selector('getUserAccountData(address)');
const GET_ASSET_PRICE = selector('getAssetPrice(address)');
const DECIMALS = selector('decimals()');
const GET_RESERVE_CONFIG = selector('getReserveConfigurationData(address)');

/** The policy the keeper ships. */
const CAP_USD = 2_500;
const MIN_NET_USD = 5;
const MAX_GAS_USD = 60;
const FLOORS_BPS = [500, 300, 200, 100, 50];
const TIPS_GWEI = [15, 0.3];
/** Measured median gas of a successful Base liquidation (docs/PROFIT-AUDIT-REAL.md). */
const GAS_USED = 1_140_000n;
/** Measured all-in execution cost at $2,500 notional: fee plus impact. */
const SWAP_BPS = 7;
/** Positions read for the speed question. Each costs two archive calls. */
const SPEED_SAMPLE = 800;

/**
 * The free endpoint allows 1,200 requests a minute, which is 20 a second. One
 * request every 70 ms stays under it, and every worker shares the pace.
 */
const MIN_GAP_MS = 70;
let lastRequestAt = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const wait = lastRequestAt + MIN_GAP_MS - now;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Math.max(Date.now(), lastRequestAt + MIN_GAP_MS);
}

interface RawLog {
  blockNumber: string;
  topics: string[];
  data: string;
  transactionHash: string;
}

interface Liquidation {
  block: number;
  tx: string;
  collateral: string;
  debt: string;
  user: string;
  liquidator: string;
  debtRaw: bigint;
  seizedRaw: bigint;
}

interface Priced extends Liquidation {
  debtUsd: number;
  seizedUsd: number;
  bonusUsd: number;
  /** Slice of the event the $2,500 cap can cover, 0..1. */
  slice: number;
  cappedDebtUsd: number;
  cappedSeizedUsd: number;
  cappedBonusUsd: number;
  baseFeeGwei: number;
  /** Still open one, two and fifteen blocks later: 15 is the keeper's ~2.9 s. */
  speed?: { next: boolean; after: boolean; kept: boolean };
}

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  let lastError = '';
  // The free endpoint answers one request at a time without complaint and
  // refuses bursts, so a refusal is retried with a longer wait rather than
  // counted as a missing block.
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    await pace();
    try {
      const response = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      // A refused burst comes back as the words "Rate limit" and no JSON, so the
      // body is read as text and only then parsed.
      const body = await response.text();
      let payload: { result?: unknown; error?: { message?: string } };
      try {
        payload = JSON.parse(body) as { result?: unknown; error?: { message?: string } };
      } catch {
        // strict: the rate-limit text is kept in lastError and reported if every attempt fails
        lastError = `rate limited (${body.slice(0, 40)})`;
        await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
        continue;
      }
      if (payload.error !== undefined) {
        lastError = payload.error.message ?? 'rpc error';
        if (!/rate|429|timeout|busy|limit/i.test(lastError)) throw new Error(lastError);
      } else {
        return payload.result;
      }
    } catch (err) {
      // strict: the error is kept in lastError and reported if every attempt fails
      lastError = err instanceof Error ? err.message : String(err);
    }
    const rate = /rate|429|busy|limit/i.test(lastError);
    await new Promise((resolve) => setTimeout(resolve, (rate ? 4000 : 300) * attempt));
  }
  throw new Error(`${method} failed: ${lastError}`);
}

async function runPool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item === undefined) return;
      await work(item);
    }
  });
  await Promise.all(workers);
}

const big = (hex: string): bigint => BigInt(hex === '' ? '0x0' : hex);
const word = (data: string, index: number): bigint => big(`0x${data.slice(2 + index * 64, 2 + (index + 1) * 64)}`);
const addressOf = (topic: string): string => `0x${topic.slice(26)}`;
const gwei = (wei: bigint): number => Number(wei) / 1e9;

/**
 * Decimals, USD price and liquidation bonus per asset.
 *
 * The bonus comes from the pool's own reserve configuration, not from dividing
 * a seized amount by a price read today: a crash moves the collateral price, so
 * pricing an old seizure at the current price invents a bonus that never
 * existed. The bonus rate is what the pool paid, and it does not move.
 */
const assetInfo = new Map<string, { decimals: number; priceUsd: number; bonusBps: number }>();

async function loadAsset(asset: string): Promise<{ decimals: number; priceUsd: number; bonusBps: number }> {
  const cached = assetInfo.get(asset);
  if (cached !== undefined) return cached;
  const [decimalsHex, priceHex, configHex] = await Promise.all([
    rpc('eth_call', [{ to: asset, data: DECIMALS }, 'latest']),
    rpc('eth_call', [{ to: ORACLE, data: `${GET_ASSET_PRICE}${asset.slice(2).padStart(64, '0')}` }, 'latest']),
    rpc('eth_call', [{ to: DATA_PROVIDER, data: `${GET_RESERVE_CONFIG}${asset.slice(2).padStart(64, '0')}` }, 'latest']),
  ]);
  const decimals = Number(big(String(decimalsHex)));
  const priceUsd = Number(big(String(priceHex))) / 1e8;
  const liquidationBonus = Number(word(String(configHex), 3));
  const bonusBps = liquidationBonus > 10_000 ? liquidationBonus - 10_000 : 0;
  const info = { decimals, priceUsd, bonusBps };
  assetInfo.set(asset, info);
  return info;
}

function table(rows: string[][]): string {
  const widths = rows[0]?.map((_, column) => Math.max(...rows.map((row) => (row[column] ?? '').length))) ?? [];
  return rows
    .map((row, index) => {
      const line = `| ${row.map((cell, column) => (cell ?? '').padEnd(widths[column] ?? 0)).join(' | ')} |`;
      if (index !== 0) return line;
      return `${line}\n| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`;
    })
    .join('\n');
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  const low = sorted[middle - 1] ?? high;
  return sorted.length % 2 === 1 ? high : (low + high) / 2;
}

async function main(): Promise<void> {
  const started = Date.now();
  console.log(`rpc: ${new URL(RPC).host}`);
  const chainId = Number(big(String(await rpc('eth_chainId', []))));
  if (chainId !== 8453) throw new Error(`refusing to measure chain ${chainId}: this is Base (8453)`);
  const head = Number(big(String(await rpc('eth_blockNumber', []))));
  const from = head - DAYS * BLOCKS_PER_DAY;
  const headBlock = (await rpc('eth_getBlockByNumber', [`0x${head.toString(16)}`, false])) as {
    baseFeePerGas?: string;
  };
  const todayBaseFeeGwei = gwei(big(headBlock.baseFeePerGas ?? '0x0'));
  console.log(`window: blocks ${from}..${head} (${DAYS} days), head base fee ${todayBaseFeeGwei.toFixed(4)} gwei`);
  console.log(`topic:  ${LIQUIDATION_TOPIC} (${LIQUIDATION_CALL})`);

  // --- 1. Every liquidation in the window ------------------------------------
  const windows: number[] = [];
  for (let start = from; start <= head; start += WINDOW) windows.push(start);
  const CACHE = 'state/make-a-trade-logs.json';
  const cached = existsSync(CACHE)
    ? (JSON.parse(readFileSync(CACHE, 'utf8')) as { from: number; to: number; logs: RawLog[] })
    : undefined;
  const reuse = cached !== undefined && Math.abs(cached.from - from) < 5_000 && Math.abs(cached.to - head) < 5_000;
  const logs: RawLog[] = reuse && cached !== undefined ? cached.logs : [];
  const failed: number[] = [];
  const scan = async (start: number): Promise<void> => {
    const end = Math.min(start + WINDOW - 1, head);
    try {
      const result = (await rpc('eth_getLogs', [
        {
          fromBlock: `0x${start.toString(16)}`,
          toBlock: `0x${end.toString(16)}`,
          address: POOL,
          topics: [LIQUIDATION_TOPIC],
        },
      ])) as RawLog[];
      for (const log of result) logs.push(log);
    } catch (err) {
      failed.push(start);
      if (failed.length <= 3) console.log(`  retrying ${start}..${end}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  let done = 0;
  const total = windows.length;
  const ticking = async (start: number): Promise<void> => {
    await scan(start);
    done += 1;
    if (done % 50 === 0) console.log(`  ${done}/${total} pages, ${logs.length} liquidation(s)`);
  };
  if (reuse) {
    console.log(`logs: ${logs.length} liquidation(s) reused from ${CACHE}`);
  }
  await runPool(reuse ? [] : windows, 2, ticking);
  // Second pass, one at a time: a window the endpoint refused is a block range
  // nobody read, and a count that skips it is a floor pretending to be a total.
  if (failed.length > 0) {
    const again = [...failed];
    failed.length = 0;
    console.log(`  second pass over ${again.length} window(s)`);
    await runPool(again, 1, async (start) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await scan(start);
    });
  }
  if (!reuse) {
    mkdirSync('state', { recursive: true });
    writeFileSync(CACHE, `${JSON.stringify({ from, to: head, logs })}\n`);
  }
  const blind = failed.length;
  const blindBlocks = blind * WINDOW;
  console.log(`logs: ${logs.length} liquidation(s) in ${windows.length} windows, ${blind} window(s) unread (${blindBlocks} blocks)`);

  const events: Liquidation[] = logs.map((log) => ({
    block: Number(big(log.blockNumber)),
    tx: log.transactionHash,
    collateral: addressOf(log.topics[1] ?? '0x'),
    debt: addressOf(log.topics[2] ?? '0x'),
    user: addressOf(log.topics[3] ?? '0x'),
    liquidator: `0x${word(log.data, 2).toString(16).padStart(40, '0')}`,
    debtRaw: word(log.data, 0),
    seizedRaw: word(log.data, 1),
  }));

  // --- 2. Price, cap and cost each event ------------------------------------
  const priced: Priced[] = [];
  for (const event of events) {
    const collateral = await loadAsset(event.collateral);
    const debt = await loadAsset(event.debt);
    // Debt assets on this pool are stable (USDC, USDbC, GHO, EURC), so pricing
    // the debt at today's price is safe to well under one percent. The bonus is
    // the rate the pool paid, times that debt.
    const debtUsd = (Number(event.debtRaw) / 10 ** debt.decimals) * debt.priceUsd;
    const bonusUsd = (debtUsd * collateral.bonusBps) / 10_000;
    const seizedUsd = debtUsd + bonusUsd;
    if (!Number.isFinite(debtUsd) || !Number.isFinite(bonusUsd) || debtUsd <= 0) continue;
    const slice = Math.min(1, CAP_USD / debtUsd);
    priced.push({
      ...event,
      debtUsd,
      seizedUsd,
      bonusUsd,
      slice,
      cappedDebtUsd: debtUsd * slice,
      cappedSeizedUsd: seizedUsd * slice,
      cappedBonusUsd: bonusUsd * slice,
      baseFeeGwei: 0,
    });
  }

  // The base fee of each event's own block: the cost when the race happened,
  // not the cost on the quiet chain we are reading from.
  const blocks = [...new Set(priced.map((event) => event.block))];
  const fees = new Map<number, number>();
  await runPool(blocks, 2, async (block) => {
    const header = (await rpc('eth_getBlockByNumber', [`0x${block.toString(16)}`, false])) as {
      baseFeePerGas?: string;
    };
    fees.set(block, gwei(big(header.baseFeePerGas ?? '0x0')));
  });
  for (const event of priced) event.baseFeeGwei = fees.get(event.block) ?? 0;

  // --- 3. Speed: was the position still open one and two blocks later? ------
  const step = Math.max(1, Math.floor(priced.length / SPEED_SAMPLE));
  const sample = priced.filter((_, index) => index % step === 0).slice(0, SPEED_SAMPLE);
  let nextOpen = 0;
  let afterOpen = 0;
  let keptOpen = 0;
  let read = 0;
  await runPool(sample, 3, async (event) => {
    const openAt = async (block: number): Promise<boolean> => {
      const data = `${GET_USER_ACCOUNT_DATA}${event.user.slice(2).padStart(64, '0')}`;
      const result = String(await rpc('eth_call', [{ to: POOL, data }, `0x${block.toString(16)}`]));
      const debtBase = word(result, 1);
      const health = word(result, 5);
      return debtBase > 0n && health < 10n ** 18n;
    };
    try {
      const one = await openAt(event.block + 1);
      const two = await openAt(event.block + 2);
      // 15 blocks is 3 seconds on Base: the keeper's measured detect-to-send path.
      const kept = await openAt(event.block + 15);
      read += 1;
      if (one) nextOpen += 1;
      if (two) afterOpen += 1;
      if (kept) keptOpen += 1;
      event.speed = { next: one, after: two, kept };
    } catch (err) {
      console.warn(
        `make-a-trade: archive read failed for ${event.user} at block ${event.block}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
  console.log(`speed: ${read}/${sample.length} positions read at block+1 and block+2`);

  // --- 4. Buckets ------------------------------------------------------------
  // ETH is priced once, from the same oracle, so every row uses one rate.
  const ethPrice = (await loadAsset('0x4200000000000000000000000000000000000006')).priceUsd;
  const gasUsd = (baseFee: number, tipGwei: number): number =>
    (baseFee + tipGwei) * 1e-9 * Number(GAS_USED) * ethPrice;
  const swapUsd = (seized: number): number => (seized * SWAP_BPS) / 10_000;

  const bucket = (
    floorBps: number,
    tipGwei: number,
    baseFeeOf: (event: Priced) => number,
    list: readonly Priced[] = priced,
  ) => {
    const nets: number[] = [];
    for (const event of list) {
      const gas = gasUsd(baseFeeOf(event), tipGwei);
      const net = event.cappedBonusUsd - swapUsd(event.cappedSeizedUsd) - gas;
      const floor = (event.cappedSeizedUsd * floorBps) / 10_000;
      if (net >= floor && net >= MIN_NET_USD && gas <= MAX_GAS_USD) nets.push(net);
    }
    return { count: nets.length, median: median(nets) };
  };

  const rows: string[][] = [['floor', 'clears (own block gas)', 'median net $', 'clears (today gas)', 'median net $', 'clears 0.3 gwei tip', 'median net $']];
  for (const floor of FLOORS_BPS) {
    const own = bucket(floor, TIPS_GWEI[0] ?? 15, (event) => event.baseFeeGwei);
    const today = bucket(floor, TIPS_GWEI[0] ?? 15, () => todayBaseFeeGwei);
    const quiet = bucket(floor, TIPS_GWEI[1] ?? 0.3, () => todayBaseFeeGwei);
    rows.push([
      `${floor} bps`,
      String(own.count),
      own.median.toFixed(0),
      String(today.count),
      today.median.toFixed(0),
      String(quiet.count),
      quiet.median.toFixed(0),
    ]);
  }
  console.log(`\n${table(rows)}\n`);

  // The only events a keeper that needs seconds can reach: the ones still open
  // when the next block starts. The sample is scaled to the month.
  const winnable = priced.filter((event) => event.speed?.next === true);
  const scale = read === 0 ? 0 : priced.length / read;
  const winRows: string[][] = [['floor', 'winnable in sample', 'per month', 'median net $']];
  for (const floor of FLOORS_BPS) {
    const result = bucket(floor, TIPS_GWEI[0] ?? 15, (event) => event.baseFeeGwei, winnable);
    winRows.push([
      `${floor} bps`,
      String(result.count),
      String(Math.round(result.count * scale)),
      result.median.toFixed(0),
    ]);
  }
  console.log('winnable: still liquidatable at the next block, own-block gas, 15 gwei tip');
  console.log(`${table(winRows)}\n`);

  const bonusOnCap = priced.reduce((sum, event) => sum + Math.max(0, event.cappedBonusUsd), 0);
  console.log(`events: ${priced.length}; gross bonus inside the $2,500 cap: $${bonusOnCap.toFixed(0)}`);
  console.log(`distinct liquidators: ${new Set(events.map((event) => event.liquidator)).size}`);
  console.log(
    `still liquidatable: block+1 ${nextOpen}/${read}, block+2 ${afterOpen}/${read}, block+15 (the keeper's 2.9 s) ${keptOpen}/${read}`,
  );
  console.log(`ETH price used: $${ethPrice.toFixed(2)}; gas ${GAS_USED} at tip ${TIPS_GWEI[0]} gwei; swap ${SWAP_BPS} bps`);

  const output = {
    measuredAt: new Date().toISOString(),
    rpcHost: new URL(RPC).host,
    window: { fromBlock: from, toBlock: head, days: DAYS, blindWindows: blind, blindBlocks },
    todayBaseFeeGwei,
    ethPriceUsd: ethPrice,
    constants: { capUsd: CAP_USD, minNetUsd: MIN_NET_USD, maxGasUsd: MAX_GAS_USD, gasUsed: String(GAS_USED), swapBps: SWAP_BPS, tipsGwei: TIPS_GWEI },
    events: priced.length,
    grossBonusOnCapUsd: Number(bonusOnCap.toFixed(2)),
    distinctLiquidators: new Set(events.map((event) => event.liquidator)).size,
    speed: {
      sample: sample.length,
      read,
      liquidatableNextBlock: nextOpen,
      liquidatableAfterNext: afterOpen,
      liquidatableAfterFifteen: keptOpen,
    },
    buckets: FLOORS_BPS.map((floor) => ({
      floorBps: floor,
      ownBlockGas: bucket(floor, TIPS_GWEI[0] ?? 15, (event) => event.baseFeeGwei),
      todayGas: bucket(floor, TIPS_GWEI[0] ?? 15, () => todayBaseFeeGwei),
      quietTip: bucket(floor, TIPS_GWEI[1] ?? 0.3, () => todayBaseFeeGwei),
    })),
    perMonth: {
      note: 'the window is 30 days, so the counts above are already per month',
      liquidatableNextBlock: read === 0 ? null : (nextOpen / read) * priced.length,
      liquidatableAfterNext: read === 0 ? null : (afterOpen / read) * priced.length,
      liquidatableAfterFifteen: read === 0 ? null : (keptOpen / read) * priced.length,
      winnableSample: winnable.length,
      winnableBuckets: FLOORS_BPS.map((floor) => ({
        floorBps: floor,
        ...bucket(floor, TIPS_GWEI[0] ?? 15, (event) => event.baseFeeGwei, winnable),
        perMonth: Math.round(bucket(floor, TIPS_GWEI[0] ?? 15, (event) => event.baseFeeGwei, winnable).count * scale),
      })),
    },
    why: blind > 0 ? `${blind} window(s) were never read; every count is a floor, not a total` : 'every block in the window was read',
    seconds: Math.round((Date.now() - started) / 1000),
  };
  mkdirSync('state', { recursive: true });
  writeFileSync('state/make-a-trade.json', `${JSON.stringify(output, null, 2)}\n`);
  console.log(`wrote state/make-a-trade.json in ${output.seconds}s`);
}

main().catch((err: unknown) => {
  console.error(`measurement failed on ${new URL(RPC).host}:`, err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
