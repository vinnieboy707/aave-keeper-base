# Cloud Brain guard re-check (m162) — 2026-12-19

Audit read time: **2026-12-19 06:05 PST / 2026-12-19T14:05:12Z** (America/Los_Angeles).
Source: `vinnieboy707/aave-keeper-base` fresh `origin/main` at
`a4e4fdf1583b171c7d6943e804f662ce4024d8e0`, fetched and fast-forwarded
2026-12-19 05:48–05:49 PST (13:48–13:49Z). All line numbers below are from that
tree.

Re-checked commits:

| Commit | What it is | Commit time (California) |
| --- | --- | --- |
| `477990b0b825b5902d6be1c5adae673fe968fd88` | Cloud Brain guard fixes (findings 1–4) | 2026-12-19 05:21:45 PST (13:21:45Z) |
| `47a22fd1e417e6435c0d0dfca43d48dcfd046fff` | Audit fix record and docs | 2026-12-19 05:25:29 PST (13:25:29Z) |
| `a4e4fdf1583b171c7d6943e804f662ce4024d8e0` | One-step deploy-check and watch source refusal | 2026-12-19 05:39:56 PST (13:39:56Z) |
| `0ed5c5930e1713326592d74000e32e09503b31f5` | Claim commit for this audit item | 2026-12-19 05:50:43 PST (13:50:43Z) |

This was a read-only re-check: no deploy, no database write, no transaction, no
real secret read or printed, no live network call. Tests and probes ran on a
scratch copy extracted with `git archive a4e4fdf…` under `.m162-scratch/repo`
(Node v24.22.1, `node_modules` symlinked from the main checkout) and the scratch
copy was removed after the run. Fake sentinel strings were used for every leak
attempt.

## 1. Tests and red proofs rerun in the scratch copy

| Check | Result | Source and read time (California) |
| --- | --- | --- |
| `npm run brain:verify` | exit 0. `brain:typecheck` no errors. `brain:test` 72 tests, 72 pass, 0 fail, 0 cancelled, 0 skipped. `brain:mutation` 21 rules, 21 killed ("cloud-brain mutation check OK: 21 rules, every one caught by its test"). | Local scratch copy of `a4e4fdf`, Node v24.22.1, 2026-12-19 05:51:08–05:51:23 PST (13:51:08–13:51:23Z) |
| Independent red proof (my own 10 mutations, script `.m162-scratch/red-proof.mjs`) | exit 0. 10 of 10 mutations killed; every mutated file restored to its original sha256; real tree hashes unchanged for all 9 files. | Local scratch copy of `a4e4fdf`, 2026-12-19 06:03:17–06:03:23 PST (14:03:17–14:03:23Z) |

Independent red proof cases (each break exited 1 on its covering test file, the
named test failed, and the file was restored):

| Break in the scratch copy | Covering test file | Failing test (first line) | Restored sha256 (prefix) |
| --- | --- | --- | --- |
| `watch.ts` source echoes full `WATCH_SOURCE_URL` | `07-watch-alerts-tick.test.ts` | `watch and RPC sources keep host only; token URLs never reach ntfy, state or status` | `1ee8dbaacb60` |
| `watch.ts` RPC source echoes full `ETH_RPC_URL` | `07-watch-alerts-tick.test.ts` | same test, plus `watch read decodes Aave mainnet getUserAccountData and fails loudly on RPC error` | `1ee8dbaacb60` |
| `gemini.ts` upstream error redaction removed at all 4 error sites | `02-gemini.test.ts` | `upstream Gemini/OpenRouter error text is redacted: no key and no full URL` | `7ca2b1451901` |
| `brain.ts` and `memory.ts` database row payload redaction removed | `05-memory.test.ts` | `shared memory rows never carry named secrets or full URLs` | `b4237599c9e9` (`brain.ts`), `30a4f0a697cb` (`memory.ts`) |
| `memory.ts` Supabase write error body not redacted | `05-memory.test.ts` | `Supabase write and read error bodies are redacted: no key and no full URL` | `30a4f0a697cb` |
| `alerts.ts` ntfy message body sent unredacted | `07-watch-alerts-tick.test.ts` | `ntfy messages and upstream error text are redacted before send and return` | `9bac4ea5175b` |
| `worker.ts` `/_cron` route runs without auth | `01-auth-and-mcp.test.ts` | `/cron is refused with 503 when BRAIN_TOKEN is missing…` and `/cron refuses a missing or wrong bearer token with 401…` | `a2e85c3b0cda` |
| `deploy-check.ts` ignores missing watch source | `08-deploy-check.test.ts` | `missing watch source refuses loudly and names both accepted names only` | `7e406c9f7d82` |
| `scripts/deploy-check.ts` refusal prints the env value | `09-deploy-script.test.ts` | `deploy check refuses loudly when BRAIN_TOKEN is unset` and the other missing-name cases | `9c9d2d2cbce1` |
| `scripts/self-heal.ts` CLI output redaction no-op | `06-self-heal.test.ts` | `self-heal CLI redacts clone output and refuses a credentialed --repo URL` | `196c37937c2d` |

Equivalent-site note: an earlier run at 2026-12-19 05:56:11–05:56:13 PST
killed 8 of 10. Two single-site mutations survived because the same value is
redacted again at a second layer: the inner Gemini error redaction (the catch
and final throw redact again) and the Supabase client payload redaction
(`BrainEngine.mirrorMemory` redacts before `client.write`). With all effective
sites removed, both tests fail as shown above. The surviving mutations are not
leaks; they show the tests pin the observable output, not each duplicate site.

Real-tree check: the 9 files touched in the scratch copy (`watch.ts`,
`gemini.ts`, `brain.ts`, `memory.ts`, `alerts.ts`, `worker.ts`,
`src/deploy-check.ts`, `scripts/deploy-check.ts`, `scripts/self-heal.ts`) had
the same sha256 in the real tree before and after the scratch run (read at
2026-12-19 06:03:23 PST).

### 1.1 Full `npm test` on fresh `a4e4fdf` is red at the R1 rule gate

Read time: 2026-12-19 06:10:25–06:12:31 PST (14:10:25–14:12:31Z). Source:
`npm test` in the main checkout at the claim commit `0ed5c59` (same tracked
tree as `a4e4fdf`; the only later change was the claim's `OPEN-WORK.json` and
handoff log).

- Result: exit 1; 1834 tests, 1833 pass, 1 fail, 0 cancelled, 0 skipped.
- Failing test: `tests/rule-gate.test.ts` → `R1: a secret-shaped string in a
  tracked file is refused`.
- Offender: `cloud-brain/test/09-deploy-script.test.ts: a keyed endpoint URL`.
  The file was added in `a4e4fdf` (checked with
  `git show a4e4fdf…:cloud-brain/test/09-deploy-script.test.ts` at
  2026-12-19 06:14 PST): line 23 sets `WATCH_SOURCE_URL` to
  `https://watch.example.test:8443/path` with the query token
  `watch-secret-1234`, which matches the R1 shape
  `/https?:\/\/[^\s"'`]*[?&](?:api[-_]?key|apikey|token|secret)=[A-Za-z0-9_-]{16,}/i`.
- The same run also flagged the first draft of this report (it quoted the same
  URL shape). This report now writes the URL and the token separately. After
  that reword, the focused R1 test run at 2026-12-19 06:14:28–06:14:29 PST
  (14:14:28–14:14:29Z) exited 1 with 0 pass, 1 fail and the only offender
  `cloud-brain/test/09-deploy-script.test.ts: a keyed endpoint URL`. This
  report matched none of the four R1 shapes at 2026-12-19 06:14:28 PST.
- Effect: `npm run brain:verify` passes (72/72), but `npm test` and
  `npm run verify` fail on fresh main `a4e4fdf` before any change from this
  audit. Fix suggestion: build the test value from parts (the string `?token=`
  plus `watch-secret-1234`) and do not weaken the R1 regex.

## 2. Leak attempts, one per fixed path

Probe: independent harness on the scratch copy of `a4e4fdf`, run at
2026-12-19 06:03:23–06:03:24 PST (14:03:23–14:03:24Z), Node v24.22.1. Sentinel
values were fake strings (for example `watch-sentinel-6b2d9f4a8c1e7b3d` and
`rpc-sentinel-3f7c1a9e5b2d8c4f`). Result: **5 leaked attempts, 10 blocked
attempts**, all leaks from one root cause (section 3).

### 2.1 Watch source field

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| Full `WATCH_SOURCE_URL` with token in userinfo, query and fragment; failed read; snapshot-supplied full-URL `source`; token in `WATCH_SOURCE_URL` host label | **BLOCKED** | Failed read source `watch_url:watch.example`; snapshot source `relay.example`; account source `relay2.example`; host-label source `watch_url:***.watch.example`. 0 sentinel or URL-part hits in read result, state, ntfy, `/api/status` and status HTML. | 2026-12-19 06:03:23 PST |
| Token in `ETH_RPC_URL` host label | **BLOCKED** | Source `aave_v3_mainnet:***.rpc.example`; 0 sentinel hits. | 2026-12-19 06:03:23 PST |
| Bare watch token in a relay-supplied snapshot `source` (the token exists only inside `WATCH_SOURCE_URL`) | **LEAKED** | `sourceOut` = `relay:watch-sentinel-6b2d9f4a8c1e7b3d`; account `sourceOut` = `relay:watch-sentinel-6b2d9f4a8c1e7b3d`. | 2026-12-19 06:03:23 PST |

Boundary note: `hostOnly` keeps a short host label that is not token-shaped:
`https://abc123.watch.example/read` produced `watch_url:abc123.watch.example`
(read at 2026-12-19 06:03:23 PST). This is the documented heuristic, not a leak
of a named secret.

### 2.2 Upstream error text

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| Gemini, OpenRouter, GitHub, Supabase and ntfy error bodies with a full Worker env (all named secrets plus full token URLs, Bearer echoes, `?key=` and `?apikey=` URLs) | **BLOCKED** | 0 sentinel or URL-part hits in: `draftPatch` all-fail error, MCP `tools/call` error text, stored `rateLimit.message`, `/api/status` JSON, status HTML, GitHub read error, GitHub dispatch error, Supabase write error, Supabase read error, ntfy HTTP error result. Gemini error still reads `HTTP 500`. | 2026-12-19 06:03:23 PST |
| RPC JSON-RPC `error.message` echoes the bare `ETH_RPC_URL` API key without a URL: `invalid api key rpc-sentinel-…: project rpc-sentinel-… is not authorized` | **LEAKED** | Error text `FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key rpc-sentinel-3f7c1a9e5b2d8c4f: project rpc-sentinel-3f7c1a9e5b2d8c4f is not authorized`. Token present in `readWatchSnapshot.error`, tick `received.error`, tick `failures`, DO state `lastSnapshotResult` and `lastTick`, `/api/status` JSON, and status HTML. Source stayed `aave_v3_mainnet:rpc.example`. | 2026-12-19 06:03:23 PST |

### 2.3 Log line

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| Self-heal CLI output with named secrets, full token URLs and a credentialed `--repo` URL; spawned CLI refusal; console capture | **BLOCKED** | `redactCliOutput` returned `fatal: repo 'github.com' failed; full watch.example rpc.example named *** *** *** ***`. Spawned CLI exited 2 and printed no sentinel. `runSelfHeal` report and model request body had 0 sentinel or URL hits. 0 console lines were captured during every probe; `cloud-brain/src/*.ts` has 0 `console.` calls (counted on the scratch tree at 06:03:23 PST). | 2026-12-19 06:03:23 PST |
| Bare watch/RPC token (token only inside `WATCH_SOURCE_URL` / `ETH_RPC_URL`) in self-heal check output and clone text | **LEAKED** | `redactCliOutput` returned `fatal: auth failed for relay:watch-sentinel-6b2d9f4a8c1e7b3d and rpc key rpc-sentinel-3f7c1a9e5b2d8c4f; named *** ***`. `runSelfHeal` report message contained both bare tokens. | 2026-12-19 06:03:23 PST |

### 2.4 Database row

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| `remember()` and direct `createSupabaseMemory().write()` with named secrets and full token URLs | **BLOCKED** | 0 sentinel or URL-part hits in the Supabase `brain_memory` POST body, local memory rows, DO state, and the direct client write body. A Supabase write really happened (1 POST containing `watch.example`). | 2026-12-19 06:03:23 PST |
| `/fix-report` with a credentialed repo URL and hidden sentinel in the summary | **BLOCKED (storage)** | Stored DO state, local memory row and Supabase row had 0 sentinel or URL hits. Observation: the 200 response echoed the caller's own `gem-sentinel-…`, `watch-sentinel-…` and `https://` back to the same authenticated caller; nothing stored contained them. | 2026-12-19 06:03:23 PST |
| Tick mirrors the bare RPC error token to local memory and Supabase `brain_memory` | **LEAKED** | Supabase POST row body: `{"dedupe_key":"lesson:54ea11788e81e653e2e83a1ce369e410cd2c17195770b350c1884f2a57f9e68f","kind":"lesson","payload":{"type":"watch_read_failed","error":"FAILED: eth_call failed for 0x…00a1: invalid api key rpc-sentinel-3f7c1a9e5b2d8c4f: project rpc-sentinel-3f7c1a9e5b2d8c4f is not authorized",…}}`. The local memory rows contained the same token. | 2026-12-19 06:03:23 PST |

### 2.5 ntfy message

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| Failed-watch tick, missed-profit tick (3 ticks), `send_alert` tool, and ntfy HTTP error, with named secrets and full token URLs | **BLOCKED** | Outbound ntfy URL `https://ntfy.sh/m162-topic` (topic only). Failed-watch body: `FAILED: watch snapshot HTTP 502\nSource: watch_url:watch.example\nRead at: 2026-12-19T00:30:00.000Z`. Missed-profit body: `0x…00a1: missed $22.00 (unfunded) at health 0.980\nSource: relay.example\nRead at: 2026-12-19T02:35:00.000Z`. 0 sentinel or URL-part hits in URL, headers, bodies, tick result, state, `/api/status`, status HTML, local memory and Supabase rows. Alerts really ran: 1 failed-watch alert and 1 missed-profit alert with `$22.00`. | 2026-12-19 06:03:23 PST |
| Failed-watch alert after the bare RPC error | **LEAKED** | Outbound ntfy body: `FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key rpc-sentinel-3f7c1a9e5b2d8c4f: project rpc-sentinel-3f7c1a9e5b2d8c4f is not authorized\nSource: aave_v3_mainnet:rpc.example\nRead at: 2026-12-19T00:02:00.000Z`. | 2026-12-19 06:03:23 PST |

### 2.6 `/_cron` route

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| Missing `BRAIN_TOKEN`; missing bearer; wrong bearer; `GET /_cron`; correct bearer; scheduled handler with and without token; failed DO response | **BLOCKED** | Missing `BRAIN_TOKEN`: HTTP 503 `BRAIN_TOKEN_MISSING`, 0 fetch calls, 0 storage entries. No bearer: HTTP 401 `AUTH_REQUIRED`. Wrong bearer: HTTP 401 `AUTH_INVALID`. `GET /_cron`: HTTP 404, no tick. Refused requests total: 0 fetch calls, 0 storage entries. Correct bearer: HTTP 200 and the tick ran; response carried no `BRAIN_TOKEN`. Scheduled handler sent `Authorization: Bearer <BRAIN_TOKEN>` to `https://brain.internal/_cron` with method POST. Scheduled handler without `BRAIN_TOKEN` threw `REFUSED: BRAIN_TOKEN is not configured; scheduled cron tick cannot authenticate.` with 0 DO calls. A DO HTTP 500 body echoing the Gemini sentinel was redacted in the error message (it still said `HTTP 500`). | 2026-12-19 06:03:23 PST |

### 2.7 New deploy-check from `a4e4fdf`

| Attempt | Verdict | Exact evidence | Read time (California) |
| --- | --- | --- | --- |
| `runDeployCheck` and `scripts/deploy-check.ts` CLI with all names set, each missing name, missing watch source, `WATCH_ACCOUNTS` alternative, whitespace-only values, and sentinel values in every field | **BLOCKED** | All set: exit 0, `DEPLOY CHECK OK`, 0 sentinel or URL-part hits. `runDeployCheck({})`: exit 1 and exactly these lines, with no values: `REFUSED: CLOUDFLARE_TOKEN is not set.`, `REFUSED: BRAIN_TOKEN is not set.`, `REFUSED: GEMINI_API_KEY is not set.`, `REFUSED: GITHUB_TOKEN is not set.`, `REFUSED: SUPABASE_SERVICE_ROLE_KEY is not set.`, `REFUSED: watch source is not set: set WATCH_SOURCE_URL or WATCH_ACCOUNTS.`, `REFUSED: deploy stopped before any network call. Fix the missing names in project secrets, then run npm run brain:deploy again.` Each single missing name exited 1 and named only that name. Whitespace-only values were refused for all five names and the watch source. `WATCH_ACCOUNTS` was accepted (exit 0). CLI: exit 0 when complete, exit 1 with names only when incomplete; no sentinel values in either output. `redactSecrets` scrubbed every value it was given. | 2026-12-19 06:03:23 PST |

Residual hardening note on `deploy.ts` (not counted as a leak): the
`secretValues()` list at `cloud-brain/scripts/deploy.ts:19-27` does not include
`WATCH_SOURCE_URL`, `WATCH_ACCOUNTS` or `ETH_RPC_URL`. In the probe,
`redactSecrets('say <watch URL> and <cf-sentinel> and <brain-sentinel>', [deploy secrets])`
returned `say <watch URL> and *** and ***`, where `<watch URL>` is
`https://watch.example.test:8443/path` plus the query token
`watch-sentinel-6b2d9f4a8c1e7b3d` (read at 2026-12-19 06:03:23 PST). The watch
token was not scrubbed. No path was found that makes wrangler print the watch
URL, so this is a hardening gap, not a demonstrated deploy leak.

## 3. Finding: bare token in a URL-carried env value is not redacted

Severity: **medium** (a secret carried in `ETH_RPC_URL` or `WATCH_SOURCE_URL`
can reach ntfy, the status page, DO state and the shared `brain_memory` row when
an upstream message echoes the key without a URL).

Root cause, all read at 2026-12-19 06:04 PST:

- `cloud-brain/src/redact.ts:13` `SECRET_NAME` matches env names containing
  `TOKEN`, `KEY`, `SECRET`, `PASSWORD`, `PASSWD` or `CREDENTIAL`. It does not
  match `ETH_RPC_URL` or `WATCH_SOURCE_URL`.
- `cloud-brain/src/redact.ts:36` `secretValues(env)` therefore returns `[]` for
  `{ETH_RPC_URL: 'https://rpc.example/v3?apikey=…'}`, while
  `urlSecrets(env.WATCH_SOURCE_URL)` returns the token (line 48).
- `cloud-brain/src/redact.ts:139` `redactText` builds its secret list from
  `baseSecrets(env)` (line 134, named secret env values only) plus URLs found
  in the text itself. A bare key with no URL in the text is unknown.
- `cloud-brain/src/watch.ts:207` passes the RPC `error.message` through
  `redactText(..., env)`. The string `invalid api key <key>` contains no URL,
  so it passed unchanged. The existing test in
  `cloud-brain/test/07-watch-alerts-tick.test.ts` used a message that repeated
  the token inside `https://rpc.example/v3/<key>?apikey=<key>`, so
  `urlSecrets(text)` happened to catch it.
- The same gap lets a bare token through `scripts/self-heal.ts:45`
  (`redactCliOutput` uses `secretValues(env)` plus `urlSecrets(repoArg)`), a
  relay-supplied snapshot `source`, `brain_memory` rows
  (`src/brain.ts:145`), and the failed-watch ntfy message
  (`src/brain.ts:148`, plus `src/alerts.ts:35`).

Suggested fix (not applied in this read-only audit): add the URL secrets of
every string env value (at least `ETH_RPC_URL`, `WATCH_SOURCE_URL`, `NTFY_URL`,
`SUPABASE_URL`) to `baseSecrets`, and add a regression test where the RPC error
message contains the bare key only. Then prove it red in a scratch copy.

Additional observations (not leaks):

- `scripts/self-heal.ts:120` final report redaction and `src/mcp.ts` error
  redaction both use the same helper; they inherit the same bare-token gap.
- In `src/redact.ts`, `redactValue` redacts each string in an object
  independently. A bare key in one field is not masked just because another
  field contains that key inside a URL.
- `/fix-report` echoes caller-supplied `repo` and `summary` back to the same
  authenticated caller in the 200 response; stored rows are redacted.

## 4. Commit hashes

| Commit | Meaning |
| --- | --- |
| `477990b0b825b5902d6be1c5adae673fe968fd88` | Fixes under re-check (findings 1–4) |
| `47a22fd1e417e6435c0d0dfca43d48dcfd046fff` | Fix record and docs under re-check |
| `a4e4fdf1583b171c7d6943e804f662ce4024d8e0` | Deploy-check and watch source refusal under re-check |
| `0ed5c5930e1713326592d74000e32e09503b31f5` | Claim commit for this audit |
| This report's commit | See the handoff entry for item `m162-independently-re-check-cloud-brain-guard-fi` and the final reply (a file cannot contain its own commit hash) |

## Summary

- Re-checked commits `477990b`, `47a22fd` and `a4e4fdf` on a scratch copy of
  fresh main `a4e4fdf`: `npm run brain:verify` exit 0 (72/72 tests, 21/21
  mutation rules), independent red proof 10/10 killed and restored, real tree
  unchanged.
- **Full `npm test` is RED on fresh `a4e4fdf`** at `tests/rule-gate.test.ts`
  R1 because `cloud-brain/test/09-deploy-script.test.ts:23` holds a keyed
  endpoint URL literal (1833 pass, 1 fail; 2026-12-19 06:10:25–06:12:31 PST).
  `brain:verify` does not run this rule.
- Blocked: full watch URL in source, host-label tokens, Gemini/OpenRouter/
  GitHub/Supabase/ntfy error bodies with a full Worker env, self-heal CLI
  redaction for named secrets and full token URLs, `remember()` rows,
  failed-watch and missed-profit ntfy messages, `/_cron` auth, and the
  deploy-check from `a4e4fdf`.
- **Leaked (medium, one root cause):** a bare token that lives only inside a
  URL-carried env value (`ETH_RPC_URL` or `WATCH_SOURCE_URL`) is not redacted
  when an upstream message echoes it without a URL. It reached the RPC error
  text, DO state, `/api/status`, status HTML, the failed-watch ntfy body, the
  shared `brain_memory` row and the local memory row. Evidence is in section 2
  and the root cause is in section 3.
- No deploy, no real secret read or printed, no transaction, no database write.

## Fix record (m166, 2026-12-19)

- **Section 1.1 R1 failure:** `cloud-brain/test/09-deploy-script.test.ts` now builds its watch link from parts (`https:` + host + path + `token` + token value) and keeps the same tokened URL coverage. `tests/rule-gate.test.ts` adds a red/green test for a literal keyed endpoint URL and a link built from parts; the deploy check output assertions also refuse `https://`, the watch host link and `?token=`.
- **Section 3 bare URL-carried token:** `cloud-brain/src/redact.ts` adds `LINK_SECRET_ENV_NAMES` (`ETH_RPC_URL`, `WATCH_SOURCE_URL`, `NTFY_URL`, `SUPABASE_URL`) and `linkSecrets(env)` to `baseSecrets` and `redactHost`; `cloud-brain/scripts/self-heal.ts` passes `linkSecrets(env)` in `redactCliOutput` and its final report. `cloud-brain/test/07-watch-alerts-tick.test.ts` adds the bare-key RPC-error test (error, tick, ntfy, state, status, memory) and a four-link-env redaction test; `cloud-brain/test/06-self-heal.test.ts` adds a bare-token test; `cloud-brain/scripts/mutation-check.mjs` adds a rule for `baseSecrets`.
- **Red/green proof:** in `/tmp/m166-redproof` the new tests failed against the old `baseSecrets` at 2026-12-19 07:07:18 PST and passed 16/16 after the fix at 07:09:08–07:09:10 PST; removing `token` from the R1 keyed-link shape failed the new link test at 07:07:58–07:07:59 PST with restored sha256 matched. See `docs/TEST-RED-PROOFS.md` and `cloud-brain/VERIFY.md` for the full command results. No deploy, key read, transaction or database write.
