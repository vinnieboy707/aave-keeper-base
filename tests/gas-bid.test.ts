// PURPOSE: Test file that checks gas bid.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_OWNER_GAS_CEILING_USD } from '../src/allow-paths.js';
import {
  computeFeeBid,
  desiredTipWei,
  escalatedShareBps,
  gasUsd,
  gweiToWei,
  tipFromShare,
  weiToGwei,
  type BidInput,
} from '../src/gas-bid.js';
import { loadPolicy } from '../src/policy.js';

const policy = loadPolicy('policy.json');
const E18 = 10n ** 18n;
const GWEI = 10n ** 9n;

test('the gas parameters and policy caps stay at the m355 values', () => {
  // Pinned to the m355 gas research (2026-12-25) and policy.json. A change to
  // any of these is a money-rule change and must update this test with it.
  assert.equal(policy.maxGasPriceGwei, 50);
  assert.equal(policy.maxPriorityFeeGwei, 15);
  assert.equal(policy.maxGasUsd, 300);
  assert.equal(policy.maxDailyGasUsd, 1000);
  assert.equal(policy.maxFlashFeeBps, 10);
  const config = readFileSync('src/config.ts', 'utf8');
  assert.match(config, /num\('GAS_LIMIT', 2_500_000\)/);
  assert.match(config, /num\('PRIORITY_FEE_GWEI', 0\.3\)/);
  assert.match(config, /num\('BUNDLE_GAS_BOUND', 9_229_457\)/);
  assert.equal(DEFAULT_OWNER_GAS_CEILING_USD, 1.0);
});

function input(overrides: Partial<BidInput> = {}): BidInput {
  return {
    netUsd: 140,
    minProfitOverGasUsd: 0.01,
    gasLimit: 2_500_000n,
    ethUsd: 3000,
    baseFeeWei: 500_000_000n, // 0.5 gwei, the regime measured on Base in Dec 2026
    desiredTipWei: gweiToWei(0.1),
    policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
    operatorBalanceWei: E18,
    operatorReserveWei: 0n,
    ...overrides,
  };
}

function accepted(result: ReturnType<typeof computeFeeBid>) {
  assert.equal(result.ok, true, result.ok ? '' : `${result.rule}: ${result.reason}`);
  if (!result.ok) throw new Error('unreachable');
  return result.bid;
}

test('the worst case never spends profit at or below the zero line (m321)', () => {
  // At the fee ceiling, burning the entire gas limit must still leave a net
  // above zero. A margin argument cannot raise that line.
  for (const netUsd of [0.02, 5.01, 10, 46, 140, 2500]) {
    for (const minProfitOverGasUsd of [0, 0.01, 1, 5]) {
      for (const ethUsd of [1500, 3000, 6000]) {
        for (const baseFeeWei of [5_000_000n, 500_000_000n, 15_000_000_000n]) {
          const result = computeFeeBid(input({ netUsd, minProfitOverGasUsd, ethUsd, baseFeeWei }));
          const label = `net=${netUsd} margin=${minProfitOverGasUsd} eth=${ethUsd} base=${weiToGwei(baseFeeWei)}`;
          if (!result.ok) {
            assert.notEqual(result.rule, 'profitFloor', label);
            continue;
          }
          assert.ok(
            result.bid.worstCaseNetUsd > 0,
            `${label}: worst case net ${result.bid.worstCaseNetUsd} is not above zero`,
          );
          assert.ok(
            gasUsd(2_500_000n, result.bid.maxFeePerGas, ethUsd) <= netUsd / 2 + 1e-9,
            `${label}: worst-case gas exceeds half the net`,
          );
          assert.ok(
            gasUsd(2_500_000n, result.bid.maxFeePerGas, ethUsd) > 0,
            `${label}: a zero-cost worst case is not a bid`,
          );
        }
      }
    }
  }
});

test('the tip never exceeds the policy cap', () => {
  const bid = accepted(computeFeeBid(input({ desiredTipWei: gweiToWei(5), policyMaxTipWei: gweiToWei(0.5) })));
  assert.equal(bid.maxPriorityFeePerGas, gweiToWei(0.5));
  assert.equal(bid.clampedBy, 'policy');
});

test('the profit budget squeezes the tip before it can eat the zero line', () => {
  // Half of a 1 cent net over 2.5M gas at 3000 USD/ETH is a tiny fee ceiling,
  // so a 0.1 gwei tip must be cut to whatever is left above the base fee.
  const bid = accepted(
    computeFeeBid(
      input({
        netUsd: 0.01,
        minProfitOverGasUsd: 5,
        baseFeeWei: 500_000n,
        desiredTipWei: gweiToWei(0.1),
        policyMaxTipWei: gweiToWei(1),
      }),
    ),
  );
  assert.equal(bid.clampedBy, 'profit');
  assert.ok(bid.maxPriorityFeePerGas < gweiToWei(0.1));
  assert.equal(bid.maxFeePerGas, bid.maxPriorityFeePerGas + 500_000n);
  assert.ok(bid.worstCaseNetUsd > 0);
});

test('base fee plus tip always fits under maxFeePerGas', () => {
  const bid = accepted(computeFeeBid(input()));
  assert.ok(bid.maxPriorityFeePerGas <= bid.maxFeePerGas);
  assert.ok(500_000_000n + bid.maxPriorityFeePerGas <= bid.maxFeePerGas);
  assert.equal(gasUsd(2_500_000n, bid.maxFeePerGas, 3000), bid.worstCaseGasUsd);
});

test('refuses when net profit is at or below zero (m321)', () => {
  for (const netUsd of [0, -10]) {
    const result = computeFeeBid(input({ netUsd, minProfitOverGasUsd: 5 }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.rule, 'profitFloor');
  }
  const ok = computeFeeBid(input({ netUsd: 100, minProfitOverGasUsd: 5 }));
  assert.equal(ok.ok, true);
});

test('refuses when the profit budget cannot cover the base fee', () => {
  const result = computeFeeBid(input({ netUsd: 1, minProfitOverGasUsd: 5, baseFeeWei: 5n * GWEI }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.rule, 'feeCapBelowBaseFee');
});

test('refuses when the policy gas ceiling is under the live base fee', () => {
  const result = computeFeeBid(input({ policyMaxFeeWei: gweiToWei(0.25), baseFeeWei: gweiToWei(1) }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.rule, 'feeCapBelowBaseFee');
});

test('refuses to bid without a usable ETH price', () => {
  for (const ethUsd of [0, Number.NaN, -1]) {
    const result = computeFeeBid(input({ ethUsd }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.rule, 'feeBudget');
  }
});

test('maxFeePerGas never exceeds the operator balance after keeping the gas reserve', () => {
  const gasLimit = 2_500_000n;
  const balance = 6_880_000_000_000_000n; // 0.00688 ETH
  const reserve = 5_000_000_000_000_000n; // 0.005 ETH MIN_SIGNER_ETH floor
  const bid = accepted(
    computeFeeBid(
      input({
        netUsd: 1_000_000,
        gasLimit,
        baseFeeWei: 500_000_000n,
        desiredTipWei: gweiToWei(1),
        policyMaxFeeWei: gweiToWei(50),
        operatorBalanceWei: balance,
        operatorReserveWei: reserve,
      }),
    ),
  );
  const affordable = (balance - reserve) / gasLimit;
  assert.ok(bid.maxFeePerGas <= affordable, `maxFeePerGas ${bid.maxFeePerGas} is above the affordable ${affordable}`);
  assert.ok(bid.maxFeePerGas * gasLimit + reserve <= balance, 'the worst-case gas plus reserve must fit the balance');
  assert.equal(bid.clampedBy, 'balance');
});

test('a large profit still respects the policy gas ceiling', () => {
  // A fat bonus must not license an absurd per-gas price: the policy ceiling caps
  // maxFeePerGas even when the trade could afford far more.
  const bid = accepted(
    computeFeeBid(input({ netUsd: 1_000_000, policyMaxFeeWei: gweiToWei(2), baseFeeWei: gweiToWei(1) })),
  );
  assert.ok(bid.maxFeePerGas <= gweiToWei(2));
  assert.ok(bid.maxPriorityFeePerGas <= gweiToWei(1));
});

test('the desired tip is capped by policy before it reaches the bid', () => {
  const restrictive = { ...policy, maxPriorityFeeGwei: 0.3 };
  assert.equal(desiredTipWei(restrictive, 5), gweiToWei(0.3));
  assert.equal(desiredTipWei(policy, 0.05), gweiToWei(0.05));
});

test('gwei conversion survives float rounding', () => {
  assert.equal(gweiToWei(0.1), 100_000_000n);
  assert.equal(gweiToWei(1.0855), 1_085_500_000n);
  assert.equal(gweiToWei(0), 0n);
  assert.equal(weiToGwei(1_085_500_000n), 1.0855);
});

test('the shipped policy caps the tip above the observed winner range', () => {
  // Measured: Base liquidations in blocks 66,176,414–66,176,501 paid 0.002–1.0855
  // gwei. A cap below that range would guarantee losing races it could afford.
  assert.ok(policy.maxPriorityFeeGwei >= 1.0855);
});

test('the shipped bid clears the profit floor at the measured base fee', () => {
  const bid = accepted(
    computeFeeBid(input({ netUsd: 500, baseFeeWei: 500_000_000n, desiredTipWei: gweiToWei(policy.maxPriorityFeeGwei) })),
  );
  assert.ok(bid.worstCaseNetUsd > 0);
  assert.equal(bid.maxPriorityFeePerGas, gweiToWei(policy.maxPriorityFeeGwei));
  assert.equal(bid.clampedBy, undefined);
});

test('wei arithmetic matches the integer ceiling for a known case', () => {
  // 140 / 2 = 70 USD over 2.5M gas at 3000 USD/ETH = 9.33 gwei per gas.
  const result = computeFeeBid(
    input({ netUsd: 140, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 3000, baseFeeWei: 0n }),
  );
  const bid = accepted(result);
  assert.ok(bid.maxFeePerGas <= 9_334_000_000n, `ceiling ${bid.maxFeePerGas} above 9.334 gwei`);
  assert.ok(bid.maxFeePerGas >= 9_333_000_000n, `ceiling ${bid.maxFeePerGas} far below 9.333 gwei`);
  assert.ok(bid.maxPriorityFeePerGas <= gweiToWei(0.1));
});

test('one wei of headroom is still a bid, zero is a refusal', () => {
  const gasLimit = 1_000_000n;
  const ethUsd = 1;
  // A 1 wei per-gas budget needs 1e6 wei = 1e-12 USD; half the net is that budget
  // when the net is 2e-12 USD.
  const ok = computeFeeBid({
    netUsd: 2.1e-12,
    minProfitOverGasUsd: 1,
    gasLimit,
    ethUsd,
    baseFeeWei: 0n,
    desiredTipWei: 0n,
    policyMaxTipWei: 0n,
    policyMaxFeeWei: 10n * GWEI,
    operatorBalanceWei: E18,
    operatorReserveWei: 0n,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.bid.maxFeePerGas, 1n);

  const refused = computeFeeBid({
    netUsd: 1e-13,
    minProfitOverGasUsd: 1,
    gasLimit,
    ethUsd,
    baseFeeWei: 0n,
    desiredTipWei: 0n,
    policyMaxTipWei: 0n,
    policyMaxFeeWei: 10n * GWEI,
    operatorBalanceWei: E18,
    operatorReserveWei: 0n,
  });
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.rule, 'feeBudget');
});

test('a share of the headroom bids up with the size of the trade', () => {
  // 20% of the 70 USD gas budget (half of 140) over 2.5M gas at 1400 USD/ETH is 4 gwei.
  const tip = tipFromShare({ netUsd: 140, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: 2000 });
  assert.ok(tip > gweiToWei(3.99) && tip < gweiToWei(4.01), `tip ${weiToGwei(tip)} gwei`);

  const thin = tipFromShare({ netUsd: 6, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: 2000 });
  assert.ok(thin < tip, 'a thin trade must bid less than a fat one');
});

test('a share bid collapses to zero when there is no headroom', () => {
  assert.equal(tipFromShare({ netUsd: 0, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: 5000 }), 0n);
  assert.equal(tipFromShare({ netUsd: -1, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: 5000 }), 0n);
  assert.equal(tipFromShare({ netUsd: 140, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: 0 }), 0n);
});

test('lost races escalate the share and the cap holds', () => {
  assert.equal(escalatedShareBps(2000, 2000, 0, 8000), 2000);
  assert.equal(escalatedShareBps(2000, 2000, 1, 8000), 4000);
  assert.equal(escalatedShareBps(2000, 2000, 3, 8000), 8000);
  assert.equal(escalatedShareBps(2000, 2000, 99, 8000), 8000);
  // The cap can never exceed the headroom itself.
  assert.equal(escalatedShareBps(5000, 5000, 10, 50_000), 10_000);
});

test('an escalated share bid still cannot spend past the zero line', () => {
  const share = escalatedShareBps(2000, 2000, 5, 8000);
  const desired = tipFromShare({ netUsd: 30, minProfitOverGasUsd: 5, gasLimit: 2_500_000n, ethUsd: 1400, shareBps: share });
  const bid = accepted(computeFeeBid(input({ netUsd: 30, minProfitOverGasUsd: 5, baseFeeWei: 500_000_000n, desiredTipWei: desired })));
  assert.ok(bid.worstCaseNetUsd > 0);
  assert.ok(bid.maxPriorityFeePerGas <= desired);
});

test('the gas limit is part of the guarantee, not just the price', () => {
  // The same budget over a larger gas limit must shrink the ceiling, otherwise a
  // 3M-gas surprise would spend the floor the 2.5M estimate preserved.
  const small = accepted(computeFeeBid(input({ gasLimit: 1_000_000n, baseFeeWei: 0n })));
  const large = accepted(computeFeeBid(input({ gasLimit: 4_000_000n, baseFeeWei: 0n })));
  assert.ok(large.maxFeePerGas < small.maxFeePerGas);
  assert.ok(large.worstCaseNetUsd > 0);
  // 140 / 2 over 1M gas at 3000 USD/ETH = ~23.33 gwei.
  assert.ok(small.maxFeePerGas <= 24n * GWEI && small.maxFeePerGas >= 23n * GWEI);
  // 1e18 sanity: the ceiling is expressed in wei, not in ETH.
  assert.ok(small.maxFeePerGas < E18);
});
