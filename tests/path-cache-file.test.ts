// PURPOSE: Test file that checks path cache file.test for aave-keeper-base.
/**
 * The path build on disk, between processes.
 *
 * A real restart still paid the whole RPC burst because the cache lived in
 * memory. The build is written to a small state file, keyed by chain, contract
 * and block, with a short expiry, and a stale or mismatched file is refused.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import { planChainPaths } from '../src/chain-paths.js';
import {
  PATH_CACHE_TTL_MS,
  loadPathCache,
  pathCachePath,
  readPathCache,
  serialisePathCache,
  savePathCache,
  swapPathCacheFile,
  writePathCache,
} from '../src/path-cache-file.js';

const CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as Address;
const OTHER = '0xb157626af1AFC4438222895540Fad665D97C807d' as Address;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const NOW = 1_800_000_000_000;
const KEY = { chainId: 1, contract: CONTRACT, block: 26_625_028n };

const plan = planChainPaths({
  labels: [{ label: 'WETH → USDC, 0.05%' }],
  reserves: new Map([
    ['WETH', WETH],
    ['USDC', USDC],
  ]),
  poolAt: () => '0x1111111111111111111111111111111111111111',
});

function text(at: number, key = KEY): string {
  return serialisePathCache(plan, [], key, at);
}

describe('a good file is reused', () => {
  it('round-trips through a real file with the same bytes and hash', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swap-paths-'));
    const file = pathCachePath(dir);
    writePathCache(file, text(NOW));
    const read = loadPathCache(file, KEY, NOW + 1_000);
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.entry.paths.length, 1);
    assert.equal(read.entry.paths[0]?.hash, plan.paths[0]?.hash);
    assert.equal(read.entry.paths[0]?.bytes, plan.paths[0]?.bytes);
    assert.equal(read.entry.block, Number(KEY.block));
    rmSync(dir, { recursive: true, force: true });
  });

  it('says why there is no file instead of failing', () => {
    const read = loadPathCache(join(tmpdir(), 'no-such-dir-buffy', 'swap-paths.json'), KEY, NOW);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /no cache file yet/);
    assert.equal(swapPathCacheFile(), 'state/swap-paths.json');
  });
});

describe('a fresh build is written for the next process', () => {
  it('writes the file that the next start reads, and does not cache a failed read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swap-paths-save-'));
    const file = pathCachePath(dir);
    assert.equal(savePathCache(file, plan, [], KEY, NOW), true, 'a good build is saved');
    const read = loadPathCache(file, KEY, NOW + 1);
    assert.equal(read.ok, true);
    if (read.ok) assert.equal(read.entry.paths[0]?.hash, plan.paths[0]?.hash);
    const failed = pathCachePath(join(dir, 'failed'));
    assert.equal(
      savePathCache(failed, plan, [{ symbol: 'WETH', reason: 'could not read the token' }], KEY, NOW),
      false,
      'an incomplete build is not cached',
    );
    assert.equal(loadPathCache(failed, KEY, NOW).ok, false);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('a stale file is refused', () => {
  it('refuses an entry older than the expiry and names its age', () => {
    const read = readPathCache(text(NOW), KEY, NOW + PATH_CACHE_TTL_MS + 1);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /stale/);
    assert.match(read.reason, /minutes ago/);
  });

  it('accepts one just inside the expiry', () => {
    const read = readPathCache(text(NOW), KEY, NOW + PATH_CACHE_TTL_MS - 1);
    assert.equal(read.ok, true);
  });

  it('refuses a file stamped in the future', () => {
    const read = readPathCache(text(NOW + 60_000), KEY, NOW);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /future/);
  });
});

describe('a mismatched file is refused', () => {
  it('refuses another contract', () => {
    const read = readPathCache(text(NOW), { ...KEY, contract: OTHER }, NOW);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /built for contract/);
  });

  it('refuses another chain', () => {
    const read = readPathCache(text(NOW), { ...KEY, chainId: 8453 }, NOW);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /built on chain 1, not 8453/);
  });

  it('refuses another block', () => {
    const read = readPathCache(text(NOW), { ...KEY, block: KEY.block + 1n }, NOW);
    assert.equal(read.ok, false);
    if (read.ok) return;
    assert.match(read.reason, /built at block 26625028, not 26625029/);
  });

  it('refuses another version and a file that is not JSON', () => {
    const old = readPathCache(text(NOW).replace('"version": 1', '"version": 0'), KEY, NOW);
    assert.equal(old.ok, false);
    if (!old.ok) assert.match(old.reason, /version 0/);
    const broken = readPathCache('{not json', KEY, NOW);
    assert.equal(broken.ok, false);
    if (!broken.ok) assert.match(broken.reason, /not valid JSON/);
  });

  it('refuses a file that holds no paths', () => {
    const empty = readPathCache(
      JSON.stringify({ version: 1, chainId: 1, contract: CONTRACT, block: 26625028, builtAt: NOW, paths: [] }),
      KEY,
      NOW,
    );
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.match(empty.reason, /holds no paths/);
  });
});

describe('the keeper uses the file and says where the paths came from', () => {
  it('reads the file, builds when it is refused, and logs the source', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /loadPathCache\(/, 'the keeper reads the file');
    assert.match(source, /savePathCache\(/, 'the keeper saves the file');
    assert.match(source, /source: pathSource/, 'the line names file or fresh');
    assert.match(source, /getBlockNumber\(\)/, 'the key carries the block');
  });
});
