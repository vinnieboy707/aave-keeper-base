// PURPOSE: The books: an append-only, double-entry ledger of everything that moves.
/**
 * The books: an append-only, double-entry ledger of everything that moves.
 *
 * The rules this module enforces, and why each one exists:
 *
 * 1. **Double entry.** Every posting names an account, a currency, a side and an
 *    amount in that currency's base units. A transaction is refused unless its
 *    debits equal its credits *in each currency separately*. A single-entry book
 *    can be edited into anything; a balanced one cannot lose value silently.
 * 2. **Refuse before writing.** `assertBalanced` runs before a byte is appended,
 *    so a refused transaction leaves no trace to be cleaned up later.
 * 3. **Intent before movement.** A `liquidation` is written as an `intent` while
 *    the transaction is still only proposed, and as an `outcome` — carrying the
 *    transaction hash — once the chain has answered. An outcome whose intent is
 *    missing is refused, so the record cannot be written after the fact and
 *    called a plan.
 * 4. **Append-only.** Each line carries `seq`, `prev` (the previous line's hash)
 *    and `hash`, exactly like `appendAudit`. Deleting, reordering or editing a
 *    line breaks the chain, and `verifyLedger` names the first broken line.
 * 5. **Only posted facts move a balance.** `opening` and `outcome` post. An
 *    `intent` is the authorisation record and posts nothing, because an
 *    intention is not a fact. A `void` posts nothing, because nothing happened.
 *
 * Amounts are decimal strings of base units (wei, USDC 6-dec units) so they
 * survive JSON exactly. Floating point in a ledger is a rounding error with a
 * receipt attached.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type PostingSide = 'debit' | 'credit';
export type LedgerKind = 'opening' | 'intent' | 'outcome' | 'void';
/**
 * `posted` — the transaction succeeded and the postings are actuals.
 * `failed` — it was broadcast and reverted; the gas it burned is posted.
 * `unconfirmed` — no receipt was obtained, so nothing is posted and the books
 * carry a known unknown until `npm run reconcile` reports it.
 */
export type OutcomeStatus = 'posted' | 'failed' | 'unconfirmed';

export interface Posting {
  /** Chart of accounts, e.g. `keeper:USDC`, `income:liquidation`, `expense:gas`. */
  account: string;
  /** Base-unit currency, e.g. `USDC`, `ETH`. Each currency balances on its own. */
  currency: string;
  side: PostingSide;
  /** Positive integer of base units, as a decimal string. */
  amount: string;
}

export interface LedgerDraft {
  kind: LedgerKind;
  /** Shared by an intent, its outcome and a void. Unique per proposed movement. */
  id: string;
  /** What moved: `liquidation`, `sweep`, `opening`. */
  action: string;
  postings?: readonly Posting[];
  status?: OutcomeStatus;
  /** Transaction hash. Required on an outcome: the proof the movement happened. */
  txHash?: string;
  reason?: string;
  /** Free-form evidence (block, gas used, user, policy digest). Never authoritative. */
  ref?: Record<string, unknown>;
}

export interface LedgerEntry extends LedgerDraft {
  seq: number;
  ts: string;
  prev: string;
  hash: string;
}

export interface LedgerCheck {
  ok: boolean;
  lines: number;
  /** The file does not exist: an absent ledger verifies vacuously, and says so. */
  missing?: boolean;
  reason?: string;
}

export const LEDGER_PATH = 'state/ledger.jsonl';
export const CUSTODY_ACCOUNT = 'keeper';
export const INCOME_ACCOUNT = 'income:liquidation';
export const GAS_ACCOUNT = 'expense:gas';
export const EQUITY_ACCOUNT = 'equity:opening';

const GENESIS = '0'.repeat(64);
const AMOUNT = /^(?:0|[1-9][0-9]*)$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

/** The account that holds a currency for the keeper. There is no `client:` prefix. */
export function custodyAccount(currency: string): string {
  return `${CUSTODY_ACCOUNT}:${currency}`;
}

/**
 * One balanced pair. Returns nothing for a zero amount: a zero posting is not
 * an entry, and accepting it would let a "transaction" with two zeros claim to
 * be double entry.
 */
export function doubleEntry(input: {
  debit: string;
  credit: string;
  currency: string;
  amount: bigint;
}): Posting[] {
  if (input.amount < 0n) {
    throw new Error(`a posting amount cannot be negative (got ${input.amount.toString()}) — swap the sides instead`);
  }
  if (input.amount === 0n) return [];
  const amount = input.amount.toString();
  return [
    { account: input.debit, currency: input.currency, side: 'debit', amount },
    { account: input.credit, currency: input.currency, side: 'credit', amount },
  ];
}

/**
 * Refuses anything that is not a valid double-entry transaction.
 *
 * Every currency present must sum to zero (debits minus credits), and there must
 * be at least two postings. There is no "allow" flag: a caller that cannot
 * produce balanced postings has made an accounting mistake, and the books are
 * where that mistake would stay invisible.
 */
export function assertBalanced(postings: readonly Posting[]): void {
  if (postings.length < 2) {
    throw new Error(`a double-entry transaction needs at least two postings, got ${postings.length}`);
  }

  const perCurrency = new Map<string, { debit: bigint; credit: bigint }>();
  for (const posting of postings) {
    if (posting.account.trim() === '') throw new Error('a posting has no account');
    if (posting.currency.trim() === '') throw new Error(`posting on ${posting.account} has no currency`);
    if (!AMOUNT.test(posting.amount)) {
      throw new Error(
        `posting on ${posting.account} has amount "${posting.amount}", which is not a base-unit integer`,
      );
    }
    const amount = BigInt(posting.amount);
    if (amount === 0n) {
      throw new Error(`posting on ${posting.account} is zero: drop it instead of recording a movement that moved nothing`);
    }
    const row = perCurrency.get(posting.currency) ?? { debit: 0n, credit: 0n };
    if (posting.side === 'debit') row.debit += amount;
    else if (posting.side === 'credit') row.credit += amount;
    else throw new Error(`posting on ${posting.account} has side "${String(posting.side)}"`);
    perCurrency.set(posting.currency, row);
  }

  for (const [currency, row] of perCurrency) {
    if (row.debit !== row.credit) {
      throw new Error(
        `unbalanced in ${currency}: debits ${row.debit.toString()} != credits ${row.credit.toString()} ` +
          `(difference ${(row.debit - row.credit).toString()})`,
      );
    }
  }
}

/** Drops zero postings so callers can pass a value they have not checked yet. */
function normalise(postings: readonly Posting[]): Posting[] {
  return postings.filter((posting) => posting.amount !== '0');
}

/** Line digest: everything except the hash, in a fixed construction order. */
function ledgerDigest(seq: number, ts: string, prev: string, body: Record<string, unknown>): string {
  return createHash('sha256').update(`${seq}|${ts}|${prev}|${JSON.stringify(body)}`).digest('hex');
}

function ledgerHead(file: string): { seq: number; hash: string } {
  const entries = ledgerEntries(file);
  const last = entries[entries.length - 1];
  return last === undefined ? { seq: 0, hash: GENESIS } : { seq: last.seq, hash: last.hash };
}

/**
 * Parses the file. Throws rather than skipping a bad line: a ledger with one
 * unreadable line is not a ledger with one fewer line.
 */
export function ledgerEntries(file = LEDGER_PATH): LedgerEntry[] {
  if (!existsSync(file)) return [];
  const entries: LedgerEntry[] = [];
  for (const [index, raw] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = raw.trim();
    if (line === '') continue;
    try {
      entries.push(JSON.parse(line) as LedgerEntry);
    } catch {
      throw new Error(`ledger ${file} line ${index + 1} is not JSON; refusing to read a ledger it cannot parse`);
    }
  }
  return entries;
}

export interface LedgerAppend {
  entry: LedgerEntry;
  /** Balances contributed by this entry: empty for an intent or a void. */
  posted: number;
}

/**
 * Appends one entry, after refusing anything the books must not contain.
 *
 * The intent/outcome pairing is enforced here, not just in `verifyLedger`: a
 * transaction that was never proposed cannot acquire a retrospective plan, and
 * a proposal cannot be confirmed twice.
 */
export function appendLedger(draft: LedgerDraft, file = LEDGER_PATH): LedgerEntry {
  if (draft.id.trim() === '') throw new Error('a ledger entry needs an id');
  if (draft.action.trim() === '') throw new Error(`ledger entry ${draft.id} has no action`);

  const existing = ledgerEntries(file);
  const forId = existing.filter((entry) => entry.id === draft.id);
  const priorIntent = forId.find((entry) => entry.kind === 'intent');
  const priorClosure = forId.find((entry) => entry.kind === 'outcome' || entry.kind === 'void');

  let postings: Posting[] | undefined;
  switch (draft.kind) {
    case 'opening':
    case 'intent': {
      if (draft.postings === undefined) throw new Error(`${draft.kind} ${draft.id} has no postings`);
      postings = normalise(draft.postings);
      assertBalanced(postings);
      if (priorClosure !== undefined || priorIntent !== undefined) {
        throw new Error(`${draft.kind} id ${draft.id} already exists; ids are unique per proposed movement`);
      }
      if (draft.txHash !== undefined) {
        throw new Error(`an ${draft.kind} is recorded before the transaction, so it must not carry a hash`);
      }
      break;
    }
    case 'outcome': {
      if (priorIntent === undefined) {
        throw new Error(
          `outcome ${draft.id} has no intent: a movement must be proposed before it is confirmed, and the books refuse to pretend otherwise`,
        );
      }
      if (priorClosure !== undefined) {
        throw new Error(`outcome ${draft.id} is a second outcome for one intent; one movement, one result`);
      }
      if (draft.txHash === undefined || !TX_HASH.test(draft.txHash)) {
        throw new Error(`outcome ${draft.id} must carry the 32-byte transaction hash it is evidence of`);
      }
      const status = draft.status ?? 'posted';
      if (status === 'unconfirmed') {
        if (draft.postings !== undefined && normalise(draft.postings).length > 0) {
          throw new Error(
            `outcome ${draft.id} is unconfirmed, so it must not post postings: nothing is known to have moved`,
          );
        }
        if (draft.reason === undefined || draft.reason.trim() === '') {
          throw new Error(`unconfirmed outcome ${draft.id} must say why the receipt is missing`);
        }
        postings = [];
      } else {
        if (draft.postings === undefined) throw new Error(`outcome ${draft.id} has no postings`);
        postings = normalise(draft.postings);
        assertBalanced(postings);
      }
      break;
    }
    case 'void': {
      if (priorIntent === undefined) {
        throw new Error(`void ${draft.id} has no intent: only a proposal can be voided`);
      }
      if (priorClosure !== undefined) {
        throw new Error(`void ${draft.id} is a second closure for one intent`);
      }
      if (draft.postings !== undefined && normalise(draft.postings).length > 0) {
        throw new Error(`void ${draft.id} must not post: a void means nothing happened`);
      }
      postings = [];
      break;
    }
    default:
      throw new Error(`unknown ledger kind "${String(draft.kind)}"`);
  }

  const head = ledgerHead(file);
  const seq = head.seq + 1;
  const ts = new Date().toISOString();

  // Fixed key order: the digest is computed over this exact serialisation.
  const body: Record<string, unknown> = { kind: draft.kind, id: draft.id, action: draft.action };
  if (draft.status !== undefined) body.status = draft.status;
  if (postings !== undefined) body.postings = postings;
  if (draft.txHash !== undefined) body.txHash = draft.txHash;
  if (draft.reason !== undefined) body.reason = draft.reason;
  if (draft.ref !== undefined) body.ref = draft.ref;

  const hash = ledgerDigest(seq, ts, head.hash, body);
  const entry = { seq, ts, prev: head.hash, ...body, hash } as LedgerEntry;

  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
  return entry;
}

/**
 * Net per `account|currency`, debits positive.
 *
 * Only `opening` and `outcome` post; the filter is the reason this function is
 * the books rather than the intentions.
 */
export function ledgerBalances(file = LEDGER_PATH): Map<string, bigint> {
  const balances = new Map<string, bigint>();
  for (const entry of ledgerEntries(file)) {
    if (entry.kind !== 'opening' && entry.kind !== 'outcome') continue;
    for (const posting of entry.postings ?? []) {
      const key = `${posting.account}|${posting.currency}`;
      const delta = (posting.side === 'debit' ? 1n : -1n) * BigInt(posting.amount);
      balances.set(key, (balances.get(key) ?? 0n) + delta);
    }
  }
  return balances;
}

/** What the books say the keeper holds of one currency. Zero when never opened. */
export function custodyBalance(currency: string, file = LEDGER_PATH): bigint {
  return ledgerBalances(file).get(`${custodyAccount(currency)}|${currency}`) ?? 0n;
}

/**
 * Recomputes the chain and checks the intent/outcome pairing.
 *
 * Returns the first broken line rather than a boolean, because "the books are
 * untrustworthy from line 41" is the fact an operator can act on.
 */
export function verifyLedger(file = LEDGER_PATH): LedgerCheck {
  if (!existsSync(file)) return { ok: true, lines: 0, missing: true };

  let expectedSeq = 1;
  let prev = GENESIS;
  let lines = 0;
  const intents = new Set<string>();
  const closed = new Set<string>();

  for (const [index, rawLine] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = rawLine.trim();
    if (line === '') continue;
    lines += 1;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return { ok: false, lines, reason: `line ${index + 1} is not JSON` };
    }

    const { seq, ts, prev: link, hash, ...body } = parsed;
    if (seq !== expectedSeq) {
      return { ok: false, lines, reason: `line ${index + 1} has seq ${String(seq)}, expected ${expectedSeq}` };
    }
    if (link !== prev) {
      return { ok: false, lines, reason: `line ${index + 1} does not link to the previous hash` };
    }
    if (typeof ts !== 'string' || typeof hash !== 'string') {
      return { ok: false, lines, reason: `line ${index + 1} is missing ts or hash` };
    }
    if (ledgerDigest(expectedSeq, ts, prev, body) !== hash) {
      return { ok: false, lines, reason: `line ${index + 1} was modified after it was written` };
    }

    const id = typeof body.id === 'string' ? body.id : '';
    if (body.kind === 'intent') {
      if (id === '') return { ok: false, lines, reason: `line ${index + 1} is an intent with no id` };
      intents.add(id);
    } else if (body.kind === 'outcome' || body.kind === 'void') {
      if (!intents.has(id)) {
        return { ok: false, lines, reason: `line ${index + 1} closes "${id}", which was never proposed` };
      }
      if (closed.has(id)) {
        return { ok: false, lines, reason: `line ${index + 1} closes "${id}" a second time` };
      }
      closed.add(id);
    }

    prev = hash;
    expectedSeq += 1;
  }

  return { ok: true, lines };
}
