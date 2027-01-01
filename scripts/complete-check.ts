// PURPOSE: Operator script that runs complete check for aave-keeper-base.
/**
 * Completeness check (m353).
 *
 *   npm run check:complete
 *   tsx scripts/complete-check.ts --root <scratch copy>
 *
 * Chenzo's rule: a thing is complete only when it is as complete as it can
 * get. Nothing is left that can be done to finish it. If anything can still be
 * completed, it is not complete. A completion claim is refused when it still
 * lists an open item that needs no Chenzo key, money, signature or decision
 * and no live fact outside reach.
 *
 * Where the repo records task status, this check enforces the rule:
 *   1. AGENTS.md and the handoff kit block (.agents/AGENTS-BLOCK.md) must hold
 *      the exact rule text;
 *   2. OPEN-WORK.json items with state "done": the next field (and any
 *      remaining list) must be "none" or every listed item must carry a gate:
 *      Chenzo's key, money, signature or decision, or a live fact outside
 *      reach;
 *   3. handoff/log/*.md entries with a "- done:" line, written on or after the
 *      rule timestamp: the next field must be "none" or every listed item must
 *      carry a gate. Older entries are immutable history and are counted as
 *      legacy, never edited;
 *   4. docs/CHANGELOG.md sections that claim complete/done/finished and list a
 *      remaining/still open/next item: each listed item must carry a gate;
 *   5. completion reports under docs/audit/*.md (title or file name names
 *      completeness): every row or bullet in a still-open/remaining section
 *      must carry a gate; a Needs column, when present, must be one of the
 *      five gate codes or say none with no item;
 *   6. done OPEN-WORK.json rows closed at or after STRICT_CHECK_SINCE: the
 *      proof must state exit 0, every test passed, strict lint clean, strict
 *      TypeScript clean and strict Python clean. Older rows are legacy history.
 *
 * The gate matcher runs a canary on every run. If it accepts a doable item or
 * misses a gated one, the check fails with "weakened", so a weakened check
 * cannot pass by accident. Read only; needs no key, no network, no env value.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const RULE_TEXT =
  "A thing is complete only when nothing can still be done, its full check ran on the current code and exited 0, and every test passed with strict lint, strict TypeScript and strict Python clean (each where used); a skipped, failed or stale check means not complete. Before you write complete, done or finished, list each remaining item and show it needs only Chenzo's key, money, signature, decision or a live fact outside reach; do every other item first.";

/** A done OPEN-WORK row closed at or after this UTC time must carry the strict check proof. */
export const STRICT_CHECK_SINCE = '2027-01-01T00:00:00Z';

/** Every clause the proof of a completion claim must show. */
export const STRICT_PROOF_CLAUSES: ReadonlyArray<readonly [string, RegExp]> = [
  ['exit 0', /\bexit(?:ed)?(?:\s+code)?\s*(?:is\s+|of\s+|:\s*)?0\b/i],
  ['every test passed', /\b(?:every|all(?:\s+\d+)?)\s+tests?\b[^.;\n]{0,60}\b(?:pass(?:ed|es)?|ok|green)\b|\b\d+\s*(?:\/\s*\d+\s*)?(?:tests?\s+)?pass(?:ed|es)?\b/i],
  ['strict lint', /\b(?:strict\s+lint|(?:eslint|lint|ruff|flake8)\b[^.;\n]{0,60}\b(?:pass(?:ed|es)?|clean|ok|exit(?:ed)?\s+0|0 warnings?))\b/i],
  ['strict TypeScript', /\b(?:strict\s+typescript|(?:typecheck|type[ -]?check|tsc)\b[^.;\n]{0,60}\b(?:pass(?:ed|es)?|clean|ok|exit(?:ed)?\s+0|0 errors?))\b/i],
  ['strict Python', /\b(?:strict\s+python|python3?\s+-X\s+dev[^\n]{0,80}-W\s+error)\b/i],
];

const STRICT_PROOF_CANARY = 'npm run verify exit 0: all tests passed, strict lint clean, strict TypeScript clean, strict Python clean';
const STRICT_PROOF_WEAK = 'done; it runs';

/** Returns the clauses a completion proof does not show; empty means the proof is complete. */
export function strictProofProblems(text: string | undefined): string[] {
  if (typeof text !== 'string' || text.trim() === '') {
    return ['proof is empty; it must state exit 0, every test passed, strict lint clean, strict TypeScript clean and strict Python clean'];
  }
  return STRICT_PROOF_CLAUSES.filter(([, pattern]) => !pattern.test(text)).map(([name]) => `proof does not show ${name}`);
}

function strictProofWeakened(): string | undefined {
  if (strictProofProblems(STRICT_PROOF_CANARY).length > 0) return 'strict proof matcher rejected a complete proof';
  if (strictProofProblems(STRICT_PROOF_WEAK).length === 0) return 'strict proof matcher accepted a weak proof';
  return undefined;
}

/** The rule applies to handoff entries written at or after this UTC time. */
export const RULE_SINCE = '2026-12-25T13:00:00Z';

export type Gate = 'chenzo-key' | 'chenzo-money' | 'chenzo-signature' | 'chenzo-decision' | 'live-fact';

export const GATE_CODES: readonly Gate[] = [
  'chenzo-key',
  'chenzo-money',
  'chenzo-signature',
  'chenzo-decision',
  'live-fact',
];

const GATE_PATTERNS: ReadonlyArray<readonly [Gate, RegExp]> = [
  [
    'chenzo-key',
    /\b(?:chenzo(?:'s)?|owner(?:'s)?|cold owner(?:'s)?|deploy|operator|api|private|wallet|signer)\s+key(?:s|pair)?\b|\bchenzo\b[^.;\n]{0,50}\bkeys?\b|\b(?:needs?|requires?|only|waiting on|blocked (?:on|by))\b[^.;\n]{0,80}\b(?:keys?|keypair|keystore|wallet|secret|token|credential)s?\b/i,
  ],
  [
    'chenzo-money',
    /\b(?:chenzo(?:'s)?|owner(?:'s)?)\s+(?:money|funds?|gas|balance)\b|\b(?:needs?|requires?|only|waiting on|blocked (?:on|by))\b[^.;\n]{0,80}\b(?:money|funds?|funding|gas|top.?up|balance)\b|\bfund (?:the|it|chenzo|above)\b|\bdeploy\b[^.;\n]{0,30}\bgas\b/i,
  ],
  [
    'chenzo-signature',
    /\b(?:chenzo(?:'s)?|owner(?:'s)?|cold owner(?:'s)?)\s+(?:signature|sign(?:ed|ing)?|tx|transaction|call)\b|\b(?:needs?|requires?|only|waiting on|blocked (?:on|by))\b[^.;\n]{0,80}\bsign(?:ature|ed|ing)?\b|\bowner[- ]only\b|\bcold owner\b|\bmultisig\b|\bsignature\b/i,
  ],
  [
    'chenzo-decision',
    /\b(?:chenzo(?:'s)?|owner(?:'s)?)\s+(?:decision|decides?|approval|approves?|yes|choice|allows?|allowing|reviews?|confirms?|chooses?|written order|orders?)\b|\b(?:needs?|requires?|only|waiting on|blocked (?:on|by))\b[^.;\n]{0,80}\b(?:decision|decide|approval|approve|yes|written order)\b|\bchenzo\b[^.;\n]{0,50}\b(?:decides?|chooses?|approves?|confirms?|orders?|reviews?)\b|\bdeploy (?:approval|yes)\b|\bapprove (?:the |an? )?(?:deploy|arbitrum|base|mainnet)\b/i,
  ],
  [
    'live-fact',
    /\blive facts?\b|\boutside reach\b|\blive (?:facts?|host|chain|rpc|address|addresses|state|data|network)\b|\b(?:not|never) (?:available|reachable|confirmed) (?:here|in this (?:workspace|sandbox)|in the repo)\b|\bnot in (?:the repo|this repo)\b/i,
  ],
];

/** Returns the Chenzo or live-fact gate an item names, or null when it is doable now. */
export function gateFor(text: string): Gate | null {
  for (const [gate, pattern] of GATE_PATTERNS) {
    if (pattern.test(text)) return gate;
  }
  if (/\bchenzo\b/i.test(text)) {
    if (/\b(?:keys?|secrets?|signer|loads?|saves?|sets?|keystore|deploy key)\b/i.test(text)) return 'chenzo-key';
    if (/\b(?:money|funds?|funding|top.?up|gas|balance)\b/i.test(text)) return 'chenzo-money';
    if (/\b(?:signs?|signature|signing|owner)\b/i.test(text)) return 'chenzo-signature';
    return 'chenzo-decision';
  }
  return null;
}

/** None-like remaining text: nothing left to do. */
export function noneLike(text: string): boolean {
  const clean = text.trim().replace(/[.\s]+$/, '').toLowerCase();
  if (clean === '' || clean === 'none' || clean === 'done' || clean === 'closed' || clean === 'complete') return true;
  if (/^(?:none|done|closed|complete)[.;:,]/.test(clean)) return true;
  return /^(no (?:code |further |other |remaining )?action(?: remains)?|no further (?:action|work|step)|nothing (?:left|remains|to do)|no remaining|no open|all closed|not applicable|n\/a)\b/.test(clean);
}

interface GateCanary {
  text: string;
  want: boolean;
  label: string;
}

const CANARIES: readonly GateCanary[] = [
  { label: 'doable docs fix', text: 'Fix the docs and add a test for the new flag', want: false },
  { label: 'doable push', text: 'push the amended commit to main and run verify', want: false },
  { label: 'doable review', text: 'Review the UNKNOWN rows and update the table', want: false },
  { label: 'chenzo key', text: "needs Chenzo's key before the check can run", want: true },
  { label: 'chenzo money', text: 'needs money to fund the deployer before the send', want: true },
  { label: 'chenzo signature', text: 'needs the cold owner signature for the owner call', want: true },
  { label: 'chenzo decision', text: 'needs Chenzo decision on the bribe route', want: true },
  { label: 'live fact', text: 'needs a live fact outside reach from the chain', want: true },
];

/** True when the gate matcher accepts doable work or misses a gated item. */
export function gateWeakened(matcher: (text: string) => Gate | null): string | undefined {
  for (const canary of CANARIES) {
    const got = matcher(canary.text);
    const accepted = got !== null;
    if (accepted !== canary.want) {
      return `gate matcher ${canary.want ? 'missed' : 'accepted'} the canary "${canary.label}" (${canary.text})`;
    }
  }
  return undefined;
}

export interface CompletenessInput {
  agents: string | undefined;
  block: string | undefined;
  openWorkText: string | undefined;
  handoffEntries: readonly { file: string; text: string }[];
  changelog: string | undefined;
  auditDocs: readonly { file: string; text: string }[];
}

export interface CompletenessSummary {
  problems: string[];
  doneRowsChecked: number;
  handoffChecked: number;
  handoffLegacy: number;
  changelogSectionsChecked: number;
  auditDocsChecked: number;
}

function parseTime(iso: string): number {
  return Date.parse(iso);
}

/** The listed remaining item must be none-like or carry a Chenzo or live-fact gate. */
export function remainingProblems(where: string, text: string, matcher: (text: string) => Gate | null): string[] {
  const trimmed = text.trim();
  if (trimmed === '' || noneLike(trimmed)) return [];
  if (matcher(trimmed) !== null) return [];
  return [`${where}: open item can be done now without Chenzo or a live fact: "${trimmed}"`];
}

interface OpenWorkItem {
  id?: unknown;
  state?: unknown;
  closed?: unknown;
  proof?: unknown;
  next?: unknown;
  remaining?: unknown;
}

function validateOpenWork(text: string, matcher: (text: string) => Gate | null): { problems: string[]; checked: number } {
  const problems: string[] = [];
  let checked = 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // strict: the parse error is returned as a named problem, so it is printed loudly
    return { problems: [`OPEN-WORK.json: does not parse: ${error instanceof Error ? error.message : String(error)}`], checked };
  }
  const items = (parsed as { items?: unknown }).items;
  if (!Array.isArray(items)) return { problems: ['OPEN-WORK.json: no items array'], checked };
  for (const raw of items) {
    const item = raw as OpenWorkItem;
    if (item.state !== 'done') continue;
    checked += 1;
    const id = typeof item.id === 'string' ? item.id : '<item with no id>';
    const where = `OPEN-WORK.json item ${id} (done)`;
    const closedAt = typeof item.closed === 'string' ? parseTime(item.closed) : Number.NaN;
    if (!Number.isNaN(closedAt) && closedAt >= parseTime(STRICT_CHECK_SINCE)) {
      const proof = typeof item.proof === 'string' ? item.proof : undefined;
      for (const problem of strictProofProblems(proof)) problems.push(`${where} proof (strict complete rule): ${problem}`);
    }
    if (typeof item.next === 'string') problems.push(...remainingProblems(`${where} next`, item.next, matcher));
    if (Array.isArray(item.remaining)) {
      for (const entry of item.remaining) {
        if (typeof entry === 'string') {
          const text = entry.trim();
          if (text === '' || noneLike(text)) continue;
          if (matcher(text) === null) problems.push(`${where} remaining: open item can be done now without Chenzo or a live fact: "${text}"`);
        } else if (entry !== null && typeof entry === 'object') {
          const obj = entry as { item?: unknown; needs?: unknown };
          const itemText = typeof obj.item === 'string' ? obj.item.trim() : '';
          const needs = typeof obj.needs === 'string' ? obj.needs.trim() : '';
          if (itemText === '' || noneLike(itemText)) continue;
          if (needs === '') {
            if (matcher(itemText) === null) problems.push(`${where} remaining: "${itemText}" has no needs gate`);
          } else if (!(GATE_CODES as readonly string[]).includes(needs)) {
            problems.push(`${where} remaining: "${itemText}" has needs "${needs}", not one of ${GATE_CODES.join(', ')}`);
          }
        }
      }
    }
  }
  return { problems, checked };
}

export function parseHandoff(text: string): { at: string; done: string; next: string; item: string } | undefined {
  const header = /^## (\S+) · agent: \S+ · device: \S+ · item: (\S*) · branch: \S+\s*$/m.exec(text);
  if (header === null) return undefined;
  const done = /^- done: (.+)$/m.exec(text);
  if (done === null) return undefined;
  const next = /^- next: (.+)$/m.exec(text);
  return { at: header[1] ?? '', done: done[1] ?? '', next: next?.[1] ?? '', item: header[2] ?? '' };
}

/** Done OPEN-WORK item ids whose current next field closes the item. */
function closedOpenWorkItems(text: string | undefined): Set<string> {
  const closed = new Set<string>();
  if (text === undefined) return closed;
  try {
    const parsed = JSON.parse(text) as { items?: unknown };
    if (!Array.isArray(parsed.items)) return closed;
    for (const raw of parsed.items) {
      if (raw === null || typeof raw !== 'object') continue;
      const item = raw as OpenWorkItem;
      if (item.state !== 'done' || typeof item.id !== 'string' || typeof item.next !== 'string') continue;
      if (noneLike(item.next)) closed.add(item.id);
    }
  } catch (error) {
    // strict: OPEN-WORK parse failure is reported by validateOpenWork; no item is treated as closed here
    void error;
  }
  return closed;
}

function validateHandoff(
  entries: readonly { file: string; text: string }[],
  matcher: (text: string) => Gate | null,
  closedItems: ReadonlySet<string> = new Set<string>(),
): { problems: string[]; checked: number; legacy: number } {
  const problems: string[] = [];
  let checked = 0;
  let legacy = 0;
  for (const entry of entries) {
    const parsed = parseHandoff(entry.text);
    if (parsed === undefined) continue;
    const at = parseTime(parsed.at);
    if (Number.isNaN(at)) {
      problems.push(`handoff/log/${entry.file}: done entry has an unreadable time "${parsed.at}"`);
      continue;
    }
    if (at < parseTime(RULE_SINCE)) {
      legacy += 1;
      continue;
    }
    checked += 1;
    // A later OPEN-WORK close supersedes the old follow-up text left in an immutable handoff entry.
    if (parsed.item !== '' && closedItems.has(parsed.item)) continue;
    problems.push(...remainingProblems(`handoff/log/${entry.file} (done, next)`, parsed.next, matcher));
  }
  return { problems, checked, legacy };
}

/** Strips negated completion words; a positive completion word left is a claim. */
export function claimsComplete(text: string): boolean {
  const stripped = text.replace(
    /\b(?:not|never|isn'?t|is not|was not|no longer|without)\s+(?:yet\s+)?(?:complete|completed|done|finished)\b|\bincomplete\b|\bunfinished\b|\bopen,\s*not\s+done\b|\bremains?\s+open\b|\bstill\s+open\b|\bPENDING_VERIFY\b/gi,
    ' ',
  );
  return /\b(?:complete|completed|done|finished)\b/i.test(stripped);
}

function validateChangelog(text: string, matcher: (text: string) => Gate | null): { problems: string[]; sections: number } {
  const problems: string[] = [];
  let sections = 0;
  const lines = text.split('\n');
  let heading = '';
  let body: string[] = [];
  const flush = (): void => {
    if (heading === '' || body.length === 0) return;
    const section = body.join('\n');
    if (!claimsComplete(`${heading}\n${section}`)) return;
    const itemLines: string[] = [];
    for (const line of body) {
      const match = /^\s*(?:[-*]|\d+\.)?\s*(?:\*\*)?(?:still open|remaining|open items?|left to do|todo|to do|next)(?:\*\*)?\s*[:\-]\s*(.+)$/i.exec(line);
      if (match !== null) itemLines.push(match[1] ?? '');
    }
    if (itemLines.length === 0) return;
    sections += 1;
    for (const itemText of itemLines) {
      problems.push(...remainingProblems(`docs/CHANGELOG.md section "${heading}"`, itemText, matcher));
    }
  };
  for (const line of lines) {
    if (/^## /.test(line)) {
      flush();
      heading = line.replace(/^## /, '').trim();
      body = [];
    } else if (heading !== '') {
      body.push(line);
    }
  }
  flush();
  return { problems, sections };
}

function cellsOf(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return undefined;
  return trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isSeparator(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/** Open items in a completion audit report. */
export function validateAuditDoc(
  file: string,
  text: string,
  matcher: (text: string) => Gate | null,
): { problems: string[]; checked: boolean } {
  const problems: string[] = [];
  const lines = text.split('\n');
  const title = lines.find((line) => /^# /.test(line)) ?? '';
  if (!/\b(?:complete|completeness|completion|done|finished)\b/i.test(`${file} ${title}`)) {
    return { problems, checked: false };
  }
  const OPEN_SECTION = /\b(still open|remaining|open items?|what remains|what is left|left to do|not done|todo|to do)\b/i;
  let section = '';
  let tableHeader: string[] | undefined;
  let needsIndex = -1;
  let chenzoIndex = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading !== null) {
      section = heading[1] ?? '';
      tableHeader = undefined;
      needsIndex = -1;
      chenzoIndex = -1;
      continue;
    }
    if (!OPEN_SECTION.test(section)) continue;
    const cells = cellsOf(line);
    if (cells !== undefined) {
      if (isSeparator(cells)) continue;
      if (tableHeader === undefined) {
        tableHeader = cells;
        needsIndex = cells.findIndex((cell) => /\bneeds?\s*(?:gate|codes?)?\b/i.test(cell));
        chenzoIndex = cells.findIndex((cell) => /\bchenzo\b/i.test(cell) && /\b(?:must|do|does|action|needs?)\b/i.test(cell));
        continue;
      }
      const row = cells.join(' | ');
      if (row.trim() === '' || /^(?:none|no remaining|nothing)\b/i.test(cells[0] ?? '')) continue;
      if (chenzoIndex >= 0 && (cells[chenzoIndex] ?? '').trim() !== '') continue;
      if (needsIndex >= 0) {
        const needsCell = (cells[needsIndex] ?? '').toLowerCase();
        const codes = GATE_CODES.filter((code) => needsCell.includes(code));
        if (codes.length === 0 && !/\bnone\b/.test(needsCell)) {
          problems.push(
            `${file}:${index + 1}: remaining item needs a gate in the Needs column (${GATE_CODES.join(', ')}): "${row.slice(0, 120)}"`,
          );
        } else if (/\bnone\b/.test(needsCell) && !noneLike(row)) {
          problems.push(`${file}:${index + 1}: remaining item says needs none but is not closed: "${row.slice(0, 120)}"`);
        }
      } else if (matcher(row) === null && !noneLike(row)) {
        problems.push(`${file}:${index + 1}: open item can be done now without Chenzo or a live fact: "${row.slice(0, 180)}"`);
      }
      continue;
    }
    tableHeader = undefined;
    needsIndex = -1;
    if (/^\s*(?:[-*]|\d+\.)\s+/.test(line)) {
      const item = line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim();
      if (item === '' || noneLike(item)) continue;
      if (matcher(item) === null) {
        problems.push(`${file}:${index + 1}: open item can be done now without Chenzo or a live fact: "${item.slice(0, 180)}"`);
      }
    }
  }
  return { problems, checked: true };
}

/** Runs the canary, then every rule, and returns every problem. */
export function validateCompleteness(
  input: CompletenessInput,
  matcher: (text: string) => Gate | null = gateFor,
  options: { handoffLegacy?: boolean } = {},
): CompletenessSummary {
  const weakened = gateWeakened(matcher);
  if (weakened !== undefined) {
    return {
      problems: [`complete-check weakened: ${weakened}. A doable open item must not pass.`],
      doneRowsChecked: 0,
      handoffChecked: 0,
      handoffLegacy: 0,
      changelogSectionsChecked: 0,
      auditDocsChecked: 0,
    };
  }
  const proofWeakened = strictProofWeakened();
  if (proofWeakened !== undefined) {
    return {
      problems: [`complete-check weakened: ${proofWeakened}`],
      doneRowsChecked: 0,
      handoffChecked: 0,
      handoffLegacy: 0,
      changelogSectionsChecked: 0,
      auditDocsChecked: 0,
    };
  }
  const problems: string[] = [];
  if (input.agents === undefined) problems.push('AGENTS.md is missing');
  else if (!input.agents.includes(RULE_TEXT)) problems.push('AGENTS.md does not hold the completeness rule text');
  if (input.block === undefined) problems.push('.agents/AGENTS-BLOCK.md is missing');
  else if (!input.block.includes(RULE_TEXT)) problems.push('.agents/AGENTS-BLOCK.md does not hold the completeness rule text');

  let doneRowsChecked = 0;
  if (input.openWorkText === undefined) problems.push('OPEN-WORK.json is missing');
  else {
    const result = validateOpenWork(input.openWorkText, matcher);
    problems.push(...result.problems);
    doneRowsChecked = result.checked;
  }

  const handoff = validateHandoff(input.handoffEntries, matcher, closedOpenWorkItems(input.openWorkText));
  problems.push(...handoff.problems);

  let changelogSectionsChecked = 0;
  if (input.changelog !== undefined) {
    const result = validateChangelog(input.changelog, matcher);
    problems.push(...result.problems);
    changelogSectionsChecked = result.sections;
  }

  let auditDocsChecked = 0;
  for (const doc of input.auditDocs) {
    const result = validateAuditDoc(doc.file, doc.text, matcher);
    problems.push(...result.problems);
    if (result.checked) auditDocsChecked += 1;
  }
  if (options.handoffLegacy === false) handoff.legacy = 0;

  return {
    problems,
    doneRowsChecked,
    handoffChecked: handoff.checked,
    handoffLegacy: handoff.legacy,
    changelogSectionsChecked,
    auditDocsChecked,
  };
}

function readOptional(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

/** Reads the repo status sources under root and validates them. */
export function validateRoot(root: string, matcher: (text: string) => Gate | null = gateFor): CompletenessSummary {
  const logDir = join(root, 'handoff/log');
  const auditDir = join(root, 'docs/audit');
  const handoffEntries = existsSync(logDir)
    ? readdirSync(logDir)
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map((name) => ({ file: name, text: readFileSync(join(logDir, name), 'utf8') }))
    : [];
  const auditDocs = existsSync(auditDir)
    ? readdirSync(auditDir)
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map((name) => ({ file: `docs/audit/${name}`, text: readFileSync(join(auditDir, name), 'utf8') }))
    : [];
  return validateCompleteness(
    {
      agents: readOptional(join(root, 'AGENTS.md')),
      block: readOptional(join(root, '.agents/AGENTS-BLOCK.md')),
      openWorkText: readOptional(join(root, 'OPEN-WORK.json')),
      handoffEntries,
      changelog: readOptional(join(root, 'docs/CHANGELOG.md')),
      auditDocs,
    },
    matcher,
  );
}

function main(): void {
  const at = process.argv.indexOf('--root');
  const root = at === -1 ? process.cwd() : resolve(process.argv[at + 1] ?? '');
  const summary = validateRoot(root);
  if (summary.problems.length > 0) {
    console.error(`complete FAILED: ${summary.problems.length} problem(s)`);
    for (const problem of summary.problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(
    `complete OK: rule text in AGENTS.md and .agents/AGENTS-BLOCK.md; ` +
      `${summary.doneRowsChecked} done OPEN-WORK row(s), ${summary.handoffChecked} new handoff done entr(ies) ` +
      `(${summary.handoffLegacy} legacy entry(ies) before ${RULE_SINCE}), ` +
      `${summary.changelogSectionsChecked} changelog section(s), ${summary.auditDocsChecked} completion audit report(s); ` +
      '0 doable open item(s) under a done claim',
  );
}

if (process.argv[1]?.endsWith('complete-check.ts')) main();
