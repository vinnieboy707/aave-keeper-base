// PURPOSE: Activation: the ordered ramp from a green tree to a live keeper.
/**
 * Activation: the ordered ramp from a green tree to a live keeper.
 *
 * The plan is a graph, not a script. Each step names the trigger that starts it,
 * the steps it requires, the single command that proves it, the playbook that
 * handles its failure, and whether it needs a human or can spend money. That
 * makes three things possible that a shell script cannot do:
 *
 * 1. **Dominoes, with fault isolation.** A failed step blocks only its own
 *    dependents; every independent step still runs. The ramp resumes from the
 *    failed step rather than from the beginning.
 * 2. **Refusal before spending.** A step marked `spends` cannot run without an
 *    explicit confirmation, and a step whose requirements are not done is never
 *    attempted.
 * 3. **A gauge that means something.** The percentage is done steps over all
 *    steps, and the state of every step is visible at once.
 *
 * Pure: no clock, no file, no process. `scripts/activate.ts` executes it and
 * `scripts/guide.ts` walks a person through the same plan, so the terminal and
 * the guide can never disagree about what is left.
 */

export type Phase = 'prove' | 'ready' | 'fund' | 'deploy' | 'observe' | 'live';

/**
 * The phase order, in one place. The ramp, the timeline and the ordering law in
 * `src/timeline.ts` all read it from here, so a phase cannot be added to one and
 * forgotten in another.
 */
export function phaseOrder(): readonly Phase[] {
  return ['prove', 'ready', 'fund', 'deploy', 'observe', 'live'];
}

export const PHASE_LABELS: Record<Phase, string> = {
  prove: 'Prove the tree',
  ready: 'Readiness and keys',
  fund: 'Fund the wallets',
  deploy: 'Deploy and verify',
  observe: 'Observe, mirror, alert',
  live: 'Live, then trusted',
};

export interface ActivationStep {
  id: string;
  phase: Phase;
  title: string;
  /** What makes this step the next thing to do. */
  trigger: string;
  /** Steps that must be done first. */
  requires: readonly string[];
  /** The command that proves it, run without a shell. */
  argv: readonly string[];
  /** The sentence a person can check against the output. */
  proves: string;
  /** Catalogue code in src/playbooks.ts. */
  failure: string;
  /** True when a person must do something outside the repository first. */
  human: boolean;
  /** True when running it can spend money or change on-chain state. */
  spends: boolean;
  /** True when the command does not exit (a server). The runner prints it instead. */
  persistent?: boolean;
  /** Rough wall-clock estimate, in minutes. */
  estimateMin: number;
}

const STEPS: readonly ActivationStep[] = [
  {
    id: 'gates',
    phase: 'prove',
    title: 'Every gate passes on a clean tree',
    trigger: 'always: this is the floor everything else stands on',
    requires: [],
    argv: ['npm', 'run', 'verify'],
    proves: 'typecheck, contract compile, unit and contract tests, strict, criticality, controls, security, audit chain, layout',
    failure: 'gate_failed',
    human: false,
    spends: false,
    estimateMin: 6,
  },
  {
    id: 'policy',
    phase: 'prove',
    title: 'The money policy digest is the one you approved',
    trigger: 'after the gates pass',
    requires: ['gates'],
    argv: ['npm', 'run', 'policy:check'],
    proves: 'policy.json parses, every key is covered by a control, and the digest is printed',
    failure: 'policy_refusal',
    human: false,
    spends: false,
    estimateMin: 1,
  },
  {
    id: 'config',
    phase: 'ready',
    title: 'Configuration is complete and contains no secret in a tracked file',
    trigger: 'after the policy digest is confirmed',
    requires: ['gates'],
    argv: ['npm', 'run', 'check:config'],
    proves: '.env.example and the code agree on every variable; no key is committed',
    failure: 'secret_missing',
    human: false,
    spends: false,
    estimateMin: 1,
  },
  {
    id: 'preflight',
    phase: 'ready',
    title: 'Readiness: every named check, PASS or FAIL',
    trigger: 'after configuration is complete',
    requires: ['config', 'policy'],
    argv: ['npm', 'run', 'preflight'],
    proves: 'chain is Base, signer resolves, contract wiring, alert channel, funds and policy state',
    failure: 'insufficient_gas',
    human: false,
    spends: false,
    estimateMin: 2,
  },
  {
    id: 'fund',
    phase: 'fund',
    title: 'Owner and operator are funded above their floors',
    trigger: 'the preflight failure names a shortfall',
    requires: ['preflight'],
    argv: ['npm', 'run', 'balance'],
    proves: 'both addresses hold more than their floors on Base (0.02 ETH owner, 0.005 ETH operator)',
    failure: 'insufficient_gas',
    human: true,
    spends: false,
    estimateMin: 30,
  },
  {
    id: 'deploy',
    phase: 'deploy',
    title: 'Deploy the liquidator from the cold owner key',
    trigger: 'owner is funded and the deploy key is present',
    requires: ['fund'],
    argv: ['npm', 'run', 'deploy:contract', '--', '--confirm'],
    proves: 'an address, an owner, an operator, an unpaused contract and a verified wiring read back',
    failure: 'contract_missing',
    human: true,
    spends: true,
    estimateMin: 20,
  },
  {
    id: 'source',
    phase: 'deploy',
    title: 'Verify the source against the deployed address',
    trigger: 'the deploy printed an address',
    requires: ['deploy'],
    argv: ['npm', 'run', 'verify:contract', '--', '--address', '${FLASH_LIQUIDATOR}'],
    proves: 'the published source compiles to the deployed bytecode',
    failure: 'contract_missing',
    human: false,
    spends: false,
    estimateMin: 5,
  },
  {
    id: 'operator',
    phase: 'deploy',
    title: 'The keeper key is the on-chain operator',
    trigger: 'the contract is verified',
    requires: ['source'],
    argv: ['npm', 'run', 'preflight'],
    proves: '"keeper authorised" passes and the owner is a different address',
    failure: 'operator_not_authorised',
    human: false,
    spends: false,
    estimateMin: 2,
  },
  {
    id: 'alerts',
    phase: 'observe',
    title: 'A human is reachable on the alert channel',
    trigger: 'after the contract is wired',
    requires: ['preflight'],
    argv: ['npm', 'run', 'ready'],
    proves: 'one configured channel, validated without sending to a person feed',
    failure: 'alert_channel_missing',
    human: true,
    spends: false,
    estimateMin: 15,
  },
  {
    id: 'mirror',
    phase: 'observe',
    title: 'The records mirror schema exists',
    trigger: 'DATABASE_URL is present',
    requires: ['preflight'],
    argv: ['npm', 'run', 'db:migrate', '--', '--confirm'],
    proves: '7 tables, 3 views, row-level security on every table',
    failure: 'db_unreachable',
    human: true,
    spends: false,
    estimateMin: 10,
  },
  {
    id: 'sync',
    phase: 'observe',
    title: 'The verified audit chain is mirrored off the host',
    trigger: 'the schema exists',
    requires: ['mirror'],
    argv: ['npm', 'run', 'db:sync'],
    proves: 'the whole chain verifies before a row is written, and a snapshot lands',
    failure: 'db_unreachable',
    human: false,
    spends: false,
    estimateMin: 3,
  },
  {
    id: 'monitor',
    phase: 'observe',
    title: 'Findings run against the live mirror',
    trigger: 'the mirror has rows',
    requires: ['sync'],
    argv: ['npm', 'run', 'ops:monitor'],
    proves: 'deterministic findings; the AI proposal is optional and stored as proposed only',
    failure: 'db_unreachable',
    human: false,
    spends: false,
    estimateMin: 2,
  },
  {
    id: 'dryrun',
    phase: 'observe',
    title: 'One real dry pass over Base state',
    trigger: 'readiness passes and the mirror is live',
    requires: ['preflight', 'alerts'],
    argv: ['npm', 'run', 'once'],
    proves: 'the keeper reads real borrowers, sizes a trade, simulates it and signs nothing',
    failure: 'rpc_unreachable',
    human: false,
    spends: false,
    estimateMin: 3,
  },
  {
    id: 'burnin24',
    phase: 'live',
    title: '24 hours dry with a verifiable chain',
    trigger: 'a clean dry pass',
    requires: ['dryrun'],
    argv: ['npm', 'run', 'audit:verify', '--', '--require'],
    proves: 'a day of passes, every line hash-linked, no unrecorded stop',
    failure: 'audit_chain_broken',
    human: true,
    spends: false,
    estimateMin: 1_440,
  },
  {
    id: 'live',
    phase: 'live',
    title: 'Live sends inside policy limits',
    trigger: 'the 24-hour dry run is clean and the alert channel is proven',
    requires: ['burnin24', 'operator', 'alerts'],
    argv: ['npm', 'run', 'dev'],
    proves: 'DRY_RUN=false with the operator key; every send is evaluated before it is signed',
    failure: 'policy_refusal',
    human: true,
    spends: true,
    persistent: true,
    estimateMin: 5,
  },
  {
    id: 'burnin7',
    phase: 'live',
    title: 'Seven days with no unrecorded failure',
    trigger: 'live sends have run for a week',
    requires: ['live'],
    argv: ['npm', 'run', 'audit:verify', '--', '--require'],
    proves: 'the definition of done, item 9: a week of provable behaviour',
    failure: 'audit_chain_broken',
    human: true,
    spends: false,
    estimateMin: 10_080,
  },
];

/** The full plan, in execution order. */
export function plan(): readonly ActivationStep[] {
  return STEPS;
}

export function stepById(id: string): ActivationStep {
  const found = STEPS.find((step) => step.id === id);
  if (found === undefined) throw new Error(`unknown activation step "${id}"`);
  return found;
}

/** A `${NAME}` placeholder in a step's argv. Uppercase only, so a shell idiom
 * that slips into a step cannot be mistaken for one of ours. */
const PLACEHOLDER = /\$\{([A-Z][A-Z0-9_]*)\}/g;

/**
 * Fills the `${NAME}` placeholders in a step's argv from the environment.
 *
 * The plan cannot read the environment itself: it is pure, so the terminal, the
 * guide and the tests cannot disagree about it. Substitution happens here, at
 * execution, and a variable that is missing or blank is refused rather than
 * passed through as a literal `${NAME}`. The runner calls `spawnSync` without a
 * shell, so nothing else would expand it — the placeholder itself would reach
 * `verify:contract` as an address and fail there, naming the wrong thing.
 */
export function substituteArgv(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  return argv.map((arg) =>
    arg.replace(PLACEHOLDER, (_whole, name: string) => {
      const value = env[name];
      if (value === undefined || value.trim() === '') {
        throw new Error(`${name} is not set, so this step cannot build its command`);
      }
      return value;
    }),
  );
}

export function dependents(id: string): readonly string[] {
  return STEPS.filter((step) => step.requires.includes(id)).map((step) => step.id);
}

/** The direct and indirect dependents of a failed step: the part of the ramp it freezes. */
export function frozenBy(id: string): readonly string[] {
  const out = new Set<string>();
  const walk = (current: string): void => {
    for (const next of dependents(current)) {
      if (out.has(next)) continue;
      out.add(next);
      walk(next);
    }
  };
  walk(id);
  return [...out];
}

export type StepStatus = 'done' | 'failed' | 'ready' | 'pending' | 'blocked';

export interface StepResult {
  id: string;
  status: 'done' | 'failed';
  detail: string;
  at: string;
  attempts: number;
}

export interface EvaluatedStep {
  step: ActivationStep;
  status: StepStatus;
  detail: string;
  attempts: number;
  /** Human-readable reason for a blocked or ready state. */
  why: string;
}

export interface ActivationView {
  steps: EvaluatedStep[];
  done: number;
  failed: number;
  blocked: number;
  total: number;
  percent: number;
  gauge: string;
  current: EvaluatedStep | undefined;
  nextCommand: string | undefined;
  /** Wall-clock estimate for everything left. */
  etaMin: number;
  /** Effort a person or the runner actually spends. */
  activeMin: number;
  /** Waiting that no amount of work shortens: the 24-hour and 7-day burns. */
  waitMin: number;
  /** The failed steps, in plan order, with the playbook that handles each. */
  blockers: { id: string; title: string; failure: string; detail: string }[];
}

/**
 * Computes every step's state from recorded results. A step is:
 *   done     its own result says done
 *   failed   its own result says failed
 *   blocked  any requirement is failed or blocked
 *   ready    every requirement is done and it has not run
 *   pending  otherwise
 */
export function evaluate(results: readonly StepResult[]): ActivationView {
  const byId = new Map(results.map((result) => [result.id, result]));
  const status = new Map<string, StepStatus>();

  // Two passes settle the graph without recursion: a dependency always appears
  // earlier in the plan, so one forward pass is enough to classify everything.
  for (const step of STEPS) {
    const own = byId.get(step.id);
    if (own !== undefined) {
      status.set(step.id, own.status);
      continue;
    }
    const requirementStates = step.requires.map((id) => status.get(id) ?? 'pending');
    if (requirementStates.some((state) => state === 'failed' || state === 'blocked')) {
      status.set(step.id, 'blocked');
    } else if (requirementStates.every((state) => state === 'done')) {
      status.set(step.id, 'ready');
    } else {
      status.set(step.id, 'pending');
    }
  }

  const evaluated: EvaluatedStep[] = STEPS.map((step) => {
    const own = byId.get(step.id);
    const state = status.get(step.id) ?? 'pending';
    const why =
      state === 'blocked'
        ? `waiting on ${step.requires.filter((id) => (status.get(id) ?? 'pending') !== 'done').join(', ')}`
        : state === 'ready'
          ? 'ready: every requirement is done'
          : state === 'failed'
            ? (own?.detail ?? 'failed')
            : state === 'done'
              ? (own?.detail ?? 'done')
              : 'not reached yet';
    return { step, status: state, detail: own?.detail ?? '', attempts: own?.attempts ?? 0, why };
  });

  const done = evaluated.filter((entry) => entry.status === 'done').length;
  const total = evaluated.length;
  const percent = total === 0 ? 0 : (done / total) * 100;
  const current = evaluated.find((entry) => entry.status === 'ready') ?? evaluated.find((entry) => entry.status === 'failed');
  const nextCommand = current === undefined ? undefined : current.step.argv.join(' ');
  const remaining = evaluated.filter((entry) => entry.status !== 'done');
  const etaMin = remaining.reduce((sum, entry) => sum + entry.step.estimateMin, 0);
  // A burn-in is waiting, not work. Reporting them as one number is how a week
  // of waiting gets mistaken for a week of engineering.
  const waitMin = remaining.filter((entry) => entry.step.estimateMin >= 1_440).reduce((sum, entry) => sum + entry.step.estimateMin, 0);
  const activeMin = etaMin - waitMin;
  const blockers = evaluated
    .filter((entry) => entry.status === 'failed')
    .map((entry) => ({ id: entry.step.id, title: entry.step.title, failure: entry.step.failure, detail: entry.detail }));

  return {
    steps: evaluated,
    done,
    failed: evaluated.filter((entry) => entry.status === 'failed').length,
    blocked: evaluated.filter((entry) => entry.status === 'blocked').length,
    total,
    percent,
    gauge: ramp(percent),
    current,
    nextCommand,
    etaMin,
    activeMin,
    waitMin,
    blockers,
  };
}

/** The ramp gauge: filled dominoes, a pointer at the active step, then the rest. */
export function ramp(percent: number, width = 24): string {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const filled = Math.round((clamped / 100) * width);
  const body = `${'#'.repeat(filled)}${'-'.repeat(Math.max(0, width - filled))}`;
  return `[${body}] ${clamped.toFixed(0).padStart(3)}%`;
}

/** A step's marker in the one-line domino strip. */
export function marker(status: StepStatus): string {
  if (status === 'done') return '##';
  if (status === 'failed') return 'XX';
  if (status === 'ready') return '>>';
  if (status === 'blocked') return '..';
  return '  ';
}

/** The whole ramp on one line, in plan order. */
export function dominoStrip(view: ActivationView): string {
  return view.steps.map((entry) => `${marker(entry.status)}${entry.step.id}`).join(' ');
}

export function formatEta(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 1_440) return `${(minutes / 60).toFixed(1)} h`;
  return `${(minutes / 1_440).toFixed(1)} d`;
}

/** The step to resume from: the first failed step, else the first ready one. */
export function resumeFrom(view: ActivationView): ActivationStep | undefined {
  const failed = view.steps.find((entry) => entry.status === 'failed');
  if (failed !== undefined) return failed.step;
  return view.current?.step;
}
