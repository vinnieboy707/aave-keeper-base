// PURPOSE: Test file that checks activation.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PHASE_LABELS,
  dependents,
  dominoStrip,
  evaluate,
  formatEta,
  frozenBy,
  marker,
  plan,
  ramp,
  resumeFrom,
  stepById,
  substituteArgv,
  type StepResult,
} from '../src/activation.js';

const AT = '2026-12-05T10:00:00.000Z';

function done(id: string): StepResult {
  return { id, status: 'done', detail: 'green', at: AT, attempts: 1 };
}

function failed(id: string, detail = 'boom'): StepResult {
  return { id, status: 'failed', detail, at: AT, attempts: 1 };
}

test('the plan is a graph: unique ids, real requirements, no forward references', () => {
  const ids = plan().map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [index, step] of plan().entries()) {
    for (const requirement of step.requires) {
      const at = ids.indexOf(requirement);
      assert.ok(at >= 0, `${step.id} requires missing step ${requirement}`);
      assert.ok(at < index, `${step.id} requires ${requirement}, which comes later (a cycle or a typo)`);
    }
    assert.equal(step.argv[0], 'npm');
    assert.ok(step.proves.trim() !== '');
    assert.ok(PHASE_LABELS[step.phase] !== undefined);
  }
});

test('an untouched ramp offers the first step and blocks nothing', () => {
  const view = evaluate([]);
  assert.equal(view.done, 0);
  assert.equal(view.blocked, 0);
  assert.equal(view.percent, 0);
  assert.equal(view.current?.step.id, 'gates');
  assert.equal(view.nextCommand, 'npm run verify');
  assert.ok(view.etaMin > 0);
});

test('done steps raise the gauge and only satisfied dependents become ready', () => {
  const view = evaluate([done('gates'), done('policy'), done('config')]);
  assert.equal(view.done, 3);
  assert.equal(view.percent, (3 / plan().length) * 100);
  assert.equal(view.current?.step.id, 'preflight');
  assert.equal(view.steps.find((entry) => entry.step.id === 'fund')?.status, 'pending');
});

test('a failure freezes only its dependents; independent steps stay ready', () => {
  const view = evaluate([done('gates'), done('policy'), done('config'), done('preflight'), failed('fund', 'short 0.004 ETH')]);
  const state = new Map(view.steps.map((entry) => [entry.step.id, entry.status]));
  assert.equal(state.get('fund'), 'failed');
  for (const id of frozenBy('fund')) assert.equal(state.get(id), 'blocked', `${id} should be blocked by fund`);
  assert.equal(state.get('alerts'), 'ready');
  assert.equal(state.get('mirror'), 'ready');
  assert.equal(view.failed, 1);
  assert.equal(view.blockers[0]?.id, 'fund');
  assert.equal(view.blockers[0]?.failure, 'insufficient_gas');
  assert.equal(resumeFrom(view)?.id, 'fund');
});

test('everything that can spend is human-gated, and a server step is marked persistent', () => {
  const spending = plan().filter((step) => step.spends).map((step) => step.id);
  assert.deepEqual(spending, ['deploy', 'live']);
  for (const step of plan().filter((entry) => entry.spends)) assert.equal(step.human, true);
  assert.equal(stepById('live').persistent, true);
});

test('dependents are direct; frozenBy is transitive', () => {
  assert.deepEqual(dependents('deploy'), ['source']);
  assert.deepEqual([...frozenBy('operator')].sort(), ['burnin7', 'live'].sort());
});

test('a step placeholder is filled from the environment, and a missing or blank value is refused', () => {
  const argv = stepById('source').argv;
  const filled = substituteArgv(argv, { FLASH_LIQUIDATOR: '0x0000000000000000000000000000000000000001' });
  assert.equal(filled[filled.length - 1], '0x0000000000000000000000000000000000000001');
  // The runner spawns without a shell, so a literal would reach the command.
  assert.throws(() => substituteArgv(argv, {}), /FLASH_LIQUIDATOR is not set/);
  assert.throws(() => substituteArgv(argv, { FLASH_LIQUIDATOR: '   ' }), /FLASH_LIQUIDATOR is not set/);
  assert.deepEqual(substituteArgv(['npm', 'run', 'preflight'], {}), ['npm', 'run', 'preflight']);
});

test('the gauge, markers and ETA stay readable at the edges', () => {
  assert.match(ramp(0, 8), /^\[-{8}\]\s+0%$/);
  assert.match(ramp(50, 8), /^\[#{4}-{4}\]\s+50%$/);
  assert.match(ramp(150, 8), /^\[#{8}\]\s+100%$/);
  assert.match(ramp(Number.NaN, 8), /^\[-{8}\]\s+0%$/);
  assert.equal(marker('done'), '##');
  assert.equal(marker('failed'), 'XX');
  assert.equal(marker('ready'), '>>');
  assert.equal(marker('blocked'), '..');
  assert.match(dominoStrip(evaluate([])), />>gates/);
  assert.equal(formatEta(30), '30 min');
  assert.equal(formatEta(90), '1.5 h');
  assert.equal(formatEta(2_880), '2.0 d');
});

test('a completed plan has no current step and no next command', () => {
  const view = evaluate(plan().map((step) => done(step.id)));
  assert.equal(view.done, plan().length);
  assert.equal(view.percent, 100);
  assert.equal(view.current, undefined);
  assert.equal(view.nextCommand, undefined);
  assert.equal(view.etaMin, 0);
});
