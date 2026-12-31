// PURPOSE: Test file that checks revert taxonomy.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  REVERT_CODES,
  REVERT_POLICIES,
  actionsFor,
  classifyRevert,
  policyFor,
  type RunnerAction,
} from '../src/revert-taxonomy.js';

const ALL_ACTIONS: RunnerAction[] = ['back_off_route', 'cool_pair', 'raise_profit_bar', 'halve_size', 'switch_host', 'pause_swaps'];

test('every negative code has a rule with a real action and a gas-saving statement', () => {
  assert.ok(REVERT_CODES.length >= 20, 'taxonomy covers the runner and contract negative results');
  for (const code of REVERT_CODES) {
    const rule = policyFor(code);
    assert.equal(rule.code, code);
    assert.ok(rule.actions.length > 0, `${code} must have at least one action`);
    assert.equal(rule.savesGas, true, `${code} must save gas`);
    assert.ok(rule.reason.trim().length > 20, `${code} needs a written reason`);
    for (const entry of rule.actions) {
      assert.ok(ALL_ACTIONS.includes(entry.action), `${code} has unknown action ${entry.action}`);
      if (entry.action === 'back_off_route' || entry.action === 'cool_pair') {
        assert.ok((entry.minutes ?? 0) > 0, `${code} ${entry.action} needs minutes greater than zero`);
      }
      if (entry.action === 'raise_profit_bar') assert.ok((entry.usd ?? 0) > 0, `${code} raise_profit_bar needs a positive USD amount`);
    }
  }
});

test('the taxonomy exercises every allowed response: back off, cool pair, raise bar, halve size, switch host, pause swaps', () => {
  const seen = new Set<RunnerAction>();
  for (const code of REVERT_CODES) for (const action of actionsFor(code)) seen.add(action);
  for (const action of ALL_ACTIONS) assert.ok(seen.has(action), `no rule uses ${action}`);
});

test('UNKNOWN fee stays refused: fee_unknown backs off and never guesses a zero fee', () => {
  const rule = policyFor('fee_unknown');
  assert.deepEqual(actionsFor('fee_unknown'), ['back_off_route']);
  assert.equal(rule.cooldownMinutes, 60);
  assert.equal(rule.feeBasis?.status, 'UNKNOWN');
  assert.match(rule.reason, /never guess zero/i);
  assert.match(rule.feeBasis?.note ?? '', /no numeric bps|not numerically stated/i);
});

test('known fee and limit citations are carried where the taxonomy states them', () => {
  assert.equal(policyFor('fee_unknown').feeBasis?.sourceUrl, 'https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/');
  assert.equal(REVERT_POLICIES.net_not_positive.actions[0]?.action, 'raise_profit_bar');
  assert.equal(policyFor('not_profitable_revert').profitBarIncreaseUsd, 0.5);
  assert.equal(policyFor('dry_run_failed').sizeFactor, 0.5);
});

test('revert strings map to named rules with no immediate retry for an unknown revert', () => {
  assert.equal(classifyRevert('execution reverted: NotProfitable'), 'not_profitable_revert');
  assert.equal(classifyRevert('execution reverted: NotPending'), 'invalid_route');
  assert.equal(classifyRevert('execution reverted: BadRoute'), 'invalid_route');
  assert.equal(classifyRevert('execution reverted: RepayShortfall'), 'repay_failed');
  assert.equal(classifyRevert('contract is paused'), 'paused_contract');
  assert.equal(classifyRevert('out of gas'), 'out_of_gas');
  assert.equal(classifyRevert('deadline expired'), 'deadline_expired');
  assert.equal(classifyRevert('nonce too low'), 'provider_unavailable');
  assert.equal(classifyRevert('flash fee is unknown'), 'fee_unknown');
  assert.equal(classifyRevert('something nobody has seen before'), 'unknown_revert');
  const unknown = policyFor('unknown_revert');
  assert.ok(unknown.actions.some((entry) => entry.action === 'back_off_route' && (entry.minutes ?? 0) >= 30));
});

test('the written taxonomy page names every code and every action', () => {
  const doc = readFileSync(new URL('../docs/REVERT-TAXONOMY.md', import.meta.url), 'utf8');
  for (const code of REVERT_CODES) assert.ok(doc.includes(`\`${code}\``), `docs/REVERT-TAXONOMY.md is missing ${code}`);
  for (const action of ALL_ACTIONS) assert.ok(doc.includes(`\`${action}\``), `docs/REVERT-TAXONOMY.md is missing ${action}`);
  for (const source of ['developers.skyeco.com', 'docs.pancakeswap.finance', 'docs.fluid.instadapp.io', 'docs.equalizer.exchange']) {
    assert.ok(doc.includes(source), `fee basis must cite ${source}`);
  }
});
