// PURPOSE: Test file that checks price hook.test for aave-keeper-base.
/**
 * The price hook: one alert per crossing, a loud 12 h hold, a loud fallback to
 * polling when the socket dies, FAILED reads that are never zero, and a send
 * path that still refuses a wrong chain, a wrong operator and a failed
 * simulation. Every test here fails when its guard is removed.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { decodeFunctionData, encodeFunctionResult, parseAbi, type Address, type Hex } from 'viem';
import { dataProviderAbi } from '../src/abi.js';
import { MULTICALL3 } from '../src/oracle-batch.js';
import type { AccountData, Opportunity } from '../src/market.js';
import { freshState, loadPolicy } from '../src/policy.js';
import { act } from '../src/execute.js';
import { encodePath } from '../src/flash.js';
import {
  AlertRepeatGuard,
  PRICE_ALERT_REPEAT_MS,
  PriceFeed,
  PriceHook,
  WATCHLIST_FILE,
  accountsDependingOn,
  buildDependencies,
  exposureKey,
  formatOptimalRange,
  hookSendRefusal,
  loadAlertGuard,
  loadWatchlistFile,
  optimalRange,
  readExposureBatch,
  readPriceSourcesBatched,
  readWatchlist,
  saveAlertGuard,
  watchlistChainRefusal,
  type OptimalDetail,
  type PriceSocket,
  type PriceTimers,
} from '../src/price-hook.js';

const USER = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x2222222222222222222222222222222222222222' as Address;
const ASSET_C = '0x3333333333333333333333333333333333333333' as Address;
const ASSET_D = '0x4444444444444444444444444444444444444444' as Address;
const SOURCE = '0x5555555555555555555555555555555555555555' as Address;
const CONTRACT = '0x6666666666666666666666666666666666666666' as Address;
const NOW = 1_700_000_000_000;

const RANGE = {
  healthFactor: 0.98,
  debtUsd: 1_000_000,
  netUsd: 42,
  floorUsd: 5,
  floorBps: 10,
  route: true,
};

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: USER,
    healthFactor: 0.985,
    debtAsset: { symbol: 'WETH', address: ASSET_D },
    collateralAsset: { symbol: 'USDC', address: ASSET_C },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 500_000,
    bonusBps: 500,
    grossBonusUsd: 25_000,
    gasUsd: 1,
    slippageUsd: 150,
    netUsd: 120,
    walletBalance: 0n,
    affordable: false,
    ...overrides,
  };
}

function lines() {
  const entries: { level: string; message: string }[] = [];
  return {
    entries,
    log: {
      info: (message: string) => entries.push({ level: 'info', message }),
      warn: (message: string) => entries.push({ level: 'warn', message }),
      error: (message: string) => entries.push({ level: 'error', message }),
      all: () => entries.map((entry) => entry.message).join('\n'),
    },
  };
}

function fakeTimers(): {
  timers: PriceTimers;
  intervals: (() => void)[];
  timeouts: { handler: () => void; ms: number }[];
  tickIntervals: () => Promise<void>;
} {
  const intervals: (() => void)[] = [];
  const timeouts: { handler: () => void; ms: number }[] = [];
  const now = 1_000;
  return {
    intervals,
    timeouts,
    timers: {
      setTimeout: (handler, ms) => {
        timeouts.push({ handler, ms });
        return timeouts.length;
      },
      clearTimeout: () => undefined,
      setInterval: (handler) => {
        intervals.push(handler);
        return intervals.length;
      },
      clearInterval: () => undefined,
      now: () => now,
    },
    tickIntervals: async () => {
      for (const handler of intervals) handler();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

interface FakeSocket extends PriceSocket {
  open(): void;
  message(data: string): void;
  closeEvent(): void;
  errorEvent(message: string): void;
  sent: string[];
}

function fakeSocket(): FakeSocket {
  let onOpen: () => void = () => undefined;
  let onMessage: (data: string) => void = () => undefined;
  let onClose: () => void = () => undefined;
  let onError: (message: string) => void = () => undefined;
  const sent: string[] = [];
  return {
    sent,
    onOpen: (handler) => {
      onOpen = handler;
    },
    onMessage: (handler) => {
      onMessage = handler;
    },
    onClose: (handler) => {
      onClose = handler;
    },
    onError: (handler) => {
      onError = handler;
    },
    send: (data) => sent.push(data),
    close: () => undefined,
    open: () => onOpen(),
    message: (data) => onMessage(data),
    closeEvent: () => onClose(),
    errorEvent: (message) => onError(message),
  };
}

describe('the optimal range condition', () => {
  it('fires at or below health 1.00 with debt, a route and net at the floor', () => {
    const at = optimalRange({ ...RANGE, healthFactor: 1 });
    assert.equal(at.inRange, true, 'health exactly 1.00 is the start of the range');
    assert.equal(at.line, 'optimal range: health 1.0000, debt $1000000.00, net $42.00, floor $5.00 (10 bps)');
    assert.equal(optimalRange(RANGE).inRange, true);
    assert.equal(optimalRange({ ...RANGE, netUsd: 5 }).inRange, true, 'equality clears the floor');
  });

  it('refuses above 1.00, no debt, no route, and net below the floor, naming why', () => {
    assert.equal(optimalRange({ ...RANGE, healthFactor: 1.0001 }).inRange, false);
    assert.match(optimalRange({ ...RANGE, healthFactor: 1.0001 }).reason ?? '', /above 1\.00/);
    assert.equal(optimalRange({ ...RANGE, debtUsd: 0 }).inRange, false);
    assert.match(optimalRange({ ...RANGE, debtUsd: 0 }).reason ?? '', /no debt/);
    assert.equal(optimalRange({ ...RANGE, route: false }).inRange, false);
    assert.match(optimalRange({ ...RANGE, floorUsd: 5, netUsd: 4.99 }).reason ?? '', /below the floor/);
    assert.equal(formatOptimalRange(RANGE), optimalRange(RANGE).line);
  });
});

describe('a crossing below 1.00 fires once', () => {
  it('alerts once, logs the optimal range, pushes the hot list and triggers the send path', async () => {
    let now = NOW;
    const log = lines();
    const guard = new AlertRepeatGuard();
    const alerts: { line: string; detail: OptimalDetail }[] = [];
    const crossings: Address[] = [];
    const audits: Record<string, unknown>[] = [];
    let sends = 0;
    let saved = 0;
    const hook = new PriceHook({
      chainId: 1,
      dependencies: new Map([[ASSET_C.toLowerCase(), [USER]]]),
      block: () => 26_625_100,
      readAccount: async () => ({ healthFactor: 0.985, debtUsd: 500_000 }),
      quote: async () => opportunity(),
      floorUsd: () => 5,
      floorBps: () => 10,
      guard,
      saveGuard: () => {
        saved += 1;
      },
      now: () => now,
      log: log.log,
      onCrossing: ({ user }) => crossings.push(user),
      alert: (line, detail) => alerts.push({ line, detail }),
      audit: (event) => audits.push(event),
      onOptimal: async () => {
        sends += 1;
      },
    });

    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts.length, 1, 'one alert for the crossing');
    assert.equal(sends, 1, 'the existing send path is triggered once');
    assert.deepEqual(crossings, [USER], 'the account enters the hot list');
    assert.equal(saved, 1, 'the 12 h guard is written');
    const expectedLine = 'optimal range: health 0.9850, debt $500000.00, net $120.00, floor $5.00 (10 bps)';
    assert.equal(alerts[0]?.line, expectedLine);
    assert.match(log.log.all(), new RegExp(`price hook: ${expectedLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.ok(audits.some((event) => event.event === 'price-hook' && event.user === USER));

    // A second tick inside the window is a repeat: no second alert, no second
    // trigger, and the hold is said loudly with its reason.
    now += 60_000;
    await hook.onPrices([ASSET_C], 'poll');
    assert.equal(alerts.length, 1, 'a re-cross within 12 h is suppressed');
    assert.equal(sends, 1, 'the trigger is held with the alert');
    assert.match(log.log.all(), /alert HELD BACK for 0x1111/);
    assert.match(log.log.all(), /inside the 12 h repeat guard/);
    assert.ok(audits.some((event) => event.event === 'price-hook-held' && event.user === USER));
    assert.equal(hook.stats.held, 1);

    // After the 12 h window the same account can fire again.
    now += PRICE_ALERT_REPEAT_MS + 1;
    await hook.onPrices([ASSET_C], 'poll');
    assert.equal(alerts.length, 2, 'the guard expires after 12 h');
    assert.equal(sends, 2);
  });

  it('a priority account at 0.999 in live mode calls the live send, not only an alert', async () => {
    const priority = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
    const log = lines();
    const cfg = { chainId: 1, poolAddress: CONTRACT, gasLimit: 2_500_000n, dryRun: false } as never;
    const bid = {
      maxFeePerGas: 1_000_000n,
      maxPriorityFeePerGas: 100_000n,
      worstCaseGasUsd: 1,
      worstCaseNetUsd: 100,
      ethUsd: 1_474.87,
    };
    const client = {
      getChainId: async () => 1,
      getCode: async () => '0x6000' as Hex,
      getTransactionCount: async () => 7,
      getBalance: async () => 10n ** 18n,
      call: async () => ({ data: '0x' as Hex }),
      readContract: async (args: { functionName: string }) => {
        if (args.functionName === 'allowance') return 10n ** 30n;
        if (args.functionName === 'getL1Fee') return 0n;
        throw new Error(`unscripted read ${args.functionName}`);
      },
      simulateContract: async () => ({ request: { to: CONTRACT, data: '0x' as Hex } }),
      waitForTransactionReceipt: async () => ({ status: 'success' }),
    } as never;
    const writes: string[] = [];
    const wallet = {
      account: { address: USER },
      writeContract: async () => {
        writes.push('sent');
        return `0x${'ab'.repeat(32)}` as Hex;
      },
    } as never;
    let alerts = 0;
    const sends: Address[] = [];
    const send = async (opp: Opportunity): Promise<void> => {
      sends.push(opp.user);
      // This case exercises the direct live send path; the default policy requires flash funding.
      await act(cfg, client, wallet, { policy: { ...loadPolicy(), requireFlashFunding: false }, state: freshState(0) }, opp, true, bid);
    };
    const hook = new PriceHook({
      chainId: 1,
      dependencies: new Map([[ASSET_C.toLowerCase(), [priority]]]),
      readAccount: async (user) => {
        assert.equal(user, priority);
        return { healthFactor: 0.999, debtUsd: 500_000 };
      },
      quote: async () => opportunity({ user: priority, healthFactor: 0.999, affordable: true }),
      floorUsd: () => 5,
      floorBps: () => 10,
      guard: new AlertRepeatGuard(),
      now: () => NOW,
      log: log.log,
      alert: () => {
        alerts += 1;
      },
      onOptimal: (opp) => send(opp),
    });
    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts, 1, 'the crossing still alerts');
    assert.deepEqual(sends, [priority], 'the live mode send function is called');
    assert.equal(writes.length, 1, 'the live send reaches writeContract');
  });

  it('a priority account at 0.999 in live flash mode reaches actFlash and writeContract, not a log', async () => {
    // Commit 1555927 proved the direct path only: its cfg had no flashLiquidator.
    // This test uses the flash-loan path mainnet runs.
    const priority = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
    const flash = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as Address;
    const log = lines();
    const cfg = {
      chainId: 1,
      flashLiquidator: flash,
      poolAddress: CONTRACT,
      swapFactory: '0x8888888888888888888888888888888888888888' as Address,
      gasLimit: 2_500_000n,
      dryRun: false,
    } as never;
    const bid = {
      maxFeePerGas: 1_000_000n,
      maxPriorityFeePerGas: 100_000n,
      worstCaseGasUsd: 1,
      worstCaseNetUsd: 100,
      ethUsd: 1_474.87,
    };
    const simulations: { address?: Address; functionName?: string }[] = [];
    const client = {
      getChainId: async () => 1,
      getBlockNumber: async () => 100n,
      getCode: async () => '0x6000' as Hex,
      getTransactionCount: async () => 7,
      getBalance: async () => 10n ** 18n,
      call: async () => ({ data: '0x' as Hex }),
      readContract: async (args: { functionName: string }) => {
        if (args.functionName === 'getL1Fee') return 0n;
        if (args.functionName === 'operator') return USER;
        if (args.functionName === 'getPool') return '0x7777777777777777777777777777777777777777' as Address;
        if (args.functionName === 'liquidity') return 10n ** 18n;
        if (args.functionName === 'balanceOf') return 10n ** 30n;
        throw new Error(`unscripted read ${args.functionName}`);
      },
      simulateContract: async (args: { address?: Address; functionName?: string }) => {
        simulations.push(args);
        return { request: { to: args.address, functionName: args.functionName, data: '0x' as Hex } };
      },
    } as never;
    const writes: { to?: Address; functionName?: string }[] = [];
    const wallet = {
      account: { address: USER },
      writeContract: async (request: { to?: Address; functionName?: string }) => {
        writes.push(request);
        return `0x${'ab'.repeat(32)}` as Hex;
      },
    } as never;
    const allowlist = {
      resolve: () => ({
        label: 'USDC → WETH, 0.05%',
        bytes: encodePath([ASSET_C, ASSET_D], [500]),
        hash: '0x00' as Hex,
        tokenIn: ASSET_C,
        tokenOut: ASSET_D,
        fee: 500,
      }),
    } as never;
    let alerts = 0;
    const sends: Address[] = [];
    const send = async (opp: Opportunity): Promise<void> => {
      sends.push(opp.user);
      await act(cfg, client, wallet, { policy: loadPolicy(), state: freshState(0) }, opp, true, bid, allowlist);
    };
    const hook = new PriceHook({
      chainId: 1,
      dependencies: new Map([[ASSET_C.toLowerCase(), [priority]]]),
      readAccount: async (user) => {
        assert.equal(user, priority);
        return { healthFactor: 0.999, debtUsd: 500_000 };
      },
      quote: async () => opportunity({ user: priority, healthFactor: 0.999, affordable: true, loanSource: 'balancer-v2' }),
      floorUsd: () => 5,
      floorBps: () => 10,
      guard: new AlertRepeatGuard(),
      now: () => NOW,
      log: log.log,
      alert: () => {
        alerts += 1;
      },
      onOptimal: (opp) => send(opp),
    });
    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts, 1, 'the crossing still alerts');
    assert.deepEqual(sends, [priority], 'the live mode send function is called');
    assert.equal(simulations.length, 1, 'actFlash simulates liquidate on the configured contract');
    assert.equal(simulations[0]?.address, flash);
    assert.equal(simulations[0]?.functionName, 'liquidate');
    assert.equal(writes.length, 1, 'the flash send calls writeContract; a log line alone is not a send');
    assert.equal(writes[0]?.to, flash, 'the transaction targets FlashLiquidator, not the pool');
    assert.equal(writes[0]?.functionName, 'liquidate');
  });

  it('does not fire for health above 1.00, a missing route or net below the floor', async () => {
    const log = lines();
    let account: AccountData = { healthFactor: 1.01, debtUsd: 500_000 };
    let quote: Opportunity | undefined = opportunity();
    let alerts = 0;
    let sends = 0;
    const hook = new PriceHook({
      chainId: 1,
      dependencies: new Map([[ASSET_C.toLowerCase(), [USER]]]),
      readAccount: async () => account,
      quote: async () => quote,
      floorUsd: () => 5,
      floorBps: () => 10,
      guard: new AlertRepeatGuard(),
      now: () => NOW,
      log: log.log,
      alert: () => {
        alerts += 1;
      },
      onOptimal: async () => {
        sends += 1;
      },
    });
    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts, 0, 'health above 1.00 is not a crossing');

    account = { healthFactor: 0.98, debtUsd: 500_000 };
    quote = undefined;
    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts, 0, 'no allowed route means no cross');
    assert.match(log.log.all(), /not in the optimal range — no allowed route exists/);

    quote = opportunity({ netUsd: 3 });
    await hook.onPrices([ASSET_C], 'ws');
    assert.equal(alerts, 0, 'net below the keeper floor is not a crossing');
    assert.match(log.log.all(), /below the floor/);
    assert.equal(sends, 0);
  });

  it('reads the accounts that depend on the moved reserve only, and logs a failed read as FAILED', async () => {
    const reads: Address[] = [];
    const log = lines();
    let failFor: Address | undefined = USER;
    const hook = new PriceHook({
      chainId: 1,
      dependencies: new Map([
        [ASSET_C.toLowerCase(), [USER]],
        [ASSET_D.toLowerCase(), [OTHER]],
      ]),
      readAccount: async (user) => {
        reads.push(user);
        if (user === failFor) throw new Error('the host refused eth_call');
        return { healthFactor: 1.2, debtUsd: 1 };
      },
      quote: async () => opportunity(),
      floorUsd: () => 5,
      floorBps: () => 10,
      guard: new AlertRepeatGuard(),
      now: () => NOW,
      log: log.log,
      alert: () => undefined,
      onOptimal: async () => undefined,
    });
    await hook.onPrices([ASSET_C], 'poll');
    assert.deepEqual(reads, [USER], 'only the account holding the moved reserve is read');
    assert.match(log.log.all(), /health read FAILED for 0x1111[\s\S]*never treated as zero/);

    reads.length = 0;
    failFor = undefined;
    await hook.onPrices([ASSET_D], 'poll');
    assert.deepEqual(reads, [OTHER]);
  });
});

describe('the watchlist, the holdings map and the repeat file', () => {
  it('reads the committed mainnet watchlist and refuses another chain', () => {
    const loaded = loadWatchlistFile(WATCHLIST_FILE);
    assert.equal(loaded.ok, true, loaded.ok ? '' : loaded.reason);
    if (!loaded.ok) return;
    assert.equal(loaded.watchlist.chainId, 1);
    assert.ok(loaded.watchlist.accounts.length > 0);
    assert.match(watchlistChainRefusal(loaded.watchlist, 8453) ?? '', /chain 1, but this keeper runs on chain 8453/);
    assert.equal(watchlistChainRefusal(loaded.watchlist, 1), undefined);
    assert.equal(readWatchlist('not json').ok, false);
    assert.equal(readWatchlist(JSON.stringify({ chain: { id: 1 }, pool: CONTRACT, accounts: [] })).ok, false);
  });

  it('maps reserves to the accounts that hold them, and refuses a partial map', async () => {
    const mapped = await buildDependencies({
      accounts: [USER, OTHER],
      reserves: [ASSET_C, ASSET_D],
      readExposure: async (asset, user) => {
        if (asset === ASSET_C && user === USER) {
          return { aToken: 0n, stableDebt: 0n, variableDebt: 10n, usageAsCollateral: false };
        }
        if (asset === ASSET_D && user === OTHER) {
          return { aToken: 10n, stableDebt: 0n, variableDebt: 0n, usageAsCollateral: true };
        }
        return { aToken: 0n, stableDebt: 0n, variableDebt: 0n, usageAsCollateral: false };
      },
      log: { warn: () => undefined },
    });
    assert.equal(mapped.ok, true);
    if (!mapped.ok) return;
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_C]), [USER]);
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_D]), [OTHER]);
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_C, ASSET_D]), [USER, OTHER]);
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_C, ASSET_C]), [USER], 'an account is returned once');

    const log = lines();
    const failed = await buildDependencies({
      accounts: [USER],
      reserves: [ASSET_C],
      readExposure: async () => {
        throw new Error('reserve read refused');
      },
      log: { warn: (line) => log.log.warn(line) },
    });
    assert.equal(failed.ok, false, 'a partial holdings map is refused, never read as no holdings');
    if (!failed.ok) {
      assert.equal(failed.failed, 1);
      assert.match(failed.reason, /FAILED/);
    }
    assert.match(log.log.all(), /reserve read FAILED/);
  });

  const aggregate3Abi = parseAbi([
    'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  ]);
  const sourceAbi = parseAbi(['function getSourceOfAsset(address asset) view returns (address)']);
  function aggregateCalls(data: Hex): readonly unknown[] {
    const decoded = decodeFunctionData({ abi: aggregate3Abi, data });
    return (decoded.args[0] as readonly unknown[] | undefined) ?? [];
  }
  function exposureResult(aToken: bigint, variableDebt: bigint, usageAsCollateral: boolean): Hex {
    return encodeFunctionResult({
      abi: dataProviderAbi,
      functionName: 'getUserReserveData',
      result: [aToken, 0n, variableDebt, 0n, 0n, 0n, 0n, 0, usageAsCollateral],
    });
  }
  function aggregateResult(rows: Array<{ success: boolean; returnData: Hex }>): Hex {
    return encodeFunctionResult({ abi: aggregate3Abi, functionName: 'aggregate3', result: rows });
  }

  it('maps every account and reserve exposure in one pinned Multicall3 call', async () => {
    let batchCalls = 0;
    let singles = 0;
    const warnings: string[] = [];
    const mapped = await buildDependencies({
      accounts: [USER, OTHER],
      reserves: [ASSET_C, ASSET_D],
      readExposure: async () => {
        singles += 1;
        return { aToken: 0n, stableDebt: 0n, variableDebt: 0n, usageAsCollateral: false };
      },
      readExposureBatch: (pairs) =>
        readExposureBatch({
          pairs,
          dataProvider: CONTRACT,
          getBlockNumber: async () => 55n,
          call: async (to, data, blockNumber) => {
            batchCalls += 1;
            assert.equal(to, MULTICALL3);
            assert.equal(blockNumber, 55n, 'the batch is pinned to one block');
            const calls = aggregateCalls(data);
            assert.equal(calls.length, 4, 'two accounts times two reserves ride one call');
            const rows = calls.map((_, index) => ({
              success: true,
              returnData:
                index === 0
                  ? exposureResult(0n, 2n, false)
                  : index === 3
                    ? exposureResult(1n, 0n, true)
                    : exposureResult(0n, 0n, false),
            }));
            return aggregateResult(rows);
          },
          readSingle: async () => {
            singles += 1;
            throw new Error('single reader must not be called when every row answers');
          },
          log: { warn: (line) => warnings.push(line) },
        }),
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(mapped.ok, true);
    if (!mapped.ok) return;
    assert.equal(batchCalls, 1, 'four exposure reads cost one request');
    assert.equal(singles, 0);
    assert.deepEqual(warnings, []);
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_C]), [USER]);
    assert.deepEqual(accountsDependingOn(mapped.dependencies, [ASSET_D]), [OTHER]);
  });

  it('falls back on a failed row and keeps a failed exposure FAILED, never zero', async () => {
    const warnings: string[] = [];
    const results = await readExposureBatch({
      pairs: [{ asset: ASSET_C, user: USER }],
      dataProvider: CONTRACT,
      getBlockNumber: async () => 9n,
      call: async () => aggregateResult([{ success: false, returnData: '0x' }]),
      readSingle: async () => {
        throw new Error('single refused');
      },
      log: { warn: (line) => warnings.push(line) },
    });
    const failed = results.get(exposureKey(ASSET_C, USER));
    assert.equal(failed?.ok, false, 'a failed row is a failed read');
    if (failed !== undefined && !failed.ok) assert.match(failed.reason, /single refused/);

    const mapped = await buildDependencies({
      accounts: [USER],
      reserves: [ASSET_C],
      readExposure: async () => {
        throw new Error('the batch result should be used');
      },
      readExposureBatch: async () => results,
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(mapped.ok, false, 'a failed exposure refuses the whole map, never reads as no holdings');
    if (!mapped.ok) assert.equal(mapped.failed, 1);
    assert.ok(warnings.some((line) => /reserve read FAILED/.test(line)));
  });

  it('caps exposure pairs per batch and falls back to single calls on a failed aggregate', async () => {
    let calls = 0;
    let singles = 0;
    const blocks: Array<bigint | undefined> = [];
    const warnings: string[] = [];
    const pairs = [
      { asset: ASSET_C, user: USER },
      { asset: ASSET_D, user: USER },
      { asset: ASSET_C, user: OTHER },
    ];
    const capped = await readExposureBatch({
      pairs,
      dataProvider: CONTRACT,
      batchSize: 2,
      getBlockNumber: async () => 12n,
      call: async (to, data, blockNumber) => {
        calls += 1;
        assert.equal(to, MULTICALL3);
        blocks.push(blockNumber);
        const rows = aggregateCalls(data).map(() => ({ success: true, returnData: exposureResult(0n, 0n, false) }));
        return aggregateResult(rows);
      },
      readSingle: async () => {
        singles += 1;
        throw new Error('no row failed');
      },
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(calls, 2, 'three pairs split at the size cap of two');
    assert.deepEqual(blocks, [12n, 12n], 'both batches use one pinned block');
    assert.equal(singles, 0);
    assert.ok([...capped.values()].every((result) => result.ok));

    let aggregateTries = 0;
    let fallbackReads = 0;
    const fallback = await readExposureBatch({
      pairs: pairs.slice(0, 2),
      dataProvider: CONTRACT,
      getBlockNumber: async () => 13n,
      call: async () => {
        aggregateTries += 1;
        throw new Error('aggregate down');
      },
      readSingle: async () => {
        fallbackReads += 1;
        return { aToken: 1n, stableDebt: 0n, variableDebt: 0n, usageAsCollateral: true };
      },
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(aggregateTries, 1);
    assert.equal(fallbackReads, 2, 'the failed aggregate fell back to one read per pair');
    assert.ok([...fallback.values()].every((result) => result.ok));
    assert.ok(warnings.some((line) => /exposure multicall3 FAILED/.test(line)));
  });

  it('reads every oracle price source in one pinned call and falls back alone on a failed row', async () => {
    let calls = 0;
    let fallback = 0;
    const warnings: string[] = [];
    const result = await readPriceSourcesBatched({
      client: {
        call: async (args) => {
          calls += 1;
          assert.equal(args.blockNumber, 33n);
          const bucket = aggregateCalls(args.data);
          const rows = bucket.map((_, index) =>
            index === 0
              ? { success: true, returnData: encodeFunctionResult({ abi: sourceAbi, functionName: 'getSourceOfAsset', result: SOURCE }) }
              : { success: false, returnData: '0x' as Hex },
          );
          return { data: aggregateResult(rows) };
        },
      },
      oracle: CONTRACT,
      assets: [ASSET_C, ASSET_D],
      blockNumber: 33n,
      fallback: async (asset) => {
        fallback += 1;
        if (asset === ASSET_D) return OTHER;
        throw new Error('no source');
      },
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(calls, 1, 'two sources cost one request');
    assert.equal(fallback, 1, 'only the failed row was read alone');
    assert.equal(result.sources.get(SOURCE.toLowerCase()), ASSET_C);
    assert.equal(result.sources.get(OTHER.toLowerCase()), ASSET_D);
    assert.equal(result.failed.length, 0);

    const failed = await readPriceSourcesBatched({
      client: {
        call: async (args) => ({
          data: aggregateResult(aggregateCalls(args.data).map(() => ({ success: false, returnData: '0x' as Hex }))),
        }),
      },
      oracle: CONTRACT,
      assets: [ASSET_C],
      blockNumber: 34n,
      fallback: async () => {
        throw new Error('source refused');
      },
      log: { warn: (line) => warnings.push(line) },
    });
    assert.equal(failed.failed.length, 1);
    assert.equal(failed.failed[0]?.asset, ASSET_C);
    assert.ok(warnings.some((line) => /price source read FAILED/.test(line)));
  });

  it('suppresses a repeat across a restart and starts loud on a corrupt file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'price-hook-'));
    try {
      const file = join(dir, 'alerts.json');
      const guard = new AlertRepeatGuard();
      guard.record(USER, NOW);
      const quiet = lines();
      assert.equal(saveAlertGuard(file, guard, { warn: (line) => quiet.log.warn(line) }), true);

      const loaded = loadAlertGuard(file, NOW + 60_000, { warn: (line) => quiet.log.warn(line) });
      assert.equal(loaded.held(USER, NOW + 60_000).held, true, 'the repeat survives a restart');

      const after = loadAlertGuard(file, NOW + PRICE_ALERT_REPEAT_MS + 1, { warn: (line) => quiet.log.warn(line) });
      assert.equal(after.held(USER, NOW + PRICE_ALERT_REPEAT_MS + 1).held, false, 'the guard expires');

      writeFileSync(file, '{broken', 'utf8');
      const brokenLog = lines();
      const broken = loadAlertGuard(file, NOW, { warn: (line) => brokenLog.log.warn(line) });
      assert.equal(broken.size, 0);
      assert.match(brokenLog.log.all(), /could not be read[\s\S]*empty guard/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the price feed transport', () => {
  it('never sends on a CONNECTING price socket and a send failure falls back to polling', () => {
    const fake = fakeTimers();
    const log = lines();
    const sockets: FakeSocket[] = [];
    const feed = new PriceFeed({
      url: 'wss://example.invalid',
      connect: () => {
        const socket = fakeSocket();
        sockets.push(socket);
        return socket;
      },
      readPrices: async () => [{ asset: ASSET_C, price: 100n }],
      sources: new Map([[SOURCE.toLowerCase(), ASSET_C]]),
      allAssets: [ASSET_C],
      pollMs: 1_000,
      timers: fake.timers,
      log: log.log,
      onTick: () => undefined,
    });
    feed.start();
    const socket = sockets[0];
    assert.ok(socket !== undefined);
    socket.isOpen = () => false;
    socket.open();
    assert.equal(socket.sent.length, 0, 'a CONNECTING socket is never sent to');
    socket.isOpen = () => true;
    socket.send = () => {
      throw new Error('Sent before connected.');
    };
    assert.doesNotThrow(() => socket.open());
    assert.match(log.log.all(), /price socket send failed: Sent before connected/);
    assert.ok(fake.timeouts.length > 0, 'the failed send schedules a reconnect');
    feed.stop();
  });

  it('a dead socket falls back to HTTP polling with a loud log and the poll keeps firing ticks', async () => {
    const fake = fakeTimers();
    const log = lines();
    const sockets: FakeSocket[] = [];
    let price = 100n;
    let reads = 0;
    const ticks: { transport: string; assets: Address[] }[] = [];
    const feed = new PriceFeed({
      url: 'wss://example.invalid',
      connect: () => {
        const socket = fakeSocket();
        sockets.push(socket);
        return socket;
      },
      readPrices: async () => {
        reads += 1;
        return [{ asset: ASSET_C, price }];
      },
      sources: new Map([[SOURCE.toLowerCase(), ASSET_C]]),
      allAssets: [ASSET_C],
      pollMs: 1_000,
      timers: fake.timers,
      log: log.log,
      onTick: (tick) => ticks.push({ transport: tick.transport, assets: tick.assets }),
    });
    feed.start();
    const socket = sockets[0];
    assert.ok(socket !== undefined, 'a socket was opened');
    socket.open();
    assert.equal(socket.sent.length, 1, 'one eth_subscribe per price source');
    assert.match(socket.sent[0] ?? '', /eth_subscribe/);

    socket.errorEvent('the price socket reported an error');
    assert.match(log.log.all(), /falling back to HTTP polling every 1000 ms/);
    assert.ok(fake.timeouts.length > 0, 'a reconnect is scheduled with backoff');

    await fake.tickIntervals();
    assert.equal(reads, 1, 'the HTTP poll runs while the socket is dead (baseline read)');
    assert.equal(ticks.length, 0, 'the baseline read is not a price change');

    price = 95n;
    await fake.tickIntervals();
    assert.equal(ticks.length, 1, 'a moved price fires a tick through the poll');
    assert.equal(ticks[0]?.transport, 'poll');
    assert.deepEqual(ticks[0]?.assets, [ASSET_C]);
    assert.equal(feed.transports.poll, 1);
    feed.stop();
    assert.equal(feed.running, false);
  });

  it('a price log on the socket fires a tick for the reserve it names', async () => {
    const fake = fakeTimers();
    const log = lines();
    const sockets: FakeSocket[] = [];
    const ticks: { transport: string; assets: Address[] }[] = [];
    const feed = new PriceFeed({
      url: 'wss://example.invalid',
      connect: () => {
        const socket = fakeSocket();
        sockets.push(socket);
        return socket;
      },
      readPrices: async () => [{ asset: ASSET_C, price: 100n }],
      sources: new Map([[SOURCE.toLowerCase(), ASSET_C]]),
      allAssets: [ASSET_C],
      pollMs: 1_000,
      timers: fake.timers,
      log: log.log,
      onTick: (tick) => ticks.push({ transport: tick.transport, assets: tick.assets }),
    });
    feed.start();
    const socket = sockets[0];
    assert.ok(socket !== undefined);
    socket.open();
    socket.message(
      JSON.stringify({
        method: 'eth_subscription',
        params: { result: { address: SOURCE, topics: ['0x00'], data: '0x' } },
      }),
    );
    assert.equal(ticks.length, 1);
    assert.equal(ticks[0]?.transport, 'ws');
    assert.deepEqual(ticks[0]?.assets, [ASSET_C]);
    feed.stop();
  });

  it('a failed price read is logged as FAILED and is never a zero-price tick', async () => {
    const fake = fakeTimers();
    const log = lines();
    let ticks = 0;
    const feed = new PriceFeed({
      connect: () => fakeSocket(),
      readPrices: async () => {
        throw new Error('the oracle call was refused');
      },
      sources: new Map(),
      allAssets: [ASSET_C],
      pollMs: 1_000,
      timers: fake.timers,
      log: log.log,
      onTick: () => {
        ticks += 1;
      },
    });
    feed.start();
    assert.match(log.log.all(), /no websocket endpoint; HTTP polling only/);
    await fake.tickIntervals();
    assert.equal(ticks, 0, 'a failed read is not a tick');
    assert.match(log.log.all(), /price read FAILED on HTTP poll[\s\S]*the oracle call was refused[\s\S]*never treated as zero/);
    feed.stop();
  });
});

describe('the hook send guards', () => {
  it('refuses a wrong chain, an unreadable chain and a signer that is not operator()', () => {
    const ok = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 1,
      signer: USER,
      contract: CONTRACT,
      contractOperator: USER,
      signs: true,
    });
    assert.equal(ok, undefined);

    const wrongChain = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 8453,
      signer: USER,
      contract: CONTRACT,
      contractOperator: USER,
      signs: true,
    });
    assert.equal(wrongChain?.rule, 'chain');
    assert.match(wrongChain?.reason ?? '', /chain 8453, expected 1[\s\S]*nothing was signed/);

    const unreadChain = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: undefined,
      signer: USER,
      contract: CONTRACT,
      contractOperator: USER,
      signs: true,
    });
    assert.equal(unreadChain?.rule, 'chain');
    assert.match(unreadChain?.reason ?? '', /could not be read/);

    const wrongOperator = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 1,
      signer: USER,
      contract: CONTRACT,
      contractOperator: OTHER,
      signs: true,
    });
    assert.equal(wrongOperator?.rule, 'operator');
    assert.match(wrongOperator?.reason ?? '', /not operator\(\)/);

    const unreadOperator = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 1,
      signer: USER,
      contract: CONTRACT,
      contractOperator: undefined,
      signs: true,
    });
    assert.equal(unreadOperator?.rule, 'operator');

    const noSigner = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 1,
      signer: undefined,
      contract: CONTRACT,
      contractOperator: USER,
      signs: true,
    });
    assert.equal(noSigner?.rule, 'operator');

    const dryRun = hookSendRefusal({
      expectedChainId: 1,
      rpcChainId: 1,
      signer: undefined,
      contract: CONTRACT,
      contractOperator: USER,
      signs: false,
    });
    assert.equal(dryRun, undefined, 'a dry run with no key signs nothing and is allowed to simulate');
  });

  it('a failed simulation refuses and never sends', async () => {
    const policy = loadPolicy('policy.json');
    const cfg = {
      chainId: 1,
      flashLiquidator: CONTRACT,
      poolAddress: CONTRACT,
      swapFactory: '0x8888888888888888888888888888888888888888' as Address,
      gasLimit: 2_500_000n,
    } as never;
    let simulations = 0;
    let writes = 0;
    const client = {
      getBlockNumber: async () => 100n,
      readContract: async (args: { functionName: string }) => {
        if (args.functionName === 'getPool') return '0x7777777777777777777777777777777777777777' as Address;
        if (args.functionName === 'liquidity') return 10n ** 18n;
        throw new Error(`unscripted read ${args.functionName}`);
      },
      simulateContract: async () => {
        simulations += 1;
        throw new Error('execution reverted: HealthFactorNotBelowThreshold()');
      },
    } as never;
    const wallet = {
      account: { address: USER },
      writeContract: async () => {
        writes += 1;
        return `0x${'ab'.repeat(32)}` as Hex;
      },
    } as never;
    const allowlist = {
      resolve: () => ({
        label: 'USDC → WETH, 0.05%',
        bytes: encodePath([ASSET_C, ASSET_D], [500]),
        hash: '0x00' as Hex,
        tokenIn: ASSET_C,
        tokenOut: ASSET_D,
        fee: 500,
      }),
    } as never;

    await assert.rejects(
      act(cfg, client, wallet, { policy, state: freshState(0) }, opportunity({ affordable: true }), true, undefined, allowlist),
      /HealthFactorNotBelowThreshold/,
    );
    assert.equal(simulations, 1, 'the simulation is the guard that refused');
    assert.equal(writes, 0, 'nothing was signed or sent after the failed simulation');
  });

  it('is wired into the keeper hot list and its own send path, and holds no signer', () => {
    const keeper = readFileSync('src/keeper.ts', 'utf8');
    assert.match(keeper, /new PriceHook\(/);
    assert.match(keeper, /onOptimal: \(opp, detail\) => sendFromHook\(opp, detail\),/);
    assert.match(keeper, /await actOn\(\[opp\], true,/);
    assert.match(keeper, /hot\.push\(\{ user, healthFactor, block, at, source: 'price' \}\)/);
    assert.match(keeper, /notifyKeeper\(webhook, \{ kind: 'optimal_range'/);
    assert.match(keeper, /notifyKeeper\(webhook, \{\s*kind: 'send_refused',\s*subject: `optimal_range \$\{opp\.user\}`,/);
    assert.match(keeper, /loadWatchlistFile\(WATCHLIST_FILE\)/);
    assert.match(keeper, /priceFeed\?\.stop\(\)/);

    const source = readFileSync('src/price-hook.ts', 'utf8');
    for (const forbidden of [
      'writeContract',
      'signTransaction',
      'sendRawTransaction',
      'sendTransaction',
      'privateKeyToAccount',
      'createWalletClient',
    ]) {
      assert.ok(!source.includes(forbidden), `src/price-hook.ts must not contain ${forbidden}`);
    }
  });

  it('sends a priority 0.999 crossing through the production hook wiring to sendFromHook and the live flash send', () => {
    const keeper = readFileSync('src/keeper.ts', 'utf8');
    const hookStart = keeper.indexOf('const hook = new PriceHook({');
    const hookEnd = keeper.indexOf('const pollMs = Math.max(1_000, cfg.oraclePaceMs);', hookStart);
    assert.ok(hookStart >= 0 && hookEnd > hookStart, 'the keeper builds the production hook');
    const hookConfig = keeper.slice(hookStart, hookEnd);
    const onOptimal = /onOptimal:\s*(\(opp, detail\) => [^\n]+),?\n/.exec(hookConfig)?.[1]?.replace(/,$/, '').trim();
    assert.ok(onOptimal !== undefined, 'the production hook has an onOptimal callback');

    const priority = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
    const crossed = opportunity({ user: priority, healthFactor: 0.999, affordable: true });
    const reached: { opp: Opportunity; detail: unknown }[] = [];
    const wiring = new Function('sendFromHook', `return (${onOptimal});`)(
      (opp: Opportunity, detail: unknown) => {
        reached.push({ opp, detail });
      },
    ) as (opp: Opportunity, detail: unknown) => void;
    const detail = { line: 'optimal range: health 0.9990' };
    wiring(crossed, detail);
    assert.deepEqual(reached, [{ opp: crossed, detail }], 'the hook callback calls sendFromHook, not a log');

    const sendStart = keeper.indexOf('const sendFromHook = async');
    const sendEnd = keeper.indexOf('// The shelf describes the market', sendStart);
    assert.ok(sendStart >= 0 && sendEnd > sendStart);
    const sendBody = keeper.slice(sendStart, sendEnd);
    assert.match(sendBody, /hookSendRefusal\(/, 'the hook send checks chain and operator before acting');
    assert.match(sendBody, /await actOn\(\[opp\], true,/, 'sendFromHook reaches the live actOn path');

    const actOnStart = keeper.indexOf('const actOn = async');
    const actOnEnd = keeper.indexOf('const onHookRefusal', actOnStart);
    assert.ok(actOnStart >= 0 && actOnEnd > actOnStart);
    const actOnBody = keeper.slice(actOnStart, actOnEnd);
    assert.match(
      actOnBody,
      /act\(cfg, client, wallet, \{ policy, state \}, best, true, bid, allowlist\)/,
      'actOn sends with the flash-capable act path',
    );

    const execute = readFileSync('src/execute.ts', 'utf8');
    assert.match(
      execute,
      /fundingMode\(cfg\) === 'flash'\s*\?\s*actFlash\(cfg, client, wallet, authority, opp, send, bid, allowlist\)/,
      'act uses actFlash when flashLiquidator is set',
    );
    const flashStart = execute.indexOf('async function actFlash(');
    const flashEnd = execute.indexOf('async function actDirect(', flashStart);
    assert.ok(flashStart >= 0 && flashEnd > flashStart);
    const flashBody = execute.slice(flashStart, flashEnd);
    assert.match(flashBody, /simulateContract\(\{[\s\S]*functionName: 'liquidate'/);
    assert.match(
      flashBody,
      /wallet\.writeContract\(\{ \.\.\.request, nonce \}\)/,
      'the flash path sends the checked request with its nonce, not only a log',
    );
    assert.match(flashBody, /preSendGuard\(\{/, 'the flash path runs the fresh pre-send guard before writing');

    const priceHook = readFileSync('src/price-hook.ts', 'utf8');
    assert.match(priceHook, /await this\.options\.onOptimal\(opp, detail\);/, 'the price hook calls onOptimal on an optimal crossing');
  });
});
