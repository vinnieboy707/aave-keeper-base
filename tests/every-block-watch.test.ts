/**
 * Guard for the every-block watch on the 19 hot accounts (2026-12-29).
 *
 * The test fails if the hot set stops matching the measured snapshot, if a
 * block is skipped, if a stale reading is reused for the next block, or if a
 * failed host read is shown as zero instead of being retried on another host
 * and recorded FAILED.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  EveryBlockWatcher,
  HOT_NINETEEN_ACCOUNTS,
  HOT_NINETEEN_BLOCK,
  hotNineteenFromJson,
  readHotHealthAtBlock,
  type BlockHealthHost,
  type HostHealthReading,
} from '../src/every-block-watch.js';

const FILE = 'data/liquidation-scout/hot-19-2026-12-28.json';
const USER_A = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
const USER_B = '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292' as Address;

function row(address: Address, healthFactor: number, block: number, host: string): HostHealthReading {
  return {
    address: address.toLowerCase() as Address,
    healthFactor,
    healthFactorRaw: BigInt(Math.round(healthFactor * 1e9)) * 1_000_000_000n,
    debtUsd: 1_500_000,
    block,
    host,
  };
}

describe('the 19 hot accounts snapshot', () => {
  it('holds exactly the 19 measured accounts at block 26734379 and matches the module list', () => {
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as {
      schema?: string;
      chain?: { id?: number };
      block?: string;
      accounts?: { address: string; healthFactor?: number; debtUsd?: number }[];
    };
    assert.equal(raw.chain?.id, 1);
    assert.equal(raw.block, '26734379');
    assert.equal(HOT_NINETEEN_BLOCK, 26734379);
    assert.equal(raw.accounts?.length, 19);
    assert.equal(raw.accounts?.[0]?.address.toLowerCase(), USER_A);
    assert.equal(HOT_NINETEEN_ACCOUNTS.length, 19);
    assert.equal(HOT_NINETEEN_ACCOUNTS[0], USER_A);
    assert.equal(new Set(HOT_NINETEEN_ACCOUNTS).size, 19);
    assert.deepEqual(
      HOT_NINETEEN_ACCOUNTS,
      (raw.accounts ?? []).map((account) => account.address.toLowerCase() as Address),
    );
    const loaded = hotNineteenFromJson(raw);
    assert.equal(loaded.accounts.length, 19);
  });

  it('refuses a hot snapshot with a missing or duplicate account', () => {
    assert.throws(
      () => hotNineteenFromJson({ chain: { id: 1 }, block: '26734379', accounts: [] }),
      /19/,
    );
    const dup = Array.from({ length: 19 }, () => ({ address: USER_A }));
    assert.throws(() => hotNineteenFromJson({ chain: { id: 1 }, block: '26734379', accounts: dup }), /duplicate/);
  });
});

describe('the every-block watch', () => {
  it('reads fresh health at every block, one block after another, with no timer skip', async () => {
    const seenBlocks: number[] = [];
    const healthByBlock = new Map<number, number>([
      [26734380, 1.0009],
      [26734381, 1.0004],
      [26734382, 0.9991],
    ]);
    const host: BlockHealthHost = {
      host: 'primary',
      read: async (accounts, block) => {
        seenBlocks.push(block);
        const health = healthByBlock.get(block);
        if (health === undefined) throw new Error(`no fixture health for block ${block}`);
        return accounts.map((account) =>
          row(account, account === USER_A ? health : 1.001, block, 'primary'),
        );
      },
    };
    const watcher = new EveryBlockWatcher({ accounts: [USER_A, USER_B], hosts: [host] });
    const first = await watcher.handleBlock(26734380, 1_000);
    const second = await watcher.handleBlock(26734381, 2_000);
    const third = await watcher.handleBlock(26734382, 3_000);
    assert.deepEqual(seenBlocks, [26734380, 26734381, 26734382], 'every block must be read at its own number');
    assert.equal(first.status, 'OK');
    assert.equal(second.status, 'OK');
    assert.equal(third.status, 'OK');
    assert.equal(watcher.records.length, 3);
    assert.equal(watcher.latest.get(USER_A)?.block, 26734382);
    assert.equal(watcher.latest.get(USER_A)?.healthFactor, 0.9991);
    assert.equal(watcher.crossed(watcher.latest).length, 1, 'the latest reading below 1.00 is reported as crossed');
    assert.ok(third.readings?.find((entry) => entry.address === USER_A)?.healthFactor === 0.9991);
    assert.equal(watcher.failedBlocks.length, 0);
    const source = readFileSync('src/every-block-watch.ts', 'utf8');
    assert.doesNotMatch(source, /15\s*\*\s*60_000|900_000|900000/, 'the every-block watch must not use a 15-minute timer');
  });

  it('retries another host on a failed block read and records FAILED only when all hosts fail', async () => {
    const calls: string[] = [];
    const primary: BlockHealthHost = {
      host: 'primary',
      read: async (_accounts, block) => {
        calls.push(`primary:${block}`);
        throw new Error('primary timeout');
      },
    };
    const secondary: BlockHealthHost = {
      host: 'secondary',
      read: async (accounts, block) => {
        calls.push(`secondary:${block}`);
        return accounts.map((account) => row(account, 1.0009, block, 'secondary'));
      },
    };
    const ok = await readHotHealthAtBlock({ block: 500, accounts: [USER_A], hosts: [primary, secondary] });
    assert.equal(ok.status, 'OK');
    if (ok.status === 'OK') {
      assert.equal(ok.host, 'secondary');
      assert.equal(ok.readings[0]?.host, 'secondary');
      assert.equal(ok.attempts.length, 2);
      assert.equal(ok.attempts[0]?.ok, false);
      assert.match(ok.attempts[0]?.error ?? '', /primary timeout/);
      assert.equal(ok.attempts[1]?.ok, true);
    }
    assert.deepEqual(calls, ['primary:500', 'secondary:500']);
  });

  it('records FAILED for a block whose hosts all fail and never turns it into a zero reading', async () => {
    let failBlock = 501;
    const hosts: BlockHealthHost[] = [
      {
        host: 'primary',
        read: async (accounts, block) => {
          if (block === failBlock) throw new Error('primary down');
          return accounts.map((account) => row(account, 1.0008, block, 'primary'));
        },
      },
      {
        host: 'secondary',
        read: async (accounts, block) => {
          if (block === failBlock) throw new Error('secondary down');
          return accounts.map((account) => row(account, 1.0008, block, 'secondary'));
        },
      },
    ];
    const watcher = new EveryBlockWatcher({ accounts: [USER_A], hosts });
    const good = await watcher.handleBlock(500, 1_000);
    assert.equal(good.status, 'OK');
    const failed = await watcher.handleBlock(failBlock, 2_000);
    assert.equal(failed.status, 'FAILED');
    if (failed.status === 'FAILED') {
      assert.match(failed.error, /primary down|secondary down/);
      assert.equal(failed.attempts.length, 2);
      assert.equal(failed.readings, undefined, 'a failed block has no readings to read as zero');
    }
    assert.deepEqual(watcher.failedBlocks, [failBlock]);
    assert.equal(watcher.failedCount, 1);
    assert.equal(watcher.latest.get(USER_A)?.block, 500, 'a failed block must not overwrite the last good health');
    failBlock = -1;
    const recovered = await watcher.handleBlock(502, 3_000);
    assert.equal(recovered.status, 'OK');
    assert.equal(watcher.latest.get(USER_A)?.block, 502);
    assert.equal(watcher.records.length, 3);
  });

  it('wires the 19 hot accounts into every keeper head alongside the 8 priority accounts', () => {
    const triggers = readFileSync('src/triggers.ts', 'utf8');
    assert.match(triggers, /everyBlockUsers\?: \(\) => readonly Address\[\]/);
    assert.match(triggers, /\[\.\.\.priority, \.\.\.everyBlock, \.\.\.this\.options\.users\(\)\]/);
    const index = readFileSync('src/index.ts', 'utf8');
    assert.match(index, /everyBlockUsers: \(\) => HOT_NINETEEN_ACCOUNTS/);
    assert.match(index, /priorityUsers: \(\) => PRIORITY_ACCOUNTS/);
  });
});
