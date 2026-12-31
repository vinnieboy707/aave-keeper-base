// PURPOSE: Operator script that runs telemetry for aave-keeper-base.
/**
 * The live telemetry board.
 *
 *   npm run telemetry              print the board once
 *   npm run telemetry -- --follow  refresh every two seconds until Ctrl-C
 *   npm run telemetry -- --json    machine-readable
 *
 * Three sources, each with a different authority:
 *   logs/telemetry.jsonl  what each key was asked to do, and how long it took
 *   logs/activation.json  how far the ramp has got
 *   logs/audit.jsonl      the hash-chained record of decisions and outcomes
 *
 * A missing file is reported as missing. It is never rendered as a zero.
 */
import { existsSync, readFileSync } from 'node:fs';
import { loadPolicy } from '../src/policy.js';
import { loadActivation } from '../src/activation-state.js';
import { dominoStrip, evaluate, formatEta } from '../src/activation.js';
import { BASE_BLOCK_MS, LATENCY_BUDGET, MAX_CHASE_ATTEMPTS, STAGE_ORDER } from '../src/competition.js';
import type { SentNotice } from '../src/notices.js';
import { TELEMETRY_FILE, readUsage, renderUsage, summarize } from '../src/telemetry.js';

const AUDIT_FILE = 'logs/audit.jsonl';
const FOLLOW_MS = 2_000;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

interface AuditTail {
  present: boolean;
  lines: number;
  skipped: number;
  lastSeq: number | undefined;
  lastEvent: string | undefined;
  lastAt: string | undefined;
}

/** Reads the chain's tail. A malformed line is counted, not hidden. */
function auditTail(): AuditTail {
  if (!existsSync(AUDIT_FILE)) return { present: false, lines: 0, skipped: 0, lastSeq: undefined, lastEvent: undefined, lastAt: undefined };
  const raw = readFileSync(AUDIT_FILE, 'utf8').split('\n').filter((line) => line.trim() !== '');
  let skipped = 0;
  let last: Record<string, unknown> | undefined;
  for (const line of raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skipped += 1;
      continue;
    }
    const event = asRecord(parsed);
    if (event === undefined) {
      skipped += 1;
      continue;
    }
    last = event;
  }
  return {
    present: true,
    lines: raw.length,
    skipped,
    lastSeq: typeof last?.seq === 'number' ? last.seq : undefined,
    lastEvent: typeof last?.event === 'string' ? last.event : undefined,
    lastAt: typeof last?.ts === 'string' ? last.ts : undefined,
  };
}

function board(): string {
  const now = new Date().toISOString();
  const usage = readUsage(TELEMETRY_FILE);
  const summary = summarize(usage.records);
  const state = loadActivation();
  const view = evaluate(state.steps);
  const audit = auditTail();
  const notices: SentNotice[] = state.notices.slice(-3);

  const lines: string[] = [];
  lines.push(`Telemetry board — ${now}`);
  lines.push('');
  lines.push(`Usage  ${usage.present ? TELEMETRY_FILE : `${TELEMETRY_FILE} does not exist yet`}`);
  if (!usage.present) {
    lines.push('  no usage recorded yet: run `npm run activate -- --run` or `npm run once`');
  } else {
    lines.push(renderUsage(summary));
    if (usage.skipped > 0) lines.push(`  ${usage.skipped} line(s) could not be decoded and are counted, not guessed`);
  }
  lines.push('');
  const wait = view.waitMin > 0 ? ` plus ${formatEta(view.waitMin)} of burn-in` : '';
  lines.push(`Ramp   ${view.done}/${view.total} steps, ${view.percent.toFixed(0)}%, about ${formatEta(view.activeMin)} of work left${wait}`);
  lines.push(`  ${view.gauge}`);
  lines.push(`  ${dominoStrip(view)}`);
  if (view.current !== undefined) lines.push(`  next: ${view.current.step.id} — ${view.current.step.title}`);
  if (view.blockers.length > 0) {
    for (const blocker of view.blockers) lines.push(`  BLOCKED ${blocker.id}: ${blocker.detail.split('\n')[0] ?? 'failed'}`);
  }
  lines.push('');
  const pathMs = STAGE_ORDER.reduce((sum, stage) => sum + LATENCY_BUDGET[stage].targetMs, 0);
  const policy = loadPolicy();
  lines.push(
    `Timing ${pathMs}ms send path across ${STAGE_ORDER.length} stages against a ${BASE_BLOCK_MS}ms block ` +
      `(${BASE_BLOCK_MS - pathMs}ms headroom; targets, not measurements)`,
  );
  lines.push(
    `  ladder ${policy.tipShareBps} bps of headroom, +${policy.tipEscalationStepBps} per lost race, ` +
      `cap ${policy.maxTipShareBps}, stop after ${MAX_CHASE_ATTEMPTS} races on one position`,
  );
  lines.push('');
  lines.push(`Audit  ${audit.present ? `${AUDIT_FILE}: ${audit.lines} line(s), last ${audit.lastEvent ?? 'none'} at ${audit.lastAt ?? 'unknown'}` : `${AUDIT_FILE} does not exist yet`}`);
  if (audit.skipped > 0) lines.push(`  ${audit.skipped} line(s) do not decode; run \`npm run audit:verify\``);
  lines.push('');
  if (notices.length === 0) {
    lines.push('Notices  none sent yet');
  } else {
    lines.push('Notices  most recent first');
    for (const notice of [...notices].reverse()) lines.push(`  ${notice.at}  ${notice.key}`);
  }
  lines.push('');
  lines.push('Nothing here is a credential: keys are recorded by lane and label only.');
  return lines.join('\n');
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--json')) {
    const usage = readUsage(TELEMETRY_FILE);
    const state = loadActivation();
    console.log(
      JSON.stringify(
        {
          usage: { file: TELEMETRY_FILE, present: usage.present, skipped: usage.skipped, summary: summarize(usage.records) },
          activation: evaluate(state.steps),
          audit: auditTail(),
          notices: state.notices.slice(-5),
        },
        null,
        2,
      ),
    );
    return;
  }
  if (!argv.includes('--follow')) {
    console.log(board());
    return;
  }
  const tick = (): void => {
    console.log(`\n${board()}`);
  };
  tick();
  const timer = setInterval(tick, FOLLOW_MS);
  process.once('SIGINT', () => {
    clearInterval(timer);
    console.log('\nstopped following; the files are unchanged');
    process.exitCode = 0;
  });
}

main();
