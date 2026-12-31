// PURPOSE: The send proof record: every send must prove its value in the shared ledger.
/**
 * The send proof record: every send must prove its value in the shared ledger.
 *
 * This module defines one record shape, a strict validator and a read-only
 * writer that appends the record to the shared send-proof ledger. It is not
 * wired into any signing code: that wiring needs Chenzo's yes.
 *
 * Rules enforced here, each with a test:
 *   1. a send record without its before and after chain balance reads is refused;
 *   2. a failed read never carries a zero or any number; it carries its reason;
 *   3. a refused or reverted send carries the real reason and a net below zero;
 *   4. every registered send path can write the proof record; one that cannot fails.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Record schema version. */
export const SEND_PROOF_VERSION = 1;
/** Default shared send-proof ledger file. Runtime state, never committed. */
export const SEND_PROOF_LEDGER_PATH = 'state/send-proofs.jsonl';

/** A paid amount read from chain, or the reason it could not be read. */
export type MoneyRead =
  | { ok: true; value: string; usd: number; source: string }
  | { ok: false; reason: string };

/** One token balance read at a named block (EVM) or slot (Solana). */
export type ChainBalanceRead =
  | { ok: true; block: string; amount: string; source: string }
  | { ok: false; block: string; reason: string };

/** Before and after balance reads for one token. */
export interface TokenBalanceProof {
  token: string;
  before: ChainBalanceRead;
  after: ChainBalanceRead;
}

export type SendProofOutcome = 'sent' | 'refused' | 'reverted';

/**
 * The proof record every send must write: chain, route, tx hash, gas paid,
 * flash fee paid, swap fees paid, token balances before and after read from
 * chain at the block before and after, and net in USD.
 */
export interface SendProofRecord {
  version: typeof SEND_PROOF_VERSION;
  id: string;
  chain: string;
  route: string;
  outcome: SendProofOutcome;
  txHash: string | null;
  gasPaid: MoneyRead;
  flashFeePaid: MoneyRead;
  swapFeesPaid: MoneyRead;
  balances: TokenBalanceProof[];
  netUsd: number;
  reason?: string;
  readAtUtc: string;
  readAtLosAngeles: string;
}

export type SendProofCheck = { ok: true; record: SendProofRecord } | { ok: false; errors: string[] };

const ATOMIC = /^(?:0|[1-9][0-9]*)$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** A failed read must not carry a zero or any other number: it carries its reason. */
function failedReadNumberErrors(label: string, raw: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const field of ['value', 'usd', 'amount']) {
    if (!(field in raw) || raw[field] === undefined || raw[field] === null) continue;
    const value = raw[field];
    if (value === 0 || value === '0') {
      errors.push(`${label} writes zero in "${field}" where the read failed`);
    } else {
      errors.push(`${label} writes "${String(value)}" in "${field}" where the read failed; a failed read carries no number`);
    }
  }
  return errors;
}

function checkMoney(label: string, raw: unknown, errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push(`${label} is missing`);
    return;
  }
  if (raw.ok === true) {
    if (typeof raw.value !== 'string' || !ATOMIC.test(raw.value)) {
      errors.push(`${label} value must be a non-negative base-unit integer string, got ${JSON.stringify(raw.value)}`);
    }
    if (typeof raw.usd !== 'number' || !Number.isFinite(raw.usd) || raw.usd < 0) {
      errors.push(`${label} usd must be a finite non-negative number, got ${JSON.stringify(raw.usd)}`);
    }
    if (!nonEmpty(raw.source)) errors.push(`${label} has no source`);
    return;
  }
  if (raw.ok === false) {
    if (!nonEmpty(raw.reason)) errors.push(`${label} failed with no reason`);
    errors.push(...failedReadNumberErrors(label, raw));
    return;
  }
  errors.push(`${label} has no ok flag`);
}

function checkBalanceRead(label: string, raw: unknown, errors: string[]): void {
  if (raw === undefined || raw === null) {
    errors.push(`${label} is missing`);
    return;
  }
  if (!isRecord(raw)) {
    errors.push(`${label} is not an object`);
    return;
  }
  if (!nonEmpty(raw.block)) errors.push(`${label} has no block or slot`);
  if (raw.ok === true) {
    if (typeof raw.amount !== 'string' || !ATOMIC.test(raw.amount)) {
      errors.push(`${label} amount must be a non-negative base-unit integer string, got ${JSON.stringify(raw.amount)}`);
    }
    if (!nonEmpty(raw.source)) errors.push(`${label} has no source`);
    return;
  }
  if (raw.ok === false) {
    if (!nonEmpty(raw.reason)) errors.push(`${label} failed with no reason`);
    for (const field of ['amount']) {
      if (!(field in raw) || raw[field] === undefined || raw[field] === null) continue;
      errors.push(
        raw[field] === '0' || raw[field] === 0
          ? `${label} writes zero in "${field}" where the read failed`
          : `${label} writes "${String(raw[field])}" in "${field}" where the read failed; a failed read carries no number`,
      );
    }
    return;
  }
  errors.push(`${label} has no ok flag`);
}

/**
 * Validate one send proof record. Returns every failed rule by name, or the
 * record when it is complete. Nothing is repaired and no zero is ever accepted
 * in place of a failed read.
 */
export function validateSendProof(raw: unknown): SendProofCheck {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['send proof record is not an object'] };
  if (raw.version !== SEND_PROOF_VERSION) errors.push(`version must be ${SEND_PROOF_VERSION}, got ${JSON.stringify(raw.version)}`);
  if (!nonEmpty(raw.id)) errors.push('id is missing');
  if (!nonEmpty(raw.chain)) errors.push('chain is missing');
  if (!nonEmpty(raw.route)) errors.push('route is missing');
  const outcome = raw.outcome;
  if (outcome !== 'sent' && outcome !== 'refused' && outcome !== 'reverted') {
    errors.push(`outcome must be sent, refused or reverted, got ${JSON.stringify(outcome)}`);
  }
  if (outcome === 'sent' || outcome === 'reverted') {
    if (typeof raw.txHash !== 'string' || !TX_HASH.test(raw.txHash)) {
      errors.push(`a ${String(outcome)} send record must carry its 32-byte transaction hash`);
    }
  } else if (outcome === 'refused') {
    if (raw.txHash !== null) errors.push('a refused send record has no transaction hash, so txHash must be null');
  }
  checkMoney('gasPaid', raw.gasPaid, errors);
  checkMoney('flashFeePaid', raw.flashFeePaid, errors);
  checkMoney('swapFeesPaid', raw.swapFeesPaid, errors);
  if (!Array.isArray(raw.balances) || raw.balances.length === 0) {
    errors.push('send record has no token balance reads: before and after reads from chain are required');
  } else {
    raw.balances.forEach((entry, index) => {
      const label = `balances[${index}]`;
      if (!isRecord(entry)) {
        errors.push(`${label} is not an object`);
        return;
      }
      if (!nonEmpty(entry.token)) errors.push(`${label} has no token`);
      checkBalanceRead(`${label}.before`, entry.before, errors);
      checkBalanceRead(`${label}.after`, entry.after, errors);
    });
  }
  if (typeof raw.netUsd !== 'number' || !Number.isFinite(raw.netUsd)) {
    errors.push(`netUsd must be a finite number, got ${JSON.stringify(raw.netUsd)}`);
  }
  if (outcome === 'refused' || outcome === 'reverted') {
    if (!nonEmpty(raw.reason)) errors.push(`a ${outcome} send record must carry the real reason`);
    if (typeof raw.netUsd === 'number' && Number.isFinite(raw.netUsd) && !(raw.netUsd < 0)) {
      errors.push(`a ${outcome} send record must record a net below zero, got ${raw.netUsd}`);
    }
  }
  if (!nonEmpty(raw.readAtUtc)) errors.push('readAtUtc is missing');
  if (!nonEmpty(raw.readAtLosAngeles)) errors.push('readAtLosAngeles is missing');
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, record: buildRecord(raw) };
}

function mustString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`validated send proof field ${label} is not a string`);
  return value;
}

function mustNumber(value: unknown, label: string): number {
  if (typeof value !== 'number') throw new Error(`validated send proof field ${label} is not a number`);
  return value;
}

function toMoneyRead(value: unknown, label: string): MoneyRead {
  if (!isRecord(value)) throw new Error(`validated send proof field ${label} is not an object`);
  if (value.ok === true) {
    return {
      ok: true,
      value: mustString(value.value, `${label}.value`),
      usd: mustNumber(value.usd, `${label}.usd`),
      source: mustString(value.source, `${label}.source`),
    };
  }
  return { ok: false, reason: mustString(value.reason, `${label}.reason`) };
}

function toBalanceRead(value: unknown, label: string): ChainBalanceRead {
  if (!isRecord(value)) throw new Error(`validated send proof field ${label} is not an object`);
  if (value.ok === true) {
    return {
      ok: true,
      block: mustString(value.block, `${label}.block`),
      amount: mustString(value.amount, `${label}.amount`),
      source: mustString(value.source, `${label}.source`),
    };
  }
  return {
    ok: false,
    block: mustString(value.block, `${label}.block`),
    reason: mustString(value.reason, `${label}.reason`),
  };
}

function buildRecord(raw: Record<string, unknown>): SendProofRecord {
  const balances = Array.isArray(raw.balances) ? raw.balances : [];
  const record: SendProofRecord = {
    version: SEND_PROOF_VERSION,
    id: mustString(raw.id, 'id'),
    chain: mustString(raw.chain, 'chain'),
    route: mustString(raw.route, 'route'),
    outcome: raw.outcome === 'sent' || raw.outcome === 'reverted' ? raw.outcome : 'refused',
    txHash: raw.txHash === null ? null : mustString(raw.txHash, 'txHash'),
    gasPaid: toMoneyRead(raw.gasPaid, 'gasPaid'),
    flashFeePaid: toMoneyRead(raw.flashFeePaid, 'flashFeePaid'),
    swapFeesPaid: toMoneyRead(raw.swapFeesPaid, 'swapFeesPaid'),
    balances: balances.map((entry, index) => {
      if (!isRecord(entry)) throw new Error(`validated send proof field balances[${index}] is not an object`);
      return {
        token: mustString(entry.token, `balances[${index}].token`),
        before: toBalanceRead(entry.before, `balances[${index}].before`),
        after: toBalanceRead(entry.after, `balances[${index}].after`),
      };
    }),
    netUsd: mustNumber(raw.netUsd, 'netUsd'),
    ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
    readAtUtc: mustString(raw.readAtUtc, 'readAtUtc'),
    readAtLosAngeles: mustString(raw.readAtLosAngeles, 'readAtLosAngeles'),
  };
  return record;
}

/**
 * Append one validated proof record to the shared ledger file. An invalid
 * record is refused before any byte is written.
 */
export function writeSendProof(record: SendProofRecord, file: string = SEND_PROOF_LEDGER_PATH): SendProofRecord {
  const check = validateSendProof(record);
  if (!check.ok) {
    throw new Error(`refusing to write an invalid send proof record: ${check.errors.join('; ')}`);
  }
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(check.record)}\n`);
  return check.record;
}

/** Read every record in the ledger. Missing file is an empty list; a bad line throws loudly. */
export function readSendProofs(file: string = SEND_PROOF_LEDGER_PATH): SendProofRecord[] {
  if (!existsSync(file)) return [];
  const records: SendProofRecord[] = [];
  for (const [index, rawLine] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = rawLine.trim();
    if (line === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`send proof ledger ${file} line ${index + 1} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const check = validateSendProof(parsed);
    if (!check.ok) {
      throw new Error(`send proof ledger ${file} line ${index + 1} is invalid: ${check.errors.join('; ')}`);
    }
    records.push(check.record);
  }
  return records;
}

/** Verify every line of the ledger and return all failures instead of throwing. */
export function verifySendProofLedger(file: string = SEND_PROOF_LEDGER_PATH): { ok: boolean; records: number; errors: string[] } {
  if (!existsSync(file)) return { ok: true, records: 0, errors: [] };
  const errors: string[] = [];
  let records = 0;
  for (const [index, rawLine] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = rawLine.trim();
    if (line === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      errors.push(`line ${index + 1} is not JSON`);
      continue;
    }
    const check = validateSendProof(parsed);
    if (!check.ok) {
      errors.push(`line ${index + 1}: ${check.errors.join('; ')}`);
      continue;
    }
    records += 1;
  }
  return { ok: errors.length === 0, records, errors };
}

/** One send path that must be able to write its proof record. */
export interface SendPathSpec {
  id: string;
  description: string;
  writeProof: (record: SendProofRecord) => SendProofRecord;
}

/** Define a send path; a path without a callable proof writer is refused loudly. */
export function defineSendPath(input: SendPathSpec): SendPathSpec {
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (id === '') throw new Error('a send path needs an id');
  if (typeof input.description !== 'string' || input.description.trim() === '') {
    throw new Error(`send path ${id} needs a description`);
  }
  if (typeof input.writeProof !== 'function') {
    throw new Error(`send path ${id} cannot write the proof record: no writeProof function`);
  }
  return { ...input, id };
}

/**
 * Check every send path can write the proof. Returns one error per path that
 * cannot; an empty list means every path can. The read-only writer is the only
 * writer wired here; no signing code calls it in this task.
 */
export function checkSendPathsWriteProof(paths: readonly Partial<SendPathSpec>[]): string[] {
  const errors: string[] = [];
  for (const [index, path] of paths.entries()) {
    const id = typeof path.id === 'string' && path.id.trim() !== '' ? path.id : `#${index}`;
    if (typeof path.writeProof !== 'function') {
      errors.push(`send path ${id} cannot write the proof record: no writeProof function`);
    }
  }
  return errors;
}

/**
 * The repo's send paths. Each is registered with the read-only proof writer so
 * it can write the proof record; wiring these calls into the signing code is
 * not done here and needs Chenzo's yes.
 */
export const SEND_PATHS: readonly SendPathSpec[] = [
  defineSendPath({
    id: 'liquidation-send',
    description: 'keeper liquidation send path (src/execute.ts); proof wiring not yet added and needs Chenzo yes',
    writeProof: writeSendProof,
  }),
  defineSendPath({
    id: 'arbitrage-replay-send',
    description: 'arbitrage replay send path (src/arbitrage.ts); no on-chain executor is wired',
    writeProof: writeSendProof,
  }),
];

