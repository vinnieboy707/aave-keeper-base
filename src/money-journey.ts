// PURPOSE: Money journey stages: one path for a dollar from discovery to a booked profit.
/**
 * Money journey stages: one path for a dollar from discovery to a booked profit.
 *
 * Each stage change carries a source and Pacific read time. A missed
 * opportunity carries the missed profit, the reason, the cost, the owner of the
 * fix and the next step to capture it. A failed read is FAILED, never zero.
 */
export type StageId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7';
export type BuildStatus = 'BUILT' | 'PARTIAL' | 'NOT BUILT';

export interface JourneyStage {
  id: StageId;
  name: string;
  status: BuildStatus;
  code: string;
  table: string;
  alert: string;
  test: string;
}

export const MONEY_JOURNEY: readonly JourneyStage[] = [
  { id: 'S1', name: 'discovery', status: 'BUILT', code: 'src/ws-watch.ts, src/triggers.ts', table: 'public.project_events', alert: 'src/alerts.ts sendAlert', test: 'tests/startup.test.ts, tests/watch-mainnet-output.test.ts' },
  { id: 'S2', name: 'solidifying', status: 'PARTIAL', code: 'src/sizing.ts sizeTrade, src/liquidation-math.ts sizeLiquidation, src/policy.ts evaluate, src/profit-floor.ts, src/v3-math.ts quotePath, contracts/UniversalExecutor.sol chooseLender', table: 'public.attempt_fee_ledger (attempt)', alert: 'src/alerts.ts sendAlert', test: 'tests/policy.test.ts, tests/route-plan.test.ts' },
  { id: 'S3', name: 'approval', status: 'PARTIAL', code: 'src/policy.ts evaluate, src/caps.ts, src/first-send-rehearsal.ts, src/supabase.ts readCouncilTradeApproval wired in src/index.ts', table: 'public.project_events', alert: 'src/alerts.ts sendAlert', test: 'tests/policy.test.ts, tests/first-send-rehearsal.test.ts, tests/supabase.test.ts, tests/end-to-end.test.ts' },
  { id: 'S4', name: 'execution', status: 'PARTIAL', code: 'src/execute.ts sendAndCharge, contracts/UniversalExecutor.sol executePlan; live send not made', table: 'public.attempt_fee_ledger', alert: 'src/alerts.ts sendAlert', test: 'contracts/test/UniversalExecutor.t.sol, tests/first-send-rehearsal.test.ts' },
  { id: 'S5', name: 'confirmation', status: 'PARTIAL', code: 'src/execute.ts sendAndCharge receipt wait, src/outcome-logs.ts writeSuccess', table: 'public.success_log', alert: 'src/alerts.ts sendAlert', test: 'tests/outcome-logs.test.ts, tests/execute.test.ts' },
  { id: 'S6', name: 'proof the money is mine', status: 'PARTIAL', code: 'src/payout.ts verifyPayout/bookedProfit, src/payout-report.ts buildPayoutRow/writePayoutRow, src/fee-ledger.ts writeSendFeeLedger', table: 'public.fee_ledger', alert: 'src/alerts.ts sendAlert', test: 'tests/payout.test.ts, tests/fee-ledger.test.ts' },
  { id: 'S7', name: 'log and learn', status: 'PARTIAL', code: 'src/outcome-logs.ts writeSuccess/writeMoney, src/replay.ts ReplayBook, scripts/replay.ts', table: 'public.success_log, public.money_ledger, public.attempt_fee_ledger', alert: 'src/alerts.ts sendAlert', test: 'tests/outcome-logs.test.ts, tests/replay.test.ts, tests/replay-loop.test.ts' },
];

export interface StageChange {
  from: StageId | 'START' | 'END';
  to: StageId | 'END';
  subject: string;
  source: string;
  readAt: string;
  detail?: string;
}

export interface MissedOpportunity {
  subject: string;
  missedProfitUsd: string;
  reason: string;
  costUsd: string;
  owner: string;
  nextStep: string;
  source: string;
  readAtPt: string;
}

function required(label: string, value: string): string {
  const text = value.trim();
  if (text === '') throw new Error(`${label} is required and must not be empty`);
  return text;
}

/** Alert text for a stage change. Every change is reported, including forward moves. */
export function stageChangeAlert(change: StageChange): { event: 'stage_change'; message: string; from: string; to: string; source: string; read_at_pt: string } {
  const subject = required('subject', change.subject);
  const source = required('source', change.source);
  const readAt = required('readAt', change.readAt);
  const when = pacificTime(readAt);
  const suffix = change.detail === undefined || change.detail.trim() === '' ? '' : `: ${change.detail.trim()}`;
  return {
    event: 'stage_change',
    message: `STAGE ${change.from} -> ${change.to} ${subject}${suffix} (source ${source}, ${when})`,
    from: change.from,
    to: change.to,
    source,
    read_at_pt: when,
  };
}

/**
 * Alert for a missed opportunity. Every field is required: missed profit,
 * reason, cost, fix owner and the next capture step. A blank field is refused.
 */
export function missedOpportunityAlert(input: MissedOpportunity): { event: 'missed_opportunity'; message: string; missed_profit_usd: string; reason: string; cost_usd: string; owner: string; next_step: string; source: string; read_at_pt: string } {
  const subject = required('subject', input.subject);
  const profit = required('missedProfitUsd', input.missedProfitUsd);
  const reason = required('reason', input.reason);
  const cost = required('costUsd', input.costUsd);
  const owner = required('owner', input.owner);
  const nextStep = required('nextStep', input.nextStep);
  const source = required('source', input.source);
  const when = pacificTime(required('readAtPt', input.readAtPt));
  return {
    event: 'missed_opportunity',
    message: `MISSED ${subject}: profit $${profit} lost; reason: ${reason}; cost $${cost}; owner: ${owner}; next step: ${nextStep} (source ${source}, ${when})`,
    missed_profit_usd: profit,
    reason,
    cost_usd: cost,
    owner,
    next_step: nextStep,
    source,
    read_at_pt: when,
  };
}

function pacificTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error('readAt is not a valid time');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} ${get('timeZoneName')}`;
}
