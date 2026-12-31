// PURPOSE: Test file that checks zero liquidity guard.test for aave-keeper-base.
/**
 * Zero-liquidity pool guard.
 *
 * The cbBTC/WETH 1% pool on Ethereum mainnet read liquidity() = 0 on two hosts
 * at blocks 26692909 and 26692913 on 2026-12-23 (read 03:51:46 PST and
 * 03:52:28 PST), and its $100 quote reverted. These tests fail if that pool, or
 * any zero-liquidity pool, is ever quoted or ranked or sent into again without
 * a refusal naming the pool and the block. The pool entry stays in the config,
 * data and eyes lists, marked blocked, so it can return when liquidity returns.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  arbOpportunitySource,
  createEvmQuoteFn,
  type ArbPair,
  type EvmQuoteEnv,
} from '../src/arbitrage.js';
import { readChainPaths } from '../src/chain-paths.js';
import { ETHEREUM_EYES_PAIRS, EYES_EVM_PAIRS } from '../src/eyes.js';
import { encodePath, PathAllowlist, pathHash, sendSwapPathFor, swapPathFor } from '../src/flash.js';
import {
  BLOCKED_POOLS,
  blockedPoolFor,
  liquidityReadFailureRefusal,
  readPoolLiquidity,
  zeroLiquidityRefusal,
  type PoolLiquidityClient,
} from '../src/pool-liquidity.js';
import type { KeeperClient } from '../src/chain.js';

const ROOT = process.cwd();
const POOL_1PCT = '0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8' as const;
const POOL_005 = '0x66DD1ACc5da42502ddD469277aed509D1de22b69' as const;
const ETH_CBBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as const;
const ETH_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const;
const FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984' as const;
const BLOCK = 26_692_913n;
const PAIR = ETHEREUM_EYES_PAIRS.find((pair) => pair.id === 'ethereum:cbBTC/WETH 0.05%-1%') as ArbPair;

test('zeroLiquidityRefusal names the pool and the block, and allows positive liquidity', () => {
  const refusal = zeroLiquidityRefusal({
    pool: POOL_1PCT,
    liquidity: 0n,
    block: BLOCK,
    label: 'Uniswap V3 cbBTC/WETH 1%',
  });
  assert.ok(refusal !== undefined);
  assert.match(refusal, /zero active liquidity in pool 0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
  assert.match(refusal, /\(Uniswap V3 cbBTC\/WETH 1%\)/);
  assert.match(refusal, /at block 26692913/);
  assert.match(refusal, /route refused before ranking or send/);
  assert.equal(zeroLiquidityRefusal({ pool: POOL_1PCT, liquidity: 1n, block: BLOCK }), undefined);
  const failed = liquidityReadFailureRefusal({ pool: POOL_1PCT, block: BLOCK, reason: 'rpc down' });
  assert.match(failed, /FAILED liquidity\(\) read for pool 0xce1790BB/);
  assert.match(failed, /at block 26692913/);
  assert.match(failed, /a failed read is not zero/);
});

test('the shared quote engine refuses zero liquidity before the quoter is called, so the route is never ranked', async () => {
  let quoterCalls = 0;
  const client = {
    readContract: async (request: { address: Address; functionName: string; args?: readonly unknown[] }) => {
      if (request.functionName === 'liquidity') {
        return request.address.toLowerCase() === POOL_1PCT.toLowerCase() ? 0n : 10n ** 18n;
      }
      if (request.functionName === 'fee') {
        return request.address.toLowerCase() === POOL_1PCT.toLowerCase() ? 10_000 : 500;
      }
      quoterCalls += 1;
      return [1_005n, 0n, 0n, 120_000n];
    },
  };
  const quote = createEvmQuoteFn({
    client: client as EvmQuoteEnv['client'],
    rpcHost: 'test-host',
    blockNumber: BLOCK,
    paceMs: 0,
  });
  const leg = await quote({ pair: PAIR, venue: PAIR.venueB, tokenIn: PAIR.base, tokenOut: PAIR.quote, amountIn: 1000n });
  assert.equal(leg.ok, false, 'a zero-liquidity pool must never quote OK');
  if (!leg.ok) {
    assert.match(leg.reason, /zero active liquidity in pool 0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
    assert.match(leg.reason, /at block 26692913/);
    assert.match(leg.reason, /route refused before ranking or send/);
  }
  assert.equal(quoterCalls, 0, 'the quoter must not be called for a zero-liquidity pool');

  const failedRead = await readPoolLiquidity({
    client: {
      readContract: (async () => {
        throw new Error('rpc down');
      }) as PoolLiquidityClient['readContract'],
    },
    pool: POOL_1PCT,
    blockNumber: BLOCK,
  });
  assert.equal(failedRead.ok, false, 'a failed liquidity read is refused, never zero or permission');
  if (!failedRead.ok) assert.match(failedRead.reason, /FAILED liquidity\(\) read .*a failed read is not zero/);
});

test('arbOpportunitySource never picks a route whose venue pool has zero active liquidity', async () => {
  const client = {
    readContract: async (request: { address: Address; functionName: string }) => {
      if (request.functionName === 'liquidity') {
        return request.address.toLowerCase() === POOL_1PCT.toLowerCase() ? 0n : 10n ** 18n;
      }
      if (request.functionName === 'fee') {
        return request.address.toLowerCase() === POOL_1PCT.toLowerCase() ? 10_000 : 500;
      }
      return [1_005n, 0n, 0n, 120_000n];
    },
  };
  const scan = await arbOpportunitySource({
    pair: PAIR,
    amountIn: 1000n,
    amountInUsd: 100,
    prices: { baseUsd: 47_181.6, quoteUsd: 1520 },
    quote: createEvmQuoteFn({
      client: client as EvmQuoteEnv['client'],
      rpcHost: 'test-host',
      blockNumber: BLOCK,
      paceMs: 0,
    }),
    flashFeeBps: 5,
    gasPriceWei: 1n,
    ethUsd: 1520,
    l1FeeUsd: 0,
    slippageBps: 30,
  });
  assert.equal(scan.status, 'FAILED');
  assert.equal(scan.best, undefined, 'a zero-liquidity route must never be the best (ranked) route');
  assert.equal(scan.routes.length, 2);
  for (const route of scan.routes) {
    assert.equal(route.status, 'FAILED');
    if (route.status === 'FAILED') {
      assert.match(route.reason, /0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
      assert.match(route.reason, /block 26692913/);
      assert.match(route.reason, /zero active liquidity/);
    }
  }
});

test('the chain path builder drops the cbBTC/WETH 1% path when its pool liquidity is zero, naming the pool and block', async () => {
  const reads = {
    reservesList: async () => [ETH_CBBTC, ETH_WETH] as Address[],
    getCode: async () => '0x6000',
    symbolOf: async (address: Address) => (address.toLowerCase() === ETH_CBBTC.toLowerCase() ? 'cbBTC' : 'WETH'),
    decimalsOf: async (address: Address) => (address.toLowerCase() === ETH_CBBTC.toLowerCase() ? 8 : 18),
    getPool: async (_from: Address, _to: Address, fee: number) => (fee === 10_000 ? POOL_1PCT : POOL_005),
    liquidityOf: async (pool: Address) =>
      pool.toLowerCase() === POOL_1PCT.toLowerCase()
        ? { liquidity: 0n, block: 100n }
        : { liquidity: 10n ** 18n, block: 100n },
  };
  const { plan } = await readChainPaths({
    labels: [{ label: 'cbBTC → WETH, 1%' }, { label: 'cbBTC → WETH, 0.05%' }],
    reads,
  });
  assert.equal(plan.paths.length, 1, 'only the 0.05% path is planned');
  assert.equal(plan.paths[0]?.label, 'cbBTC → WETH, 0.05%');
  assert.equal(plan.dropped.length, 1);
  assert.equal(plan.dropped[0]?.label, 'cbBTC → WETH, 1%');
  assert.match(plan.dropped[0]?.reason ?? '', /zero active liquidity in pool 0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
  assert.match(plan.dropped[0]?.reason ?? '', /at block 100/);
});

test('swapPathFor refuses an allowlisted zero-liquidity path before send, naming the pool and block', async () => {
  const cfg = {
    swapFactory: FACTORY,
    weth: ETH_WETH,
    swapFeeTiers: [100, 500, 3000, 10000],
  };
  const bytes = encodePath([ETH_CBBTC, ETH_WETH], [10_000]);
  const allowlistRead = (async (args: { functionName: string }) => {
    assert.equal(args.functionName, 'allowedPath');
    return true;
  }) as KeeperClient['readContract'];
  const list = new PathAllowlist(
    { readContract: allowlistRead },
    '0x0000000000000000000000000000000000000002' as Address,
    [
      {
        label: 'cbBTC → WETH, 1%',
        bytes,
        hash: pathHash(bytes),
        tokenIn: ETH_CBBTC,
        tokenOut: ETH_WETH,
        fee: 10_000,
      },
    ],
  );
  await list.load();
  const zeroRead = (async (args: { functionName: string }) => {
    if (args.functionName === 'getPool') return POOL_1PCT;
    if (args.functionName === 'liquidity') return 0n;
    throw new Error(`unscripted call ${args.functionName}`);
  }) as KeeperClient['readContract'];
  const client = { getBlockNumber: async () => BLOCK, readContract: zeroRead };
  await assert.rejects(
    () => swapPathFor(client, cfg, ETH_CBBTC, ETH_WETH, list),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /zero active liquidity in pool 0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
      assert.match(message, /at block 26692913/);
      assert.match(message, /route refused before ranking or send/);
      return true;
    },
  );
  const liquidRead = (async (args: { functionName: string }) => {
    if (args.functionName === 'getPool') return POOL_1PCT;
    if (args.functionName === 'liquidity') return 10n ** 18n;
    throw new Error(`unscripted call ${args.functionName}`);
  }) as KeeperClient['readContract'];
  const liquidClient = { getBlockNumber: async () => BLOCK, readContract: liquidRead };
  assert.equal((await swapPathFor(liquidClient, cfg, ETH_CBBTC, ETH_WETH, list)).toLowerCase(), bytes.toLowerCase());
});

test('the cbBTC/WETH 1% pool entry stays recorded and marked blocked with the PT read time', () => {
  const record = blockedPoolFor(POOL_1PCT, 1);
  assert.ok(record !== undefined, 'the blocked pool record must exist');
  assert.equal(record.label, 'cbBTC → WETH, 1%');
  assert.equal(record.status, 'blocked');
  assert.match(record.reason, /zero active liquidity/);
  assert.equal(record.readAtPt, '2026-12-23 03:52:28 PST');
  assert.equal(record.firstReadAtPt, '2026-12-23 03:51:46 PST');
  assert.deepEqual([...record.blocks], [26_692_909, 26_692_913]);
  assert.ok(BLOCKED_POOLS.length >= 1);
  assert.equal(blockedPoolFor(POOL_005, 1), undefined);

  const scan = JSON.parse(readFileSync(join(ROOT, 'data/ethereum-venue-fees-2026-12-21.json'), 'utf8')) as {
    pools: Array<{ pool: string; liquidity: string; status?: string; blocked_reason?: string; blocked_read_pt?: string }>;
    blocked_pools?: Array<{ pool: string; status: string; reason: string; read_pt: string; first_read_pt: string }>;
  };
  const poolRow = scan.pools.find((row) => row.pool.toLowerCase() === POOL_1PCT.toLowerCase());
  assert.ok(poolRow !== undefined, 'the pool entry must not be deleted from the venue scan');
  assert.equal(poolRow.liquidity, '0');
  assert.equal(poolRow.status, 'blocked');
  assert.match(poolRow.blocked_reason ?? '', /zero active liquidity/);
  assert.equal(poolRow.blocked_read_pt, '2026-12-23 03:52:28 PST');
  const blocked = scan.blocked_pools?.find((row) => row.pool.toLowerCase() === POOL_1PCT.toLowerCase());
  assert.ok(blocked !== undefined, 'the blocked_pools mark must be recorded');
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.read_pt, '2026-12-23 03:52:28 PST');
  assert.equal(blocked.first_read_pt, '2026-12-23 03:51:46 PST');

  const ethConfig = readFileSync(join(ROOT, 'config/chains/ethereum.json'), 'utf8');
  assert.ok(ethConfig.includes('2026-12-23 03:52:28 PST'), 'config must record the PT read time of the block');
  assert.ok(ethConfig.includes('marked blocked'), 'config must mark the pool blocked');

  const pair = ETHEREUM_EYES_PAIRS.find((entry) => entry.id === 'ethereum:cbBTC/WETH 0.05%-1%');
  assert.ok(pair !== undefined, 'the eyes pair entry must stay recorded, not deleted');
  assert.equal(pair.venueB.pool.toLowerCase(), POOL_1PCT.toLowerCase());
  assert.ok(EYES_EVM_PAIRS.includes(pair));

  const auditPath = 'docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md';
  assert.ok(existsSync(join(ROOT, auditPath)), 'the failed-attempt audit must exist');
  const audit = readFileSync(join(ROOT, auditPath), 'utf8');
  assert.match(audit, /26692909/);
  assert.match(audit, /26692913/);
  assert.match(audit, /mainnet\.gateway\.tenderly\.co/);
  assert.match(audit, /eth-mainnet\.public\.blastapi\.io/);
  assert.match(audit, /2026-12-23 03:51:46 PST/);
  assert.match(audit, /2026-12-23 03:52:28 PST/);
  assert.match(audit, /zero active liquidity/);
  assert.match(audit, /Unexpected error/);
  assert.match(audit, /src\/pool-liquidity\.ts/);
  const index = readFileSync(join(ROOT, 'docs/INDEX.md'), 'utf8');
  assert.ok(index.includes('audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md'), 'the audit must be linked from docs/INDEX.md');
  const status = readFileSync(join(ROOT, 'docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md'), 'utf8');
  assert.ok(status.includes('docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md'), 'the audit must have a status row in the m308 report');
});

test('the pre-send guard checks a swap path the opportunity already carries, in execute and in the keeper arming path', async () => {
  const executeSrc = readFileSync(join(ROOT, 'src/execute.ts'), 'utf8');
  const keeperSrc = readFileSync(join(ROOT, 'src/keeper.ts'), 'utf8');
  const sources: [string, string][] = [['execute.ts', executeSrc], ['keeper.ts', keeperSrc]];
  for (const [name, src] of sources) {
    assert.ok(src.includes('sendSwapPathFor('), `${name} must send through the guarded sendSwapPathFor`);
    assert.ok(!/opp\.swapPath\?\.bytes \?\?/.test(src), `${name} must not skip the liquidity guard when opp.swapPath is set`);
  }
  const bytes = encodePath([ETH_CBBTC, ETH_WETH], [10_000]);
  const chosen = {
    label: 'cbBTC → WETH, 1%',
    bytes,
    hash: pathHash(bytes),
    tokenIn: ETH_CBBTC,
    tokenOut: ETH_WETH,
    fee: 10_000,
  };
  const cfg = { swapFactory: FACTORY, weth: ETH_WETH, swapFeeTiers: [100, 500, 3000, 10000] };
  const zeroRead = (async (args: { functionName: string }) => {
    if (args.functionName === 'getPool') return POOL_1PCT;
    if (args.functionName === 'liquidity') return 0n;
    throw new Error(`unscripted call ${args.functionName}`);
  }) as KeeperClient['readContract'];
  const client = { getBlockNumber: async () => BLOCK, readContract: zeroRead };
  await assert.rejects(
    () => sendSwapPathFor(client, cfg, ETH_CBBTC, ETH_WETH, undefined, chosen),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /zero active liquidity in pool 0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8/);
      assert.match(message, /at block 26692913/);
      return true;
    },
  );
});

test('the m311 measurement claim is closed done with proof, not left open', () => {
  const openWork = JSON.parse(readFileSync(join(ROOT, 'OPEN-WORK.json'), 'utf8')) as {
    items: Array<{ id: string; state: string; closed?: string; proof?: string; claim?: unknown }>;
  };
  const item = openWork.items.find((entry) => entry.id === 'measure-cbbtc-weth-1-pool-round-trip-at-a-fresh-');
  assert.ok(item !== undefined, 'the m311 measurement item must exist in OPEN-WORK.json');
  assert.equal(item.state, 'done', 'the m311 measurement claim must be closed done after the measurement and proofs landed');
  assert.ok(typeof item.closed === 'string' && item.closed.length > 0, 'the closed item must carry a closed time');
  assert.match(item.proof ?? '', /FAILED/, 'the proof must record the FAILED quote');
  assert.equal(item.claim, undefined, 'a closed item must not keep a live claim');
});
