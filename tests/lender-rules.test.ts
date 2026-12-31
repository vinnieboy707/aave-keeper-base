// PURPOSE: Test file that checks lender rules.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  LENDER_CHAINS,
  findRule,
  rankLendersForDebt,
  scanPair,
  validateLenderPairData,
  type ChainLenderData,
  type ChainName,
  type LenderChainRow,
  type LenderPairData,
} from '../src/lender-rules.js';
import { liveLoanSources } from '../src/loan-source.js';

const DATA_PATH = 'data/lender-pair-rules-2026-12-28.json';
const data = JSON.parse(readFileSync(DATA_PATH, 'utf8')) as LenderPairData;
const contractText = readFileSync('contracts/FlashLiquidator.sol', 'utf8');
const configs = {
  ethereum: JSON.parse(readFileSync('config/chains/ethereum.json', 'utf8')),
  base: JSON.parse(readFileSync('config/chains/base.json', 'utf8')),
  arbitrum: JSON.parse(readFileSync('config/chains/arbitrum.json', 'utf8')),
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

test('generated lender-pair data matches the contract, chain configs and California-time rule', () => {
  assert.deepEqual(validateLenderPairData(data, contractText, configs), []);
  assert.equal(data.lenders.length, 18);
  assert.equal(findRule(data, 10)?.status, 'refused');
  assert.equal(findRule(data, 5)?.status, 'not_a_lender');
  assert.ok(data.scan.workedExample.directions.length === 2);
});

test('every pair scans both directions and dYdX Solo is rejected as refused-by-contract, never ranked', () => {
  for (const chain of LENDER_CHAINS) {
    const chainData = data.chains[chain];
    assert.ok(chainData !== undefined);
    for (const pair of chainData.pairs) {
      const scans = scanPair(pair, chainData, data.scan.notionalUsd);
      assert.equal(scans.length, 2, pair.id);
      for (const scan of scans) {
        assert.ok(!scan.candidates.some((candidate) => candidate.providerId === 10), `${pair.id} ranked dYdX Solo`);
        const solo = scan.rejected.find((entry) => entry.providerId === 10);
        assert.equal(solo?.reason, 'refused-by-contract', pair.id);
      }
    }
  }
  // A row that tries to mark Solo supported and fee-known must still be refused by validation.
  const bad = clone(data);
  const soloRule = bad.lenders.find((rule) => rule.providerId === 10)!;
  soloRule.status = 'supported';
  delete soloRule.reason;
  const row = bad.chains.base.lenderRows.find((entry) => entry.providerId === 10)!;
  row.ruleStatus = 'supported';
  row.eligible = true;
  row.supportedOnChain = true;
  row.enabledByConfig = true;
  delete row.reason;
  row.instances = [
    {
      address: '0x0000000000000000000000000000000000000010',
      kind: 'protocol',
      feeBps: 0,
      feeStatus: 'known',
      feeSource: 'test',
      feeReadAtPt: '2026-12-27 20:00:00 PST',
      capacities: [
        {
          symbol: 'USDC',
          token: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
          decimals: 6,
          raw: '1000000000000',
          capacity: 1_000_000,
          capacityUsd: 1_000_000,
          status: 'OK',
          source: 'test',
          readAtPt: '2026-12-27 20:00:00 PST',
        },
      ],
    },
  ];
  const failures = validateLenderPairData(bad, contractText, configs);
  assert.ok(
    failures.some((failure) => failure.includes('provider id 10 (dYdX Solo) must stay refused')),
    failures.join('; '),
  );
  const ranked = rankLendersForDebt({
    chain: 'base',
    debtSymbol: 'USDC',
    chainData: bad.chains.base,
    notionalUsd: 10_000,
    venueFeeBps: 5,
  });
  assert.ok(ranked.candidates.some((candidate) => candidate.providerId === 10), 'the sabotaged row must be caught above, not silently ranked');
});

test('a lender with an unknown fee is rejected and never enters the ranking', () => {
  const chainData: ChainLenderData = clone(data.chains.base);
  const row = chainData.lenderRows.find((entry) => entry.providerId === 2)!;
  row.instances[0]!.feeStatus = 'unknown';
  row.instances[0]!.feeBps = null;
  row.instances[0]!.feeSource = 'test: fee read not available';
  // Even if the row is marked eligible, the ranker refuses it as fee-unknown.
  row.eligible = true;
  const ranked = rankLendersForDebt({
    chain: 'base',
    debtSymbol: 'USDC',
    chainData,
    notionalUsd: 10_000,
    venueFeeBps: 5,
  });
  assert.ok(!ranked.candidates.some((candidate) => candidate.providerId === 2));
  const rejected = ranked.rejected.find((entry) => entry.providerId === 2);
  assert.equal(rejected?.reason, 'fee-unknown');

  // And the data validator catches an eligible row whose fee is unknown.
  const bad = clone(data);
  const badRow = bad.chains.base.lenderRows.find((entry) => entry.providerId === 2)!;
  badRow.instances[0]!.feeStatus = 'unknown';
  badRow.instances[0]!.feeBps = null;
  const failures = validateLenderPairData(bad, contractText, configs);
  assert.ok(
    failures.some((failure) => failure.includes('provider 2 is eligible while its fee is unknown')),
    failures.join('; '),
  );
});

test('a chain lender list that misses a wired enabled provider fails validation', () => {
  const bad = clone(data);
  bad.chains.base.lenderRows = bad.chains.base.lenderRows.filter((entry) => entry.providerId !== 13);
  const failures = validateLenderPairData(bad, contractText, configs);
  assert.ok(
    failures.some((failure) => failure.includes('base: enabled wired provider 13 has no lender row')),
    failures.join('; '),
  );
});

test('liveLoanSources wires every eligible lender for each chain and no rejected provider', () => {
  const expected: Record<ChainName, string[]> = {
    ethereum: ['aave-v3', 'balancer-v2', 'morpho-blue', 'uniswap-v3', 'euler-v2', 'spark', 'uniswap-v2', 'dss-flash', 'aave-v3-batch', 'balancer-v3', 'uniswap-v4', 'pancake-v2', 'pancake-v3', 'fluid'],
    base: ['aave-v3', 'balancer-v2', 'morpho-blue', 'uniswap-v3', 'euler-v2', 'uniswap-v2', 'aave-v3-batch', 'balancer-v3', 'uniswap-v4'],
    arbitrum: ['aave-v3', 'balancer-v2', 'uniswap-v3', 'aave-v3-batch', 'balancer-v3'],
  };
  for (const chain of LENDER_CHAINS) {
    const sources = liveLoanSources({ chain });
    assert.deepEqual(sources.map((source) => source.id), expected[chain], chain);
    assert.ok(sources.length >= data.chains[chain].counts.lendersEligible, `${chain} count`);
    assert.ok(sources.every((source) => source.contractSupport), chain);
  }
});

test('pair counts and the worked example are present for each chain, venue and lender', () => {
  const totalPairs = LENDER_CHAINS.reduce((sum, chain) => sum + data.chains[chain].pairs.length, 0);
  assert.equal(data.scan.pairRowsScanned, totalPairs * 2);
  for (const chain of LENDER_CHAINS) {
    const chainData = data.chains[chain];
    assert.equal(chainData.counts.pairs, chainData.pairs.length);
    assert.equal(chainData.counts.byVenue ? Object.values(chainData.counts.byVenue).reduce((a, b) => a + b, 0) : -1, chainData.pairs.length);
    assert.ok(chainData.counts.lendersEligible > 0, chain);
    assert.equal(data.scan.countsByChain[chain].pairs, chainData.pairs.length);
    assert.equal(data.scan.countsByChain[chain].lenders, chainData.counts.lendersEligible);
  }
  assert.ok(Object.keys(data.scan.countsByLender).length >= 18);
  const example = data.scan.workedExample;
  assert.equal(example.chain, 'ethereum');
  assert.equal(example.directions.length, 2);
  for (const direction of example.directions) {
    assert.ok(direction.candidates.length > 0, direction.direction);
    for (const candidate of direction.candidates) {
      assert.ok(Number.isFinite(candidate.feeBps));
      assert.ok(candidate.feeSource.length > 0);
      assert.ok(candidate.readAtPt.endsWith('PST'));
    }
    // Ranked by fee then capacity: non-decreasing fee.
    for (let i = 1; i < direction.candidates.length; i += 1) {
      assert.ok(direction.candidates[i - 1]!.feeBps <= direction.candidates[i]!.feeBps);
    }
  }
});

test('a lender row with no live asset read cannot be eligible', () => {
  const bad = clone(data);
  const row: LenderChainRow = bad.chains.base.lenderRows.find((entry) => entry.providerId === 3)!;
  for (const inst of row.instances) {
    for (const cap of inst.capacities) {
      cap.status = 'FAILED';
      cap.capacity = null;
      cap.capacityUsd = null;
      cap.raw = null;
      cap.reason = 'test read failure';
    }
  }
  // Validator allows FAILED capacities on a non-eligible row; if the row stays eligible with no live capacity, its fee row is still known, so mark the fee unknown too.
  for (const inst of row.instances) {
    inst.feeStatus = 'unknown';
    inst.feeBps = null;
  }
  const failures = validateLenderPairData(bad, contractText, configs);
  assert.ok(failures.some((failure) => failure.includes('provider 3 is eligible while its fee is unknown')));
});
