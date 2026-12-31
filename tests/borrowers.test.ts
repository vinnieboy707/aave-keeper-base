// PURPOSE: Test file that checks borrowers.test for aave-keeper-base.
/**
 * Borrower log discovery on mainnet: 100-block chunks, host fallback on
 * refusal or rate limit, a per-host cooldown for 403/429, concise logs with no
 * request body, flashbots skipped for log ranges, and no silently skipped range.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  BORROW_LOG_FALLBACK_URLS,
  BORROW_LOG_SKIP_HOSTS,
  BorrowerIndex,
  DEFAULT_HOST_COOLDOWN_MS,
  borrowLogHostUrls,
  defaultBorrowChunkBlocks,
  type BorrowLogHost,
  type BorrowLogLogger,
} from '../src/borrowers.js';
import type { KeeperClient } from '../src/chain.js';
import type { Config } from '../src/config.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const USER_A = '0x00000000000000000000000000000000000000a1' as Address;
const USER_B = '0x00000000000000000000000000000000000000b2' as Address;
const USER_C = '0x00000000000000000000000000000000000000c3' as Address;
const BODY_MARKER = 'REQUEST-BODY-MUST-NOT-REACH-THE-LOG';

function config(overrides: Partial<Config> = {}): Config {
  return testConfig({
    chainId: 1,
    rpcUrls: ['https://ethereum-rpc.publicnode.com', 'https://rpc.flashbots.net'],
    poolAddress: POOL,
    maxBorrowers: 100,
    ...overrides,
  });
}

function clientAt(latest: bigint): KeeperClient {
  return withOverrides(realClient(config()), {
    getBlockNumber: async () => latest,
  });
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

/** A viem HttpRequestError shape: the full JSON-RPC request body is in the message. */
function httpError(status: number, details: string, body = BODY_MARKER): Error {
  return new Error(
    [
      'HTTP request failed.',
      '',
      `Status: ${status}`,
      'URL: https://rpc.example',
      `Request body: {"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{"marker":"${body}"}]}`,
      `Details: ${details}`,
      'Version: viem@2.21.45',
    ].join('\n'),
  );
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

  it('logs one cooldown line and retries the next host on a 429 rate limit', async () => {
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
    const errorLines = lines.filter((line) => line.startsWith('error '));
    assert.equal(errorLines.length, 1, 'one concise line per host cooldown, not one per chunk');
    const errorLine = errorLines[0];
    assert.ok(errorLine !== undefined, 'a host failure must log at error level');
    assert.match(errorLine, /host=slow\.example/);
    assert.match(errorLine, /status=429/);
    assert.match(errorLine, new RegExp(`cooldown=${Math.round(DEFAULT_HOST_COOLDOWN_MS / 1000)}s`));
    assert.ok(errorLine.includes(`range=${start}..${end}`));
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

  it('skips rpc.flashbots.net for log ranges and keeps the measured mainnet fallbacks', () => {
    assert.equal(BORROW_LOG_SKIP_HOSTS.has('rpc.flashbots.net'), true);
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

describe('BorrowerIndex host cooldown breaker', () => {
  it('cools a 403 invalid-parameters host after one chunk, logs no request body, and reads every chunk through the next host', async () => {
    const start = 26_242_168n;
    const latest = start + 499n; // five 100-block chunks
    const { logger, lines } = recorder();
    const blocked = fakeHost('ethereum-rpc.publicnode.com', 'https://ethereum-rpc.publicnode.com', () => {
      throw httpError(403, 'Invalid parameters were provided to the RPC method');
    });
    const good = fakeHost('mainnet.gateway.tenderly.co', 'https://mainnet.gateway.tenderly.co', () => [USER_A]);
    const index = new BorrowerIndex(clientAt(latest), config(), start, { hosts: [blocked, good], logger });

    const added = await index.refresh();

    assert.equal(added, 1);
    assert.equal(index.borrowers.size, 1);
    assert.equal(blocked.calls.length, 1, 'a 403 host must be called once, not once per chunk');
    assert.equal(good.calls.length, 5, 'the next host must read all five chunks');
    const errorLines = lines.filter((line) => line.startsWith('error '));
    assert.equal(errorLines.length, 1, 'one concise cooldown line for the whole scan');
    const line = errorLines[0] ?? '';
    assert.match(line, /Borrow log host in cooldown:/);
    assert.match(line, /host=ethereum-rpc\.publicnode\.com/);
    assert.match(line, /status=403/);
    assert.match(line, /cooldown=300s/);
    assert.match(line, /Invalid parameters were provided to the RPC method/);
    assert.match(line, /trying next host mainnet\.gateway\.tenderly\.co/);
    assert.equal(line.includes(BODY_MARKER), false, 'the request body must not be logged');
    assert.equal(line.includes('Request body'), false, 'the request body must not be logged');
    assert.equal(line.includes('eth_getLogs'), false, 'the request body must not be logged');
    assert.equal(lines.some((entry) => entry.includes('splitting Borrow log range')), false, 'no split is needed');
  });

  it('does not retry or split a single 403 invalid-parameters host, and retries the unread range after cooldown', async () => {
    const start = 1_000n;
    const latest = 1_099n;
    const { logger, lines } = recorder();
    let now = 0;
    let healthy = false;
    const host = fakeHost('ethereum-rpc.publicnode.com', 'https://ethereum-rpc.publicnode.com', () => {
      if (!healthy) throw httpError(403, 'Invalid parameters were provided to the RPC method');
      return [USER_A];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, {
      hosts: [host],
      hostCooldownMs: 60_000,
      now: () => now,
      logger,
    });

    await assert.rejects(
      () => index.refresh(),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /every host refused Borrow logs/);
        assert.match(message, /every host is in cooldown/);
        assert.equal(message.includes(BODY_MARKER), false, 'the body must not be in the thrown error');
        return true;
      },
    );
    assert.equal(host.calls.length, 1, 'the same host and range must not be retried');
    assert.equal(lines.filter((line) => line.includes('splitting Borrow log range')).length, 0, 'no split while cooling');
    const errorLines = lines.filter((line) => line.startsWith('error '));
    assert.equal(errorLines.length, 1);
    assert.match(errorLines[0] ?? '', /host=ethereum-rpc\.publicnode\.com/);
    assert.match(errorLines[0] ?? '', /status=403/);
    assert.match(errorLines[0] ?? '', /cooldown=60s/);
    assert.equal(index.borrowers.size, 0, 'a failed scan must not look like zero borrowers were found');

    now = 60_000;
    healthy = true;
    const added = await index.refresh();
    assert.equal(added, 1);
    assert.deepEqual(host.calls[1], { from: start, to: latest }, 'the retry starts at the first unread block');
  });

  it('skips a cooled 429 host on the next chunk and retries it after the cooldown expires', async () => {
    const start = 1_000n;
    const latest = 1_199n; // two 100-block chunks
    const { logger, lines } = recorder();
    let now = 0;
    const limited = fakeHost('rpc.flashbots.net', 'https://rpc.flashbots.net', () => {
      if (limited.calls.length === 1) throw new Error('HTTP 429 over rate limit');
      return [USER_A];
    });
    const backup = fakeHost('backup.example', 'https://backup.example/rpc', () => {
      now += 60_000;
      return [USER_B];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, {
      hosts: [limited, backup],
      hostCooldownMs: 60_000,
      now: () => now,
      logger,
    });

    const added = await index.refresh();

    assert.equal(added, 2);
    assert.equal(limited.calls.length, 2, 'the limited host is retried after the cooldown expires');
    assert.equal(backup.calls.length, 1, 'the backup host is not called once the limited host recovers');
    assert.equal(lines.filter((line) => line.startsWith('error ')).length, 1, 'only the first refusal logs');
    assert.match(lines.find((line) => line.startsWith('error ')) ?? '', /status=429/);
  });

  it('fails closed without splitting when every host is in cooldown, then retries the unread range after cooldown', async () => {
    const start = 1_000n;
    const latest = 1_099n;
    const { logger, lines } = recorder();
    let now = 0;
    let healthy = false;
    const first = fakeHost('one.example', 'https://one.example/rpc', () => {
      if (!healthy) throw httpError(429, 'over rate limit');
      return [USER_A, USER_B];
    });
    const second = fakeHost('two.example', 'https://two.example/rpc', () => {
      if (!healthy) throw httpError(429, 'over rate limit');
      return [USER_B];
    });
    const index = new BorrowerIndex(clientAt(latest), config(), start, {
      hosts: [first, second],
      hostCooldownMs: 60_000,
      now: () => now,
      logger,
    });

    await assert.rejects(
      () => index.refresh(),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /every host refused Borrow logs/);
        assert.match(message, /every host is in cooldown/);
        return true;
      },
    );
    assert.equal(first.calls.length, 1);
    assert.equal(second.calls.length, 1);
    assert.equal(lines.filter((line) => line.startsWith('error ')).length, 2, 'one cooldown line per host');
    assert.equal(lines.filter((line) => line.includes('splitting Borrow log range')).length, 0, 'no split while cooling');

    now = 60_000;
    healthy = true;
    const added = await index.refresh();
    assert.equal(added, 2);
    assert.deepEqual(first.calls[1], { from: start, to: latest }, 'the retry starts at the first unread block');
  });
});
