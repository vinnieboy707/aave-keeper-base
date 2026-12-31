// PURPOSE: Loud reporting when a fault is past what auto-healing can fix.
/**
 * Loud reporting when a fault is past what auto-healing can fix.
 *
 * Every report is one named line in the ledger, one high-priority alert to
 * Chenzo (the ntfy channel when it is configured), and, for a fault on the
 * lender or chain side, a ready-to-send draft file. A draft is never sent to a
 * lender without Chenzo's yes, and nothing in this module signs or sends a
 * transaction.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { alertConfigFromEnv, sendAlert } from './alerts.js';
import { log, redactSecrets } from './logger.js';

export type FaultSide = 'chenzo' | 'lender' | 'venue' | 'chain';

/** Refusal and failure codes that mean an auto-heal rule has reached its limit. */
export const PAST_AUTO_HEAL_CODES: readonly string[] = [
  'death_loop',
  'fallback_bounce',
  'no_supervisor',
  'keeper_alive',
  'no_next_host',
  'next_host_down',
  'resend_failed',
];

export interface PastAutoHealInput {
  name: string;
  rule: string;
  code: string;
  message: string;
  evidence: Record<string, string | number | boolean>;
  side: FaultSide;
  recipient?: string;
  at?: number;
}

export interface PastAutoHealAlert {
  level: 'warn' | 'error';
  message: string;
  priority?: number;
  meta?: Record<string, unknown>;
}

export interface PastAutoHealDeps {
  /** Alert sender; tests inject a fake and never reach the network. */
  sendAlert?: (event: PastAutoHealAlert) => Promise<void>;
  /** Clock; tests pin it for a deterministic file name. */
  now?: () => number;
  /** Ledger path; state/ unless a test or caller names one. */
  ledgerPath?: string;
  /** Draft directory; reports/lenders/ unless a test names one. */
  draftDir?: string;
}

export interface PastAutoHealResult {
  reported: boolean;
  ledgerPath: string;
  draftPath?: string;
  alertOk: boolean;
  alertError?: string;
  line: string;
}

const SIDES: readonly FaultSide[] = ['chenzo', 'lender', 'venue', 'chain'];
const DEFAULT_LEDGER = 'state/auto-heal-reports.jsonl';
const DEFAULT_DRAFT_DIR = 'reports/lenders';

/** The calendar date in California time, YYYY-MM-DD. */
export function ptDate(at: number): string {
  if (!Number.isFinite(at)) throw new Error('past-auto-heal: at must be a finite epoch time');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(at));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** A file-safe lower-case name. */
export function slug(text: string): string {
  const out = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out === '' ? 'fault' : out.slice(0, 80);
}

function requireText(value: string, field: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed === '') throw new Error(`past-auto-heal: ${field} is required`);
  return trimmed;
}

function ensureParent(path: string): void {
  const dir = dirname(path);
  if (dir !== '' && dir !== '.') mkdirSync(dir, { recursive: true });
}

function ptTime(at: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date(at));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

function safeEvidence(evidence: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(evidence)) {
    out[key] = typeof value === 'string' ? redactSecrets(value) : value;
  }
  return out;
}

function draftFor(input: PastAutoHealInput, line: string, at: number): string {
  const recipient = input.recipient?.trim() || input.name;
  const evidence = Object.entries(input.evidence)
    .map(([key, value]) => `- ${key}: ${String(value)}`)
    .join('\n');
  return [
    `# Ready-to-send report: ${input.name}`,
    '',
    'DRAFT — NOT SENT. Needs Chenzo\'s yes before any send.',
    '',
    `- To: ${recipient}`,
    `- Side: ${input.side}`,
    `- Subject: ${input.name}: question on the flash-loan requirement / fee (task m356)`,
    `- Prepared: ${ptTime(at)} PT`,
    '',
    '## What we observed',
    '',
    line,
    '',
    evidence === '' ? '- no evidence fields' : evidence,
    '',
    '## Why auto-healing stopped',
    '',
    `Rule \`${input.rule}\` stopped with code \`${input.code}\`. The condition is past what the keeper can resolve without a person or a documented answer from the venue.`,
    '',
    '## What we ask',
    '',
    '1. Please confirm the exact flash-loan fee formula (in basis points or the token formula) and the live on-chain getter or storage field that returns it.',
    '2. Please state the repayment mechanism, callback signature, receiver restriction and cap for this entry point, if any part is missing from the public documentation.',
    '3. Please point us to the canonical page URL so the repository canon can cite it with a read time.',
    '',
    '## Record',
    '',
    `- Repository: vinnieboy707/aave-keeper-base`,
    `- Recorded at: ${ptTime(at)} PT (${new Date(at).toISOString()})`,
    `- Evidence line: ${line}`,
    '- No transaction was sent and no funds moved.',
    '',
  ].join('\n');
}

async function defaultSendAlert(event: PastAutoHealAlert): Promise<void> {
  await sendAlert(alertConfigFromEnv(), event);
}

/**
 * Report a fault that is past auto-healing. The ledger and the lender draft
 * always happen, even when the alert channel is down; a failed alert is
 * returned as `alertOk: false` with the reason, never swallowed.
 */
export async function reportPastAutoHeal(
  input: PastAutoHealInput,
  deps: PastAutoHealDeps = {},
): Promise<PastAutoHealResult> {
  const name = requireText(input.name, 'name');
  const rule = requireText(input.rule, 'rule');
  const code = requireText(input.code, 'code');
  const message = requireText(input.message, 'message');
  if (!SIDES.includes(input.side)) {
    throw new Error(`past-auto-heal: side must be one of ${SIDES.join(', ')}`);
  }
  const now = deps.now ?? Date.now;
  const at = input.at ?? now();
  if (!Number.isFinite(at)) throw new Error('past-auto-heal: at must be a finite epoch time');

  const evidence = safeEvidence(input.evidence);
  const evidenceText = redactSecrets(JSON.stringify(evidence));
  const line = redactSecrets(
    `PAST AUTO-HEAL: ${name} code=${code} rule=${rule} side=${input.side} at ${ptTime(at)} PT — ${message} evidence=${evidenceText}`,
  );
  const ledgerPath = deps.ledgerPath ?? DEFAULT_LEDGER;
  ensureParent(ledgerPath);
  const row = {
    at,
    atPt: ptTime(at),
    name,
    rule,
    code,
    message: redactSecrets(message),
    evidence,
    side: input.side,
    recipient: input.recipient?.trim() || name,
    line,
  };
  appendFileSync(ledgerPath, `${JSON.stringify(row)}\n`, { mode: 0o600 });

  let draftPath: string | undefined;
  if (input.side !== 'chenzo') {
    const draftDir = deps.draftDir ?? DEFAULT_DRAFT_DIR;
    mkdirSync(draftDir, { recursive: true });
    draftPath = join(draftDir, `${slug(name)}-${ptDate(at)}.md`);
    writeFileSync(draftPath, draftFor(input, line, at), { mode: 0o600 });
  }

  let alertOk = false;
  let alertError: string | undefined;
  const send = deps.sendAlert ?? defaultSendAlert;
  try {
    await send({
      level: 'error',
      priority: 5,
      message: line,
      meta: {
        source: 'past-auto-heal',
        name,
        rule,
        code,
        side: input.side,
        recipient: input.recipient?.trim() || name,
        atPt: ptTime(at),
      },
    });
    alertOk = true;
  } catch (err) {
    alertError = redactSecrets(err instanceof Error ? err.message : String(err));
    log.error('PAST AUTO-HEAL alert failed; ledger row and draft are still written', {
      code,
      rule,
      recipient: input.recipient?.trim() || name,
      error: alertError,
    });
  }

  return {
    reported: true,
    ledgerPath,
    ...(draftPath === undefined ? {} : { draftPath }),
    alertOk,
    ...(alertError === undefined ? {} : { alertError }),
    line,
  };
}
