// PURPOSE: Test file that checks liquidation math.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeLiquidationProtocolFeeBps,
  dustRuleRefusal,
  maxLiquidatableDebt,
  MIN_LEFTOVER_BASE_USD8,
  netLiquidationBonus,
  sizeLiquidation,
} from '../src/liquidation-math.js';

const USDC = { decimals: 6, price8: 100_000_000n }; // $1.00
const WETH = { decimals: 18, price8: 155_208_000_000n }; // $1,552.08

test('seizes collateral in collateral units, not debt units', () => {
  // The original bug: $1,147.87 of USDC debt scaled by 1.05 and treated as WETH,
  // which priced the collateral at ~$0 for every un-liquidated position.
  const sizing = sizeLiquidation({
    debtToCover: 1_147_872_239n, // 1,147.872239 USDC
    debtDecimals: USDC.decimals,
    collateralDecimals: WETH.decimals,
    debtPrice8: USDC.price8,
    collateralPrice8: WETH.price8,
    liquidationBonusBps: 10_500,
  });

  assert.equal(sizing.debtToCoverUsd8, 114_787_223_900n); // $1,147.872239
  assert.equal(sizing.seizedUsd8, 120_526_585_095n); // 5% bonus in value
  assert.equal(sizing.bonusBps, 500);

  // ~0.7766 WETH, i.e. 7.7e17 wei. The buggy version produced ~1.2e9 "wei",
  // about eight orders of magnitude too small.
  assert.ok(
    sizing.seizedAmount > 7n * 10n ** 17n && sizing.seizedAmount < 8n * 10n ** 17n,
    `seized ${sizing.seizedAmount} is not ~0.78 WETH`,
  );

  // Round-trip: the seized collateral is worth the bonus-adjusted USD value.
  const backToUsd8 = (sizing.seizedAmount * WETH.price8) / 10n ** 18n;
  assert.ok(sizing.seizedUsd8 - backToUsd8 <= 1n, `round trip lost ${sizing.seizedUsd8 - backToUsd8}`);
});

test('works in the other direction: USDC collateral, WETH debt', () => {
  const sizing = sizeLiquidation({
    debtToCover: 500_000_000_000_000_000n, // 0.5 WETH
    debtDecimals: WETH.decimals,
    collateralDecimals: USDC.decimals,
    debtPrice8: WETH.price8,
    collateralPrice8: USDC.price8,
    liquidationBonusBps: 10_500,
  });

  // $776.04 of debt, $814.84 seized, ~814.84 USDC at 6 decimals.
  assert.equal(sizing.debtToCoverUsd8, 77_604_000_000n);
  assert.equal(sizing.seizedUsd8, 81_484_200_000n);
  assert.ok(
    sizing.seizedAmount > 800_000_000n && sizing.seizedAmount < 830_000_000n,
    `seized ${sizing.seizedAmount} is not ~815 USDC`,
  );

  const backToUsd8 = (sizing.seizedAmount * USDC.price8) / 10n ** 6n;
  assert.ok(sizing.seizedUsd8 - backToUsd8 <= 1n);
});

test('takes the whole reserve debt below the 0.95 health-factor threshold', () => {
  const amount = maxLiquidatableDebt({
    healthFactor: 0.94,
    reserveDebt: 3_000_000_000_000_000_000n,
    reserveDebtUsd: 3000,
    reserveCollateralUsd: 5000,
    totalDebtUsd: 3000,
    closeFactorBps: 5000n,
  });
  assert.equal(amount, 3_000_000_000_000_000_000n);
});

test('takes a small position whole even above 0.95', () => {
  const small = maxLiquidatableDebt({
    healthFactor: 0.99,
    reserveDebt: 1_500n,
    reserveDebtUsd: 1500,
    reserveCollateralUsd: 5000,
    totalDebtUsd: 1500,
    closeFactorBps: 5000n,
  });
  assert.equal(small, 1_500n);

  const thinCollateral = maxLiquidatableDebt({
    healthFactor: 0.99,
    reserveDebt: 9_000n,
    reserveDebtUsd: 9000,
    reserveCollateralUsd: 1500,
    totalDebtUsd: 9000,
    closeFactorBps: 5000n,
  });
  assert.equal(thinCollateral, 9_000n);
});

test('applies the 50% close factor to a large position above 0.95', () => {
  const amount = maxLiquidatableDebt({
    healthFactor: 0.99,
    reserveDebt: 3_000_000_000_000_000_000n,
    reserveDebtUsd: 3000,
    reserveCollateralUsd: 5000,
    totalDebtUsd: 3000,
    closeFactorBps: 5000n,
  });
  assert.equal(amount, 1_500_000_000_000_000_000n);
});

test('caps a health 0.999 account at 50% of its total debt', () => {
  // Just under 1.00 and above the 0.95 full-close threshold: the close factor applies.
  const amount = maxLiquidatableDebt({
    healthFactor: 0.999,
    reserveDebt: 1_000_000n,
    reserveDebtUsd: 1_000_000,
    reserveCollateralUsd: 1_500_000,
    totalDebtUsd: 1_000_000,
    closeFactorBps: 5000n,
  });
  assert.equal(amount, 500_000n, 'health just under 1.00 must repay no more than 50% of total debt');
});

test('caps at half of total debt, not half of the reserve', () => {
  // 4,000 of 10,000 total: the reserve is already under 50% of the debt.
  const amount = maxLiquidatableDebt({
    healthFactor: 0.99,
    reserveDebt: 4_000n,
    reserveDebtUsd: 4000,
    reserveCollateralUsd: 6000,
    totalDebtUsd: 10_000,
    closeFactorBps: 5000n,
  });
  assert.equal(amount, 4_000n);

  // 8,000 of 10,000 total: capped at 5,000.
  const capped = maxLiquidatableDebt({
    healthFactor: 0.99,
    reserveDebt: 8_000n,
    reserveDebtUsd: 8000,
    reserveCollateralUsd: 20_000,
    totalDebtUsd: 10_000,
    closeFactorBps: 5000n,
  });
  assert.equal(capped, 5_000n);
});

test('zero debt stays zero', () => {
  assert.equal(
    maxLiquidatableDebt({
      healthFactor: 0.9,
      reserveDebt: 0n,
      reserveDebtUsd: 0,
      reserveCollateralUsd: 5000,
      totalDebtUsd: 100,
      closeFactorBps: 5000n,
    }),
    0n,
  );
});

test('a zero collateral price is rejected instead of pricing at zero', () => {
  assert.throws(
    () =>
      sizeLiquidation({
        debtToCover: 1_000_000n,
        debtDecimals: 6,
        collateralDecimals: 18,
        debtPrice8: 100_000_000n,
        collateralPrice8: 0n,
        liquidationBonusBps: 10_500,
      }),
    /collateral price must be positive/,
  );
});

test('a bonus below the debt value is rejected', () => {
  assert.throws(
    () =>
      sizeLiquidation({
        debtToCover: 1_000_000n,
        debtDecimals: 6,
        collateralDecimals: 18,
        debtPrice8: 100_000_000n,
        collateralPrice8: 155_208_000_000n,
        liquidationBonusBps: 9_900,
      }),
    /must be >= 10000/,
  );
});

test('decodes Aave liquidationProtocolFee from bits 152..167 and nets it out of the bonus', () => {
  // Live mainnet read at block 26720004 (2026-12-26 22:53 PST): WETH bonus
  // 10500, protocol fee 2000; USDC bonus 10450, fee 2000; weETH 10700, fee 1000.
  const wethWord = (10500n << 32n) | (2000n << 152n);
  const usdcWord = (10450n << 32n) | (2000n << 152n);
  const weethWord = (10700n << 32n) | (1000n << 152n);
  assert.equal(decodeLiquidationProtocolFeeBps(wethWord), 2000);
  assert.equal(decodeLiquidationProtocolFeeBps(usdcWord), 2000);
  assert.equal(decodeLiquidationProtocolFeeBps(weethWord), 1000);
  assert.deepEqual(netLiquidationBonus({ liquidationBonusBps: 10500, protocolFeeBps: 2000 }), {
    grossBonusBps: 500,
    protocolFeeBps: 2000,
    netBonusBps: 400,
    netLiquidationBonusBps: 10400,
  });
  assert.equal(netLiquidationBonus({ liquidationBonusBps: 10450, protocolFeeBps: 2000 }).netBonusBps, 360);
  assert.equal(netLiquidationBonus({ liquidationBonusBps: 10700, protocolFeeBps: 1000 }).netBonusBps, 630);
  assert.equal(netLiquidationBonus({ liquidationBonusBps: 10500, protocolFeeBps: 0 }).netBonusBps, 500);
  assert.throws(() => decodeLiquidationProtocolFeeBps(10001n << 152n), /outside 0\.\.10000/);
  assert.throws(() => decodeLiquidationProtocolFeeBps(-1n), /non-negative/);
  assert.throws(() => netLiquidationBonus({ liquidationBonusBps: 9999, protocolFeeBps: 0 }), />= 10000/);
});

test('Aave dust guard refuses a partial close that leaves either side below 1000e8', () => {
  const usd = (n: number) => BigInt(n) * 100_000_000n;
  assert.equal(MIN_LEFTOVER_BASE_USD8, usd(1000));
  // Repay $2,000 of a $4,000 reserve debt against $2,300 collateral with a 5%
  // bonus (gross removed $2,100): debt left $2,000, collateral left $200 -> revert.
  const dust = dustRuleRefusal({
    debtBeforeUsd8: usd(4000),
    debtCoveredUsd8: usd(2000),
    collateralBeforeUsd8: usd(2300),
    collateralRemovedUsd8: usd(2100),
  });
  assert.equal(dust.ok, false);
  if (!dust.ok) {
    assert.equal(dust.code, 'dust_leftover');
    assert.equal(dust.rule, 'dust-rule');
    assert.match(dust.reason, /both must be >= 100000000000/);
  }
  // The same partial close with $3,200 collateral leaves $1,100 on both sides: pass.
  assert.deepEqual(
    dustRuleRefusal({
      debtBeforeUsd8: usd(4000),
      debtCoveredUsd8: usd(2000),
      collateralBeforeUsd8: usd(3200),
      collateralRemovedUsd8: usd(2100),
    }),
    { ok: true },
  );
  // Closing the whole debt or the whole collateral is always allowed, even with dust left.
  assert.deepEqual(
    dustRuleRefusal({
      debtBeforeUsd8: usd(4000),
      debtCoveredUsd8: usd(4000),
      collateralBeforeUsd8: usd(2300),
      collateralRemovedUsd8: usd(200),
    }),
    { ok: true },
  );
  assert.deepEqual(
    dustRuleRefusal({
      debtBeforeUsd8: usd(4000),
      debtCoveredUsd8: usd(200),
      collateralBeforeUsd8: usd(2300),
      collateralRemovedUsd8: usd(2300),
    }),
    { ok: true },
  );
  // Exactly 1000e8 is allowed; one base unit below refuses.
  assert.deepEqual(
    dustRuleRefusal({
      debtBeforeUsd8: usd(3000),
      debtCoveredUsd8: usd(2000),
      collateralBeforeUsd8: usd(3100),
      collateralRemovedUsd8: usd(2100),
    }),
    { ok: true },
  );
  assert.equal(
    dustRuleRefusal({
      debtBeforeUsd8: usd(3000),
      debtCoveredUsd8: usd(2000),
      collateralBeforeUsd8: usd(3100),
      collateralRemovedUsd8: usd(2100) + 1n,
    }).ok,
    false,
  );
  assert.equal(dustRuleRefusal({
    debtBeforeUsd8: usd(2000),
    debtCoveredUsd8: usd(1000),
    collateralBeforeUsd8: usd(2000),
    collateralRemovedUsd8: usd(1000),
    minLeftoverUsd8: 0n,
  }).ok, false);
});
