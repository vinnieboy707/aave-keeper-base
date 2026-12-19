# m161 independent verification — phone-steps fixes and Cloud Brain deploy-check (2026-12-19)

Verifier: Freebuff (verify agent, m161). This was a read-only verification except
for tests and scratch-copy red proofs. No private key, keystore password, token
or other secret value was read, printed or stored. No transaction was signed or
sent. No cloud deploy or database write was run. This audit added only this proof
document and the m161 claim in `OPEN-WORK.json`; it changed no code or tests.

All California times below are America/Los_Angeles (PST, UTC-8 on this date).
The commit times are UTC from git and converted to PST.

## Hashes and commits verified

| Commit | Meaning | Commit time (UTC and California) | Source and read time (California) |
| --- | --- | --- | --- |
| `0454daf30adcc9634bc1cd5ead790f02eabcdcad` | m160 phone-steps fixes, tested tree | 2026-12-19 14:26:35 UTC / 2026-12-19 06:26:35 PST | `git show -s --format='%H %cI' 0454daf` in fresh clone, read 2026-12-19 06:47:50 PST |
| `a4e4fdf1583b171c7d6943e804f662ce4024d8e0` | Cloud Brain deploy-check under re-check | 2026-12-19 13:39:56 UTC / 2026-12-19 05:39:56 PST | `git show -s --format='%H %cI' a4e4fdf` in fresh clone, read 2026-12-19 06:47:50 PST |
| `a5ec262dec93b8d290fcb3676055bb61155773d5` | Claim checkpoint for m161 (ledger and handoff log only) | 2026-12-19 14:46:48 UTC / 2026-12-19 06:46:48 PST | `git show -s --format='%H %cI' a5ec262`, read 2026-12-19 06:47:50 PST |

Fresh clone source: `https://github.com/vinnieboy707/aave-keeper-base.git`, cloned
from `origin/main` at `0454daf30adcc9634bc1cd5ead790f02eabcdcad`. Reflog entry:
`clone: from https://github.com/vinnieboy707/aave-keeper-base.git`, clone time
2026-12-19 14:30:57 UTC / 2026-12-19 06:30:57 PST (source: `git reflog --date=iso`,
read 2026-12-19 06:47:50 PST). The later commit under test was the pushed claim
`a5ec262`, whose parent is `0454daf`.

The file sha256 values below were read with `sha256sum` at 2026-12-19 06:47:50
PST in the fresh clone (first 16 hex characters shown):

| File | sha256 prefix |
| --- | --- |
| `docs/PHONE-COMPLETE-STEPS.md` | `d1652a6e82a3d5d6` |
| `docs/TERMUX.md` | `f25920d9e8a303ed` |
| `docs/RUNBOOK.md` | `6ce8e748c9472160` |
| `OPEN-WORK.json` | `6a82aefcb2b6b070` |
| `src/gate-100-core.mjs` | `531394ce0016e4f4` |
| `scripts/gate-100.mjs` | `42f257057bd4f562` |
| `scripts/loops-check.ts` | `9f7e62085660992a` |
| `cloud-brain/src/deploy-check.ts` | `7e406c9f7d820b9e` |
| `cloud-brain/scripts/deploy-check.ts` | `9c9d2d2cbce1a18a` |

`OPEN-WORK.json` gained the m161 claim at 06:46:48 PST after the scratch red
proof copy was made. Every red-proof file was restored to its own pre-mutation
sha256 (19 of 19, section 3). The scratch copy was `/tmp/m161-redproof`, cloned
from the fresh clone and run with a symlink to the fresh clone's `node_modules`.

## 1. Fresh read of the phone docs against the code

### 1.1 `bash deploy/termux/install.sh` comes before every `keeper` command

Fresh read at 2026-12-19 06:46:23–06:46:24 PST. The scan looked for every
backticked/code command of the form `keeper` plus a subcommand
(`status`, `live`, `logs`, `start`, `stop`, `help`, `guide`, `rotate-operator`,
`allow-paths`, `save-owner-keystore`) and compared its offset with the first
`bash deploy/termux/install.sh`.

| Phone doc | First install.sh offset | Keeper commands found | Keeper commands before install.sh | Verdict |
| --- | --- | --- | --- | --- |
| `docs/PHONE-COMPLETE-STEPS.md` | 384 | 18 | 0 | PASS |
| `docs/RUNBOOK.md` | 2098 | 20 | 0 | PASS |
| `docs/MAINNET-DEPLOY.md` | 15788 | 12 | 0 | PASS |
| `docs/TERMUX.md` | 500 | 36 | 0 | PASS |
| `docs/phone-finish.html` | 6575 | 10 | 0 | PASS |

Source of counts: node scan of those five files in the fresh clone, read
2026-12-19 06:46:23–06:46:24 PST. Source of the installer behavior:
`deploy/termux/install.sh` writes the `keeper` shim to `$PREFIX/bin/keeper` (or
`$HOME/.local/bin/keeper`) and makes it executable; read 2026-12-19 06:31–06:46
PST. All five docs point at the tracked `docs/PHONE-COMPLETE-STEPS.md`; the
tracked guide's own heading is `# Phone complete steps`; the focused test for
both checks passed at 06:32:19–06:32:24 PST (`/tmp/m161-focused.log`).

### 1.2 `npm run gate:100` now prints a real verify failure reason and an honest banner

Read from `scripts/gate-100.mjs` and `src/gate-100-core.mjs` on 2026-12-19
06:31–06:46 PST:

- `scripts/gate-100.mjs` has a separate `verify.status === 0` branch and, on a
  non-zero exit, prints
  `exit code <status> — <verifyFailureReason(verify.output)> (first error line from npm run verify output)`.
- The banner now says: `100/100 gate: sends nothing on chain. It runs the full
  verify suite (which writes build and test artifacts) and runs
  scripts/preflight.ts (which may read a loaded signer in memory). Every line
  prints its exact value, source and UTC read time.` The old false text
  `read-only — no sends, no key reads, no writes` is absent.
- `verifyFailureReason` strips ANSI, skips banners and zero-count lines, returns
  the first error-looking line, truncates over 300 characters, and never returns
  an empty string (`no output from npm run verify` or `no error line in npm run
  verify output`).

Direct red run in scratch copy `/tmp/m161-gate-red` of `0454daf` at
2026-12-19 06:40:20–06:40:40 PST (log `/tmp/m161-gate-red.log`). The scratch copy
had a deliberate type error appended to `scripts/loops-check.ts`. Command:
`env -i PATH="$PATH" HOME="$HOME" RPC_URL=https://ethereum-rpc.publicnode.com npm run gate:100`.
Result: exit 1, `SUMMARY: PASS 10 FAIL 2 of 12 lines`. The `full verify` line
printed:

`FAIL  full verify          : exit code 2 — scripts/loops-check.ts(131,7): error TS2322: Type 'string' is not assignable to type 'number'. (first error line from npm run verify output) — source npm run verify — read 2026-12-19 14:40:38 UTC`

The banner line printed in the same run began `100/100 gate: sends nothing on
chain. It runs the full verify suite (which writes build and test artifacts) and
runs scripts/preflight.ts (which may read a loaded signer in memory).` The
scratch clone did not commit the generated contract artifact, so its readiness
line read `FAIL 31/38`; that is unrelated to the verify reason and banner under
test. The normal `npm run verify` on the fresh clone separately passed (section
2). The focused `tests/gate-100.test.ts` passed 12 tests at 06:32:19–06:32:24
PST, including the fake-npm failure test and the source guard against the old
no-key/no-write claim.

### 1.3 RUNBOOK items

All checks read `docs/RUNBOOK.md` and the named code at 2026-12-19 06:31–06:46
PST unless a more exact time is given.

| Item | What RUNBOOK now says | Code or runtime evidence | Verdict |
| --- | --- | --- | --- |
| `finish:mainnet` needs `RPC_URL` | Shows both `RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=1 npm run finish:mainnet` and the `LIVE=1` form, says `needs RPC_URL`, and says without it the command prints `finish: RPC_URL is not set` and exits 1. | `src/phone-finish.ts` `finishEnvRefusal` refuses an empty `RPC_URL` before any read. Direct run with `RPC_URL=` and `DRY_RUN=1` at 2026-12-19 06:46:23–06:46:24 PST exited 1 and printed `finish: RPC_URL is not set. Set RPC_URL=https://ethereum-rpc.publicnode.com and run again. Nothing was done.` Source `/tmp/m161-finish-norpc.log`. | PASS |
| Chain 1 wording | Says `The keeper has not sent a liquidation transaction on chain 1 yet. The contract is deployed and read-only and dry-run commands have run there.` The old `Nothing has run on chain 1 yet.` is absent. | `docs/READINESS.md` (read 06:31–06:46 PST) records the deployed mainnet contract and blocked live mode; the focused test rejects the old sentence and requires the new one. | PASS |
| Phone file count | Says `Four files in deploy/termux/ keep the phone keeper running and finish the mainnet setup without a terminal:` and lists four rows: `install-autostart.sh`, `install-boot.sh`, `keeper-supervisor.sh`, `finish-mainnet.sh`. | `ls deploy/termux` at 06:46:23–06:46:24 PST shows those four plus `install.sh` and `keeper-cli.sh` (six files total). The original finding was three named versus four listed; the four-row count matches the sentence. **Scope note:** the sentence must be read as the four table files, not the whole directory. | PASS with scope note |
| Supervisor restart | Says `keeper-supervisor.sh` checks `state/keeper.lock` and runs `keeper live` when `state/keeper-mode` is `live`, otherwise `keeper start`, when the keeper pid is dead. | `deploy/termux/keeper-supervisor.sh:52-57` sets `command="start"`, reads `$MODE_FILE` (`state/keeper-mode`), and changes it to `live` only when the value is `live`; line 60 runs `bash "$KEEPER_CLI" "$command"` when the pid is dead. | PASS |
| Rehearsal prerequisites | The rehearsal section points at `PHONE-COMPLETE-STEPS.md`, says it runs on the phone after Step 1 with the operator key loaded and readiness `PASS 40/40`, and names Foundry `anvil` as required. | `src/first-send-rehearsal.ts:224-227` refuses unless preflight prints `READINESS: PASS 40/40` (`READINESS_REFUSED`), and `scripts/rehearse-first-send.ts:153-154` spawns `anvil` via `foundryBinary('anvil')`. | PASS |

### 1.4 `OPEN-WORK.json` R-MAIN-1 target

Read at 2026-12-19 06:46:23–06:46:24 PST. Item
`ready-chenzo-r-main-1-fund-the-operator-to-cover` says the operator
`0x7e0E...350f` holds `6881669985099840` wei (`0.00688166998509984` ETH), at or
above the `0.005` ETH target (`5000000000000000` wei), so no funding send is
needed. It does not contain the stale `0.118` or `0.125` ETH numbers. The
focused test `OPEN-WORK R-MAIN-1 names the 0.005 ETH target, not the stale 0.118
or 0.125 ETH` passed at 06:32:19–06:32:24 PST (`/tmp/m161-focused.log`).

## 2. Required commands on the fresh clone

| Command | Result | Source and California time |
| --- | --- | --- |
| `node --import tsx --test tests/gate-100.test.ts tests/phone-steps-fixes.test.ts tests/loops-check.test.ts` | exit 0; 19 tests, 19 pass, 0 fail, 0 skipped | `/tmp/m161-focused.log`, 2026-12-19 06:32:19–06:32:24 PST |
| `node --import tsx --test cloud-brain/test/08-deploy-check.test.ts cloud-brain/test/09-deploy-script.test.ts` | exit 0; 19 tests, 19 pass, 0 fail, 0 skipped | `/tmp/m161-brain-focused.log`, 2026-12-19 06:32:19–06:32:24 PST |
| `npm run check:strict` | exit 0; 209 files plus 151 test files; 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 201 reviewed degradations | `/tmp/m161-strict.log`, 2026-12-19 06:32:42–06:32:43 PST |
| `npm test` | exit 0; 1843 tests, 245 suites, 1843 pass, 0 fail, 0 cancelled, 0 skipped | `/tmp/m161-test.log`, 2026-12-19 06:32:47–06:35:11 PST |
| `npm run verify` | exit 0, run with `$HOME/.foundry/bin` on `PATH` so Foundry `forge`/`anvil` were available | `/tmp/m161-verify.log`, 2026-12-19 06:35:18–06:38:33 PST |
| `npm run brain:test` | exit 0; 72 tests, 72 pass, 0 fail, 0 skipped | `/tmp/m161-brain-test.log`, 2026-12-19 06:38:44–06:38:51 PST |
| `npm run brain:mutation` | exit 0; 21 rules, every one caught by its test | `/tmp/m161-brain-mutation.log`, 2026-12-19 06:38:44–06:38:51 PST |

The fresh clone had `node v24.22.1`. The known workspace baseline drift (Node
major 22) is unchanged and was not treated as a pass or hidden.

## 3. Scratch red proofs for every new guard

Scratch copy `/tmp/m161-redproof` of `0454daf`, with a symlink to the fresh
clone's `node_modules`. Each mutation was applied to one file, its covering test
file was run, the file was restored from the in-memory original, and the
pre/post sha256 was compared. All 19 runs exited 1 and all 19 restorations
matched. Window: 2026-12-19 06:43:28–06:43:40 PST (source: mtimes of
`/tmp/m161-redproof-logs/*.log` and `/tmp/m161-redproof-summary.json`). Logs are
in `/tmp/m161-redproof-logs/`; summary is `/tmp/m161-redproof-summary.json`.

### 3.1 m160 phone-steps and gate guards

| ID | Break in scratch copy | Covering test / first failure | Exit | Restored sha256 match |
| --- | --- | --- | --- | --- |
| A1 | Replace the install command in `docs/PHONE-COMPLETE-STEPS.md` | `every phone doc runs bash deploy/termux/install.sh before any keeper command` — `docs/PHONE-COMPLETE-STEPS.md must name bash deploy/termux/install.sh` | 1 | yes |
| A2 | Replace all `PHONE-COMPLETE-STEPS.md` names in `docs/TERMUX.md` | `phone docs point at the tracked docs/PHONE-COMPLETE-STEPS.md so no file is missing` | 1 | yes |
| A3 | Revert the gate write/signer sentence in `docs/PHONE-COMPLETE-STEPS.md` to `reads no key and writes no file` | `gate:100 docs are honest about writes and signer reads and name the Foundry prerequisite` — must not claim reads no key and writes no file | 1 | yes |
| A4a | Remove `RPC_URL` from the dry-run `finish:mainnet` command in `docs/RUNBOOK.md` | `RUNBOOK fixes from the phone steps audit` — must show dry-run command with `RPC_URL` | 1 | yes |
| A4b | Replace chain 1 wording with old `Nothing has run on chain 1 yet.` | `RUNBOOK fixes from the phone steps audit` — must not say nothing has run on chain 1 | 1 | yes |
| A4c | Change `Four files in deploy/termux/` to `Three files...` | `RUNBOOK fixes from the phone steps audit` — must not count three files when table lists four | 1 | yes |
| A4d | Replace supervisor sentence with `runs keeper start when the keeper pid is dead.` | `RUNBOOK fixes from the phone steps audit` — must describe supervisor live restart mode | 1 | yes |
| A4e | Remove `Foundry (anvil)` from the rehearsal sentence | `RUNBOOK fixes from the phone steps audit` — rehearsal section must name Foundry anvil | 1 | yes |
| A5 | Replace the R-MAIN-1 `0.005`/`5000000000000000` target in `OPEN-WORK.json` with stale `0.125`/`0.118` text | `OPEN-WORK R-MAIN-1 names the 0.005 ETH target, not the stale 0.118 or 0.125 ETH` — must name exact `5000000000000000 wei` target | 1 | yes |
| A6 | Make `verifyFailureReason` return an empty string in `src/gate-100-core.mjs` | `extracts the first real error line from failed verify output and never returns empty` and the fake-npm CLI test | 1 | yes |
| A7 | Print only `exit code <n>` in `scripts/gate-100.mjs`, dropping the reason | `prints the first error line and an honest banner when npm run verify fails` — full verify line did not match the reason regex | 1 | yes |
| A8 | Restore old banner `read-only — no sends, no key reads, no writes` in `scripts/gate-100.mjs` | `prints the first error line and an honest banner when npm run verify fails` and `contains no send, key or write call and reuses the readiness preflight` | 1 | yes |
| A9 | Restore the old top-level-only `scripts/` regex in `scripts/loops-check.ts` | `loops-check accepts a nested script path named by package.json` (reported `scripts/deploy-check.ts` missing) and the missing-path test | 1 | yes |
| A10 | Disable the missing-file violation in `scripts/loops-check.ts` | `loops-check still fails loudly when a nested script path is missing` (got `loops OK` instead of exit 1) | 1 | yes |

### 3.2 Cloud Brain deploy-check refusals

Run against `cloud-brain/test/08-deploy-check.test.ts` and
`cloud-brain/test/09-deploy-script.test.ts` in the same scratch copy and window.

| ID | Break in scratch copy | Covering test / first failure | Exit | Restored sha256 match |
| --- | --- | --- | --- | --- |
| B1 | Make `missingToken` always false in `cloud-brain/src/deploy-check.ts` | `missing CLOUDFLARE_TOKEN refuses loudly and names the variable only`; CLI token-unset tests also failed | 1 | yes |
| B2 | Disable `missingSecrets.push(name)` in `cloud-brain/src/deploy-check.ts` | `missing required Worker secrets refuses loudly and lists every missing name`; all four per-secret CLI tests failed | 1 | yes |
| B3 | Make `missingWatchSource` always false in `cloud-brain/src/deploy-check.ts` | `missing watch source refuses loudly and names both accepted names only`; `deploy check refuses loudly when the watch source is unset` failed | 1 | yes |
| B4 | Change `process.exit(check.exitCode)` to `process.exit(0)` in `cloud-brain/scripts/deploy-check.ts` | `CLI exits 1 and prints the exact missing names without values` | 1 | yes |
| B5 | Append `env.GEMINI_API_KEY` to a refusal line in `cloud-brain/scripts/deploy-check.ts` | Every refusal test that carries the sentinel value failed, including `CLI exits 1 and prints the exact missing names without values` | 1 | yes |

## 4. Cloud Brain deploy-check from `a4e4fdf` — independent CLI check

Read `cloud-brain/scripts/deploy-check.ts` and `cloud-brain/src/deploy-check.ts`
at 2026-12-19 06:31–06:46 PST. The CLI calls `checkDeployInputs` with no network
call, prints `REFUSED:` lines that contain names only, and exits with
`check.exitCode` (1 on any refusal). It prints no environment value.

Independent CLI runs at 2026-12-19 06:46:23–06:46:24 PST:

| Run | Environment | Exit | Output | Value leak |
| --- | --- | --- | --- | --- |
| Empty names | `env -i` plus only `PATH`, `HOME`, `NODE_NO_WARNINGS` | 1 | Lists `CLOUDFLARE_TOKEN`, `BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, and `WATCH_SOURCE_URL or WATCH_ACCOUNTS`, then the stop line. Source `/tmp/m161-deploycheck-empty.log`. | no values in environment |
| Partial fake env | Four synthetic sentinel values set; `GEMINI_API_KEY` and watch source unset | 1 | Lists only `REFUSED: GEMINI_API_KEY is not set.`, the watch source line, and the stop line. Source `/tmp/m161-deploycheck-partial.log`. | `rg fake-sentinel` on both logs returned no match (`VALUE_LEAK=NO`) |

The dedicated deploy-check tests passed 19 of 19 at 06:32:19–06:32:24 PST
(`/tmp/m161-brain-focused.log`), and the full Cloud Brain suite passed 72 of 72
at 06:38:44–06:38:51 PST (`/tmp/m161-brain-test.log`). The mutation check
included the four deploy-check refusal rules and reported all 21 rules killed
(`/tmp/m161-brain-mutation.log`).

## Verdict

| Requirement | Verdict |
| --- | --- |
| `bash deploy/termux/install.sh` named before every `keeper` command in all five phone docs | PASS (fresh scan 06:46 PST) |
| `gate:100` prints the real first verify error line and an honest banner | PASS (direct red run 06:40 PST; tests 06:32 PST; source read 06:31–06:46 PST) |
| RUNBOOK `finish:mainnet` RPC_URL requirement, chain-1 wording, file count, supervisor restart, rehearsal prerequisites | PASS; file count passes for the four-row table with the scope note that the folder has six files total |
| `OPEN-WORK.json` R-MAIN-1 names `0.005` ETH (`5000000000000000` wei), not stale `0.118`/`0.125` | PASS (fresh read 06:46 PST; test 06:32 PST) |
| `npm run verify`, `npm run check:strict`, `npm test` | PASS, exit 0 (06:32–06:38 PST) |
| Every new phone/gate/loops guard red in a scratch copy | PASS; 14 of 14 phone/gate/loops mutations exited 1 and restored (06:43 PST) |
| Cloud Brain deploy-check tests and each refusal red in a scratch copy | PASS; 5 of 5 deploy-check mutations exited 1 and restored; tests 19/19 and 72/72 pass (06:32–06:43 PST) |
| Cloud Brain deploy-check exits non-zero, lists only names, prints no value | PASS (CLI runs 06:46 PST; source read 06:31–06:46 PST) |

Remaining limit: `keeper live`, a real Cloud Brain deploy and a mainnet send
were not run. `npm run gate:100` was run in the scratch copy for the verify
failure path; it was not rerun green on the fresh tree, because the fresh tree's
full `npm run verify` was run directly and passed. The scratch gate run's
readiness line was `FAIL 31/38` because that scratch clone did not carry the
generated contract artifact; the `full verify` line and banner were the tested
subjects.
