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
import { liveRefusal, parseReadiness, signerFloorWei } from '../src/phone-command.js';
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

const MAINNET_CHECKS = [
  'policy loads',
  'payout verification required',
  'tip share is inside its cap',
  'flash funding required',
  'bonus floor set',
  'gas ceiling set',
  'alert configuration',
  'sanctions list',
  'policy state not halted',
  'kill switch clear',
  'secret file permissions',
  'audit chain intact',
  'contract artifact',
  'payout event in ABI',
  'keeper ABI matches the compiled artifact',
  'chain is ethereum mainnet',
  'signer key',
  'keeper funded',
  'flash liquidator configured',
  'roles configured',
  'contract not paused',
  'contract owner matches OWNER_ADDRESS',
  'contract operator matches OPERATOR_ADDRESS',
  'signer is the contract operator',
  'keeper authorised',
  'owner separated from keeper',
  'per-trade cap is $5,000,000',
  'daily repayment cap is $25,000,000',
  'gas price ceiling is 50 gwei',
  'tip ceiling is 15 gwei',
  'contract code present',
  'constructor values match the deploy record',
  'owner can pay for a pause',
  'operator can pay for gas',
  'liquidate estimateGas from the operator',
  'a stranger is refused by liquidate',
  'cold deploy key removed',
  'contract wiring',
  'dry run by default',
  'gas limit covers measured liquidations',
];

test('docs/READINESS.md describes the mainnet chain 1 path, its 40 named checks and the four blockers', () => {
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  const readiness = readFileSync('src/readiness.ts', 'utf8');

  assert.match(doc, /chain 1 \(ethereum mainnet\)/, 'the page must name the active mainnet chain');
  assert.match(doc, /40 named checks/, 'the page must state the check count');
  assert.equal(/\b8453\b/.test(doc), false, 'the mainnet page must not carry the stale Base chain id');
  assert.equal(doc.includes('29 named checks'), false, 'the mainnet page must not carry the old 29-check count');

  const rows = doc.match(/^\| \d+ \| `[^`]+` \|/gm) ?? [];
  assert.equal(rows.length, 40, 'docs/READINESS.md must list exactly 40 named checks');
  for (const name of MAINNET_CHECKS) {
    assert.ok(doc.includes(`| \`${name}\` |`), `docs/READINESS.md must name the check "${name}"`);
  }
  assert.match(preflight, /`chain is \$\{entry\.name\} mainnet`/, 'the chain check name comes from the chain entry');
  for (const name of MAINNET_CHECKS) {
    if (name === 'chain is ethereum mainnet' || name === 'per-trade cap is $5,000,000' || name === 'daily repayment cap is $25,000,000' || name === 'gas price ceiling is 50 gwei' || name === 'tip ceiling is 15 gwei') continue;
    assert.ok(preflight.includes(`'${name}'`), `scripts/preflight.ts must emit the check "${name}"`);
  }
  for (const label of ['per-trade cap is $5,000,000', 'daily repayment cap is $25,000,000', 'gas price ceiling is 50 gwei', 'tip ceiling is 15 gwei']) {
    assert.ok(readiness.includes(label), `src/readiness.ts must define the cap check "${label}"`);
  }

  for (const needle of [
    '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    '0.125 ETH',
    'KEEPER_WEBHOOK_URL',
    'KEEPER_WEBHOOK_TOKEN',
    'keeper live',
  ]) {
    assert.ok(doc.includes(needle), `docs/READINESS.md must name "${needle}" in the four remaining blockers`);
  }
  assert.match(doc, /## The four remaining blockers/);
});

test('docs/READINESS.md extra-name and count claim matches preflight', () => {
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');

  assert.match(doc, /38 check rows instead of 40/, 'the unset-contract claim must say 38 rows');
  assert.match(doc, /marks nine rows SKIPPED/, 'the unset-contract claim must say nine skipped rows');
  assert.match(doc, /so the count is 40/, 'the page must state the mainnet count is 40');

  const unsetStart = preflight.indexOf('if (cfg.flashLiquidator === undefined) {');
  const unsetEnd = preflight.indexOf('\n  } else {', unsetStart);
  assert.ok(unsetStart >= 0 && unsetEnd > unsetStart, 'preflight has an unset-contract branch');
  const unsetBranch = preflight.slice(unsetStart, unsetEnd);
  assert.equal(
    preflight.split("'deploy key is the deployer'").length - 1,
    1,
    'deploy key is the deployer is one check name',
  );
  assert.ok(unsetBranch.includes("'deploy key is the deployer'"), 'the unset branch adds deploy key is the deployer');
  for (const dropped of [
    'contract owner matches OWNER_ADDRESS',
    'contract operator matches OPERATOR_ADDRESS',
    'signer is the contract operator',
  ]) {
    assert.equal(unsetBranch.includes(dropped), false, `${dropped} is dropped when FLASH_LIQUIDATOR is unset`);
    assert.equal(
      preflight.split(`'${dropped}'`).length - 1,
      1,
      `${dropped} is emitted only when the contract is set`,
    );
  }
  for (const name of ['contract not paused', 'keeper authorised', 'owner separated from keeper']) {
    assert.ok(
      unsetBranch.includes(`skip('${name}', 'deploy first')`),
      `${name} is a skipped row when FLASH_LIQUIDATOR is unset`,
    );
  }
  assert.equal((preflight.match(/\bskip\(/g) ?? []).length, 9, 'preflight has nine skipped rows when unset');
  assert.equal(MAINNET_CHECKS.length - 3 + 1, 38, 'the unset-contract count is 40 minus 3 dropped plus 1 added');
});

test('docs/READINESS.md states the 0.005 ETH live gate and liveRefusal enforces it', () => {
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  assert.match(doc, /operator is at or above the 0\.005 ETH floor/, 'the page must state the live operator floor');
  assert.match(
    doc,
    /0\.005 ETH signer floor is the minimum for `keeper live`/,
    'the page must state the 0.005 ETH signer floor',
  );

  const floor = signerFloorWei(undefined);
  assert.equal(floor, 5_000_000_000_000_000n, 'the default signer floor must be 0.005 ETH');
  const readiness = parseReadiness('READINESS: PASS 40/40\n');
  const operatorAddress = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
  assert.equal(
    liveRefusal({ readiness, operatorAddress, operatorBalanceWei: floor, floorWei: floor }),
    undefined,
    'an operator at the 0.005 ETH floor may go live',
  );
  const below = liveRefusal({ readiness, operatorAddress, operatorBalanceWei: floor - 1n, floorWei: floor });
  assert.match(below ?? '', /below the 0\.005 ETH floor/, 'one wei below the floor must refuse');
});

test('keeper status shows the missing webhook warning from preflight', () => {
  const output = [
    'WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone',
    'PASS  alert configuration  1 channel(s)',
    'READINESS: PASS 40/40 (policy a0ec54052d81)',
  ].join('\n');
  const readiness = parseReadiness(output);
  assert.deepEqual(
    readiness.warnings,
    ['keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone'],
    'the phone status warning list must carry the missing webhook line',
  );
  assert.equal(readiness.state, 'PASS', 'a warning must not change the readiness verdict');
  assert.equal(
    readiness.warnings.some((line) => line.includes('WARN')),
    false,
    'the WARN prefix is stripped once',
  );
  const command = readFileSync('scripts/keeper-command.ts', 'utf8');
  assert.match(
    command,
    /for \(const warning of readiness\.warnings\) console\.log\(`  warning: \$\{warning\}`\)/,
    'keeper status must print preflight warnings',
  );
  assert.match(
    command,
    /for \(const warning of readiness\.warnings\) console\.log\(`WARN  \$\{warning\}`\)/,
    'keeper start and live must print preflight warnings',
  );
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  assert.match(doc, /`keeper status`.*warning: keeper webhook/, 'docs/READINESS.md must say keeper status shows the webhook warning');
});
