# Daily audit report for 2027-01-02 Pacific time


&nbsp;


## Report identity and audit scope summary

- Report date: 2027-01-02 (Pacific time, America/Los_Angeles)
- Audit started: 2027-01-02 01:47:50 PST
- Report written: 2027-01-02 03:47 PST, updated 2027-01-02 04:15 PST
- Repository: vinnieboy707/aave-keeper-base
- Working branch before push: freebuff/e28858df085837b27b42784e
- Tree at audit start: origin/main at dc26a859
- Result: PASS, with one expected NOT MATCHED reconcile result
- Read-only: no money moved, no contract changed, no deploy ran, no secret was read or printed


&nbsp;


## What changed before the audit ran

The workspace branch was behind origin/main by 16 commits and diverged from the other chat's branch with the same name. I merged `origin/freebuff/e28858df085837b27b42784e` (6 commits from another chat: `f1c2984d`, `7c816cd7`, `084a0c4b`, `c15191c8`, `d3063cb4`, `d0372405`) into `origin/main` at `dc26a859` with a merge commit (`5f994d76`) and no rewrite of the other chat's branch.

Eleven conflicts were resolved by keeping both sides: `CHANGELOG.md`, `OPEN-WORK.json`, `criticality.json`, `data/api-map.json`, `data/stats.json`, `docs/CHANGELOG.md`, `docs/CRITICALITY.md`, `docs/MAP.md`, `docs/NAMES.md`, `docs/canon/vocabulary-2026-12-23.md`, and `tests/keeper-webhook-wiring.test.ts`. The merged keeper has 21 `notifyKeeper(` calls, so that test now asserts 21. Generated records were regenerated from their generators.

Follow-up commits on the merged tree:

- `c5e730dd` resynced `docs/FILE_PURPOSES.md` and the vocabulary canon after the merge commit.
- `4dbaacce` fixed `check:rate-budget` (host locations after the scout radar RPC merge).
- `4f61da10` fixed a dashboard-server test port collision (`EADDRINUSE`): the test now asks the OS for a free loopback port.
- `53cef1b9` fixed `scripts/stop-old-keeper.mjs`: an unreadable `/proc/<pid>/cwd` no longer counts as this repo, so it never tries to kill another chat's keeper (kill EPERM). Added regression test `belongsToRepo` in `tests/phone-live-tonight.test.ts`.
- `a49c406f` removed a stray strict marker comment that broke `check:strict`.
- `26b2e2ed` added this report.
- `6acc7321` merged `origin/main` at `fe757217` (3 commits from another chat: `49909ff8` loose-profit rule, `96a15873` canon resync, `fe757217` loose-profit follow-up tests and generated docs) into the audit tree without overwriting. Conflicts in `data/stats.json`, `docs/FILE_PURPOSES.md` and the vocabulary canon were resolved and regenerated. The unit count is 3415 tests in 309 files after this merge.


&nbsp;


## Every command run with its exit code

All times are California time (PST, America/Los_Angeles). Commands were run in this order on the committed tree (`a49c406f`).

| Command | Start (PST) | End (PST) | Exit code | Result |
| --- | --- | --- | --- | --- |
| `npm run audit:verify` | 03:14:14 | 03:14:14 | 0 | PASS: audit chain verified |
| `npm run ledger:verify` | 03:14:14 | 03:14:14 | 0 | PASS: ledger verified (absent, not opened) |
| `npm run check:stats` | 03:14:14 | 03:14:17 | 0 | PASS: 5 rules, 0 failed; 3410 tests in 309 files |
| `npm run check:complete` | 03:14:17 | 03:14:17 | 0 | PASS: 0 doable open items under a done claim |
| `npm run check:profit-track` | 03:14:17 | 03:14:18 | 0 | PASS |
| `npm run check:known-errors` | 03:14:18 | 03:14:18 | 0 | PASS |
| `python3 scripts/file_purposes.py --check` | 03:14:18 | 03:14:21 | 0 | PASS: 2090 files, 0 missing, 0 duplicate |
| `npm run check:docs` | 03:14:21 | 03:14:22 | 0 | PASS |
| Docs-freshness tests (`tests/doc-constants.test.ts`, `tests/spec-check.test.ts`) | 03:14:22 | 03:14:24 | 0 | PASS |
| `npm run reconcile` | 03:14:24 | 03:14:26 | 1 | NOT MATCHED, expected against an unopened ledger (detail below) |
| `npm run verify` | 03:14:26 | 03:19:22 | 0 | PASS |
| `npm run verify:strict` | 03:19:22 | 03:30:07 | 0 | PASS |
| `npm run check:all` | 03:30:07 | 03:42:54 | 0 | PASS (includes verify:strict, file_purposes --check and check:conformance) |

First gate run above was on the committed tree `a49c406f`. After the second merge (`6acc7321`) the quick checks were rerun and the full gate was rerun on the final tree:

| Command (final tree `6acc7321`) | Start (PST) | End (PST) | Exit code | Result |
| --- | --- | --- | --- | --- |
| `npm run audit:verify` | 03:51:05 | 03:51:05 | 0 | PASS |
| `npm run ledger:verify` | 03:51:05 | 03:51:05 | 0 | PASS |
| `npm run check:stats` | 03:51:05 | 03:51:06 | 0 | PASS: 3415 tests in 309 files |
| `npm run check:complete` | 03:51:05 | 03:51:06 | 0 | PASS |
| `npm run check:profit-track` | 03:51:06 | 03:51:06 | 0 | PASS |
| `npm run check:known-errors` | 03:51:06 | 03:51:06 | 0 | PASS |
| `python3 scripts/file_purposes.py --check` | 03:51:06 | 03:51:10 | 0 | PASS |
| `npm run check:docs` | 03:51:10 | 03:51:11 | 0 | PASS |
| Docs-freshness tests | 03:51:11 | 03:51:14 | 0 | PASS |
| `npm run reconcile` | 03:51:14 | 03:51:17 | 1 | NOT MATCHED, expected against an unopened ledger |
| `npm run check:all` | 04:00:55 | 04:13:59 | 0 | PASS (rerun after the runner restart cut the first attempt short) |


&nbsp;


## Failures found and fixed during this audit

Every failure below was reproduced, fixed in the code or generator, and is guarded by a test or gate that fails when the fault returns.

| Failure | First exit code | Fix commit | Guard that fails if it returns |
| --- | --- | --- | --- |
| `file_purposes.py --check` INDEX_DRIFT after merge handoff log | 1 | `c5e730dd` | `tests/purpose-and-rules.test.ts` runs `file_purposes.py --check` |
| `npm run check:rate-budget`: 24 location errors in `src/scout-radar.ts` after merge | 1 | `4dbaacce` | `tests/rate-budget.test.ts` and `tests/script-failure-gate.test.ts` run `check:rate-budget` |
| `tests/m325-reference-route-audit.test.ts`: dashboard server EADDRINUSE on fixed pid-derived port 41670 | 1 | `4f61da10` | The test now binds an OS-allocated free loopback port |
| `tests/finish-mainnet.test.ts` and others: `FAILED stop pid ... kill EPERM` because `stop-old-keeper.mjs` treated an unreadable cwd as this repo | 1 | `53cef1b9` | New test `stop-old-keeper ignores a keeper process whose cwd is unreadable or in another repo` |
| `npm run check:strict`: 165 markers found, 164 counted (stray `// strict:` in a `.mjs` comment) | 1 | `a49c406f` | `npm run check:strict` inside `verify` and `verify:strict` |
| Vocabulary canon out of date after file and line changes | 1 | Regenerated in each fix commit | `tests/script-failure-gate.test.ts` runs `vocabulary-canon-check.ts` |


&nbsp;


## Reconcile result and its single gap

`npm run reconcile` exited 1 at 03:14:26 PST. It reconciled `state/ledger.jsonl` against Base at block 78490455 and found one discrepancy beyond tolerance:

- ETH (missing-from-books): the chain holds 0.004947156663854734 ETH in the gas wallet `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; the books record 0.

This is the same pre-existing unopened-ledger gap recorded in the 2026-12-31 reconcile report. Fixing it needs Chenzo to open the ledger (`npm run ledger:open`), not a code change. No money moved and the ledger was not edited.


&nbsp;


## Final status and the one next step

All required gate commands pass on the merged tree: `verify`, `verify:strict`, `check:all`, `check:stats`, `file_purposes.py --check`, the docs-freshness tests, `audit:verify`, `ledger:verify`, `check:complete`, `check:profit-track` and `check:known-errors`. The only non-zero exit is `npm run reconcile` (expected: the ledger is not open yet).

Next step: Chenzo opens the ledger with `npm run ledger:open` so the pre-existing gas balance can be booked and the reconcile can match.


&nbsp;


Read-only: nothing was signed, sent or moved.
