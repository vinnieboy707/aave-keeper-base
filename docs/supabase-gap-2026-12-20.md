# Supabase gap survey — 2026-12-20

**No Supabase service key is in this workspace. Part 1 stops after this read-only survey; Part 2 and Part 3 are not started.**

Read time: **2026-12-20 18:04:32 PST (America/Los_Angeles, UTC-08:00)**,
2026-12-21T02:04:32Z. Repo and schema files were read at the same time from the
commits named below. No Supabase table, row, function or log was read or written
with a key. No key or secret value is printed on this page.

A failed read is never reported as zero. Every live cell below says
**NOT QUERIED — missing key**: the table or function may exist, so this page
does not call it missing and does not report a live table count of zero.

## 1. Read-only check and exact query used

### Key-presence check (exact commands and result)

- Environment variable names only:
  `env | cut -d= -f1 | grep -E '^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|POSTGRES|DATABASE)'`
  returned no lines (`NO_MATCHING_ENV_NAMES`).
- Secret-file variable-name scan (Node fs read; values never printed; names
  matched `/SUPA|POSTGRES|DATABASE/i`): checked `.env`, `.env.local`,
  `.env.production`, `secrets.env`, `~/.config/aave-keeper/secrets.env`,
  `~/.config/freebuff-terminal/env`, `~/.keeper/secrets.env` and
  `~/.secrets.env`. Only `.env.local` exists, and it holds no
  Supabase/DATABASE/POSTGRES key name. The other paths do not exist in this
  workspace.
- Read-only unauthenticated probe, no key sent:
  `curl -sS -m 15 -o /tmp/supa_probe.out -w '%{http_code}' https://cgahfflzotplqsanetbb.supabase.co/rest/v1/`
  returned **HTTP 401**, curl exit 0. The response body was discarded and not
  printed. Project ref `cgahfflzotplqsanetbb` is the shared project named in
  `cloud-brain/wrangler.toml`, `src/supabase.ts` callers and
  `scripts/terminal-pickup.mjs`.

### Catalog query prepared and NOT SENT (no service key)

The exact read-only catalog query that would list every shared-Supabase table
(expected to be sent over PostgREST or a direct `pg` read-only connection) is:

```sql
select table_schema, table_name
from information_schema.tables
where table_schema in ('public', 'keeper')
order by table_schema, table_name;
```

The attached catalog paths in this repo are
`/rest/v1/tables?select=table_name&table_schema=eq.keeper&order=table_name.asc`
with `Accept-Profile: information_schema` (`src/integrity.ts`) and
`/rest/v1/<table>?select=*` per table. Neither was sent with a key. The
Management API list `GET https://api.supabase.com/v1/projects/cgahfflzotplqsanetbb/functions`
and the CLI command `supabase functions list --project-ref cgahfflzotplqsanetbb`
were also **not sent**: no service key, access token or logged-in CLI session
exists here.

### Repo survey sources and exact search used

- `aave-keeper-base` at commit `8fa38f527f7f55a5ee33571abbfa38835a75493a`:
  read `db/schema.sql`, `db/public-fee-ledger.sql`,
  `db/terminal_pickup_v1.sql`, `db/public-notify-push.sql`,
  `cloud-brain/schema/brain_memory.sql`, `scripts/db-sync.ts`,
  `scripts/supabase-sync.ts`, `scripts/terminal-pickup.mjs`,
  `scripts/ops-monitor.ts`, `scripts/ops-apply.ts`, `scripts/queue-floor-check.mjs`,
  `src/db.ts`, `src/supabase.ts`, `src/fee-ledger.ts`, `src/loop.ts`,
  `src/hub-loop.ts`, `src/integrity.ts`, `src/ops.ts`,
  `cloud-brain/src/memory.ts`, `cloud-brain/src/watch.ts`,
  `cloud-brain/src/status.ts`, `cloud-brain/wrangler.toml`,
  `docs/SCHEMAS.md`, `docs/LOOP.md` and `docs/TERMINAL-PICKUP.md`.
  Search pattern: `create table`, `create or replace (view|function)`, `/rest/v1/`,
  `from('...')`, `postRows(`, `rpc(`, and table names across `src/`, `scripts/`,
  `db/` and `cloud-brain/`.
- `chronos-console` is not present as a directory in this workspace. It was
  surveyed read-only from a GitHub clone at commit
  `e5ebbbc40381112051d86286f84884011397d351` (2026-12-19 09:56:35 -0800,
  Merge pull request #47), made with:
  `git clone --depth 1 https://github.com/vinnieboy707/chronos-console.git /tmp/chronos-survey`.
  Read files: `ingest/chronos-console/server/schema.sql`,
  `ingest/chronos-console/server/migrations/*.sql` (8 files),
  `ingest/chronos-console/server/functions/*/*.ts`,
  `ingest/chronos-console/docs/API.md`,
  `ingest/chronos-console/lib/sync.cjs`,
  `ingest/chronos-console/lib/geniehistory.cjs`,
  `ingest/chronos-console/lib/handoffreport.cjs`,
  `ingest/chronos-console/server/DEPLOYED.json` and the companion
  `chronos-console` repository audit `edge-function-drift-2026-12-19.md`
  (under that repository's `docs/audit/` folder, not in this tree).
- `relay-agent` is not in `aave-keeper-base` or `chronos-console`. Its source was
  read read-only from `honeycomb-mcp-server` at commit
  `c900a6c2fe95a2ca2c363978dd88b706762b579f` (2026-12-18 20:41:43 -0800):
  `relay-worker/supabase/functions/relay-agent/index.ts`.

## 2. `aave-keeper-base` (keeper)

### Keeper expected tables and writers

Every live cell is **NOT QUERIED — missing key**.

| Table | Source in repo | Writer in code | Live existence 2026-12-20 |
| --- | --- | --- | --- |
| `keeper.audit_lines` | `db/schema.sql` | `src/db.ts` via `scripts/db-sync.ts`; `scripts/supabase-sync.ts` (`postRows('audit_lines')`) | NOT QUERIED — missing key |
| `keeper.executions` | `db/schema.sql` | `src/db.ts` via `scripts/db-sync.ts`; `scripts/supabase-sync.ts` (`postRows('executions')`) | NOT QUERIED — missing key |
| `keeper.ingest_cursor` | `db/schema.sql` | `src/db.ts` via `scripts/db-sync.ts`; `scripts/supabase-sync.ts` (`postRows('ingest_cursor')`) | NOT QUERIED — missing key |
| `keeper.audit_archives` | `db/schema.sql` | `src/db.ts` via `scripts/db-sync.ts`; `scripts/supabase-sync.ts` stores the audit file in Storage when `--archive` is passed | NOT QUERIED — missing key |
| `keeper.policy_snapshots` | `db/schema.sql` | `src/db.ts` via `scripts/db-sync.ts`; `scripts/supabase-sync.ts` (`postRows('policy_snapshots')`) | NOT QUERIED — missing key |
| `keeper.findings` | `db/schema.sql` | `scripts/ops-monitor.ts` (insert open finding) | NOT QUERIED — missing key |
| `keeper.adjustments` | `db/schema.sql` | `scripts/ops-monitor.ts` (insert proposed); `scripts/ops-apply.ts` (marks applied with operator name) | NOT QUERIED — missing key |
| `public.fee_ledger` | `db/public-fee-ledger.sql` | `src/fee-ledger.ts` -> `src/supabase.ts` `writePublicFeeLedger`; backfill `scripts/supabase-sync.ts`; trigger `notify_fee_ins` calls `public.tg_notify_fee()` -> `public.notify_push()` | NOT QUERIED — missing key |
| `public.terminal_commands` | `db/terminal_pickup_v1.sql` | `scripts/terminal-pickup.mjs` claims through `public.terminal_claim(text)` and updates status, timestamps and exit code | NOT QUERIED — missing key |
| `public.terminal_output` | `db/terminal_pickup_v1.sql` | `scripts/terminal-pickup.mjs` (insert per run or refusal) | NOT QUERIED — missing key |
| `public.terminal_heartbeats` | `db/terminal_pickup_v1.sql` | `scripts/terminal-pickup.mjs` (on start and every 60 seconds) | NOT QUERIED — missing key |
| `public.brain_memory` | `cloud-brain/schema/brain_memory.sql` | `cloud-brain/src/memory.ts` `createSupabaseMemory.write`; preflight reads it | NOT QUERIED — missing key |
| `public.project_events` | chronos-console migration `2026-12-14-project-loop.sql`; expected by `src/loop.ts` | `src/loop.ts` `emit` direct REST POST; `src/hub-loop.ts` sends to chronos `ingest`, which calls `loop_event_write` | NOT QUERIED — missing key |
| `public.project_instructions` | chronos-console migration `2026-12-14-project-loop.sql`; read by `src/loop.ts` | none in `aave-keeper-base` code; read-only (`readInstructions`); writer is chronos-console SQL and `decisions` | NOT QUERIED — missing key |
| `public.chain_trade_intents` | not defined in this repo; read by `cloud-brain/src/watch.ts` and listed in `cloud-brain/src/memory.ts` | none in `aave-keeper-base` code; read-only | NOT QUERIED — missing key |
| `public.council_proposals` | not defined in this repo; read by `cloud-brain/src/watch.ts` and listed in `cloud-brain/src/memory.ts` | none in `aave-keeper-base` code; read-only | NOT QUERIED — missing key |
| `public.queue_rows` | not defined in this repo; read by `cloud-brain/src/watch.ts` and `scripts/queue-floor-check.mjs` | none in `aave-keeper-base` code; read-only | NOT QUERIED — missing key |

Keeper views expected by the repo, not base tables:

| View | Source in repo | Live existence 2026-12-20 |
| --- | --- | --- |
| `keeper.v_candidates` | `db/schema.sql` | NOT QUERIED — missing key |
| `keeper.v_skips` | `db/schema.sql` | NOT QUERIED — missing key |
| `keeper.v_sends` | `db/schema.sql` | NOT QUERIED — missing key |
| `public.terminal_latest` | `db/terminal_pickup_v1.sql` | NOT QUERIED — missing key |

SQL functions and triggers expected by the repo: `public.terminal_claim(text)`,
`public.notify_push(text, text, text)`, `public.tg_notify_fee()`,
`public.income`-unrelated trigger `notify_fee_ins` on `public.fee_ledger`, and the
`keeper` schema/RLS/grants in `db/schema.sql`. Their live existence is also
**NOT QUERIED — missing key**.

### Edge functions

`aave-keeper-base` has **no Supabase edge functions** in the repo (`supabase/functions`
does not exist; `cloud-brain` is a Cloudflare Worker, not an edge function).
The keeper calls chronos-console functions through `src/hub-loop.ts` and
`.env.example`: `ingest` for signed loop events, `decisions` for instructions,
and `release` for device enrollment. Shared Supabase deployment of those
functions is recorded in section 4; live deployment today is **NOT QUERIED —
missing key**.

### Tables with no writer in code (`aave-keeper-base`)

- `public.project_instructions` — read-only in this repo; writer is chronos-console.
- `public.chain_trade_intents` — read-only in this repo; no writer found here.
- `public.council_proposals` — read-only in this repo; no writer found here.
- `public.queue_rows` — read-only in this repo; no writer found here.

All other expected tables have a writer in `aave-keeper-base` code as listed
above.

## 3. `chronos-console`

Surveyed read-only from clone commit `e5ebbbc40381112051d86286f84884011397d351`.
Every live cell is **NOT QUERIED — missing key**.

### Chronos expected tables and writers

| Table | Source in repo | Writer in repo code | Live existence 2026-12-20 |
| --- | --- | --- | --- |
| `public.agent_events` | `server/schema.sql` | `server/functions/ingest/index.ts` allowlist insert; external `relay-agent` also writes | NOT QUERIED — missing key |
| `public.approvals` | `server/schema.sql` | `ingest` inserts/upserts pending proposals; `decisions` `ack` updates `applied_at`/`applied_result`; owner policy updates `status`/`decided_at` | NOT QUERIED — missing key |
| `public.balances_verified` | `server/schema.sql` | `ingest` upsert on `label,token` | NOT QUERIED — missing key |
| `public.devices` | `server/schema.sql` plus `2026-12-15-loop-devices.sql` (`project`) | `release` inserts/updates; SQL functions `chronos_approve_device`, `chronos_revoke_device`, `loop_device_assign` update | NOT QUERIED — missing key |
| `public.executions` | `server/schema.sql` | `ingest` upsert on `tx_hash`; `income_on_execution` trigger reads new rows | NOT QUERIED — missing key |
| `public.heartbeats` | `server/schema.sql` | `ingest` upsert on `service`; external `relay-agent` upsert on `service`; `insights` and `chronos_watchdog()` read | NOT QUERIED — missing key |
| `public.mode_events` | `server/schema.sql` | `ingest` insert | NOT QUERIED — missing key |
| `public.opportunities` | `server/schema.sql` | `ingest` upsert on `block,route_key` | NOT QUERIED — missing key |
| `public.payouts` | `server/schema.sql` | `ingest` upsert on `tx_hash` | NOT QUERIED — missing key |
| `public.releases` | `server/schema.sql` | `release` insert after Storage upload | NOT QUERIED — missing key |
| `public.reports` | `server/schema.sql` | `alerts` edge insert; `ingest` insert; `chronos_watchdog()` insert; `loop_alert()`/`loop_feedback()` insert; `lib/handoffreport.cjs` direct REST insert; email trigger reads | NOT QUERIED — missing key |
| `public.revenue_entries` | `server/schema.sql` | none in code; owner policy grants direct portal/owner writes; read by `income_totals` | NOT QUERIED — missing key |
| `public.shadow_runs` | `server/schema.sql` | `ingest` upsert on `block,route_key` | NOT QUERIED — missing key |
| `public.route_stats` | `server/schema.sql` | `ingest` upsert on `device,block,route_key` | NOT QUERIED — missing key |
| `public.watchdog_state` | `server/schema.sql` | `chronos_watchdog()` upsert/update; external `relay-agent` upsert on `service`; `insights` reads | NOT QUERIED — missing key |
| `public.email_log` | `server/schema.sql` | `chronos_email()` inserts sent and refused email rows | NOT QUERIED — missing key |
| `public.chain_trades` | `server/schema.sql` | `ingest` upsert on `tx_hash`; chain views read | NOT QUERIED — missing key |
| `public.pool_moves` | `server/schema.sql` | `ingest` insert; trigger `chronos_pool_moves_broadcast` broadcasts | NOT QUERIED — missing key |
| `public.genie_threads` | `server/schema.sql` | `lib/geniehistory.cjs` direct REST upsert; owner policy insert/update | NOT QUERIED — missing key |
| `public.genie_messages` | `server/schema.sql` | `lib/geniehistory.cjs` direct REST upsert; owner policy insert | NOT QUERIED — missing key |
| `public.ai_findings` | `2026-12-05-ai-monitor.sql` | no INSERT in chronos repo code; owner insert policy and external `relay-agent` insert; `chronos_ai_mark_applied` updates and `chronos_ai_prune` deletes | NOT QUERIED — missing key |
| `public.owner_email_allowlist` | `2026-12-05-device-login.sql` | none in code; owner seeds the one row in the SQL editor; read-only policy | NOT QUERIED — missing key |
| `public.owner_login_attempts` | `2026-12-05-device-login.sql` | `chronos_login_note()` inserts; `chronos_login_prune()` deletes | NOT QUERIED — missing key |
| `public.owner_device_sessions` | `2026-12-05-device-login.sql` | `chronos_login_session()` inserts; `chronos_revoke_device()` deletes | NOT QUERIED — missing key |
| `public.loop_projects` | `2026-12-14-project-loop.sql` | `loop_project_join()` inserts; seed row in migrations; owner update policy | NOT QUERIED — missing key |
| `public.project_events` | `2026-12-14-project-loop.sql` | `loop_event_write()` door, called by `ingest` loop route and external `relay-agent`; `lib/loop.cjs`/daemon also use the route | NOT QUERIED — missing key |
| `public.project_instructions` | `2026-12-14-project-loop.sql` | `loop_instruction_write()` (called by `loop_feedback()` and loop code), `loop_instruction_close()` (called by `decisions`), `loop_feedback()` expiry update | NOT QUERIED — missing key |
| `public.delivery_keys` | `2026-12-14-supabase-triggers.sql` | `ingest` upsert on `fn,device,key` | NOT QUERIED — missing key |
| `public.income_ledger` | `2026-12-15-income-ledger.sql` | `income_record_execution()` called by `income_on_execution` trigger on `executions`; backfill in migration | NOT QUERIED — missing key |

Chronos views expected by the repo, not base tables:

| View | Source in repo | Reader in code | Live existence 2026-12-20 |
| --- | --- | --- | --- |
| `public.route_insights` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.profit_gap` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.mainnet_progress` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.competitors` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.venue_usage` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.chain_policies` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.chain_indicators` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.chain_numbers` | `server/schema.sql` | `insights` | NOT QUERIED — missing key |
| `public.ai_open_findings` | `2026-12-05-ai-monitor.sql` | portal/owner | NOT QUERIED — missing key |
| `public.owner_open_devices` | `2026-12-05-device-login.sql` | portal/owner | NOT QUERIED — missing key |
| `public.loop_health` | `2026-12-14-project-loop.sql` | `loop_feedback()` | NOT QUERIED — missing key |
| `public.income_totals` | `2026-12-15-income-ledger.sql` | portal/owner | NOT QUERIED — missing key |
| `public.income_not_counted` | `2026-12-15-income-ledger.sql` | portal/owner | NOT QUERIED — missing key |

### Edge functions in `chronos-console` and the shared project

Seven functions are named for the shared project. Six live in
`ingest/chronos-console/server/functions/`; `relay-agent` lives only in
`honeycomb-mcp-server/relay-worker/supabase/functions/relay-agent/index.ts`.
Today's live deployment state of every function is **NOT QUERIED — missing key**.
The recorded deployment state is in section 4 and is not a live check today.

| Function | Repo source | Wired to | Recorded deployment state (not a live check today) | Live deployed today |
| --- | --- | --- | --- | --- |
| `alerts` | `server/functions/alerts/index.ts` | reads `devices` for auth; inserts `reports` | `DEPLOYED.json` at 2026-12-19T02:26:23.192Z fingerprint `91608c0787d3…`; drift audit read v6 ACTIVE 2026-12-18T10:46:32Z | NOT QUERIED — missing key |
| `decisions` | `server/functions/decisions/index.ts` | reads `devices`; reads/updates `approvals`; reads `project_instructions` and closes through RPC `loop_instruction_close` | `DEPLOYED.json` fingerprint `7981d14e31c0…`; audit addendum says deployed after the audit and recorded in `DEPLOYED.json`; earlier live read recorded v6 ACTIVE 2026-12-18T10:46:55Z | NOT QUERIED — missing key |
| `ingest` | `server/functions/ingest/index.ts` | reads `devices`; writes `opportunities`, `shadow_runs`, `executions`, `mode_events`, `balances_verified`, `heartbeats`, `agent_events`, `approvals`, `payouts`, `reports`, `route_stats`, `chain_trades`, `pool_moves`, `delivery_keys`; loop route calls `loop_event_write` into `project_events` | `DEPLOYED.json` fingerprint `8e83ca154792…`; audit addendum says deployed after the audit; earlier live read recorded v7 ACTIVE 2026-12-18T10:48:26Z | NOT QUERIED — missing key |
| `insights` | `server/functions/insights/index.ts` | read-only: `route_insights`, `profit_gap`, `mainnet_progress`, `watchdog_state`, `chain_policies`, `competitors`, `venue_usage`, `chain_indicators`, `chain_numbers`, `heartbeats` | `DEPLOYED.json` fingerprint `c9fc7434d54a…`; drift audit read v5 ACTIVE 2026-11-30T13:17:27Z | NOT QUERIED — missing key |
| `release` | `server/functions/release/index.ts` | reads/inserts/updates `devices`; reads/inserts `releases`; reads/uploads Storage bucket `releases` | `DEPLOYED.json` fingerprint `e3f858c9f5bf…`; drift audit read v4 ACTIVE 2026-11-30T12:57:01Z | NOT QUERIED — missing key |
| `vault` | `server/functions/vault/index.ts` | no application table; calls RPC `chronos_set_secret` to write Supabase Vault names `resend_api_key` and `alert_email` | `DEPLOYED.json` fingerprint `5f1d199c598e…`; drift audit read v7 ACTIVE 2026-11-30T13:17:27Z | NOT QUERIED — missing key |
| `relay-agent` | not in either repo; `honeycomb-mcp-server` commit `c900a6c` `relay-worker/supabase/functions/relay-agent/index.ts` | reads `devices` for auth; writes `agent_events`, `ai_findings`, `reports`; upserts `heartbeats`, `watchdog_state`; writes `project_events` through RPC `loop_event_write` | not in chronos `DEPLOYED.json`; drift audit live read recorded v5 ACTIVE 2026-12-18T09:20:08Z and its 17:20Z addendum says it remained stale/unreconciled because it was not deployed from `c900a6c` | NOT QUERIED — missing key |

**Functions not wired to a table:** none is completely unwired. `vault` writes
Supabase Vault through `chronos_set_secret` and no application table (by
design). `insights` is read-only over the views and tables above. Every other
function reads or writes at least one table; `relay-agent` is wired to six
objects in its external source.

### Tables with no writer in code (`chronos-console`)

- `public.owner_email_allowlist` — no INSERT in code; the owner seeds the single
  allowed row in the SQL editor.
- `public.revenue_entries` — no writer in code; the schema grants owner-only
  `insert`/`delete`/`select` for direct portal use, and `income_totals` reads it.
- `public.ai_findings` — no INSERT in chronos code; the schema's owner insert
  policy and the external `relay-agent` insert rows; chronos SQL updates and
  prunes them.

No other expected table lacks a writer in the surveyed code.

## 4. Recorded deployment state (not a live check today)

No live function list was read today. The following is committed evidence and
must not be read as a live result:

- `chronos-console/ingest/chronos-console/server/DEPLOYED.json` records
  `at: 2026-12-19T02:26:23.192Z`, `schema` fingerprint `ebda0101607a…`, and six
  functions: `alerts`, `decisions`, `ingest`, `insights`, `release`, `vault`
  (fingerprints in the table above). It does not list `relay-agent`.
- The companion `chronos-console` repository audit `edge-function-drift-2026-12-19.md`
  (under that repository's `docs/audit/` folder, not in this tree) records a live read at
  2026-12-19T11:04Z of seven ACTIVE functions (alerts v6, decisions v6,
  ingest v7, insights v5, release v4, vault v7, relay-agent v5), all
  `verify_jwt false`. Its addendum records the owner-approved deploy of
  `decisions` and `ingest`, and says `relay-agent` was not reconciled or
  deployed and its live state was unverified since 2026-12-19T11:04Z.
- That artifact also records an entry-point difference: `insights` and `release`
  used `source/supabase/functions/<name>/index.ts`; the other five used
  `source/index.ts`.

Today's live function state is **NOT QUERIED — missing key**. No deploy or
function write was made.

## 5. Gap list summary

1. **Live Supabase state is unknown.** The service key is missing from the
   workspace; the only network probe was an unauthenticated read that returned
   HTTP 401. Live table existence, live writer gaps, edge function deployment
   and all edge function logs are NOT QUERIED.
2. **`chronos-console` is not in this workspace.** Its repo-side facts come from
   a read-only GitHub clone at `e5ebbbc4`; no local working tree was modified.
3. **`relay-agent` is outside both repos.** Its source is in
   `honeycomb-mcp-server` at `c900a6c`. The last recorded live read was v5
   ACTIVE on 2026-12-18T09:20:08Z, and the 2026-12-19 addendum says it was
   stale/unreconciled; its live state today is NOT QUERIED.
4. **No edge functions belong to `aave-keeper-base`.** The keeper calls the
   chronos-console functions `ingest`, `decisions` and `release`; it writes
   tables directly over PostgREST for its own mirror, fee ledger, terminal
   pickup, project events and Cloud Brain memory.
5. **Tables with no writer in code:** `aave-keeper-base` has read-only
   `public.project_instructions`, `public.chain_trade_intents`,
   `public.council_proposals` and `public.queue_rows`. `chronos-console` has no
   code INSERT for `public.owner_email_allowlist`,
   `public.revenue_entries` and `public.ai_findings` (the latter has an
   external relay-agent/portal insert and SQL update/prune).
6. **No log agent or VP report exists yet.** No `public.vp_reports` table, no
   scheduled log agent, no `docs/RUNBOOK.md` entry and no log-agent tests exist.
7. **Migration locations:** `aave-keeper-base` keeps SQL in `db/` and has no
   `migrations/` folder; `chronos-console` keeps eight files in
   `ingest/chronos-console/server/migrations/`. Part 2 was not started, so no
   migration was added or applied.
8. **Parts 2 and 3 are not started.** No table was created, no edge function
   was wired or deployed, no migration was applied, no money or contract change
   was made, and no key was printed.

## 6. What Part 1 tested

`tests/supabase-gap.test.ts` is the Part 1 guard. It failed red (3 of 3 tests,
exit 1) before this file existed and passes green after it. It fails when:

- the page does not name the missing key, the exact checks or the stop after
  Part 1;
- any expected table row reports a live result other than `NOT QUERIED`, or a
  failed read is written as zero tables; or
- an expected table, edge function or no-writer table is missing.

The Part 3 silent-failure tests (a log error unseen, a heartbeat gap missed, a
VP report written without evidence) were not written because Part 3 was not
started under the stop rule.
