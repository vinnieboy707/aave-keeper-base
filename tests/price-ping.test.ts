// PURPOSE: Test file that checks price ping.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toFunctionSelector } from 'viem';
import {
  PRICE_PING_CHAINS,
  PricePingBook,
  adverseMovesForLegs,
  encodeGetAssetsPrices,
  decodeAssetsPrices,
  planPricePingPace,
  readChainPrices,
} from '../src/price-ping.js';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const ORACLE = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156';

test('one getAssetsPrices call carries all assets and matches the 4-byte selector', () => {
  const call = encodeGetAssetsPrices([WETH, USDC], ORACLE);
  assert.equal(call.to, ORACLE);
  assert.equal(call.assetCount, 2);
  assert.ok(call.data.startsWith(toFunctionSelector('function getAssetsPrices(address[]) view returns (uint256[])')));
  assert.ok(call.data.toLowerCase().includes(WETH.slice(2).toLowerCase()));
  assert.ok(call.data.toLowerCase().includes(USDC.slice(2).toLowerCase()));
  assert.throws(() => encodeGetAssetsPrices([], ORACLE), /empty asset list/);
});

test('each chain states its real block pace and never exceeds its host budget with extra headroom', () => {
  const eth = planPricePingPace(PRICE_PING_CHAINS.ethereum);
  assert.equal(eth.nominalBlockMs, 12_000);
  assert.equal(eth.realBlocksPerMinute, 5);
  assert.equal(eth.callsPerMinute, 5);
  assert.equal(eth.everyBlock, true);
  assert.equal(eth.insideBudget, true);
  assert.ok(eth.callsPerMinute <= eth.effectiveBudgetPerMinute);

  const base = planPricePingPace(PRICE_PING_CHAINS.base);
  assert.equal(base.nominalBlockMs, 200);
  assert.equal(base.realBlocksPerMinute, 300);
  assert.equal(base.requestedCallsPerMinute, 300);
  assert.equal(base.effectiveBudgetPerMinute, 73);
  assert.equal(base.blockInterval, 5);
  assert.equal(base.callsPerMinute, 60);
  assert.equal(base.insideBudget, true, 'Base is paced to 60/min, never every block at 300/min');
  assert.match(base.paceNote, /every 5 blocks = 60 calls\/min/);
  assert.ok(base.callsPerMinute <= base.hostBudgetPerMinute);

  const arb = planPricePingPace(PRICE_PING_CHAINS.arbitrum);
  assert.equal(arb.nominalBlockMs, 250);
  assert.equal(arb.realBlocksPerMinute, 240);
  assert.equal(arb.blockInterval, 4);
  assert.equal(arb.callsPerMinute, 60);
  assert.equal(arb.insideBudget, true, 'Arbitrum is paced to 60/min, never every block at 240/min');
  assert.ok(arb.callsPerMinute <= arb.effectiveBudgetPerMinute);

  const sol = planPricePingPace(PRICE_PING_CHAINS.solana);
  assert.equal(sol.callsPerMinute, 0);
  assert.match(sol.paceNote, /no Aave V3 oracle/);
});

test('the shared price book compares two reads of the same chain by block and detects both directions', () => {
  const book = new PricePingBook();
  book.record({ chain: 'base', block: '100', readAtMs: 1_000, prices: { [WETH]: '200000000000', [USDC]: '100000000' }, source: 'test oracle' });
  book.record({ chain: 'base', block: '101', readAtMs: 2_000, prices: { [WETH]: '199000000000', [USDC]: '100000000' }, source: 'test oracle' });
  const check = book.compare('base', '100', '101');
  assert.equal(check.ok, true);
  const weth = check.moves.find((move) => move.asset === WETH);
  assert.equal(weth?.direction, 'down');
  assert.equal(adverseMovesForLegs(check, [{ asset: WETH, side: 'output' }]).length, 1);
  assert.equal(adverseMovesForLegs(check, [{ asset: WETH, side: 'output' }])[0]?.asset, WETH);
  assert.equal(adverseMovesForLegs(check, [{ asset: WETH, side: 'input' }]).length, 0);
});

test('one live read makes exactly one eth_call carrying all assets, and a failed or zero answer is FAILED', async () => {
  const calls: { method: string; params: unknown[]; url: string }[] = [];
  const word = (value: number) => value.toString(16).padStart(64, '0');
  const encoded = `0x${word(32)}${word(2)}${word(100)}${word(200)}`;
  const mockFetch: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    calls.push({ method: body.method, params: body.params, url: String(input) });
    const result = body.method === 'eth_blockNumber' ? '0x64' : encoded;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
  };
  const config = { ...PRICE_PING_CHAINS.base, assets: [WETH, USDC] };
  const read = await readChainPrices({ config, fetchImpl: mockFetch });
  assert.equal(read.chain, 'base');
  assert.equal(read.block, '100');
  assert.deepEqual(read.prices, { [WETH.toLowerCase()]: '100', [USDC.toLowerCase()]: '200' });
  assert.equal(calls.filter((call) => call.method === 'eth_call').length, 1, 'one call returns all prices, never one call per asset');
  assert.equal(calls.find((call) => call.method === 'eth_call')?.params[0] !== undefined, true);
  assert.throws(() => decodeAssetsPrices(encoded, 1), /returned 2 price\(s\) for 1 asset/);
  assert.throws(() => decodeAssetsPrices(`0x${word(32)}${word(1)}${word(0)}`, 1), /zero price/);
  const failFetch: typeof fetch = async () => new Response('blocked', { status: 429 });
  await assert.rejects(() => readChainPrices({ config, fetchImpl: failFetch }), /FAILED.*HTTP 429/);
});

test('a missing, same-block or zero price is refused and never becomes a zero comparison', () => {
  const book = new PricePingBook();
  book.record({ chain: 'base', block: '100', readAtMs: 1_000, prices: { [WETH]: '200000000000' }, source: 'test oracle' });
  assert.match(book.compare('base', '100', '101').reason, /FAILED/);
  assert.match(book.compare('base', '100', '100').reason, /not newer/);
  assert.throws(() => book.record({ chain: 'base', block: '102', readAtMs: 2_000, prices: { [WETH]: '0' }, source: 'test' }), /FAILED or zero/);
  assert.throws(() => book.record({ chain: 'solana', block: '1', readAtMs: 1, prices: { [WETH]: '1' }, source: 'test' }), /no Aave oracle/);
});
