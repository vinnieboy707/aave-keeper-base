#!/usr/bin/env node
// PURPOSE: Operator script that runs borrower buckets quotes for aave-keeper-base.
/**
 * borrower-buckets:quotes — read-only Uniswap V3 depth reads at block B1 for
 * the bucket A/B/C accounts and the reserve oracle mid gaps.
 *
 * Reads the Uniswap V3 factory pools for the reserve pairs and the reference
 * tokens (WETH, USDC, USDT), pool slot0 and liquidity, the live gas price, and
 * QuoterV2 quotes at each account's planned seized collateral size (direct and
 * via WETH, USDC or USDT). Shortfall is measured against Aave oracle value of
 * input and output, the same definition as the indicators document.
 *
 * Every read is pinned at block B1 and checkpointed under state/borrowers-buckets/.
 * Requests rotate over four paced hosts and back off on the first limit answer.
 * A failed quote stays FAILED/UNKNOWN and is never zero. No key, no signing.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import { backoffMs, isLimitError } from '../src/watch-near-core.mjs';
import {
  EXPECTED_DIGEST,
  accountPositions,
  bucketOf,
  formatLosAngelesPst,
  loadScanAndEnrich,
  lower,
  planLiquidation,
  reservesList,
} from './borrower-buckets-lib.mjs';

const ROOT = process.cwd();
const QUOTES_CHECKPOINT = 'state/borrowers-buckets/quotes-checkpoint.json';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984';
const QUOTER_V2 = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e';
const HOSTS = [
  'https://mainnet.gateway.tenderly.co',
  'https://eth.drpc.org',
  'https://eth-mainnet.public.blastapi.io',
  'https://ethereum-rpc.publicnode.com',
];
const FEE_TIERS = [100, 500, 3000, 10000];
const QUOTE_BATCH_CALLS = 100;
const ACCOUNTS_PER_CHUNK = 20;

const FACTORY_ABI = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)']);
const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
]);
const QUOTE_SINGLE_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const QUOTE_PATH_ABI = parseAbi([
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut,uint160[] sqrtPriceX96AfterList,uint32[] initializedTicksCrossedList,uint256 gasEstimate)',
]);
const MULTICALL_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));
function shortError(error) {
  const text = errorMessage(error).replace(/Request body:[\s\S]*/i, '').replace(/\s+/g, ' ').trim();
  return text.length > 220 ? `${text.slice(0, 220)}...` : text;
}

const clients = HOSTS.map((host) => ({
  host,
  client: createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) }),
  intervalMs: 120,
  nextFreeAt: 0,
  cooldownUntil: 0,
  failures: 0,
  ok: 0,
}));
let hostCursor = 0;

async function acquireHost() {
  for (;;) {
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < clients.length; offset += 1) {
      const candidate = clients[(hostCursor + offset) % clients.length];
      const readyAt = Math.max(candidate.nextFreeAt, candidate.cooldownUntil);
      if (readyAt <= now) {
        hostCursor += offset + 1;
        candidate.nextFreeAt = now + candidate.intervalMs;
        return candidate;
      }
      earliest = Math.min(earliest, readyAt);
    }
    await sleep(Math.max(5, Math.min(1000, earliest - now)));
  }
}

async function rpcCall(method, params, label) {
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = clients.length * 4;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const entry = await acquireHost();
    try {
      const value = await entry.client.request({ method, params });
      entry.ok += 1;
      entry.failures = 0;
      return { ok: true, value, host: entry.host };
    } catch (error) {
      const full = errorMessage(error);
      last = { host: entry.host, error: shortError(error) };
      if (isLimitError(full)) console.error(`LIMIT ${label} host=${entry.host} error=${last.error}; switching`);
      entry.failures += 1;
      const cooldownMs = Math.min(30_000, 3_000 * 2 ** Math.min(4, entry.failures - 1));
      entry.cooldownUntil = Date.now() + cooldownMs;
      if (!isLimitError(full)) console.error(`${label} host=${entry.host} error=${last.error} (cooldown ${cooldownMs} ms)`);
      await sleep(backoffMs(attempt));
    }
  }
  return { ok: false, host: last.host, error: last.error };
}

function encodeCall(target, abi, functionName, args = []) {
  return { target, callData: encodeFunctionData({ abi, functionName, args }) };
}

async function multiCall(blockNumber, calls, label) {
  const data = encodeFunctionData({ abi: MULTICALL_ABI, functionName: 'aggregate3', args: [calls.map((call) => ({ target: call.target, allowFailure: true, callData: call.callData }))] });
  const run = await rpcCall('eth_call', [{ to: MULTICALL3, data }, `0x${blockNumber.toString(16)}`], label);
  if (!run.ok) return { ok: false, host: run.host, error: run.error };
  try {
    const aggregate = decodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'aggregate3', data: run.value });
    if (!Array.isArray(aggregate) || aggregate.length !== calls.length) {
      throw new Error(`Multicall3 returned ${Array.isArray(aggregate) ? aggregate.length : 'non-array'} result(s) for ${calls.length} call(s)`);
    }
    return { ok: true, host: run.host, results: aggregate };
  } catch (error) {
    return { ok: false, host: run.host, error: shortError(error) };
  }
}

function checkpointWrite(state) {
  const full = join(ROOT, QUOTES_CHECKPOINT);
  mkdirSync(dirname(full), { recursive: true });
  const tmp = `${full}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state)}\n`);
  renameSync(tmp, full);
}

function pathHex(tokens, fees) {
  let out = '';
  for (let i = 0; i < tokens.length; i += 1) {
    out += tokens[i].slice(2).toLowerCase();
    if (i < fees.length) out += fees[i].toString(16).padStart(6, '0');
  }
  return `0x${out}`;
}

function pairKey(a, b) {
  const la = lower(a);
  const lb = lower(b);
  return la < lb ? `${la}:${lb}` : `${lb}:${la}`;
}

async function main() {
  const { cp, enrich, r0, r1 } = loadScanAndEnrich();
  const blockNumber = cp.b1.number;
  const blockHash = cp.b1.hash;
  const blockTimestamp = cp.b1.timestamp;
  const reserves = reservesList(enrich);
  const reserveBySymbol = new Map(reserves.map((reserve) => [reserve.symbol, reserve]));
  const WETH = reserveBySymbol.get('WETH');
  const USDC = reserveBySymbol.get('USDC');
  const USDT = reserveBySymbol.get('USDT');
  if (!WETH || !USDC || !USDT) throw new Error('FAILED WETH/USDC/USDT reserve not found');
  const refs = [WETH, USDC, USDT];
  const reserveByLower = new Map(reserves.map((reserve) => [lower(reserve.asset), reserve]));

  // Accounts in buckets A, B7, B30 and C (C candidates for ranking).
  const scan = { r0, r1 };
  const bucketCounts = {};
  const accountPlans = [];
  const planFailures = [];
  for (const address of Object.keys(enrich.accounts)) {
    const bucket = bucketOf(scan, address);
    if (bucket === 'FAILED' || bucket === 'D_zero_debt' || bucket === 'D_flat_or_rising') continue;
    bucketCounts[bucket] = (bucketCounts[bucket] ?? 0) + 1;
    const info = enrich.accounts[address];
    if (!info || info.ok !== true) {
      planFailures.push({ address, error: 'account configuration missing or FAILED' });
      continue;
    }
    const positions = accountPositions(enrich, reserves, address, info);
    const plan = planLiquidation(scan, address, positions);
    if (!plan.ok) {
      planFailures.push({ address, error: plan.error });
      continue;
    }
    accountPlans.push({ address, bucket, info, positions, plan });
  }
  console.log(`borrower-buckets:quotes: ${accountPlans.length} planned accounts, ${planFailures.length} plan failures: ${JSON.stringify(bucketCounts)}`);

  let state = existsSync(join(ROOT, QUOTES_CHECKPOINT)) ? JSON.parse(readFileSync(join(ROOT, QUOTES_CHECKPOINT), 'utf8')) : null;
  if (state === null || state.block !== blockNumber || state.digest !== EXPECTED_DIGEST) {
    state = {
      schema: 'borrower-buckets-quotes/v1',
      digest: EXPECTED_DIGEST,
      block: blockNumber,
      blockHash,
      blockTimestamp,
      readAtUtc: new Date().toISOString(),
      scans: { bucketCounts, accountCount: accountPlans.length, planFailures },
      pools: {},
      midGaps: {},
      quotes: {},
      quoteFailures: [],
    };
  }

  // ---- pool discovery ----
  if (!state.pools || Object.keys(state.pools).length === 0) {
    const pairs = new Set();
    for (const reserve of reserves) {
      for (const ref of refs) {
        if (lower(reserve.asset) !== lower(ref.asset)) pairs.add(pairKey(reserve.asset, ref.asset));
      }
    }
    for (const { plan } of accountPlans) {
      const c = plan.chosen.asset;
      const d = plan.largestDebt.asset;
      if (lower(c) !== lower(d)) {
        pairs.add(pairKey(c, d));
        for (const ref of refs) {
          const r = ref.asset;
          if (lower(c) !== lower(r)) pairs.add(pairKey(c, r));
          if (lower(d) !== lower(r)) pairs.add(pairKey(d, r));
        }
      }
    }
    const pairList = [...pairs].map((key) => key.split(':'));
    console.log(`borrower-buckets:quotes: factory lookup for ${pairList.length} pairs x ${FEE_TIERS.length} fees`);
    const calls = [];
    const meta = [];
    for (const [a, b] of pairList) {
      for (const fee of FEE_TIERS) {
        calls.push(encodeCall(FACTORY, FACTORY_ABI, 'getPool', [a, b, fee]));
        meta.push({ a, b, fee });
      }
    }
    const pools = {};
    for (let start = 0; start < calls.length; start += 350) {
      const slice = calls.slice(start, start + 350);
      const metaSlice = meta.slice(start, start + 350);
      const res = await multiCall(blockNumber, slice, `factory pools ${start}`);
      if (!res.ok) throw new Error(`FAILED factory pool lookup at ${start}: ${res.error}`);
      metaSlice.forEach((m, index) => {
        const entry = res.results[index];
        if (!entry || entry.success !== true) return;
        let pool;
        try {
          pool = decodeFunctionResult({ abi: FACTORY_ABI, functionName: 'getPool', data: entry.returnData });
        } catch (error) {
          console.error(`[borrower-buckets:quotes] getPool decode failed for fee ${m.fee}: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        if (pool && /^0x[0-9a-fA-F]{40}$/.test(pool) && !/^0x0+$/.test(pool)) {
          const token0 = lower(m.a) < lower(m.b) ? m.a : m.b;
          const token1 = lower(m.a) < lower(m.b) ? m.b : m.a;
          pools[`${lower(token0)}:${lower(token1)}:${m.fee}`] = { pool, token0, token1, fee: m.fee };
        }
      });
    }
    // slot0 and liquidity for every existing pool.
    const poolEntries = Object.values(pools);
    const stateCalls = [];
    const stateMeta = [];
    for (const entry of poolEntries) {
      stateCalls.push(encodeCall(entry.pool, POOL_ABI, 'slot0'));
      stateCalls.push(encodeCall(entry.pool, POOL_ABI, 'liquidity'));
      stateMeta.push(entry);
      stateMeta.push(entry);
    }
    for (let start = 0; start < stateCalls.length; start += 350) {
      const slice = stateCalls.slice(start, start + 350);
      const metaSlice = stateMeta.slice(start, start + 350);
      const res = await multiCall(blockNumber, slice, `pool state ${start}`);
      if (!res.ok) throw new Error(`FAILED pool state at ${start}: ${res.error}`);
      metaSlice.forEach((entry, index) => {
        const slot = entry && res.results[index];
        const key = `${lower(entry.token0)}:${lower(entry.token1)}:${entry.fee}`;
        if (index % 2 === 0) {
          try {
            const decoded = decodeFunctionResult({ abi: POOL_ABI, functionName: 'slot0', data: slot.returnData });
            pools[key].sqrtPriceX96 = decoded[0].toString();
          } catch (error) {
            console.error(`[borrower-buckets:quotes] slot0 decode failed for ${key}: ${error instanceof Error ? error.message : String(error)}`);
            pools[key].sqrtPriceX96 = null;
          }
        } else {
          try {
            const decoded = decodeFunctionResult({ abi: POOL_ABI, functionName: 'liquidity', data: slot.returnData });
            pools[key].liquidity = decoded.toString();
          } catch (error) {
            console.error(`[borrower-buckets:quotes] liquidity decode failed for ${key}: ${error instanceof Error ? error.message : String(error)}`);
            pools[key].liquidity = null;
          }
        }
      });
    }
    state.pools = pools;
    checkpointWrite(state);
    console.log(`borrower-buckets:quotes: existing pools ${poolEntries.length}, with liquidity ${poolEntries.filter((p) => BigInt(pools[`${lower(p.token0)}:${lower(p.token1)}:${p.fee}`].liquidity ?? '0') > 0n).length}`);
  } else {
    console.log(`borrower-buckets:quotes: loaded ${Object.keys(state.pools).length} pools from checkpoint`);
  }

  // ---- pool mid gaps vs Aave oracle ----
  if (!state.midGaps || Object.keys(state.midGaps).length === 0) {
    const midGaps = {};
    for (const reserve of reserves) {
      const token = lower(reserve.asset);
      let best = null;
      for (const entry of Object.values(state.pools)) {
        if (!entry.sqrtPriceX96 || !entry.liquidity || BigInt(entry.liquidity) <= 0n) continue;
        if (lower(entry.token0) !== token && lower(entry.token1) !== token) continue;
        const other = lower(entry.token0) === token ? entry.token1 : entry.token0;
        const otherReserve = reserveByLower.get(lower(other));
        if (!otherReserve) continue;
        if (!refs.some((ref) => lower(ref.asset) === lower(other))) continue;
        const liq = BigInt(entry.liquidity);
        if (best === null || liq > best.liq) best = { entry, otherReserve, liq };
      }
      if (best === null) continue;
      const { entry, otherReserve } = best;
      const token0Reserve = reserveByLower.get(lower(entry.token0));
      const token1Reserve = reserveByLower.get(lower(entry.token1));
      if (!token0Reserve || !token1Reserve) continue;
      const sqrtP = Number(BigInt(entry.sqrtPriceX96)) / 2 ** 96;
      const rawRatio = sqrtP * sqrtP;
      if (!Number.isFinite(rawRatio) || rawRatio <= 0) continue;
      const humanRatio = rawRatio * 10 ** (token0Reserve.decimals - token1Reserve.decimals);
      const p0 = Number(token0Reserve.price8) / 1e8;
      const p1 = Number(token1Reserve.price8) / 1e8;
      let implied;
      let aave;
      if (lower(token0Reserve.asset) === token) {
        implied = humanRatio * p1;
        aave = p0;
      } else {
        implied = p0 / humanRatio;
        aave = p1;
      }
      if (!Number.isFinite(implied) || aave <= 0) continue;
      const gapBps = (implied / aave - 1) * 10000;
      midGaps[token] = {
        gapBps: Math.round(gapBps * 100) / 100,
        pool: entry.pool,
        fee: entry.fee,
        ref: otherReserve.symbol,
        liquidity: entry.liquidity,
      };
    }
    state.midGaps = midGaps;
    checkpointWrite(state);
    console.log(`borrower-buckets:quotes: mid gaps computed for ${Object.keys(midGaps).length} tokens`);
  }

  // ---- gas price ----
  if (!state.gasPriceWei) {
    const run = await rpcCall('eth_gasPrice', [], 'eth_gasPrice');
    if (!run.ok) throw new Error(`FAILED eth_gasPrice: ${run.error}`);
    state.gasPriceWei = BigInt(run.value).toString();
    state.gasPriceHost = run.host;
    state.gasPriceReadAtUtc = new Date().toISOString();
    state.gasPriceBlock = blockNumber;
    checkpointWrite(state);
    console.log(`borrower-buckets:quotes: gas price ${state.gasPriceWei} wei on ${state.gasPriceHost} at block ${blockNumber}`);
  }

  // ---- quotes ----
  const pending = accountPlans.filter(({ address }) => state.quotes[address] === undefined);
  console.log(`borrower-buckets:quotes: ${pending.length} accounts still need quotes (${Object.keys(state.quotes).length} already stored)`);
  const poolFor = (a, b, fee) => {
    const la = lower(a);
    const lb = lower(b);
    const key = `${la < lb ? la : lb}:${la < lb ? lb : la}:${fee}`;
    const entry = state.pools[key];
    if (!entry || !entry.liquidity || BigInt(entry.liquidity) <= 0n) return null;
    if (!entry.sqrtPriceX96) return null;
    return entry;
  };
  const bestPoolFor = (a, b) => {
    let best = null;
    for (const fee of FEE_TIERS) {
      const entry = poolFor(a, b, fee);
      if (entry === null) continue;
      const liq = BigInt(entry.liquidity);
      if (best === null || liq > best.liq) best = { entry, liq };
    }
    return best ? best.entry : null;
  };

  for (let chunkStart = 0; chunkStart < pending.length; chunkStart += ACCOUNTS_PER_CHUNK) {
    const chunk = pending.slice(chunkStart, chunkStart + ACCOUNTS_PER_CHUNK);
    const calls = [];
    const meta = [];
    for (const item of chunk) {
      const { address, plan } = item;
      if (plan.sameAsset) continue;
      const c = plan.chosen;
      const d = plan.largestDebt;
      // Direct pools: up to two deepest fee tiers.
      const directPools = [];
      for (const fee of FEE_TIERS) {
        const entry = poolFor(c.asset, d.asset, fee);
        if (entry !== null) directPools.push({ entry, liq: BigInt(entry.liquidity) });
      }
      directPools.sort((a, b) => (b.liq > a.liq ? 1 : b.liq < a.liq ? -1 : 0));
      for (const { entry } of directPools.slice(0, 2)) {
        const callData = encodeFunctionData({
          abi: QUOTE_SINGLE_ABI,
          functionName: 'quoteExactInputSingle',
          args: [{ tokenIn: c.asset, tokenOut: d.asset, amountIn: plan.amountIn, fee: entry.fee, sqrtPriceLimitX96: 0n }],
        });
        calls.push({ target: QUOTER_V2, callData });
        meta.push({ address, kind: 'single', tokens: [c.asset, d.asset], fees: [entry.fee], route: `direct ${c.symbol}->${d.symbol} fee=${entry.fee}` });
      }
      // Two-hop through WETH, USDC or USDT when both legs have a live pool.
      for (const ref of refs) {
        if (lower(ref.asset) === lower(c.asset) || lower(ref.asset) === lower(d.asset)) continue;
        const leg1 = bestPoolFor(c.asset, ref.asset);
        const leg2 = bestPoolFor(ref.asset, d.asset);
        if (!leg1 || !leg2) continue;
        const path = pathHex([c.asset, ref.asset, d.asset], [leg1.fee, leg2.fee]);
        const callData = encodeFunctionData({ abi: QUOTE_PATH_ABI, functionName: 'quoteExactInput', args: [path, plan.amountIn] });
        calls.push({ target: QUOTER_V2, callData });
        meta.push({
          address,
          kind: 'path',
          tokens: [c.asset, ref.asset, d.asset],
          fees: [leg1.fee, leg2.fee],
          route: `${c.symbol}->${ref.symbol}(${leg1.fee})->${d.symbol}(${leg2.fee})`,
        });
      }
    }
    const byAccount = new Map(chunk.map((item) => [item.address, []]));
    if (calls.length > 0) {
      let results = null;
      for (let start = 0; start < calls.length; start += QUOTE_BATCH_CALLS) {
        const slice = calls.slice(start, start + QUOTE_BATCH_CALLS);
        const res = await multiCall(blockNumber, slice, `quotes ${chunkStart}+${start}`);
        if (!res.ok) {
          for (const item of chunk) {
            if (item.plan.sameAsset) continue;
            byAccount.get(item.address).push({ failed: true, error: res.error });
          }
          break;
        }
        results = (results ?? []).concat(res.results);
      }
      if (results) {
        results.forEach((entry, index) => {
          const m = meta[index];
          if (!entry || entry.success !== true) {
            byAccount.get(m.address).push({ failed: true, route: m.route, error: 'quote failed or reverted' });
            return;
          }
          try {
            const decoded = m.kind === 'single'
              ? decodeFunctionResult({ abi: QUOTE_SINGLE_ABI, functionName: 'quoteExactInputSingle', data: entry.returnData })
              : decodeFunctionResult({ abi: QUOTE_PATH_ABI, functionName: 'quoteExactInput', data: entry.returnData });
            const amountOut = decoded[0];
            if (amountOut <= 0n) {
              byAccount.get(m.address).push({ failed: true, route: m.route, error: 'quote returned zero' });
              return;
            }
            byAccount.get(m.address).push({ ok: true, route: m.route, tokens: m.tokens, fees: m.fees, amountOut: amountOut.toString() });
          } catch (error) {
            byAccount.get(m.address).push({ failed: true, route: m.route, error: shortError(error) });
          }
        });
      }
    }
    for (const item of chunk) {
      const { address, plan } = item;
      if (plan.sameAsset) {
        state.quotes[address] = {
          status: 'same asset (no swap)',
          best: { route: 'same asset (no swap)', shortfallBps: 0, fees: [], tokens: [plan.chosen.asset, plan.largestDebt.asset] },
          candidates: [],
        };
        continue;
      }
      const rawCandidates = byAccount.get(address) ?? [];
      const candidates = [];
      for (const candidate of rawCandidates) {
        if (!candidate.ok) continue;
        const amountOut = BigInt(candidate.amountOut);
        const valueIn = (plan.amountIn * plan.chosen.price8) / 10n ** BigInt(plan.chosen.decimals);
        const valueOut = (amountOut * plan.largestDebt.price8) / 10n ** BigInt(plan.largestDebt.decimals);
        if (valueIn <= 0n) continue;
        const shortfallBps = Math.round((Number((valueIn - valueOut) * 10000n) / Number(valueIn)) * 100) / 100;
        candidates.push({ route: candidate.route, fees: candidate.fees, tokens: candidate.tokens, amountOut: amountOut.toString(), shortfallBps });
      }
      candidates.sort((a, b) => a.shortfallBps - b.shortfallBps);
      if (candidates.length > 0) {
        state.quotes[address] = { status: 'OK', best: candidates[0], candidates };
      } else {
        const reason = rawCandidates.length === 0
          ? 'no live Uniswap V3 route found at block ' + blockNumber
          : rawCandidates.map((c) => c.error).filter(Boolean)[0] ?? 'all quote calls failed';
        state.quotes[address] = { status: 'FAILED', best: null, candidates: [], error: reason };
        state.quoteFailures.push({ address, error: reason });
      }
    }
    if (((chunkStart / ACCOUNTS_PER_CHUNK) % 10) === 0) {
      checkpointWrite(state);
      console.log(`quotes: ${Math.min(chunkStart + ACCOUNTS_PER_CHUNK, pending.length)}/${pending.length} accounts in this run, ${state.quoteFailures.length} quote failures, ${formatLosAngelesPst(new Date().toISOString())}`);
    }
  }
  state.completedAtUtc = new Date().toISOString();
  checkpointWrite(state);
  const okCount = Object.values(state.quotes).filter((q) => q.status === 'OK' || q.status === 'same asset (no swap)').length;
  const failCount = Object.values(state.quotes).filter((q) => q.status === 'FAILED').length;
  console.log(`borrower-buckets:quotes: done at ${formatLosAngelesPst(new Date().toISOString())}; accounts quoted ${Object.keys(state.quotes).length} (ok ${okCount}, FAILED ${failCount}); block ${blockNumber} (${blockHash})`);
  process.exitCode = 0;
}

main().catch((error) => {
  console.error(`borrower-buckets:quotes FAILED: ${shortError(error)}`);
  process.exitCode = 1;
});
