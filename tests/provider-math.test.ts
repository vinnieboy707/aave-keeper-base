// PURPOSE: Test file that checks provider math.test for aave-keeper-base.
/**
 * The integer maths of the repayment and floor paths, executed on this host.
 *
 * These tests mirror the Solidity formulas in BigInt and run with `node --test`.
 * They prove the direction each division rounds in, for concrete inputs. They do
 * not prove the compiled contract runs the same code; that is
 * `contracts/test/Properties.fork.t.sol`, which needs `forge` and a fork.
 *
 * Mirrored from `contracts/FlashLiquidator.sol`:
 *   RouteExecutor._v2Fee   (borrowed * bps) / (10_000 - bps) + 1
 *   RouteExecutor._floor   (((borrowed * price) / 10**d) * bps) / 10_000, then * 10**d / price
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** RouteExecutor._v2Fee, verbatim. */
function v2Fee(borrowed: bigint, bps: bigint): bigint {
  return (borrowed * bps) / (10_000n - bps) + 1n;
}

/** Ceiling of `a * b / c`: what a pair's k check actually requires. */
function ceilDiv(a: bigint, b: bigint, c: bigint): bigint {
  const product = a * b;
  const quotient = product / c;
  return product % c === 0n ? quotient : quotient + 1n;
}

/** RouteExecutor._floor, verbatim. */
function routerFloor(borrowed: bigint, price: bigint, decimals: bigint, bps: bigint): bigint {
  const fromBps = (((borrowed * price) / 10n ** decimals) * bps) / 10_000n;
  return (fromBps * 10n ** decimals) / price;
}

describe('V2 repayment never comes out short', () => {
  it('is at or above what the pair requires, for every fee and size tried', () => {
    const sizes = [1n, 2n, 7n, 997n, 1000n, 12_345n, 10n ** 18n, 335_000_000_000n];
    const fees = [10n, 25n, 30n, 100n, 300n, 1000n];
    for (const amount of sizes) {
      for (const bps of fees) {
        const owed = v2Fee(amount, bps);
        const required = ceilDiv(amount, bps, 10_000n - bps);
        assert.ok(owed >= required, `amount ${amount} at ${bps} bps: owed ${owed} < required ${required}`);
        assert.ok(owed - required <= 1n, `amount ${amount} at ${bps} bps overpays by ${owed - required}`);
      }
    }
  });

  it('shows the Origin pattern: without the +1, an exact division is 1 wei short', () => {
    const amount = 10n ** 18n;
    const bps = 30n;
    const required = ceilDiv(amount, bps, 10_000n - bps);
    const withoutTheOne = (amount * bps) / (10_000n - bps);
    assert.equal(required - withoutTheOne, 1n, 'this input must be exactly divisible, so the shortfall is 1 wei');
    assert.equal(v2Fee(amount, bps), required, 'with the +1 the repayment is exactly the ceiling');
  });
});

describe('the profit floor rounds down, by at most one wei', () => {
  const table: { borrowed: bigint; price: bigint; decimals: bigint; bps: bigint }[] = [
    { borrowed: 1_000n * 10n ** 18n, price: 200_00000000n, decimals: 18n, bps: 300n },
    { borrowed: 10n ** 18n, price: 335_00000000n, decimals: 18n, bps: 500n },
    { borrowed: 335_000_000n, price: 100_000000n, decimals: 6n, bps: 400n },
    { borrowed: 1_000_000n, price: 100_000000n, decimals: 6n, bps: 300n },
    { borrowed: 34n, price: 1n, decimals: 1n, bps: 300n },
  ];

  it('never exceeds the exact floor, and never sits more than 1 wei below it', () => {
    for (const row of table) {
      const exact = (row.borrowed * row.bps) / 10_000n;
      const rounded = routerFloor(row.borrowed, row.price, row.decimals, row.bps);
      assert.ok(rounded <= exact, `contract ${rounded} > exact ${exact}`);
      assert.ok(exact - rounded <= 1n, `contract ${rounded} is ${exact - rounded} wei under exact ${exact}`);
    }
  });

  it('records where the shortfall is real: 34 wei at 300 bps asks for 0 instead of 1', () => {
    const rounded = routerFloor(34n, 1n, 1n, 300n);
    const exact = (34n * 300n) / 10_000n;
    assert.equal(exact, 1n);
    assert.equal(rounded, 0n);
  });
});
