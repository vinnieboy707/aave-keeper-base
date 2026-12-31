// PURPOSE: Test file that checks headstart.test for aave-keeper-base.
/**
 * Head-start rules: who is watched, and how a liquidation is graded.
 *
 * These two functions decide the memo's answer, so they are tested with real
 * block relationships rather than through the runner: a liquidation before our
 * observation must not be called a win, and the watchlist must follow health
 * factor rather than debt size.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import { classifyLiquidation, rankWatchlist, type AccountRow } from '../src/headstart.js';

const USER = '0x00000000000000000000000000000000000000aa' as Address;
const OTHER = '0x00000000000000000000000000000000000000bb' as Address;

describe('classifyLiquidation', () => {
  const observed = { block: 100n, healthFactor: 0.99, debtUsd: 400 };

  it('calls a liquidation early when the position was priced at an earlier block', () => {
    const result = classifyLiquidation({ watched: true, observed, eventBlock: 105n });
    assert.equal(result.verdict, 'early');
    // Five blocks on a 200ms chain: one second of head start.
    assert.equal(result.headStartBlocks, 5);
  });

  it('treats the same block as a tie, not a win', () => {
    const result = classifyLiquidation({ watched: true, observed, eventBlock: 100n });
    assert.equal(result.verdict, 'same-block');
    assert.equal(result.headStartBlocks, 0);
  });

  it('calls a liquidation missed when the first observation came after it', () => {
    const result = classifyLiquidation({ watched: true, observed: { ...observed, block: 106n }, eventBlock: 105n });
    assert.equal(result.verdict, 'missed');
    assert.equal(result.headStartBlocks, null);
  });

  it('separates a coverage miss from a speed miss', () => {
    assert.equal(classifyLiquidation({ watched: false, observed, eventBlock: 105n }).verdict, 'not-watched');
    assert.equal(classifyLiquidation({ watched: true, observed: undefined, eventBlock: 105n }).verdict, 'missed');
  });
});

describe('rankWatchlist', () => {
  const rows: AccountRow[] = [
    { user: OTHER, debtUsd: 1_000_000, healthFactor: 2_400_000_000_000_000_000n },
    { user: USER, debtUsd: 300, healthFactor: 1_010_000_000_000_000_000n },
    { user: '0x00000000000000000000000000000000000000cc' as Address, debtUsd: 0, healthFactor: 1n },
  ];

  it('puts the position closest to liquidation first, whatever its size', () => {
    const ranked = rankWatchlist(rows, 2);
    assert.deepEqual(ranked, [USER, OTHER]);
  });

  it('drops borrowers with no debt, whose health factor carries no signal', () => {
    const ranked = rankWatchlist(rows, 10);
    assert.equal(ranked.length, 2);
    assert.ok(!ranked.includes('0x00000000000000000000000000000000000000cc' as Address));
  });

  it('breaks a health-factor tie by larger debt and respects the limit', () => {
    const tied: AccountRow[] = [
      { user: USER, debtUsd: 100, healthFactor: 1_050_000_000_000_000_000n },
      { user: OTHER, debtUsd: 9_000, healthFactor: 1_050_000_000_000_000_000n },
    ];
    assert.deepEqual(rankWatchlist(tied, 1), [OTHER]);
  });
});
