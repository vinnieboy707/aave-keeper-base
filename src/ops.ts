// PURPOSE: Operations analysis: deterministic findings, and the only shape a proposal.
/**
 * Operations analysis: deterministic findings, and the only shape a proposal
 * may take.
 *
 * The monitor reads the mirror and produces findings on its own. The AI is an
 * optional summarizer: it is handed the findings and may answer with a small
 * JSON list of knob proposals. It never runs SQL, never writes a file and never
 * sees a key. Every proposal is validated here against the allowlist before it
 * can be stored, and storing it only makes it `proposed` — a human applies it.
 */
import { TUNABLES, checkTuning, isTunable, type Tunable } from './tuning.js';

export type Severity = 'info' | 'warn' | 'error' | 'critical';

export interface Finding {
  code: string;
  severity: Severity;
  subject: string;
  detail: Record<string, unknown>;
}

export interface Snapshot {
  day: string;
  repaidUsdToday: number;
  gasUsdToday: number;
  consecutiveFailures: number;
  raceLosses: number;
  halted: boolean;
}

export interface MonitorInput {
  now: number;
  /** When `db:sync` last advanced the cursor, ISO. Absent means no mirror yet. */
  cursorUpdatedAt?: string;
  /** The newest audit line's timestamp, ISO. */
  lastAuditTs?: string;
  snapshot?: Snapshot;
  /** policy.json's maxDailyGasUsd — the limit the snapshot is measured against. */
  maxDailyGasUsd: number;
  counts: {
    executed7d: number;
    unverified7d: number;
    candidates24h: number;
    skips24h: number;
    topSkipRule?: { rule: string; count: number };
  };
  /** Tables the mirror has that this monitor does not cover. */
  unmonitoredTables?: string[];
}

/** Every table the monitor reads or writes, by name. */
export const MONITORED_TABLES = [
  'audit_lines',
  'executions',
  'policy_snapshots',
  'ingest_cursor',
  'findings',
  'adjustments',
] as const;

/** Tables deliberately outside the monitor, each with the reason it is safe. */
export const EXEMPT_TABLES: Record<string, string> = {
  audit_archives: 'byte-exact archive; db:sync verifies its sha256 and uniqueness, not a metric',
};

/**
 * A table added to the schema without a coverage decision would otherwise be
 * invisible: this is what makes "monitors every table" checkable rather than
 * asserted.
 */
export function unmonitoredTables(tables: readonly string[]): string[] {
  const known = new Set<string>([...MONITORED_TABLES, ...Object.keys(EXEMPT_TABLES)]);
  return tables.filter((table) => !known.has(table));
}

const HOUR = 3_600_000;

function ageHours(now: number, iso: string | undefined): number | undefined {
  if (iso === undefined) return undefined;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return undefined;
  return (now - at) / HOUR;
}

/**
 * The findings a human would want before reading a dashboard. Each one is a
 * fact about the mirror, not a prediction: no model is involved and the same
 * input produces the same output.
 */
export function findings(input: MonitorInput): Finding[] {
  const out: Finding[] = [];
  const push = (code: string, severity: Severity, subject: string, detail: Record<string, unknown>): void => {
    out.push({ code, severity, subject, detail });
  };

  for (const table of input.unmonitoredTables ?? []) {
    push('table_unmonitored', 'error', table, {
      detail: 'the schema has a table the monitor does not cover; cover it or exempt it with a reason in src/ops.ts',
    });
  }

  if (input.cursorUpdatedAt === undefined) {
    push('sync_missing', 'error', 'mirror', { detail: 'no ingest cursor; db:sync has never completed' });
  } else {
    const lag = ageHours(input.now, input.cursorUpdatedAt);
    if (lag !== undefined && lag > 6) push('sync_stale', 'warn', 'mirror', { hours: Number(lag.toFixed(1)) });
  }

  const silent = ageHours(input.now, input.lastAuditTs);
  if (silent !== undefined && silent > 12) push('audit_silent', 'warn', 'keeper', { hours: Number(silent.toFixed(1)) });

  const snapshot = input.snapshot;
  if (snapshot?.halted === true) push('keeper_halted', 'critical', 'keeper', { day: snapshot.day });
  if (snapshot !== undefined && snapshot.consecutiveFailures >= 2) {
    push('failure_streak', 'error', 'keeper', { consecutiveFailures: snapshot.consecutiveFailures });
  }
  if (snapshot !== undefined && input.maxDailyGasUsd > 0) {
    const used = snapshot.gasUsdToday / input.maxDailyGasUsd;
    if (used >= 0.8) {
      push('gas_budget', 'warn', 'policy', {
        gasUsdToday: snapshot.gasUsdToday,
        maxDailyGasUsd: input.maxDailyGasUsd,
        fraction: Number(used.toFixed(3)),
      });
    }
  }

  if (input.counts.unverified7d > 0) {
    push('payout_unverified', 'error', 'payout', { executions: input.counts.unverified7d });
  }
  if (input.counts.executed7d === 0 && input.counts.candidates24h > 0) {
    push('no_execution', 'info', 'keeper', { candidates24h: input.counts.candidates24h });
  }
  const top = input.counts.topSkipRule;
  if (top !== undefined && input.counts.skips24h >= 100 && top.count / input.counts.skips24h > 0.95) {
    push('skip_dominance', 'warn', 'policy', {
      rule: top.rule,
      skips24h: input.counts.skips24h,
      share: Number((top.count / input.counts.skips24h).toFixed(3)),
    });
  }

  return out;
}

export interface Proposal {
  knob: Tunable;
  value: number;
  rationale: string;
}

const MAX_PROPOSALS = 5;

/**
 * Parses the model's answer. Fenced JSON is tolerated because models emit it;
 * anything else is a refusal, not a repair. An unknown knob, a non-number, a
 * missing rationale or more than five proposals fails the whole answer.
 */
export function parseProposals(body: string): Proposal[] {
  const text = body
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`the AI answer is not JSON (${reason}); refusing to guess what it meant`);
  }

  const container =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>).proposals
      : parsed;
  if (!Array.isArray(container)) throw new Error('the AI answer has no proposals array');
  if (container.length > MAX_PROPOSALS) throw new Error(`the AI answer has ${container.length} proposals, at most ${MAX_PROPOSALS} are accepted`);

  return container.map((entry: unknown, index: number) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`proposal ${index + 1} is not an object`);
    }
    const record = entry as Record<string, unknown>;
    const knob = record.knob;
    if (typeof knob !== 'string' || !isTunable(knob)) {
      throw new Error(`proposal ${index + 1} names ${String(knob)}, which is not an adjustable knob`);
    }
    const verdict = checkTuning(knob, record.value);
    if (!verdict.ok || verdict.value === undefined) {
      throw new Error(`proposal ${index + 1}: ${verdict.reason ?? 'invalid value'}`);
    }
    const rationale = record.rationale;
    if (typeof rationale !== 'string' || rationale.trim().length < 10) {
      throw new Error(`proposal ${index + 1} has no rationale (at least 10 characters)`);
    }
    return { knob, value: verdict.value, rationale: rationale.trim().slice(0, 500) };
  });
}

/** The exact prompt: the allowlist and the output shape, nothing else. */
export function proposalPrompt(input: {
  findings: readonly Finding[];
  tunables: { knob: string; current: number; min: number; max: number; what: string }[];
  snapshot?: Snapshot;
}): { role: 'system' | 'user'; content: string }[] {
  const knobs = input.tunables.map(
    (t) => `- ${t.knob} (${t.what}): current ${t.current}, allowed ${t.min}..${t.max}`,
  );
  return [
    {
      role: 'system',
      content: [
        'You are an advisory monitor for a liquidation keeper. You cannot execute anything.',
        'Answer with JSON only, shaped {"proposals":[{"knob":"NAME","value":number,"rationale":"why"}]}.',
        'Use only these knobs. Never propose a money limit: policy.json is not yours to change.',
        'Propose nothing rather than guess; an empty list is a valid answer.',
        ...knobs,
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify(
        { findings: input.findings, snapshot: input.snapshot ?? null, allowedKnobs: Object.keys(TUNABLES) },
        null,
        2,
      ),
    },
  ];
}
