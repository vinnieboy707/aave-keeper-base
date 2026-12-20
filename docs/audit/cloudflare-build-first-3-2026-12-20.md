# Cloudflare build: first three pieces (Cron Triggers, Workers KV, Durable Objects)

Date: 2026-12-20. All times are America/Los_Angeles (PST). Scope: the first
three items of `docs/audit/cloudflare-10-products-plan-2026-12-20.md`, built
in the plan order: 3 Cron Triggers, 2 Workers KV, 4 Durable Objects. No money,
no send, no live Supabase write, no secret printed. Deploy did not run because
`CLOUDFLARE_TOKEN` is not set in this workspace.

## Plan commit on main

The plan commit `b9235a3` on branch `freebuff/0e91ab484f313ededd7d8763` was
rebased onto current `origin/main` (`4b0403b`) with the doc and its INDEX row
kept, and pushed to main as `8ba5c0234b11325d27108cb9eaace232b31397d6`.

## Preflight (read-only)

`npm run brain:preflight` run at 2026-12-20 11:36:13 PST, exit 1. It made one
read-only GET and wrote nothing.

```text
FAILED: cannot check Supabase brain_memory because SUPABASE_SERVICE_ROLE_KEY is not set.
MISSING: CLOUDFLARE_TOKEN is not set.
MISSING: BRAIN_TOKEN is not set.
MISSING: GEMINI_API_KEY is not set.
MISSING: SUPABASE_SERVICE_ROLE_KEY is not set.
MISSING: WATCH_SOURCE_URL or WATCH_ACCOUNTS is not set.
PREFLIGHT FAILED: fix every line above, then run npm run brain:preflight again. No write was made and no value was printed.
```

## Piece 1: Cron Triggers

### What was built

- `cloud-brain/wrangler.toml`: two cron triggers, `*/15 * * * *` (brain tick
  plus keeper heartbeat check) and `7 * * * *` (brain tick, heartbeat check and
  the hourly relay check). The trigger count is 2 of the 5 allowed free.
- `cloud-brain/src/cron.ts`: `QUARTER_HOURLY_CRON`, `HOURLY_RELAY_CRON`,
  `cronTasksFor` (maps a cron expression to its tasks; an unknown expression is
  refused loudly and runs only the safe heartbeat check), `runCronTasks` (runs
  the brain tick and each task, collects every failure into `failures` and
  sends one ntfy alert per failure) and `lastCronRun`.
- `cloud-brain/src/heartbeat.ts`: the keeper heartbeat check reads
  `keeper:heartbeat` from KV. Missing key is FAILED (`HEARTBEAT_MISSING`,
  never OK), stale beyond 300,000 ms is FAILED, a future stamp beyond 60,000 ms
  is FAILED, a KV error is FAILED, and a missing `KEEPER_KV` binding is FAILED
  (`KEEPER_KV_MISSING`). The hourly relay check does `GET ${RELAY_URL}/keeper`
  with no token and expects HTTP 401 with JSON `error: "bad or missing token"`
  (the live relay answered exactly that at 11:25:07 PST); any other status or a
  network error is FAILED and alerts.
- `cloud-brain/src/worker.ts`: `scheduled()` forwards the cron expression in
  `X-Cron-Expression` and the JSON body to the Durable Object `/_cron`, then
  throws a redacted `FAILED: scheduled cron tick ... reported FAILED` error
  when the result is not `ok: true`, so a failed dependency is loud.
- `cloud-brain/src/brain.ts`, `tools.ts`, `status.ts`: the status view carries
  `cron: { lastRun, heartbeatCheck, relayCheck }` and shows it on `/api/status`
  and the HTML page.

### Free-plan limits it stays under

Workers Free: 100,000 requests/day, 10 ms CPU per invocation, 5 Cron Triggers
per account, 15-minute wall time per scheduled invocation. The two triggers
run 96 (quarter-hour) plus 24 (hourly) = 120 scheduled ticks per day, 0.12% of
the request limit, with 2 of 5 triggers. Cost $0.

### Red then green proof

- RED: `node --import tsx --test cloud-brain/test/11-cron.test.ts` exit 1,
  `ERR_MODULE_NOT_FOUND` for `cloud-brain/src/cron.js`.
- First green attempt exit 1: both `11-cron.test.ts` and
  `01-auth-and-mcp.test.ts` failed with an esbuild `TransformError` at
  `cloud-brain/src/cron.ts:5`, because the file header comment contained the
  schedule text `*/15` which closed the block comment. The comment text was
  fixed, the `scheduled()` test clone was made per call (one Response body
  cannot be read twice) and the old `/cron` test was updated to the new
  contract (a tick now also checks the heartbeat, so two alerts: failed watch
  and missing KV binding).
- GREEN: `node --import tsx --test cloud-brain/test/11-cron.test.ts` exit 0,
  8 pass 0 fail; `cloud-brain/test/01-auth-and-mcp.test.ts` exit 0, 12 pass 0
  fail; `npm run brain:test` exit 0, 102 pass 0 fail at that point.

Tests in `cloud-brain/test/11-cron.test.ts` (fake clock, fake KV, fake fetch):
the two schedules map correctly and an unknown expression is refused loudly;
the quarter-hour tick on the fake clock runs the heartbeat check and does not
call the relay; a stale heartbeat is FAILED and alerts, with the 300,000 ms
boundary OK; missing key, corrupt value, KV read error and missing binding are
each FAILED loudly; the hourly tick accepts only the 401 refusal and fails
loudly on other status or network error; a failed watch read makes the result
FAILED while the heartbeat check still runs; an unknown cron expression runs
only the safe heartbeat check.

## Piece 2: Workers KV

### What was built

- `cloud-brain/wrangler.toml`: `[[kv_namespaces]] binding = "KEEPER_KV"` with
  id `2974d33f0a2046e7b26d4fc2d3991939`.
- One write path: `writeKeeperHeartbeat` in `cloud-brain/src/heartbeat.ts`,
  reached by `POST /_heartbeat` (bearer `BRAIN_TOKEN`; 400 on bad JSON or bad
  body, 503 when the binding is missing, 502 on KV or guard-state failure).
  It validates `at` (ISO date) and `state` (required), redacts the stored value
  with `redactValue`, writes key `keeper:heartbeat` as
  `{ at, state, writtenAt }`, and returns `written`, `skipped` with its reason,
  or a loud `FAILED`/`REFUSED` result.
- One read path: `readKeeperHeartbeat` in `cloud-brain/src/heartbeat.ts`,
  reached by `GET /api/heartbeat` (key `keeper:heartbeat`; missing key is
  `present: false`, corrupt JSON is FAILED `HEARTBEAT_CORRUPT`, KV read error
  is FAILED `HEARTBEAT_READ_FAILED`, missing binding is FAILED with HTTP 502).
  The cron heartbeat check uses this same read function.
- Throttle guard: constants `KV_MIN_WRITE_INTERVAL_MS = 120_000` and
  `KV_MAX_WRITES_PER_DAY = 720`. After a successful KV put, the last-write
  timestamp (`kv:heartbeat:last-write`) and the UTC-day counter
  (`kv:heartbeat:day-count`) are stored in the Durable Object storage. A write
  less than 2 minutes after the last successful one returns
  `status: "skipped", reason: "throttled", wrote: false` and makes no KV put.
  A write in a UTC day that already has 720 writes returns `reason: "daily-cap"`
  and makes no KV put. A failed KV put does not advance the guard, so a retry
  at the same clock is allowed. A guard-storage failure after a KV put is
  FAILED loudly (`KV_GUARD_STATE_FAILED`).

### Free-plan limits it stays under

KV Free: 100,000 reads/day, 1,000 writes/day, 1,000 deletes/day, 1,000 list
requests/day, 1 GB stored, one write per second to the same key. The hard rule
caps writes at 720 per UTC day: 72% of the 1,000/day write limit. The daily
writes to date after this build are 0; no live KV write was made. The heartbeat
check adds one KV read per scheduled tick (120 reads/day). Cost $0.

### Red then green proof

- RED: `node --import tsx --test cloud-brain/test/12-heartbeat-kv.test.ts`
  exit 1, the new exports `writeKeeperHeartbeat` and the guard keys did not
  exist yet.
- First green attempt exit 1 (10 pass, 1 fail): the `BAD_JSON` response from
  `/_heartbeat` used the old `{ error, status, message }` shape instead of the
  heartbeat result shape; `worker.ts` was fixed to return `ok: false, status:
  "REFUSED", wrote: false, code: "BAD_JSON"`.
- GREEN: `node --import tsx --test cloud-brain/test/12-heartbeat-kv.test.ts`
  exit 0, 11 pass 0 fail; `11-cron.test.ts` and `01-auth-and-mcp.test.ts`
  regression exit 0, 20 pass 0 fail; `npm run brain:typecheck` exit 0.

### Throttle proof

`cloud-brain/test/12-heartbeat-kv.test.ts` proves the throttle three ways:

- The constants test asserts 86,400,000 / 120,000 = 720, 720 is the daily cap,
  and 720 < 1,000.
- The throttle test writes at 19:00:00.000Z (written, KV put calls 1), then at
  19:01:59.999Z (skipped, reason `throttled`, wrote false, next allowed at
  19:02:00.000Z, KV put calls still 1, `writesToday` still 1), then at
  19:02:00.000Z (written, writesToday 2, KV put calls 2).
- The full-day test calls the writer every minute for all 1,440 minutes of
  2026-12-20 UTC: exactly 720 written and 720 skipped as `throttled`, 720 KV
  put calls, and the first write of the next UTC day is allowed (721st call).
  The defensive daily-cap test seeds 720 writes for the day with a clear time
  gap and proves the write is skipped with reason `daily-cap` and 0 KV puts.

Other tests: write then read through the routes; bearer auth refusal with 0 KV
puts; five bad bodies with 400 and 0 KV puts; KV put error is FAILED loudly and
redacts the token and the link, with no guard advance; guard-storage failure is
FAILED loudly; missing binding is 503 on write and 502 on read; corrupt value
and KV read error are FAILED loudly; a missing key reads as `present: false`.

## Piece 3: Durable Objects

### What was built

- `cloud-brain/src/send-lock.ts`: lock record `lock:send` with
  `SEND_LOCK_TTL_MS = 120_000` (allowed route range 1,000 to 600,000 ms),
  `acquireSendLock`, `checkSendLock`, `releaseSendLock` and
  `releaseStaleOnAlarm`. Every acquire or renew calls `setAlarm(expiresAt)`;
  if `setAlarm` fails, the acquire is rolled back and returns loud
  `SEND_LOCK_ALARM_FAILED`. A second owner gets `LOCKED` / `SEND_LOCK_HELD`
  with the holder and expiry. A caller that no longer holds a live lock gets
  `LOCK_LOST` / `SEND_LOCK_LOST` on check and release. An expired or corrupt
  lock is taken over (`releasedStale: true`).
- `cloud-brain/src/worker.ts` `BrainState`: `acquireSendLock`,
  `releaseSendLock`, `checkSendLock` and `alarm()`. All lock work is serialized
  through an internal promise queue, so two racing callers cannot both see a
  free lock. `alarm()` releases a stale lock and clears the alarm, reschedules
  the alarm when it fires early while the lock is still live, records the
  outcome in `lock:send:last-alarm`, and throws a loud `Error` on any failure
  (so Cloudflare retries the alarm). `BrainState.fetch` intercepts
  `POST /_lock` with bearer `BRAIN_TOKEN` and actions `acquire`, `release`,
  `check` (200 ok, 409 for a held or lost lock, 400 for bad action/owner/ttl/
  body, 401 for missing or wrong bearer, 405 for another method). The default
  Worker `fetch` forwards to this one Durable Object named `brain`.

### Free-plan limits it stays under

Durable Objects Free (SQLite backend only): 100,000 requests/day, 13,000 GB-s
duration/day, 5 million rows read/day, 100,000 rows written/day, 5 GB stored,
100 Durable Object classes. Each `setAlarm()` is 1 row written; one alarm per
object at a time. A send-lock acquire is one row read, one row written and one
alarm row written; a release is one row read, one delete and a clear. At human
or keeper cadence this is a few dozen rows per day, far below the free rows
written and requests limits. Cost $0.

### Red then green proof

- RED: `node --import tsx --test cloud-brain/test/13-send-lock.test.ts`
  exit 1, `cloud-brain/src/send-lock.js` did not exist.
- First green run: `13-send-lock.test.ts` exit 0 (7 pass 0 fail), but
  `npm run brain:typecheck` exit 2 with TS18047 `bodyA.lock` is possibly null
  in the test. The test assertion was narrowed with a status check; typecheck
  then exited 0 and the test still exited 0 (7 pass 0 fail).
- GREEN: `cloud-brain/test/13-send-lock.test.ts` exit 0, 7 pass 0 fail;
  `npm run brain:test` exit 0, 120 pass 0 fail.

Tests: constants; two callers racing through `Promise.all` give exactly one
`acquired` and one `LOCKED`, with one alarm set at the expiry; the winner can
check and renew, the loser gets `LOCK_LOST`; an early alarm at 60 s only
reschedules and keeps the live lock; an alarm after the timeout releases the
stale lock, clears the alarm and the next caller acquires; a stale takeover at
19:02:01 flags `releasedStale` and makes the old holder's check and release
report `LOCK_LOST` loudly while its release cannot clear the new holder's lock;
a live release clears the lock and the alarm; failed `setAlarm` rolls the
acquire back with `SEND_LOCK_ALARM_FAILED`, failed put gives
`SEND_LOCK_STORAGE_FAILED`, failed delete in the alarm rejects loudly; the
`POST /_lock` route enforces auth, method, action, owner and ttl; two racing
HTTP callers through `worker.fetch` on one Durable Object give one 200 and one
409.

## Mutation check

`cloud-brain/scripts/mutation-check.mjs` now has 34 rules (27 existing plus 7
new): `/_heartbeat` accepts an unauthenticated write; KV heartbeat ignores the
2-minute throttle; KV heartbeat ignores the 720-per-day cap; KV heartbeat write
skips the missing-binding check; send lock lets a second caller take a live
lock; send lock check does not detect a lost lock; send lock alarm releases a
live lock on an early alarm. The old `/_cron` auth rule was updated to the new
route body. `npm run brain:verify` (typecheck, 120 tests, mutation) exited 0
with all 34 rules killed by their tests.

## Checks

| Command | Exit code | Note |
| --- | --- | --- |
| `npm run brain:preflight` | 1 | Run at 11:36:13 PST; missing secret names listed above, no write. |
| `npm run brain:verify` | 0 | Typecheck 0, 120 tests pass 0 fail, 34 mutation rules all killed. |
| `npm run typecheck` | 0 | Run after the doc and INDEX row were written. |
| `npm run check:strict` | 0 | Run after the doc and INDEX row were written. |
| `npm run check:docs` | 0 | Run after the doc and INDEX row were written. |
| `npm run check:index` | 0 | Run after the doc and INDEX row were written. |
| `npm run check:layout` | 0 | Run after the doc and INDEX row were written. |
| `npm run check:commands` | 0 | Run after the doc and INDEX row were written. |

## Deploy status and the exact deploy commands

Deploy did NOT run. `CLOUDFLARE_TOKEN` is not set in this workspace (the only
secret name present is `GITHUB_TOKEN`). The preflight also lists missing
`BRAIN_TOKEN`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and
`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`.

The one step for Chenzo: add `CLOUDFLARE_TOKEN` (and the other names above) to
the block recovery project Secrets, at Settings -> Project settings -> Secrets.
Never paste a value in chat or a file.

When the names are set, run these from a clean `main` clone in order:

```bash
npm run brain:preflight
```

```bash
npm run brain:verify
```

```bash
npm run brain:deploy
```

`npm run brain:deploy` runs the checked deploy: it refuses loudly when a
required name, the token shape (guard `cloudflare-api-token-shape`) or the
watch source is missing, uploads secrets over stdin, deploys the Worker with
the new cron triggers, KV binding and Durable Object lock, verifies the secret
names and checks `/api/status`. It never prints a value.

After deploy, read back the live proof and record the read time in
America/Los_Angeles:

```bash
curl -sS -w '\n%{http_code}\n' https://honeycomb-cloud-brain.chronos707.workers.dev/api/status
```

```bash
curl -sS -w '\n%{http_code}\n' https://honeycomb-cloud-brain.chronos707.workers.dev/api/heartbeat
```

Expected: `/api/status` shows `cron.lastRun`, `cron.heartbeatCheck` and
`cron.relayCheck`; `/api/heartbeat` reads key `keeper:heartbeat` through the
`KEEPER_KV` binding. A first heartbeat write is made only from the keeper side
or a `POST /_heartbeat` with the bearer token; no live KV write was made from
this workspace. The Cloud Brain URL returned HTTP 404 (Cloudflare error code
1042) at 11:25:07 PST before this build, so the first read after deploy also
proves the Worker route is live.

## Limits of this proof

- All tests run against fakes (fake clock, fake KV, fake Durable Object
  storage, fake fetch). No live Cloudflare deploy, no live KV write and no
  live Durable Object alarm was exercised.
- `wrangler deploy --dry-run` was not run because it is a network install and
  the Wrangler bundle check is part of the checked deploy path.
- The lock is implemented in `BrainState` and reachable by `POST /_lock`; no
  keeper send path calls it yet. Wiring the keeper's send decision to the lock
  is a separate change.
