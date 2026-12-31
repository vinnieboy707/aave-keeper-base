// PURPOSE: Test file that checks telemetry.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assertNoSecretLeak,
  clampMs,
  gauge,
  readUsage,
  recordUsage,
  renderUsage,
  summarize,
  usageKey,
  usageRecord,
} from '../src/telemetry.js';

const AT = new Date('2026-12-05T10:00:00.000Z');

function record(lane: string, name: string, op: string, ok: boolean, ms: number) {
  return usageRecord({ key: usageKey(lane, name), op, ok, ms, at: AT });
}

test('a usage key is a label, and a credential is refused as one', () => {
  assert.deepEqual(usageKey('ai', 'gpt-4o-mini'), { lane: 'ai', name: 'gpt-4o-mini' });
  assert.throws(() => usageKey('ai', 'sk-proj-abcdefghijklmnopqrstuvwx'), /credential shape/);
  assert.throws(() => usageKey('rpc', `0x${'a'.repeat(64)}`), /credential shape/);
  assert.throws(() => usageKey('carrier-pigeon', 'base'), /unknown telemetry lane/);
  assert.throws(() => usageKey("rpc", "base mainnet"), /not a label/);
});

test('a public address is not a secret; a private key is', () => {
  assert.doesNotThrow(() => assertNoSecretLeak('owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a'));
  assert.throws(() => assertNoSecretLeak('0x' + 'b'.repeat(64)), /credential shape/);
  assert.throws(() => assertNoSecretLeak('postgresql://user:pa55word@host:5432/postgres'), /credential shape/);
  assert.throws(() => assertNoSecretLeak('123456789:AAH-abcdefghijklmnopqrstuvwxyz012345'), /credential shape/);
});

test('durations are clamped and an unnamed operation is refused', () => {
  assert.equal(clampMs(-5), 0);
  assert.equal(clampMs(12.6), 13);
  assert.equal(clampMs(Number.POSITIVE_INFINITY), 0);
  assert.equal(clampMs(10_000_000_000), 86_400_000);
  assert.throws(() => record('rpc', 'base', '   ', true, 1), /needs an operation name/);
});

test('records round-trip through the file and junk lines are counted, not guessed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'telemetry-'));
  try {
    const file = join(dir, 'nested', 'telemetry.jsonl');
    assert.deepEqual(readUsage(file), { records: [], skipped: 0, present: false });
    const result = recordUsage(file, record('rpc', 'base', 'eth_getLogs', true, 56));
    assert.equal(result.ok, true);
    recordUsage(file, record('rpc', 'base', 'eth_getLogs', false, 900));
    recordUsage(file, record('ai', 'gpt-4o-mini', 'chat.completions', true, 1_200));
    writeFileSync(file, `${join(dir, 'unused')}\n{"event":"usage","lane":"rpc"}\n`, { flag: 'a' });
    const read = readUsage(file);
    assert.equal(read.present, true);
    assert.equal(read.records.length, 3);
    assert.equal(read.skipped, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the summary keeps the distribution and the last operation per key', () => {
  const summary = summarize([
    record('rpc', 'base', 'eth_call', true, 10),
    record('rpc', 'base', 'eth_call', true, 30),
    record('rpc', 'base', 'eth_call', false, 90),
    record('db', 'chronos', 'select', true, 40),
  ]);
  assert.equal(summary.records, 4);
  assert.equal(summary.failures, 1);
  assert.equal(summary.rows.length, 2);
  const base = summary.rows.find((row) => row.key === 'base');
  assert.equal(base?.calls, 3);
  assert.equal(base?.failures, 1);
  assert.equal(base?.medianMs, 30);
  assert.equal(base?.maxMs, 90);
  assert.equal(summary.lastAt, AT.toISOString());
  assert.match(renderUsage(summary), /rpc\s+base\s+3 call\(s\)/);
});

test('the gauge never rounds a partial ramp up to a full one', () => {
  assert.match(gauge(0, 10), /^\.{10}\s+0%$/);
  assert.match(gauge(50, 10), /^#{5}\.{5}\s+50%$/);
  assert.match(gauge(99, 10), /^#{9}\.\s+99%$/);
  assert.match(gauge(100, 10), /^#{10}\s+100%$/);
  assert.match(gauge(Number.NaN, 10), /^\.{10}\s+0%$/);
});
