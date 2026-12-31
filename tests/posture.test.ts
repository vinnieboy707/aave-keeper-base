// PURPOSE: Test file that checks posture.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluatePosture, initialState, refuseIfLower, scoreGates, SELF_REPAIR_LADDER } from '../src/posture.js';
// @ts-expect-error -- plain .mjs guard script has no type declarations
import { findSwallowedErrors } from '../scripts/check-swallowed-errors.mjs';

const AT = '2026-12-21T13:00:00-08:00';
const good = [{ id: 'typecheck', passed: true }, { id: 'policy', passed: true }, { id: 'vocab', passed: true }];

describe('posture drift monitor', () => {
  it('records the peak and only rises', () => {
    let state = initialState(AT);
    const first = evaluatePosture(state, good, AT);
    assert.equal(first.score, 3);
    assert.equal(first.state.peak, 3);
    assert.equal(first.drop, false);
    const more = evaluatePosture(first.state, [...good, { id: 'money', passed: true }], AT);
    assert.equal(more.state.peak, 4);
    assert.equal(more.drop, false);
    state = more.state;
    assert.equal(state.peak, 4);
  });

  it('a drop below peak alerts, logs the cause and climbs the repair ladder without lowering the peak', () => {
    const peakState = { ...initialState(AT), peak: 4, gates: { a: true, b: true, c: true, d: true } };
    const result = evaluatePosture(peakState, [{ id: 'a', passed: true }, { id: 'b', passed: false, detail: 'policy failed' }, { id: 'c', passed: true }], AT);
    assert.equal(result.drop, true);
    assert.equal(result.score, 2);
    assert.equal(result.state.peak, 4, 'the peak is never lowered');
    assert.equal(result.alert?.from, 4);
    assert.equal(result.alert?.to, 2);
    assert.deepEqual(result.alert?.failed, ['b']);
    assert.match(result.alert?.message ?? '', /POSTURE DROP: score 2 is below peak 4; failed gates: b/);
    assert.equal(result.state.lastDrop?.received, true);
    assert.deepEqual(result.repairLadder, [...SELF_REPAIR_LADDER]);
    assert.equal(result.repairLadder[0]?.startsWith('1. stop'), true);
  });

  it('refuses a merge or deploy that lowers the peak', () => {
    const state = { ...initialState(AT), peak: 4 };
    assert.equal(refuseIfLower(state, 4, 'deploy').refused, false);
    assert.equal(refuseIfLower(state, 5, 'merge').refused, false);
    const deploy = refuseIfLower(state, 3, 'deploy');
    assert.equal(deploy.refused, true);
    assert.match(deploy.reason ?? '', /REFUSED deploy: projected score 3 is below posture peak 4/);
    assert.match(refuseIfLower(state, 2, 'merge').reason ?? '', /REFUSED merge/);
  });
});

describe('posture score', () => {
  it('counts passing gates and lists the failed ones with their detail', () => {
    const result = scoreGates([
      { id: 'a', passed: true },
      { id: 'b', passed: false, detail: 'policy failed' },
    ]);
    assert.equal(result.score, 1);
    assert.deepEqual(result.failed.map((gate) => gate.id), ['b']);
    assert.equal(result.failed[0]?.detail, 'policy failed');
  });
});

describe('swallowed-error check', () => {
  it('fails on an empty catch and an empty .catch, and passes a reported catch', () => {
    assert.equal(findSwallowedErrors('try {} catch ' + '{}').length, 1);
    assert.equal(findSwallowedErrors('try {} catch (e) { ' + '/* nothing */ }').length, 1);
    assert.equal(findSwallowedErrors('try {} catch (e) { return undefined; }').length, 1);
    assert.equal(findSwallowedErrors('promise.cat' + 'ch(() => {})').length, 1);
    assert.equal(findSwallowedErrors('try {} catch (e) { console.error("FAILED", e); }').length, 0);
    assert.equal(findSwallowedErrors('try {} catch (e) { throw e; }').length, 0);
    assert.equal(findSwallowedErrors('// strict: nothing left to report\ntry {} cat' + 'ch {}').length, 0);
  });
});
