// PURPOSE: Test file that checks activation state.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  clearStep,
  completedIds,
  emptyState,
  loadActivation,
  recordNotice,
  recordStep,
  saveActivation,
} from '../src/activation-state.js';
import { idleNotice, type Notice } from '../src/notices.js';

const AT = new Date('2026-12-05T10:00:00.000Z');

function withDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'activation-state-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a missing file is a fresh ramp, not an error', () => {
  withDir((dir) => {
    const state = loadActivation(join(dir, 'does-not-exist.json'));
    assert.equal(state.version, 1);
    assert.deepEqual(state.steps, []);
    assert.deepEqual(state.notices, []);
    assert.equal(state.note, 'not started');
  });
});

test('state round-trips through an atomic write, creating the directory', () => {
  withDir((dir) => {
    const file = join(dir, 'nested', 'activation.json');
    const state = recordStep(emptyState(AT), { id: 'gates', status: 'done', detail: 'green', at: AT.toISOString(), attempts: 1 }, AT);
    saveActivation(state, file);
    const loaded = loadActivation(file);
    assert.equal(loaded.steps.length, 1);
    assert.equal(loaded.steps[0]?.id, 'gates');
    assert.equal(loaded.note, 'gates done');
    assert.match(readFileSync(file, 'utf8'), /\n$/);
  });
});

test('a step is replaced, not duplicated, and the latest attempt wins', () => {
  const first = recordStep(emptyState(AT), { id: 'fund', status: 'failed', detail: 'short', at: AT.toISOString(), attempts: 1 }, AT);
  const second = recordStep(first, { id: 'fund', status: 'done', detail: 'funded', at: AT.toISOString(), attempts: 2 }, AT);
  assert.equal(second.steps.length, 1);
  assert.equal(second.steps[0]?.status, 'done');
  assert.deepEqual(completedIds(second), ['fund']);
  assert.deepEqual(completedIds(clearStep(second, 'fund')), []);
});

test('notices are capped so the state file cannot grow without a bound', () => {
  const notice = idleNotice({ at: AT, passes: 1, scanned: 1, candidates: 0, since: AT });
  let state = emptyState(AT);
  for (let index = 0; index < 250; index += 1) state = recordNotice(state, { ...notice, at: new Date(AT.getTime() + index).toISOString() }, AT);
  assert.equal(state.notices.length, 200);
  assert.equal(state.note, 'notice idle');
});

test('a damaged state file refuses to load instead of guessing', () => {
  withDir((dir) => {
    const file = join(dir, 'activation.json');
    writeFileSync(file, '{"steps": [', 'utf8');
    assert.throws(() => loadActivation(file), /not valid JSON/);
    writeFileSync(file, JSON.stringify({ steps: [{ id: 'gates', status: 'maybe' }], notices: [] }), 'utf8');
    assert.throws(() => loadActivation(file), /incomplete/);
    writeFileSync(file, JSON.stringify({ steps: [], notices: [{ key: '' }] }), 'utf8');
    assert.throws(() => loadActivation(file), /incomplete/);
    writeFileSync(file, JSON.stringify({ steps: 'none', notices: [] }), 'utf8');
    assert.throws(() => loadActivation(file), /no steps\/notices arrays/);
  });
});

test('an unknown notice key is still recorded, because throttling needs history', () => {
  const notice: Notice = idleNotice({ at: AT, passes: 3, scanned: 12, candidates: 0, since: AT });
  const state = recordNotice(emptyState(AT), notice, AT);
  assert.deepEqual(state.notices, [{ key: 'idle', at: AT.toISOString() }]);
});
