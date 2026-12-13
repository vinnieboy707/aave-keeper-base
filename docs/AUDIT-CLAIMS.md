# The claim audit — where each documented number actually lives

A page that says 2,500 USD while `policy.json` enforces 5,000,000 is worse than no
page: an operator plans against a cap that does not exist. This audit walked every
document in `docs/` and asked one question of each claim a reader would rely on —
a limit, a threshold, a refusal, a count, an address, a command: **where is the
truth, and does it agree with the sentence?**

The rule for this pass: prefer code and maths over prose. A claim is proven by a
constant, a function, a named test or a chain read, or it is a finding. Every finding
is resolved by fixing the code so the claim becomes true, or by fixing the page so it
matches the code. Nothing is listed without one of those two.

The numbers: **420 claims checked across 47 documents, 78 findings recorded here:
73 resolved by doc, 4 by code and 1 by the first test that pinned it, none left
open.** The rows below are the findings. Claims that were already true and already
proven are counted in each group's opening line, not listed one by one.

These rows are a record of their dates. A row that calls v2 or v3 the live contract
records what was true when it was written. The live contract today is v4
`0xb157626af1AFC4438222895540Fad665D97C807d`; [CHANGELOG.md](CHANGELOG.md) carries
that entry.

## How to read a row

| Column | What it holds |
| --- | --- |
| claim | The sentence or number a reader would act on |
| source | Where the truth lives: `file:line`, a gate, or a test name |
| action | `FIXED-DOC` (page matched to code), `FIXED-CODE` (code matched to promise), `NEEDS-TEST` (true, unproven — now tested), or `OK` |
| test | The command or test that proves the claim after the fix |

## Money: policy, ledger, caps, glossary

27 claims checked. The policy table in [POLICY.md](POLICY.md) was already pinned to
`policy.json` by `tests/policy.test.ts`; everything else was prose.

| claim | source | action | test |
| --- | --- | --- | --- |
| Enforcement order put the debt and daily caps before `minBonusBps` and `maxGasUsd` | `src/policy.ts:354`, `:362`, `:370` | FIXED-DOC | `tests/policy.test.ts` |
| The order omitted `unaffordableDirect` | `src/policy.ts:317` | FIXED-DOC | `tests/policy.test.ts` |
| SYSTEM-MAP said `maxDebtToCoverUsd` 2500 and `maxDailyRepayUsd` 10000 | `policy.json`: 5000000 / 25000000 | FIXED-DOC | `check:constants` |
| SYSTEM-MAP named the refusal `collateralAssetNotAllowed` | `src/policy.ts:329` is `collateralNotAllowed` | FIXED-DOC | — |
| SYSTEM-MAP's evidence row named `src/audit.ts` | no such file; `verifyAuditChain` in `src/policy.ts:600` | FIXED-DOC | `npm run audit:verify` |
| POLICY.md's audit-event list missed `sent`, `payout`, `stale-bid`, `halted` | `src/keeper.ts:1159, 747, 1382, 1739` | FIXED-DOC | `npm run audit:verify` |
| POLICY.md said `npm run verify` is five steps | `package.json` chain | FIXED-DOC | `npm run verify` |
| Deploy funding: "the larger of 2× and the floor" | `src/funding.ts:44` — a separated owner needs 2× only | FIXED-DOC | `tests/funding.test.ts` |
| "A currency on one side is always a discrepancy" | `src/reconcile.ts:129` exempts the dust floor | FIXED-DOC | `tests/reconcile.test.ts` |
| MONEY-HANDLING-STANDARD said the gas-boundary cap is $25 | `policy.json` `maxGasUsd` is 60 | FIXED-DOC | `check:constants` |
| GLOSSARY said v1 does not use a flash loan, so the keeper must hold the debt | `policy.json` `requireFlashFunding: true`, `src/policy.ts:306` | FIXED-DOC | `tests/policy.test.ts` |
| GLOSSARY §6 cited "the APEX suite in your Drive" | no source in this tree | FIXED-DOC | — |

## Safety: controls, keys, strictness

About 200 claims checked across [SECURITY.md](SECURITY.md), [CONTROLS.md](CONTROLS.md),
[COMPLIANCE.md](COMPLIANCE.md), [STRICT.md](STRICT.md) and [KEYS.md](KEYS.md).

| claim | source | action | test |
| --- | --- | --- | --- |
| `testDoubles` is 4 | `strictness.json:15` says 15 | FIXED-DOC | `npm run check:strict` |
| `reviewedDegradations` is 80 | `strictness.json` says 107 | FIXED-DOC | `npm run check:strict` |
| "17 forge tests" behind the role and pause controls | the contract suites hold 123 test functions | FIXED-DOC | `npm run test:contract` |
| "two live-Base fork tests" | 41 fork-named cases in the same suites | FIXED-DOC | `npm run test:fork` |
| "12 prepared tests" | `tests/prepared.test.ts` has 16 | FIXED-DOC | `tests/prepared.test.ts` |
| "5 market tests" | `tests/market.test.ts` has 34 | FIXED-DOC | `tests/market.test.ts` |
| "11 sanctions tests" | `tests/sanctions.test.ts` has 8 | FIXED-DOC | `tests/sanctions.test.ts` |
| "26-check gate" for preflight | the count is not fixed; `scripts/preflight.ts` builds it at run time | FIXED-DOC | `npm run preflight` |
| "5 enforced laws" in criticality | the gate enforces six failure classes | FIXED-DOC | `npm run check:criticality` |
| KEYS.md called `0x931aD…E083` the live contract | `spec/keeper.spec.json:48` — v3 `0xe6d017…` is live | FIXED-DOC | `check:constants` |
| `npm run status` "prints the layer" each setting came from | `scripts/status.ts:11` names the variable, not the layer | FIXED-DOC | `tests/config-alias.test.ts` |

## Operations: runbooks, units, the dashboard

41 claims checked. Every command, path, unit name, variable and port in these pages
was resolved in the tree.

| claim | source | action | test |
| --- | --- | --- | --- |
| TERMUX called `0x931aD…E083` v2 the live contract | `spec/keeper.spec.json:48`, `docs/REFERENCE.md:11` | FIXED-DOC | `check:constants` |
| TERMUX quoted `READINESS: PASS 40/40` as the output shape | `scripts/preflight.ts:626` prints `passed/passed+failed` | FIXED-DOC | `npm run preflight` |
| GETTING-STARTED said preflight is 40 read-only checks | the count is built at run time | FIXED-DOC | `npm run preflight` |
| RUNBOOK-OPS did not say the user unit needs a file the user owns | `deploy/systemd/keeper-headstart.service` reads `/etc/keeper/keeper.env` | FIXED-DOC | `tests/deploy-units.test.ts` |
| REBUILD said `status` prints one line per check | `scripts/status.ts:1-20` prints settings, balances, roles, checkpoint | FIXED-DOC | — |

## Runtime: the loop, the roll, timing, incidents

63 claims checked across [LOOP.md](LOOP.md), [TIMELINE.md](TIMELINE.md),
[TIMING.md](TIMING.md), [INCIDENTS.md](INCIDENTS.md), [REPORTING.md](REPORTING.md).

| claim | source | action | test |
| --- | --- | --- | --- |
| LOOP listed four row kinds | a fifth exists: `self_repair` at `scripts/repair.ts:541` | FIXED-DOC | — |
| LOOP named an RPC `read_instructions('block_recovery')` | no such RPC; the client does a filtered GET plus `isOpenInstruction` | FIXED-DOC | `tests/loop.test.ts` |
| "29 named checks run" in the readiness phase | no constant holds 29; the names are built at run time | FIXED-DOC | `scripts/preflight.ts` |
| "7 tables" after the mirror step | `db/schema.sql` has 7; the page now names the file | FIXED-DOC | `npm run check:spec` |
| TIMING said every constant is pinned by a test | only `maxObservationLagMs` and the skew were | NEEDS-TEST → test added | `tests/timing.test.ts` "pins every documented timing constant to its value" |
| `src/loop.ts` said the row has six columns | the row has five: project, kind, severity, subject, detail | FIXED-CODE | `tests/loop.test.ts` |
| `tests/config-private-key.test.ts` "12 tests" | 26 | FIXED-DOC | that file |
| `tests/logger.test.ts` "7 tests" | 10 | FIXED-DOC | that file |
| `tests/multichain.test.ts` "7 tests" | 8 | FIXED-DOC | that file |

## Vendors: lenders, routes, the contract

27 claims checked. 16 were line numbers that had drifted.

| claim | source | action | test |
| --- | --- | --- | --- |
| The canonical contract is 1,405 lines | `wc -l` says 1,434 | FIXED-DOC | — |
| `allowedPath` at line 179 | line 184 | FIXED-DOC | `testUnallowedPathIsRefused` |
| `swapTargetAllowed` at line 182 | line 187 | FIXED-DOC | `testAudit_HostileRouteIsConfinedToTheAllowedPath` |
| Path and target checks at 386-387 | 415-416 | FIXED-DOC | same |
| The floor is taken on `covered` at line 363 | line 365 (`_profitFloor` at 391) | FIXED-DOC | `testForkAavePremiumIsPulledAndNotApprovedAfterwards` |
| Proceeds are a balance delta at 327-347 | 370-374 | FIXED-DOC | same |
| `_pulls` names Morpho at 1250 | 1283 | FIXED-DOC | `testMorphoIsRepaidByAnAllowanceThatIsRevoked` |
| The allowance is revoked at 932 | 967 | FIXED-DOC | same |
| The V4 partial fill is fixed at 1047 | `unlockCallback` at 1076 | FIXED-DOC | `testV4PartialFillLeavesNoOpenDelta` |
| The V3 factory check is at 1164 | `_validateRoute` at 1193 | FIXED-DOC | `testRefusesAV3FlashPoolFromAnotherFactory` |
| The sender is checked before the hash at 977 | 1007 | FIXED-DOC | `testTheV3CallbackRefusesAStrangerBeforeItTouchesTheHash` |
| Length checks at 320 and 965 | 325 and 994 | FIXED-DOC | `testVaultWithNoFeeArrayIsRefused` |
| The V4 delta sign check at 1047 | 1106 | FIXED-DOC | `testRefusesAV4LegWhoseDeltaSignIsWrong` |
| `amounts[0] != p.debtToCover` at 321 | 326 | FIXED-DOC | `testVaultAmountMismatchIsRefused` |
| `RouteExecutor` runtime 20,744 B, margin 3,832 B | `forge build --sizes`: 21,428 B, margin 3,148 B | FIXED-DOC | — |
| The unoptimised build is 33,404 B | 34,667 B | FIXED-DOC | — |
| `FlashLiquidator` builds to 7,385 B | 7,385 B is the deployed v1; this source builds to 7,638 B | FIXED-DOC | `docs/CONFORMANCE.md` part 4 |

## Plan: readiness, activation, the dated measurements

42 claims checked. Every count was re-derived and every chain number re-read on
12 Dec 2026.

| claim | source | action | test |
| --- | --- | --- | --- |
| Readiness is 40/40 | `npm run preflight` prints `22/29 (9 skipped)` | FIXED-DOC | `npm run preflight` |
| Preflight is 39/40 | the same run | FIXED-DOC | `npm run preflight` |
| The policy digest is `c14b186c7be1` | `npm run policy:check` prints `a708cb9f3c83` | FIXED-DOC | `npm run policy:check` |
| "23 rules" | 23 limits and a `version` key | FIXED-DOC | `tests/policy.test.ts` |
| v2 holds a 300 bps floor | chain read 12 Dec: 10 on v2 and v3 | FIXED-DOC | `check:constants` |
| The owner holds 0.00494 ETH and the operator 0.011532 | chain read: 0.004913 and 0.011511 | FIXED-DOC | chain read |
| The per-trade cap is $2,500 and the daily cap $10,000 | `policy.json`: 5,000,000 and 25,000,000 | FIXED-DOC | `check:constants` |
| "17 Forge tests; 2 fork tests" | 109 `function test` across 11 files | FIXED-DOC | `npm run test:contract` |
| "9 keystore tests" | `tests/signer.test.ts` holds 27 | FIXED-DOC | that file |
| "$2,500 cap" and "5% floor" as current numbers | v1-era values, now dated in the page | FIXED-DOC | `npm run policy:check` |
| The live contract is v2 | v3 `0xe6d017…` is live | FIXED-DOC | `check:constants` |

## Cross-document drift and the gate itself

These are the findings no single page could own.

| claim | source | action | test |
| --- | --- | --- | --- |
| `docs/INDEX.md` said CI's "last two runs at `startup_failure`" | [CI.md](CI.md): a job is created and no runner takes it | FIXED-DOC | — |
| README said "704 tests", AGENTS.md "476 unit tests", STANDARDS.md "350", CONFORMANCE.md "468" | `npm test` printed 877 at this commit | FIXED-DOC — no page states a count now; each points at the command | `npm test` |
| AGENTS.md's integration registry had no row for loop, executor, rpc-pool, watch, self-repair or the workflow gate | the features exist and are gated | FIXED-DOC | `AGENTS.md` |
| `docs/CI.md` step 2 printed the whole JSON body instead of a version | `sed` without `-n` and `/p` prints every line | FIXED-DOC — `sed -nE ... p` | run on compact and pretty JSON |
| `docs/CI.md` step 5's token pattern expected compact JSON | the API answers with a space after the colon | FIXED-DOC — `grep -o` and `cut` | run on both shapes |
| `docs/CI.md` said Node 22 is needed | `package.json` `engines.node` is `>=20.6` | FIXED-DOC | `check:constants` |
| `docs/CI.md`'s run table stopped at the run before the page shipped | run `48994661253` for `e804529` | FIXED-DOC | GitHub API |
| `docs/SELF-REPAIR.md`: the `prune_logs` row sat outside its table | five rules, one table | FIXED-DOC | this page renders |
| `docs/SELF-REPAIR.md` said "three laws" above a four-row table | `tests/swap-pause.test.ts` has four | FIXED-DOC | that file |
| `docs/SELF-REPAIR.md` omitted `rule_off` and `no_channel` | `src/self-repair.ts:263` and `:488` | FIXED-DOC | `check:constants` |
| `.env.example`, `src/config.ts:371` and `src/market.ts:36` called v2 the live contract | v3 is live, v2 superseded | FIXED-CODE | `check:constants` |
| `check:workflows` let a YAML list `runs-on:` through | `- self-hosted` is a hardcoded label too | FIXED-CODE | `tests/workflows-check.test.ts` "a runs-on written as a list fails the gate" |
| `check:workflows` numbered two rules "6" | rule order | FIXED-CODE | — |

## The guard this pass added

`npm run check:constants` reads `data/doc-claims.json` and fails in two cases: a
documented value that differs from its source, and a claim the page no longer
states (a row that matches nothing is coverage that has quietly gone away). Its
proof is `tests/doc-constants.test.ts`, which drifts one pair in a fixture
repository and requires exit 1 with both values named.

Policy numbers are compared against `policy.json`; addresses, refusal codes and the
version floor are matched literally against the file that owns them. The register is
data, so adding a claim is one row, not one more script.

## What this pass could not resolve

1. **The Forge suites were not re-run.** No `forge` on this host, so the 73-of-73 and
   the fork counts stay as dated readings from a host that had it.
2. **Chain reads are dated, not live.** Balances, bytecode sizes and `minProfitBps`
   were read on 12 Dec 2026 and the pages say so. They are true at that block, and
   nothing here can keep them true.
3. **CI is still not evidence.** No run has ever executed a step; [CI.md](CI.md) says
   so and the last run failed with a job no runner took.
4. **The shared `project_events` table is not in this tree.** LOOP.md describes the
   schema the other projects own; neither the code nor the doc can prove it here.
