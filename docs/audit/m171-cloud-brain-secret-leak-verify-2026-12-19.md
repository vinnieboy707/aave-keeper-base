# m171 second-method verification: Cloud Brain link-secret fixes at 23cc743 (2026-12-19)

Verifier: Freebuff (audit agent, m171). All California times are
America/Los_Angeles (PST, UTC-8 on this date). Sources and read times are given
for every claim. This audit used fake sentinel values only; no real secret was
read or printed. No live network call, no deploy, no transaction and no
database row write were made. Probes ran with fake fetch, fake storage and a
fake `npx` on a scratch copy of commit 23cc743 extracted with `git archive`;
the scratch copy was removed after the audit. This audit changed only this
report, `docs/INDEX.md` and one wording line in
`docs/audit/m165-deploy-check-verify-2026-12-19.md`. No code or test file was
modified.

## 1. Commit, hashes and environment

Commit under test: `23cc74353d69a102c9bb171ca6db1b874d83bbc1`,
`fix: close Cloud Brain shield holes from m162 audit (m166)`.
Commit time source `git show -s --format='%H | %cI | %s'` at
2026-12-19 09:04:39 PST: `2026-12-19T15:24:15+00:00`, which is
2026-12-19 07:24:15 PST (`TZ=America/Los_Angeles date -d` at 09:04:39 PST).
The m166 commit changed 15 files (`git show --stat 23cc743` read at 09:03 PST),
including `cloud-brain/src/redact.ts`, `cloud-brain/scripts/self-heal.ts`,
`cloud-brain/scripts/mutation-check.mjs`, `tests/rule-gate.test.ts` and the
Cloud Brain tests. It did not change `cloud-brain/scripts/deploy.ts`,
`cloud-brain/scripts/deploy-check.ts` or `cloud-brain/src/deploy-check.ts`.

File sha256 read at 2026-12-19 09:04:39 PST with `git show 23cc743:<path> |
sha256sum` and `sha256sum` on the rebased main tree (claim commit `730131d` on
top of `3ca2ef5`):

| File | sha256 at 23cc743 | sha256 on main | Same? |
| --- | --- | --- | --- |
| `cloud-brain/src/redact.ts` | `aece27639d5e5c6faeecefd4f868505910ce79ccfd237f8391d4be8785107670` | `aece27639d5e5c6faeecefd4f868505910ce79ccfd237f8391d4be8785107670` | yes |
| `cloud-brain/scripts/self-heal.ts` | `7b3dc3389859d8e28de417ab97279c91132f9e894fb9803b060304614abc15f4` | `7b3dc3389859d8e28de417ab97279c91132f9e894fb9803b060304614abc15f4` | yes |
| `cloud-brain/test/06-self-heal.test.ts` | `473552c616b40f415e8e8439ee2d7892a0808f127c9eb38d231be383bb444658` | `473552c616b40f415e8e8439ee2d7892a0808f127c9eb38d231be383bb444658` | yes |
| `cloud-brain/test/07-watch-alerts-tick.test.ts` | `4dfe40843358ee0523cb1addd21df7478b52f8e43a7f31e2dffcd08234cd2efd` | `4dfe40843358ee0523cb1addd21df7478b52f8e43a7f31e2dffcd08234cd2efd` | yes |
| `cloud-brain/test/09-deploy-script.test.ts` | `f2dea2596dea92d8c078fe11eecebb72b327083a2cac65d60221233d7541f0c8` | `f2dea2596dea92d8c078fe11eecebb72b327083a2cac65d60221233d7541f0c8` | yes |
| `cloud-brain/scripts/deploy-check.ts` | `9c9d2d2cbce1a18af5adb2b283e5a59d28f0bb00a9492458961441f176566b0b` | `9c9d2d2cbce1a18af5adb2b283e5a59d28f0bb00a9492458961441f176566b0b` | yes |
| `cloud-brain/src/deploy-check.ts` | `7e406c9f7d820b9e17d5723fffd190839cb85096ba34fc3fb49a567b1a0f9e9e` | `7e406c9f7d820b9e17d5723fffd190839cb85096ba34fc3fb49a567b1a0f9e9e` | yes |
| `cloud-brain/scripts/deploy.ts` | `26711edb07e98c3fa106b0e7bc6683a850106f37be1c91b10495f17ae84892b2` | `26711edb07e98c3fa106b0e7bc6683a850106f37be1c91b10495f17ae84892b2` | yes |
| `cloud-brain/scripts/mutation-check.mjs` | `444f49ff1305258d9f54b231a9756d78f61e5b2abb399a0d6a99fe96103241a8` | `444f49ff1305258d9f54b231a9756d78f61e5b2abb399a0d6a99fe96103241a8` | yes |
| `tests/rule-gate.test.ts` | `8d11c86d1b90e2ec9aec7d053c57e515a780a65ae6ff5c31a1726c2ce80d37b4` | `1e4e38391cd7fa51e9c1d21a6824a01ff344fe9eb966f9884ab9f6cea2b73d31` | no (m172 changed it after 23cc743) |
| `docs/audit/m165-deploy-check-verify-2026-12-19.md` | not in 23cc743 (added in `9c0ca7b`) | `36a3d12661048bd4d376878bd1aaba285175141e15eda94c0f514f82484e89ea` before the m171 wording edit | n/a |

Runtime read at 2026-12-19 09:14:14 PST: `node -v` printed `v24.22.1`,
`npx tsx --version` printed `tsx v4.23.15`.

Scratch copy setup, read at 09:04:39 PST:

```
mkdir -p .m171-scratch/spec
git archive 23cc743 | tar -x -C .m171-scratch/spec
ln -s "$PWD/node_modules" .m171-scratch/spec/node_modules
cd .m171-scratch/spec
git init -q && git add -A && git commit -qm scratch-23cc743
```

The scratch repo had 651 tracked files. `git init` was only so the rule-gate
test's `git ls-files` could scan the scratch tree of 23cc743; the real checkout
was not changed.

## 2. Link-secret leak attempts by a second method

Probe: `.m171-scratch/spec/.m171/probe.ts`, independent of the m166 tests. It
calls `readWatchSnapshot`, `redactText`, `redactValue`, `sendNtfy`,
`createSupabaseMemory`, `BrainEngine`, `redactCliOutput`, `runDeployCheck`,
`renderStatusHtml` and `summarize` directly, with fake fetch and fake storage.
Command run at 2026-12-19 09:11:48 to 09:11:49 PST:
`NODE_NO_WARNINGS=1 node --import tsx .m171/probe.ts`. Exit 0, stderr 0 bytes.
It printed 26 attempt records, all scanned for the four fake tokens and for
`https://`, `?token=`, `?apikey=` and `?key=`.

Fake input values (all sentinels, not real secrets): `ETH_RPC_URL` host
`rpc.example` with token `rpc-m171-a1b2c` (14 chars) in the path and `apikey`
query; `WATCH_SOURCE_URL` host `watch.example` path `/read` with query pair
`token` = `watch-m171-a1b2` (15 chars); `NTFY_URL` host `ntfy.example` with path
`ntfy-m171-a1b2c` (15 chars); `SUPABASE_URL` host `supabase.example` path
`/rest` with query pair `key` = `supa-m171-a1b2c` (15 chars). `NTFY_TOPIC` was
`m171-synthetic-topic`; the other named Worker secrets were fake strings too.

An earlier probe run at 09:07:09 to 09:07:10 PST (exit 0, stderr 0 bytes)
marked the ntfy records as LEAKED because the scan included the outbound
destination URL. The corrected probe scans alert content (title and body) only
and records the destination URL separately; the final run is the one below.

### 2.1 Error text

| ID | Attempt | Exact output | Verdict |
| --- | --- | --- | --- |
| E1 | RPC JSON-RPC error echoes bare `ETH_RPC_URL` token | `{"ok":false,"error":"FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key ***: project *** is not authorized","source":"aave_v3_mainnet:rpc.example","readAt":"2026-12-19T17:10:00.000Z"}` | BLOCKED |
| E2 | Watch fetch throws bare `WATCH_SOURCE_URL` token and full URL | `{"ok":false,"error":"FAILED: watch down *** at watch.example","source":"watch_url:watch.example"}` | BLOCKED |
| E3 | Watch snapshot body `source` and account `source` carry bare watch token | `{"source":"relay:***","data":{"source":"relay:***","readAt":"2026-12-19T17:10:00.000Z","accounts":[{"address":"0x00000000000000000000000000000000000000a1","health":1.03,"source":"acct:***","readAt":"2026-12-19T17:10:00.000Z","debtUsd":500}],"keeperFunded":null,"watching":null}}` | BLOCKED |
| E4 | `redactText` with all four bare link tokens | `rpc *** watch *** ntfy *** supabase ***` | BLOCKED |
| E5 | `redactText` with all four full link URLs | `rpc rpc.example watch watch.example ntfy ntfy.example supabase supabase.example` | BLOCKED |
| E6 | `sendNtfy` HTTP 503 body echoes bare tokens and URLs | `{"ok":false,"status":"FAILED","url":"ntfy.example","message":"FAILED: ntfy returned HTTP 503 down *** *** at ntfy.example and watch.example"}` | BLOCKED |
| E7 | Supabase write error body echoes bare tokens and watch URL | `{"ok":false,"status":"FAILED","dedupeKey":"lesson:9e8298c9b37d67ed16dacda8e242bdaf63bbd7f96017ca7f2a36a813efc9ac2a","error":"FAILED: Supabase brain_memory write returned HTTP 500 write refused *** *** *** *** watch.example"}` | BLOCKED |
| E8 | Supabase read error body echoes bare Supabase token and URL | `{"ok":false,"status":"FAILED","error":"FAILED: Supabase queue_rows read returned HTTP 500 read refused *** supabase.example"}` | BLOCKED |
| E9 | Failed watch tick error in tick result, `/api/status` JSON and status HTML | tick failures `["FAILED: watch down *** at watch.example"]`; sources `watch_url:watch.example`; 0 token or URL markers in the JSON and HTML scans | BLOCKED |
| E10 | RPC bare-key tick error in tick result, stored state and memory | tick failures `["FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key ***: project *** is not authorized"]`; source `aave_v3_mainnet:rpc.example`; 0 markers in state and memory | BLOCKED |

### 2.2 Logs

| ID | Attempt | Exact output | Verdict |
| --- | --- | --- | --- |
| L1 | `redactCliOutput` with bare tokens and all four URLs | `fatal: auth failed for relay:*** and rpc key *** and ntfy *** and db *** at rpc.example watch.example ntfy.example supabase.example` | BLOCKED |
| L2 | `redactValue` on a report object with bare tokens | `{"ok":false,"message":"fatal: auth failed for relay:*** and rpc key *** and ntfy *** and db *** at rpc.example watch.example ntfy.example supabase.example","nested":{"detail":"token *** *** *** ***"}}` | BLOCKED |
| L3 | Self-heal CLI spawned with a synthetic credentialed `--repo` URL | status `2`; stdout empty; stderr `REFUSED: --repo URL must not contain credentials; use a git credential helper or an SSH agent.\n` | BLOCKED |
| L4 | Deploy-check CLI with synthetic values and a watch link built from parts | status `0`; stderr empty; stdout `DEPLOY CHECK OK: CLOUDFLARE_TOKEN, GEMINI_API_KEY, BRAIN_TOKEN, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY and watch source are set. No value was printed.\n` | BLOCKED |
| L5 | `runDeployCheck` lines | `["DEPLOY CHECK OK: CLOUDFLARE_TOKEN, GEMINI_API_KEY, BRAIN_TOKEN, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY and watch source are set. No value was printed."]` | BLOCKED |

### 2.3 Database row

All Supabase calls used a fake fetch. No real database row was written.

| ID | Attempt | Exact output | Verdict |
| --- | --- | --- | --- |
| D1 | Failed watch tick stored state and local memory | state error `FAILED: watch down *** at watch.example`; local lesson payload `{"type":"watch_read_failed","error":"FAILED: watch down *** at watch.example","source":"watch_url:watch.example","readAt":"2026-12-19T17:10:00.000Z"}` | BLOCKED |
| D2 | Failed watch tick Supabase POST body (1 POST) | `{"dedupe_key":"lesson:8f9358b8ac1880ded43eec8cf45c54e1d39fae35ee6ac8c938dbe7f6509c03ed","kind":"lesson","payload":{"type":"watch_read_failed","error":"FAILED: watch down *** at watch.example","source":"watch_url:watch.example","readAt":"2026-12-19T17:10:00.000Z"}}` | BLOCKED |
| D3 | `remember()` with all four bare tokens and watch URL in the payload | result `{"ok":true,"status":"shared memory ok","message":"stored"}`; local payload note `rpc *** watch *** ntfy *** db ***` and link `watch.example`; Supabase POST body carried the same masked payload (1 POST) | BLOCKED |
| D4 | Direct `createSupabaseMemory().write()` with all four bare tokens and RPC URL | result `{"ok":true,"status":"ok","dedupeKey":"lesson:62f0494f551b7eb2224e91d3f2a71889c5e7b0b666e1054e652bc4d35e05e643"}`; POST body payload `{"text":"rpc *** watch *** ntfy *** db ***","url":"rpc.example"}` (1 POST) | BLOCKED |
| D5 | Failed RPC tick Supabase POST body (1 POST) | `{"dedupe_key":"lesson:ccb37adfb6e0a9f6cc1e9e2e6412d53b72c1762314667821214a01771ee56b90","kind":"lesson","payload":{"type":"watch_read_failed","error":"FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key ***: project *** is not authorized","source":"aave_v3_mainnet:rpc.example","readAt":"2026-12-19T17:10:00.000Z"}}` | BLOCKED |

### 2.4 ntfy alert

The fake fetch received 1 alert per tick and 1 direct send. The outbound
destination URL in the fake fetch was
`https://ntfy.example/ntfy-m171-a1b2c/m171-synthetic-topic`, which is the
configured `NTFY_URL` destination path plus the topic. That URL is where the
client must send the request and is not alert content; the returned public URL
in E6 was `ntfy.example` and the alert title and body below had 0 token or URL
markers.

| ID | Attempt | Exact output | Verdict |
| --- | --- | --- | --- |
| N1 | Direct `sendNtfy` with all four bare tokens in title and message | title `alert *** ***`; body `body *** *** *** *** at watch.example`; returned public URL `ntfy.example`; error result in E6 | BLOCKED |
| N2 | Failed watch tick alert | title `Honeycomb Brain: watch read FAILED`; body `FAILED: watch down *** at watch.example\nSource: watch_url:watch.example\nRead at: 2026-12-19T17:10:00.000Z` | BLOCKED |
| N3 | Failed RPC tick alert | title `Honeycomb Brain: watch read FAILED`; body `FAILED: eth_call failed for 0x00000000000000000000000000000000000000a1: invalid api key ***: project *** is not authorized\nSource: aave_v3_mainnet:rpc.example\nRead at: 2026-12-19T17:10:00.000Z` | BLOCKED |

Result: 26 of 26 probe attempts BLOCKED, 0 leaked.

## 3. Deploy script watch-link check

Source scan read at 2026-12-19 09:14:14 PST in the 23cc743 scratch copy:

- `grep -cE "writeFile|appendFile|createWriteStream|writeSync|fs\."` printed
  `0` for `cloud-brain/scripts/deploy.ts`, `cloud-brain/scripts/deploy-check.ts`
  and `cloud-brain/src/deploy-check.ts`.
- `cloud-brain/src/*.ts` has `0` files with `console.` calls.
- `cloud-brain/scripts/deploy-check.ts` prints only the fixed refusal names or
  the fixed OK line; the probe run L4/L5 had 0 leaks.
- `cloud-brain/scripts/deploy.ts` has only two output calls:
  line 29 `console.log(redactSecrets(text, secretValues()));` and line 33
  `for (const line of lines) console.error(redactSecrets(line, secretValues()));`.
  `secretValues()` at lines 19 to 27 includes `CLOUDFLARE_TOKEN`,
  `CLOUDFLARE_API_TOKEN`, the four `REQUIRED_WORKER_SECRETS` values and
  `OPENROUTER_API_KEY`; it does not include `WATCH_SOURCE_URL`,
  `WATCH_ACCOUNTS`, `ETH_RPC_URL`, `NTFY_URL` or `SUPABASE_URL`.

`deploy.ts` was exercised in the scratch copy with a fake fetch (preload
`.m171/fake-fetch.mjs`, no network) and a fake `npx` on `PATH` that returned
fixed wrangler output and captured the stdin secret upload as key names only.
All three runs used the same synthetic env values as section 2 and a synthetic
watch link built from parts (scheme `https:`, host `watch.example.test:8443`,
path `/path`, query pair `token` = `watch-m171-a1b2`). Run times: normal
09:08:27 PST, deploy echo 09:08:28 PST, bulk failure echo 09:08:28 PST.

| Run | Exit | Exact result and leak scan | Verdict |
| --- | --- | --- | --- |
| Normal fake deploy | 0 | stdout below; stderr empty; scan of stdout+stderr found only `https://` in the Worker URL `https://honeycomb-cloud-brain.chronos707.workers.dev`, no watch token, watch host, `?token=`, RPC, ntfy or Supabase token; no new files appeared in the scratch tree; fake wrangler stdin key record `{"keys":["BRAIN_TOKEN","GEMINI_API_KEY","GITHUB_TOKEN","SUPABASE_SERVICE_ROLE_KEY","WATCH_SOURCE_URL"],"tokenQuery":true}` | BLOCKED for printed and file watch link; watch link went to wrangler on stdin as the required secret upload |
| Fake wrangler deploy stdout echoes the watch link | 0 | stdout below; the synthetic watch link printed verbatim in deploy output | LEAKED |
| Fake wrangler secret bulk failure stderr echoes the watch link | 1 | stderr below; the synthetic watch link printed verbatim in deploy error output | LEAKED |

Normal fake deploy stdout (09:08:27 PST):

```
Secrets uploaded (names only): BRAIN_TOKEN, GEMINI_API_KEY, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY, WATCH_SOURCE_URL
Uploaded honeycomb-cloud-brain
Deployed honeycomb-cloud-brain triggers
  https://honeycomb-cloud-brain.chronos707.workers.dev
Deployed honeycomb-cloud-brain. URL: https://honeycomb-cloud-brain.chronos707.workers.dev. Status page check: HTTP 200.
Secret names verified on Worker: BRAIN_TOKEN, GEMINI_API_KEY, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY; watch source is set.
Deploy OK. No key was printed.
```

Deploy stdout echo run, stdout (09:08:28 PST, LEAKED):

```
Secrets uploaded (names only): BRAIN_TOKEN, GEMINI_API_KEY, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY, WATCH_SOURCE_URL
deployed echo https://watch.example.test:8443/path?token=watch-m171-a1b2
  https://honeycomb-cloud-brain.chronos707.workers.dev
Deployed honeycomb-cloud-brain. URL: https://honeycomb-cloud-brain.chronos707.workers.dev. Status page check: HTTP 200.
Secret names verified on Worker: BRAIN_TOKEN, GEMINI_API_KEY, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY; watch source is set.
Deploy OK. No key was printed.
```

Bulk upload failure echo run, stderr (09:08:28 PST, LEAKED):

```
REFUSED: uploading Worker secrets failed (exit 1).
failed upload echo https://watch.example.test:8443/path?token=watch-m171-a1b2
```

Finding: the m166 fix does not change `cloud-brain/scripts/deploy.ts`. Its
`redactSecrets` call receives a list without the link env values, so an
upstream wrangler or Cloudflare error that echoes the watch link is printed
in full. In the normal path the script prints no watch link and writes no file.
A real wrangler run was not made; the echo runs above are synthetic.

## 4. Red/green proof of each new m166 test

Command: `cd .m171-scratch/spec && node .m171/redgreen.mjs`, run
2026-12-19 09:09:53 to 09:10:05 PST, exit 0, stderr empty. For each case the
harness changed one guard in the 23cc743 scratch copy, ran the covering test
file with `node --import tsx --test <file>`, saved the output, restored the
original file from memory, compared sha256 and reran the test file green.

| ID | New test file and name | Guard broken in scratch | Red exit and counts | Failing test and first assertion | Restored sha256 (before = after) | Green exit and counts |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | `cloud-brain/test/06-self-heal.test.ts`: `self-heal CLI redacts bare tokens from link env values and turns their URLs host only` | `cloud-brain/scripts/self-heal.ts`: `redactCliOutput` drops `...linkSecrets(env)` | exit 1; tests 8, pass 7, fail 1 | that test; `AssertionError [ERR_ASSERTION]: CLI output leaked watch-link-sentinel-6b2d9f4a` | `7b3dc3389859` = `7b3dc3389859` | exit 0; tests 8, pass 8, fail 0 |
| T2 | `cloud-brain/test/07-watch-alerts-tick.test.ts`: `bare token from ETH_RPC_URL in an RPC error is redacted from the error, tick, ntfy, state, status and memory` | `cloud-brain/src/redact.ts`: `baseSecrets` returns `secretValues(env)` only | exit 1; tests 10, pass 8, fail 2 | that test; `AssertionError [ERR_ASSERTION]: bare RPC error leaked the key`; also the four-link test failed with `bare link secret leaked rpc-link-sentinel-3f7c1a9e` | `aece27639d5e` = `aece27639d5e` | exit 0; tests 10, pass 10, fail 0 |
| T3 | `cloud-brain/test/07-watch-alerts-tick.test.ts`: `link secrets from ETH_RPC_URL, WATCH_SOURCE_URL, NTFY_URL and SUPABASE_URL are masked and links keep host only` | `cloud-brain/src/redact.ts`: `LINK_SECRET_ENV_NAMES` drops `NTFY_URL` | exit 1; tests 10, pass 9, fail 1 | that test; `AssertionError [ERR_ASSERTION]: bare link secret leaked ntfy-link-sentinel-8c1d2e3f` | `aece27639d5e` = `aece27639d5e` | exit 0; tests 10, pass 10, fail 0 |
| T4 | `cloud-brain/test/09-deploy-script.test.ts`: `watch link is built from parts, has a token query and never prints in deploy check output` | `cloud-brain/scripts/deploy-check.ts`: OK line appends `${env.WATCH_SOURCE_URL ?? ''}` | exit 1; tests 13, pass 10, fail 3 | that test plus the all-names-pass and CLI-exit-0 tests; `AssertionError [ERR_ASSERTION]: deploy check output must never contain an env value` | `9c9d2d2cbce1` = `9c9d2d2cbce1` | exit 0; tests 13, pass 13, fail 0 |
| T5 | `tests/rule-gate.test.ts`: `R1: a literal keyed endpoint URL is refused, a link built from parts passes` | `tests/rule-gate.test.ts`: R1 keyed-endpoint regex drops `token` | exit 1; tests 6, pass 5, fail 1 | that test; `AssertionError [ERR_ASSERTION]: a literal keyed endpoint URL must be refused by R1` | `8d11c86d1b90` = `8d11c86d1b90` | exit 0; tests 6, pass 6, fail 0 |

All 5 new tests went red when their guard was broken and green after restore;
all 5 restored files matched the 23cc743 sha256.

## 5. m165 doc keyed URL and rule-gate

`docs/audit/m165-deploy-check-verify-2026-12-19.md` was added in `9c0ca7b` and
its line 103 held a literal keyed endpoint URL. Current main `3ca2ef5` (m172,
commit time `2026-12-19T16:38:04+00:00`, 2026-12-19 08:38:04 PST) had already
split that URL before this audit. On the rebased tree the R1 regex read at
2026-12-19 09:11 PST returned `NO MATCH` on the m165 file. This audit cleaned
the code-span wording on line 103 to: `CLI with synthetic WATCH_SOURCE_URL with
host and path https://watch.example.test:8443/path and query pair token =
watch-secret-1234: exit 0`. The file contains no literal keyed endpoint URL
now, and the R1 regex was not weakened. The focused rule-gate test and docs
checks are recorded below.

## 6. Checks on the final tree

Run at 2026-12-19 09:16:24 to 09:16:26 PST after this report, the `docs/INDEX.md`
row and the m165 wording edit. Logs were `/tmp/m171-rule-gate.log`,
`/tmp/m171-check-docs.log` and `/tmp/m171-check-commands.log`.

| Command | Exit | Real output summary |
| --- | --- | --- |
| `node --import tsx --test tests/rule-gate.test.ts` | 0 | `tests 7`, `pass 7`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 1263.406592` |
| `npm run check:docs` | 0 | `docs OK: 70 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree` |
| `npm run check:commands` | 0 | `phone commands OK: 133 command block(s) in 102 document(s); every line is single-line with no heredoc or !` |
| R1 keyed-endpoint regex scan on the m171 and m165 docs | script exit 0 | `docs/audit/m171-cloud-brain-secret-leak-verify-2026-12-19.md NO MATCH`; `docs/audit/m165-deploy-check-verify-2026-12-19.md NO MATCH` |

sha256 of `docs/audit/m165-deploy-check-verify-2026-12-19.md` after the m171
wording edit: `d49b08268ee687347cb108c97261f495c0f4e0641535dca2d4de7161c299e9c7`
(read at 09:16:26 PST). The full `npm run verify` was not run for this docs-only
change; the focused rule-gate test and both doc checks cover the edited files.

## Summary

- Second-method probes at 23cc743: 26 of 26 link-secret leak attempts BLOCKED
  (error text, logs, database row, ntfy alert) with exact outputs above, fake
  fetch and fake storage only.
- Deploy script: `deploy-check.ts` prints names only and no watch link.
  `cloud-brain/scripts/deploy.ts` prints no watch link and writes no file in a
  normal fake deploy, but it printed the synthetic watch link verbatim when the
  fake wrangler echoed it in deploy stdout or in a failed bulk upload stderr.
  That is a residual gap in the m166 fix; `deploy.ts` was not changed by m166.
- All 5 new m166 tests failed red when their guard was broken and passed green
  after the restored sha256 matched.
- The m165 keyed URL was already split on current main by m172; m171 cleaned
  its wording and confirmed rule-gate passes.
- No real secret, live network call, deploy, transaction or database write.
