// PURPOSE: Test file that checks arbitrum completeness.test for aave-keeper-base.
/**
 * Arbitrum One contract-layer completeness guard: config, five enabled
 * providers, candidate venue fields held for Chenzo, and the prepare-only
 * deploy plan. Read-only; no RPC and no key.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  constructorArgs,
  formatPlan,
  planRefusals,
  readArtifact,
  type Artifact,
} from '../scripts/deploy-universal.js';
import { CONFIG_DIR, type ChainConfig } from '../scripts/chains-config-check.js';
import { readSpec } from '../src/spec.js';

const { spec } = readSpec('.');
const raw = readFileSync(`${CONFIG_DIR}/arbitrum.json`, 'utf8');
const cfg = JSON.parse(raw) as ChainConfig;

function realArtifact(): Artifact {
  const artifact = readArtifact('.');
  assert.ok(artifact, 'the artifact is missing; run npm run compile:contract');
  return artifact;
}

describe('Arbitrum One contract completeness', () => {
  it('keeps the five read providers and marks the two candidate fields for Chenzo', () => {
    assert.equal(cfg.chainId, 42161);
    assert.equal(cfg.name, 'arbitrum');
    assert.deepEqual(cfg.configureUniversal.providers, [1, 2, 4, 12, 13]);
    assert.deepEqual(cfg.configureUniversal.candidateFields, ['morpho', 'poolManager']);
    const enabled = cfg.configureUniversal.providerEvidence.filter((row) => row.enabled);
    assert.deepEqual(enabled.map((row) => row.id), [1, 2, 4, 12, 13]);
    for (const row of enabled) {
      assert.ok(typeof row.address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(row.address), `provider ${row.id} address`);
      assert.ok(typeof row.codeBytes === 'number' && row.codeBytes > 0, `provider ${row.id} code size`);
      assert.ok(typeof row.source === 'string' && row.source.includes('arb1.arbitrum.io'), `provider ${row.id} read source`);
    }
    const disabled14 = cfg.configureUniversal.providerEvidence.find((row) => row.id === 14);
    assert.equal(disabled14?.enabled, false);
    assert.equal((cfg.configureUniversal.morpho.address ?? '').length, 42);
    assert.equal((cfg.configureUniversal.poolManager.address ?? '').length, 42);
    assert.equal(cfg.constructor.minProfitBps, 1, 'live Arbitrum minProfitBps is 1 bps');
  });

  it('refuses the deploy plan without --accept-candidates and prints all five providers when accepted', () => {
    const artifact = realArtifact();
    const refused = planRefusals('arbitrum.json', cfg, artifact, spec);
    assert.equal(refused.length, 1);
    assert.match(refused[0] ?? '', /morpho, poolManager are candidates/);
    assert.equal(planRefusals('arbitrum.json', cfg, artifact, spec, { acceptCandidates: true }).length, 0);

    const args = constructorArgs(cfg);
    assert.equal(args[3], cfg.constructor.pool.address);
    assert.equal(args[6], 1n);
    const plan = formatPlan(cfg, spec, artifact);
    assert.match(plan, /Chain: arbitrum \(chain 42161\)/);
    assert.match(plan, /providers\s+\[1, 2, 4, 12, 13\]/);
    assert.match(plan, /morpho\s+0x6c247b1F6182318877311737BaC0844bAa518F5e\s+\[CANDIDATE/);
    assert.match(plan, /poolManager\s+0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32\s+\[CANDIDATE/);
    assert.match(plan, /minProfitBps\s+1\b/);
  });

  it('pins the Arbitrum same-transaction repayment proof test in the forge suite', () => {
    const source = readFileSync('contracts/test/UniversalLiquidation.t.sol', 'utf8');
    const start = source.indexOf('function testArbitrumProviderSetConfiguresAndAaveRepaysSameTx()');
    assert.ok(start > 0, 'Arbitrum provider-set same-transaction proof test is missing');
    const body = source.slice(start, start + 2600);
    assert.match(body, /ids\[0\] = 1;/);
    assert.match(body, /ids\[4\] = 13;/);
    assert.match(body, /providerEnabled\(14\)/);
    assert.match(body, /covered debt plus premium to the Pool/);
  });
});
