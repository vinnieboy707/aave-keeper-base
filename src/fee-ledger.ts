/**
 * Automatic public.fee_ledger write for one confirmed keeper trade.
 *
 * The keeper calls `writeSendFeeLedger` from the confirmation path after it
 * writes the trade audit line. The module builds the same `gas` and
 * `flash_loan_fee` rows the manual supabase sync derives, and posts them
 * through `writePublicFeeLedger`.
 *
 * A Supabase outage is post-trade bookkeeping, not a trade failure: every
 * failure is returned as `ok: false` with the first error line, so the caller
 * can log and alert loudly without throwing into the send path. Every insert is
 * idempotent on `(tx_hash, kind)`, so `npm run supabase:sync` retries any row
 * this write missed.
 */
import {
  buildPublicFeeLedgerRowsForTrade,
  type RollSend,
  type RollTrade,
} from './roll.js';
import {
  supabaseConfig,
  writePublicFeeLedger,
  type FetchLike,
  type PostResult,
  type SupabaseConfig,
} from './supabase.js';

export interface SendFeeLedgerOptions {
  /** Chain name written to `public.fee_ledger.chain`; defaults to `base`. */
  chain?: string;
  /** Environment for SUPABASE_URL and the service key; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Injected for tests; defaults to `supabaseConfig(options.env)`. */
  config?: () => SupabaseConfig;
  /** Injected for tests; defaults to the global fetch. */
  fetchImpl?: FetchLike;
}

export interface SendFeeLedgerResult {
  ok: boolean;
  /** Fee rows the trade produced: two for a complete success, zero otherwise. */
  rows: number;
  /** Rows the endpoint accepted. */
  inserted: number;
  /** First error line when the write failed; absent on success. */
  error?: string;
}

export async function writeSendFeeLedger(
  send: RollSend,
  trade: RollTrade,
  options: SendFeeLedgerOptions = {},
): Promise<SendFeeLedgerResult> {
  const rows = buildPublicFeeLedgerRowsForTrade(send, trade, options.chain);
  if (rows.length === 0) {
    return {
      ok: false,
      rows: 0,
      inserted: 0,
      error: `fee ledger row not built for tx ${send.hash}: the trade record is not a complete success`,
    };
  }

  let result: PostResult;
  try {
    const cfg = options.config === undefined ? supabaseConfig(options.env) : options.config();
    result = await writePublicFeeLedger(
      cfg,
      rows,
      options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl },
    );
  } catch (err) {
    return {
      ok: false,
      rows: rows.length,
      inserted: 0,
      error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err),
    };
  }
  return { ok: true, rows: rows.length, inserted: result.inserted };
}
