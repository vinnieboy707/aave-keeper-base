// PURPOSE: Records export: turning the audit trail into something a filing can use.
/**
 * Records export: turning the audit trail into something a filing can use.
 *
 * Two rules shape this module.
 *
 * 1. Never lose a row. An audit line that cannot be parsed, a transaction whose
 *    receipt has no LiquidationCall, an asset whose symbol will not read — each
 *    becomes a row with the gap named in `note`, not a silently shorter file. A
 *    filing built on quietly dropped rows is worse than no filing.
 *
 * 2. No floating point in money. USD values are computed in 8-decimal integers,
 *    the same base unit Aave's oracle answers in, so a total is exact and
 *    reproducible rather than "about right".
 */

export interface ExecutionRecord {
  seq: number;
  /** ISO timestamp from the audit line, i.e. when the keeper recorded it. */
  ts: string;
  hash: string;
  user: string;
  block: number;
  gasUsed: string;
  payoutVerified: boolean | null;
  /** Debt-asset units as recorded by the payout verifier; unit comes from the debt asset. */
  profitRaw: string | null;
}

export interface ParsedAudit {
  records: ExecutionRecord[];
  /** Lines that were not parseable JSON, and executed lines missing hash/block. */
  skipped: number;
  /** Executed lines dropped because the same hash already appeared. */
  duplicates: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

/**
 * Extracts `executed` lines. Duplicates by transaction hash collapse to the
 * first occurrence: a resumed keeper can write the same confirmation twice, and
 * counting it twice would inflate every total.
 */
export function parseExecutions(lines: readonly string[]): ParsedAudit {
  const records: ExecutionRecord[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let duplicates = 0;

  for (const line of lines) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skipped += 1;
      continue;
    }
    const event = asRecord(parsed);
    if (event === undefined || event.event !== 'executed') continue;

    // The audit chain's own `hash` is the chain link; a transaction hash lives
    // under `txHash`. Lines written before that split are read by `hash`.
    const hash =
      typeof event.txHash === 'string' ? event.txHash : typeof event.hash === 'string' ? event.hash : undefined;
    const block = typeof event.block === 'number' ? event.block : undefined;
    const user = typeof event.user === 'string' ? event.user : undefined;
    if (hash === undefined || block === undefined || user === undefined) {
      skipped += 1;
      continue;
    }
    if (seen.has(hash.toLowerCase())) {
      duplicates += 1;
      continue;
    }
    seen.add(hash.toLowerCase());

    records.push({
      seq: typeof event.seq === 'number' ? event.seq : 0,
      ts: typeof event.ts === 'string' ? event.ts : '',
      hash,
      user,
      block,
      gasUsed: typeof event.gasUsed === 'string' ? event.gasUsed : '',
      payoutVerified: typeof event.payoutVerified === 'boolean' ? event.payoutVerified : null,
      profitRaw: typeof event.profit === 'string' ? event.profit : null,
    });
  }

  records.sort((a, b) => a.block - b.block || a.seq - b.seq);
  return { records, skipped, duplicates };
}

/** USD in 8 decimals, exactly as Aave's oracle base unit. */
export function usd8(amount: bigint, decimals: number, price8: bigint): bigint {
  if (decimals < 0 || !Number.isInteger(decimals)) throw new Error(`decimals must be a non-negative integer, got ${decimals}`);
  if (price8 < 0n) throw new Error('price cannot be negative');
  return (amount * price8) / 10n ** BigInt(decimals);
}

/** Renders an 8-decimal USD integer as a fixed string, never as a float. */
export function formatUsd8(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 100_000_000n;
  const fraction = abs % 100_000_000n;
  return `${negative ? '-' : ''}${whole}.${fraction.toString().padStart(8, '0')}`;
}

/** RFC 4180 field: quote when it contains a comma, quote, newline or leading/trailing space. */
function csvField(value: string | number | bigint | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'bigint' ? value.toString() : String(value);
  const needsQuotes = /[",\r\n]/.test(text) || text !== text.trim();
  return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRow(fields: readonly (string | number | bigint | boolean | null | undefined)[]): string {
  return fields.map(csvField).join(',');
}

/** CRLF line endings: the shape spreadsheet importers expect. */
export function renderCsv(header: readonly string[], rows: readonly (readonly (string | number | bigint | boolean | null | undefined)[])[]): string {
  return [csvRow(header), ...rows.map(csvRow)].join('\r\n') + '\r\n';
}

export interface CsvTotals {
  rows: number;
  collateralUsd8: bigint;
  debtUsd8: bigint;
  gasUsd8: bigint;
}

/** Sums only rows whose USD cells parsed; a blank cell contributes nothing. */
export function sumUsd(rows: readonly { collateralUsd8?: bigint; debtUsd8?: bigint; gasUsd8?: bigint }[]): CsvTotals {
  let collateral = 0n;
  let debt = 0n;
  let gas = 0n;
  for (const row of rows) {
    collateral += row.collateralUsd8 ?? 0n;
    debt += row.debtUsd8 ?? 0n;
    gas += row.gasUsd8 ?? 0n;
  }
  return { rows: rows.length, collateralUsd8: collateral, debtUsd8: debt, gasUsd8: gas };
}
