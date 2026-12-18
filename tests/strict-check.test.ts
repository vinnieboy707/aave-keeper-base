/**
 * The strict-mode gate, proven both ways on fixtures.
 *
 * The rule the audit bot found missing: a catch handler is judged on its own
 * text only. A log three lines above or a marker ten lines below does not
 * excuse a silent handler, and a failure path must not return 0, 0n, '', an
 * empty string, undefined or false, drop a promise result or drop an emit
 * result without a record or an attached `// strict: <reason>`.
 *
 * Each fixture is a real temporary repository, and the gate runs the shipped
 * `scripts/strict-check.mjs` against it.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/strict-check.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

function policy(reviewed: number): string {
  return `${JSON.stringify(
    {
      version: 1,
      mode: 'strict',
      failClosed: true,
      catchesWithoutRecord: 0,
      silentFallbacks: 0,
      unawaitedPromises: 0,
      droppedEmitResults: 0,
      suppressions: 0,
      todoMarkers: 0,
      forbiddenMarkers: ['TODO', 'FIXME', 'XXX', 'HACK'],
      anyInSource: 0,
      unknownCastsInSource: 0,
      testDoubles: 0,
      processExitOutsideEntrypoint: 0,
      requireFatalHandlers: true,
      requireAuditOnFatal: true,
      requireHaltOnFatal: true,
      requireAlertOnFatal: true,
      alertTimeoutMs: 5000,
      reviewedDegradations: reviewed,
    },
    null,
    2,
  )}\n`;
}

/** A minimal repository with the two files the fatal-path rule reads. */
function repository(files: Record<string, string>, reviewed = 0): string {
  const dir = mkdtempSync(join(tmpdir(), 'strict-check-'));
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, 'strictness.json'), policy(reviewed));
  writeFileSync(join(dir, 'src', 'index.ts'), '// installFatalHandlers(\nexport const entry = true;\n');
  writeFileSync(
    join(dir, 'src', 'fatal.ts'),
    [
      'export const DEFAULT_ALERT_TIMEOUT_MS = 5000;',
      '// sink.audit( sink.halt( sink.alert( sink.exit(1)',
      'export const fatal = true;',
      '',
    ].join('\n'),
  );
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, body);
  }
  return dir;
}

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('a silent catch in a fixture fails strict-check', () => {
  const dir = repository({
    'src/probe.ts': [
      'export function value(): number {',
      '  try {',
      '    return 1;',
      '  } catch {',
      '    return 2;',
      '  }',
      '}',
      '',
    ].join('\n'),
  });
  const { status, output } = run(dir);
  assert.equal(status, 1, output);
  assert.match(output, /src\/probe\.ts:4 catch records nothing/);
  assert.match(output, /catchesWithoutRecord is 0, found 1/);
});

test('a log outside the catch handler no longer excuses a silent catch', () => {
  const dir = repository({
    'src/probe.ts': [
      'export function work(): void {',
      "  log.warn('before the catch');",
      '  try {',
      '    risky();',
      '  } catch {',
      '    // the old 13-line window passed this because of the log below',
      '  }',
      "  log.warn('after one');",
      "  log.warn('after two');",
      "  log.warn('after three');",
      '}',
      '',
    ].join('\n'),
  });
  const { status, output } = run(dir);
  assert.equal(status, 1, output);
  assert.match(output, /src\/probe\.ts:5 catch records nothing/);
});

test('a catch handler with an attached // strict: marker passes and is counted as reviewed', () => {
  const dir = repository(
    {
      'scripts/probe.ts': [
        'export function fallback(promise: Promise<bigint>): Promise<bigint> {',
        '  return promise.catch(() => 0n); // strict: an absent value is recorded as no value, not a zero measurement',
        '}',
        '',
      ].join('\n'),
    },
    1,
  );
  const { status, output } = run(dir);
  assert.equal(status, 0, output);
  assert.match(output, /strict OK/);
});

test('a catch handler returning a silent fallback without a marker fails', () => {
  const dir = repository({
    'src/probe.ts': [
      'export function fallback(promise: Promise<bigint>): Promise<bigint> {',
      '  return promise.catch(() => 0n);',
      '}',
      '',
    ].join('\n'),
  });
  const { status, output } = run(dir);
  assert.equal(status, 1, output);
  assert.match(output, /src\/probe\.ts:2 catch returns a silent fallback/);
  assert.match(output, /silentFallbacks is 0, found 1/);
});

test('an un-awaited promise without a catch or marker fails, and a .catch with a record passes', () => {
  const bad = repository({
    'src/probe.ts': ['export function go(): void {', '  void load();', '}', ''].join('\n'),
  });
  const red = run(bad);
  assert.equal(red.status, 1, red.output);
  assert.match(red.output, /src\/probe\.ts:2 un-awaited promise drops its failure/);
  assert.match(red.output, /unawaitedPromises is 0, found 1/);

  const good = repository({
    'src/probe.ts': [
      'export function go(): void {',
      '  void load().catch((err: unknown) => {',
      '    log.warn(`load failed: ${String(err)}`);',
      '  });',
      '}',
      '',
    ].join('\n'),
  });
  const green = run(good);
  assert.equal(green.status, 0, green.output);
});

test('a dropped emit result fails, and a checked emit result passes', () => {
  const bad = repository({
    'src/probe.ts': [
      'export async function go(): Promise<void> {',
      "  await emit('keeper', 'heartbeat', 'info', 'keeper', {});",
      '}',
      '',
    ].join('\n'),
  });
  const red = run(bad);
  assert.equal(red.status, 1, red.output);
  assert.match(red.output, /src\/probe\.ts:2 emit result is dropped/);
  assert.match(red.output, /droppedEmitResults is 0, found 1/);

  const good = repository({
    'src/probe.ts': [
      'export async function go(): Promise<void> {',
      "  const sent = await emit('keeper', 'heartbeat', 'info', 'keeper', {});",
      '  if (!sent.ok) log.warn(sent.reason);',
      '}',
      '',
    ].join('\n'),
  });
  const green = run(good);
  assert.equal(green.status, 0, green.output);
});

test('a bare promise call without await or a marker fails, and awaiting it passes', () => {
  const bad = repository({
    'src/probe.ts': [
      'async function replayPass(): Promise<void> {}',
      'export function go(): void {',
      '  replayPass();',
      '}',
      '',
    ].join('\n'),
  });
  const red = run(bad);
  assert.equal(red.status, 1, red.output);
  assert.match(red.output, /src\/probe\.ts:3 bare promise call replayPass\(\) drops its failure/);
  assert.match(red.output, /unawaitedPromises is 0, found 1/);

  const good = repository({
    'src/probe.ts': [
      'async function replayPass(): Promise<void> {}',
      'export async function go(): Promise<void> {',
      '  await replayPass();',
      '}',
      '',
    ].join('\n'),
  });
  const green = run(good);
  assert.equal(green.status, 0, green.output);
});

test('an assigned emit result with no ok check fails, and a checked one passes', () => {
  const bad = repository({
    'src/probe.ts': [
      'export async function go(): Promise<void> {',
      "  const stopped = await emit('keeper', 'stopped', 'fatal', 'keeper', {});",
      '  void stopped;',
      '}',
      '',
    ].join('\n'),
  });
  const red = run(bad);
  assert.equal(red.status, 1, red.output);
  assert.match(red.output, /src\/probe\.ts:2 emit result is assigned to stopped but ok is never checked/);
  assert.match(red.output, /droppedEmitResults is 0, found 1/);

  const good = repository({
    'src/probe.ts': [
      'export async function go(): Promise<void> {',
      "  const stopped = await emit('keeper', 'stopped', 'fatal', 'keeper', {});",
      '  if (!stopped.ok) log.warn(stopped.reason);',
      '}',
      '',
    ].join('\n'),
  });
  const green = run(good);
  assert.equal(green.status, 0, green.output);
});

test('the shipped tree passes strict-check with zero silent catch sites and zero dropped promises', () => {
  const { status, output } = run(ROOT);
  assert.equal(status, 0, output);
  assert.match(output, /0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results/);
  const strictness = JSON.parse(readFileSync(join(ROOT, 'strictness.json'), 'utf8')) as Record<string, unknown>;
  for (const key of ['catchesWithoutRecord', 'silentFallbacks', 'unawaitedPromises', 'droppedEmitResults']) {
    assert.equal(strictness[key], 0, `strictness.json ${key} must stay 0`);
  }
});
