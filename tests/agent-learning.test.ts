// PURPOSE: Test file that checks agent learning.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addIdea,
  bestIdeas,
  droppedIdeas,
  markIdea,
  newLog,
} from '../src/agent-learning.js';
import { rankStrategies, safeStrategies, toIdea } from '../src/strategy-lab.js';

test('learning log keeps the best kept ideas first', () => {
  let log = newLog();
  log = addIdea(log, {
    id: 'a',
    title: 'A',
    reason: 'test',
    status: 'new',
    valueUsd: 0,
    triedAt: null,
  });
  log = markIdea(log, 'a', 'kept', 5, '2026-12-23T10:00:00Z');
  log = addIdea(log, {
    id: 'b',
    title: 'B',
    reason: 'test',
    status: 'new',
    valueUsd: 0,
    triedAt: null,
  });
  log = markIdea(log, 'b', 'kept', 10, '2026-12-23T10:01:00Z');
  assert.deepEqual(bestIdeas(log, 1).map((idea) => idea.id), ['b']);
  assert.equal(droppedIdeas(log).length, 0);
});

test('strategy lab ranks safe high-value strategies first', () => {
  const ranked = rankStrategies([
    { id: 'x', name: 'X', estimatedValueUsd: 1, risk: 'low', requiresApproval: true },
    { id: 'y', name: 'Y', estimatedValueUsd: 2, risk: 'low', requiresApproval: false },
  ]);
  assert.equal(ranked[0]!.id, 'y');
  assert.deepEqual(safeStrategies(ranked).map((s) => s.id), ['y']);
  assert.equal(toIdea(ranked[0]!).status, 'new');
});
