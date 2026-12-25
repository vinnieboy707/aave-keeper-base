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
import { getAddress } from 'viem';

import { createClient, createWallet } from '../src/chain.js';
import { loadConfig } from '../src/config.js';
import { realClient, withOverrides } from './helpers/chain-double.js';
import { fundingMode } from '../src/execute.js';
import { runKeeper } from '../src/keeper.js';
import { readReserveHoldings, type ContractReader } from '../src/holdings.js';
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
