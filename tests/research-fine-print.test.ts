/**
 * Guards for the rules adopted from the verified winner contracts
 * (docs/research/winner-fine-print-2026-12-29.md).
 *
 * Each adopted rule must fail here if a later edit removes it.
 */
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BUILDER_TIP_SHARE_BPS } from '../src/private-submission.js';

const CONTRACT = readFileSync('contracts/FlashLiquidator.sol', 'utf8');
const REPORT = readFileSync('docs/research/winner-fine-print-2026-12-29.md', 'utf8');

function between(text: string, start: string, end: string, label: string): string {
  const from = text.indexOf(start);
  assert.notEqual(from, -1, `${label} start is missing`);
  const to = text.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `${label} end is missing`);
  return text.slice(from, to);
}

describe('verified winner fine print rules copied into FlashLiquidator', () => {
  it('keeps zero-first token approval (FlashLiquidatorV8 _safeApprove rule)', () => {
    const approve = between(CONTRACT, 'function _approve(', 'function _transfer(', '_approve body');
    assert.ok(approve.includes('for (uint256 v = 0; ; v = amount)'), '_approve must start the allowance at 0 and advance to the amount');
    assert.ok(approve.includes('mstore(add(ptr, 36), v)'), 'the raw approve call must use the loop value (0 first)');
    assert.ok(approve.includes('if (v == amount) break;'), 'the loop must stop after the amount pass, and stop at the 0 pass when amount is 0');
    assert.equal((approve.match(/call\(gas\(\), token/g) ?? []).length, 1, 'one raw call in the loop carries both the 0 and amount passes');
    assert.ok(approve.includes('0x095ea7b3'), 'the call must use the approve(address,uint256) selector');
  });

  it('keeps the post-bribe profit floor check (FlashLiquidatorV8 net-profit rule)', () => {
    const settle = between(
      CONTRACT,
      'function _settleLiquidationPlan(',
      'function _liquidateAndMeasure(',
      '_settleLiquidationPlan body',
    );
    const bribeAt = settle.indexOf('profit -= bribe;');
    const recheckAt = settle.indexOf('if (profit < floor) revert NotProfitable(owed + profit, owed + floor);');
    assert.notEqual(bribeAt, -1, 'the bribe subtraction is missing');
    assert.notEqual(recheckAt, -1, 'the post-bribe floor check is missing');
    assert.ok(recheckAt > bribeAt, 'the floor must be re-checked after the builder tip is taken');
    assert.ok(
      settle.indexOf('uint256 floor = _profitFloor(covered);') < settle.indexOf('uint256 required = owed + floor;'),
      'the floor must be computed before the swap and kept for the post-bribe check',
    );
  });
});

describe('winner fine-print research report', () => {
  it('names the measured selection method, contract classes, licenses, FAILED rows and rejected copies', () => {
    assert.match(REPORT, /^# /m, 'the report needs a title');
    for (const heading of [
      'How the contracts were chosen',
      'Fine print by contract',
      'Gap list against our code',
      'What was copied',
      'What was rejected',
      'FAILED reads',
    ]) {
      assert.ok(REPORT.includes(heading), `the report is missing the section "${heading}"`);
    }
    for (const phrase of [
      'Ethereum mainnet',
      'Base',
      'Arbitrum One',
      'Etherscan V2',
      'Sourcify',
      'SPDX',
      'GPL',
      'AGPL',
      'BUSL',
      'MIT',
      'FAILED',
    ]) {
      assert.ok(REPORT.includes(phrase), `the report must state "${phrase}"`);
    }
    assert.match(REPORT, /PST/, 'the report must give PT read times');
    assert.ok(!/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/.test(REPORT), 'the report uses short addresses only, never a full address');
  });

  it('never claims a live send, deploy or key, and names every remaining gate', () => {
    assert.equal(DEFAULT_BUILDER_TIP_SHARE_BPS, 0, 'the rejected hidden-fee path stays off: builder tip default stays 0');
    for (const phrase of ['no deploy', 'no sign', 'no send', 'no key']) {
      assert.ok(REPORT.toLowerCase().includes(phrase), `the report must say "${phrase}"`);
    }
    assert.match(REPORT, /Chenzo/, 'the report must name what needs Chenzo');
    assert.match(REPORT, /key|money|signature|decision|live fact/i, 'the remaining gates must be named');
  });
});
