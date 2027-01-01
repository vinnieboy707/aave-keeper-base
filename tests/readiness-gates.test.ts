// PURPOSE: Test file that checks readiness gates.test for aave-keeper-base.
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
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { flashLiquidatorAbi } from '../src/abi.js';
import { ARBITRUM_CHAIN_ID, chainEntry } from '../src/chains.js';
import { liveRefusal, parseReadiness, signerFloorWei } from '../src/phone-command.js';
import {
  APPROVED_LIMITS,
  LIQUIDATOR_ERRORS,
  abiDrift,
  chainMainnetRow,
  enforceCriticalReadiness,
  errorSelector,
  flashLiquidatorRow,
  operatorEstimateRow,
  readinessSummary,
  strangerRefusalRow,
} from '../src/readiness.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TSX_LOADER = pathToFileURL(join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;

/** A clean environment: no keys or secrets from the host leak into a child. */
function cleanEnv(home: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP']) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  env.HOME = home;
  return env;
}

const PROOF_ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const PROOF_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function proofCountWord(value: number): string {
  if (value === 100) return 'one hundred';
  if (value > 100 && value < 200) return `one hundred ${proofCountWord(value - 100)}`;
  if (value < 20) return PROOF_ONES[value] ?? String(value);
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  if (tens > 9) return String(value);
  return ones === 0 ? (PROOF_TENS[tens] ?? String(value)) : `${PROOF_TENS[tens]}-${PROOF_ONES[ones]}`;
}

test('the proof header and docs/INDEX.md state the real proof row count', () => {
  const proofLines = readFileSync(join(ROOT, 'docs', 'TEST-RED-PROOFS.md'), 'utf8').split('\n');
  const rows = proofLines.filter(
    (line) => line.startsWith('| ') && !line.startsWith('| Guard |') && !line.startsWith('| ---'),
  );
  const expected = proofCountWord(rows.length);
  const headerPattern = /^([A-Za-z0-9]+(?:[- ][A-Za-z0-9]+){0,3}) guard proofs, recorded on /;
  const header = proofLines.find((line) => headerPattern.test(line));
  assert.ok(header !== undefined, 'docs/TEST-RED-PROOFS.md must have a proof header');
  const headerWord = headerPattern.exec(header)?.[1]?.toLowerCase() ?? '';
  assert.equal(
    headerWord,
    expected,
    `docs/TEST-RED-PROOFS.md header must say ${expected} guard proofs to match the ${rows.length} table rows`,
  );
  const indexLines = readFileSync(join(ROOT, 'docs', 'INDEX.md'), 'utf8').split('\n');
  const indexLine = indexLines.find(
    (line) => line.includes('TEST-RED-PROOFS.md') && line.includes('guard proofs'),
  );
  assert.ok(indexLine !== undefined, 'docs/INDEX.md must have a TEST-RED-PROOFS row with the proof count');
  const indexWord = /([A-Za-z0-9]+(?:[- ][A-Za-z0-9]+){0,3}) guard proofs/.exec(indexLine)?.[1]?.toLowerCase() ?? '';
  assert.equal(
    indexWord,
    expected,
    `docs/INDEX.md must say ${expected} guard proofs to match the ${rows.length} table rows`,
  );
});

const SOURCE = readFileSync('contracts/FlashLiquidator.sol', 'utf8');

/** Every error the canonical file declares; all three contracts in it share one error table. */
function liquidatorErrorSignatures(): string[] {
  const signatures: string[] = [];
  const pattern = /^\s*error\s+(\w+)\(([^)]*)\)\s*;/gm;
  for (const match of SOURCE.matchAll(pattern)) {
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

test('the readiness 40-check verdict cannot pass without a loaded, funded signer that matches the operator', () => {
  const claimedPassRows = () => MAINNET_CHECKS.map((name) => ({ name, ok: true, detail: 'claimed PASS' }));
  const goodFacts = { signerLoaded: true, keeperFunded: true, signerIsContractOperator: true };
  const clean = enforceCriticalReadiness(claimedPassRows(), goodFacts);
  assert.equal(clean.length, 40);
  assert.equal(readinessSummary(clean).state, 'PASS');

  const cases = [
    [{ ...goodFacts, signerLoaded: false }, 'signer key', /the signer key is missing/],
    [{ ...goodFacts, keeperFunded: false }, 'keeper funded', /the keeper is unfunded/],
    [
      { ...goodFacts, signerIsContractOperator: false },
      'signer is the contract operator',
      /the signer is not the contract operator/,
    ],
  ] as const;
  for (const [facts, name, reason] of cases) {
    const guarded = enforceCriticalReadiness(claimedPassRows(), facts);
    const row = guarded.find((entry) => entry.name === name);
    assert.ok(row !== undefined, `${name} must exist after the guard`);
    assert.equal(row.ok, false, `${name} must not PASS when its raw fact is false`);
    assert.match(row.detail, reason);
    const verdict = readinessSummary(guarded);
    assert.equal(verdict.state, 'FAIL', `the verdict must FAIL when ${name} is false`);
    assert.equal(verdict.passed, 39);
    assert.equal(verdict.failed, 1);
    assert.equal(verdict.total, 40);
  }

  const missing = enforceCriticalReadiness(
    claimedPassRows().filter((entry) => entry.name !== 'keeper funded'),
    { ...goodFacts, keeperFunded: false },
  );
  assert.equal(missing.length, 40, 'the guard must add a missing critical row as FAIL');
  assert.equal(missing.find((entry) => entry.name === 'keeper funded')?.ok, false);
  assert.equal(readinessSummary(missing).state, 'FAIL');

  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /const guardedChecks = enforceCriticalReadiness\(checks, \{/);
  assert.match(preflight, /for \(const entry of guardedChecks\)/);
  assert.match(preflight, /const verdict = readinessSummary\(guardedChecks\)/);
  assert.match(preflight, /signerLoaded: keeperSignerError === undefined && cfg\.privateKey !== undefined/);
  assert.match(preflight, /signer\.toLowerCase\(\) === operator\.toLowerCase\(\)/);
});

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
    if (name === 'chain is ethereum mainnet') continue;
    assert.ok(
      preflight.includes(`'${name}'`) || readiness.includes(`'${name}'`),
      `scripts/preflight.ts or src/readiness.ts must emit the check "${name}"`,
    );
  }
  for (const label of ['per-trade cap is $5,000,000', 'daily repayment cap is $25,000,000', 'gas price ceiling is 50 gwei', 'tip ceiling is 15 gwei']) {
    assert.ok(readiness.includes(label), `src/readiness.ts must define the cap check "${label}"`);
  }

  for (const needle of [
    '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    '0.005 ETH',
    'KEEPER_WEBHOOK_URL',
    'KEEPER_WEBHOOK_TOKEN',
    'keeper live',
  ]) {
    assert.ok(doc.includes(needle), `docs/READINESS.md must name "${needle}" in the four remaining blockers`);
  }
  assert.match(doc, /## The four remaining blockers/);
});

test('docs/READINESS.md unset-contract claim matches the chain 1 fallback and the 38-row branch', () => {
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  const config = readFileSync('src/config.ts', 'utf8');

  assert.match(
    doc,
    /With chain 1 and `FLASH_LIQUIDATOR` unset, preflight still lists 40 check rows/,
    'the page must say chain 1 with FLASH_LIQUIDATOR unset lists 40 rows',
  );
  assert.equal(
    doc.includes('lists 38 check rows instead of 40'),
    false,
    'the page must not say FLASH_LIQUIDATOR unset lists 38 rows',
  );
  assert.match(doc, /38-row branch/, 'the page must name the no-contract branch');
  assert.match(doc, /marks nine rows SKIPPED/, 'the no-contract claim must say nine skipped rows');
  assert.match(doc, /so the count is 40/, 'the page must state the mainnet count is 40');
  assert.ok(
    config.includes('entry.flashLiquidator.toLowerCase() === zeroAddress ? undefined : entry.flashLiquidator'),
    'a non-zero chain entry contract must be used when FLASH_LIQUIDATOR is unset',
  );

  const unsetStart = preflight.indexOf('if (readinessContract === undefined) {');
  const unsetEnd = preflight.indexOf('\n  } else {', unsetStart);
  assert.ok(unsetStart >= 0 && unsetEnd > unsetStart, 'preflight has an unset-contract branch');
  const unsetBranch = preflight.slice(unsetStart, unsetEnd);
  assert.equal(
    preflight.split("'deploy key is the deployer'").length - 1,
    1,
    'deploy key is the deployer is one check name',
  );
  assert.ok(unsetBranch.includes("'deploy key is the deployer'"), 'the no-contract branch adds deploy key is the deployer');
  const readiness = readFileSync('src/readiness.ts', 'utf8');
  const dropped: [string, string][] = [
    ['contract owner matches OWNER_ADDRESS', 'contractOwnerRow'],
    ['contract operator matches OPERATOR_ADDRESS', 'contractOperatorRow'],
    ['signer is the contract operator', 'signerIsOperatorRow'],
  ];
  for (const [name, builder] of dropped) {
    assert.equal(unsetBranch.includes(name), false, `${name} is dropped when no contract is configured`);
    assert.equal(unsetBranch.includes(builder), false, `${builder} is not called when no contract is configured`);
    assert.ok(
      readiness.includes(`const name = '${name}'`),
      `${name} is defined by a row rule in src/readiness.ts`,
    );
  }
  for (const name of ['contract not paused', 'keeper authorised', 'owner separated from keeper']) {
    assert.ok(
      unsetBranch.includes(`skip('${name}', 'deploy first')`),
      `${name} is a skipped row when no contract is configured`,
    );
  }
  assert.equal((preflight.match(/\bskip\(/g) ?? []).length, 9, 'preflight has nine skipped rows when no contract is configured');
  assert.equal(MAINNET_CHECKS.length - 3 + 1, 38, 'the no-contract count is 40 minus 3 dropped plus 1 added');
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
  const readiness = parseReadiness('READINESS: PASS 40/40 (policy a9214d25a13e)\n');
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
    /for \(const warning of readiness\.warnings\) \{\s*console\.log\(styleText\(`  warning: \$\{warning\}`, 'warn', COLOR\)\);\s*\}/,
    'keeper status must print preflight warnings',
  );
  assert.match(
    command,
    /for \(const warning of [A-Za-z.]+\.warnings\) console\.log\(styleText\(`WARN  \$\{warning\}`, 'warn', COLOR\)\);/,
    'keeper start and live must print preflight warnings',
  );
  const doc = readFileSync('docs/READINESS.md', 'utf8');
  assert.match(doc, /`keeper status`.*warning: keeper webhook/, 'docs/READINESS.md must say keeper status shows the webhook warning');
});

test('the chain preflight row names ethereum mainnet and fails on a chain mismatch', () => {
  assert.equal(chainEntry(1).name, 'ethereum', 'chain 1 is the ethereum mainnet entry');
  const good = chainMainnetRow(chainEntry(1).name, 1, 1);
  assert.equal(good.name, 'chain is ethereum mainnet');
  assert.equal(good.ok, true);
  assert.equal(good.detail, 'chain 1, configured 1');
  const wrong = chainMainnetRow(chainEntry(1).name, 8453, 1);
  assert.equal(wrong.name, 'chain is ethereum mainnet');
  assert.equal(wrong.ok, false, 'an RPC on another chain must fail this row');
  assert.equal(wrong.detail, 'chain 8453, configured 1');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(
    preflight,
    /chainMainnetRow\(entry\.name, chainId, cfg\.chainId\)/,
    'preflight must build the chain row from the configured chain and the RPC answer',
  );
});

test('the operator estimateGas preflight row accepts a protocol revert and refuses auth faults', () => {
  const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
  const notOperator = errorSelector('NotOperator()');
  const paused = errorSelector('Paused()');
  const gone = errorSelector('DeadlineExpired()');
  const protocol = errorSelector('SomeProtocolError(uint256)');
  const ok = operatorEstimateRow(operator, { ok: true, result: '0x2625a0' });
  assert.equal(ok.name, 'liquidate estimateGas from the operator');
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /2500000 gas from 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f/);
  assert.equal(operatorEstimateRow(operator, { ok: false, data: notOperator }).ok, false);
  assert.equal(operatorEstimateRow(operator, { ok: false, data: paused }).ok, false);
  assert.equal(operatorEstimateRow(operator, { ok: false, data: gone }).ok, false);
  assert.equal(operatorEstimateRow(operator, { ok: false, data: '0x' }).ok, false, 'no revert data cannot prove the operator');
  assert.equal(operatorEstimateRow(operator, { ok: false, data: protocol, message: 'execution reverted' }).ok, true);
  const cap = operatorEstimateRow(operator, {
    ok: false,
    data: errorSelector('GasCapUnset()'),
    message: 'execution reverted',
  });
  assert.equal(cap.ok, false, 'a contract cap refusal must fail the estimate row');
  assert.match(cap.detail, /the contract refused the call with GasCapUnset/);
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /operatorEstimateRow\(operator, estimate\)/, 'preflight must use the operator estimate row');
});

test('the stranger liquidate preflight row requires a NotOperator revert', () => {
  const stranger = '0x000000000000000000000000000000000000dEaD';
  const notOperator = errorSelector('NotOperator()');
  const paused = errorSelector('Paused()');
  const refused = strangerRefusalRow(stranger, { ok: false, data: notOperator, message: 'reverted' });
  assert.equal(refused.name, 'a stranger is refused by liquidate');
  assert.equal(refused.ok, true);
  assert.match(refused.detail, /NotOperator for/);
  assert.equal(strangerRefusalRow(stranger, { ok: false, data: paused }).ok, false, 'another refusal is not NotOperator');
  assert.equal(strangerRefusalRow(stranger, { ok: false, data: '0x' }).ok, false);
  assert.equal(strangerRefusalRow(stranger, { ok: true, result: '0x' }).ok, false, 'a stranger who can call liquidate fails the row');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /strangerRefusalRow\(STRANGER, stranger\)/, 'preflight must use the stranger refusal row');
});

function loadConfigIn(overrides: Record<string, string>): {
  status: number | null;
  stdout: string;
  stderr: string;
  cfg?: Record<string, unknown>;
} {
  const home = mkdtempSync(join(tmpdir(), 'keeper-config-'));
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP']) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  env.HOME = home;
  Object.assign(env, overrides);
  const configUrl = pathToFileURL(join(ROOT, 'src', 'config.ts')).href;
  const script = `const m = await import(${JSON.stringify(configUrl)}); const c = m.loadConfig(); console.log(JSON.stringify({ dryRun: c.dryRun, chainId: c.chainId, flashLiquidator: c.flashLiquidator ?? null, flashLiquidatorSource: c.flashLiquidatorSource ?? null }));`;
  const loader = pathToFileURL(join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
  const result = spawnSync(process.execPath, ['--import', loader, '--input-type=module', '-e', script], {
    cwd: home,
    env,
    encoding: 'utf8',
    timeout: 90_000,
  });
  const lines = (result.stdout ?? '').trim().split('\n');
  const last = lines[lines.length - 1] ?? '';
  let cfg: Record<string, unknown> | undefined;
  try {
    cfg = JSON.parse(last) as Record<string, unknown>;
  } catch {
    cfg = undefined;
  }
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', ...(cfg === undefined ? {} : { cfg }) };
}

test('DRY_RUN unset defaults loadConfig to a dry run', () => {
  const result = loadConfigIn({ CHAIN_ID: '1' });
  assert.equal(result.status, 0, `loadConfig failed without DRY_RUN: ${result.stderr}`);
  assert.ok(result.cfg !== undefined, `loadConfig printed no settings: ${result.stdout}`);
  assert.equal(result.cfg.dryRun, true, 'a host with DRY_RUN unset must default to dry run');
  assert.equal(result.cfg.chainId, 1);
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /dryRunRow\(cfg\.dryRun\)/, 'preflight must report the dry-run default through dryRunRow');
  assert.match(preflight, /check\(dryRow\.name, dryRow\.ok, dryRow\.detail\)/, 'preflight must emit the dry-run row');
});

test('Arbitrum readiness lists the zero placeholder contract row as a loud FAIL, never skipped', () => {
  const home = mkdtempSync(join(tmpdir(), 'keeper-readiness-arb-'));
  const result = spawnSync(process.execPath, ['--import', TSX_LOADER, 'scripts/preflight.ts'], {
    cwd: ROOT,
    env: {
      ...cleanEnv(home),
      CHAIN_ID: '42161',
      FLASH_LIQUIDATOR: '0x0000000000000000000000000000000000000000',
      RPC_URL: 'http://127.0.0.1:1',
      DRY_RUN: 'true',
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  assert.notEqual(result.status, 0, 'readiness must exit non-zero with the zero contract placeholder');
  const lines = output.split('\n');
  const contractLine = lines.find((line) => /^FAIL\s+contract code present\b/.test(line));
  assert.ok(contractLine !== undefined, `the contract code present row must be a FAIL line:\n${output}`);
  assert.match(
    contractLine,
    /arbitrum: the FlashLiquidator address is the zero placeholder 0x0000000000000000000000000000000000000000/,
  );
  assert.equal(
    lines.some((line) => /^SKIP\s+contract code present\b/.test(line)),
    false,
    'the zero placeholder contract row must not be skipped',
  );
  const verdict = lines.find((line) => line.startsWith('READINESS:')) ?? '';
  assert.match(verdict, /^READINESS: FAIL \d+\/\d+/);
});

test('flash liquidator configured fails for zero from env or config and passes a real non-zero address', () => {
  const ZERO = '0x0000000000000000000000000000000000000000';
  const REAL = '0x112099031934f552A4e97c25E7F1746b02e89d91';

  // env zero: loadConfig must keep the zero address from the environment, and
  // flashLiquidatorRow must report it as a loud FAIL with the source named.
  const envZero = loadConfigIn({ CHAIN_ID: '8453', FLASH_LIQUIDATOR: ZERO });
  assert.equal(envZero.status, 0, `env zero failed to load: ${envZero.stderr}`);
  assert.equal(String(envZero.cfg?.flashLiquidator).toLowerCase(), ZERO, 'config must preserve the env zero address');
  assert.match(String(envZero.cfg?.flashLiquidatorSource), /environment/);
  const envRow = flashLiquidatorRow(
    String(envZero.cfg?.flashLiquidator),
    String(envZero.cfg?.flashLiquidatorSource),
  );
  assert.equal(envRow.name, 'flash liquidator configured');
  assert.equal(envRow.ok, false, 'a zero FLASH_LIQUIDATOR from env must fail, not pass');
  assert.equal('skipped' in envRow, false, 'the zero env row must not be skipped');
  assert.match(envRow.detail, /zero placeholder 0x0000000000000000000000000000000000000000 \(from the environment/);

  // config zero: the row rule refuses a zero value even when a chain-entry
  // source is named, and preflight reports it as a loud FAIL.
  const arbitrum = chainEntry(ARBITRUM_CHAIN_ID);
  assert.notEqual(arbitrum.flashLiquidator.toLowerCase(), ZERO, 'Arbitrum now records its live contract');
  const configRow = flashLiquidatorRow(ZERO, 'the chain entry in src/chains.ts');
  assert.equal(configRow.ok, false, 'a zero FLASH_LIQUIDATOR from config must fail, not pass');
  assert.match(configRow.detail, /zero placeholder 0x0000000000000000000000000000000000000000 \(from the chain entry in src\/chains\.ts\)/);
  const home = mkdtempSync(join(tmpdir(), 'keeper-readiness-zero-'));
  const result = spawnSync(process.execPath, ['--import', TSX_LOADER, 'scripts/preflight.ts'], {
    cwd: ROOT,
    env: {
      ...cleanEnv(home),
      CHAIN_ID: '42161',
      FLASH_LIQUIDATOR: ZERO,
      RPC_URL: 'http://127.0.0.1:1',
      DRY_RUN: 'true',
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const configLine = output.split('\n').find((line) => /^FAIL\s+flash liquidator configured\b/.test(line));
  assert.ok(configLine !== undefined, `the zero contract must fail the configured row:\n${output}`);
  assert.match(
    configLine,
    /zero placeholder 0x0000000000000000000000000000000000000000 \(from the environment/,
  );
  assert.equal(
    output.split('\n').some((line) => /^(?:PASS|SKIP)\s+flash liquidator configured\b/.test(line)),
    false,
    'the configured row must not pass or skip when the contract is the zero placeholder',
  );

  // real non-zero: a set address passes and names the source.
  const real = loadConfigIn({ CHAIN_ID: '8453', FLASH_LIQUIDATOR: REAL });
  assert.equal(real.status, 0, `real address failed to load: ${real.stderr}`);
  assert.equal(String(real.cfg?.flashLiquidator).toLowerCase(), REAL.toLowerCase());
  const realRow = flashLiquidatorRow(String(real.cfg?.flashLiquidator), String(real.cfg?.flashLiquidatorSource));
  assert.equal(realRow.ok, true, 'a real non-zero address must pass');
  assert.match(realRow.detail, /0x112099031934f552A4e97c25E7F1746b02e89d91 \(from the environment/);
});

test('the deploy workflow no longer refuses chain 42161 on the zero placeholder and reaches the signer-key check', () => {
  const home = mkdtempSync(join(tmpdir(), 'keeper-deploy-arb-'));
  const result = spawnSync(process.execPath, ['--import', TSX_LOADER, join(ROOT, 'scripts/deploy.ts')], {
    cwd: home,
    env: { ...cleanEnv(home), CHAIN_ID: '42161' },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  assert.notEqual(result.status, 0, 'the deploy gate still needs a deploy key');
  assert.equal(output.includes('no real deployed FlashLiquidator is recorded'), false);
  assert.match(output, /no deploy key/);
  const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
  assert.match(workflow, /npm run deploy:contract/, 'the deploy workflow must run the gate that holds this check');
});

test('an unknown chain id is refused with the known chains named', () => {
  const result = loadConfigIn({ CHAIN_ID: '9999' });
  assert.notEqual(result.status, 0, 'an unknown chain id must fail, never fall back to a default');
  assert.match(
    result.stderr,
    /chain 9999 has no entry: known chains: 8453 \(base\), 1 \(ethereum\), 42161 \(arbitrum\)/,
  );
});

test('FLASH_LIQUIDATOR is configured from env when set and from the non-zero chain entry on every chain', () => {
  const baseUnset = loadConfigIn({ CHAIN_ID: '8453' });
  assert.equal(baseUnset.status, 0, `base unset failed: ${baseUnset.stderr}`);
  assert.equal(
    String(baseUnset.cfg?.flashLiquidator).toLowerCase(),
    '0x112099031934f552a4e97c25e7f1746b02e89d91',
    'Base with FLASH_LIQUIDATOR unset must use the chain entry contract',
  );
  assert.equal(baseUnset.cfg?.flashLiquidatorSource, 'the chain entry in src/chains.ts');
  const arbitrumUnset = loadConfigIn({ CHAIN_ID: '42161' });
  assert.equal(arbitrumUnset.status, 0, `arbitrum unset failed: ${arbitrumUnset.stderr}`);
  assert.equal(
    String(arbitrumUnset.cfg?.flashLiquidator).toLowerCase(),
    '0xed36fb8eb38804bf3e9685aeec9190e36bdec0fa',
    'chain 42161 with FLASH_LIQUIDATOR unset must use the chain entry contract',
  );
  const baseAddress = '0x112099031934f552A4e97c25E7F1746b02e89d91';
  const baseSet = loadConfigIn({ CHAIN_ID: '8453', FLASH_LIQUIDATOR: baseAddress });
  assert.equal(baseSet.status, 0, `base set failed: ${baseSet.stderr}`);
  assert.equal(String(baseSet.cfg?.flashLiquidator).toLowerCase(), baseAddress.toLowerCase());
  assert.match(String(baseSet.cfg?.flashLiquidatorSource), /environment/);
  const mainnet = loadConfigIn({ CHAIN_ID: '1' });
  assert.equal(mainnet.status, 0, `mainnet unset failed: ${mainnet.stderr}`);
  assert.equal(
    String(mainnet.cfg?.flashLiquidator).toLowerCase(),
    '0xed36fb8eb38804bf3e9685aeec9190e36bdec0fa',
    'chain 1 with FLASH_LIQUIDATOR unset must use the chain entry contract',
  );
  assert.equal(mainnet.cfg?.flashLiquidatorSource, 'the chain entry in src/chains.ts');
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  const readiness = readFileSync('src/readiness.ts', 'utf8');
  assert.match(
    preflight,
    /flashLiquidatorRow\(readinessContract, readinessSource\)/,
    'preflight must build the flash liquidator row from the pure rule and the resolved readiness contract',
  );
  assert.ok(
    preflight.includes('const readinessContract = cfg.flashLiquidator ?? entry.flashLiquidator;'),
    'preflight must read the non-zero chain-entry contract on any chain',
  );
  assert.match(
    preflight,
    /'the chain entry in src\/chains\.ts'/,
    'preflight must name the chain entry as the source when its zero placeholder is reported',
  );
  assert.match(readiness, /FLASH_LIQUIDATOR is not set \(deploy first\)/);
});

test('docs/SCHEMAS.md lists every keeper table and column and every public.fee_ledger field', () => {
  const schema = readFileSync('db/schema.sql', 'utf8');
  const doc = readFileSync('docs/SCHEMAS.md', 'utf8');
  const tables = [...schema.matchAll(/create table if not exists\s+([\w.]+)\s*\(/g)].map((match) => match[1] ?? '');
  assert.ok(tables.length >= 7, `parsed ${tables.length} tables from db/schema.sql`);
  for (const table of tables) {
    assert.ok(doc.includes(`### \`${table}\``), `docs/SCHEMAS.md must have a section for ${table}`);
    const start = schema.indexOf(`create table if not exists ${table} (`);
    const end = schema.indexOf('\n);', start);
    const body = schema.slice(start, end);
    const columns = [...body.matchAll(/^\s{2}([a-z][a-z0-9_]*)\s+(?:bigint|bigserial|smallint|integer|text|jsonb|timestamptz|date|numeric|boolean|bytea)\b/gm)].map(
      (match) => match[1] ?? '',
    );
    assert.ok(columns.length > 0, `${table} has columns`);
    const sectionStart = doc.indexOf(`### \`${table}\``);
    const nextSection = doc.indexOf('\n### ', sectionStart + 1);
    const section = doc.slice(sectionStart, nextSection === -1 ? undefined : nextSection);
    for (const column of columns) {
      assert.ok(section.includes(`\`${column}\``), `docs/SCHEMAS.md ${table} must document column ${column}`);
    }
  }
  const roll = readFileSync('src/roll.ts', 'utf8');
  const block = /rows\.push\(\{\n([\s\S]*?)\n\s{6}\}\);/.exec(roll);
  assert.ok(block !== null, 'found the public.fee_ledger row object in src/roll.ts');
  const blockBody = block[1] ?? '';
  const fields = [...blockBody.matchAll(/^\s{8}(\w+)[,:]/gm)].map((match) => match[1] ?? '');
  assert.ok(fields.length >= 12, `parsed ${fields.length} fee-ledger fields from src/roll.ts`);
  const feeStart = doc.indexOf('## `public.fee_ledger`');
  assert.ok(feeStart >= 0, 'docs/SCHEMAS.md must document public.fee_ledger');
  const feeSection = doc.slice(feeStart);
  for (const field of fields) {
    assert.ok(feeSection.includes(`\`${field}\` |`), `docs/SCHEMAS.md must document public.fee_ledger field ${field}`);
  }
  assert.match(feeSection, /\(tx_hash, kind\)/, 'the fee-ledger natural key must be documented');
});

test('docs state the active chain 1 path, fresh reads and the proof count', () => {
  const readme = readFileSync('README.md', 'utf8');
  assert.equal(readme.includes('The main network it is built for is **Base**'), false, 'README must not call Base the main network');
  assert.equal(readme.includes('La red principal para la que está hecho es **Base**'), false, 'README Spanish must not call Base the main network');
  assert.equal(readme.includes('relay webhook route is not deployed yet'), false, 'the relay route is live');
  assert.equal(readme.includes('La ruta del webhook del relay todavía no está desplegada'), false);
  for (const needle of [
    'The active path is **Ethereum mainnet** (chain 1)',
    'READINESS: FAIL 35/40',
    '0.00688166998509984',
    'KEEPER_WEBHOOK_URL',
    'https://honeycomb-relay.chronos707.workers.dev/keeper',
    'Operator quick start',
    'npm run verify',
    'Rollback and pause',
  ]) {
    assert.ok(readme.includes(needle), `README must name "${needle}"`);
  }
  const readiness = readFileSync('docs/READINESS.md', 'utf8');
  for (const needle of [
    'block 26,648,042, 05:43:23 UTC',
    '0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47',
    '0.000182879385719561',
    'https://ethereum-rpc.publicnode.com',
    '401',
  ]) {
    assert.ok(readiness.includes(needle), `docs/READINESS.md must carry the fresh read claim "${needle}"`);
  }
  const index = readFileSync('docs/INDEX.md', 'utf8');
  assert.equal(index.includes('ten events'), false, 'the index must not carry the old ten-event count');
  assert.ok(index.includes('eleven events'));
  assert.ok(index.includes('[SCHEMAS.md](SCHEMAS.md)'), 'docs/INDEX.md must link docs/SCHEMAS.md');
});

test('the WEBHOOKS auth wording matches src/webhook.ts and names the right env vars', () => {
  const source = readFileSync('src/webhook.ts', 'utf8');
  const doc = readFileSync('docs/WEBHOOKS.md', 'utf8');
  // The keeper reads these two env vars and sends the token in one header only.
  for (const name of ['KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN']) {
    assert.ok(source.includes(`env.${name}`), `src/webhook.ts must read ${name}`);
    assert.ok(doc.includes(`\`${name}\``), `docs/WEBHOOKS.md must name the keeper env ${name}`);
  }
  assert.match(
    source,
    /authorization:\s*`Bearer \$\{config\.token\}`/,
    'src/webhook.ts must send the token as Authorization: Bearer',
  );
  assert.ok(
    doc.includes('The keeper sends the token only as `Authorization: Bearer <token>`'),
    'docs/WEBHOOKS.md must say the keeper sends only the bearer header',
  );
  assert.ok(doc.includes('`RELAY_KEEPER_TOKEN` in the live Worker'), 'docs/WEBHOOKS.md must name the live Worker token secret');
  assert.ok(doc.includes('`RELAY_KEEPER_TOKEN` in the reference module'), 'docs/WEBHOOKS.md must name the reference module token env');
  assert.ok(doc.includes('deploy/relay/keeper-webhook.js:104'), 'docs/WEBHOOKS.md must cite the relay token env line');
  // Any keeper-side env name in the doc must be one src/webhook.ts reads.
  const sourceEnvNames = new Set([...source.matchAll(/env\.([A-Z][A-Z0-9_]*)/g)].map((match) => match[1] ?? ''));
  for (const match of doc.matchAll(/KEEPER_WEBHOOK_[A-Z0-9_]+/g)) {
    const name = match[0];
    assert.ok(sourceEnvNames.has(name), `docs/WEBHOOKS.md names ${name}, which src/webhook.ts does not read`);
  }
  // The keeper sends one header; the doc must not claim another auth header is accepted.
  for (const pattern of [
    /x-keeper-token/i,
    /`keeper_token`/,
    /`KEEPER_TOKEN` header/,
    /also accepts/i,
    /accepts the value only as/i,
    /Authorization: Bearer <token>` only/,
  ]) {
    assert.equal(pattern.test(doc), false, `docs/WEBHOOKS.md must not claim another auth header is accepted (${pattern})`);
  }
});

test('the deployed-contract claims state the live mainnet, Base and Arbitrum contracts and live reads', () => {
  const docs = new Map([
    ['docs/LIQUIDATION.md', readFileSync('docs/LIQUIDATION.md', 'utf8')],
    ['docs/MAINNET-GO-NO-GO.md', readFileSync('docs/MAINNET-GO-NO-GO.md', 'utf8')],
    ['docs/REFERENCE.md', readFileSync('docs/REFERENCE.md', 'utf8')],
  ]);
  for (const [file, text] of docs) {
    assert.ok(text.includes('0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'), `${file} must name the deployed mainnet contract`);
    assert.equal(text.includes('## The live contract, as read from Base'), false, `${file} must not call Base the live contract`);
  }
  assert.ok((docs.get('docs/LIQUIDATION.md') ?? '').includes('35/40'), 'docs/LIQUIDATION.md keeps the dated 35/40 record');
  const go = docs.get('docs/MAINNET-GO-NO-GO.md') ?? '';
  assert.equal(go.includes('Base is not live'), false, 'the go/no-go record must not say Base is not live');
  for (const needle of ['7,678 bytes', '22,702 bytes', 'minProfitBps = 1', '26,747,065', '77,455,269', '538,219,903', 'unpaused']) {
    assert.ok(go.includes(needle), `docs/MAINNET-GO-NO-GO.md must state the live read "${needle}"`);
  }
  const referenceLive = docs.get('docs/REFERENCE.md') ?? '';
  for (const needle of ['7,678 bytes', '22,702 bytes', 'unpaused']) {
    assert.ok(referenceLive.includes(needle), `docs/REFERENCE.md must state the live read "${needle}"`);
  }
  assert.ok(referenceLive.includes('minProfitBps 1'), 'docs/REFERENCE.md must state the live minProfitBps 1');
  for (const file of ['docs/LIQUIDATION.md', 'docs/REFERENCE.md']) {
    assert.ok(
      (docs.get(file) ?? '').includes('0x112099031934f552A4e97c25E7F1746b02e89d91'),
      `${file} must name the live Base universal contract`,
    );
  }
  const reference = docs.get('docs/REFERENCE.md') ?? '';
  assert.equal(reference.includes('| v4 — live |'), false, 'REFERENCE must not use the old v4 live label');
  assert.match(
    reference,
    /^\| v4 — Base live \(universal\) \|.*0x112099031934f552A4e97c25E7F1746b02e89d91.*\| 8453 \|/m,
    'REFERENCE must state the live Base universal contract on chain 8453',
  );
});
