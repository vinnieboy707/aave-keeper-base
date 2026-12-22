# Unguarded faults in docs, scripts, plans and pages (m281, 2026-12-22)

[← docs map](../INDEX.md)

Read time: 2026-12-22 05:26:51 PST, refreshed 2026-12-22 06:02:53 PST (America/Los_Angeles). Branch:
`freebuff/e28858df085837b27b42784e` at `5e3fcb9` plus this task's changes. No
money path, no key, no deploy and no contract was touched.

Sources read: my m276 report (chat record: the onboarding page had no test on
the active branch; m278 fixed that) and every report in `docs/audit/`. A fault
was counted only when the wrong text or file is in the current tree and no test
or gate fails when the fault comes back.

## 1. Fault list (fault | file | exact check)

Faults fixed and now guarded:

| # | Fault | File | Exact check that catches it |
| --- | --- | --- | --- |
| 1 | Five links use `href="CLOSURE-2026-12-21.md"` (resolves to the missing `docs/CLOSURE-2026-12-21.md`, not `docs/audit/CLOSURE-2026-12-21.md`) | `docs/onboarding.html` lines 352, 412, 516, 579, 683 | `every relative link in docs/onboarding.html resolves to a real file`: every relative `href` must exist under `docs/` |
| 2 | The footer links `m266-gap-closure-2026-12-22.md`, which exists only on the old branch `freebuff/5a81bbb1ee2aebaff7c0a30b` | `docs/onboarding.html` line 683 | same link test; `every docs/audit path named in a test file exists` covers the test files |
| 3 | A test comment names `docs/audit/m270-gap-closure-2026-12-22.md`, which does not exist on this branch | `tests/phone-steps-fixes.test.ts` line 279 | `every docs/audit path named in a test file exists`: every `docs/audit/*.md` path named in `tests/*.test.ts` must resolve |
| 4 | `bark` said to revert when a partial liquidation would leave a dusty vault; `dog.sol` sets `dart = art` and liquidates the whole vault (m167 finding 4) | `docs/research/maker-sky-liquidations-2026-12-19.md` | `maker-sky research doc keeps the corrected dusty-vault, take, auth, S4, S6 and S11 wording` |
| 5 | `take` said to revert when the remaining `tab` is below `chost`; it blocks a partial buy only at or below `chost` (m167 finding 7) | same | same test |
| 6 | `bark` auth attributed to S8 `clip.sol`, which has no `bark`; S7 `dog.sol` confirms it (m167 finding 5) | same | same test |
| 7 | S4 guide said to configure a keeper per ilk for `clip` or `flip`; S4 names `flip`, `flap` and `flop` only (m167 finding 3) | same | same test |
| 8 | S6 grouped with the 1,000 to 1,130 DAI example; S6's own example is 100 DAI to 113 DAI (m167 finding 6) | same | same test |
| 9 | "7 of the 100 chunks failed" re-read through mevblocker could not be reproduced; the re-scan read 42 chunks through flashbots and 58 through mevblocker (m167 finding 8) | same | same test |
| 10 | `Debt (DAI)` printed `Art` alone for 12 of 32 rows; true debt is `Art × rate` (m167 finding 1) | same, tables 2.1 and 2.2 | `maker-sky research doc keeps the true debt values from the m167 audit table`: all 12 rows must show the audit's true debt and not the old `Art` value |
| 11 | The UniversalExecutor docs, onboarding card and deploy script header told the owner to run `npm run deploy:universal` (the FlashLiquidator prepare-only plan) instead of `npm run universal:deploy` | `docs/UNIVERSAL-EXECUTOR.md:46,53,65`, `docs/RUNBOOK.md:735-736`, `docs/onboarding.html:581`, `scripts/universal-deploy.ts:5-6` | `UniversalExecutor deploy docs and script header name npm run universal:deploy, not the FlashLiquidator plan command`: package.json script map plus four files must give `universal:deploy`; the runbook may name `deploy:universal` only as the separate FlashLiquidator plan |
| 12 | `UNIVERSAL-CONTRACT.md` said `FlashLiquidator.sol` is 2,065 lines and 90,123 bytes (now 2,075 and 90,691), `UniversalLiquidation.t.sol` has 35 unit tests (now 38) and `chains-config.test.ts` has 23 tests (now 24) | `docs/UNIVERSAL-CONTRACT.md:17,197,211` | `UNIVERSAL-CONTRACT.md source size and test counts match the files`: count lines and bytes of the Solidity source, `function test` cases and `it(` cases, and assert each stated number |
| 13 | The m243 audit found wrong names (`setLender`, `setAllowedCall`, `transferOwnership`) in the deploy plan Step 1 call table; m247 corrected the text but no test kept them out | `docs/UNIVERSAL-DEPLOY-PLAN.md` Step 1 table | `UNIVERSAL-DEPLOY-PLAN.md step 1 lists only real FlashLiquidator calls and never the old wrong names`: every call in the table must be a `function` in `contracts/FlashLiquidator.sol` and the three old names must be absent |
| 14 | `scripts/check-runbook-sources.mjs` ran in `verify` with no test of its refusal paths; a blank source, a non-California time or a missing Source column could stop failing and every test would pass | `scripts/check-runbook-sources.mjs` | `check-runbook-sources fails on a blank source, a wrong time and a missing Source column; a valid table passes`: runs the gate on temp fixture tables and asserts exit 0 for a valid table and exit 1 for each bad table and a missing file |

All tests above live in `tests/doc-constants.test.ts`. `npm test` is
`node --import tsx --test tests/*.test.ts`, so the file, and its new tests, run
under a plain `npm test` with no extra wiring.

## 2. Red then green proof

Each row: the fault was put back, the focused command ran (red), the file was
restored from `/tmp/m281-bak-<name>`, and the same command ran again (green).
`safe sha256` means the restored file hash equaled the hash before the break.
Focused command for every row:
`node --import tsx --test --test-name-pattern='<pattern>' tests/doc-constants.test.ts`.

| # | Fault put back | Red exit | Red first assertion | Green exit | sha256 equal |
| --- | --- | ---: | --- | ---: | --- |
| 1 | `href="audit/CLOSURE-2026-12-21.md"` changed to `href="CLOSURE-2026-12-21.md"` | 1 | `docs/onboarding.html has relative links to missing files: CLOSURE-2026-12-21.md` | 0 | yes |
| 3 | test comment restored to `docs/audit/m270-gap-closure-2026-12-22.md` | 1 | `tests name audit docs that do not exist: phone-steps-fixes.test.ts: docs/audit/m270-gap-closure-2026-12-22.md` | 0 | yes |
| 4 | dusty-vault sentence restored | 1 | `bark must say a dusty leftover vault is liquidated whole, not that it reverts` | 0 | yes |
| 5 | `take` chost sentence restored | 1 | `take must say a partial buy is blocked only at or below chost` | 0 | yes |
| 6 | S8 `bark` attribution restored | 1 | `bark auth must be attributed to S7 dog.sol` | 0 | yes |
| 7 | S4 `clip or flip` sentence restored | 1 | `the S4 guide must say it never names clip` | 0 | yes |
| 8 | 1,000 DAI example grouped with S6 restored | 1 | `the S6 example must be 100 DAI to 113 DAI` | 0 | yes |
| 9 | `7 of the 100 chunks failed` sentence restored | 1 | `the re-scan must record 58 chunks through mevblocker` | 0 | yes |
| 10 | ETH-A debt changed back to `106,533,866` | 1 | `ETH-A must show true debt 150,105,227 DAI, not Art alone` | 0 | yes |

Second pass (faults 11 to 14), focused command
`node --import tsx --test --test-name-pattern='<pattern>' tests/doc-constants.test.ts`:

| # | Fault put back | Red exit | Red first assertion | Green exit | sha256 equal |
| --- | --- | ---: | --- | ---: | --- |
| 11 | onboarding card command changed back to `npm run deploy:universal -- --confirm` | 1 | `the deploy-universal card must use npm run universal:deploy -- --confirm` | 0 | yes |
| 12 | `38 unit tests` changed back to `35 unit tests` | 1 | `UNIVERSAL-CONTRACT.md must state the current UniversalLiquidation.t.sol test count: 38` | 0 | yes |
| 13 | plan Step 1 row 8 changed to `setLender(address)` | 1 | `UNIVERSAL-DEPLOY-PLAN.md names setLender, which is not a function in contracts/FlashLiquidator.sol` | 0 | yes |
| 14 | `check-runbook-sources.mjs` blank-source refusal changed to `source === 'NEVER'` | 1 | `The input did not match the regular expression /row has no source/` | 0 | yes |

First pass: fault 2 shares the link test with fault 1 and the test file check with fault 3.
Red logs: `/tmp/m281-red-<name>.log`; green logs: `/tmp/m281-green-<name>.log`
(not tracked). On the restored tree the full file ran exit 0 with 31 tests.

## 3. Faults still unguarded, and why

| Fault | File | Why no guard yet |
| --- | --- | --- |
| Two references name `docs/audit/edge-function-drift-2026-12-19.md`, which is not in this repository | `docs/supabase-gap-2026-12-20.md` lines 85 and 254 | The artifact belongs to the companion `chronos-console` repository; this task did not read that repository and must not invent a path or a replacement |
| The address rule in `check:stats` holds a code-hash record only for the Base v4 contract, not the live mainnet contract | `data/stats.json`, `scripts/check-stats.mjs` (m258 limit) | A record needs a fresh `eth_getCode`, block hash and read time; an offline test cannot prove it without a chain read |
| The m254 record still says `check:stats` has 3 rules and 1 address record; it now has 4 rules and a 31,742-address provenance rule | `docs/audit/m254-check-stats-gate-2026-12-22.md` | It is a dated audit snapshot later superseded by m258 and m265; editing a historic record or guarding every old snapshot is not sound |
| The S11 source register row keeps the original read times (06:29:42 and 06:43:20 PST) that m167 finding 8 could not confirm | `docs/research/maker-sky-liquidations-2026-12-19.md` source register | No second clock evidence exists; the corrected body states the finding |
| The constructor labels in the plan drop the trailing underscore (`owner` against `owner_`); no functional effect | `docs/UNIVERSAL-DEPLOY-PLAN.md` lines 51-57 (m243 M5) | Naming only; the deploy tool encodes from the artifact ABI, and no test fails when the label changes |
| ~~`keeper status` prints `operator expected ... (rotation target; NOT the operator yet)` when the `operator()` read fails; m238 finding 3 was never fixed~~ **CLOSED (m298, 2026-12-22)** | `src/phone-command.ts` `formatOperatorStatus` | Fixed: when `onChain` is undefined the rotation note reads `rotation state unknown — operator() read FAILED` and never `NOT the operator yet` or `rotation is done`. Guarded by `tests/keeper-command.test.ts` test `marks the rotation state unknown when the operator() read FAILED, not NOT the operator yet`: red exit 1 with the old text (`AssertionError`: did not match `/operator expected : 0x7e0E.*rotation state unknown — operator\(\) read FAILED/`, actual `NOT the operator yet`), restored green exit 0 (sha256 equal). `npm test` exit 0; `npm run verify` exit 0. |
| ~~`scripts/security-check.mjs`, `scripts/check-agent-rules.mjs` and `scripts/check-rule-tests.mjs` run in `verify` but have no test that runs their refusal paths on broken fixtures~~ **CLOSED (m295, head `9baeb27`, 2026-12-22)** | `scripts/security-check.mjs`, `scripts/check-agent-rules.mjs`, `scripts/check-rule-tests.mjs` | Closed by m295: `tests/security-check.test.ts`, `tests/check-agent-rules.test.ts` and `tests/check-rule-tests.test.ts` run each gate on a broken temp fixture (red exit 1 each: `src/key.ts contains something shaped like a private key`; `AGENTS.md:3: points at docs/skills/NOPE.md, which does not exist`; `docs/skills/rule-tests.json: R1: no test`) and on this repository (green exit 0 each). Wired into `scripts/loops-check.ts`, `criticality.json` and `data/stats.json`; `npm run verify` exit 0. |
