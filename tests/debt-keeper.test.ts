// PURPOSE: Test file that checks debt keeper.test for aave-keeper-base.
/**
 * The keeper's own start-up decisions, proven with a stub and no chain.
 *
 * `runKeeper` is one process-wide loop, so its refusals are what a test can hold: a halted policy state and a live
 * run with no alert channel must both stop the keeper before the first chain read, not after.
 *
 * The state file is chosen with POLICY_STATE_FILE, which the policy module reads once when it loads, so the keeper
 * is imported dynamically here: no static import may load it first.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { loadConfig } from '../src/config.js';
import type { KeeperClient } from '../src/chain.js';
import { realClient, withOverrides } from './helpers/chain-double.js';

const HALT_REASON = 'test halt: three consecutive execution failures';

function stubClient(onCall: () => void): KeeperClient {
  const call =
    () =>
    async (): Promise<never> => {
      onCall();
      throw new Error('the chain must not be read before the start-up refusal');
    };
  return withOverrides(realClient(), {
    getBlockNumber: call(),
    readContract: call(),
    getBalance: call(),
    getChainId: call(),
    multicall: call(),
    getBlock: call(),
    getTransactionReceipt: call(),
    sendRawTransaction: call(),
    estimateGas: call(),
    call: call(),
    waitForTransactionReceipt: call(),
    getGasPrice: call(),
    getBlockTransactionCount: call(),
    getTransaction: call(),
    getCode: call(),
    getLogs: call(),
    getFeeHistory: call(),
  });
}

function stateFile(halted: boolean): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'debt-keeper-'));
  const path = join(dir, 'policy-state.json');
  writeFileSync(
    path,
    `${JSON.stringify({
      day: '2026-12-12',
      repaidUsdToday: 0,
      gasUsdToday: 0,
      consecutiveFailures: 0,
      raceLosses: 0,
      lastSendAt: 0,
      halted,
      ...(halted ? { haltReason: HALT_REASON } : {}),
    })}\n`,
  );
  return { dir, path };
}

describe('runKeeper refuses to start', () => {
  it('stops on a halted policy state before any chain read, and names the reason', async () => {
    const { dir, path } = stateFile(true);
    process.env.POLICY_STATE_FILE = path;
    try {
      const { runKeeper } = await import('../src/keeper.js');
      let chainCalls = 0;
      await assert.rejects(
        runKeeper(loadConfig(), stubClient(() => { chainCalls += 1; }), undefined, { once: true }),
        new RegExp(`policy state is halted: ${HALT_REASON}`),
      );
      assert.equal(chainCalls, 0, 'the refusal comes before the first block read');
    } finally {
      delete process.env.POLICY_STATE_FILE;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a live run with no alert channel, before any chain read', async () => {
    const { dir, path } = stateFile(false);
    const saved = {
      POLICY_STATE_FILE: process.env.POLICY_STATE_FILE,
      ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL,
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
      KEEPER_WEBHOOK_URL: process.env.KEEPER_WEBHOOK_URL,
      KEEPER_WEBHOOK_TOKEN: process.env.KEEPER_WEBHOOK_TOKEN,
      RELAY_KEEPER_TOKEN: process.env.RELAY_KEEPER_TOKEN,
      ALERT_NTFY_URL: process.env.ALERT_NTFY_URL,
      ALERT_NTFY_TOPIC: process.env.ALERT_NTFY_TOPIC,
    };
    process.env.POLICY_STATE_FILE = path;
    try {
      // loadConfig hydrates process.env from the secret layers; clear the alert
      // channels after it so this case really has none, even on a configured host.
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
      const { runKeeper } = await import('../src/keeper.js');
      let chainCalls = 0;
      await assert.rejects(
        runKeeper({ ...cfg, dryRun: false }, stubClient(() => { chainCalls += 1; }), undefined, { once: true }),
        /live mode needs an alert channel: set ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID/,
      );
      assert.equal(chainCalls, 0, 'a keeper that cannot report is not started');
    } finally {
      delete process.env.POLICY_STATE_FILE;
      if (saved.POLICY_STATE_FILE !== undefined) process.env.POLICY_STATE_FILE = saved.POLICY_STATE_FILE;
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
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
