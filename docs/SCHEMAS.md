# Supabase schemas

This page is the schema reference for every table the keeper writes. It has two
parts: the `keeper` mirror schema defined in `db/schema.sql`, and the
`public.fee_ledger` table defined in `db/public-fee-ledger.sql` and written by
`src/supabase.ts` through `writePublicFeeLedger`, automatically from the keeper
send path through `src/fee-ledger.ts`. Read time: 2026-12-17 13:45 UTC from the
newest main tree. This page describes the committed SQL and code.

## `keeper` schema (source: `db/schema.sql`)

The mirror is written only by `scripts/db-sync.ts` (or `scripts/supabase-sync.ts`)
after the local hash-chained audit log verifies. All seven tables have row level
security enabled and `anon`/`authenticated` privileges revoked (`db/schema.sql`).

### `keeper.audit_lines` (`db/schema.sql:16-28`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `seq` | `bigint` | primary key |
| `ts` | `timestamptz` | not null |
| `prev` | `text` | not null, 64-hex digest |
| `hash` | `text` | not null, unique, 64-hex digest |
| `event` | `jsonb` | not null |
| `ingested_at` | `timestamptz` | not null, default `now()` |

Indexes: `audit_lines_ts_idx (ts)`, `audit_lines_event_idx ((event ->> 'event'))`.
Retention: one row per verified audit line, copied verbatim; keep the trail.

### `keeper.executions` (`db/schema.sql:31-46`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `tx_hash` | `text` | primary key, `^0x[0-9a-f]{64}$` |
| `seq` | `bigint` | not null, references `keeper.audit_lines(seq)` on delete restrict |
| `ts` | `timestamptz` | not null |
| `block` | `bigint` | not null, `>= 0` |
| `borrower` | `text` | not null, 40-hex address |
| `gas_used` | `numeric(38,0)` | not null, `>= 0` |
| `payout_verified` | `boolean` | nullable |
| `profit_raw` | `numeric(78,0)` | nullable |
| `ingested_at` | `timestamptz` | not null, default `now()` |

Indexes: `executions_block_idx (block)`, `executions_ts_idx (ts)`. One row per
confirmed liquidation, keyed by `tx_hash`.

### `keeper.ingest_cursor` (`db/schema.sql:49-56`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `id` | `smallint` | primary key, default 1, check `id = 1` |
| `last_seq` | `bigint` | not null, `>= 0` |
| `last_hash` | `text` | not null, 64-hex digest |
| `updated_at` | `timestamptz` | not null, default `now()` |

Single-row cursor. A hash mismatch with the local chain refuses the sync.

### `keeper.audit_archives` (`db/schema.sql:59-70`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `id` | `bigserial` | primary key |
| `first_seq` | `bigint` | not null |
| `last_seq` | `bigint` | not null, check `last_seq >= first_seq` |
| `line_count` | `integer` | not null, `>= 0` |
| `sha256` | `text` | not null, unique, 64-hex digest |
| `body` | `bytea` | not null |
| `created_at` | `timestamptz` | not null, default `now()` |

Retention: byte-exact sealed audit files, one row per distinct `sha256`.

### `keeper.policy_snapshots` (`db/schema.sql:76-91`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `id` | `bigserial` | primary key |
| `captured_at` | `timestamptz` | not null, default `now()` |
| `day` | `date` | not null |
| `repaid_usd_today` | `numeric(20,8)` | not null, `>= 0` |
| `gas_usd_today` | `numeric(20,8)` | not null, `>= 0` |
| `consecutive_failures` | `integer` | not null, `>= 0` |
| `race_losses` | `integer` | not null, `>= 0` |
| `halted` | `boolean` | not null |
| `last_send_at` | `timestamptz` | nullable |

Index: `policy_snapshots_captured_idx (captured_at desc)`.

### `keeper.findings` (`db/schema.sql:93-107`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `id` | `bigserial` | primary key |
| `observed_at` | `timestamptz` | not null, default `now()` |
| `code` | `text` | not null, `^[a-z][a-z0-9_]{2,60}$` |
| `severity` | `text` | not null, one of `info`, `warn`, `error`, `critical` |
| `subject` | `text` | not null, length 1–120 |
| `detail` | `jsonb` | not null, default `{}` |
| `status` | `text` | not null, default `open`, one of `open`, `acknowledged`, `resolved` |

Indexes: unique `findings_open_idx (code, subject) where status = 'open'`;
`findings_observed_idx (observed_at desc)`. A resolved finding is not reopened
silently.

### `keeper.adjustments` (`db/schema.sql:109-126`)

| Column | Type | Key / rule |
| --- | --- | --- |
| `id` | `bigserial` | primary key |
| `proposed_at` | `timestamptz` | not null, default `now()` |
| `source` | `text` | not null, one of `monitor`, `ai`, `operator` |
| `knob` | `text` | not null, `^[A-Z][A-Z0-9_]{2,40}$` |
| `from_value` | `numeric` | not null |
| `to_value` | `numeric` | not null |
| `rationale` | `text` | not null, length 10–500 |
| `status` | `text` | not null, default `proposed`, one of `proposed`, `approved`, `rejected`, `applied` |
| `applied_at` | `timestamptz` | nullable; required when `applied` |
| `applied_by` | `text` | nullable; required when `applied` |

Index: `adjustments_status_idx (status, proposed_at desc)`.

### Views (`db/schema.sql:130-146`)

| View | Columns | Source |
| --- | --- | --- |
| `keeper.v_candidates` | `seq`, `ts`, `borrower`, `net_usd`, `debt_usd`, `rule` | `audit_lines` where `event = 'candidate'` |
| `keeper.v_skips` | `seq`, `ts`, `borrower`, `rule`, `reason` | `audit_lines` where `event = 'skip'` |
| `keeper.v_sends` | `seq`, `ts`, `borrower`, `via`, `debt_usd`, `tip_gwei`, `max_fee_gwei` | `audit_lines` where `event = 'send'` |

All three views use `security_invoker = true`, so the base tables' RLS stays in
force. Retention for the mirror follows the audit log: ship copies off the host;
the local chain proofs live in `docs/REPORTING.md` and `docs/MONEY-HANDLING-STANDARD.md`.

## `public.fee_ledger` (source: `db/public-fee-ledger.sql`, `db/public-notify-push.sql`, `src/roll.ts`, `src/fee-ledger.ts`, `src/supabase.ts`)

The table lives in the `public` schema. Its committed DDL is
`db/public-fee-ledger.sql`, read from the live project on 17 December 2026 and
safe to re-run. The table is written over PostgREST with
`content-profile: public` and `Prefer: resolution=ignore-duplicates,return=minimal`
(`src/supabase.ts:203`). A failed or short insert throws.

The keeper writes these rows automatically after each confirmed successful
trade. `src/keeper.ts` calls `writeSendFeeLedger` in `src/fee-ledger.ts` from
the `confirm` success path, right after it writes the trade audit line. The
module builds the two rows with `buildPublicFeeLedgerRowsForTrade` and posts
them through `writePublicFeeLedger`; it never throws into the send path. A failed
write is returned as `ok: false`, logged as an error and sent as an alert, and
never blocks or halts a liquidation. `scripts/supabase-sync.ts` through
`npm run supabase:sync` remains the idempotent retry and backfill for any missed
row (`npm run supabase:check` is read-only). `tests/fee-ledger.test.ts` pins the
automatic write path and the retry caller.

m226 added `writeAttemptFeeLedger` in `src/fee-ledger.ts` and
`buildPublicAttemptFeeLedgerRow` in `src/roll.ts` for any attempt, profitable or
not. It writes one `other` row through `writePublicFeeLedger`: a net below the
profit floor is marked `detail.outcome: FAILED`, `detail.profitable: false`
with the required `detail.reason`; a net that clears the floor is marked
`detail.outcome: SUCCESS`, `detail.profitable: true`. Both carry route, size,
gas, L1, flash fee, net, floor and the attempt time in `ts`. A below-floor
attempt with no reason is refused before any insert. Since m233 the keeper calls
`writeAttemptFeeLedger` from the send path in `src/keeper.ts` for every refusal
that ends an attempt before a send (wallet, payee, payout balance read, bid and
cap refusals, send failure) and for a send whose confirmed trade nets below the
floor (reverted, unconfirmed or below-floor success). Those rows are filed off
the keeper flow, never awaited, and a failed write is logged at error level and
alerted without changing the decision. `tests/keeper-send-ledger.test.ts` proves
the rows and the failing writer with scripted fakes; `tests/fee-ledger.test.ts`
runs the writer against a throwaway PGlite table with the fake Supabase client.

On insert, the live trigger `notify_fee_ins` calls `public.tg_notify_fee()`
(committed in `db/public-fee-ledger.sql`), which calls the shared Honeycomb
function `public.notify_push(text, text, text)` (committed in
`db/public-notify-push.sql`, which uses `net.http_post` from pg_net). Apply
`db/public-notify-push.sql` before `db/public-fee-ledger.sql`: the fee-ledger
DDL fails loudly when `public.notify_push` is missing instead of rebuilding the
table without its trigger.

| Column | Type | Meaning |
| --- | --- | --- |
| `project` | `text` | literal `block_recovery` |
| `chain` | `text` | configured chain name, `chainEntry(cfg.chainId).name` (`ethereum` on chain 1, `base` on chain 8453; default `base`) |
| `kind` | `text` | `gas` or `flash_loan_fee` for a confirmed trade; `other` for an attempt row from `writeAttemptFeeLedger` |
| `tx_hash` | `text` | transaction hash for a trade or attempt row; `refused:<rule>:<user>:<ms>:<seq>` for a pre-send refusal |
| `trade_hash` | `text` | same value as `tx_hash` |
| `native_amount` | `text` | 8-decimal USD text |
| `native_symbol` | `text` | literal `USD` |
| `usd_at_time` | `text` | 8-decimal USD text |
| `price_source` | `text` | literal `audit_trade_record` for a confirmed trade; `attempt_record` for an attempt row |
| `deductible` | `boolean` | literal `true` |
| `detail` | `jsonb` | `route`, `size_usd`, `gas_usd`, `flash_fee_usd`, `net_usd`, `usd_unit` (`1e-8 USD`); an attempt row adds `outcome`, `profitable`, `reason`, `l1_fee_usd` and `floor_usd` |
| `ts` | `timestamptz` | send timestamp |

Natural unique key: `(tx_hash, kind)`. Two rows per complete successful trade
(`gas` and `flash_loan_fee`); one `other` row per attempt from
`writeAttemptFeeLedger`. Source: `src/roll.ts` `buildPublicFeeLedgerRows`,
`buildPublicFeeLedgerRowsForTrade` and `buildPublicAttemptFeeLedgerRow`, and
tests in `tests/roll.test.ts` and `tests/fee-ledger.test.ts`.

## How this page stays true

`tests/readiness-gates.test.ts` parses every table and column in `db/schema.sql`
and every field of the `public.fee_ledger` row in `src/roll.ts`, and fails when a
table or column is missing from this page. See `docs/TEST-RED-PROOFS.md`.
