# m377 edge-function map and missing pieces

Scope: every edge, Worker, relay and Supabase function in this repository and
what is missing for a complete money path from watch read to wallet proof.
This is a read-only audit: no source file was changed, no Worker was deployed,
no SQL was applied, and no secret value was read or printed. Source files were
read and public endpoints probed on **2026-12-26 23:19-23:24 PST**.

## Evidence checked

| Check | Result | Time (PST) |
| --- | --- | --- |
| `npm run test:relay` | exit 0, 15 tests, 15 pass, 0 fail | 2026-12-26 23:24 |
| `tests/agent-fleet.test.ts`, `tests/errors-route.test.ts`, `tests/terminal-pickup.test.ts`, `tests/supabase-gap.test.ts` | exit 0, 32 tests, 32 pass, 0 fail | 2026-12-26 23:24 |
| `npm run brain:test` | exit 0, 142 tests, 142 pass, 0 fail | 2026-12-26 23:24 |
| Public probe of Cloud Brain `/api/status`, `/api/providers`, `/api/heartbeat` | HTTP **404** HTML from Cloudflare for all three | 2026-12-26 23:21:56 |
| Public probe of relay `/health` | HTTP 200 `{"ok":true}` | 2026-12-26 23:21:56 |
| Public probe of relay `GET /keeper` | HTTP 401 `{"ok":false,"error":"bad or missing token"}` | 2026-12-26 23:21:56 |
| Public probe of relay `GET /status`, `/agent`, `/errors?since=2026-12-22T00:00:00Z` | HTTP **404** `{"ok":false,"error":"not found"}` for all three | 2026-12-26 23:21:56 |

No deployment is claimed. The live probes show only what answered at that time.

## 1. Existing edge surface

### 1.1 Cloud Brain Worker (`cloud-brain/src/worker.ts`)

Worker name `honeycomb-cloud-brain`; Durable Object `BRAIN` (`BrainState`); KV
`KEEPER_KV`; cron `*/5 * * * *`, `*/15 * * * *`, `7 * * * *`.

| Route | Method | Auth | Input | Side effect | Tests |
| --- | --- | --- | --- | --- | --- |
| `/mcp` | POST | Bearer `BRAIN_TOKEN` | JSON-RPC 2.0 (`initialize`, `ping`, `tools/list`, `tools/call`) | `tools/call` may call ntfy, GitHub workflow, Durable Object state, local memory, Supabase `brain_memory`, or read repo/Supabase money tables. No money-table writes. | `01-auth-and-mcp.test.ts` |
| `/` or `/status` | GET | none (public) | none | Renders HTML from Durable Object state | `01-auth-and-mcp.test.ts` |
| `/api/status` | GET | none (public) | none | Returns JSON summary; includes top 10 ranked shadow entries with account addresses, debt and net | `01-auth-and-mcp.test.ts` |
| `/api/heartbeat` | GET | none (public) | none | Reads `keeper:heartbeat` from KV; missing is `present:false`; broken read is 502 | `12-heartbeat-kv.test.ts` |
| `/_heartbeat` | POST | Bearer `BRAIN_TOKEN` | `{ at, state }` | Writes `keeper:heartbeat` to KV, throttled 2 min, max 720/UTC day; redacts state | `12-heartbeat-kv.test.ts` |
| `/_cron` | POST | Bearer `BRAIN_TOKEN` | header `X-Cron-Expression` or `{ cron }` | Runs brain tick, heartbeat check, relay check; writes Durable Object `cron:last`; may send ntfy alerts | `01-auth-and-mcp.test.ts`, `11-cron.test.ts` |
| `/fix-report` | POST | Bearer `BRAIN_TOKEN` | fix record JSON | `record_fix`: Durable Object fixes + mirrored memory; no code change | `01-auth-and-mcp.test.ts` |
| `/_lock` | POST | Bearer `BRAIN_TOKEN` | `{ action: acquire\|release\|check, owner, ttlMs? }` | Durable Object send lock, alarm set for expiry | `13-send-lock.test.ts` |
| `/api/providers` | GET | none (public) | none | Reports env names as `set:true/false`; probes present working APIs; no key values | `14-providers.test.ts`, `15-api-routes.test.ts` |
| `/api/price/oneinch` | GET | Worker secret `ONEINCH_API` | query `chain`, optional `tokens` | Outbound 1inch Spot Price GET, paced 1 request/sec; no write | `14-providers.test.ts` |
| `/api/quote/uniswap` | GET | Worker secret `UNISWAP_API_KEY` | query `tokenIn`, `tokenOut`, `swapper`, `amount`, optional `chainId` | Outbound Uniswap Trading API quote POST, paced; quote only | `14-providers.test.ts` |
| `/api/chain/arbitrum` | GET | Worker secret `ARB_ONE_RPC` | none | Outbound `eth_chainId`; expects 42161; no write | `14-providers.test.ts` |
| `/api/chain/solana` | GET | Worker secret `SOL_RPC` | none | Outbound `getHealth`; no write | `14-providers.test.ts` |
| `/api/price/coinmarketcap` | GET | Worker secret `COINMARKETCAP_API_KEY` | none | Outbound CoinMarketCap ETH/USD probe via shared API layer; no write | `15-api-routes.test.ts` |
| `/api/price/cryptocompare` | GET | Worker secret `CRYPTOCOMPARE_API_KEY` | none | Outbound CoinDesk Data API ETH/USD probe; no write | `15-api-routes.test.ts` |
| `/api/model/fallback` | GET | Worker secret `OPENROUTER_API_KEY` | none | Outbound OpenRouter model probe; no write | `15-api-routes.test.ts` |

### 1.2 Cloud Brain MCP tools (`cloud-brain/src/tools.ts`)

| Tool | Side effect | Storage / target |
| --- | --- | --- |
| `brain_status` | Read only | Durable Object state + KV checks |
| `read_repo_file` | Read only | GitHub repo file |
| `read_money_status` | Read only | Supabase `queue_rows`, `chain_trade_intents`, `fee_ledger`, `council_proposals` (limit 25 each) |
| `draft_patch` | Model call only | OpenRouter/Groq/Gemini/Cloudflare fallback; returns files, does not write repo |
| `self_heal` | Dispatches GitHub workflow | `.github/workflows/self-heal.yml`; needs `GITHUB_TOKEN` |
| `run_checks` | Dispatches GitHub workflow | `.github/workflows/verify.yml`; Actions runner is blocked on this account |
| `foresight_tick` | Reads watch, updates Durable Object state, writes memory, may alert | Durable Object, local memory, Supabase `brain_memory`, ntfy |
| `ingest_watch` | Updates Durable Object state and memory | Caller snapshot; no chain read |
| `record_fix` | Appends fix record | Durable Object + `brain_memory` mirror |
| `remember` | Writes local memory + tries `brain_memory` | `brain_memory` only; money tables refused |
| `memory_list` | Read only | Durable Object local memory |
| `send_alert` | Sends ntfy message | ntfy topic from `NTFY_TOPIC`; default is a hardcoded topic in code |

### 1.3 Cloud Brain scheduled work (`cloud-brain/src/cron.ts`)

| Cron | Tasks | Auth | Side effect |
| --- | --- | --- | --- |
| `*/5 * * * *` | Heartbeat check only | Worker internal `BRAIN_TOKEN` | Reads KV, stores `keeper:heartbeat:check`, may send ntfy |
| `*/15 * * * *` | Brain tick + heartbeat check | Worker internal `BRAIN_TOKEN` | Reads watch and money tables, writes Durable Object state, mirrors `brain_memory`, may send ntfy |
| `7 * * * *` | Brain tick + heartbeat check + relay check | Worker internal `BRAIN_TOKEN` | Same plus unauthenticated `GET relay/keeper` expecting 401 |

### 1.4 Relay reference modules (`deploy/relay/`)

The live relay Worker source is **not in this repository**. Docs name it as
`vinnieboy707/honeycomb-mcp-server` `relay-worker/src/index.js` (read
`docs/CLOUDFLARE.md` 2026-12-26 23:20 PST). These modules are the reference
contracts and tests only.

| Route / function | Auth | Input | Side effect | Test | Live at 23:21:56 PST |
| --- | --- | --- | --- | --- | --- |
| `keeperWebhook` `POST /keeper` (`keeper-webhook.js`) | Bearer `RELAY_KEEPER_TOKEN` | JSON `{ event, text, key? }`; action fields refused | KV dedupe and 60/hour counter, then ntfy push; report-only | `deploy/relay/keeper-webhook.test.mjs` (15 tests) | `/keeper` GET 401; POST route assumed live from docs, not probed with a token |
| `relayStatus` `GET /status` (`keeper-webhook.js`) | none | none | Returns route list and `readOnly:true` | referenced only by `relayFetch` tests in `tests/m325-reference-route-audit.test.ts` | **404** |
| `relayFetch` dispatcher (`keeper-webhook.js`) | dispatch only | URL path | Routes `/keeper`, `/status`, `/errors`; **does not route `/agent`** | `tests/m325-reference-route-audit.test.ts` | n/a |
| `errorsRoute` `GET /errors?since=` (`errors-route.js`) | Bearer `RELAY_TOKEN` | ISO `since` query | Read-only Supabase `error_log`, fallback `cell_log`; refuses writes and empty 2xx | `tests/errors-route.test.ts` | **404** |
| `agentWebhookRoute` `POST /agent` (`agent-webhook.js`) | Bearer `RELAY_KEEPER_TOKEN` | JSON `agent.message`/`block.heartbeat`/`arb.opportunity`/`arb.failure`/`queue.unread`/`error.recorded`; action fields refused | Returns accepted recipients only; `written:false`; no persistence | `tests/agent-fleet.test.ts` | **404** |
| `GET /health` on live relay | none | none | Live only; not in reference module | none in this repo | **200** `{"ok":true}` |

### 1.5 Supabase SQL functions, triggers and RPCs

| Object | Defined in | Caller | Side effect | Tests |
| --- | --- | --- | --- | --- |
| `public.terminal_claim(p_device text)` | `db/terminal_pickup_v1.sql` | `scripts/terminal-pickup.mjs` via PostgREST RPC | Atomically claims one queued `terminal_commands` row for a device | `tests/terminal-pickup.test.ts` (fake HTTP) |
| `public.notify_push(text, text, text)` | `db/public-notify-push.sql` | `public.tg_notify_fee()` trigger | Calls `net.http_post` to `https://ntfy.sh` with a **hardcoded old public topic** (redacted; no topic is written in docs) | `tests/fee-ledger.test.ts` checks committed DDL/order |
| `public.tg_notify_fee()` + trigger `notify_fee_ins` | `db/public-fee-ledger.sql` | Insert into `public.fee_ledger` | Sends a push per inserted fee row | `tests/fee-ledger.test.ts` |
| `public.terminal_latest` view | `db/terminal_pickup_v1.sql` | service role reads | Joins latest output to each command row | `tests/terminal-pickup.test.ts` |
| `public.brain_memory` table only | `cloud-brain/schema/brain_memory.sql` | Cloud Brain | Shared memory; no SQL function | `cloud-brain/test/05-memory.test.ts` |

`scripts/phone-sql.mjs` applies only these four files:
`log_accountability_v1.sql`, `outcome_logs_v1.sql`, `shared_runbook_v1.sql`,
`shared_ledger_v1.sql`. `scripts/process-order-check.mjs` pins that exact list.
The following committed SQL files are **not** in that runner:
`db/schema.sql`, `db/error_log_v1.sql`, `db/terminal_pickup_v1.sql`,
`db/public-notify-push.sql`, `db/public-fee-ledger.sql`,
`cloud-brain/schema/brain_memory.sql`. They require separate manual or DBA
application.

## 2. Gaps and missing functions, in priority order

### P0 — live edge path is not reachable or leaks money intelligence

1. **Cloud Brain is not answering at its documented URL.** All three public
   probes returned Cloudflare 404 HTML at 2026-12-26 23:21:56 PST. The checked
   deploy path exists and 142 tests pass, but no live status, heartbeat or
   provider read can be claimed. Missing deploy names include
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`, `BRAIN_TOKEN`,
   `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and watch
   source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`). `config/ai-resources.json`
   lists `CLOUDFLARE_ACCOUNT_ID`; `cloud-brain/src/deploy-check.ts` reads
   `CLOUDFLARE_ACC_ID`. Saving only the name shown by `npm run ai:status` will
   not satisfy the deploy check. Reconcile those two names before deploy.
2. **Relay routes `/agent`, `/errors`, `/status` are not live.** All three
   answered 404 at 23:21:56 PST; `/health` and `/keeper` answered. The relay
   reference dispatcher `relayFetch` does not include `AGENT_WEBHOOK_PATH`, so
   even the reference module never routes `/agent`. Wire `/agent` into the
   relay dispatcher (in this repo's reference module and the sibling live
   source), add `/health` to the reference module so reference and live agree,
   then deploy with `CLOUDFLARE_API_TOKEN` and the relay Worker secrets.
3. **Public status leaks watched borrowers and expected profit.** Cloud Brain
   `GET /`, `/status` and `/api/status` have no auth. `summarize()` includes
   `rankedShadow.slice(0, 10)` with account addresses, debt, net and reason;
   the HTML shows up to 30 predictions, 30 shadow rows and missed-profit rows.
   `workers_dev = true` in `wrangler.toml` makes this public. Any competitor
   can read which borrowers the keeper is watching and what it expects to earn.
   Protect these routes with `BRAIN_TOKEN` or return only aggregate counts and
   redacted addresses. Add a test that proves an unauthenticated caller cannot
   get addresses, debts or shadow nets.
4. **No producer calls the one error-log writer.** `writeError` exists in
   `src/error-log.mjs` and has tests, but a repository search finds no caller
   in `src/` or `scripts/`. Therefore `/errors` and Solomon (`npm run solomon`)
   read a table that the keeper never writes. Wire `writeError` into the
   continuous runner and keeper refusal/revert/failure paths, or add an
   authenticated edge writer. Keep `error_log` append-only and never write a
   money table from Cloud Brain.
5. **A hardcoded public ntfy topic exists in three edge places.** It is in
   `cloud-brain/src/alerts.ts` (`DEFAULT_NTFY_TOPIC`), `cloud-brain/wrangler.toml`
   (`NTFY_TOPIC` in `[vars]`) and `db/public-notify-push.sql` (literal topic in
   the SQL function). This contradicts the m376 rule that the topic is
   host-private and never baked in. Rotate the topic, remove the literal, set
   `NTFY_TOPIC` as a Worker secret/variable and a Supabase vault/secret value,
   and add tests that fail if a topic literal returns.
6. **Cloud Brain watch reads use `'latest'` block tag.** `cloud-brain/src/watch.ts`
   sends `eth_call` with `'latest'` for every account and returns no block
   number. That mixes states across blocks and cannot prove which block a
   prediction used. Pin one block per tick, include it in `WatchSnapshot` and
   reject a snapshot without a block. Also the shadow default bonus is
   `10500` bps gross; it ignores the Aave protocol fee and dust rule enforced
   in `src/market.ts` after m375, so shadow profit is optimistic unless marked
   an estimate or computed with the net bonus.

### P1 — missing read-only edge functions for the money journey

These functions should not write money tables. They only return source, block,
read time, and FAILED on any failed read.

| Proposed function | Exact route / method / auth | Storage / dependency | Test to add | Needs Chenzo credential |
| --- | --- | --- | --- | --- |
| Money-journey snapshot | `GET /api/money/journey`, Bearer `BRAIN_TOKEN` | Reads `queue_rows`, `chain_trade_intents`, `fee_ledger`, `council_proposals`, `money_ledger`, `success_log`, `error_log`, and optional `keeper.executions` view; returns `FAILED` per table, never zero | `cloud-brain/test/16-money-journey.test.ts`: one missing table -> FAILED, no writes, redaction | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`, Worker `BRAIN_TOKEN`, Supabase key; deploy |
| Execution proof lookup | `GET /api/executions?since=<ISO>&limit<=100`, Bearer `BRAIN_TOKEN` | Read-only Supabase `keeper.executions` via a read-only view or `public.money_ledger`/`success_log`; confirm tx hash, block, payout_verified and profit | `cloud-brain/test/17-executions.test.ts`: empty vs FAILED; rejects bad since/limit; no money write | Same Cloudflare + Supabase key; view/RLS exposure must be confirmed |
| Error write endpoint (only if the keeper cannot reach Supabase itself) | `POST /api/error`, Bearer `BRAIN_TOKEN` | Calls the same row shape as `src/error-log.mjs`; writes `public.error_log`, fallback `cell_log`; refuses secret keys and money tables | `cloud-brain/test/18-error-write.test.ts`: bad JSON 400, missing token 401, secret field 400, table missing falls back only on 404/PGRST205 | Same plus `SUPABASE_SERVICE_ROLE_KEY` |
| Agent webhook persistence | `POST /agent` already returns accepted; add `GET /agent/last` or write to `public.project_events` | Wire `relayFetch` to `agentWebhookRoute`; report-only remains `written:false` until a local queue writer exists. Do not pretend it wrote. | Extend `tests/m325-reference-route-audit.test.ts`: `/agent` reaches handler, token refused, action fields refused; no DB write | Relay `CLOUDFLARE_API_TOKEN`, `RELAY_KEEPER_TOKEN`; sibling relay repo deploy |
| Relay status and health | `GET /status` (auth optional, no secrets) and `GET /health` | Add `/health` to reference module; make `/status` live list all routes including `/agent`, `/errors` | Extend `tests/m325-reference-route-audit.test.ts` | Relay deploy token |
| Relay error read | `GET /errors?since=<ISO>`, Bearer `RELAY_TOKEN` | Already implemented in reference module; deploy in live relay | Existing `tests/errors-route.test.ts` | Relay `CLOUDFLARE_API_TOKEN`, `RELAY_TOKEN`, `SUPABASE_URL`, Supabase key |

### P2 — SQL and operational edge gaps

1. **One ordered SQL application path is missing.** `scripts/phone-sql.mjs`
   runs only four files and `process-order-check.mjs` pins that exact list, so
   `error_log_v1.sql`, `terminal_pickup_v1.sql`, `public-notify-push.sql`,
   `public-fee-ledger.sql`, `schema.sql` and `brain_memory.sql` need manual
   steps. Extend the runner (with explicit dependency order:
   `public-notify-push.sql` before `public-fee-ledger.sql`; `error_log_v1.sql`
   and `terminal_pickup_v1.sql` before any writer) and update the order check
   and test. This is a Supabase Management API action; it needs
   `SUPABASE_ACCESS_TOKEN`.
2. **Outcome table grants are incomplete in the committed DDL.**
   `db/outcome_logs_v1.sql` enables RLS and revokes anon/authenticated but does
   not grant `service_role` select/insert on `success_log` and `money_ledger`,
   unlike `db/terminal_pickup_v1.sql`. Confirm the live grants and add explicit
   grants to the migration if missing.
3. **No delivery audit for alerts.** `/keeper` stores only dedupe marks and a
   rate counter after a successful push; it does not keep a durable row of what
   was sent. A failed push is answered 502 and not counted, which is correct,
   but there is no edge query to prove "Chenzo was told" after the KV TTL. Add
   a read-only `GET /api/alerts/recent` backed by an append-only table or R2/KV
   log if alert proof is required; do not put the log in a money table.
4. **Terminal pickup has no edge acknowledgement path for the UI.** The phone
   and laptop poll `public.terminal_commands` and write
   `terminal_output`/`terminal_heartbeats`; the view `terminal_latest` exists.
   No authenticated edge function exposes the queue; direct service-role
   PostgREST is used. If a UI is added, expose a read-only route backed by
   `terminal_latest` with auth; never expose the service key to a browser.
5. **Cloud Brain deploy verification is blocked by naming and keys.** The
   checked deploy reads `CLOUDFLARE_ACC_ID` while `config/ai-resources.json`
   and `npm run ai:status` name `CLOUDFLARE_ACCOUNT_ID`; the worker name and
   host must also be confirmed because the current public host returns 404.
   Fix the name reconciliation and deploy-check test before the next deploy.
6. **Relay and Cloud Brain are not in the same deployable tree.** The live relay
   source lives in a sibling repository and is not here; this repo only has
   copied modules. A change to `deploy/relay/*.js` does not deploy the live
   relay by itself. Any relay fix needs the sibling repo or a Worker deploy
   path in this repo, plus `CLOUDFLARE_API_TOKEN`.

## 3. What is already solid in the edge layer

- Relay `/keeper` is live and refuses missing auth with 401; its reference
  module has 15 tests covering auth, action-field refusal, dedupe, flood limit,
  failed push and no-key behavior.
- `errors-route.js` is read-only, validates `since`, uses `RELAY_TOKEN`, falls
  back only on missing table, and refuses silent 2xx failures or writes; 18
  tests cover it.
- Cloud Brain has 142 passing tests for MCP auth, tools, provider pacing,
  heartbeat KV throttle, send lock and cron; its code refuses missing secrets
  and never echoes key values.
- `terminal_claim` provides an atomic per-device claim, and
  `scripts/terminal-pickup.mjs` refuses dangerous commands and private keys
  before execution; tests cover deny list, timeout, output truncation and
  hidden config prompts.
- `brain_memory` is the only writable table in Cloud Brain; money tables are
  refused in code by `assertWritableTable`.

## 4. Smallest safe next actions

1. Reconcile `CLOUDFLARE_ACC_ID` vs `CLOUDFLARE_ACCOUNT_ID`; add a test that
   fails on either spelling mismatch.
2. Add auth or aggregation to Cloud Brain `/`, `/status`, `/api/status`; add a
   test proving no borrower address or expected profit is returned without auth.
3. Remove hardcoded ntfy topics from `cloud-brain/src/alerts.ts`,
   `cloud-brain/wrangler.toml` and `db/public-notify-push.sql`; rotate the topic
   and set it only as a host secret.
4. Wire `writeError` into the keeper failure paths and test one real failure row
   through a fake Supabase endpoint; then `/errors` and Solomon have a producer.
5. Wire `agentWebhookRoute` into `relayFetch`, add `/health` to the reference
   module, and extend the reference route audit test.
6. Pin a block number in `cloud-brain/src/watch.ts` and include it in the
   snapshot; mark shadow profit as gross estimate or apply m375 net bonus.
7. Deploy Cloud Brain with Chenzo's `CLOUDFLARE_API_TOKEN`, account id, Worker
   secrets and watch source; then re-probe `/api/status`, `/api/heartbeat` and
   `/api/providers`. Deploy relay `/errors`, `/agent`, `/status` in the sibling
   relay repo with the relay credentials.
