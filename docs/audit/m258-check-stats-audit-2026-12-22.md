# m258 check:stats clean-clone audit and fixes (2026-12-22)

[← docs map](../INDEX.md)

Verifier: Freebuff (m258). Read-only clean-clone audit of the m254 `check:stats`
gate against the newest remote head, followed by documented fixes for every
fault found. No secret was read or printed, no transaction was sent, no
deployment was made and no money moved. All California times are
America/Los_Angeles (PST, UTC-8 on this date) with the UTC value beside them.

## 1. Base head and clean clone

- `git fetch origin --prune` ran at 2026-12-21 20:06 PST
  (2026-12-22T04:06Z), exit 0.
- Newest remote head at that read: `freebuff/e28858df085837b27b42784e` =
  `f399681b3e4da6bb6a8e510fd576b495150ddc2d` (commit time 2026-12-22T04:05:13Z).
  `origin/main` was `92214c5ae0142e2d8a07877d7fb4b4bd07768c91` and was read
  but not tested. The branch was fast-forwarded from `785000d` to `f399681`.
- Clean clone: `git clone --no-hardlinks https://github.com/vinnieboy707/aave-keeper-base.git /tmp/m258-clean`,
  started 2026-12-21 20:06:47 PST (2026-12-22T04:06:47Z), exit 0.
- Checkout `f399681` exit 0; `git rev-parse HEAD` printed
  `f399681b3e4da6bb6a8e510fd576b495150ddc2d`; `git status --short` printed
  nothing. `node_modules` was absent, `.env` was absent and only `.env.example`
  was present.
- `npm ci --cache /tmp/m258-npm-cache` exit 0; Node `v24.22.1`, npm `11.19.1`.
- Logs are under `/tmp` and are not tracked: `/tmp/m258-clean-stats.log` (9
  lines, sha256 starts `17baba245dae`), `/tmp/m258-npm-ci.log`.

### 1.1 Clean-clone `npm run check:stats` (step 1)

Command: `npm run check:stats` in `/tmp/m258-clean` at
`f399681b3e4da6bb6a8e510fd576b495150ddc2d`, run at 2026-12-21 20:07:12 PST
(2026-12-22T04:07:12Z).

Exit code: **0**.

```text
> aave-keeper-base@0.3.0 check:stats
> node scripts/check-stats.mjs

stats gate: baseline taken_at 2026-12-22T00:10:00Z head 5134e75 (data/stats.json)
PASS figures: 8 figure(s) keep n, window, source and bound and match their source file
PASS tests: unit 1160>=1133 declared, 204>=178 files; brain 125>=125 declared, 15>=15 files; relay 15>=15 declared, 1>=1 files
PASS addresses: 1 address record(s) keep chain id, block, read time and code hash and match src/config.ts
stats OK: 3 rules, 0 failed
```

The baseline was stale: it named head `5134e75`, 8 figures, and unit counts
1133 declared / 178 files while the tree at `f399681` had 204 unit test files.
That stale wording changed the gate check, not the exit code.

## 2. Fault proofs on the clean clone at f399681 (steps 2 and 3)

Each fault ran in `/tmp/m258-clean`; the touched file was copied to `/tmp`,
changed, checked, restored and verified with `sha256sum -c`.

| Check at 2026-12-21 20:12 PST | Command | Exit | Output |
| --- | --- | ---: | --- |
| A. Remove `source` from figure `bundle-gas-bound` in `data/stats.json` | `npm run check:stats` | 1 | `FAIL figures: "bundle-gas-bound" has no source` then `stats FAILED: 1 failure(s), 0 of 3 rules passed` |
| B. Lower the actual unit declared count by 1: first `test(` in `tests/competition.test.ts` changed to `test.skip(` | `npm run check:stats` | 0 | `PASS tests: unit 1159>=1133 declared, 204>=178 files`; **FAULT** (the stale baseline hides one deleted test) |
| C. Remove one `it(` test, `accepts one or several long tokens`, from `tests/access.test.ts` | `npm run check:stats` | 0 | `PASS tests: unit 1160>=1133 declared, 204>=178 files`; **FAULT** (the counter ignores `it(`) |
| D. Lower the stored baseline `data/stats.json` `tests.unit.declared` from 1133 to 1100 | `npm run check:stats` | 0 | `PASS tests: unit 1160>=1100 declared, 204>=178 files`; **FAULT** (a stored count can be lowered) |

Restore proof, 2026-12-21 20:12:49-50 PST (2026-12-22T04:12:49-50Z):
`sha256sum -c` printed `data/stats.json: OK`, `tests/competition.test.ts: OK`
and `tests/access.test.ts: OK` after each restore; `git status --short` in the
clean clone printed nothing. Logs: `/tmp/m258-break-source.log` (exit 1),
`/tmp/m258-break-count-stored.log`, `/tmp/m258-break-count-actual.log`,
`/tmp/m258-break-it.log`.

The required "lowering a stored test count" case returned exit 0 before the
fix. That is recorded as fault F1 and F2 below, not hidden.

## 3. Faults found and fixed

Read time for this table: 2026-12-21 20:15-20:17 PST
(2026-12-22T04:15-04:17Z), from the clean clone and workspace reads named in
each row. Every fault has a fix in the repo and a guard test in
`tests/check-stats.test.ts` that fails if the fix returns.

| ID | Fault (source and read time) | Fix | Guard test |
| --- | --- | --- | --- |
| F1 | Baseline test counts were stale and floors only went one way: `data/stats.json#tests` at `f399681` held unit 1133 declared / 178 files while the tree had 204 files and 2272 declared cases after this fix (1160 `test(` plus 1107 `it(` plus 1 indented `test(`, before this task; 2268). Raising baseline from 1133 to 1100 and deleting one `test(` both exited 0 (20:12:49-50 PST). Source: `/tmp/m258-clean/data/stats.json`, `git show f399681:data/stats.json`, read 2026-12-21 20:12:49 PST (2026-12-22T04:12:49Z). | `scripts/check-stats.mjs` `checkTests` now requires the stored count to equal the tree count for declared cases and files in every suite. A count below baseline fails (`is below baseline`); a count above baseline fails (`is above the stored baseline ... cannot be lowered or left stale`). `data/stats.json` refreshed to head `f399681b3e4da6bb6a8e510fd576b495150ddc2d`, taken_at `2026-12-22T04:15:59Z`, unit 204 files / 2272 declared. | `a lowered or stale stored test count fails the stats gate` |
| F2 | The counter regex `^test\s*\(` missed every indented `test(` and every `it(` declaration. `tests/access.test.ts` and 203 other unit files declare 1107 `it(` cases, `tests/standards-hash.test.ts:29` declares one indented `test(`, and the brain suite had 127 declared cases, not 125. Removing one `it(` test from `tests/access.test.ts` exited 0 (20:12:50 PST). Source: `scripts/check-stats.mjs:124` at `785000d`/`f399681`, `tests/access.test.ts:22`, `tests/standards-hash.test.ts:29`, read 2026-12-21 20:12:50 PST (2026-12-22T04:12:50Z). | `scripts/check-stats.mjs` now counts `CODE_TEST = /^[ \t]*(?:test|it)\s*\(/gm` for unit, brain and relay suites. `data/stats.json` stores unit 2272 declared, brain 127 declared, relay 15 declared. | `indented test( and it( declarations count toward the unit floor` |
| F3 | Solidity test suites were not tracked at all. New `contracts/test/UniversalExecutor.t.sol` (3 test functions) and `contracts/test/UniversalExecutor.fork.t.sol` (3) appeared since `785000d`; the tree holds 16 contract test files with 181 `function test...` cases and 1 audit file `tests-audit/FlashLiquidator.audit.t.sol` with 18. Source: `git diff --name-status 785000d..f399681 -- contracts`, `package.json` `test:contract` = `bash scripts/test-contract.sh`, read 2026-12-21 20:15:59 PST (2026-12-22T04:15:59Z). | `scripts/check-stats.mjs` adds `contracts` (`contracts/test`, 16 files / 181 declared) and `audit` (`tests-audit`, 1 / 18) suites and counts `CONTRACT_TEST = /^[ \t]*function[ \t]+(?:test\w*|invariant\w*)[ \t]*\(/gm`. `data/stats.json` stores both counts. | `contract and audit test functions are counted and cannot fall` |
| F4 | m264 live arbitrage figures were in docs only and not tracked by `check:stats`: Base nets -2.35022737 and -2.66893771 USD at block 73,600,709; Arbitrum nets -2.85247020 and -2.56770990 USD at block 535,551,733, read 2026-12-21 07:35 PM PST. Source: `docs/ARBITRAGE.md:63-66`, `CHANGELOG.md:15` m264 bullet, `docs/CHANGELOG.md:19`, read 2026-12-21 19:35 PST (2026-12-22T03:35Z). | Added `data/arbitrage-quotes-2026-12-21.json` with the four directions, costs, net USD, floor and verdict, source `docs/ARBITRAGE.md` section 3 and the read time; added 4 figures (`arb-base-net-usd-uniswap-to-slipstream`, `arb-base-net-usd-slipstream-to-uniswap`, `arb-arbitrum-net-usd-uniswap-to-pancake`, `arb-arbitrum-net-usd-pancake-to-uniswap`) to `data/stats.json`; figures count 8 -> 12. | `m264 arbitrage live quote figures are stored and match docs/ARBITRAGE.md` |
| F5 | The m254 `## Stats gate` section in `docs/RUNBOOK.md` was dropped when merge `6237ac8` took the older `docs/RUNBOOK.md` from branch `0bea432`; only one line (line 370) still named `npm run check:stats` and the npm script names list lost `check:stats`. Source: `git show 785000d:docs/RUNBOOK.md` (section added at old line 691), merge commit `6237ac8` parents `ea8e0ea` and `0bea432`, read 2026-12-21 20:11 PST (2026-12-22T04:11Z). | Restored `## Stats gate` in `docs/RUNBOOK.md` with the exact-count rule, five suites, twelve figures and the arbitrage record; added `check:stats` to the npm script names list. | `package.json defines check:stats and verify runs it` (asserts the `## Stats gate` heading and `data/stats.json`) |

## 4. Baseline after the fixes

`data/stats.json` now holds:

| Part | Stored value | Source and read time |
| --- | --- | --- |
| Head / taken_at | `f399681b3e4da6bb6a8e510fd576b495150ddc2d` / `2026-12-22T04:15:59Z` | Newest remote head at 2026-12-21 20:06 PST (2026-12-22T04:06Z); baseline refreshed 2026-12-21 20:15:59 PST (2026-12-22T04:15:59Z). |
| Figures | 12: the 8 m245b/m254 figures plus 4 m264 arbitrage nets | `data/bundle-gas-mainnet-2026-12-21.json`, `data/base-gas-tips-2026-12-21.json`, `data/base-venues.json`, `data/ethereum-venue-fees-2026-12-21.json`, `data/arbitrum-venue-fees-2026-12-21.json`, new `data/arbitrage-quotes-2026-12-21.json`; read times are in each figure's `read` field. |
| Unit tests | 204 files, 2272 declared | `tests/*.test.ts`; 1164 top-level `test(` + 1107 `it(` + 1 indented `test(` after this change (2268 before the 4 new guard tests: 1160 + 1107 + 1). |
| Brain tests | 15 files, 127 declared | `cloud-brain/test/*.test.ts`. |
| Relay tests | 1 file, 15 declared | `deploy/relay/keeper-webhook.test.mjs`. |
| Contract tests | 16 files, 181 declared | `contracts/test/*.t.sol`, `bash scripts/test-contract.sh`. |
| Audit contract tests | 1 file, 18 declared | `tests-audit/FlashLiquidator.audit.t.sol`, `bash scripts/test-contract.sh`. |
| Address | 1 record, Base v4 `0xb157626af1AFC4438222895540Fad665D97C807d`, chain 8453, block 71913681, read 2026-12-18T05:51:51Z | Unchanged from m254: `data/executor-deployment.json`, `src/config.ts`. |

Rule count stays 3 (figures, tests, addresses). The gate stays offline,
read-only and dependency-free.

## 5. Red then green proofs for every fix

Command for each row: `node --import tsx --test --test-name-pattern='<guard test>' tests/check-stats.test.ts`.
Each red run reverted one fix in the workspace, ran the guard test, then
restored the file from `/tmp` and checked `sha256sum -c`. The restored full
file run is `node --import tsx --test tests/check-stats.test.ts`.

| Fault | Revert used for red | Red time (PST) | Red exit | Red message | Green |
| --- | --- | ---: | ---: | --- | --- |
| F1 | Removed the two `above the stored baseline` branches in `checkTests`, back to the old floor rule | 2026-12-21 20:17:51 | 1 | `AssertionError`: lowered baseline fixture returned `actual: 0`, `expected: 1` | `scripts/check-stats.mjs: OK`; green 20:17:51 PST exit 0 (11 pass, 0 fail) |
| F2 | Changed `CODE_TEST` back to `/^test\s*\(/gm` | 2026-12-21 20:17:34 | 1 | `FAIL tests: unit declared 2 is below baseline 4 (tests)`; `actual: 1`, `expected: 0` | restored sha OK; green 20:17:35 PST exit 0 (11 pass) |
| F3 | Removed the `contracts` and `audit` suite entries | 2026-12-21 20:17:34 | 1 | `AssertionError`: output did not match `/contracts 2==2 declared, 1==1 files/` | restored sha OK; green 20:17:35 PST exit 0 (11 pass) |
| F4 | Removed `arb-base-net-usd-uniswap-to-slipstream` from `data/stats.json` figures | 2026-12-21 20:17:35 | 1 | `AssertionError`: `data/stats.json must store arb-base-net-usd-uniswap-to-slipstream` | restored sha OK; green 20:17:35 PST exit 0 (11 pass) |
| F5 | Removed the `## Stats gate` section from `docs/RUNBOOK.md` | 2026-12-21 20:17:35 | 1 | `AssertionError`: `docs/RUNBOOK.md must keep the Stats gate section` | restored sha OK; green 20:17:36 PST exit 0 (11 pass) |

Final focused green run on the restored workspace: 2026-12-21 20:17:52 PST
(2026-12-22T04:17:52Z), exit 0, 11 tests, 11 pass, 0 fail. Gate output on the
restored workspace at the same time: exit 0, `stats OK: 3 rules, 0 failed`,
figures 12, tests 2272 / 127 / 15 / 181 / 18, address 1. Logs:
`/tmp/m258-red-F1.log` to `/tmp/m258-red-F5.log`, `/tmp/m258-green-focused.log`,
`/tmp/m258-green-focused2.log`.

## 6. Final clean-clone proof and npm run verify

Fix commit: `2e40851a6ab925aa4d95f0967c781e1997bb80fa`.

- `npm run verify` on the fix tree ran from 2026-12-21 20:21:31 PST
  (2026-12-22T04:21:31Z) to 20:27:51 PST (04:27:51Z), exit code 0. Unit
  tests 2314 pass, 0 fail; brain 135 pass; relay 15 pass; `check:stats`
  `stats OK: 3 rules, 0 failed`; docs OK (102 documents); docs index OK (199
  entries, 77 audit/profit docs). Log `/tmp/m258-verify.log` (4085 lines, sha256
  starts `d3ec11cdbba61e2b`).
- Second clean clone `/tmp/m258-clean2` cloned at 2026-12-21 20:29:41 PST
  (2026-12-22T04:29:41Z), exit 0, checked out at
  `2e40851a6ab925aa4d95f0967c781e1997bb80fa`, exit 0, `npm ci` exit 0.
  `git status --short` was empty and only `.env.example` was present before
  install.

| Final clean-clone step at 2026-12-21 20:29 PST | Command | Exit | Output |
| --- | --- | ---: | --- |
| 1. Clean clone at new head | `npm run check:stats` | 0 | Baseline head `f399681`, figures 12 PASS, tests `unit 2272==2272 declared, 204==204 files; brain 127==127, 15==15; relay 15==15, 1==1; contracts 181==181, 16==16; audit 18==18, 1==1` PASS, addresses 1 PASS, `stats OK: 3 rules, 0 failed` |
| 2a. Remove `source` from figure `bundle-gas-bound` | `npm run check:stats` | 1 | `FAIL figures: "bundle-gas-bound" has no source` then `stats FAILED: 1 failure(s), 0 of 3 rules passed`; restored `data/stats.json: OK` |
| 2b. Lower stored `tests.unit.declared` 2272 -> 2271 | `npm run check:stats` | 1 | `FAIL tests: unit declared 2272 is above the stored baseline 2271; update data/stats.json so the count is tracked (a stored test count cannot be lowered or left stale)`; restored `data/stats.json: OK` |
| 2c. Remove one `it(` test from `tests/access.test.ts` | `npm run check:stats` | 1 | `FAIL tests: unit declared 2271 is below baseline 2272 (tests)`; restored `tests/access.test.ts: OK` |
| 3. Restored tree | `npm run check:stats` | 0 | Same PASS lines as step 1, `stats OK: 3 rules, 0 failed`; `git status --short` empty |

Logs: `/tmp/m258-clean2-stats.log`, `/tmp/m258-clean2-break-source.log`,
`/tmp/m258-clean2-break-count.log`, `/tmp/m258-clean2-break-it.log`,
`/tmp/m258-clean2-restored.log`. The closing handoff entry and task report
carry the final-tree `npm run verify` exit code after this record is added.

## 7. Limits

- Test counts are static declarations in the tree (`test(`, `it(` and Solidity
  `function test...`), not a rerun of the suites. `npm run verify` runs
  `npm test`, `brain:test`, `test:relay` and `test:contract` before
  `check:stats`.
- Contract test counts include fork suites, which only run when a fork RPC is
  set; the gate counts their declarations.
- The four arbitrage figures are copied from the recorded live read in
  `docs/ARBITRAGE.md` section 3 (2026-12-21 19:35 PST); the scan was not rerun
  for this baseline.
- The address rule still covers the one Base v4 record from m254. The mainnet
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` contract has no stored
  code-hash record in `data/executor-deployment.json`, so it is not tracked by
  the address rule.
- No secret was read or printed, no chain call was made, no deploy was run and
  no money moved.
