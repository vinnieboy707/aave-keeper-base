/**
 * Borrower log discovery on mainnet: 100-block chunks, host fallback on
 * refusal or rate limit, loud failures, and no silently skipped range.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  BORROW_LOG_FALLBACK_URLS,
  BorrowerIndex,
  borrowLogHostUrls,
  defaultBorrowChunkBlocks,
  type BorrowLogHost,
  type BorrowLogLogger,
} from '../src/borrowers.js';
import type { KeeperClient } from '../src/chain.js';
import type { Config } from '../src/config.js';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const USER_A = '0x00000000000000000000000000000000000000a1' as Address;
const USER_B = '0x00000000000000000000000000000000000000b2' as Address;
const USER_C = '0x00000000000000000000000000000000000000c3' as Address;

function config(overrides: Partial<Config> = {}): Config {
  return {
    chainId: 1,
    rpcUrls: ['https://ethereum-rpc.publicnode.com', 'https://rpc.flashbots.net'],
    poolAddress: POOL,
    maxBorrowers: 100,
    ...overrides,
  } as unknown as Config;
}

function clientAt(latest: bigint): KeeperClient {
  return {
    getBlockNumber: async () => latest,
  } as unknown as KeeperClient;
}

interface RecordedCall {
  from: bigint;
  to: bigint;
}

interface FakeHost extends BorrowLogHost {
  calls: RecordedCall[];
}

function fakeHost(
  name: string,
  url: string,
  answer: (from: bigint, to: bigint, call: number) => Promise<readonly Address[]> | readonly Address[],
): FakeHost {
  const calls: RecordedCall[] = [];
  return {
    name,
    url,
    calls,
    async getBorrowers(from: bigint, to: bigint): Promise<readonly Address[]> {
      calls.push({ from, to });
      return await answer(from, to, calls.length);
    },
  };
}

function recorder(): { logger: BorrowLogLogger; lines: string[] } {
  const lines: string[] = [];
  const record = (level: string) => (message: string) => {
    lines.push(`${level} ${message}`);
  };
  return {
    lines,
    logger: {
      debug: record('debug'),
      warn: record('warn'),
      error: record('error'),
    },
  };
}

describe('BorrowerIndex mainnet chunking and fallback', () => {
  it('uses 100-block chunks on mainnet and requests every block exactly once', async () => {
    assert.equal(defaultBorrowChunkBlocks(1), 100n);
    assert.equal(defaultBorrowChunkBlocks(8453), 40_000n);

    const start = 26_242_168n;
    const latest = 26_242_417n; // 250 blocks: 100 + 100 + 50
    const host = fakeHost('rpc.flashbots.net', 'https://rpc.flashbots.net', (from, to) => {
      const blocks = to - from + 1n;
      assert.ok(blocks <= 100n, `a mainnet Borrow chunk must be at most 100 blocks, got ${blocks}`);
      return [USER_A, USER_B, USER_C];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, { hosts: [host] });

    const added = await index.refresh();

    assert.deepEqual(host.calls, [
      { from: 26_242_168n, to: 26_242_267n },
      { from: 26_242_268n, to: 26_242_367n },
      { from: 26_242_368n, to: 26_242_417n },
    ]);
    assert.equal(host.calls[0]?.from, start, 'the first mainnet Borrow chunk must start at 100 blocks');
    assert.equal(host.calls[0]?.to, start + 99n, 'the first mainnet Borrow chunk must be 100 blocks');
    assert.equal(added, 3);
    assert.equal(index.borrowers.size, 3);
  });

  it('logs the host, range and error and retries the next host on refusal or rate limit', async () => {
    const start = 26_242_168n;
    const end = start + 99n;
    const { logger, lines } = recorder();
    const slow = fakeHost('slow.example', 'https://slow.example/rpc', () => {
      throw new Error('HTTP 429 rate limit exceeded');
    });
    const good = fakeHost('good.example', 'https://good.example/rpc', () => [USER_A]);
    const index = new BorrowerIndex(clientAt(end), config(), start, { hosts: [slow, good], logger });

    const added = await index.refresh();

    assert.equal(added, 1);
    assert.equal(index.borrowers.has(USER_A), true);
    assert.deepEqual(slow.calls, [{ from: start, to: end }]);
    assert.deepEqual(good.calls, [{ from: start, to: end }]);
    const errorLine = lines.find((line) => line.startsWith('error '));
    assert.ok(errorLine !== undefined, 'a host failure must log at error level');
    assert.match(errorLine, /host=slow\.example/);
    assert.match(errorLine, new RegExp(`range=${start}\\.\\.${end}`));
    assert.match(errorLine, /429 rate limit exceeded/);
    assert.match(errorLine, /trying next host good\.example/);
  });

  it('never leaks a keyed RPC URL or key in the log or the thrown error', async () => {
    const keyed = 'https://eth.example/v2/abcdefghijklmnopqrstuv';
    const start = 26_242_168n;
    const end = start + 99n;
    const { logger, lines } = recorder();
    const bad = fakeHost('eth.example', keyed, () => {
      throw new Error(`POST ${keyed} failed with HTTP 403`);
    });
    const index = new BorrowerIndex(clientAt(end), config(), start, { hosts: [bad], logger });

    await assert.rejects(
      () => index.refresh(),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /every host refused Borrow logs/);
        assert.equal(message.includes('abcdefghijklmnopqrstuv'), false, 'the key must not be in the thrown error');
        assert.equal(message.includes('https://'), false, 'the full URL must not be in the thrown error');
        return true;
      },
    );
    const output = lines.join('\n');
    assert.equal(output.includes('abcdefghijklmnopqrstuv'), false, 'the key must not be logged');
    assert.equal(output.includes('https://'), false, 'the full URL must not be logged');
    assert.match(output, /host=eth\.example/);
  });

  it('splits a refused chunk and reads both halves instead of dropping the range', async () => {
    const start = 1_000n;
    const latest = 1_199n; // 200 blocks: one 200-block chunk, then two 100-block halves
    const { logger, lines } = recorder();
    const host = fakeHost('limited.example', 'https://limited.example/rpc', (_from, to, call) => {
      void call;
      const from = host.calls[host.calls.length - 1]?.from ?? 0n;
      const blocks = to - from + 1n;
      if (blocks > 100n) throw new Error('ranges over 100 blocks are not supported');
      return from === 1_000n ? [USER_A] : [USER_B];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, {
      hosts: [host],
      chunkBlocks: 200n,
      logger,
    });

    const added = await index.refresh();

    assert.equal(added, 2);
    assert.equal(index.borrowers.has(USER_A), true);
    assert.equal(index.borrowers.has(USER_B), true);
    assert.deepEqual(host.calls, [
      { from: 1_000n, to: 1_199n },
      { from: 1_000n, to: 1_099n },
      { from: 1_100n, to: 1_199n },
    ]);
    assert.ok(lines.some((line) => line.includes('splitting Borrow log range 1000..1199')), 'the split is logged');
  });

  it('fails closed when every host refuses and retries from the unread block without skipping', async () => {
    const start = 1_000n;
    const latest = 1_099n;
    const { logger } = recorder();
    let healthy = false;
    const host = fakeHost('flaky.example', 'https://flaky.example/rpc', (from, to) => {
      void from;
      void to;
      if (!healthy) throw new Error('all requests refused');
      return [USER_A, USER_B];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, {
      hosts: [host],
      logger,
    });

    await assert.rejects(
      () => index.refresh(),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /Borrow log range 1000\.\.1024 \(25 blocks\) was refused by every host/);
        assert.match(message, /all requests refused/);
        return true;
      },
    );
    assert.equal(index.borrowers.size, 0, 'a failed scan must not look like zero borrowers were found');

    const callsBeforeRetry = host.calls.length;
    healthy = true;
    const added = await index.refresh();
    assert.equal(added, 2);
    assert.equal(index.borrowers.has(USER_A), true);
    assert.equal(index.borrowers.has(USER_B), true);
    assert.deepEqual(host.calls[callsBeforeRetry], { from: start, to: latest }, 'the retry starts at the first unread block');
    assert.equal(
      host.calls.slice(callsBeforeRetry).some((call) => call.to > 1_099n),
      false,
      'the retry stays inside the configured latest block',
    );
  });

  it('still reads every chunk when the borrower cap is reached, so no range is skipped', async () => {
    const start = 26_242_168n;
    const latest = 26_242_417n;
    const { logger, lines } = recorder();
    const host = fakeHost('good.example', 'https://good.example/rpc', () => [USER_A, USER_B]);
    const index = new BorrowerIndex(clientAt(latest), config({ maxBorrowers: 1 }), start, {
      hosts: [host],
      logger,
    });

    await index.refresh();

    assert.equal(host.calls.length, 3, 'all three chunks are read even after the cap is reached');
    assert.equal(index.borrowers.size, 1);
    assert.ok(lines.some((line) => line.includes('borrower cap reached at 1')));
    assert.equal(await index.refresh(), 0, 'the cursor advanced past the fully read range');
    assert.equal(host.calls.length, 3, 'no block is scanned a second time after a complete pass');
  });

  it('adds the measured mainnet fallback hosts after configured hosts without duplicates', () => {
    assert.deepEqual(BORROW_LOG_FALLBACK_URLS[1], [
      'https://mainnet.gateway.tenderly.co',
      'https://cloudflare-eth.com',
    ]);
    assert.deepEqual(
      borrowLogHostUrls({
        chainId: 1,
        rpcUrls: [
          'https://ethereum-rpc.publicnode.com',
          'https://rpc.flashbots.net',
          'https://mainnet.gateway.tenderly.co',
        ],
      }),
      [
        'https://ethereum-rpc.publicnode.com',
        'https://rpc.flashbots.net',
        'https://mainnet.gateway.tenderly.co',
        'https://cloudflare-eth.com',
      ],
    );
    assert.deepEqual(
      borrowLogHostUrls({ chainId: 8453, rpcUrls: ['https://base-rpc.publicnode.com'] }),
      ['https://base-rpc.publicnode.com'],
    );
  });
});
