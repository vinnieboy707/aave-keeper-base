// PURPOSE: Test file that checks outcome logs.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMoneyRow,
  buildProfitReport,
  buildSuccessRow,
  pacificTime,
  profitReportDue,
  profitReportEvery100,
  usdMicros,
  writeMoney,
  writeSuccess,
  type OutcomeFetch,
} from '../src/outcome-logs.js';

const AT = '2026-12-21T12:00:00Z';
const TX = `0x${'a'.repeat(64)}`;

describe('success log', () => {
  it('builds a row with what, proof, source and Pacific time', () => {
    const row = buildSuccessRow({ kind: 'passed_check', what: 'npm test passed', proof: 'exit 0', source: 'npm run verify', readAt: AT });
    assert.equal(row.kind, 'passed_check');
    assert.equal(row.what, 'npm test passed');
    assert.equal(row.proof, 'exit 0');
    assert.equal(row.source, 'npm run verify');
    assert.match(String(row.read_at_pt), /^2026-12-21 04:00:00 PST$/);
    assert.equal(pacificTime('2026-12-21T20:00:00Z'), '2026-12-21 12:00:00 PST');
  });

  it('parses USD amounts into integer micro-dollars and refuses more than six places', () => {
    assert.equal(usdMicros('1.25'), 1_250_000n);
    assert.equal(usdMicros('-0.000001'), -1n);
    assert.throws(() => usdMicros('1.1234567', 'netUsd'), /netUsd must be a decimal/);
  });

  it('refuses empty proof, empty source and secret-like detail keys', () => {
    assert.throws(() => buildSuccessRow({ kind: 'deploy', what: 'x', proof: '', source: 's', readAt: AT }), /proof/);
    assert.throws(() => buildSuccessRow({ kind: 'deploy', what: 'x', proof: 'p', source: ' ', readAt: AT }), /source/);
    assert.throws(() => buildSuccessRow({ kind: 'deploy', what: 'x', proof: 'p', source: 's', readAt: AT, detail: { private_key: 'x' } }), /secret/);
  });

  it('posts a success row and reports a failed write as FAILED', async () => {
    let seen = '';
    const ok = await writeSuccess(
      { kind: 'win', what: 'liquidation', proof: 'tx', source: 'keeper', readAt: AT },
      { env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetchImpl: async (input) => { seen = input; return { status: 201, text: async () => '' }; } },
    );
    assert.equal(ok.ok, true);
    assert.match(seen, /\/rest\/v1\/success_log$/);
    const missing = await writeSuccess({ kind: 'win', what: 'x', proof: 'p', source: 's', readAt: AT }, { env: {} });
    assert.equal(missing.ok, false);
    assert.match(missing.ok ? '' : missing.reason, /^FAILED no-url/);
    const failed = await writeSuccess(
      { kind: 'win', what: 'x', proof: 'p', source: 's', readAt: AT },
      { env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetchImpl: async () => ({ status: 503, text: async () => 'down' }) },
    );
    assert.equal(failed.ok, false);
    assert.match(failed.ok ? '' : failed.reason, /FAILED success_log write http 503/);
  });
});

describe('money ledger', () => {
  const base = {
    chain: 'ethereum', route: 'weETH>WETH', lender: 'balancer-v2', sizeUsd: '1000.00',
    grossUsd: '12.50', feesUsd: '0.50', gasUsd: '0.20', netUsd: '11.80', txHash: TX,
    state: 'confirmed' as const, readAt: AT,
  };

  it('accepts exact cent arithmetic and records every field', () => {
    const row = buildMoneyRow(base);
    assert.equal(row.net_usd, '11.800000');
    assert.equal(row.size_usd, '1000.000000');
    assert.equal(row.state, 'confirmed');
    assert.equal(row.tx_hash, TX);
    assert.match(String(row.read_at_pt), /PST$/);
  });

  it('refuses a net that does not equal gross minus fees minus gas', () => {
    assert.throws(() => buildMoneyRow({ ...base, netUsd: '11.81' }), /must equal gross/);
    assert.throws(() => buildMoneyRow({ ...base, state: 'confirmed', txHash: 'expected:no-tx' }), /confirmed money row needs a real tx hash/);
  });

  it('allows an expected row before a transaction exists', () => {
    const row = buildMoneyRow({ ...base, state: 'expected', txHash: 'expected:route-1' });
    assert.equal(row.state, 'expected');
    assert.equal(row.tx_hash, 'expected:route-1');
  });

  it('posts a money row and returns FAILED on a missing key', async () => {
    let body = '';
    const ok = await writeMoney(base, {
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' },
      fetchImpl: async (_input, init) => { body = String(init.body); return { status: 201, text: async () => '' }; },
    });
    assert.equal(ok.ok, true);
    assert.match(body, /"net_usd":"11\.800000"/);
    const missing = await writeMoney(base, { env: {} });
    assert.equal(missing.ok, false);
    assert.match(missing.ok ? '' : missing.reason, /FAILED no-url/);
    const down: OutcomeFetch = async () => ({ status: 500, text: async () => 'boom' });
    const failed = await writeMoney(base, { env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetchImpl: down });
    assert.equal(failed.ok, false);
    assert.match(failed.ok ? '' : failed.reason, /FAILED money_ledger write http 500/);
  });
});

describe('profit report every 100 sent trades', () => {
  it('is due only at a positive multiple of 100', () => {
    assert.equal(profitReportDue(99), false);
    assert.equal(profitReportDue(100), true);
    assert.equal(profitReportDue(200), true);
    assert.equal(profitReportDue(0), false);
  });

  it('sums confirmed, expected, pending and failed rows and reports at 100', () => {
    const trades = Array.from({ length: 100 }, (_, i) => ({
      netUsd: i < 60 ? '1.00' : '-0.50',
      state: (i < 60 ? 'confirmed' : i < 80 ? 'expected' : i < 90 ? 'pending' : 'failed') as 'confirmed' | 'expected' | 'pending' | 'failed',
    }));
    const result = profitReportEvery100(trades, AT);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.report.sentTrades, 100);
    assert.equal(result.report.confirmed, 60);
    assert.equal(result.report.expected, 20);
    assert.equal(result.report.pending, 10);
    assert.equal(result.report.failed, 10);
    assert.equal(result.report.netUsd, '40.000000');
    const early = profitReportEvery100(trades.slice(0, 99), AT);
    assert.equal(early.ok, false);
    assert.match(early.ok ? '' : early.reason, /not due: 99 sent trades/);
  });

  it('keeps a negative total negative and never reports zero for an empty list as due', () => {
    const report = buildProfitReport([{ netUsd: '-0.25', state: 'failed' }], AT);
    assert.equal(report.netUsd, '-0.250000');
    assert.equal(report.losingTrades, 1);
    assert.equal(profitReportEvery100([], AT).ok, false);
  });
});
