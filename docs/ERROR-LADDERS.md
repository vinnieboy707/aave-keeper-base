# Error log and severity ladders

One error path: every project writes error rows to `public.error_log` with one
schema. When `public.error_log` does not exist, the writer and the reader fall
back to the shared `public.cell_log` table with the same columns. No project
writes errors only to its own file.

Read time for this page: 2026-12-22 02:00:00 UTC (2026-12-21 18:00:00 PST).
No Supabase key was present in this workspace, so the SQL was not applied and
no live row was written.

## The one error schema

Source: `db/error_log_v1.sql`, `src/error-log.mjs`.

| Column | Type | Rule |
| --- | --- | --- |
| `id` | `bigserial` | primary key |
| `ts` | `timestamptz` | database clock, default `now()` |
| `project` | `text` | non-empty project name |
| `kind` | `text` | plain identifier, e.g. `rpc`, `money`, `webhook` |
| `severity` | `text` | one of `info`, `warn`, `error`, `critical` |
| `subject` | `text` | non-empty short title |
| `detail` | `jsonb` | object; secret-like keys are refused |
| `source` | `text` | non-empty source, file or command |
| `read_at_pt` | `text` | California time, `YYYY-MM-DD HH:MM:SS PST` or `PDT` |
| `status` | `text` | `new`, `seen` or `closed` |
| `signature` | `text` | `project:kind:subject`, lower case |
| `solomon_feedback_ref` | `text` | `shared_lessons:<id>` after Solomon reads the row |

`src/error-log.mjs` is the only writer (`writeError`) and the one reader
(`readErrorsSince`). It posts to `/rest/v1/error_log`; on `404` or
`PGRST205`/missing-table it posts the same row to `/rest/v1/cell_log`. A failed
write returns `FAILED` and never pretends to succeed. The key is scrubbed and
never printed.

## The four ladders

One shared vocabulary in `src/ladders.mjs`. Each ladder starts at `info` and
ends at `solomon_review`. A trail walks every rung in order; no rung may be
skipped. Every ladder ends in `public.shared_lessons` and
`public.known_issues`, so each error or win leaves a lesson with its source and
read time in California time.

| Ladder | Rungs | Outcome |
| --- | --- | --- |
| `error` | `info` -> `warn` -> `error` -> `critical` -> `solomon_review` | `loss` |
| `success` | `info` -> `win` -> `notable` -> `milestone` -> `solomon_review` | `win` |
| `money` | `info` -> `expected` -> `pending` -> `confirmed` -> `solomon_review` | `win` |
| `decisions` | `info` -> `proposed` -> `reviewed` -> `applied` -> `solomon_review` | `win` |

`buildLessonRow` refuses any trail with a skipped rung and builds the one
`public.shared_lessons` row shape: project, outcome, cause, lesson, payload
(with ladder, trail, end tables and ref), source and `read_at_pt`. The
vocabulary is defined once in code; this table describes it and does not own a
second copy.

## Solomon

`npm run solomon -- --since <ISO timestamp>` runs `scripts/solomon.mjs`, which
calls `runSolomon` in `src/solomon.mjs`:

1. reads every new row from `public.error_log` (fallback `public.cell_log`)
   with `ts` newer than `--since`, default the last 24 hours;
2. writes one fix lesson to `public.shared_lessons` with the error ladder trail
   ending at `solomon_review` and both end tables;
3. upserts `public.known_issues` by `signature` and fills
   `solomon_feedback_ref` with `shared_lessons:<id>` (or the stable
   `shared_lessons:error:<id>` fallback);
4. posts to the Tier 1 agent board: `needs_help` with the exact question for a
   normal error, and `needs_approval` escalated to the Tier 2 board for a
   `critical` error or a money/decision kind.

Without `SUPABASE_URL` and a service key it prints `FAILED`, exits 1 and writes
nothing. A failed read or write is `FAILED`, never zero. The key is never
printed. It signs nothing and moves no money.

## The relay route

`deploy/relay/errors-route.js` adds one route for the Cloudflare relay:

```text
GET /errors?since=<ISO timestamp>
Authorization: Bearer <RELAY_TOKEN>
```

It returns `{ ok, since, table, count, errors }` for rows newer than `since`,
newest first. It reads `public.error_log`, and falls back to `public.cell_log`
only on a missing table. It is read-only: no sign, no send, no write. A missing
or wrong bearer token answers 401; a bad timestamp answers 400; a failed
upstream read answers 502. The route uses the live relay core token
`RELAY_TOKEN` and the Supabase service key from the Worker env; no key is
echoed.

The live relay source is `vinnieboy707/honeycomb-mcp-server`
`relay-worker/src/index.js`; it carries the same `GET /errors` route and its
test is `relay-worker/test/errors-route.test.mjs`.

## m262 live relay faults and fixes

Read time: 2026-12-21 19:03:49 PST (2026-12-22T03:03:49Z).

| Fault or missing piece | Fix | Source | Read time |
| --- | --- | --- | --- |
| m260 read `order=ts.asc`, so the route returned oldest first | `order=ts.desc` in the reference module and the live relay source; the tests pin newest first and fail on `ts.asc` | `deploy/relay/errors-route.js:60`, `tests/errors-route.test.ts`, `vinnieboy707/honeycomb-mcp-server` `relay-worker/src/index.js` | 2026-12-21 19:03:49 PST |
| m260 named the `/errors` bearer secret wrongly; the live relay core uses `RELAY_TOKEN` | the reference module and the live route check `RELAY_TOKEN`; a test fails if another env name alone is accepted | `deploy/relay/errors-route.js:40`, `tests/errors-route.test.ts`, `vinnieboy707/honeycomb-mcp-server` `relay-worker/src/index.js` | 2026-12-21 19:03:49 PST |
| `relay-worker/AGENTS.md` and `relay-worker/POLICY.md` said the Worker holds no Supabase key; `GET /errors` needs `SUPABASE_URL` and a Supabase service key | the Worker policy allows one read-only Supabase key for `GET /errors`; the route sends GET only, writes nothing and redacts the key; `errors-route.test.mjs` pins GET only and redaction | `vinnieboy707/honeycomb-mcp-server` `relay-worker/AGENTS.md`, `relay-worker/POLICY.md`, `relay-worker/test/errors-route.test.mjs` | 2026-12-21 19:03:49 PST |
| The reference keeper webhook and docs named a keeper token that the live Worker does not have; live version `dd2004f1` has `KEEPER_TOKEN`, `RELAY_TOKEN` and `KEEPER_HMAC_SECRET` only | `/keeper*` and the reference webhook read `KEEPER_TOKEN`; `/note` and every other route read `RELAY_TOKEN`; tests prove the split and a scan proves the missing name is absent from code and docs | `deploy/relay/keeper-webhook.js:104`, `deploy/relay/keeper-webhook.test.mjs`, `tests/cloudflare-env-names.test.ts`, `vinnieboy707/honeycomb-mcp-server` `relay-worker/test/token-split.test.mjs` | 2026-12-21 15:17 PT |
| No `CLOUDFLARE_API_TOKEN` or `RELAY_TOKEN` in this workspace, so the Worker env could not be read and the deploy was not run | stop before deploy; Chenzo adds the project and Worker secret names below; the live worker still answers 404 on `/errors` | terminal run `curl https://honeycomb-relay.chronos707.workers.dev/errors?since=2026-12-21T00:00:00Z` -> 404; environment name list -> no `CLOUDFLARE_API_TOKEN` | 2026-12-21 19:03:49 PST |

| m268: no sender in aave-keeper-base posts to `GET /errors`; the route is read-only (GET only) and the keeper relay sender posts events to `/keeper` | confirmed: errors are written to `public.error_log` by `src/error-log.mjs` `writeError`; `src/webhook.ts` posts keeper events to `KEEPER_WEBHOOK_URL` with `Authorization: Bearer <KEEPER_WEBHOOK_TOKEN>`; a half set pair throws at startup and an unset pair logs a warning and returns `unconfigured`, never a silent skip; the `/errors` deploy steps are in `vinnieboy707/honeycomb-mcp-server` `relay-worker/README.md` | `src/webhook.ts:128`, `src/webhook.ts:143`, `src/webhook.ts:291`, `src/error-log.mjs:112`, `tests/webhook.test.ts`, `tests/errors-route.test.ts` | 2026-12-22 01:05 PST |

Chenzo must add or confirm in project Secrets: `CLOUDFLARE_API_TOKEN` (and
`CLOUDFLARE_ACC_ID` if the token covers more than one account) to read the
Worker settings and deploy, and `RELAY_TOKEN` for the live proof call. The
relay Worker env needs `SUPABASE_URL` and a Supabase service key (the route
accepts `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`,
`SUPABASE_SERVICE_KEY` or `SUPABASE_KEY`).

## The gate

`npm run check:error-ladders` (`scripts/check-error-ladders.mjs`) is inside
`npm run verify`. It fails when:

- an error row is dropped: it has no ladder record or its record is marked
  `dropped`;
- a closed error has no lesson row in `shared_lessons` or no `known_issues`
  row;
- a ladder rung is skipped, a trail does not start at `info` or end at
  `solomon_review`, or a lesson does not end in `shared_lessons` and
  `known_issues`;
- a lesson has no source or its read time is not California time (`PST`/`PDT`);
- the shared vocabulary is broken or duplicated;
- any file under `src/`, `scripts/` or `deploy/relay/` writes errors only to
  its own error file, or a file other than `src/error-log.mjs` posts directly
  to `error_log`.

The records file is the positional argument, `ERROR_LADDER_RECORDS`, or
`data/error-ladder-records.json`. It is a local mirror, empty until a writer
fills it; it holds no live row.

## Proof

`tests/error-ladders.test.ts` and `deploy/relay/errors-route.test.mjs` cover the
schema, the `cell_log` fallback, the four ladders, the skipped-rung refusal, the
dropped-error refusal, the closed-error-without-lesson refusal, the Solomon
writes and board posts, and the relay route with and without a token.
