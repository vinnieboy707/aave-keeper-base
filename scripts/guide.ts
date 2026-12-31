// PURPOSE: Operator script that runs guide for aave-keeper-base.
/**
 * The guided activation.
 *
 *   npm run guide              walk the ramp, one step at a time
 *   npm run guide -- --status  the ramp, no prompts
 *   npm run guide -- --reset   clear the recorded completion, then ask
 *
 * This is the human side of scripts/activate.ts: the same plan, the same order,
 * the same state file. Each step shows why it exists, what proves it, the exact
 * command, and the links that unblock it. Nothing runs without a typed
 * confirmation, and a human step is only marked done when a person says so — the
 * guide never infers that money arrived.
 *
 * Hyperlinks are OSC 8 escape sequences, so they are clickable in a modern
 * terminal and fall back to "label (url)" when the output is piped.
 */
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { loadActivation, recordStep, saveActivation } from '../src/activation-state.js';
import { PHASE_LABELS, dominoStrip, evaluate, formatEta, type ActivationStep, type ActivationView } from '../src/activation.js';
import { playbook } from '../src/playbooks.js';

function link(label: string, url: string): string {
  if (process.stdout.isTTY !== true) return `${label} (${url})`;
  return `\u001b]8;;${url}\u001b\\${label}\u001b]8;;\u001b\\`;
}

function header(view: ActivationView): void {
  console.log('');
  console.log('  Aave V3 liquidation keeper — guided activation');
  const wait = view.waitMin > 0 ? `, then ${formatEta(view.waitMin)} of burn-in` : '';
  console.log(`  ${view.done}/${view.total} steps done, ${view.percent.toFixed(0)}%, about ${formatEta(view.activeMin)} of work left${wait}`);
  console.log(`  ${view.gauge}`);
  console.log(`  ${dominoStrip(view)}`);
  console.log('');
}

function describe(step: ActivationStep): void {
  console.log(`  ${PHASE_LABELS[step.phase]}`);
  console.log(`  ${step.id} — ${step.title}`);
  console.log('');
  console.log(`  Why now:   ${step.trigger}`);
  console.log(`  Proves:    ${step.proves}`);
  console.log(`  Command:   ${step.argv.join(' ')}`);
  if (step.spends) console.log('  Warning:   this step can spend money or change on-chain state');
  const book = playbook(step.failure);
  if (book.links.length > 0) {
    console.log('  Open:');
    for (const item of book.links) console.log(`    - ${link(item.label, item.url)}`);
  }
  console.log(`  If it fails: ${book.code} — ${book.title}`);
  console.log(`    ${book.steps[0] ?? 'read the failure with npm run activate -- --status'}`);
  console.log('');
  console.log('  Type: run  ·  done  ·  skip  ·  help  ·  quit');
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === 'yes' || answer === 'y';
  } finally {
    rl.close();
  }
}

async function nextCommand(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('> ')).trim().toLowerCase();
  } finally {
    rl.close();
  }
}

function runStep(step: ActivationStep): number {
  const result = spawnSync('npm', ['run', 'activate', '--', '--run', '--only', step.id, '--confirm'], { stdio: 'inherit' });
  if (result.error !== undefined) {
    console.log(`  could not run the step: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

function printStatus(view: ActivationView): void {
  header(view);
  for (const entry of view.steps) {
    const tag = entry.status.toUpperCase().padEnd(7);
    console.log(`  ${tag} ${entry.step.id.padEnd(10)} ${entry.step.title}`);
    if (entry.status === 'failed' && entry.detail !== '') console.log(`          ${entry.detail.split('\n')[0]?.slice(0, 180) ?? ''}`);
  }
  console.log('');
  if (view.current !== undefined) console.log(`  Next: ${view.current.step.id} — ${view.current.step.title}`);
  else console.log('  Every step is done: the keeper is live and its record proves it.');
  console.log('');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('guide: walk the activation ramp. --status prints it, --reset clears the recorded completion');
    return;
  }
  let state = loadActivation();

  if (argv.includes('--reset')) {
    if (!argv.includes('--confirm')) {
      console.log('guide --reset clears every recorded completion; add --confirm if that is what you mean');
      process.exitCode = 1;
      return;
    }
    state = { version: 1, updatedAt: new Date().toISOString(), steps: [], notices: [], note: 'reset from the guide' };
    saveActivation(state);
    console.log('completion cleared. Nothing on chain and nothing funded was changed — only the record.');
  }

  if (argv.includes('--status')) {
    printStatus(evaluate(state.steps));
    return;
  }

  if (process.stdin.isTTY !== true) {
    console.log('the guide is interactive. Run it in a terminal, or use --status for the ramp without prompts.');
    process.exitCode = 1;
    return;
  }

  const skipped = new Set<string>();
  while (true) {
    const view = evaluate(state.steps);
    header(view);
    const candidates = view.steps.filter((entry) => entry.status === 'failed' || entry.status === 'ready');
    const target = candidates.find((entry) => entry.status === 'failed' && !skipped.has(entry.step.id)) ??
      candidates.find((entry) => !skipped.has(entry.step.id));
    if (target === undefined) {
      const left = candidates.length - skipped.size;
      console.log(
        left <= 0
          ? '  Nothing is ready. Every remaining step is blocked or done: run `npm run activate -- --status` for the reason.'
          : '  Every ready step was skipped in this session. Your place is saved; run the guide again when you are ready.',
      );
      console.log('  `npm run telemetry` is the board; `npm run activate -- --status` is the proof.');
      console.log('');
      return;
    }
    describe(target.step);
    const answer = await nextCommand();

    if (answer === '' || answer === 'skip' || answer === 's' || answer === 'n') {
      console.log(`  ${target.step.id} skipped for now. It stays ready; nothing is recorded as done.`);
      skipped.add(target.step.id);
      continue;
    }
    if (answer === 'quit' || answer === 'q' || answer === 'exit') {
      console.log('  stopped. Your place is saved in logs/activation.json.');
      return;
    }
    if (answer === 'help' || answer === '?') {
      console.log('  run = execute the command after a confirmation');
      console.log('  done = record a human step as complete (needs a typed yes)');
      console.log('  skip = leave it ready; quit = stop and keep your place');
      continue;
    }
    if (answer === 'done') {
      const sure = await confirm(
        `  Record "${target.step.id}" as done? Only do this if "${target.step.proves}" is actually true. Type yes: `,
      );
      if (!sure) {
        console.log('  not recorded.');
        continue;
      }
      state = recordStep(state, {
        id: target.step.id,
        status: 'done',
        detail: `marked complete in the guide at ${new Date().toISOString()}`,
        at: new Date().toISOString(),
        attempts: 1,
      });
      saveActivation(state);
      console.log(`  ${target.step.id} recorded as done.`);
      continue;
    }
    if (answer === 'run' || answer === 'r') {
      if (target.step.persistent === true) {
        console.log(`  ${target.step.id} is a long-running process; start it in its own terminal:`);
        console.log(`    ${target.step.argv.join(' ')}`);
        const again = await confirm('  Back to the ramp? (yes/no) ');
        if (!again) return;
        continue;
      }
      const sure = await confirm(
        `  Run "${target.step.argv.join(' ')}"?${target.step.spends ? ' This can spend money.' : ''} Type yes: `,
      );
      if (!sure) {
        console.log('  not run.');
        continue;
      }
      runStep(target.step);
      state = loadActivation();
      continue;
    }
    console.log('  I did not understand that. Type run, done, skip, help or quit.');
  }
}

main().catch((err: unknown) => {
  console.error(`guide refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
