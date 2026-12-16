/**
 * The gates in `src/readiness.ts` that decide what preflight is allowed to say.
 *
 * Three rules are pinned here, each one a line that used to be a claim:
 *
 *   - a check that cannot run is SKIPPED, not a pass in the numerator;
 *   - the keeper's ABI is compared with the compiled artifact, both directions;
 *   - every error the contract declares is decoded by name, and no name in the
 *     table is missing from the source.
 *
 * The contract-error case reads `contracts/FlashLiquidator.sol` itself, so a new
 * `error` in the source cannot be reported as "the protocol refused".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { flashLiquidatorAbi } from '../src/abi.js';
import { APPROVED_LIMITS, LIQUIDATOR_ERRORS, abiDrift, errorSelector, readinessSummary } from '../src/readiness.js';

const SOURCE = readFileSync('contracts/FlashLiquidator.sol', 'utf8');

/** The declarations above `contract RouteExecutor`, which has its own errors. */
function liquidatorErrorSignatures(): string[] {
  const end = SOURCE.indexOf('contract RouteExecutor');
  assert.ok(end > 0, 'the source has a RouteExecutor contract');
  const region = SOURCE.slice(0, end);
  const signatures: string[] = [];
  const pattern = /^\s*error\s+(\w+)\(([^)]*)\)\s*;/gm;
  for (const match of region.matchAll(pattern)) {
    const name = match[1];
    const args = (match[2] ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '')
      // `uint256 available` is `uint256`: the selector uses types, not names.
      .map((part) => part.split(/\s+/)[0] ?? part);
    signatures.push(`${name}(${args.join(',')})`);
  }
  return signatures;
}

test('the revert table is exactly the errors the liquidator declares', () => {
  const declared = liquidatorErrorSignatures();
  assert.ok(declared.length >= 18, `parsed ${declared.length} declarations from the source`);
  const expected = new Map(declared.map((signature) => [signature.slice(0, signature.indexOf('(')), errorSelector(signature)]));
  assert.deepEqual(
    Object.keys(LIQUIDATOR_ERRORS).sort(),
    [...expected.keys()].sort(),
    'a name in the table and not in the source, or the reverse',
  );
  for (const [name, selector] of expected) {
    assert.equal(LIQUIDATOR_ERRORS[name], selector, `${name} has the wrong selector`);
  }
});

test('a swap path the owner removed is decoded as this contract, not as the pool answering', () => {
  // The four errors a setup fault produces. Before they were in the table the
  // classifier called every one of them `protocol`, and preflight passed the line.
  for (const name of ['PathNotAllowed', 'SwapTargetNotAllowed', 'NothingSeized', 'BadRoute']) {
    assert.ok(LIQUIDATOR_ERRORS[name] !== undefined, `${name} is in the table`);
  }
  assert.equal(LIQUIDATOR_ERRORS.PathNotAllowed, errorSelector('PathNotAllowed(bytes32)'));
  assert.equal(LIQUIDATOR_ERRORS.SwapTargetNotAllowed, errorSelector('SwapTargetNotAllowed(address)'));
});

test('a skipped check is not counted as a pass', () => {
  const summary = readinessSummary([
    { name: 'contract not paused', ok: true, detail: 'deploy first', skipped: true },
    { name: 'keeper authorised', ok: true, detail: 'deploy first', skipped: true },
    { name: 'policy is within the approved caps', ok: true, detail: '5 rows' },
  ]);
  assert.equal(summary.state, 'PASS');
  assert.equal(summary.passed, 1);
  assert.equal(summary.skipped, 2);
  assert.equal(summary.failed, 0);
});

test('one failure fails the verdict whatever the skips are', () => {
  const summary = readinessSummary([
    { name: 'a real pass', ok: true, detail: 'ok' },
    { name: 'a skip', ok: true, detail: 'deploy first', skipped: true },
    { name: 'a real failure', ok: false, detail: 'no' },
  ]);
  assert.equal(summary.state, 'FAIL');
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
});

test('a function missing from either ABI is reported by name', () => {
  const artifact = [
    { type: 'function', name: 'liquidate' },
    { type: 'function', name: 'setOperator' },
    { type: 'event', name: 'Liquidated' },
  ];
  const keeper = [
    { type: 'function', name: 'liquidate' },
    { type: 'function', name: 'swapTargetAllowed' },
  ];
  assert.deepEqual(abiDrift(artifact, keeper), [
    'setOperator is in the artifact, not in the keeper ABI',
    'swapTargetAllowed is in the keeper ABI, not in the artifact',
  ]);
  // Events are not functions, and a name present in both is not drift.
  assert.deepEqual(abiDrift(artifact, artifact), []);
});

test('the keeper ABI has every function the compiled FlashLiquidator artifact has', () => {
  const artifact = JSON.parse(
    readFileSync('contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi', 'utf8'),
  ) as { type: string; name?: string }[];
  assert.deepEqual(abiDrift(artifact, flashLiquidatorAbi), []);
});

test('keys:check tests the chain CHAIN_ID names, not Base', () => {
  const source = readFileSync('scripts/keys-check.ts', 'utf8');
  assert.match(source, /chainEntry\(cfg\.chainId\)\.viemChain/);
  assert.equal(source.includes('chain: base'), false, 'no client may be pinned to Base');
  assert.equal(source.includes('chainId === 8453'), false, 'no RPC check may expect 8453');
  assert.equal(source.includes('expected 8453'), false, 'the expected chain id must come from cfg.chainId');
  assert.equal(
    source.includes('http(cfg.rpcUrls[0]'),
    false,
    'signer and contract reads must fail over across the endpoint list',
  );
});

test('status reads the chain CHAIN_ID names, not Base', () => {
  const source = readFileSync('scripts/status.ts', 'utf8');
  assert.match(source, /chainEntry\(chainIdHint\)/);
  assert.equal(source.includes('chain: base'), false, 'status must not pin its client to Base');
  assert.equal(source.includes('onBase'), false, 'status must not skip chain 1 balance and role reads');
  assert.equal(source.includes('the keeper only runs on Base'), false);
});

test('ready builds the contract artifact first, so a fresh clone can pass', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  const ready = pkg.scripts.ready ?? '';
  assert.match(ready, /compile:contract/);
  assert.ok(
    ready.indexOf('compile:contract') < ready.indexOf('preflight'),
    'the artifact must exist before preflight reads its bytecode',
  );
});

test('the approved ceilings are the numbers policy.json enforces', () => {
  const policy = JSON.parse(readFileSync('policy.json', 'utf8')) as Record<string, unknown>;
  assert.equal(policy.maxDebtToCoverUsd, APPROVED_LIMITS.maxDebtToCoverUsd);
  assert.equal(policy.maxDailyRepayUsd, APPROVED_LIMITS.maxDailyRepayUsd);
  assert.equal(policy.maxGasPriceGwei, APPROVED_LIMITS.maxGasPriceGwei);
  assert.equal(policy.maxPriorityFeeGwei, APPROVED_LIMITS.maxPriorityFeeGwei);
});
