// PURPOSE: Test file that checks arb backlog gaps.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  BACKLOG_GAP_FLAGS,
  BACKLOG_GROUPS,
  BACKLOG_SUMMARY,
  OBSERVED_CONFIRMED_VENUES,
  OBSERVED_FAILED_FACTORIES,
  OBSERVED_WINNER_SAMPLES,
  SCANNER_COVERAGE,
  classifyBacklogTrade,
  scannerCanSeeTrade,
  validateBacklogGaps,
  type ObservedTrade,
} from '../src/arb-backlog-gaps.js';

const ROOT = process.cwd();

describe('arb backlog gaps: winning trades, scanner coverage and rules', () => {
  it('maps the current scanner to three chains, WETH/USDC, Uniswap V3 500/3000 and two pools', () => {
    assert.deepEqual([...SCANNER_COVERAGE.chains], ['ethereum', 'base', 'arbitrum']);
    assert.deepEqual([...SCANNER_COVERAGE.pairs], ['WETH/USDC']);
    assert.deepEqual([...SCANNER_COVERAGE.venues], ['Uniswap V3']);
    assert.deepEqual([...SCANNER_COVERAGE.feeTiers], [500, 3000]);
    assert.equal(SCANNER_COVERAGE.poolsPerTrade, 2);
  });

  it('flags the top observed winner for multi-hop, backrun, non-V3 venue, non-WETH/USDC pair, fee gap and unknown venue', () => {
    const top = OBSERVED_WINNER_SAMPLES[0]!;
    assert.equal(top.tx, '0xf96486b907ae18422131ff4b2d1ad8fc84a03077bfbe115489e5f6de6acb4302');
    const flags = classifyBacklogTrade(top);
    for (const flag of [
      'PAIR_NOT_WETH_USDC',
      'VENUE_NOT_UNISWAP_V3',
      'FEE_TIER_NOT_500_OR_3000',
      'MULTI_HOP_3_PLUS_POOLS',
      'BACKRUN_AFTER_USER_SWAP',
      'UNCONFIRMED_VENUE',
      'SCANNER_CANNOT_SEE',
    ] as const) {
      assert.ok(flags.includes(flag), `top winner must raise ${flag}`);
    }
    assert.equal(scannerCanSeeTrade(top), false);
    assert.equal(flags.length, new Set(flags).size, 'flags must not repeat');
  });

  it('flags every embedded observed winner and never calls one visible to the scanner', () => {
    for (const sample of OBSERVED_WINNER_SAMPLES) {
      const flags = classifyBacklogTrade(sample);
      assert.ok(flags.includes('SCANNER_CANNOT_SEE'), `${sample.tx} must be invisible`);
      assert.equal(scannerCanSeeTrade(sample), false);
    }
  });

  it('separates a plain two-pool non-V3 trade from a backrun and from a three-pool route', () => {
    const twoPool = OBSERVED_WINNER_SAMPLES.find((row) => row.tx.startsWith('0x8127'));
    assert.ok(twoPool);
    assert.deepEqual(classifyBacklogTrade(twoPool), [
      'PAIR_NOT_WETH_USDC',
      'VENUE_NOT_UNISWAP_V3',
      'UNCONFIRMED_VENUE',
      'SCANNER_CANNOT_SEE',
    ]);
    const noTriggerMulti = OBSERVED_WINNER_SAMPLES.find((row) => row.tx.startsWith('0x504c'));
    assert.ok(noTriggerMulti);
    const flags = classifyBacklogTrade(noTriggerMulti);
    assert.ok(flags.includes('MULTI_HOP_3_PLUS_POOLS'));
    assert.ok(!flags.includes('BACKRUN_AFTER_USER_SWAP'));
    const backrun = OBSERVED_WINNER_SAMPLES.find((row) => row.tx.startsWith('0x423a'));
    assert.ok(backrun);
    assert.ok(classifyBacklogTrade(backrun).includes('BACKRUN_AFTER_USER_SWAP'));
  });

  it('lets the scanner see a synthetic covered two-pool WETH/USDC Uniswap V3 500/3000 trade', () => {
    const covered: ObservedTrade = {
      chain: 'ethereum',
      block: 26734000,
      tx: '0x' + '1'.repeat(64),
      winner: '0x' + '2'.repeat(40),
      profitUsd: 1.5,
      sizeUsd: 100,
      poolCount: 2,
      venues: ['Uniswap V3'],
      pairs: ['WETH/USDC'],
      feeTiers: [500, 3000],
      trigger: 'none',
      group: 'two-pool',
    };
    assert.deepEqual(classifyBacklogTrade(covered), []);
    assert.equal(scannerCanSeeTrade(covered), true);
    const sandwich: ObservedTrade = { ...covered, trigger: 'sandwich' };
    assert.deepEqual(classifyBacklogTrade(sandwich), ['SANDWICH', 'SCANNER_CANNOT_SEE']);
    const solana: ObservedTrade = { ...covered, chain: 'solana' };
    assert.deepEqual(classifyBacklogTrade(solana), ['OUTSIDE_SCANNER_CHAIN', 'SCANNER_CANNOT_SEE']);
    const feeGap: ObservedTrade = { ...covered, feeTiers: [500, 10000] };
    assert.deepEqual(classifyBacklogTrade(feeGap), ['FEE_TIER_NOT_500_OR_3000', 'SCANNER_CANNOT_SEE']);
  });

  it('keeps the evidence counts, group split and canonical flags', () => {
    assert.deepEqual(validateBacklogGaps(), []);
    assert.equal(BACKLOG_SUMMARY.n, 35);
    assert.equal(BACKLOG_SUMMARY.scannerSees, 0);
    assert.equal(BACKLOG_SUMMARY.nonWethUsdcPair, 34);
    assert.equal(BACKLOG_SUMMARY.nonUniswapV3, 29);
    assert.equal(BACKLOG_SUMMARY.non500or3000Fee, 19);
    assert.equal(BACKLOG_SUMMARY.multiHop3Plus, 20);
    assert.equal(BACKLOG_SUMMARY.unknownVenue, 15);
    assert.equal(BACKLOG_SUMMARY.backrun, 31);
    assert.equal(BACKLOG_GROUPS.backrun.count, 31);
    assert.equal(BACKLOG_GROUPS.backrun.twoPool, 13);
    assert.equal(BACKLOG_GROUPS.backrun.multiHop, 18);
    assert.equal(BACKLOG_GROUPS['two-pool'].count, 2);
    assert.equal(BACKLOG_GROUPS['multi-hop (3+ pools)'].count, 2);
    assert.equal(BACKLOG_GAP_FLAGS.length, 9);
    assert.ok(BACKLOG_GAP_FLAGS.includes('BACKRUN_AFTER_USER_SWAP'));
    assert.ok(BACKLOG_GAP_FLAGS.includes('UNCONFIRMED_VENUE'));
  });

  it('lists only confirmed factories and logs seven unconfirmed factories as FAILED', () => {
    const provenance = JSON.parse(readFileSync(join(ROOT, 'data/address-provenance.json'), 'utf8')) as {
      addresses: Record<string, unknown>;
    };
    for (const venue of OBSERVED_CONFIRMED_VENUES) {
      assert.ok(provenance.addresses[venue.factory], `${venue.venue} factory must be in address provenance`);
    }
    assert.deepEqual(OBSERVED_CONFIRMED_VENUES.map((row) => row.venue), ['Uniswap V3', 'Uniswap V2', 'SushiSwap V2']);
    assert.equal(OBSERVED_FAILED_FACTORIES.length, 7);
    const confirmedFactories = new Set(OBSERVED_CONFIRMED_VENUES.map((venue) => venue.factory));
    for (const factory of OBSERVED_FAILED_FACTORIES) {
      assert.equal(confirmedFactories.has(factory as never), false, `unconfirmed factory ${factory} must not be called confirmed`);
      const row = provenance.addresses[factory] as [number, string, number, string] | undefined;
      assert.ok(row, `evidence address ${factory} must have a chain read`);
      assert.match(row[3], /Backlogged arbitrage evidence address/, `factory ${factory} must carry only the evidence note`);
    }
  });

  it('data file carries all 35 decoded rows, every sample tx and the same summary', () => {
    const data = JSON.parse(readFileSync(join(ROOT, 'data/arb-backlog-winners-2026-12-29.json'), 'utf8')) as {
      schema: string;
      summary: typeof BACKLOG_SUMMARY;
      groups: typeof BACKLOG_GROUPS;
      rows: { tx: string; poolDetails: unknown[]; profitNetUsd: number }[];
    };
    assert.equal(data.schema, 'arb-backlog-winners/1');
    assert.equal(data.rows.length, 35);
    assert.deepEqual(data.summary, BACKLOG_SUMMARY);
    assert.deepEqual(data.groups, BACKLOG_GROUPS);
    const hashes = new Set(data.rows.map((row) => row.tx));
    for (const sample of OBSERVED_WINNER_SAMPLES) assert.ok(hashes.has(sample.tx), `data missing sample ${sample.tx}`);
    for (const row of data.rows) {
      assert.ok(row.poolDetails.length > 0, `${row.tx} must list its pools`);
      assert.ok(row.profitNetUsd > 0, `${row.tx} must be a winner`);
    }
  });
});
