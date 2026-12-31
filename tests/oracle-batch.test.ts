// PURPOSE: Test file that checks oracle batch.test for aave-keeper-base.
/**
 * The batched oracle read: one call, the same prices, and a loud way back.
 *
 * The merge is only worth having if three things hold, and each one is a test
 * here:
 *
 *   1. the batched answer is the same number as the separate calls at the same
 *      block, for more than five assets;
 *   2. a dead multicall falls back to those separate calls and says so, with the
 *      count and the block;
 *   3. an asset that answered nothing is FAILED and absent from the map. It is
 *      never a price of zero, because zero prices a position as liquidatable.
 *
 * The fake client decodes the real `aggregate3` calldata this module encodes and
 * answers from the same table the individual path uses, so equal prices are
 * evidence about the encoding, not about a mock's return value.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decodeFunctionData,
  encodeFunctionResult,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { oracleAbi } from '../src/abi.js';
import { MULTICALL3, priceCallData, readMulticall3, readOraclePrices } from '../src/oracle-batch.js';

const ORACLE = '0x00000000000000000000000000000000000000dd' as Address;
const WETH = '0x00000000000000000000000000000000000000e1' as Address;
const USDC = '0x00000000000000000000000000000000000000e2' as Address;
const WBTC = '0x00000000000000000000000000000000000000e3' as Address;
const DAI = '0x00000000000000000000000000000000000000e4' as Address;
const WEETH = '0x00000000000000000000000000000000000000e5' as Address;
const LINK = '0x00000000000000000000000000000000000000e6' as Address;
const ASSETS = [WETH, USDC, WBTC, DAI, WEETH, LINK];
const BLOCK = 26_627_090n;

const PRICES = new Map<Address, bigint>([
  [WETH, 148_181_760_810n],
  [USDC, 99_996_907n],
  [WBTC, 4_211_000_000_000n],
  [DAI, 99_980_000n],
  [WEETH, 164_556_891_008n],
  [LINK, 2_970_000_000n],
]);

const multicall3Abi = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);


interface Fake {
  /** Cast to the client type at the call site, as the other fake clients do. */
  client: unknown;
  methods: string[];
}

/** `broken` fails every aggregate3 call; `reverting` fails one inner call. */
function fake(options: { broken?: boolean; reverting?: readonly Address[] } = {}): Fake {
  const methods: string[] = [];
  const priceOf = (asset: Address): bigint => {
    if (options.reverting?.some((entry) => entry.toLowerCase() === asset.toLowerCase()) === true) {
      throw new Error('execution reverted: Oracle price unavailable');
    }
    // A decoded address comes back checksummed; the table is keyed lowercase.
    const value = PRICES.get(asset.toLowerCase() as Address);
    if (value === undefined) throw new Error(`no price for ${asset}`);
    return value;
  };

  const client = {
    call: async (input: { to: Address; data: Hex; blockNumber?: bigint }): Promise<{ data: Hex }> => {
      methods.push('call');
      assert.equal(input.to, MULTICALL3, 'the batch must go to Multicall3');
      assert.equal(input.blockNumber, BLOCK, 'the batch must be pinned to the block');
      if (options.broken === true) throw new Error('HTTP request failed: 503 Service Unavailable');
      const decoded = decodeFunctionData({ abi: multicall3Abi, data: input.data });
      if (decoded.functionName !== 'aggregate3') throw new Error(`unexpected call ${decoded.functionName}`);
      const calls = decoded.args[0];
      const rows = calls.map((call) => {
        try {
          const inner = decodeFunctionData({ abi: oracleAbi, data: call.callData });
          if (inner.functionName !== 'getAssetPrice') throw new Error(`unexpected inner call ${inner.functionName}`);
          return {
            success: true,
            returnData: encodeFunctionResult({
              abi: oracleAbi,
              functionName: 'getAssetPrice',
              result: priceOf(inner.args[0]),
            }),
          };
        } catch {
          // strict: the inner revert is the answer this test is modelling, and the row carries it
          return { success: false, returnData: '0x' as Hex };
        }
      });
      return { data: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: rows }) };
    },
    readContract: async (input: {
      address: Address;
      functionName: string;
      args?: readonly unknown[];
      blockNumber?: bigint;
    }): Promise<bigint> => {
      methods.push('readContract');
      assert.equal(input.functionName, 'getAssetPrice');
      assert.equal(input.blockNumber, BLOCK, 'the fallback must be pinned to the same block');
      const asset = input.args?.[0];
      assert.ok(typeof asset === 'string', 'the fallback must name the asset');
      return priceOf(asset as Address);
    },
  };
  return { client, methods };
}

describe('the batched oracle read', () => {
  it('readMulticall3 makes no request for an empty list and returns the rows for one call', async () => {
    const empty = fake();
    assert.deepEqual(await readMulticall3({ client: empty.client as never, calls: [] }), []);
    assert.deepEqual(empty.methods, [], 'an empty call list must cost no request');

    const one = fake();
    const rows = await readMulticall3({
      client: one.client as never,
      calls: [
        {
          target: ORACLE,
          allowFailure: true,
          callData: priceCallData(WETH),
        },
      ],
      blockNumber: BLOCK,
    });
    assert.equal(one.methods.length, 1);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.success, true);
  });

  it('is one call, and the same prices as separate calls at the same block', async () => {
    const batched = await readOraclePrices({ client: fake().client as never, oracle: ORACLE, assets: ASSETS, blockNumber: BLOCK });
    assert.equal(batched.source, 'multicall3');
    assert.equal(batched.calls, 1, 'the batch must cost one call');
    assert.deepEqual(batched.failed, []);
    assert.equal(batched.prices.size, ASSETS.length);

    const separate: bigint[] = [];
    for (const asset of ASSETS) {
      const one = await readOraclePrices({ client: fake().client as never, oracle: ORACLE, assets: [asset], blockNumber: BLOCK });
      const price = one.prices.get(asset);
      assert.ok(price !== undefined, `${asset} answered nothing on the single path`);
      separate.push(price);
    }
    assert.deepEqual(separate, ASSETS.map((asset) => batched.prices.get(asset)));
  });

  it('falls back to the individual calls when the multicall fails, and counts them', async () => {
    const stub = fake({ broken: true });
    const batch = await readOraclePrices({ client: stub.client as never, oracle: ORACLE, assets: ASSETS, blockNumber: BLOCK });
    assert.equal(batch.source, 'individual');
    assert.equal(batch.calls, ASSETS.length + 1, 'the failed aggregate plus one call per asset');
    assert.equal(batch.prices.size, ASSETS.length, 'the fallback must return real prices');
    assert.deepEqual(batch.failed, []);
    assert.deepEqual(stub.methods, ['call', ...ASSETS.map(() => 'readContract')]);
  });

  it('reports an asset that answered nothing as FAILED, never as zero', async () => {
    const batch = await readOraclePrices({
      client: fake({ reverting: [WEETH] }).client as never,
      oracle: ORACLE,
      assets: ASSETS,
      blockNumber: BLOCK,
    });
    assert.equal(batch.prices.has(WEETH), false, 'a reverted price must not enter the map');
    assert.equal(batch.failed.length, 1);
    assert.match(batch.failed[0]?.reason ?? '', /reverted inside the multicall/);
    for (const price of batch.prices.values()) assert.ok(price > 0n, 'no zero price may be returned');
  });

  it('does not read at all with no assets', async () => {
    const stub = fake();
    const batch = await readOraclePrices({ client: stub.client as never, oracle: ORACLE, assets: [], blockNumber: BLOCK });
    assert.equal(batch.calls, 0);
    assert.equal(batch.prices.size, 0);
    assert.deepEqual(stub.methods, []);
  });

  it('keeps the inner call encoding stable: the selector, then the address', () => {
    const data = priceCallData(WETH);
    assert.match(data, /^0xb3596f07/, 'selector for getAssetPrice(address)');
    assert.equal(data.length, 74);
    assert.equal(data.slice(10).toLowerCase(), `${'0'.repeat(24)}${WETH.slice(2).toLowerCase()}`);
  });
});
