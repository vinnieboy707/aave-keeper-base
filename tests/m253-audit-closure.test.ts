// PURPOSE: Test file that checks m253 audit closure.test for aave-keeper-base.
/**
 * m253 closure of m251 audit rows B2, B3, B12 and B15-B18.
 *
 * Each check pins the file content added by m248/m250 so reverting that change
 * (deleting the bullet, the ledger rows, the clean-clone record or a handoff
 * log) makes the matching test fail.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

test('B2 CHANGELOG.md keeps the m248 closure bullet naming F1/F2, per-chain floor, placeholder and re-read', () => {
  const changelog = read('CHANGELOG.md');
  const bullet = changelog
    .split('\n')
    .find((line) => line.startsWith('- m248 closure of the four m245b open items:')) ?? '';
  assert.ok(bullet.length > 0, 'CHANGELOG.md must keep the m248 closure bullet');
  for (const needle of [
    'F1/F2 owner instructions marked operator assumptions dated 2026-12-17 22:29 PT',
    'no source URL invented',
    'Base deploy floor labelled per-chain with a gate check and test',
    'Arbitrum deploy floor kept as an explicit PLACEHOLDER',
    'cbBTC/WETH 1% Ethereum pool liquidity re-read at block 26,814,743 on `eth.drpc.org`',
    'docs/audit/floor-and-fee-fixes-2026-12-21.md',
  ]) {
    assert.ok(bullet.includes(needle), `m248 CHANGELOG bullet is missing: ${needle}`);
  }
});

test('B3 OPEN-WORK.json keeps the m245b claim/progress rows and the m250 closed row', () => {
  const ledger = JSON.parse(read('OPEN-WORK.json')) as {
    items: Array<{
      id: string;
      state: string;
      closed?: string;
      proof?: string;
      progress?: Array<{ note: string }>;
    }>;
  };
  const m245b = ledger.items.find((item) => item.id === 'close-m245b-open-items-f1-f2-u4-u5-and-u9');
  assert.ok(m245b, 'OPEN-WORK.json must keep the m245b close item');
  const notes = (m245b.progress ?? []).map((row) => row.note).join('\n');
  for (const needle of [
    'Claimed the m245b open-item close task',
    'Marked F1 and F2 owner instructions as operator assumptions',
    'Labelled Base and Ethereum deploy floors per-chain',
    'Made the Arbitrum deploy floor an explicit PLACEHOLDER',
    'Re-read cbBTC/WETH 1% pool liquidity at fresh block 26681474',
  ]) {
    assert.ok(notes.includes(needle), `m245b progress row is missing: ${needle}`);
  }
  const m250 = ledger.items.find((item) => item.id === 'm250-clean-clone-test-run-at-newest-remote-head');
  assert.ok(m250, 'OPEN-WORK.json must keep the m250 item');
  assert.equal(m250.state, 'done');
  assert.equal(m250.closed, '2026-12-21T22:28:33Z');
  assert.ok((m250.proof ?? '').includes('docs/audit/clean-clone-verify-2026-12-21.md'));
  assert.ok((m250.proof ?? '').includes('2105 pass and 0 fail'));
  assert.ok((m250.proof ?? '').includes('npm run check:stats exit 1'));
});

test('B12 docs/audit/clean-clone-verify-2026-12-21.md keeps the recorded heads, test count and check:stats failure', () => {
  const page = readFileSync(fileURLToPath(new URL('../docs/audit/clean-clone-verify-2026-12-21.md', import.meta.url)), 'utf8');
  for (const needle of [
    '0a9926f27d74b08bd65220e14fb7ea51c08c7a38',
    '92214c5ae0142e2d8a07877d7fb4b4bd07768c91',
    'ℹ tests 2105',
    'ℹ pass 2105',
    'ℹ fail 0',
    'npm error Missing script: "check:stats"',
    '| 1 | FAIL (missing script) |',
  ]) {
    assert.ok(page.includes(needle), `clean-clone record is missing: ${needle}`);
  }
});

test('B15-B18 handoff log entries exist with agent, device, item, did and next fields', () => {
  const logs = [
    ['handoff/log/20261221T213318868Z-freebuff-freebuff-cloud-baa995.md', 'Claimed the m245b open-item close task'],
    ['handoff/log/20261221T213648222Z-freebuff-freebuff-cloud-0a8b37.md', 'Marked F1 and F2 owner instructions as operator assumptions'],
    ['handoff/log/20261221T213844886Z-freebuff-freebuff-cloud-33a56a.md', 'Labelled Base and Ethereum deploy floors per-chain'],
    ['handoff/log/20261221T214055347Z-freebuff-freebuff-cloud-a00193.md', 'Made the Arbitrum deploy floor an explicit PLACEHOLDER'],
  ] as const;
  for (const [file, did] of logs) {
    assert.equal(existsSync(join(ROOT, file)), true, `${file} must exist`);
    const text = read(file);
    assert.match(text, /^## \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z · agent: freebuff · device: freebuff-cloud · item: close-m245b-open-items-f1-f2-u4-u5-and-u9/m);
    assert.ok(text.includes(`- did: ${did}`), `${file} must keep its did line`);
    assert.match(text, /^- next: .+/m);
  }
});
