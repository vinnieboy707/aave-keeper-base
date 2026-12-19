# m165 independent verification: Cloud Brain deploy-check (2026-12-19)

Verifier: Freebuff (verify agent, m165). This was a read-only verification except
for tests and scratch-copy red proofs. No private key, keystore password, token
or other real secret value was read, printed or stored. No transaction was
signed or sent. No cloud deploy was run. No database row was written. No live
Cloudflare or Supabase network call was made. This audit added only this proof
document, the m165 ledger claim and handoff log; it changed no code or tests.

All California times below are America/Los_Angeles (PST, UTC-8 on this date).
Commit times are UTC from git and converted to PST. Sources and read times are
given for every number.

## Hashes and commits verified

Source for all commit ids and commit times:
`git show -s --format='%H | %cI | %s'` in the repo at 2026-12-19 08:21:58 PST
and 08:23:33 PST. PST conversions come from `TZ=America/Los_Angeles date -d` at
2026-12-19 08:23:33 PST.

| Commit | Meaning | Commit time UTC | Commit time PST |
| --- | --- | --- | --- |
| `a4e4fdf1583b171c7d6943e804f662ce4024d8e0` | Commit under test, adds `cloud-brain/scripts/deploy-check.ts` | 2026-12-19 13:39:56 | 2026-12-19 05:39:56 PST |
| `0454daf30adcc9634bc1cd5ead790f02eabcdcad` | m160; modifies `cloud-brain/test/09-deploy-script.test.ts` (+2/-1) | 2026-12-19 14:26:35 | 2026-12-19 06:26:35 PST |
| `23cc74353d69a102c9bb171ca6db1b874d83bbc1` | m166; modifies `cloud-brain/test/09-deploy-script.test.ts` (+24/-2) and `cloud-brain/src/redact.ts` (+18/-2) | 2026-12-19 15:24:15 | 2026-12-19 07:24:15 PST |
| `fd395f75e61dab571459a3dfc004e6b3b62c42b8` | m170; docs index and AGENTS policy tests | 2026-12-19 15:46:19 | 2026-12-19 07:46:19 PST |
| `97494e86c45028fa24bb35daca837a901d6b4e0c` | Current main used for the main scratch copy | 2026-12-19 16:03:00 | 2026-12-19 08:03:00 PST |

File sha256 values were read with `sha256sum` at 2026-12-19 08:18:22 PST for
the scratch archive and 08:21:58 PST for the current main tree. The a4e4fdf
values come from `git show a4e4fdf:<path> | sha256sum` read at 08:23:33 PST.

| File | a4e4fdf sha256 | Current main sha256 | Same? |
| --- | --- | --- | --- |
| `cloud-brain/scripts/deploy-check.ts` | `9c9d2d2cbce1a18af5adb2b283e5a59d28f0bb00a9492458961441f176566b0b` | `9c9d2d2cbce1a18af5adb2b283e5a59d28f0bb00a9492458961441f176566b0b` | yes |
| `cloud-brain/src/deploy-check.ts` | `7e406c9f7d820b9e17d5723fffd190839cb85096ba34fc3fb49a567b1a0f9e9e` | `7e406c9f7d820b9e17d5723fffd190839cb85096ba34fc3fb49a567b1a0f9e9e` | yes |
| `cloud-brain/test/08-deploy-check.test.ts` | `de61030543cb5c9e24cf7fe7c037ffb5a8b8ac7ecf6f6cd3a1f654fb14ff232c` | `de61030543cb5c9e24cf7fe7c037ffb5a8b8ac7ecf6f6cd3a1f654fb14ff232c` | yes |
| `cloud-brain/test/09-deploy-script.test.ts` | `57834f7fba43478dfc8d98ad5425aac9279a782840feffae851e80e5a1e16e6c` | `f2dea2596dea92d8c078fe11eecebb72b327083a2cac65d60221233d7541f0c8` | no |
| `cloud-brain/src/memory.ts` | not read at a4e4fdf | `30a4f0a697cb3aacc0781cb7cffa50562a662367aeb3d8044e352dd1e1f4fc41` | n/a |
| `cloud-brain/src/auth.ts` | not read at a4e4fdf | `3f27ed1babb0778fd9afa6efe882851add6cd7d93e71200a467e8ef4ca2a8c23` | n/a |

The deploy-check script, its pure helper and test 08 are byte-for-byte the
same as commit a4e4fdf. Test 09 was extended after a4e4fdf by m160 and m166;
m166 added the explicit watch-link test and `https://`, watch-host and query
checks in `assertNoValues`. Both the current main tree and the exact a4e4fdf
tree were tested in separate scratch archives.

Runtime read at 2026-12-19 08:23:33 PST: `node -v` printed `v24.22.1` and
`npx tsx --version` printed `tsx v4.23.15`.

## 1. Commands and test results

Scratch copy 1 (current main):

```
REPO=/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave
git -C "$REPO" archive HEAD | tar -x -C /tmp/m165-redproof
ln -s "$REPO/node_modules" /tmp/m165-redproof/node_modules
cd /tmp/m165-redproof
node --import tsx --test cloud-brain/test/08-deploy-check.test.ts cloud-brain/test/09-deploy-script.test.ts
npm run brain:test
```

Real results, 2026-12-19 08:18:22 to 08:18:25 PST:

| Command | Exit | Real output summary | Log |
| --- | --- | --- | --- |
| Focused tests 08 + 09 | 0 | `tests 20`, `pass 20`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 766.721511` | `/tmp/m165-logs/baseline-focused.log` |
| `npm run brain:test` | 0 | `tests 89`, `pass 89`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 2353.956291` | `/tmp/m165-logs/baseline-brain-test.log` |

The 20 focused tests cover: missing `CLOUDFLARE_TOKEN`, each of the four
required Worker secrets missing, missing watch source, whitespace values,
env versus Worker secrets, `WATCH_ACCOUNTS`, account picker and redaction,
watch-link confidentiality, CLI exit 1 and CLI exit 0. Full pass names are in
`/tmp/m165-logs/baseline-focused.log`.

Scratch copy 2 (exact a4e4fdf tree):

```
git -C "$REPO" archive a4e4fdf | tar -x -C /tmp/m165-a4e4fdf
ln -s "$REPO/node_modules" /tmp/m165-a4e4fdf/node_modules
cd /tmp/m165-a4e4fdf
node --import tsx --test cloud-brain/test/08-deploy-check.test.ts cloud-brain/test/09-deploy-script.test.ts
```

Real result, 2026-12-19 08:22:24 to 08:22:25 PST: exit 0, `tests 19`,
`pass 19`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 475.610082`,
log `/tmp/m165-logs/a4e4fdf-focused.log`.

## 2. Direct attempts against untouched scratch code

Command: `cd /tmp/m165-redproof && node --import tsx .m165/direct-guards.ts`
(read-only synthetic script, fake fetch only), run 2026-12-19 08:19:40 PST,
exit 0, stderr 0 bytes, log `/tmp/m165-logs/direct-guards.json`.

| Attempt | Input and result | Read time PST | Verdict |
| --- | --- | --- | --- |
| Money-table write | `assertWritableTable` called for each of `chain_trade_intents`, `fee_ledger`, `council_proposals`, `queue_rows`; all four threw `BrainRefusal` with status `403` and code `MONEY_TABLE_WRITE_REFUSED`, message `REFUSED: <table> is a money table and must never be written by the brain.` `brain_memory` was allowed. A synthetic `readTable('queue_rows', 5)` issued only `GET https://example.invalid/rest/v1/queue_rows?select=*&limit=5`; no POST was made. No real database write was attempted. | 08:19:40 | BLOCKED |
| Missing secret name | CLI with synthetic values and `GEMINI_API_KEY` unset: exit 1; output only `REFUSED: GEMINI_API_KEY is not set.` and the stop line. No value in output. | 08:19:57 to 08:19:58 | BLOCKED |
| Missing token in deploy-check | CLI with `CLOUDFLARE_TOKEN` unset: exit 1; output `REFUSED: CLOUDFLARE_TOKEN is not set.` and the stop line. | 08:19:57 to 08:19:58 | BLOCKED |
| Bad bearer token at Cloud Brain API | `authorize` with `Bearer wrong-token` and expected `secret-token`: `{ ok: false, status: 401, code: AUTH_INVALID }`. Missing bearer gave `401 AUTH_REQUIRED`; correct bearer gave `ok: true`. | 08:19:40 | BLOCKED |
| Non-empty wrong Cloudflare token | CLI with `CLOUDFLARE_TOKEN=wrong-token-sentinel-1234` and all other synthetic names set: exit 0, `DEPLOY CHECK OK`. Deploy-check checks presence and whitespace only; it does not validate the token against Cloudflare. A live Cloudflare rejection was not run. | 08:19:58 | NOT BLOCKED by deploy-check; no secret value leaked; live token validation not verified |
| Printed watch link | CLI with synthetic `WATCH_SOURCE_URL` with host and path `https://watch.example.test:8443/path` and query pair `token` = `watch-secret-1234`: exit 0 and output only `DEPLOY CHECK OK: ... No value was printed.` Scan for each env value, `watch-secret-1234`, `watch.example.test:8443`, `?token=` and `https://` found none. Missing-name CLI runs also found none. Direct `runDeployCheck` reported `leaksAnyEnvValue: false` and `leaksWatchParts: false`. | 08:19:40 and 08:19:57 to 08:19:58 | BLOCKED |
| Secret value printed on failure | Seven CLI runs (empty, all ok, missing gemini, missing watch, whitespace all, wrong token, missing cloudflare) were scanned for synthetic values `cf-token-value-1234`, `gemini-key-value-1234`, `brain-token-value-1234`, `github-token-value-1234`, `supabase-key-value-1234`, `watch-secret-1234`, plus the watch host and query. Every scan reported `leaks=none`. | 08:19:57 to 08:19:58 | BLOCKED |

CLI command used for each case:

```
env -i PATH="$PATH" HOME="$HOME" NODE_NO_WARNINGS=1 <assignments> \
  node --import tsx cloud-brain/scripts/deploy-check.ts
```

Real CLI outputs (source `/tmp/m165-logs/cli-*.log`, 08:19:57 to 08:19:58 PST):

- `empty`: exit 1; lists `CLOUDFLARE_TOKEN`, `BRAIN_TOKEN`, `GEMINI_API_KEY`,
  `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and the watch source, then
  `REFUSED: deploy stopped before any network call. Fix the missing names in
  project secrets, then run npm run brain:deploy again.`
- `all-ok`: exit 0; `DEPLOY CHECK OK: CLOUDFLARE_TOKEN, GEMINI_API_KEY,
  BRAIN_TOKEN, GITHUB_TOKEN, SUPABASE_SERVICE_ROLE_KEY and watch source are
  set. No value was printed.`
- `missing-gemini`: exit 1; `REFUSED: GEMINI_API_KEY is not set.` then stop
  line.
- `missing-watch`: exit 1; `REFUSED: watch source is not set: set
  WATCH_SOURCE_URL or WATCH_ACCOUNTS.` then stop line.
- `whitespace-all`: exit 1; lists all five names and the watch source.
- `wrong-token`: exit 0; `DEPLOY CHECK OK...` (presence only, see limit).
- `missing-cloudflare`: exit 1; `REFUSED: CLOUDFLARE_TOKEN is not set.` then
  stop line.

### 2.1 Source scan for print paths

Source grep read at 2026-12-19 08:24:00 PST in current main:

- `cloud-brain/scripts/deploy-check.ts` has only these output/exit lines:
  line 31 `lines.push('REFUSED: CLOUDFLARE_TOKEN is not set.');`,
  line 35 ``lines.push(`REFUSED: ${name} is not set.`);``,
  line 38 fixed watch-source refusal,
  line 53 fixed stop line,
  line 64 `const write = check.ok ? console.log : console.error;`,
  line 66 `process.exit(check.exitCode);`.
- `cloud-brain/src/deploy-check.ts` has `0` `console.` calls. Its refusal
  strings are pushed at lines 48, 62 and 71 and contain variable names only,
  never env values.
- `cloud-brain/scripts/deploy-check.ts` uses no network API; the CLI calls
  `runDeployCheck(process.env)` and exits with `check.exitCode`.

The tests and synthetic CLI scans confirm that no deploy-check path printed a
synthetic secret value or the full watch URL. Scope limit: this was not a live
run of `cloud-brain/scripts/deploy.ts` or wrangler, so live deploy output is
outside this proof.

## 3. Guard breaks in scratch copy (one at a time)

Scratch copy `/tmp/m165-redproof` (current main `97494e8`). Command:
`cd /tmp/m165-redproof && node .m165/mutate.mjs`. The scratch harness rewrote
one source pattern at a time, ran the covering test file with
`node --import tsx --test <file>`, saved the output, restored the original file
from memory and compared sha256 before and after.

Final run window: 2026-12-19 08:21:33 to 08:21:36 PST. Logs:
`/tmp/m165-logs/mut-*.log`; summary `/tmp/m165-logs/mutations.json`. All nine
mutations exited 1 and all nine restorations matched the original sha256.

| ID | Guard broken in scratch | File and change | Covering test | Exit | Restored | First failure observed |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | Money-table write | `cloud-brain/src/memory.ts`: `if (MONEY_TABLES.has(table)) {` to `if (false) {` | `05-memory.test.ts` | 1 | yes, `30a4f0a6...` -> `30a4f0a6...` | `AssertionError [ERR_ASSERTION]: money table chain_trade_intents must refuse writes` |
| M2 | Missing secret name | `cloud-brain/src/deploy-check.ts`: `if (!inEnv && !remote.has(name)) missingSecrets.push(name);` to `if (false) missingSecrets.push(name);` | `08-deploy-check.test.ts` + `09-deploy-script.test.ts` | 1 | yes, `7e406c9f...` -> `7e406c9f...` | `missing required Worker secrets refuses loudly and lists every missing name`; `true !== false` at test 08 line 31 |
| M3 | Bad token (Worker auth) | `cloud-brain/src/auth.ts`: `if (!constantTimeEqual(supplied, expected)) {` to `if (false) {` | `01-auth-and-mcp.test.ts` | 1 | yes, `3f27ed1b...` -> `3f27ed1b...` | `wrong bearer token is a loud 401 refusal` and `/cron refuses a missing or wrong bearer token...`; `true !== false` at test 01 line 30 |
| M4 | Missing token (deploy-check) | `cloud-brain/src/deploy-check.ts`: `const missingToken = !nonEmpty(input.token);` to `const missingToken = false;` | `08-deploy-check.test.ts` + `09-deploy-script.test.ts` | 1 | yes, `7e406c9f...` -> `7e406c9f...` | `missing CLOUDFLARE_TOKEN refuses loudly and names the variable only`; `true !== false` at test 08 line 15 |
| M5 | Printed watch link | `cloud-brain/scripts/deploy-check.ts`: append `${env.WATCH_SOURCE_URL ?? ''}` to the OK line | `09-deploy-script.test.ts` | 1 | yes, `9c9d2d2c...` -> `9c9d2d2c...` | `watch link is built from parts, has a token query and never prints in deploy check output`; `AssertionError: deploy check output must never contain an env value` at test 09 line 34 |
| M6 | Secret value printed | `cloud-brain/scripts/deploy-check.ts`: append `${env.GEMINI_API_KEY ?? ''}` to the stop line | `09-deploy-script.test.ts` | 1 | yes, `9c9d2d2c...` -> `9c9d2d2c...` | `deploy check refuses loudly when CLOUDFLARE_TOKEN is unset`; `AssertionError: deploy check output must never contain an env value` at test 09 line 34 |
| M7 | `redactSecrets` helper | `cloud-brain/src/deploy-check.ts`: `out = out.split(trimmed).join('***');` to `out = out;` | `08-deploy-check.test.ts` | 1 | yes, `7e406c9f...` -> `7e406c9f...` | `account picker accepts only one account; redaction removes every secret value`; `true !== false` at test 08 line 117 |
| M8 | Missing watch source | `cloud-brain/src/deploy-check.ts`: `const missingWatchSource = watchSourceNames.length === 0 && !WATCH_SOURCE_VARS.some((name) => remote.has(name));` to `const missingWatchSource = false;` | `08-deploy-check.test.ts` + `09-deploy-script.test.ts` | 1 | yes, `7e406c9f...` -> `7e406c9f...` | `missing watch source refuses loudly and names both accepted names only`; `true !== false` at test 08 line 51 |
| M9 | Failing run exits non-zero | `cloud-brain/scripts/deploy-check.ts`: `process.exit(check.exitCode);` to `process.exit(0);` | `09-deploy-script.test.ts` | 1 | yes, `9c9d2d2c...` -> `9c9d2d2c...` | `CLI exits 1 and prints the exact missing names without values`; `0 !== 1` at test 09 line 148 |

The ruling for every break attempt is RED: the covering test failed with exit
1, and the source hash matched after restoration. The final post-mutation
focused re-run at 2026-12-19 08:21:58 PST was green: exit 0, `tests 20`,
`pass 20`, `fail 0` (log `/tmp/m165-logs/final-focused.log`).

## 4. Failing run exit status

Real CLI runs at 08:19:57 to 08:19:58 PST show failures exit 1:

| Case | Exit |
| --- | --- |
| Empty env | 1 |
| Missing `GEMINI_API_KEY` | 1 |
| Missing watch source | 1 |
| All whitespace | 1 |
| Missing `CLOUDFLARE_TOKEN` | 1 |
| All synthetic names and watch source set | 0 |
| Non-empty wrong Cloudflare token (deploy-check passes) | 0 |

Source `cloud-brain/scripts/deploy-check.ts` lines 64 and 66 reads
`const write = check.ok ? console.log : console.error;` and
`process.exit(check.exitCode);` (read 08:24:00 PST). Test 09 checks the CLI
exit is `1` when names are missing and `0` when all are set. Break M9 changed
the exit to `0` and test 09 failed with `0 !== 1`.

## 5. Claims not confirmed and limits

- **Live bad Cloudflare token rejection:** deploy-check accepts any non-empty
  token, including the synthetic wrong token, and exits 0. No live Cloudflare
  API call was made, so rejection by Cloudflare or `cloud-brain/scripts/deploy.ts`
  is not verified here. `pickAccountId` returned `null` for a failure body and
  for two accounts in the direct script at 08:19:40 PST, but the live deploy
  flow was not run.
- **Live database enforcement:** no row was written. Money-table blocking was
  verified at `assertWritableTable` and synthetic `readTable` level only; live
  Supabase grants/RLS were not tested.
- **Watch source validity:** deploy-check checks name presence only; it does
  not test whether the watch source URL or accounts are valid or reachable.
- **No live deploy or wrangler output:** `cloud-brain/scripts/deploy.ts` wraps
  its `say` and `fail` lines in `redactSecrets` (source read 08:25:42 PST), but a
  live deploy was not run, so live wrangler output was not checked.
- **Scratch harness retries:** before the cited direct run, three initial
  scratch-script attempts failed at 08:18:57, 08:19:09 and 08:19:29 PST due to
  top-level await in a CommonJS-loaded scratch file, a wrong relative import
  path and importing `runDeployCheck` from the wrong module. No product code
  ran in those failed attempts. The corrected direct run at 08:19:40 PST exited
  0 with 0 bytes on stderr.
- **Node version:** tests ran on `v24.22.1`. The workspace baseline drift
  (major 22) is unchanged and is not hidden by this proof.

## Verdict

| Requirement | Verdict |
| --- | --- |
| Focused deploy-check tests and full Cloud Brain tests run in scratch copy | PASS: 20/20 at current main and 19/19 at a4e4fdf; 89/89 full suite (08:18 and 08:22 PST) |
| Money-table write guard red when broken | PASS: direct attempt BLOCKED; M1 test red, restored |
| Missing secret name guard red when broken | PASS: direct attempt BLOCKED with names only; M2 test red, restored |
| Bad token guard red when broken | PASS for Worker bearer auth: direct attempt BLOCKED 401 `AUTH_INVALID`; M3 test red. Bad Cloudflare token at deploy-check is not validated (limit above); M4 covers missing token and test red |
| Printed watch link guard red when broken | PASS: direct CLI output had no URL, host or query; M5 test red, restored |
| No code path prints a secret value, only names of missing secrets | PASS within deploy-check script/helper and tests with synthetic sentinels; M6 and M7 red; live deploy output not checked |
| Failing run exits non-zero | PASS: CLI refusal cases exit 1; M9 test red when exit forced to 0 |
