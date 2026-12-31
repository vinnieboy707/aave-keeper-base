// PURPOSE: Test file that checks audit chain.test for aave-keeper-base.
/**
 * The audit trail is evidence, so the test has to show it can be caught lying.
 *
 * Each case writes a real chain to a temporary file, then attacks it the way
 * someone covering their tracks would: edit a field, delete a line, reorder
 * lines, or truncate the file. Every attack must be reported with the line
 * number that broke first.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import { appendAudit, sealLegacyAudit, verifyAuditChain } from '../src/policy.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'audit-chain-'));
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

function rewrite(next: string[]): void {
  writeFileSync(file, `${next.join('\n')}\n`);
}

describe('audit chain', () => {
  it('a missing file is an empty chain, and says it is missing', () => {
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 0, missing: true });
  });

  it('an existing empty file verifies, and is not reported as missing', () => {
    writeFileSync(file, '');
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 0 });
  });

  it('chains sequential events and verifies them', () => {
    appendAudit({ event: 'send', user: '0xaaa', profit: 12 }, file);
    appendAudit({ event: 'payout', user: '0xaaa', profit: 12 }, file);
    appendAudit({ event: 'sweep', amount: 1 }, file);

    const lines_ = lines();
    assert.equal(lines_.length, 3);

    const first = JSON.parse(lines_[0]!) as { seq: number; prev: string; hash: string };
    const second = JSON.parse(lines_[1]!) as { seq: number; prev: string; hash: string };
    assert.equal(first.seq, 1);
    assert.equal(first.prev, '0'.repeat(64));
    assert.equal(second.prev, first.hash);
    assert.notEqual(second.hash, first.hash);

    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 3 });
  });

  it('detects an edited field', () => {
    appendAudit({ event: 'send', profit: 12 }, file);
    appendAudit({ event: 'payout', profit: 12 }, file);

    const parsed = lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    parsed[1]!.profit = 999;
    rewrite(parsed.map((line) => JSON.stringify(line)));

    const check = verifyAuditChain(file);
    assert.equal(check.ok, false);
    assert.match(check.reason ?? '', /line 2 was modified/);
  });

  it('detects a deleted line', () => {
    appendAudit({ event: 'one' }, file);
    appendAudit({ event: 'two' }, file);
    appendAudit({ event: 'three' }, file);

    const kept = lines();
    rewrite([kept[0]!, kept[2]!]);

    const check = verifyAuditChain(file);
    assert.equal(check.ok, false);
    assert.match(check.reason ?? '', /seq 3, expected 2|does not link/);
  });

  it('detects reordered lines', () => {
    appendAudit({ event: 'one' }, file);
    appendAudit({ event: 'two' }, file);

    const swapped = lines().reverse();
    rewrite(swapped);

    assert.equal(verifyAuditChain(file).ok, false);
  });

  it('refuses to append to a chain it cannot continue', () => {
    appendAudit({ event: 'one' }, file);
    writeFileSync(file, 'not json\n');
    assert.throws(() => appendAudit({ event: 'two' }, file), /not JSON/);
  });

  it('a truncated trailing newline is not corruption', () => {
    appendAudit({ event: 'one' }, file);
    writeFileSync(file, readFileSync(file, 'utf8').trimEnd());
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 1 });
  });
});

describe('sealing a pre-chain audit log', () => {
  it('preserves the old bytes, anchors them by digest and starts a verifiable chain', () => {
    const legacy = `${JSON.stringify({ ts: '2026-01-01T00:00:00.000Z', event: 'send', profit: 12 })}\n${JSON.stringify({
      ts: '2026-01-01T00:00:01.000Z',
      event: 'payout',
      profit: 12,
    })}\n`;
    writeFileSync(file, legacy);
    const expectedDigest = createHash('sha256').update(legacy).digest('hex');

    const sealed = sealLegacyAudit(file);
    assert.ok(sealed !== undefined);
    assert.equal(sealed.lines, 2);
    assert.equal(sealed.digest, expectedDigest);

    // The old file is still on disk, byte for byte.
    assert.equal(readFileSync(sealed.moved, 'utf8'), legacy);

    // The new chain verifies and its first line records the anchor.
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 1 });
    const first = JSON.parse(lines()[0]!) as { event: string; legacyDigest: string };
    assert.equal(first.event, 'chain-start');
    assert.equal(first.legacyDigest, expectedDigest);

    // Appending after the seal keeps a valid chain.
    appendAudit({ event: 'send', profit: 1 }, file);
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 2 });
  });

  it('does nothing to an empty or already-chained file', () => {
    assert.equal(sealLegacyAudit(file), undefined);
    appendAudit({ event: 'one' }, file);
    assert.equal(sealLegacyAudit(file), undefined);
    assert.deepEqual(verifyAuditChain(file), { ok: true, lines: 1 });
  });
});
