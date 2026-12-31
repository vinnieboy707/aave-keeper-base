// PURPOSE: Payout ledger row, payout proof and payout report (m377).
/**
 * Payout ledger row, payout proof and payout report (m377).
 *
 * A payout is counted only when two chain reads prove it: the owner wallet
 * balance before the send and the owner wallet balance after the receipt, plus
 * the `Liquidated` event profit and the same-transaction repayment check in
 * src/payout.ts. A failed read is FAILED with its reason; it is never zero and
 * the profit is never counted.
 *
 * The module is pure except the append-only JSONL ledger reader and writer.
 * Nothing here signs, sends or moves money.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Address } from 'viem';
import { verifyPayout, type Payout } from './payout.js';

export const PAYOUT_LEDGER_PATH = 'state/payout-ledger.jsonl';
export const PAYOUT_LEDGER_VERSION = 1;

/** One owner-wallet balance read: a base-unit integer string when it succeeded, or FAILED with a reason. */
export type WalletBalanceRead =
  | { readonly ok: true; readonly amount: string; readonly source: string }
  | { readonly ok: false; readonly reason: string };

export interface PayoutRowInput {
  readonly id: string;
  readonly txHash: string;
  readonly ownerWallet: string;
  readonly payout: Payout | undefined;
  readonly requestedDebt: bigint;
  readonly minProfit: bigint;
  readonly maxFlashFeeBps: number;
  readonly balanceBefore: WalletBalanceRead;
  readonly balanceAfter: WalletBalanceRead;
  readonly otherProfit?: bigint;
  /** Configured owner address, when known; a different ownerWallet fails the row. */
  readonly expectedOwner?: string;
  readonly readAtLosAngeles: string;
}

export interface PayoutLedgerRow {
  readonly version: typeof PAYOUT_LEDGER_VERSION;
  readonly id: string;
  readonly txHash: string;
  readonly ownerWallet: string;
  readonly asset: string;
  readonly fee: string;
  /** Profit the owner balance read proved arrived, in asset base units; null when the proof failed. */
  readonly provenProfit: string | null;
  readonly proof: 'PROVEN' | 'FAILED';
  readonly reason?: string;
  readonly balanceBefore: string;
  readonly balanceAfter: string;
  readonly readAtLosAngeles: string;
}

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;
const ATOMIC = /^(?:0|[1-9][0-9]*)$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function failedRead(row: PayoutLedgerRow, reason: string): PayoutLedgerRow {
  return { ...row, provenProfit: null, proof: 'FAILED', reason };
}

function balanceText(read: WalletBalanceRead): string {
  return read.ok ? read.amount : `FAILED: ${read.reason}`;
}

/**
 * Build one payout ledger row. Profit is counted only when both owner wallet
 * reads succeeded, the Liquidated event exists, every verifyPayout check passes
 * and the after balance covers the profit the event reports.
 */
export function buildPayoutRow(input: PayoutRowInput): PayoutLedgerRow {
  if (!TX_HASH.test(input.txHash)) {
    throw new Error(`payout row refused: txHash must be a 32-byte hex hash, got ${JSON.stringify(input.txHash)}`);
  }
  if (!ADDRESS.test(input.ownerWallet)) {
    throw new Error('payout row refused: ownerWallet must be a 20-byte hex address');
  }
  if (input.id.trim() === '') throw new Error('payout row refused: id is missing');
  if (input.readAtLosAngeles.trim() === '') throw new Error('payout row refused: readAtLosAngeles is missing');

  const asset = input.payout === undefined ? 'FAILED: no Liquidated event' : input.payout.debtAsset;
  const fee = input.payout === undefined ? 'FAILED: no Liquidated event' : input.payout.flashFee.toString();
  const base: PayoutLedgerRow = {
    version: PAYOUT_LEDGER_VERSION,
    id: input.id,
    txHash: input.txHash,
    ownerWallet: input.ownerWallet,
    asset,
    fee,
    provenProfit: null,
    proof: 'FAILED',
    balanceBefore: balanceText(input.balanceBefore),
    balanceAfter: balanceText(input.balanceAfter),
    readAtLosAngeles: input.readAtLosAngeles,
  };

  if (input.payout === undefined) return failedRead(base, 'no Liquidated event in the receipt');
  if (!input.balanceBefore.ok) return failedRead(base, `owner balance before the send FAILED: ${input.balanceBefore.reason}`);
  if (!input.balanceAfter.ok) return failedRead(base, `owner balance after the receipt FAILED: ${input.balanceAfter.reason}`);
  if (!ATOMIC.test(input.balanceBefore.amount) || !ATOMIC.test(input.balanceAfter.amount)) {
    return failedRead(base, 'owner balance read is not a base-unit integer string');
  }

  const verdict = verifyPayout({
    payout: input.payout,
    requestedDebt: input.requestedDebt,
    minProfit: input.minProfit,
    balanceBefore: BigInt(input.balanceBefore.amount),
    balanceAfter: BigInt(input.balanceAfter.amount),
    ...(input.otherProfit === undefined ? {} : { otherProfit: input.otherProfit }),
    maxFlashFeeBps: input.maxFlashFeeBps,
    payee: input.ownerWallet as Address,
    ...(input.expectedOwner === undefined ? {} : { expectedOwner: input.expectedOwner as Address }),
  });
  if (!verdict.ok) return failedRead(base, verdict.reason ?? 'payout verification failed');
  return {
    ...base,
    proof: 'PROVEN',
    provenProfit: input.payout.profit.toString(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validate one stored row. Returns every problem by name; never repairs a row. */
export function validatePayoutRow(raw: unknown): { ok: true; row: PayoutLedgerRow } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['payout row is not an object'] };
  if (raw.version !== PAYOUT_LEDGER_VERSION) errors.push(`version must be ${PAYOUT_LEDGER_VERSION}`);
  for (const field of ['id', 'txHash', 'ownerWallet', 'asset', 'fee', 'balanceBefore', 'balanceAfter', 'readAtLosAngeles'] as const) {
    if (typeof raw[field] !== 'string' || raw[field].trim() === '') errors.push(`${field} is missing`);
  }
  if (typeof raw.txHash === 'string' && !TX_HASH.test(raw.txHash)) errors.push('txHash is not a 32-byte hex hash');
  if (raw.proof !== 'PROVEN' && raw.proof !== 'FAILED') errors.push('proof must be PROVEN or FAILED');
  if (raw.proof === 'PROVEN') {
    if (typeof raw.provenProfit !== 'string' || !ATOMIC.test(raw.provenProfit)) {
      errors.push('a PROVEN row needs an integer provenProfit');
    }
    if (typeof raw.balanceBefore !== 'string' || !ATOMIC.test(raw.balanceBefore)) {
      errors.push('a PROVEN row needs an integer balanceBefore');
    }
    if (typeof raw.balanceAfter !== 'string' || !ATOMIC.test(raw.balanceAfter)) {
      errors.push('a PROVEN row needs an integer balanceAfter');
    }
    if (raw.reason !== undefined) errors.push('a PROVEN row carries no FAILED reason');
  }
  if (raw.proof === 'FAILED') {
    if (raw.provenProfit !== null) errors.push('a FAILED row must not count profit (provenProfit must be null)');
    if (typeof raw.reason !== 'string' || raw.reason.trim() === '') errors.push('a FAILED row needs its reason');
  }
  if (errors.length > 0) return { ok: false, errors };
  const text = (field: string): string => (typeof raw[field] === 'string' ? raw[field] : '');
  const row: PayoutLedgerRow = {
    version: PAYOUT_LEDGER_VERSION,
    id: text('id'),
    txHash: text('txHash'),
    ownerWallet: text('ownerWallet'),
    asset: text('asset'),
    fee: text('fee'),
    provenProfit: raw.proof === 'PROVEN' ? text('provenProfit') : null,
    proof: raw.proof === 'PROVEN' ? 'PROVEN' : 'FAILED',
    ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
    balanceBefore: text('balanceBefore'),
    balanceAfter: text('balanceAfter'),
    readAtLosAngeles: text('readAtLosAngeles'),
  };
  return { ok: true, row };
}

/** Append one validated payout ledger row. An invalid row is refused before any byte is written. */
export function writePayoutRow(row: PayoutLedgerRow, file: string = PAYOUT_LEDGER_PATH): PayoutLedgerRow {
  const check = validatePayoutRow(row);
  if (!check.ok) throw new Error(`refusing to write an invalid payout row: ${check.errors.join('; ')}`);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(check.row)}\n`);
  return check.row;
}

/** Read every payout row. A missing file is an empty list; a bad line throws loudly. */
export function readPayoutRows(file: string = PAYOUT_LEDGER_PATH): PayoutLedgerRow[] {
  if (!existsSync(file)) return [];
  const rows: PayoutLedgerRow[] = [];
  for (const [index, rawLine] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = rawLine.trim();
    if (line === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`payout ledger ${file} line ${index + 1} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const check = validatePayoutRow(parsed);
    if (!check.ok) throw new Error(`payout ledger ${file} line ${index + 1} is invalid: ${check.errors.join('; ')}`);
    rows.push(check.row);
  }
  return rows;
}

/** Plain-text payout report: asset, fee, tx hash, before and after balance and the proven profit. */
export function formatPayoutReport(rows: readonly PayoutLedgerRow[], readAtLosAngeles: string): string {
  const lines: string[] = ['payout report — read-only; profit counts only when owner balance reads prove it arrived'];
  if (rows.length === 0) {
    lines.push('rows            0 (no payout proven yet)');
  } else {
    const proven = rows.filter((row) => row.proof === 'PROVEN');
    lines.push(`rows            ${rows.length} (PROVEN ${proven.length}, FAILED ${rows.length - proven.length})`);
    for (const row of rows) {
      lines.push('');
      lines.push(`tx              ${row.txHash}`);
      lines.push(`id              ${row.id}`);
      lines.push(`owner wallet    ${row.ownerWallet}`);
      lines.push(`asset           ${row.asset}`);
      lines.push(`fee             ${row.fee}`);
      lines.push(`balance before  ${row.balanceBefore}`);
      lines.push(`balance after   ${row.balanceAfter}`);
      lines.push(`proof           ${row.proof}`);
      lines.push(`profit proven   ${row.provenProfit === null ? 'NOT COUNTED' : row.provenProfit}`);
      if (row.reason !== undefined) lines.push(`reason          ${row.reason}`);
      lines.push(`read at         ${row.readAtLosAngeles}`);
    }
  }
  lines.push(`report read at  ${readAtLosAngeles}`);
  return lines.join('\n');
}
