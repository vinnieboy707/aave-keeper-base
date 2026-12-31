// PURPOSE: Test file that checks redaction.test for aave-keeper-base.
/**
 * Credentials out of every sink a keeper writes to.
 *
 * The logger redacted, but three places did not: the chained audit file, the
 * alert channel and the halt reason written by a fatal error. Each case here
 * puts a keyed endpoint URL through the real writer and reads what landed.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildAlertText, sanitizeMeta } from '../src/alerts.js';
import { handleFatal, type FatalSink } from '../src/fatal.js';
import { redactSecrets } from '../src/logger.js';
import { appendAudit, verifyAuditChain } from '../src/policy.js';

/** A keyed endpoint in the shape a viem `HttpRequestError` carries. */
const KEYED = 'https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456';

test('redacts a QuickNode path token and an Ankr segment key', () => {
  assert.equal(redactSecrets('https://xyz.quiknode.pro/ab12cd34ef56/'), 'https://*.quiknode.pro/***');
  assert.equal(redactSecrets('https://rpc.ankr.com/base/abc123def456'), 'https://rpc.ankr.com/***/***');
  // A block explorer link carries a transaction hash that the audit trail needs.
  const tx = 'https://basescan.org/tx/0x38d4e7a4611dd2d3b7474a9142ab1fda86a33541b062a999487cd3caf8049c2e';
  assert.equal(redactSecrets(tx), tx);
});

test('an audit event is written redacted and the chain still verifies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-redact-'));
  const file = join(dir, 'audit.jsonl');
  try {
    appendAudit({ event: 'gas_unavailable', error: `URL: ${KEYED}`, nested: { note: KEYED } }, file);
    appendAudit({ event: 'tick', wei: 1n }, file);
    const written = readFileSync(file, 'utf8');
    assert.ok(!written.includes('abcdefghijklmnop123456'), written);
    assert.match(written, /"wei":"1"/);
    const verdict = verifyAuditChain(file);
    assert.equal(verdict.ok, true, JSON.stringify(verdict));
    assert.equal(verdict.lines, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an alert never carries a credential, in the text or in the meta', () => {
  const text = buildAlertText({ level: 'error', message: `rpc failed: ${KEYED}`, meta: { url: KEYED } });
  assert.ok(!text.includes('abcdefghijklmnop123456'), text);
  assert.match(text, /\*\*\*/);
});

test('a bigint in the meta is sent, not thrown', () => {
  // `JSON.stringify` throws on a bigint, and the keeper's notify only logs a
  // warning, so the alert would be lost while the keeper carried on.
  const text = buildAlertText({ level: 'warn', message: 'gas', meta: { wei: 1n, nested: { owed: 2n } } });
  assert.match(text, /"wei":"1n"/);
  assert.match(text, /"owed":"2n"/);
  assert.deepEqual(sanitizeMeta({ wei: 1n }), { wei: '1n' });
});

test('a credential in a fatal message never reaches the halt, the audit or the alert', async () => {
  const halts: string[] = [];
  const audits: Record<string, unknown>[] = [];
  const alerts: { level: string; message: string }[] = [];
  const sink: FatalSink = {
    audit: (event) => audits.push(event),
    halt: (reason) => halts.push(reason),
    alert: async (event) => {
      alerts.push(event);
    },
    log: () => undefined,
    exit: () => undefined,
  };
  await handleFatal(sink, 'uncaughtException', new Error(`socket closed: ${KEYED}`));
  assert.equal(halts.length, 1);
  assert.ok(!halts[0]!.includes('abcdefghijklmnop123456'), halts[0]);
  assert.ok(!JSON.stringify(audits).includes('abcdefghijklmnop123456'), JSON.stringify(audits));
  assert.ok(!alerts[0]!.message.includes('abcdefghijklmnop123456'), alerts[0]!.message);
  assert.match(halts[0]!, /socket closed/);
});
