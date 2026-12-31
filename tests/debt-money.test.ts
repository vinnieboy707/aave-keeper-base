// PURPOSE: Test file that checks debt money.test for aave-keeper-base.
/**
 * The money-path helpers that had no test call: the ledger accounts and the ledger file, the policy digest and the
 * success counter, the funding mode, the reserve reader, the native balance reader, the wallet refusal and one
 * repair decision. Stubs stand in for the chain; no test here opens a socket to a real endpoint or holds a key.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { decodeFunctionData, encodeFunctionResult, getAddress, parseAbi, type Address, type Hex } from 'viem';

import { createClient, createWallet } from '../src/chain.js';
import { loadConfig } from '../src/config.js';
import { realClient, withOverrides } from './helpers/chain-double.js';
import { fundingMode } from '../src/execute.js';
import { runKeeper } from '../src/keeper.js';
import { HOLDINGS_BATCH_RESERVES, readReserveHoldings, type ContractReader } from '../src/holdings.js';
import { MULTICALL3 } from '../src/oracle-batch.js';
import { custodyAccount, ledgerEntries, type LedgerEntry } from '../src/ledger.js';
import { readNativeBalances } from '../src/multichain.js';
import { freshState, loadPolicy, policyDigest, recordSuccess } from '../src/policy.js';
import { DEFAULT_REPAIR_CONFIG, resendAlertDecisions, type RepairObservation } from '../src/self-repair.js';

describe('the ledger', () => {
  it('names the custody account per currency', () => {
    assert.equal(custodyAccount('USDC'), 'keeper:USDC');
    assert.notEqual(custodyAccount('USDC'), custodyAccount('WETH'));
  });

  it('reads a ledger file line by line, and refuses a line it cannot parse', () => {
    const dir = mkdtempSync(join(tmpdir(), 'debt-ledger-'));
    try {
      assert.deepEqual(ledgerEntries(join(dir, 'absent.jsonl')), []);
      const file = join(dir, 'ledger.jsonl');
      const entries: LedgerEntry[] = [];
      writeFileSync(file, `${JSON.stringify({ seq: 0, kind: 'genesis' })}\n\n${JSON.stringify({ seq: 1, kind: 'intent' })}\n`);
      assert.equal(ledgerEntries(file).length, 2, 'a blank line is not an entry');
      writeFileSync(file, `${JSON.stringify({ seq: 0 })}\nnot json\n`);
      assert.throws(() => ledgerEntries(file), /line 2 is not JSON; refusing to read a ledger it cannot parse/);
      assert.ok(entries.length === 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the policy', () => {
  it('digests the policy in twelve hex characters, stable for one policy and different for another', () => {
    const policy = loadPolicy();
    const digest = policyDigest(policy);
    assert.match(digest, /^[0-9a-f]{12}$/);
    assert.equal(policyDigest(policy), digest);
    const stricter = { ...policy, maxConsecutiveFailures: policy.maxConsecutiveFailures + 1 };
    assert.notEqual(policyDigest(stricter), digest, 'a limit change changes the digest');
  });

  it('clears the failure streak on a success and leaves every other field alone', () => {
    const before = { ...freshState(0), consecutiveFailures: 3, raceLosses: 2, gasUsdToday: 1.5 };
    const after = recordSuccess(before);
    assert.equal(after.consecutiveFailures, 0);
    assert.equal(after.raceLosses, 2);
    assert.equal(after.gasUsdToday, 1.5);
    assert.equal(after.halted, before.halted);
    assert.notEqual(after, before, 'a new state object is returned');
  });
});

describe('the chain client and the keeper start', () => {
  it('builds a Base client that polls every 250 ms, and reads nothing', () => {
    const saved = process.env.CHAIN_ID;
    process.env.CHAIN_ID = '8453';
    try {
      const client = createClient(loadConfig());
      assert.equal(client.chain?.id, 8453);
      assert.equal(client.pollingInterval, 250);
    } finally {
      if (saved === undefined) delete process.env.CHAIN_ID;
      else process.env.CHAIN_ID = saved;
    }
  });

  it('refuses a live keeper with no alert channel, before the first chain read', async () => {
    const saved = {
      ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL,
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
      KEEPER_WEBHOOK_URL: process.env.KEEPER_WEBHOOK_URL,
      KEEPER_WEBHOOK_TOKEN: process.env.KEEPER_WEBHOOK_TOKEN,
      RELAY_KEEPER_TOKEN: process.env.RELAY_KEEPER_TOKEN,
      ALERT_NTFY_URL: process.env.ALERT_NTFY_URL,
      ALERT_NTFY_TOPIC: process.env.ALERT_NTFY_TOPIC,
    };
    const cfg = loadConfig();
    for (const name of [
      'ALERT_WEBHOOK_URL',
      'TELEGRAM_BOT_TOKEN',
      'TELEGRAM_CHAT_ID',
      'KEEPER_WEBHOOK_URL',
      'KEEPER_WEBHOOK_TOKEN',
      'RELAY_KEEPER_TOKEN',
      'ALERT_NTFY_URL',
      'ALERT_NTFY_TOPIC',
    ] as const) {
      delete process.env[name];
    }
    let chainCalls = 0;
    const touch =
      () =>
      async (): Promise<never> => {
        chainCalls += 1;
        throw new Error('the chain must not be read before the start-up refusal');
      };
    const client = withOverrides(realClient(), {
      getBlockNumber: touch(),
      readContract: touch(),
      getBalance: touch(),
      getChainId: touch(),
      multicall: touch(),
      getBlock: touch(),
      getTransactionReceipt: touch(),
      sendRawTransaction: touch(),
      estimateGas: touch(),
      call: touch(),
      waitForTransactionReceipt: touch(),
      getGasPrice: touch(),
      getTransaction: touch(),
      getCode: touch(),
      getLogs: touch(),
      getFeeHistory: touch(),
    });
    try {
      await assert.rejects(
        runKeeper({ ...cfg, dryRun: false }, client, undefined, { once: true }),
        /live mode needs an alert channel: set ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID/,
      );
      assert.equal(chainCalls, 0, 'a keeper that cannot report is never started');
    } finally {
      for (const name of [
        'ALERT_WEBHOOK_URL',
        'TELEGRAM_BOT_TOKEN',
        'TELEGRAM_CHAT_ID',
        'KEEPER_WEBHOOK_URL',
        'KEEPER_WEBHOOK_TOKEN',
        'RELAY_KEEPER_TOKEN',
        'ALERT_NTFY_URL',
        'ALERT_NTFY_TOPIC',
      ] as const) {
        const value = saved[name];
        if (value !== undefined) process.env[name] = value;
      }
    }
  });
});

describe('the funding mode', () => {
  it('is direct without a flash contract and flash with one', () => {
    const cfg = loadConfig();
    assert.equal(fundingMode({ ...cfg, flashLiquidator: undefined }), 'direct');
    const address = getAddress(`0x${'11'.repeat(20)}`);
    assert.equal(fundingMode({ ...cfg, flashLiquidator: address }), 'flash');
  });
});

describe('the wallet', () => {
  it('refuses to build without a key, and names the variable', () => {
    const cfg = { ...loadConfig(), privateKey: undefined };
    assert.throws(() => createWallet(cfg), /PRIVATE_KEY is required to build a wallet/);
  });
});

describe('the reserve reader', () => {
  const POOL = getAddress(`0x${'aa'.repeat(20)}`);
  const OWNER = getAddress(`0x${'bb'.repeat(20)}`);
  const USDC = getAddress(`0x${'cc'.repeat(20)}`);
  const WETH = getAddress(`0x${'dd'.repeat(20)}`);

  function reader(symbolFails: boolean): ContractReader {
    return {
      async readContract(args) {
        if (args.functionName === 'getReservesList') return [USDC, WETH];
        if (args.functionName === 'balanceOf') return args.address === USDC ? 0n : 5_000_000n;
        if (args.functionName === 'symbol') {
          if (symbolFails) throw new Error('metadata unavailable');
          return 'WETH';
        }
        if (args.functionName === 'decimals') return 6;
        throw new Error(`unexpected call ${args.functionName}`);
      },
    };
  }

  it('skips a zero balance, keeps a funded one, and reads its metadata', async () => {
    const holdings = await readReserveHoldings(reader(false), POOL, OWNER);
    assert.equal(holdings.reserveCount, 2);
    assert.equal(holdings.tokens.length, 1);
    assert.deepEqual(holdings.tokens[0], { symbol: 'WETH', amount: 5_000_000n, decimals: 6 });
  });

  it('still reports a funded reserve when its symbol cannot be read', async () => {
    const holdings = await readReserveHoldings(reader(true), POOL, OWNER);
    assert.equal(holdings.tokens.length, 1, 'a failed metadata call never hides a balance');
    assert.equal(holdings.tokens[0]?.symbol, WETH.slice(0, 8));
    assert.equal(holdings.tokens[0]?.decimals, 18);
    assert.equal(holdings.tokens[0]?.amount, 5_000_000n);
  });

  const DAU = getAddress(`0x${'ee'.repeat(20)}`);
  const aggregate3Abi = parseAbi([
    'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  ]);
  const erc20Abi = parseAbi([
    'function balanceOf(address) view returns (uint256)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
  ]);

  function row(fn: 'balanceOf' | 'symbol' | 'decimals', value: bigint | string | number, ok = true): { success: boolean; returnData: Hex } {
    return ok
      ? { success: true, returnData: encodeFunctionResult({ abi: erc20Abi, functionName: fn, result: value }) }
      : { success: false, returnData: '0x' };
  }

  it('reads every reserve in one pinned Multicall3 call and skips a zero balance', async () => {
    const reserves = [USDC, WETH, DAU];
    const balances: Record<string, bigint> = { [USDC]: 0n, [WETH]: 5_000_000n, [DAU]: 7n };
    const symbols: Record<string, string> = { [WETH]: 'WETH', [DAU]: 'DAI' };
    const decimals: Record<string, number> = { [WETH]: 6, [DAU]: 18 };
    let multicalls = 0;
    let singles = 0;
    const client: ContractReader = {
      async getBlockNumber() {
        return 1234n;
      },
      async call(args) {
        multicalls += 1;
        assert.equal(args.to, MULTICALL3);
        assert.equal(args.blockNumber, 1234n, 'the batch is pinned to the block read once');
        const decoded = decodeFunctionData({ abi: aggregate3Abi, data: args.data });
        const calls = decoded.args[0] as readonly { target: Address; callData: Hex }[];
        assert.equal(calls.length, reserves.length * 3);
        const rows = calls.map((call) => {
          const inner = decodeFunctionData({ abi: erc20Abi, data: call.callData });
          if (inner.functionName === 'balanceOf') return row('balanceOf', balances[call.target] ?? 0n);
          if (inner.functionName === 'symbol') return row('symbol', symbols[call.target] ?? '?');
          return row('decimals', decimals[call.target] ?? 18);
        });
        return { data: encodeFunctionResult({ abi: aggregate3Abi, functionName: 'aggregate3', result: rows }) };
      },
      async readContract(args) {
        if (args.functionName === 'getReservesList') return reserves;
        singles += 1;
        throw new Error(`unexpected single call ${args.functionName}`);
      },
    };
    const holdings = await readReserveHoldings(client, POOL, OWNER);
    assert.equal(multicalls, 1, 'three reserves cost one request, not 45');
    assert.equal(singles, 0, 'no item fell back when every batch row answered');
    assert.equal(holdings.reserveCount, 3);
    assert.deepEqual(holdings.tokens, [
      { symbol: 'WETH', amount: 5_000_000n, decimals: 6 },
      { symbol: 'DAI', amount: 7n, decimals: 18 },
    ]);
  });

  it('falls back to single calls on a failed aggregate and never turns a failed balance into zero', async () => {
    const reserves = [USDC, WETH];
    let multicalls = 0;
    let balanceReads = 0;
    const client: ContractReader = {
      async getBlockNumber() {
        return 99n;
      },
      async call() {
        multicalls += 1;
        throw new Error('multicall refused');
      },
      async readContract(args) {
        if (args.functionName === 'getReservesList') return reserves;
        if (args.functionName === 'balanceOf') {
          balanceReads += 1;
          assert.equal(args.blockNumber, 99n, 'the fallback reads the same pinned block');
          return args.address === USDC ? 0n : 5_000_000n;
        }
        if (args.functionName === 'symbol') return 'WETH';
        if (args.functionName === 'decimals') return 6;
        throw new Error(`unexpected call ${args.functionName}`);
      },
    };
    const holdings = await readReserveHoldings(client, POOL, OWNER);
    assert.equal(multicalls, 1);
    assert.equal(balanceReads, 2, 'the failed aggregate fell back to one balance read per reserve');
    assert.deepEqual(holdings.tokens, [{ symbol: 'WETH', amount: 5_000_000n, decimals: 6 }]);

    const failedRow: ContractReader = {
      async getBlockNumber() {
        return 99n;
      },
      async call(args) {
        const decoded = decodeFunctionData({ abi: aggregate3Abi, data: args.data });
        const calls = decoded.args[0] as readonly { target: Address; callData: Hex }[];
        assert.ok(calls.length > 0);
        const rows = calls.map(() => ({ success: false, returnData: '0x' as Hex }));
        return { data: encodeFunctionResult({ abi: aggregate3Abi, functionName: 'aggregate3', result: rows }) };
      },
      async readContract(args) {
        if (args.functionName === 'getReservesList') return [USDC];
        throw new Error('balance read refused');
      },
    };
    await assert.rejects(readReserveHoldings(failedRow, POOL, OWNER), /balance read refused/, 'a failed balance is a failed read, never zero');
  });

  it('caps a large reserve list into chunks while keeping one pinned block', async () => {
    const reserves = Array.from({ length: HOLDINGS_BATCH_RESERVES + 1 }, (_, i) => getAddress(`0x${(i + 1).toString(16).padStart(40, '0')}`));
    const blocks: Array<bigint | undefined> = [];
    const client: ContractReader = {
      async getBlockNumber() {
        return 777n;
      },
      async call(args) {
        blocks.push(args.blockNumber);
        const decoded = decodeFunctionData({ abi: aggregate3Abi, data: args.data });
        const calls = decoded.args[0] as readonly { target: Address; callData: Hex }[];
        const rows = calls.map((call) => {
          const inner = decodeFunctionData({ abi: erc20Abi, data: call.callData });
          if (inner.functionName === 'balanceOf') return row('balanceOf', 0n);
          if (inner.functionName === 'symbol') return row('symbol', 'X');
          return row('decimals', 18);
        });
        return { data: encodeFunctionResult({ abi: aggregate3Abi, functionName: 'aggregate3', result: rows }) };
      },
      async readContract(args) {
        if (args.functionName === 'getReservesList') return reserves;
        throw new Error(`unexpected call ${args.functionName}`);
      },
    };
    const holdings = await readReserveHoldings(client, POOL, OWNER);
    assert.equal(blocks.length, 2, '101 reserves split at the 100-reserve cap');
    assert.deepEqual(blocks, [777n, 777n], 'both chunks use the same pinned block');
    assert.equal(holdings.tokens.length, 0);
  });
});

describe('the native balance reader', () => {
  it('reports an unreachable endpoint as an error per chain, and never a zero that looks real', async () => {
    const balances = await readNativeBalances(getAddress(`0x${'ee'.repeat(20)}`), [
      { name: 'base-unreachable', chainId: 8453, rpcUrl: 'http://127.0.0.1:9' },
    ]);
    assert.equal(balances.length, 1);
    assert.equal(balances[0]?.name, 'base-unreachable');
    assert.equal(balances[0]?.balanceWei, 0n);
    assert.equal(typeof balances[0]?.error, 'string');
    assert.ok((balances[0]?.error ?? '').length > 0);
  });
});

describe('the alert resend decision', () => {
  function observation(alerts: RepairObservation['alerts']): RepairObservation {
    return {
      now: 1_800_000_000_000,
      keeperAlive: true,
      lastFired: {},
      rpc: { current: 'a.example', order: ['a.example'], consecutiveFailures: 0, hosts: [] },
      swaps: { paused: false, failures: 0, windowMs: 900_000 },
      alerts,
      logs: [],
    };
  }

  it('refuses with no_channel when nothing is configured or measured', () => {
    const [decision] = resendAlertDecisions(observation([]), DEFAULT_REPAIR_CONFIG);
    assert.equal(decision?.rule, 'resend_alert');
    assert.equal(decision?.verdict, 'refused');
    assert.equal(decision?.code, 'no_channel');
  });

  it('refuses an unconfigured channel, and a channel that answered its health check', () => {
    const decisions = resendAlertDecisions(
      observation([
        { channel: 'webhook', configured: false, health: 'unknown', consecutiveFailures: 5 },
        { channel: 'telegram', configured: true, health: 'ok', consecutiveFailures: 5 },
      ]),
      DEFAULT_REPAIR_CONFIG,
    );
    assert.deepEqual(decisions.map((d) => [d.verdict, d.code]), [
      ['refused', 'channel_unconfigured'],
      ['refused', 'channel_ok'],
    ]);
    assert.equal(decisions[0]?.evidence.channel, 'webhook');
  });
});
