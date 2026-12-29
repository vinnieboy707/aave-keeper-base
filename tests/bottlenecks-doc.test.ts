/**
 * Guard for the measured bottleneck list document (2026-12-29).
 *
 * The test fails if the doc loses a measured bottleneck and its source and PT
 * read time, or if it stops naming the one bottleneck our system can exploit
 * today without Chenzo's key, money or signature.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { HOT_NINETEEN_ACCOUNTS } from '../src/every-block-watch.js';

const DOC = 'docs/BOTTLENECKS-2026-12-29.md';

describe('the measured bottleneck list', () => {
  it('keeps every measured bottleneck with its source and PT read time', () => {
    const doc = readFileSync(DOC, 'utf8');
    for (const token of [
      '6 liquidations in 25h',
      '6 different winners',
      'Bitquery',
      '9%',
      '81%',
      '15 gwei',
      '76%',
      '$142/day',
      'median $0.00',
      '73%',
      '405 to 455 hours',
      '19 hot',
      '$3.5M',
      '2026-12-28 21:24 PT',
      '2026-12-21 11:24:47 PST',
      'Titan',
      '10 of 14',
      '10 of 20',
      '134.3 ms',
      '125 ms',
    ]) {
      assert.ok(doc.includes(token), `${DOC} is missing measured fact ${token}`);
    }
    assert.match(doc, /2026-12-12/);
    assert.match(doc, /2026-12-29/);
  });

  it('names the bottleneck we can exploit today without Chenzo key, money or signature', () => {
    const doc = readFileSync(DOC, 'utf8');
    assert.match(doc, /without Chenzo's key, money or signature/);
    assert.match(doc, /every-block/i);
    assert.match(doc, /pre-built|prebuilt/i);
    assert.match(doc, /read-only/i);
    assert.equal(HOT_NINETEEN_ACCOUNTS.length, 19, 'the read-only exploit names the 19 hot accounts');
    assert.match(doc, /no send/i);
    const index = readFileSync('docs/INDEX.md', 'utf8');
    assert.match(index, /BOTTLENECKS-2026-12-29\.md/);
  });
});
