#!/usr/bin/env node
// PURPOSE: Operator script that runs posture for aave-keeper-base.
/**
 * Posture drift monitor. Runs every gate, computes the score, records the peak
 * in state/posture.json and refuses (exit 1) on any drop below the peak.
 * The monitor does not change the peak downward and prints the alert, the
 * cause and the self-repair ladder.
 *
 * Usage:
 *   node scripts/posture.mjs
 *   node scripts/posture.mjs --refuse-lower <projectedScore> --action merge|deploy
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const STATE = 'state/posture.json';
const AT = new Date().toISOString();
const LADDER = [
  '1. stop: refuse any merge or deploy while the score is below the peak',
  '2. inspect: read the failed gate detail and the latest audit row',
  '3. restore: fix the failed gate in a scratch copy and prove it red then green',
  '4. recheck: run npm run check:posture and confirm the score is back at the peak',
  '5. escalate: if the gate is still red, alert Chenzo with the failed gate id and detail',
];
const GATES = [
  ['typecheck', 'npm', ['run', 'typecheck']],
  ['docs', 'npm', ['run', 'check:docs']],
  ['index', 'npm', ['run', 'check:index']],
  ['policy-register', 'node', ['--import', 'tsx', '--test', 'tests/register-policy.test.ts']],
  ['vocabulary', 'node', ['--import', 'tsx', '--test', 'tests/vocabulary.test.ts']],
  ['header-claims', 'node', ['--import', 'tsx', '--test', 'tests/header-claims.test.ts']],
  ['accountability', 'node', ['--import', 'tsx', '--test', 'tests/accountability.test.ts']],
  ['outcome-logs', 'node', ['--import', 'tsx', '--test', 'tests/outcome-logs.test.ts']],
  ['ai-register', 'node', ['--import', 'tsx', '--test', 'tests/ai-register.test.ts']],
  ['proof-register', 'node', ['scripts/proof-register-check.mjs']],
  ['money-policies', 'node', ['--import', 'tsx', '--test', 'tests/money-policies.test.ts']],
  ['owner-proof', 'node', ['--import', 'tsx', '--test', 'tests/end-to-end.test.ts']],
  ['shared-ledger', 'node', ['--import', 'tsx', '--test', 'tests/shared-ledger.test.ts']],
  ['swallowed-errors', 'node', ['scripts/check-swallowed-errors.mjs']],
];

function loadState() {
  if (!existsSync(STATE)) return { peak: 0, gates: {}, updatedAt: AT };
  try {
    const state = JSON.parse(readFileSync(STATE, 'utf8'));
    if (typeof state.peak !== 'number') throw new Error('peak is not a number');
    return state;
  } catch (error) {
    console.error(`POSTURE STATE FAILED: cannot read ${STATE}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

function runGate([id, cmd, args]) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', env: process.env });
  const passed = result.status === 0;
  return { id, passed, detail: passed ? 'exit 0' : `exit ${result.status}: ${String(result.stderr || result.stdout).trim().split('\n').slice(-2).join(' | ').slice(0, 180)}` };
}

function saveState(state) {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`);
}

const args = process.argv.slice(2);
if (args.includes('--refuse-lower')) {
  const state = loadState();
  const index = args.indexOf('--refuse-lower');
  let candidate = Number(args[index + 1]);
  const actionIndex = args.indexOf('--action');
  const action = actionIndex >= 0 ? args[actionIndex + 1] : 'deploy';
  if (args.includes('--projected')) {
    candidate = GATES.map(runGate).filter((gate) => gate.passed).length;
  }
  if (!Number.isFinite(candidate)) {
    console.error('REFUSED: --refuse-lower needs a numeric projected score');
    process.exit(1);
  }
  if (candidate < state.peak) {
    console.error(`REFUSED ${action}: projected score ${candidate} is below posture peak ${state.peak}`);
    for (const step of LADDER) console.error(step);
    process.exit(1);
  }
  console.log(`posture gate: ${action} allowed at score ${candidate} (peak ${state.peak})`);
  process.exit(0);
}

const gates = GATES.map(runGate);
for (const gate of gates) console.log(`${gate.passed ? 'PASS' : 'FAIL'} ${gate.id}${gate.passed ? '' : `: ${gate.detail}`}`);
const score = gates.filter((gate) => gate.passed).length;
const previous = loadState();
const failed = gates.filter((gate) => !gate.passed).map((gate) => gate.id);
const gateMap = Object.fromEntries(gates.map((gate) => [gate.id, gate.passed]));
if (score < previous.peak) {
  const alert = { at: AT, from: previous.peak, to: score, failed, message: `POSTURE DROP: score ${score} is below peak ${previous.peak}; failed gates: ${failed.join(', ')}` };
  saveState({ ...previous, gates: gateMap, updatedAt: AT, lastDrop: { ...alert, received: true, cause: alert.message } });
  console.error(alert.message);
  for (const step of LADDER) console.error(step);
  process.exit(1);
}
saveState({ peak: score, gates: gateMap, updatedAt: AT, lastDrop: previous.lastDrop });
console.log(`posture: score ${score}, peak ${score} (previous peak ${previous.peak}), no drop`);
