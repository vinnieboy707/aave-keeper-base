# m309 table-writer comments and queue row closures (2026-12-23)

[← docs map](../INDEX.md)

Chenzo approved the schema comment change and said to act on his behalf. This
page records the live Supabase work in project `cgahfflzotplqsanetbb`: three
`COMMENT ON TABLE` writes, six `public.completed_stages` inserts, and the close
of the queued table-writer rows with live read-back proof.

No money moved, no key was read, and no repo code file changed. All times are
UTC unless marked PST. December is PST (UTC-8).

## 1. Rows in scope

The live queue had six queued rows titled `writer named in comment`, one `-a`
and one `-b` row for each of three tables:

- `g-tbl-chain_trade_intents-writer-a` and `-b`
- `g-tbl-council_superseded-writer-a` and `-b`
- `g-tbl-milestone_rotate_2026_12_12-writer-a` and `-b`

The task text said 8 rows, but it named these six IDs. A live read of all 33
queued `public.queue_rows` at 2026-12-23 10:04:57 UTC found only these six rows
with a table-writer title or evidence. No other queued table-writer row exists.

## 2. True writer check: repo and live trigger

| Table | Chain | Repo code check | Live trigger and function check | Live data | True writer |
| --- | --- | --- | --- | --- | --- |
| `public.chain_trade_intents` | `base` (per row, read the `chain` column; the live row has `chain` `base`) | No writer. `git grep` outside docs, data, tests, jobs and handoff finds only readers and a write refusal: `cloud-brain/src/watch.ts` `readMoneyStatus()` reads it, `cloud-brain/src/status.ts` prints it, and `cloud-brain/src/memory.ts` `assertWritableTable()` refuses writes through `MONEY_TABLES`. | `pg_trigger` has two triggers, both notify only: `notify_trade_intent_ins` (AFTER INSERT) and `notify_trade_intent_upd` (AFTER UPDATE OF state) call `public.tg_notify_trade_intent()`. Its body only calls `public.notify_push(...)` and does not write the table. | 1 row, written 2026-12-12T11:41:23Z. | **ad-hoc SQL only** |
| `public.council_superseded` | `base` (council proposals 4 and 5 both have `target_chain` `base`) | 0 code references in the repo. | `pg_trigger` has **NONE** for the table. A `pg_proc` search of every non-system schema found no function source naming or writing the table. | 1 row: proposal 4 superseded by 5 at 2026-12-12T11:41:04Z, matching the `supersede` step in `milestone_rotate_2026_12_12`. | **ad-hoc SQL only** |
| `public.milestone_rotate_2026_12_12` | `base` (snapshot of council proposals 4 and 5, both `target_chain` `base`) | 0 code references in the repo. | `pg_trigger` has **NONE** for the table. The same `pg_proc` search found no function source naming or writing the table. | 14 rows, one-time snapshot written 2026-12-12T11:38:29Z to 11:41:23Z. | **ad-hoc SQL only** |

No code module was invented. The repo has no writer module for any of the three
tables, and the live triggers do not write them.

## 3. Table comments written and read back live

Three single-statement `COMMENT ON TABLE` writes ran through Supabase SQL at
2026-12-23 10:04 UTC.

| Table | Comment now stored live |
| --- | --- |
| `public.chain_trade_intents` | `chain: base (per row, read the chain column; live row has chain base) \| writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has only notify triggers notify_trade_intent_ins and notify_trade_intent_upd -> public.tg_notify_trade_intent, which calls notify_push and does not write the table; repo reads in cloud-brain/src/watch.ts readMoneyStatus() and refuses writes in cloud-brain/src/memory.ts assertWritableTable()) \| 1 row written 2026-12-12T11:41:23Z` |
| `public.council_superseded` | `chain: base (council proposals 4 and 5 both have target_chain base) \| writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has NONE and live pg_proc has no function naming or writing the table; repo has 0 code references) \| 1 row: proposal 4 superseded by 5 at 2026-12-12T11:41:04Z, matching milestone_rotate_2026_12_12 step supersede` |
| `public.milestone_rotate_2026_12_12` | `chain: base (snapshot of council proposals 4 and 5, both target_chain base) \| writer: ad-hoc SQL only (no code module, no repo file, no writer function; live pg_trigger has NONE and live pg_proc has no function naming or writing the table; repo has 0 code references) \| one-time snapshot of 14 rows written 2026-12-12T11:38:29Z to 11:41:23Z` |

Live read-back at 2026-12-23T10:04:57Z / 2026-12-23 02:04:57 PST:

- `obj_description(c.oid, 'pg_class')` and the `pg_description` table row agree
  for all three tables (`methods_agree = true`).
- Each table has 1 `pg_description` row and a non-null comment naming the chain,
  the writer (`ad-hoc SQL only`) and where it lives (no code module, no repo
  file, no writer function).

## 4. `public.completed_stages` rows inserted

Six rows were inserted, one per queue row, stage `queue`, repo
`vinnieboy707/aave-keeper-base`, source
`public.queue_rows + live pg_catalog.obj_description(pg_class) and pg_description readback on cgahfflzotplqsanetbb`.
Each evidence field holds value, source, `read_utc=2026-12-23T10:04:57Z` and
`read_pt=2026-12-23 02:04:57 PST`.

| id | piece | completed_at |
| --- | --- | --- |
| 1535 | `g-tbl-chain_trade_intents-writer-a` | 2026-12-23 10:05:28.649278+00 |
| 1536 | `g-tbl-council_superseded-writer-a` | 2026-12-23 10:05:28.679346+00 |
| 1537 | `g-tbl-milestone_rotate_2026_12_12-writer-a` | 2026-12-23 10:05:28.707331+00 |
| 1538 | `g-tbl-council_superseded-writer-b` | 2026-12-23 10:05:28.738269+00 |
| 1539 | `g-tbl-chain_trade_intents-writer-b` | 2026-12-23 10:05:28.787819+00 |
| 1540 | `g-tbl-milestone_rotate_2026_12_12-writer-b` | 2026-12-23 10:05:29.191746+00 |

## 5. Queue rows closed

Each row was updated once with `WHERE id = ... AND state = 'queued' AND revision = 6`.
Each returned one row: `state = done`, `revision = 7`, `updated_by = freebuff`.
Each row's `evidence` ends with the comment value, the live source,
`read_utc=2026-12-23T10:04:57Z`, `read_pt=2026-12-23 02:04:57 PST`, and the
`completed_stages` id. `row_hash` was left unchanged, as in m232, m235 and m308.

| Queue row | completed_stages id | updated_at |
| --- | --- | --- |
| `g-tbl-chain_trade_intents-writer-a` | 1535 | 2026-12-23 10:05:50.014463+00 |
| `g-tbl-chain_trade_intents-writer-b` | 1539 | 2026-12-23 10:05:49.952103+00 |
| `g-tbl-council_superseded-writer-a` | 1536 | 2026-12-23 10:05:50.035307+00 |
| `g-tbl-council_superseded-writer-b` | 1538 | 2026-12-23 10:05:50.000706+00 |
| `g-tbl-milestone_rotate_2026_12_12-writer-a` | 1537 | 2026-12-23 10:05:49.996904+00 |
| `g-tbl-milestone_rotate_2026_12_12-writer-b` | 1540 | 2026-12-23 10:05:49.999033+00 |

Fresh read-back at 2026-12-23T10:05:57Z / 2026-12-23 02:05:57 PST:

- All six rows are `state = done`, `revision = 7`, `updated_by = freebuff`.
- All six `completed_stages` rows 1535-1540 are present and each has
  `has_value = true`, `has_source = true`, `has_read_utc = true`,
  `has_read_pt = true`.
- Queue counts before the close: done 1352, next 1, queued 33, total 1386,
  open 34. After the close: **done 1358, next 1, queued 27, total 1386, open 28**.

## 6. Limits

- Only the three table comments, six `completed_stages` rows and six
  `public.queue_rows` rows were written. No other queue row changed.
- `public.table_labels` still shows `UNLABELLED` for the three tables; it was
  not in scope and was not changed.
- No chain send, no key read, no billing or subscription action, and no phone
  action happened in this task.
