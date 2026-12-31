// PURPOSE: Test file that checks timeline.test for aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { plan, phaseOrder } from '../src/activation.js';
import { STAGE_ORDER } from '../src/competition.js';
import { SEND_PATH, checkTimeline, projectTimeline } from '../src/timeline.js';

test('the plan as written does not fire out of order', () => {
  const verdict = checkTimeline();
  assert.deepEqual(verdict.violations, []);
  assert.equal(verdict.ok, true);
});

test('every requirement is satisfied by an earlier step', () => {
  const steps = plan();
  const index = new Map(steps.map((step, position) => [step.id, position]));
  for (const step of steps) {
    for (const requirement of step.requires) {
      const at = index.get(requirement);
      assert.notEqual(at, undefined, `${step.id} requires unknown ${requirement}`);
      assert.ok((at ?? 0) < (index.get(step.id) ?? 0), `${step.id} requires ${requirement} after itself`);
    }
  }
});

test('phases appear once each, in the declared order', () => {
  const seen = plan().map((step) => step.phase);
  const collapsed = seen.filter((phase, position) => position === 0 || seen[position - 1] !== phase);
  assert.deepEqual(collapsed, [...phaseOrder()]);
});

test('the project clock equals the sum of its steps and ends where it says', () => {
  const verdict = checkTimeline();
  const steps = plan();
  assert.equal(verdict.totalMinutes, steps.reduce((sum, step) => sum + step.estimateMin, 0));
  const phases = projectTimeline();
  assert.equal(phases.at(-1)?.cumulativeMin, verdict.totalMinutes);
  let running = 0;
  for (const phase of phases) {
    running += phase.minutes;
    assert.equal(phase.cumulativeMin, running);
  }
});

test('the burn-in dominates the wall clock, which is why the ramp is not an engineering problem', () => {
  const verdict = checkTimeline();
  assert.equal(verdict.burnInMinutes, 1_440 + 10_080);
  assert.ok(verdict.burnInMinutes > verdict.humanMinutes + verdict.machineMinutes);
});

test('the send path covers every budgeted stage once, in order', () => {
  assert.deepEqual(
    SEND_PATH.map((entry) => entry.stage),
    [...STAGE_ORDER],
  );
  for (const stage of SEND_PATH) {
    assert.ok(stage.owner.startsWith('src/'), `${stage.stage} names an owner module`);
    assert.ok(stage.proof.length > 10, `${stage.stage} says what proves it`);
  }
});

test('the budget total is the sum of the stages it prints', () => {
  const total = SEND_PATH.reduce((sum, stage) => sum + stage.targetMs, 0);
  assert.equal(total, 805);
});
