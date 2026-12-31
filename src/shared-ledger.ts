// PURPOSE: Shared ledger map and learning bus for project cgahfflzotplqsanetbb.
/**
 * Shared ledger map and learning bus for project cgahfflzotplqsanetbb.
 *
 * Honeycomb decides and dispatches; the keeper executes. Every win or loss
 * writes a cause and lesson. The aggregator turns lessons into shared rules and
 * indicators. Every project cites a shared rule before it acts. A write that is
 * never read, or a read that was never written, is a FAILED contract check.
 */
export type LedgerStatus = 'LIVE' | 'PARTIAL' | 'NOT BUILT' | 'FAILED';
export type Outcome = 'win' | 'loss';
export interface ProjectLedger { project: string; role: string; writes: string[]; reads: string[]; status: LedgerStatus; }
export interface Lesson { project: string; outcome: Outcome; cause: string; lesson: string; source: string; readAtPt: string; payload?: Record<string, unknown>; }
export interface SharedRule { ruleKey: string; rule: string; version: number; cause: string; lesson: string; updatedAt: string; }
export interface Indicator { indicatorKey: string; value: Record<string, number>; source: string; readAtPt: string; }

export const PROJECT_LEDGER: readonly ProjectLedger[] = [
  { project: 'aave-keeper-base', role: 'executes liquidations and proves payout', writes: ['project_events', 'shared_lessons', 'shared_runbook', 'shared_project_registry', 'success_log', 'money_ledger', 'fee_ledger', 'shared_rule_citations'], reads: ['shared_rules', 'shared_indicators', 'project_instructions', 'project_events', 'shared_lessons'], status: 'PARTIAL' },
  { project: 'Honeycomb', role: 'decides and dispatches council work', writes: ['project_events', 'shared_lessons', 'project_instructions', 'council_proposals', 'council_votes', 'shared_rules', 'shared_indicators'], reads: ['project_events', 'brain_memory', 'shared_runbook', 'shared_project_registry', 'shared_lessons', 'shared_rules', 'shared_rule_citations'], status: 'PARTIAL' },
  { project: 'chronos-console', role: 'operator console and status', writes: ['project_events', 'shared_lessons'], reads: ['shared_rules', 'shared_indicators', 'shared_runbook', 'money_ledger', 'fee_ledger', 'success_log', 'council_proposals', 'council_votes'], status: 'NOT BUILT' },
  { project: 'chronos-arb-contracts', role: 'arbitrage contracts', writes: ['project_events', 'shared_lessons'], reads: ['shared_rules', 'shared_indicators', 'shared_runbook'], status: 'NOT BUILT' },
  { project: 'property leads', role: 'property lead intake', writes: ['project_events', 'shared_lessons'], reads: ['shared_rules', 'shared_runbook'], status: 'NOT BUILT' },
  { project: 'honeycomb-research', role: 'research and evidence', writes: ['project_events', 'shared_lessons', 'brain_memory'], reads: ['shared_rules', 'shared_runbook', 'project_events'], status: 'NOT BUILT' },
  { project: 'cloud-brain', role: 'AI brain, MCP and cron checks', writes: ['project_events', 'shared_lessons', 'brain_memory', 'shared_rule_citations'], reads: ['shared_rules', 'shared_indicators', 'project_events', 'shared_runbook'], status: 'PARTIAL' },
  { project: 'relay', role: 'keeper webhook and status relay', writes: ['project_events'], reads: ['shared_rules', 'project_instructions'], status: 'PARTIAL' },
];

export const SHARED_TABLES = ['project_events', 'brain_memory', 'shared_runbook', 'shared_project_registry', 'shared_lessons', 'shared_rules', 'shared_indicators', 'shared_rule_citations'] as const;

function req(label: string, value: string): string {
  const text = value.trim();
  if (text === '') throw new Error(`${label} is required and must not be empty`);
  return text;
}

/** Contract check: every write has a reader and every read has a writer. */
export function checkLedgerContract(projects: readonly ProjectLedger[] = PROJECT_LEDGER): string[] {
  const errors: string[] = [];
  const writers = new Map<string, string[]>();
  const readers = new Map<string, string[]>();
  for (const row of projects) {
    for (const table of row.writes) writers.set(table, [...(writers.get(table) ?? []), row.project]);
    for (const table of row.reads) readers.set(table, [...(readers.get(table) ?? []), row.project]);
  }
  for (const [table, sources] of writers) {
    if ((readers.get(table) ?? []).length === 0) errors.push(`write never read: ${table} written by ${sources.join(', ')}`);
  }
  for (const [table, sinks] of readers) {
    if ((writers.get(table) ?? []).length === 0) errors.push(`read never written: ${table} read by ${sinks.join(', ')}`);
  }
  return errors;
}

/** Validates one win or loss lesson from any project. */
export function recordLesson(lesson: Lesson): Lesson {
  req('project', lesson.project);
  if (lesson.outcome !== 'win' && lesson.outcome !== 'loss') throw new Error('outcome must be win or loss');
  req('cause', lesson.cause);
  req('lesson', lesson.lesson);
  req('source', lesson.source);
  req('readAtPt', lesson.readAtPt);
  if (!/PT$/.test(lesson.readAtPt) && !/-08:00|-07:00|PST|PDT/.test(lesson.readAtPt)) throw new Error('readAtPt must be a Pacific time');
  return { ...lesson, cause: lesson.cause.trim(), lesson: lesson.lesson.trim() };
}

/** Aggregator: lessons update shared rules and indicators. Later lessons raise the version. */
export function aggregateLearning(lessons: readonly Lesson[], existingRules: readonly SharedRule[] = [], existingIndicators: readonly Indicator[] = []): { rules: SharedRule[]; indicators: Indicator[] } {
  const rules = new Map(existingRules.map((rule) => [rule.ruleKey, { ...rule }]));
  const indicators = new Map(existingIndicators.map((row) => [row.indicatorKey, { ...row }]));
  const counts = { win: 0, loss: 0 };
  for (const raw of lessons) {
    const lesson = recordLesson(raw);
    counts[lesson.outcome] += 1;
    const ruleKey = `${lesson.project}:${lesson.outcome}:${lesson.cause.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`;
    const old = rules.get(ruleKey);
    rules.set(ruleKey, { ruleKey, rule: lesson.lesson, version: old === undefined ? 1 : old.version + 1, cause: lesson.cause, lesson: lesson.lesson, updatedAt: lesson.readAtPt });
  }
  const last = lessons[lessons.length - 1];
  indicators.set('lessons:win', { indicatorKey: 'lessons:win', value: { count: counts.win }, source: 'shared_lessons', readAtPt: last?.readAtPt ?? '' });
  indicators.set('lessons:loss', { indicatorKey: 'lessons:loss', value: { count: counts.loss }, source: 'shared_lessons', readAtPt: last?.readAtPt ?? '' });
  return { rules: [...rules.values()], indicators: [...indicators.values()] };
}

/** A project must cite at least one shared rule with source and time before it acts. */
export function citeRules(project: string, rules: readonly SharedRule[], readAtPt: string, actionRef: string): { ok: true; citations: Array<{ project: string; ruleKey: string; readAtPt: string; actionRef: string }> } | { ok: false; reason: string } {
  if (rules.length === 0) return { ok: false, reason: `FAILED ${project}: no shared rule read before acting` };
  if (readAtPt.trim() === '' || actionRef.trim() === '') return { ok: false, reason: `FAILED ${project}: citation needs read time and action ref` };
  return { ok: true, citations: rules.map((rule) => ({ project, ruleKey: rule.ruleKey, readAtPt, actionRef })) };
}
