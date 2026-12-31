// PURPOSE: The timeline, as data.
/**
 * The timeline, as data.
 *
 * Two clocks matter in this system and they are usually described separately,
 * which is how they drift apart:
 *
 * - **The project clock** (minutes to weeks): the activation ramp from a green
 *   tree to a live keeper. It is not restated here; it is read from
 *   `src/activation.ts`, so the timeline and the ramp cannot disagree.
 * - **The contest clock** (milliseconds): the send path for one liquidation.
 *   Its per-stage ceilings come from `src/competition.ts`, again so there is one
 *   source of truth.
 *
 * What this module adds is the *law* between them: the checks in
 * `checkTimeline()`. Ordering is only real if something refuses to run out of
 * order, so every rule the docs claim is a function here and a gate in
 * `npm run timeline -- --check`.
 */
import { plan, phaseOrder, type ActivationStep, type Phase } from './activation.js';
import { LATENCY_BUDGET, STAGE_ORDER, type Stage } from './competition.js';
import { PLAYBOOKS } from './playbooks.js';

export interface ProjectPhase {
  phase: Phase;
  label: string;
  steps: readonly ActivationStep[];
  minutes: number;
  /** Minutes from the start of the ramp to the end of this phase. */
  cumulativeMin: number;
}

export interface ContestStage {
  stage: Stage;
  targetMs: number;
  /** The module that owns this stage. */
  owner: string;
  /** What proves the stage ran, rather than being assumed. */
  proof: string;
}

const STAGE_OWNERS: Record<Stage, { owner: string; proof: string }> = {
  detect: { owner: 'src/keeper.ts', proof: 'a hot-tick read of a watchlisted account' },
  account: { owner: 'src/market.ts', proof: 'accountData returns a health factor below 1' },
  assess: { owner: 'src/market.ts', proof: 'one Multicall3 scan prices the repay and the seize' },
  decide: { owner: 'src/policy.ts', proof: 'evaluate() returns allow with a rule-by-rule trace' },
  bid: { owner: 'src/gas-bid.ts', proof: 'computeFeeBid returns a bid that clears the profit floor' },
  sign: { owner: 'src/prepared.ts', proof: 'a signed transaction whose digest is fixed at signing' },
  broadcast: { owner: 'src/execute.ts', proof: 'a transaction hash, before any receipt is awaited' },
};

/** The send path, in the order it must run. */
export const SEND_PATH: readonly ContestStage[] = STAGE_ORDER.map((stage) => ({
  stage,
  targetMs: LATENCY_BUDGET[stage].targetMs,
  owner: STAGE_OWNERS[stage].owner,
  proof: STAGE_OWNERS[stage].proof,
}));

/**
 * Phases with their wall-clock cost, accumulated. The estimate is a plan, not a
 * measurement: it is the sum of the per-step estimates an operator can check
 * against what actually happens.
 */
export function projectTimeline(): ProjectPhase[] {
  const steps = plan();
  const order = phaseOrder();
  let cumulative = 0;
  return order.map((phase) => {
    const inPhase = steps.filter((step) => step.phase === phase);
    const minutes = inPhase.reduce((sum, step) => sum + step.estimateMin, 0);
    cumulative += minutes;
    return {
      phase,
      label: inPhase[0] === undefined ? phase : phaseLabel(phase),
      steps: inPhase,
      minutes,
      cumulativeMin: cumulative,
    };
  });
}

function phaseLabel(phase: Phase): string {
  const labels: Record<Phase, string> = {
    prove: 'Prove the tree',
    ready: 'Readiness and keys',
    fund: 'Fund the wallets',
    deploy: 'Deploy and verify',
    observe: 'Observe, mirror, alert',
    live: 'Live, then trusted',
  };
  return labels[phase];
}

export interface Violation {
  law: string;
  detail: string;
}

export interface TimelineVerdict {
  ok: boolean;
  violations: readonly Violation[];
  totalMinutes: number;
  humanMinutes: number;
  machineMinutes: number;
  burnInMinutes: number;
}

/**
 * The ordering laws. Each one is a sentence the docs make, turned into a check
 * that fails the build:
 *
 * 1. A step may only require steps that run before it.
 * 2. The six phases appear once each, in order, with no step out of its phase.
 * 3. Step ids are unique, so state written by a run cannot be attributed twice.
 * 4. Every failure code names a playbook that exists.
 * 5. Every step has a command, a proof sentence and a trigger.
 * 6. The send path covers every budgeted stage exactly once, in order.
 */
export function checkTimeline(): TimelineVerdict {
  const steps = plan();
  const violations: Violation[] = [];
  const index = new Map<string, number>();
  steps.forEach((step, position) => {
    if (index.has(step.id)) {
      violations.push({ law: 'unique ids', detail: `step "${step.id}" appears twice` });
    } else {
      index.set(step.id, position);
    }
  });

  for (const step of steps) {
    for (const requirement of step.requires) {
      const at = index.get(requirement);
      if (at === undefined) {
        violations.push({
          law: 'requirements exist',
          detail: `step "${step.id}" requires "${requirement}", which is not in the plan`,
        });
        continue;
      }
      const own = index.get(step.id);
      if (own !== undefined && at > own) {
        violations.push({
          law: 'requirements run first',
          detail: `step "${step.id}" (position ${own}) requires "${requirement}" (position ${at}), so it would fire out of order`,
        });
      }
    }
    if (step.argv.length === 0) {
      violations.push({ law: 'steps have a command', detail: `step "${step.id}" has no command` });
    }
    if (step.proves.trim() === '' || step.trigger.trim() === '') {
      violations.push({ law: 'steps have a proof', detail: `step "${step.id}" has no trigger or no proof sentence` });
    }
    if (!PLAYBOOKS.some((entry) => entry.code === step.failure)) {
      violations.push({
        law: 'failures have a playbook',
        detail: `step "${step.id}" names failure "${step.failure}", which has no playbook entry`,
      });
    }
  }

  const order = phaseOrder();
  let seen = -1;
  for (const step of steps) {
    const at = order.indexOf(step.phase);
    if (at < 0) {
      violations.push({ law: 'phases are known', detail: `step "${step.id}" is in unknown phase "${step.phase}"` });
      continue;
    }
    if (at < seen) {
      violations.push({
        law: 'phases run in order',
        detail: `step "${step.id}" is in phase "${step.phase}" after a later phase had started`,
      });
    }
    seen = Math.max(seen, at);
  }

  const stages = SEND_PATH.map((entry) => entry.stage);
  if (stages.join('>') !== STAGE_ORDER.join('>')) {
    violations.push({ law: 'send path order', detail: `send path is ${stages.join(' > ')}` });
  }
  if (new Set(stages).size !== stages.length) {
    violations.push({ law: 'send path covers each stage once', detail: `duplicate stage in ${stages.join(' > ')}` });
  }

  const totalMinutes = steps.reduce((sum, step) => sum + step.estimateMin, 0);
  const burnInMinutes = steps
    .filter((step) => step.id.startsWith('burnin'))
    .reduce((sum, step) => sum + step.estimateMin, 0);
  const humanMinutes = steps
    .filter((step) => step.human && !step.id.startsWith('burnin'))
    .reduce((sum, step) => sum + step.estimateMin, 0);
  return {
    ok: violations.length === 0,
    violations,
    totalMinutes,
    humanMinutes,
    machineMinutes: totalMinutes - humanMinutes - burnInMinutes,
    burnInMinutes,
  };
}
