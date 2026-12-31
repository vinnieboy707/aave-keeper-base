// PURPOSE: Test file that checks borrower buckets.test for aave-keeper-base.
/**
 * Guards for the m343 borrower bucket sort.
 *
 * Pure bucket/ETA helpers are tested directly; the committed machine-readable
 * result is checked for the bucket rules, required per-account fields, UNKNOWN
 * handling and score arithmetic. A FAILED read is never zero and no UNKNOWN
 * indicator is silently scored.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import {
  EXPECTED_DIGEST,
  HEALTH_ONE_RAW,
  MAX_HEALTH_RAW,
  bucketOf,
  decodeReserveConfig,
  formatScaled,
} from '../scripts/borrower-buckets-lib.mjs';

const ROOT = process.cwd();
const RESULT = JSON.parse(
  gunzipSync(readFileSync(join(ROOT, 'data/discovery/borrower-buckets-2026-12-23.json.gz'))).toString('utf8'),
);
const WEIGHTS: Record<string, number> = {
  swap: 18,
  bonus: 14,
  move: 14,
  oracle: 10,
  mech: 10,
  debtcoll: 7,
  conc: 6,
  comp: 6,
  dorm: 5,
  cost: 5,
  gov: 5,
};

function scanRow(health: bigint, debt: bigint, ok = true): Record<string, unknown> {
  return { ok, h: health.toString(), d: debt.toString(), c: '0', t: '0', l: '0' };
}

function account(h0: bigint, h1: bigint, d0: bigint, d1: bigint, ok = true): { r0: Record<string, unknown>; r1: Record<string, unknown> } {
  return { r0: scanRow(h0, d0, ok), r1: scanRow(h1, d1, ok) };
}

test('decodeReserveConfig reads LTV, LT, bonus, flags, fee and eMode from one word', () => {
  const word =
    (8000n << 0n) |
    (8250n << 16n) |
    (10500n << 32n) |
    (18n << 48n) |
    (1n << 56n) |
    (1n << 60n) |
    (1000n << 64n) |
    (5000n << 80n) |
    (2000n << 152n) |
    (3n << 168n);
  const cfg = decodeReserveConfig(word);
  assert.equal(cfg.ltv, 8000);
  assert.equal(cfg.liquidationThreshold, 8250);
  assert.equal(cfg.bonusBps, 10500);
  assert.equal(cfg.decimals, 18);
  assert.equal(cfg.active, true);
  assert.equal(cfg.frozen, false);
  assert.equal(cfg.paused, true);
  assert.equal(cfg.reserveFactor, 1000);
  assert.equal(cfg.liquidationProtocolFeeBps, 2000);
  assert.equal(cfg.borrowCap, 5000);
  assert.equal(cfg.emodeCategory, 3);
});

test('formatScaled formats 18-decimal health and rejects negative bigint', () => {
  assert.equal(formatScaled(HEALTH_ONE_RAW, 18), '1.000000000000000000');
  assert.equal(formatScaled(0n, 18), '0.000000000000000000');
  assert.equal(formatScaled(12345n, 2), '123.45');
  assert.throws(() => formatScaled(-1n, 18), /non-negative/);
});

test('bucketOf puts every account in exactly one bucket with the stated thresholds', () => {
  const one = HEALTH_ONE_RAW;
  const debt = 1_000_000n;
  const at = (address: string, h0: bigint, h1: bigint, d0: bigint, d1: bigint, ok = true) => {
    const row = account(h0, h1, d0, d1, ok);
    return bucketOf({ addrs: [address], r0: { [address]: row.r0 }, r1: { [address]: row.r1 } } as never, address);
  };
  // One-hour window: drop of step raw per hour, so ETA hours = (h1 - 1.00) / step.
  const step = 10n ** 12n;
  assert.equal(at('0xa', one - 1n, one - 1n, debt, debt), 'A');
  assert.equal(at('0xb', one + 169n * step, one + 168n * step, debt, debt), 'B7');
  assert.equal(at('0xb1', one + 170n * step, one + 169n * step, debt, debt), 'B30');
  assert.equal(at('0xc', one + 721n * step, one + 720n * step, debt, debt), 'B30');
  assert.equal(at('0xd', one + 722n * step, one + 721n * step, debt, debt), 'C');
  assert.equal(at('0xd2', one + 168n * step, one + 168n * step, debt, debt), 'D_flat_or_rising');
  assert.equal(at('0xe', one * 2n, one, debt, 0n), 'D_zero_debt');
  assert.equal(at('0xf', MAX_HEALTH_RAW, one + 1n, 0n, debt), 'D_prior_zero_debt');
  assert.equal(at('0xg', MAX_HEALTH_RAW, one + step, 0n, debt), 'D_prior_zero_debt');
  assert.equal(at('0xh', one + step, one + 2n * step, debt, debt), 'D_flat_or_rising');
});

test('bucketOf reports a FAILED read as FAILED and never as zero debt', () => {
  const address = '0x00000000000000000000000000000000000000ff';
  const failed = { r0: scanRow(HEALTH_ONE_RAW, 5n), r1: scanRow(0n, 0n, false) };
  const scan = { r0: { [address]: failed.r0 }, r1: { [address]: failed.r1 } };
  assert.equal(bucketOf(scan as never, address), 'FAILED');
});

test('committed result matches the list digest and its bucket counts sum to 91,750', () => {
  assert.equal(RESULT.inputs.borrowerList.canonicalDigest, EXPECTED_DIGEST);
  assert.equal(RESULT.inputs.borrowerList.digestVerified, true);
  const c = RESULT.counts;
  assert.equal(c.total, 91750);
  assert.equal(c.A.total, c.A.ge100k + c.A.from1kTo100k + c.A.lt1k);
  assert.equal(c.B.total, c.B.within7d + c.B.from7dTo30d);
  assert.equal(c.D.total, c.D.zeroDebt + c.D.flatOrRising + c.D.priorZeroDebt);
  assert.equal(c.A.total + c.B.total + c.C.candidates + c.D.total + c.FAILED, c.total);
  assert.equal(c.A.total, 1243);
  assert.equal(c.A.ge100k, 0);
  assert.equal(c.A.from1kTo100k, 0);
  assert.equal(c.B.within7d, 943);
  assert.equal(c.B.from7dTo30d, 337);
  assert.equal(c.C.kept, 100);
  assert.equal(c.FAILED, 0);
  assert.deepEqual(RESULT.failedReads.accountReads, []);
  assert.deepEqual(RESULT.failedReads.planFailures, []);
});

test('every A/B/C row carries the required fields and every UNKNOWN indicator names its reason', () => {
  const rows = [
    ...RESULT.accounts.A,
    ...RESULT.accounts.B.within7d,
    ...RESULT.accounts.B.from7dTo30d,
    ...RESULT.accounts.C,
  ];
  assert.equal(rows.length, RESULT.counts.A.total + RESULT.counts.B.total + RESULT.counts.C.kept);
  for (const r of rows) {
    assert.match(r.address, /^0x[0-9a-f]{40}$/);
    assert.match(r.health, /^\d+\.\d{18}$/);
    assert.match(r.totalDebtUsd, /^\d+\.\d{8}$/);
    assert.ok(BigInt(r.totalDebtUsd.replace('.', '')) > 0n, `${r.address} must carry real debt`);
    assert.match(r.hourlyHealthChange, /^-?\d+\.\d{18}$/, `${r.address} hourly change missing`);
    assert.ok(r.etaHours !== null && /^\d+\.\d{6}$/.test(r.etaHours), `${r.address} ETA hours missing`);
    assert.ok(typeof r.etaTimeIso === 'string' && typeof r.etaTimePt === 'string', `${r.address} ETA time missing`);
    assert.equal(r.block, RESULT.inputs.scan.currentBlock.number);
    assert.ok(r.host && r.host.startsWith('https://'), `${r.address} host missing`);
    assert.ok(typeof r.readAtPt === 'string' && r.readAtPt.includes('PST'), `${r.address} PT read time missing`);
    assert.equal(Object.keys(r.indicators).length, 11);
    const unknownNames = Object.keys(r.unknownIndicators).sort();
    for (const [name, ind] of Object.entries(r.indicators as Record<string, { value: number | null; reason: string; weight: number }>)) {
      if (ind.value === null) {
        assert.ok(unknownNames.includes(name), `${r.address} ${name} null value not in unknownIndicators`);
        assert.ok(ind.reason && ind.reason.length > 0, `${r.address} ${name} UNKNOWN has no reason`);
        assert.equal(r.unknownIndicators[name], ind.reason);
      } else {
        assert.equal(ind.value >= 0 && ind.value <= 1, true, `${r.address} ${name} out of range`);
      }
    }
  }
});

test('score equals the weighted mean of the known indicators', () => {
  const rows = [...RESULT.accounts.A, ...RESULT.accounts.B.within7d, ...RESULT.accounts.B.from7dTo30d, ...RESULT.accounts.C];
  for (const r of rows) {
    let knownWeight = 0;
    let weighted = 0;
    for (const [name, weight] of Object.entries(WEIGHTS)) {
      const ind = r.indicators[name];
      assert.equal(ind.weight, weight);
      if (ind.value !== null) {
        knownWeight += weight;
        weighted += weight * ind.value;
      }
    }
    assert.equal(r.knownWeight, knownWeight);
    if (knownWeight === 0) {
      assert.equal(r.score, null);
    } else {
      const expected = Math.round((100 * weighted) / knownWeight * 10) / 10;
      assert.ok(Math.abs(r.score - expected) <= 0.11, `${r.address} score ${r.score} vs ${expected}`);
    }
  }
});

test('bucket rules hold for the kept rows and C is the top 100 by score', () => {
  const c = RESULT.counts;
  assert.equal(RESULT.accounts.A.length, c.A.total);
  assert.equal(RESULT.accounts.B.within7d.length, c.B.within7d);
  assert.equal(RESULT.accounts.B.from7dTo30d.length, c.B.from7dTo30d);
  assert.equal(RESULT.accounts.C.length, 100);
  for (const r of RESULT.accounts.A) {
    assert.ok(Number(r.health) < 1, `${r.address} A health must be below 1.00`);
  }
  for (const r of [...RESULT.accounts.B.within7d, ...RESULT.accounts.B.from7dTo30d]) {
    assert.ok(Number(r.health) >= 1, `${r.address} B health must be at least 1.00`);
    assert.ok(Number(r.etaHours) > 0 && Number(r.etaHours) <= 720, `${r.address} B ETA out of range`);
  }
  for (const r of RESULT.accounts.B.within7d) assert.ok(Number(r.etaHours) <= 168);
  for (const r of RESULT.accounts.B.from7dTo30d) assert.ok(Number(r.etaHours) > 168);
  for (let i = 0; i < RESULT.accounts.C.length; i += 1) {
    const r = RESULT.accounts.C[i];
    assert.ok(Number(r.health) >= 1, `${r.address} C health must be at least 1.00`);
    assert.ok(Number(r.etaHours) > 720, `${r.address} C ETA must exceed 720 hours`);
    assert.ok(Number(r.hourlyHealthChange) < 0, `${r.address} C health must be falling`);
    if (i > 0) assert.ok(RESULT.accounts.C[i - 1].score >= r.score, 'C must be sorted by descending score');
  }
});

test('zero-collateral accounts keep their debt and mark unreadable indicators UNKNOWN', () => {
  const zero = RESULT.accounts.A.filter((r: { noCollateral?: boolean }) => r.noCollateral === true);
  assert.equal(zero.length, 2);
  for (const r of zero) {
    assert.equal(r.totalCollateralUsd, '0.00000000');
    assert.equal(r.chosenCollateral, null);
    for (const name of ['swap', 'bonus', 'oracle', 'mech', 'debtcoll', 'conc', 'comp', 'cost']) {
      assert.equal(r.indicators[name].value, null, `${name} must be UNKNOWN without collateral`);
      assert.ok(r.unknownIndicators[name]);
    }
    assert.ok(Number(r.totalDebtUsd) > 0);
  }
});
