/**
 * The activation runner.
 *
 *   npm run activate                        show the ramp, run nothing
 *   npm run activate -- --status            the same, with the last failures
 *   npm run activate -- --run               run every step that is ready
 *   npm run activate -- --run --confirm     ...including steps that need a person or spend money
 *   npm run activate -- --run --only dryrun one step
 *   npm run activate -- --from fund         resume from a step
 *   npm run activate -- --done alerts --confirm   mark a human step complete
 *
 * A failure never stops the ramp: the step and its dependents are frozen, every
 * independent step still runs, the matching playbook is printed, and the state
 * file is written after every result so a crash does not lose progress.
 */
import { spawnSync } from 'node:child_process';
import { loadActivation, recordNotice, recordStep, saveActivation } from '../src/activation-state.js';
import {
  PHASE_LABELS,
  dominoStrip,
  evaluate,
  formatEta,
  plan,
  stepById,
  substituteArgv,
  type ActivationStep,
  type ActivationView,
  type StepResult,
} from '../src/activation.js';
import { alertConfigFromEnv, sendAlert } from '../src/alerts.js';
import { blockedNotice, noticeText, resolvedNotice, type Notice } from '../src/notices.js';
import { classifyFailure, playbook, renderPlaybook } from '../src/playbooks.js';
import { TELEMETRY_FILE, recordUsage, usageKey, usageRecord, type UsageLane } from '../src/telemetry.js';

const TIMEOUT_MS = 15 * 60 * 1000;
const OUTPUT_LIMIT = 4_000;

interface Options {
  mode: 'plan' | 'run' | 'done' | 'reset' | 'help';
  only: string | undefined;
  from: string | undefined;
  doneId: string | undefined;
  confirm: boolean;
  force: boolean;
  notify: boolean;
  json: boolean;
  retries: number | undefined;
}

function parse(argv: readonly string[]): Options {
  const options: Options = {
    mode: 'plan',
    only: undefined,
    from: undefined,
    doneId: undefined,
    confirm: false,
    force: false,
    notify: false,
    json: false,
    retries: undefined,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--run') options.mode = 'run';
    else if (arg === '--plan' || arg === '--status') options.mode = 'plan';
    else if (arg === '--reset') options.mode = 'reset';
    else if (arg === '--done') {
      options.mode = 'done';
      index += 1;
      options.doneId = argv[index];
    } else if (arg === '--only') {
      index += 1;
      options.only = argv[index];
    } else if (arg === '--from') {
      index += 1;
      options.from = argv[index];
    } else if (arg === '--retries') {
      index += 1;
      const value = Number(argv[index]);
      if (!Number.isInteger(value) || value < 0 || value > 5) throw new Error('--retries takes an integer 0..5');
      options.retries = value;
    }     else if (arg === '--confirm') options.confirm = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--notify') options.notify = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.mode = 'help';
    else {
      throw new Error(`unknown flag "${arg}"`);
    }
  }
  if (options.mode === 'help') return options;
  if (options.mode === 'done' && (options.doneId === undefined || options.doneId === '')) {
    throw new Error('--done needs a step id');
  }
  if ((options.mode === 'done' || options.mode === 'reset') && !options.confirm) {
    throw new Error(`${options.mode} changes the recorded state; add --confirm`);
  }
  return options;
}

/** Which credential or channel a step actually exercises. Labels only, never values. */
function laneFor(id: string): { lane: UsageLane; key: string } {
  if (id === 'mirror' || id === 'sync' || id === 'monitor') return { lane: 'db', key: 'chronos' };
  if (id === 'alerts') return { lane: 'alert', key: 'channel' };
  if (id === 'deploy' || id === 'operator' || id === 'live') return { lane: 'signer', key: 'operator' };
  if (id === 'preflight' || id === 'fund' || id === 'dryrun' || id === 'source') return { lane: 'rpc', key: 'base' };
  return { lane: 'report', key: 'tree' };
}

function emitUsage(step: ActivationStep, ok: boolean, ms: number, attempts: number): void {
  const lane = laneFor(step.id);
  try {
    const result = recordUsage(
      TELEMETRY_FILE,
      usageRecord({ key: usageKey(lane.lane, lane.key), op: `${step.id} (attempt ${attempts})`, ok, ms }),
    );
    if (!result.ok) console.warn(`telemetry write failed (${result.detail}); the ramp is not affected`);
  } catch (err) {
    // strict: telemetry must never stop a step; the warning below is the record
    console.warn(`telemetry refused this record: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

interface RunOutcome {
  ok: boolean;
  detail: string;
  ms: number;
  attempts: number;
}

function executeOnce(step: ActivationStep): { ok: boolean; detail: string; ms: number } {
  const started = Date.now();
  // A step whose placeholder has no value fails here, as its own step, so the
  // rest of the ramp keeps running; the runner never expands it through a shell.
  let argv: string[];
  try {
    argv = substituteArgv(step.argv, process.env);
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err), ms: 0 };
  }
  const [command, ...args] = argv;
  if (command === undefined) return { ok: false, detail: 'the step has no command', ms: 0 };
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: TIMEOUT_MS, env: process.env });
  const ms = Date.now() - started;
  if (result.error !== undefined) {
    return { ok: false, detail: `could not start "${command}": ${result.error.message}`, ms };
  }
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  const tail = combined.length > OUTPUT_LIMIT ? combined.slice(-OUTPUT_LIMIT) : combined;
  if (result.status === 0) return { ok: true, detail: tail === '' ? 'exit 0' : tail, ms };
  return { ok: false, detail: `exit ${String(result.status)}${tail === '' ? '' : `: ${tail}`}`, ms };
}

async function runWithRetries(step: ActivationStep, maxRetries: number | undefined): Promise<RunOutcome> {
  const book = classifyFailure(step.failure);
  const allowed = maxRetries ?? (book.retry.safe ? book.retry.attempts : 0);
  let attempts = 0;
  let last = { ok: false, detail: 'not attempted', ms: 0 };
  let backoff = book.retry.backoffMs;
  while (attempts <= allowed) {
    attempts += 1;
    last = executeOnce(step);
    emitUsage(step, last.ok, last.ms, attempts);
    if (last.ok) return { ...last, attempts };
    const classified = classifyFailure(last.detail);
    if (attempts > allowed || !classified.retry.safe) break;
    console.log(`  attempt ${attempts} failed (${classified.code}); retrying in ${backoff} ms`);
    await sleep(backoff);
    backoff = Math.min(backoff * 2, book.retry.maxBackoffMs);
  }
  return { ok: false, detail: last.detail, ms: last.ms, attempts };
}

function printView(view: ActivationView, withDetail: boolean): void {
  const waiting = view.waitMin > 0 ? `, then ${formatEta(view.waitMin)} of burn-in that no work shortens` : '';
  console.log(`\nActivation ramp: ${view.done}/${view.total} steps, ${view.percent.toFixed(0)}% — about ${formatEta(view.activeMin)} of work left${waiting}`);
  console.log(view.gauge);
  console.log(dominoStrip(view));
  let phase = '';
  for (const entry of view.steps) {
    if (entry.step.phase !== phase) {
      phase = entry.step.phase;
      console.log(`\n${PHASE_LABELS[entry.step.phase]}`);
    }
    const tag = entry.status.toUpperCase().padEnd(7);
    console.log(`  ${tag} ${entry.step.id.padEnd(10)} ${entry.step.title}`);
    if (entry.status === 'ready') console.log(`          trigger: ${entry.step.trigger}`);
    if (entry.status === 'blocked') console.log(`          ${entry.why}`);
    if (withDetail && entry.detail !== '') {
      const line = entry.detail.split('\n').filter((part) => part.trim() !== '').slice(-2).join(' | ');
      console.log(`          last: ${line.slice(0, 220)}`);
    }
  }
  console.log('');
  if (view.current !== undefined) {
    console.log(`Next: ${view.current.step.id} — ${view.current.step.title}`);
    console.log(`      ${view.current.step.argv.join(' ')}`);
  } else {
    console.log('Every step is done. The keeper is live and proven by its own record.');
  }
  for (const blocker of view.blockers) {
    console.log(`\nBLOCKED ${blocker.id}: ${blocker.detail.split('\n')[0] ?? ''}`);
    console.log(renderPlaybook(playbook(blocker.failure), '  '));
  }
}

async function notify(note: Notice): Promise<void> {
  console.log(`\nnotify: ${noticeText(note)}`);
  try {
    const cfg = alertConfigFromEnv();
    if (cfg.webhookUrl === undefined && cfg.telegramToken === undefined) {
      console.log('notify: no channel configured; the notice is in the state file and the terminal only');
      return;
    }
    await sendAlert(cfg, { level: note.level, message: `${note.title} — ${note.message}`, meta: { kind: note.kind, next: note.next } });
    console.log('notify: delivered');
  } catch (err) {
    // strict: a delivery failure is reported here and must not abort the ramp
    console.warn(`notify: delivery failed (${err instanceof Error ? err.message : String(err)})`);
  }
}

async function main(): Promise<void> {
  const options = parse(process.argv.slice(2));
  if (options.mode === 'help') {
    console.log(
      'activate: --plan | --status | --run [--only id] [--from id] [--confirm] [--retries n] [--notify] | --done id --confirm | --reset --confirm',
    );
    return;
  }
  let state = loadActivation();

  if (options.mode === 'reset') {
    state = { version: 1, updatedAt: new Date().toISOString(), steps: [], notices: [], note: 'reset by an operator' };
    saveActivation(state);
    console.log('activation state cleared; every step is unproven again');
    return;
  }

  if (options.mode === 'done') {
    const id = options.doneId ?? '';
    const step = stepById(id);
    const result: StepResult = {
      id,
      status: 'done',
      detail: `marked complete by an operator at ${new Date().toISOString()}`,
      at: new Date().toISOString(),
      attempts: 1,
    };
    state = recordStep(state, result);
    saveActivation(state);
    console.log(`marked ${step.id} done`);
    printView(evaluate(state.steps), false);
    return;
  }

  if (options.mode === 'plan') {
    const view = evaluate(state.steps);
    if (options.json) {
      console.log(JSON.stringify(view, null, 2));
      return;
    }
    printView(view, true);
    console.log('Run a step with: npm run activate -- --run --only <id>');
    return;
  }

  // --run
  let queue: ActivationStep[];
  if (options.only !== undefined) {
    queue = [stepById(options.only)];
  } else if (options.from !== undefined) {
    const all = plan();
    const index = all.findIndex((step) => step.id === options.from);
    if (index < 0) throw new Error(`unknown step "${options.from}"`);
    queue = [...all.slice(index)];
  } else {
    queue = [...plan()];
  }

  for (const step of queue) {
    const view = evaluate(state.steps);
    const entry = view.steps.find((item) => item.step.id === step.id);
    if (entry === undefined || entry.status === 'done') {
      console.log(`skip ${step.id}: already done`);
      continue;
    }
    if (entry.status === 'blocked') {
      console.log(`skip ${step.id}: blocked (${entry.why})`);
      continue;
    }
    if (entry.status === 'pending' && !options.force) {
      console.log(`skip ${step.id}: not reached yet (${entry.why}); add --force only if you know why`);
      continue;
    }
    if (step.persistent === true) {
      console.log(`\n${step.id}: long-running, so the runner will not start it.`);
      console.log(`  ${step.argv.join(' ')}`);
      console.log(`  proves: ${step.proves}`);
      continue;
    }
    if ((step.human || step.spends) && !options.confirm) {
      console.log(`\n${step.id}: needs a person${step.spends ? ' and can spend money' : ''}.`);
      console.log(`  do this first: ${step.trigger}`);
      console.log(`  then: npm run activate -- --run --only ${step.id} --confirm`);
      continue;
    }

    console.log(`\n${step.id} — ${step.title}`);
    console.log(`  ${step.argv.join(' ')}`);
    const outcome = await runWithRetries(step, options.retries);
    const at = new Date().toISOString();

    if (outcome.ok) {
      state = recordStep(state, { id: step.id, status: 'done', detail: outcome.detail.slice(-1_000), at, attempts: outcome.attempts });
      saveActivation(state);
      console.log(`  done in ${(outcome.ms / 1000).toFixed(1)}s — proves: ${step.proves}`);
      if (outcome.attempts > 1) {
        const recovered = resolvedNotice({
          at: new Date(),
          failure: playbook(step.failure).title,
          attempts: outcome.attempts,
          resolvedInMs: outcome.ms,
          playbook: step.failure,
          step: step.id,
        });
        state = recordNotice(state, recovered);
        saveActivation(state);
        if (options.notify) await notify(recovered);
      }
      continue;
    }

    const detected = classifyFailure(outcome.detail);
    const book = detected.code === 'unknown' ? playbook(step.failure) : detected;
    state = recordStep(state, { id: step.id, status: 'failed', detail: outcome.detail.slice(-1_000), at, attempts: outcome.attempts });
    const blocked = blockedNotice({
      at: new Date(),
      step: step.id,
      reason: outcome.detail.split('\n')[0] ?? 'the step failed',
      playbook: book.code,
      doneSteps: evaluate(state.steps).done,
      totalSteps: plan().length,
    });
    state = recordNotice(state, blocked);
    saveActivation(state);
    console.log(`  FAILED after ${outcome.attempts} attempt(s). The ramp keeps every independent step.`);
    console.log(renderPlaybook(book, '  '));
    if (options.notify) await notify(blocked);
  }

  const final = evaluate(loadActivation().steps);
  printView(final, true);
  if (final.failed > 0) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(`activate refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

