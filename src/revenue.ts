/**
 * Usage and revenue report from D1.
 *
 * Calls come from the metering table (usage_day) and each key's plan from
 * api_keys. Money comes only from revenue_entry, which starts empty: the
 * report shows $0.00 until a confirmed sale is recorded. No value is guessed
 * and no call is counted as paid unless its key is on a paid plan.
 */

export type RevenueSource = "api.market" | "direct";

export interface RevenueSale {
  readonly day: string;
  readonly source: RevenueSource;
  readonly description: string;
  readonly amountUsd: string;
  readonly note: string;
  readonly recordedAt: string;
}

export interface RevenueDayRow {
  readonly day: string;
  readonly calls: number;
  readonly freeCalls: number;
  readonly paidCalls: number;
  readonly marketplaceCalls: number;
  readonly otherCalls: number;
  readonly revenueUsd: string;
  readonly sales: number;
}

export interface RevenueTotals {
  readonly calls: number;
  readonly freeCalls: number;
  readonly paidCalls: number;
  readonly marketplaceCalls: number;
  readonly otherCalls: number;
  readonly revenueUsd: string;
  readonly sales: number;
}

export interface RevenueReport {
  readonly from: string;
  readonly to: string;
  readonly dayTimeZone: "UTC";
  readonly totals: RevenueTotals;
  readonly days: readonly RevenueDayRow[];
  readonly revenueEntries: readonly RevenueSale[];
  readonly note: string;
}

export class RevenueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RevenueError";
  }
}

const MAX_CENTS = 100_000_000_000;

/** Reads a dollar amount with at most 2 decimals into whole cents. No floats. */
export function parseUsdToCents(raw: unknown): number {
  let text: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) throw new RevenueError("amountUsd must be zero or more.");
    text = raw.toFixed(2);
  } else if (typeof raw === "string") {
    text = raw.trim();
  } else {
    throw new RevenueError('amountUsd is required, for example "29.00".');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new RevenueError('amountUsd must be a dollar amount with at most 2 decimals, for example "29.00".');
  }
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) {
    throw new RevenueError("amountUsd is too large.");
  }
  return cents;
}

/** Formats whole cents as a dollar string such as "0.00" or "29.00". */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RevenueError("cents must be a whole number zero or more.");
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkDay(day: string, label: string): string {
  if (!DAY_RE.test(day)) throw new RevenueError(`${label} must be YYYY-MM-DD in UTC.`);
  const parsed = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new RevenueError(`${label} is not a real UTC day: ${day}`);
  }
  return day;
}

/** Lists every UTC day from `from` to `to`, both included. Max 366 days. */
export function listDays(from: string, to: string): readonly string[] {
  const start = Date.parse(`${checkDay(from, "from")}T00:00:00.000Z`);
  const end = Date.parse(`${checkDay(to, "to")}T00:00:00.000Z`);
  if (end < start) throw new RevenueError("from must not be after to.");
  const days: string[] = [];
  for (let t = start; t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
    if (days.length > 366) throw new RevenueError("Date range is longer than 366 days. Ask for a smaller range.");
  }
  return days;
}

const NOTE =
  "Calls come from the D1 usage meter. freeCalls, paidCalls and marketplaceCalls come from each key's plan. " +
  "revenueUsd counts only sales recorded with POST /admin/revenue; the ledger starts at $0.00, so a recorded sale " +
  "is the only money shown. API.market collects buyer payments and pays sellers monthly; record each confirmed sale " +
  "here after it is paid.";

export interface RecordSaleInput {
  readonly day?: unknown;
  readonly source?: unknown;
  readonly description?: unknown;
  readonly amountUsd?: unknown;
  readonly note?: unknown;
}

export async function recordSale(db: D1Database, input: RecordSaleInput, now: Date): Promise<RevenueSale> {
  const dayRaw = input.day === undefined ? UTC_DAY(now) : input.day;
  if (typeof dayRaw !== "string") throw new RevenueError("day must be YYYY-MM-DD in UTC.");
  const day = checkDay(dayRaw, "day");
  if (input.source !== "api.market" && input.source !== "direct") {
    throw new RevenueError('source must be "api.market" or "direct".');
  }
  const source: RevenueSource = input.source;
  const cents = parseUsdToCents(input.amountUsd);
  for (const [label, value] of [["description", input.description], ["note", input.note]] as const) {
    if (value !== undefined && typeof value !== "string") throw new RevenueError(`${label} must be a string when present.`);
  }
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 200) : "";
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) : "";
  const recordedAt = now.toISOString();
  try {
    await db
      .prepare(
        "INSERT INTO revenue_entry (day, source, description, amount_cents, note, recorded_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      )
      .bind(day, source, description, cents, note, recordedAt)
      .run();
  } catch (error) {
    throw new RevenueError(
      `Could not record the sale. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  return { day, source, description, amountUsd: formatCents(cents), note, recordedAt };
}

function UTC_DAY(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export async function readRevenueReport(db: D1Database, from: string, to: string): Promise<RevenueReport> {
  const daysList = listDays(from, to);
  let usageRows: { day: string; calls: number; keys: string }[];
  let keysRows: { id: string; plan: string }[];
  let saleRows: { day: string; source: string; description: string; amount_cents: number; note: string; recorded_at: string }[];
  try {
    const [usage, keys, sales] = await Promise.all([
      db
        .prepare("SELECT day, calls, keys FROM usage_day WHERE day >= ?1 AND day <= ?2 ORDER BY day")
        .bind(from, to)
        .all<{ day: string; calls: number; keys: string }>(),
      db.prepare("SELECT id, plan FROM api_keys").all<{ id: string; plan: string }>(),
      db
        .prepare(
          "SELECT day, source, description, amount_cents, note, recorded_at FROM revenue_entry WHERE day >= ?1 AND day <= ?2 ORDER BY day, id",
        )
        .bind(from, to)
        .all<{ day: string; source: string; description: string; amount_cents: number; note: string; recorded_at: string }>(),
    ]);
    usageRows = usage.results;
    keysRows = keys.results;
    saleRows = sales.results;
  } catch (error) {
    throw new RevenueError(
      `Could not read the usage or revenue tables. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const planByKey = new Map<string, string>();
  for (const row of keysRows) planByKey.set(row.id, row.plan);

  const byDay = new Map<string, { calls: number; free: number; paid: number; market: number; other: number; cents: number; sales: number }>();
  for (const day of daysList) byDay.set(day, { calls: 0, free: 0, paid: 0, market: 0, other: 0, cents: 0, sales: 0 });

  for (const row of usageRows) {
    const bucket = byDay.get(row.day);
    if (bucket === undefined) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.keys);
    } catch {
      throw new RevenueError(`usage counter for ${row.day} is not readable JSON; refusing to report it as zero.`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new RevenueError(`usage counter for ${row.day} is not an object; refusing to report it as zero.`);
    }
    bucket.calls = row.calls;
    for (const [keyId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new RevenueError(`usage counter for ${keyId} on ${row.day} is not a number; refusing to guess.`);
      }
      if (keyId === "marketplace") bucket.market += value;
      else if (planByKey.get(keyId) === "paid") bucket.paid += value;
      else if (planByKey.get(keyId) === "free") bucket.free += value;
      else bucket.other += value;
    }
  }

  const entries: RevenueSale[] = [];
  for (const row of saleRows) {
    const bucket = byDay.get(row.day);
    if (bucket !== undefined) {
      bucket.cents += row.amount_cents;
      bucket.sales += 1;
    }
    entries.push({
      day: row.day,
      source: row.source === "direct" ? "direct" : "api.market",
      description: row.description,
      amountUsd: formatCents(row.amount_cents),
      note: row.note,
      recordedAt: row.recorded_at,
    });
  }

  const days: RevenueDayRow[] = [];
  const totals = { calls: 0, free: 0, paid: 0, market: 0, other: 0, cents: 0, sales: 0 };
  for (const day of daysList) {
    const bucket = byDay.get(day);
    if (bucket === undefined) continue;
    days.push({
      day,
      calls: bucket.calls,
      freeCalls: bucket.free,
      paidCalls: bucket.paid,
      marketplaceCalls: bucket.market,
      otherCalls: bucket.other,
      revenueUsd: formatCents(bucket.cents),
      sales: bucket.sales,
    });
    totals.calls += bucket.calls;
    totals.free += bucket.free;
    totals.paid += bucket.paid;
    totals.market += bucket.market;
    totals.other += bucket.other;
    totals.cents += bucket.cents;
    totals.sales += bucket.sales;
  }

  return {
    from,
    to,
    dayTimeZone: "UTC",
    totals: {
      calls: totals.calls,
      freeCalls: totals.free,
      paidCalls: totals.paid,
      marketplaceCalls: totals.market,
      otherCalls: totals.other,
      revenueUsd: formatCents(totals.cents),
      sales: totals.sales,
    },
    days,
    revenueEntries: entries,
    note: NOTE,
  };
}
