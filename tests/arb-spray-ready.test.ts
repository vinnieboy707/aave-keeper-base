// PURPOSE: Test file that checks arb spray ready.test for aave-keeper-base.
/**
 * Front-runner readiness (src/arb-spray-ready.ts) and its read-only CLI.
 * Every test guards one rule: a full fresh snapshot READY, missing code or a
 * failed canonical view treated as FAILED stale address, zero/equal owner and
 * operator, profit floor / gas cap / loan cap, paused / provider / allowed
 * pools, wiring mismatches, one pinned block with the oracle-sized $100 loan,
 * and CLI wiring that reads fresh and never signs or sends.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { zeroAddress, type Address } from 'viem';
import { ARB_EXECUTABLE_PAIRS, type ArbExecutablePair } from '../src/arbitrage.js';
import {
  evaluateSprayReadiness,
  expectedWiring,
  formatSprayReadiness,
  readSprayReadiness,
  type SprayReadinessReader,
  type SprayReadinessSnapshot,
} from '../src/arb-spray-ready.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const PAIR = ARB_EXECUTABLE_PAIRS[0] as ArbExecutablePair;
const CONTRACT = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as Address;
const OWNER = '0x1111111111111111111111111111111111111111' as Address;
const OPERATOR = '0x2222222222222222222222222222222222222222' as Address;
const EXPECTED = expectedWiring(PAIR);
const NOW_MS = Date.UTC(2026, 11, 27, 22, 5, 0);
const LOAN = 33_333_333_333_333_333n; // approx $100 of WETH at $3,000

function snapshot(overrides: Partial<SprayReadinessSnapshot> = {}): SprayReadinessSnapshot {
  return {
    chain: 'ethereum',
    chainId: 1,
    contract: CONTRACT,
    blockNumber: 26_724_534n,
    readAtMs: NOW_MS,
    codeBytes: 7678,
    gasPriceWei: 1_000_000_000n,
    amountIn: LOAN,
    owner: OWNER,
    operator: OPERATOR,
    minProfitBps: 0n,
    maxGasPrice: 2_000_000_000n,
    maxLoan: LOAN * 2n,
    paused: false,
    providerEnabled: true,
    allowedPoolA: true,
    allowedPoolB: true,
    router: EXPECTED.router,
    v3Factory: EXPECTED.v3Factory,
    weth: EXPECTED.weth,
    pool: EXPECTED.pool,
    oracle: EXPECTED.oracle,
    expected: EXPECTED,
    ...overrides,
  };
}

function reader(overrides: Partial<SprayReadinessReader> = {}): SprayReadinessReader {
  return {
    blockNumber: async () => 26_724_534n,
    code: async () => '0x60006000',
    gasPrice: async () => 1_000_000_000n,
    owner: async () => OWNER,
    operator: async () => OPERATOR,
    minProfitBps: async () => 0n,
    maxGasPrice: async () => 2_000_000_000n,
    maxLoan: async () => LOAN * 2n,
    paused: async () => false,
    providerEnabled: async () => true,
    allowedPool: async () => true,
    assetPrice: async () => 3_000_0000_0000n,
    router: async () => EXPECTED.router,
    v3Factory: async () => EXPECTED.v3Factory,
    weth: async () => EXPECTED.weth,
    pool: async () => EXPECTED.pool,
    oracle: async () => EXPECTED.oracle,
    ...overrides,
  };
}

function input() {
  return {
    chain: 'ethereum' as const,
    chainId: 1,
    contract: CONTRACT,
    pair: PAIR,
    sizeUsd: 100,
    baseDecimals: PAIR.baseDecimals,
  };
}

test('ready: a full fresh snapshot is READY with one pinned block and California read time', () => {
  const result = evaluateSprayReadiness(snapshot());
  assert.equal(result.ok, true);
  assert.equal(result.ready, true);
  assert.equal(result.stale, false);
  assert.deepEqual(result.problems, []);
  assert.equal(result.blockNumber, 26_724_534n);
  assert.equal(result.readAtLosAngeles, '2026-12-27 02:05 PM PST');
  assert.equal(result.readAtUtc, '2026-12-27T22:05:00.000Z');
  assert.equal(result.state?.operator, OPERATOR);
  const text = formatSprayReadiness(result).join('\n');
  assert.match(text, /READY:/);
  assert.match(text, /block 26724534/);
  assert.match(text, /operator 0x2222/);
});

test('ready: missing or empty contract code is FAILED stale address', async () => {
  const noCode = evaluateSprayReadiness(snapshot({ codeBytes: 0 }));
  assert.equal(noCode.ok, false);
  assert.equal(noCode.ready, false);
  assert.equal(noCode.stale, true);
  assert.match(noCode.reason, /^FAILED stale address 0xAbCdEf/);
  assert.match(noCode.reason, /no contract code on ethereum block 26724534/);

  const empty = await readSprayReadiness(reader({ code: async () => '0x' }), input());
  assert.equal(empty.ok, false);
  assert.equal(empty.stale, true);
  assert.match(empty.reason, /^FAILED stale address 0xAbCdEf/);

  const noAddress = await readSprayReadiness(reader({ code: async () => undefined }), input());
  assert.equal(noAddress.stale, true);
  assert.match(noAddress.reason, /^FAILED stale address/);
});

test('ready: a canonical view that reverts is FAILED stale address, and a failed block read is FAILED', async () => {
  const stale = await readSprayReadiness(
    reader({
      maxLoan: async () => {
        throw new Error('The contract function "maxLoan" reverted.');
      },
    }),
    input(),
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.ready, false);
  assert.equal(stale.stale, true);
  assert.match(stale.reason, /^FAILED stale address 0xAbCdEf/);
  assert.match(stale.reason, /maxLoan/);
  assert.match(stale.reason, /block 26724534/);

  const noBlock = await readSprayReadiness(
    reader({
      blockNumber: async () => {
        throw new Error('RPC timeout');
      },
    }),
    input(),
  );
  assert.equal(noBlock.ok, false);
  assert.equal(noBlock.stale, false);
  assert.match(noBlock.reason, /^FAILED could not read the latest block on ethereum: RPC timeout/);
});

test('ready: zero or equal owner and operator refuse readiness by name', () => {
  const ownerZero = evaluateSprayReadiness(snapshot({ owner: zeroAddress }));
  assert.equal(ownerZero.ok, false);
  assert.equal(ownerZero.stale, false);
  assert.ok(ownerZero.problems.some((p) => p.includes('owner() is zero')));

  const operatorZero = evaluateSprayReadiness(snapshot({ operator: zeroAddress }));
  assert.ok(operatorZero.problems.some((p) => p.includes('operator() is zero')));

  const same = evaluateSprayReadiness(snapshot({ owner: OPERATOR, operator: OPERATOR }));
  assert.equal(same.ok, false);
  assert.ok(same.problems.some((p) => p.includes('owner() and operator() are the same wallet')));
});

test('ready: profit floor, gas cap and loan cap refuse by name', () => {
  const floor = evaluateSprayReadiness(snapshot({ minProfitBps: 10_001n }));
  assert.equal(floor.ok, false);
  assert.ok(floor.problems.some((p) => p.includes('minProfitBps 10001 is above 10,000')));

  const gasUnset = evaluateSprayReadiness(snapshot({ maxGasPrice: 0n }));
  assert.ok(gasUnset.problems.some((p) => p.includes('maxGasPrice is 0 (GasCapUnset)')));

  const gasLow = evaluateSprayReadiness(snapshot({ maxGasPrice: 999_999_999n }));
  assert.ok(gasLow.problems.some((p) => p.includes('maxGasPrice 999999999 is below the block gas price 1000000000')));

  const loan = evaluateSprayReadiness(snapshot({ maxLoan: LOAN - 1n }));
  assert.ok(loan.problems.some((p) => p.includes('maxLoan(WETH)') && p.includes('is below the $100 loan')));
});

test('ready: paused, Aave provider disabled or an unallowed executable pool refuses by name', () => {
  const paused = evaluateSprayReadiness(snapshot({ paused: true }));
  assert.equal(paused.ok, false);
  assert.ok(paused.problems.some((p) => p.includes('paused() is true')));

  const provider = evaluateSprayReadiness(snapshot({ providerEnabled: false }));
  assert.ok(provider.problems.some((p) => p.includes('providerEnabled(1 Aave) is false')));

  const poolA = evaluateSprayReadiness(snapshot({ allowedPoolA: false }));
  assert.ok(poolA.problems.some((p) => p.includes(`allowedPool(${EXPECTED.poolA}) is false`)));

  const poolB = evaluateSprayReadiness(snapshot({ allowedPoolB: false }));
  assert.ok(poolB.problems.some((p) => p.includes(`allowedPool(${EXPECTED.poolB}) is false`)));
});

test('ready: router, factory, WETH, Aave pool and oracle mismatches refuse by name', () => {
  const other = '0x3333333333333333333333333333333333333333' as Address;
  const router = evaluateSprayReadiness(snapshot({ router: other }));
  assert.equal(router.ok, false);
  assert.ok(router.problems.some((p) => p.includes('router()') && p.includes('is not the expected SwapRouter02')));
  const factory = evaluateSprayReadiness(snapshot({ v3Factory: other }));
  assert.ok(factory.problems.some((p) => p.includes('v3Factory()') && p.includes('is not the expected factory')));
  const weth = evaluateSprayReadiness(snapshot({ weth: other }));
  assert.ok(weth.problems.some((p) => p.includes('weth()') && p.includes('is not the expected WETH')));
  const pool = evaluateSprayReadiness(snapshot({ pool: other }));
  assert.ok(pool.problems.some((p) => p.includes('pool()') && p.includes('is not the expected Aave pool')));
  const oracle = evaluateSprayReadiness(snapshot({ oracle: other }));
  assert.ok(oracle.problems.some((p) => p.includes('oracle()') && p.includes('is not the expected Aave oracle')));
});

test('ready: fresh read pins every view to one block and sizes the $100 loan from the fresh oracle price', async () => {
  const seenBlocks: bigint[] = [];
  let blockCalls = 0;
  let priceCalls = 0;
  const pinned = reader({
    blockNumber: async () => {
      blockCalls += 1;
      return 26_724_600n;
    },
    code: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return '0x60006000';
    },
    owner: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return OWNER;
    },
    operator: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return OPERATOR;
    },
    minProfitBps: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return 0n;
    },
    maxGasPrice: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return 2_000_000_000n;
    },
    maxLoan: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return 33_333_333_333_333_333n;
    },
    paused: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return false;
    },
    providerEnabled: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return true;
    },
    allowedPool: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return true;
    },
    assetPrice: async (blockNumber) => {
      priceCalls += 1;
      seenBlocks.push(blockNumber);
      return 3_000_0000_0000n;
    },
    router: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return EXPECTED.router;
    },
    v3Factory: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return EXPECTED.v3Factory;
    },
    weth: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return EXPECTED.weth;
    },
    pool: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return EXPECTED.pool;
    },
    oracle: async (blockNumber) => {
      seenBlocks.push(blockNumber);
      return EXPECTED.oracle;
    },
  });
  const result = await readSprayReadiness(pinned, input());
  assert.equal(result.ok, true);
  assert.equal(result.blockNumber, 26_724_600n);
  assert.equal(blockCalls, 1);
  assert.equal(priceCalls, 1);
  assert.equal(seenBlocks.length, 16);
  assert.ok(seenBlocks.every((block) => block === 26_724_600n), 'every view must be pinned to the same fresh block');
  assert.equal(result.state?.maxLoan, 33_333_333_333_333_333n);
});

test('ready: CLI and package scripts read fresh, accept --contract, print FAILED stale and never sign or send', () => {
  const cli = read('scripts/arb-spray-ready.ts');
  const core = read('src/arb-spray-ready.ts');
  const pkg = read('package.json');
  assert.ok(pkg.includes('"spray:ready": "tsx scripts/arb-spray-ready.ts"'));
  assert.ok(cli.includes('readSprayReadiness(reader'), 'the CLI must use the tested fresh-read readiness check');
  assert.ok(cli.includes("client.getCode({ address: target, blockNumber })"), 'the CLI must read code fresh at the pinned block');
  assert.ok(cli.includes("'--contract'"), 'the CLI must accept the new contract address without a code change');
  assert.ok(cli.includes("functionName: 'maxLoan'"), 'the CLI must read the canonical maxLoan view so old builds fail');
  assert.ok(cli.includes('address: pair.oracle') && cli.includes('abi: oracleAbi') && cli.includes("functionName: 'getAssetPrice'"), 'the CLI must read the fresh oracle price');
  assert.ok(core.includes('FAILED stale address'), 'stale addresses must be labelled FAILED stale address');
  assert.ok(!cli.includes('resolveSigner'), 'readiness must not load a signer');
  assert.ok(!cli.includes('sendTransaction'), 'readiness must not send a transaction');
  assert.ok(!cli.includes('writeContract'), 'readiness must not call a contract writer');
  assert.ok(!cli.includes('privateKey'), 'readiness must not touch a private key');
  assert.ok(!cli.includes("'--confirm'"), 'readiness is read-only and has no confirm send path');
});
