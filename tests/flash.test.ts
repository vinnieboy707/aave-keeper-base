import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodePath } from '../src/flash.js';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const WETH = '0x4200000000000000000000000000000000000006' as const;
const cbBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as const;

test('encodes a single-hop path as 43 bytes', () => {
  const path = encodePath([USDC, WETH], [500]);
  assert.equal(path.length, 2 + 43 * 2);
  assert.equal(path.toLowerCase(), `0x${USDC.slice(2)}0001f4${WETH.slice(2)}`.toLowerCase());
});

test('encodes a two-hop path as 66 bytes', () => {
  const path = encodePath([cbBTC, WETH, USDC], [500, 3000]);
  assert.equal(path.length, 2 + 66 * 2);
  assert.ok(path.toLowerCase().includes('000bb8'));
});

test('rejects a path with the wrong number of fees', () => {
  assert.throws(() => encodePath([USDC, WETH], []), /one fee per hop/);
});

test('rejects a path with a single token', () => {
  assert.throws(() => encodePath([USDC], []), /at least two tokens/);
});
