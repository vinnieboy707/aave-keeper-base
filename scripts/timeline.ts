// PURPOSE: Operator script that runs timeline for aave-keeper-base.
/**
 * Prints the timeline, and checks it.
 *
 * Usage:
 *   npm run timeline                 the project clock, the contest clock, the budget
 *   npm run timeline -- --check      exit non-zero if anything would fire out of order
 *   npm run timeline -- --json       the same data, for a report or a dashboard
 */
import { budgetVerdict, contestPlan, BASE_BLOCK_MS, MAX_CHASE_ATTEMPTS, STAGE_ORDER } from '../src/competition.js';
import { loadPolicy } from '../src/policy.js';
import { requiredNetProfitUsd } from '../src/profit-floor.js';
import { formatEta } from '../src/activation.js';
import { checkTimeline, projectTimeline, SEND_PATH } from '../src/timeline.js';

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const check = argv.includes('--check');

function numberFlag(name: string, fallback: number): number {
  const found = argv.find((arg) => arg.startsWith(`--${name}=`));
  if (found === undefined) return fallback;
  const parsed = Number(found.slice(name.length + 3));
  return Number.isFinite(parsed) ? parsed : fallback;
}

const policy = loadPolicy();
const floorAtZeroGas = requiredNetProfitUsd(0, policy.minProfitOverGasUsd);
const ladder = contestPlan(policy, {
  armed: true,
  netUsd: floorAtZeroGas * 2,
  gasCostUsd: 0,
  minProfitOverGasUsd: policy.minProfitOverGasUsd,
  raceLosses: 0,
  chaseAttempts: 0,
});
const pollMs = numberFlag('poll', 100);
const armTtlMs = numberFlag('arm', 1_200);

const phases = projectTimeline();
const verdict = checkTimeline();
const budget = budgetVerdict({ pollMs, armTtlMs });

const payload = {
  ok: verdict.ok && budget.ok,
  project: {
    phases: phases.map((phase) => ({
      phase: phase.phase,
      label: phase.label,
      steps: phase.steps.map((step) => step.id),
      minutes: phase.minutes,
      cumulativeMin: phase.cumulativeMin,
    })),
    totalMinutes: verdict.totalMinutes,
    humanMinutes: verdict.humanMinutes,
    machineMinutes: verdict.machineMinutes,
    burnInMinutes: verdict.burnInMinutes,
  },
  sendPath: SEND_PATH,
  budget: { ...budget, pollMs, armTtlMs, blockMs: BASE_BLOCK_MS },
  violations: verdict.violations,
};

if (asJson) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log('Project clock — from a green tree to live sends\n');
  for (const phase of phases) {
    const names = phase.steps.map((step) => step.id).join(', ');
    console.log(
      `  ${phase.phase.padEnd(8)} ${String(phase.minutes).padStart(6)} min  ` +
        `(+${formatEta(phase.cumulativeMin)} from start)  ${names}`,
    );
  }
  console.log(
    `\n  total ${formatEta(verdict.totalMinutes)}  ` +
      `(machine ${verdict.machineMinutes} min, human ${verdict.humanMinutes} min, burn-in ${formatEta(verdict.burnInMinutes)})`,
  );

  console.log('\nContest clock — one liquidation, in order\n');
  let running = 0;
  for (const stage of SEND_PATH) {
    running += stage.targetMs;
    console.log(
      `  ${String(running).padStart(4)}ms  ${stage.stage.padEnd(10)} ${String(stage.targetMs).padStart(3)}ms  ` +
        `${stage.owner.padEnd(18)} ${stage.proof}`,
    );
  }
  console.log(
    `\n  ${budget.ok ? 'budget OK' : 'budget BREACH'}: ${budget.reason}` +
      ` (POLL_MS=${pollMs}, ARM_TTL_MS=${armTtlMs})`,
  );
  console.log(`  stages in order: ${STAGE_ORDER.join(' > ')}`);
  console.log(
    `\n  contest ladder (policy.json): ${policy.tipShareBps} bps of the headroom, +${policy.tipEscalationStepBps} bps per lost race, ` +
      `capped at ${policy.maxTipShareBps} bps, stop after ${MAX_CHASE_ATTEMPTS} races on one position`,
  );
  console.log(`  an armed contest at the floor profit: ${ladder.reason}`);

  if (verdict.ok) {
    console.log('\nOrdering laws: all six hold — requirements run first, phases are contiguous, every failure has a playbook.');
  } else {
    console.log(`\nOrdering violations (${verdict.violations.length}):`);
    for (const violation of verdict.violations) {
      console.log(`  - [${violation.law}] ${violation.detail}`);
    }
  }
}

if (check && !(verdict.ok && budget.ok)) {
  for (const violation of verdict.violations) {
    console.error(`timeline: ${violation.law}: ${violation.detail}`);
  }
  if (!budget.ok) console.error(`timeline: ${budget.reason}`);
  process.exit(1);
}
