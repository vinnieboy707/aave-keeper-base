// PURPOSE: Test file that checks m339 strict standard.test for aave-keeper-base.
/**
 * m339 strict standard: env canon boot validation, known-error ledger, profit
 * tracking and the one strict verify command. Every test reaches the guard
 * directly or runs its check on a scratch fixture.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { writeAttempt, type AttemptInput } from '../src/attempts.js';
import {
  BootEnvError,
  chainContractEnvProblem,
  envNamesReadInSource,
  loadEnvCanon,
  missingRequiredEnv,
  unknownEnvReads,
  validateBootEnv,
} from '../src/env-canon.js';
import {
  attemptRowProblems,
  expectedNetUsdFromAttempt,
  failedAttemptHasAudit,
  parseJsonLines,
  profitRowFromAttempt,
  profitRowProblems,
  rowsSinceConsolidation,
  summarizeProfit,
  type ProfitLedgerRow,
} from '../src/profit-track.js';
import { hasTestTitle, parseLedger, proofRows, tableRows, validateKnownErrors } from '../scripts/known-errors-check.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'm339-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

function runScript(script: string, args: string[]): { status: number | null; out: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
  });
  return { status: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function attemptInput(overrides: Partial<AttemptInput> = {}): AttemptInput {
  return {
    path: 'simulated',
    route: 'USDC->WETH',
    chain: 1,
    size: '100000000000000000000',
    block: 100,
    quoteTime: '2026-01-01T00:00:00.000Z',
    entryAmount: '100.00',
    exitAmount: '105.00',
    priceImpactBps: 10,
    swapFeeUsd: 0.05,
    flashFeeUsd: 0.02,
    gasUsd: 1,
    l1FeeUsd: 0.1,
    netUsd: 10,
    id: '0xabc',
    ...overrides,
  };
}

test('env canon: a missing or empty required name stops boot with its name', () => {
  const canon = loadEnvCanon(ROOT);
  const required = canon.entries.filter((entry) => entry.required).map((entry) => entry.name);
  assert.ok(required.includes('DRY_RUN'), 'DRY_RUN is a required name');
  assert.ok(required.includes('MIN_SIGNER_ETH'), 'MIN_SIGNER_ETH is a required name');
  const full: Record<string, string> = {};
  for (const entry of canon.entries) if (entry.required) full[entry.name] = '1';
  assert.doesNotThrow(() => validateBootEnv(full, canon), 'all required names present passes');

  const missing = { ...full };
  delete missing.DRY_RUN;
  assert.throws(
    () => validateBootEnv(missing, canon),
    (error: unknown) => error instanceof BootEnvError && error.missing.includes('DRY_RUN') && /DRY_RUN/.test(error.message),
    'a missing required name fails the boot and names DRY_RUN',
  );
  assert.throws(
    () => validateBootEnv({ ...full, GAS_LIMIT: '   ' }, canon),
    (error: unknown) => error instanceof BootEnvError && error.missing.join(',') === 'GAS_LIMIT',
    'an empty required name fails the boot, never a silent default or zero',
  );
  assert.deepEqual(missingRequiredEnv({ ...full, SLIPPAGE_BPS: '<key>' }, canon), ['SLIPPAGE_BPS']);
});

test('env canon: boot validates before loadConfig and the canonical source is complete', () => {
  const index = readFileSync(join(ROOT, 'src/index.ts'), 'utf8');
  const boot = index.indexOf('validateBootEnv(process.env, loadEnvCanon())');
  const config = index.indexOf('const cfg = loadConfig();');
  assert.ok(boot > -1 && config > -1 && boot < config, 'validateBootEnv runs before loadConfig at boot');
  assert.ok(index.includes('loadDotEnv();'), 'the env layers load before validation');

  const canon = loadEnvCanon(ROOT);
  const example = readFileSync(join(ROOT, '.env.example'), 'utf8');
  const documented = new Set<string>();
  for (const line of example.split('\n')) {
    const match = /^\s*#?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (match?.[1] !== undefined) documented.add(match[1]);
  }
  const known = new Set(canon.entries.map((entry) => entry.name));
  for (const name of documented) assert.ok(known.has(name), `.env.example name ${name} is in the canon`);
  const result = runScript('scripts/env-canon-check.ts', []);
  assert.equal(result.status, 0, `check:env-canon passes:\n${result.out}`);
  assert.match(result.out, /env-canon OK:/);
});

test('env canon: a CHAIN_ID and FLASH_LIQUIDATOR from different chains fails check:env-canon by name and value', () => {
  const direct = chainContractEnvProblem({
    CHAIN_ID: '8453',
    FLASH_LIQUIDATOR: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa',
  });
  assert.match(direct ?? '', /FLASH_LIQUIDATOR 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa is the FlashLiquidator on ethereum \(chain 1\), but this process is configured for chain 8453/);
  const fixture = join(dir, 'env-mismatch');
  mkdirSync(join(fixture, 'data'), { recursive: true });
  mkdirSync(join(fixture, 'docs'), { recursive: true });
  symlinkSync(join(ROOT, 'src'), join(fixture, 'src'), 'dir');
  symlinkSync(join(ROOT, 'scripts'), join(fixture, 'scripts'), 'dir');
  symlinkSync(join(ROOT, '.env.example'), join(fixture, '.env.example'));
  symlinkSync(join(ROOT, 'docs/KEYS.md'), join(fixture, 'docs/KEYS.md'));
  symlinkSync(join(ROOT, 'data/env-canon.json'), join(fixture, 'data/env-canon.json'));
  writeFileSync(join(fixture, '.env'), 'CHAIN_ID=8453\nFLASH_LIQUIDATOR=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa\nDRY_RUN=true\n');
  const childEnv = { ...process.env, CHAIN_ID: '', FLASH_LIQUIDATOR: '' };
  const red = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/env-canon-check.ts', '--root', fixture], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: childEnv,
  });
  const redOut = `${red.stdout ?? ''}${red.stderr ?? ''}`;
  assert.equal(red.status, 1, redOut);
  assert.match(redOut, /FLASH_LIQUIDATOR 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa is the FlashLiquidator on ethereum \(chain 1\), but this process is configured for chain 8453/);
  assert.match(redOut, /Set FLASH_LIQUIDATOR to 0x112099031934f552A4e97c25E7F1746b02e89d91 on base, or run with CHAIN_ID=1\./);
  writeFileSync(join(fixture, '.env'), 'CHAIN_ID=1\nFLASH_LIQUIDATOR=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa\nDRY_RUN=true\n');
  const green = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/env-canon-check.ts', '--root', fixture], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: childEnv,
  });
  assert.equal(green.status, 0, `${green.stdout ?? ''}${green.stderr ?? ''}`);
});

test('env canon: an unknown env name read is reported', () => {
  const canon = loadEnvCanon(ROOT);
  assert.deepEqual(envNamesReadInSource('const a = process.env.DRY_RUN; const b = env.GAS_LIMIT;'), ['DRY_RUN', 'GAS_LIMIT']);
  const unknown = unknownEnvReads(
    [{ file: 'src/example.ts', text: 'const x = process.env.NOT_IN_THE_CANON_XYZ;' }],
    canon,
  );
  assert.deepEqual(unknown, [{ file: 'src/example.ts', name: 'NOT_IN_THE_CANON_XYZ' }]);
});

test('known-error ledger: every row names an existing test and every proof row has a row', () => {
  const ledger = parseLedger(readFileSync(join(ROOT, 'docs/KNOWN-ERRORS.md'), 'utf8'));
  const proofs = proofRows(readFileSync(join(ROOT, 'docs/TEST-RED-PROOFS.md'), 'utf8'));
  assert.deepEqual(tableRows('| A | B |\n| --- | --- |\n| 1 | 2 |'), [['1', '2']], 'table rows skip header and separator');
  assert.ok(ledger.length > 0, 'the ledger has rows');
  assert.equal(ledger.length, proofs.length, 'one ledger row per TEST-RED-PROOFS row');
  for (const row of ledger) {
    const file = join(ROOT, row.testFile);
    assert.ok(existsSync(file), `${row.id} test file ${row.testFile} exists`);
    assert.ok(hasTestTitle(readFileSync(file, 'utf8'), row.testName), `${row.id} test "${row.testName}" exists in ${row.testFile}`);
  }
  const result = runScript('scripts/known-errors-check.ts', []);
  assert.equal(result.status, 0, `check:known-errors passes:\n${result.out}`);
  assert.match(result.out, /known-errors OK: \d+ ledger row\(s\), \d+ past fault row\(s\) covered, 0 orphan\(s\)/);
});

test('known-error ledger rows name an existing test', () => {
  const valid = {
    rows: [{
      id: 'KE-001',
      fault: 'a fault',
      fixCommit: 'abc1234',
      testFile: 'tests/m339-strict-standard.test.ts',
      testName: 'known-error ledger rows name an existing test',
      source: 'TEST-RED-PROOFS row 1',
    }],
    proofRowCount: 1,
    readFile: (rel: string) => (rel === 'tests/m339-strict-standard.test.ts' ? readFileSync('tests/m339-strict-standard.test.ts', 'utf8') : undefined),
  };
  assert.deepEqual(validateKnownErrors(valid).problems, []);
  const missingTitle = ['no', 'such', 'guarding', 'test', 'zq'].join(' ');
  const orphan = validateKnownErrors({
    ...valid,
    rows: [{ ...valid.rows[0]!, testName: missingTitle }],
  });
  assert.equal(orphan.orphans.length, 1, 'a row with no existing test is an orphan');
  assert.match(orphan.problems.join('\n'), new RegExp(missingTitle));
  const uncovered = validateKnownErrors({ ...valid, proofRowCount: 2 });
  assert.match(uncovered.problems.join('\n'), /row 2 is a fixed fault with no ledger row/);
  assert.match(runScript('scripts/known-errors-check.ts', ['--root', dir]).out, /KNOWN-ERRORS\.md is missing/);
});

test('profit tracking: one ledger write per attempt carries every field and PT time', () => {
  const file = join(dir, 'attempts.jsonl');
  const profitFile = join(dir, 'profit.jsonl');
  const auditEvents: Record<string, unknown>[] = [];
  const record = writeAttempt(attemptInput(), { file, profitFile, audit: (event) => auditEvents.push(event) });
  assert.equal(record.expectedNetUsd, 3.83, 'expected net = exit - entry - swap - flash - gas - L1');
  assert.equal(expectedNetUsdFromAttempt(attemptInput({ expectedNetUsd: 7 })), 7, 'an explicit expected net wins');
  assert.deepEqual(attemptRowProblems({ id: 'only-id' }), [
    'only-id: missing chain', 'only-id: missing route', 'only-id: missing size', 'only-id: missing expected net',
    'only-id: missing swap fee', 'only-id: missing flash fee', 'only-id: missing gas', 'only-id: missing L1 fee',
    'only-id: missing actual net', 'only-id: missing PT time', 'only-id: missing quote PT time',
    'only-id: outcome undefined does not match actual net (FAILED)',
  ]);
  const row = JSON.parse(readFileSync(profitFile, 'utf8').trim()) as ProfitLedgerRow;
  assert.equal(row.chain, 1);
  assert.equal(row.route, 'USDC->WETH');
  assert.equal(row.size, '100000000000000000000');
  assert.equal(row.expectedNetUsd, 3.83);
  assert.equal(row.feesUsd, 0.07);
  assert.equal(row.gasUsd, 1.1);
  assert.equal(row.actualNetUsd, 10);
  assert.equal(row.outcome, 'WIN');
  assert.match(row.ptTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM) (PST|PDT)$/);
  assert.deepEqual(profitRowProblems(row), []);
  assert.deepEqual(profitRowProblems({ ...row, expectedNetUsd: undefined }), ['0xabc: missing expected net']);
  assert.deepEqual(profitRowProblems({ ...row, feesUsd: Number.NaN }), ['0xabc: missing fees']);
  assert.deepEqual(profitRowProblems({ ...row, risk: 'x' } as Partial<ProfitLedgerRow>), []);
  assert.deepEqual(profitRowProblems({ ...row, outcome: 'LOSS' }), ['0xabc: outcome LOSS does not match actual net (WIN)']);
});

test('profit tracking: a failed attempt with no audit line is an error', () => {
  const events = parseJsonLines(
    [
      JSON.stringify({ event: 'attempt', id: 'ok', audit: { cause: 'c', change: 'x' } }),
      JSON.stringify({ event: 'attempt-audit', id: 'second', cause: '', change: 'x' }),
      'not json',
      '',
      JSON.stringify({ event: 'attempt-audit', id: 'third', cause: 'cause', change: 'change' }),
    ].join('\n'),
  );
  assert.deepEqual(events.badLines, [3]);
  const audit = events.rows as { event?: string; id?: string; cause?: string; change?: string; audit?: { cause?: string; change?: string } }[];
  assert.equal(failedAttemptHasAudit({ id: 'ok', actualNetUsd: -1 }, audit), true);
  assert.equal(failedAttemptHasAudit({ id: 'second', actualNetUsd: 0 }, audit), false, 'an empty cause is no audit');
  assert.equal(failedAttemptHasAudit({ id: 'third', actualNetUsd: -0.5 }, audit), true);
  assert.equal(failedAttemptHasAudit({ id: 'missing', actualNetUsd: -0.5 }, audit), false);
  assert.equal(failedAttemptHasAudit({ id: 'missing', actualNetUsd: 1 }, audit), true, 'a win needs no failure audit');

  const fixture = join(dir, 'fixture');
  const state = join(fixture, 'state');
  const logs = join(fixture, 'logs');
  spawnSync('mkdir', ['-p', state, logs]);
  const row = profitRowFromAttempt({
    id: 'fail-1',
    chain: 1,
    route: 'USDC->WETH',
    size: '1',
    entryAmount: '100',
    exitAmount: '100.5',
    swapFeeUsd: 0.05,
    flashFeeUsd: 0.02,
    gasUsd: 1,
    l1FeeUsd: 0.1,
    netUsd: -0.67,
    recordedAtLosAngeles: '2026-12-24 08:00 AM PST',
  });
  writeFileSync(join(state, 'profit-track.jsonl'), `${JSON.stringify(row)}\n`);
  writeFileSync(join(state, 'attempts.jsonl'), `${JSON.stringify({ ...attemptInput({ id: 'fail-1', netUsd: -0.67 }), outcome: 'FAILED', quoteTimeLosAngeles: '2025-12-31 04:00 PM PST', recordedAt: '2026-01-01T00:00:00.000Z', recordedAtLosAngeles: '2025-12-31 04:00 PM PST', expectedNetUsd: 3.83 })}\n`);
  const red = runScript('scripts/profit-track-check.ts', ['--root', fixture]);
  assert.equal(red.status, 1, `a failed attempt with no audit line fails the check:\n${red.out}`);
  assert.match(red.out, /failed attempt .* has no audit line/);
  writeFileSync(join(logs, 'audit.jsonl'), `${JSON.stringify({ event: 'attempt-audit', id: 'fail-1', cause: 'net below zero', change: 'recorded and refused' })}\n`);
  const green = runScript('scripts/profit-track-check.ts', ['--root', fixture]);
  assert.equal(green.status, 0, `with the audit line the check passes:\n${green.out}`);
  assert.match(green.out, /profit-track OK: 1 attempt row\(s\), 1 profit row\(s\)/);
  const incomplete = join(dir, 'incomplete');
  spawnSync('mkdir', ['-p', join(incomplete, 'state')]);
  writeFileSync(join(incomplete, 'state/attempts.jsonl'), `${JSON.stringify({ id: 'bad', chain: 1 })}\n`);
  const red2 = runScript('scripts/profit-track-check.ts', ['--root', incomplete]);
  assert.equal(red2.status, 1);
  assert.match(red2.out, /missing route/);
});

test('profit tracking: report prints attempts, wins, losses, net and break-even since consolidation', () => {
  const ledger = join(dir, 'report.jsonl');
  const rows: ProfitLedgerRow[] = [
    { id: 'a', chain: 1, route: 'USDC->WETH', size: '1', expectedNetUsd: 1, feesUsd: 0, gasUsd: 0, actualNetUsd: 5, outcome: 'WIN', ptTime: '2026-12-24 08:00 AM PST' },
    { id: 'b', chain: 1, route: 'USDC->WETH', size: '1', expectedNetUsd: 1, feesUsd: 0, gasUsd: 0, actualNetUsd: -2, outcome: 'LOSS', ptTime: '2026-12-24 08:01 AM PST' },
  ];
  const lines = [JSON.stringify(rows[0]!), JSON.stringify({ event: 'consolidation', ptTime: '2026-12-24 08:02 AM PST' }), JSON.stringify(rows[1]!)]
    .map((line, index) => (index === 0 ? line : line));
  writeFileSync(ledger, `${lines.join('\n')}\n`);
  const parsed = parseJsonLines(readFileSync(ledger, 'utf8'));
  const since = rowsSinceConsolidation(parsed.rows);
  assert.equal(since.length, 1, 'only the row after the consolidation marker counts');
  const summary = summarizeProfit(since);
  assert.deepEqual(summary, { attempts: 1, wins: 0, losses: 1, netUsd: -2, breakEvenUsd: 2, breakEven: false });
  const win = summarizeProfit([rows[0]!]);
  assert.deepEqual(win, { attempts: 1, wins: 1, losses: 0, netUsd: 5, breakEvenUsd: 0, breakEven: true });
  const report = runScript('scripts/profit-report.ts', ['--ledger', ledger]);
  assert.equal(report.status, 0, report.out);
  assert.match(report.out, /attempts\s+1/);
  assert.match(report.out, /wins\s+0/);
  assert.match(report.out, /losses\s+1/);
  assert.match(report.out, /net USD\s+-2\.000000/);
  assert.match(report.out, /break-even\s+no, need 2\.000000 USD/);
  const missing = runScript('scripts/profit-report.ts', ['--ledger', join(dir, 'none.jsonl')]);
  assert.equal(missing.status, 0, 'a missing ledger is zero attempts, not a failed read');
  assert.match(missing.out, /no attempts recorded yet/);
});

test('strict standard: one verify command runs every check in order and the docs pin it', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const chain = pkg.scripts['verify:strict'] ?? '';
  const steps = chain.split('&&').map((part) => part.trim());
  const expected = [
    'npm run lint',
    'npm run typecheck',
    'npm run check:env-canon',
    'npm run check:known-errors',
    'npm run check:profit-track',
    'npm test',
    'npm run verify',
    'npm run check:stats',
    'npm run check:docs',
    'npm run check:strict-standard',
  ];
  let previous = -1;
  for (const step of expected) {
    const at = steps.indexOf(step);
    assert.ok(at > previous, `verify:strict runs ${step} in order`);
    previous = at;
  }
  const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Strict standard \(m339\)/);
  assert.match(agents, /docs\/STRICT-STANDARD\.md/);
  const doc = readFileSync(join(ROOT, 'docs/STRICT-STANDARD.md'), 'utf8');
  assert.match(doc, /verify:strict/);
  const green = runScript('scripts/strict-standard-check.ts', []);
  assert.equal(green.status, 0, green.out);
  assert.match(green.out, /strict-standard OK:/);

  const broken = join(dir, 'broken');
  spawnSync('mkdir', ['-p', join(broken, 'docs')]);
  writeFileSync(join(broken, 'AGENTS.md'), '# Agents\n');
  writeFileSync(join(broken, 'docs/STRICT-STANDARD.md'), '# Standard\n');
  writeFileSync(join(broken, 'docs/KNOWN-ERRORS.md'), '# Ledger\n');
  writeFileSync(join(broken, 'package.json'), JSON.stringify({ scripts: { 'verify:strict': 'npm run lint:eslint && npm test' } }));
  const red = runScript('scripts/strict-standard-check.ts', ['--root', broken]);
  assert.equal(red.status, 1, red.out);
  assert.match(red.out, /AGENTS\.md does not name docs\/STRICT-STANDARD\.md/);
  assert.match(red.out, /verify:strict does not run "npm run check:env-canon"/);
});
