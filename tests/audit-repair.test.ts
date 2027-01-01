// PURPOSE: Test file that proves a broken audit chain is sealed byte-for-byte and verifies after repair.
/**
 * Repairing a broken hash chain without deleting evidence.
 *
 * The phone clone reported the audit chain broken at sequence 1568. The repair
 * must seal the whole broken file byte for byte, anchor its digest in a new
 * chain-start line, and let the new chain verify from line one.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { appendAudit, repairAuditChain, verifyAuditChain } from '../src/policy.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'audit-repair-'));
  file = join(dir, 'audit.jsonl');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function lines(): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

describe('repairing a broken audit chain', () => {
  it('reports a break at sequence 1568, then repairs it and verifies end to end', () => {
    // Build a real chain up to line 1568, then damage that line's event so the
    // hash no longer matches. The break is exactly at line 1568.
    for (let i = 0; i < 1568; i += 1) appendAudit({ event: 'tick', n: i }, file);
    const parsed = lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    parsed[1567]!.n = 999999;
    writeFileSync(file, `${parsed.map((line) => JSON.stringify(line)).join('\n')}\n`);

    const before = readFileSync(file, 'utf8');
    const digest = createHash('sha256').update(before).digest('hex');

    const broken = verifyAuditChain(file);
    assert.equal(broken.ok, false);
    assert.match(broken.reason ?? '', /line 1568 was modified/);

    const repaired = repairAuditChain(file);
    assert.ok(repaired !== undefined);
    assert.equal(repaired.lines, 1568);
    assert.equal(repaired.digest, digest);
    assert.equal(repaired.reason, broken.reason);
    assert.ok(existsSync(repaired.moved));
    assert.equal(readFileSync(repaired.moved, 'utf8'), before, 'old bytes are preserved exactly');

    const after = verifyAuditChain(file);
    assert.equal(after.ok, true);
    assert.equal(after.lines, 1);
    const first = JSON.parse(lines()[0]!) as {
      event: string;
      repairedDigest: string;
      repairedLines: number;
      brokenReason: string;
    };
    assert.equal(first.event, 'chain-start');
    assert.equal(first.repairedDigest, digest);
    assert.equal(first.repairedLines, 1568);
    assert.match(first.brokenReason, /line 1568/);

    // The new chain continues cleanly.
    appendAudit({ event: 'after-repair' }, file);
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 2 });
  });

  it('does nothing to a healthy or missing chain', () => {
    assert.equal(repairAuditChain(file), undefined);
    appendAudit({ event: 'one' }, file);
    assert.equal(repairAuditChain(file), undefined);
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 1 });
  });
});
