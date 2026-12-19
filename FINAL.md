# FINAL — Draft for Chenzo to edit

This page states what the finished keeper is, so every release can be measured against it. It is a draft: every
sentence below is taken from this repository's own documents, and the file is named after each claim. Changing this
page, and the target configuration on this branch, is Chenzo's decision (`RELEASING.md`, "The `final` branch").

## Goal

An unattended Ethereum-mainnet keeper that, whenever a borrower becomes liquidatable, either executes the liquidation
inside the policy limits or records precisely why it did not, and whose quiet log always means "nothing to do", never
"something broke" (`docs/READINESS.md`, "The destination").

## Objective

The keeper is finished when every row of the definition of done in `docs/READINESS.md` has its proof:

1. The whole tree passes its gates: `npm run verify` exits 0 (`docs/READINESS.md` row 1; `AGENTS.md`, "The gate").
2. Readiness reports every named check with no FAIL line and prints the policy digest: `npm run ready`
   (`docs/READINESS.md` row 2; 40 named checks on chain 1, same page).
3. A contract is deployed, owned by the cold owner, with the operator separated (`docs/READINESS.md` row 3).
4. The source is public and matches the artifact: `npm run verify:contract` (`docs/READINESS.md` row 4).
5. The keeper reads real Ethereum mainnet state without signing: `npm run once` (`docs/READINESS.md` row 5).
6. One real liquidation is proven end to end: the `Liquidated` event, audit `sent` and `executed`, `payoutVerified`,
   and a row from `npm run records:export` (`docs/READINESS.md` row 6).
7. A human is told on the alert channel for start, send, failure and halt (`docs/READINESS.md` row 7).
8. A crash is recorded, halted and alerted (`docs/READINESS.md` row 8).
9. Seven consecutive days with no unrecorded failure: `npm run audit:verify` daily, `npm run records:export` weekly
   (`docs/READINESS.md` row 9).

## Vision

- An automatic helper that watches Aave, checks the safety rules first, borrows with a flash loan, liquidates, sells
  the collateral, repays the loan and sends the profit to the cold owner in one transaction, and otherwise does
  nothing and writes down why (`README.md`, "What it does, step by step").
- Three properties, in order: nothing moves outside policy; nothing fails silently; nothing depends on one machine
  (`docs/READINESS.md`, "The destination").
- Two wallets on purpose: the cold owner receives all profit and controls the contract; the hot operator pays gas, may
  start a liquidation and can never receive profit (`README.md`, "The two wallets").
- Practice mode (`DRY_RUN=true`) is the default; real mode is turned on only on purpose, through `keeper live`, after
  readiness passes (`README.md`, "Practice mode and real mode"; `AGENTS.md`, "Non-negotiables").
- The profit floor is a true dollar floor: net after gas at least gas cost plus `minProfitOverGasUsd` (0.01 USD), and
  the contract floor target is 1 bps (`AGENTS.md`, "The dollar profit floor (m122)").

## Definition of the finished keeper

The finished keeper is the commit on `main` where all of the following hold at once:

- the nine rows above are proven, each with the command or artifact `docs/READINESS.md` names;
- `node .agents/handoff.mjs release-check <version>` prints `ALL CHECKS PASS` with every gate in `.agents/config.json`
  on this branch, including the strictest build below (`RELEASING.md`);
- every gap in `docs/STANDARDS.md` ("Gaps, and what closes each") is closed or carries Chenzo's written decision;
- the funding decision in `docs/MAINNET-GO-NO-GO.md` reads GO.

## Strictest build

`main` is measured against today's gates. This branch adds the strictest settings the project works towards. They
are new files, new gates in `.agents/config.json` and two root-allowlist entries in `scripts/layout-check.mjs`
(`FINAL.md`, `tsconfig.final.json`); nothing else on `main` is changed by them.

| Gate | Command | Result on 2026-12-18 (claude-cloud, Node v22.24.0) |
|---|---|---|
| typecheck-final | `npx tsc -p tsconfig.final.json` | exit 2, 925 errors (see Gap to final, item 3) |
| forge-build | `forge build` | exit 127: Foundry is not installed here |
| forge-test | `forge test` | exit 127: Foundry is not installed here |
| forge-test-audit | `FOUNDRY_TEST=tests-audit forge test` | exit 127: Foundry is not installed here |
| forge-fmt | `forge fmt --check` | exit 127: Foundry is not installed here |
| slither | `slither .` | exit 127: Slither is not installed here |
| mutation | `npm run test:mutation` | exit 0: 108 mutations, every one caught (a cancelled test also exits non-zero, so item 1 can inflate this) |

`tsconfig.final.json` extends `tsconfig.json` and covers `src/`, `scripts/` and `tests/` with every strict flag:
`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
`noPropertyAccessFromIndexSignature`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`,
`noImplicitReturns`, `allowUnreachableCode: false` and `allowUnusedLabels: false`. Two of these were declined on
`main` with a reason (`docs/STRICT.md`, "Declined, with the reason"): `exactOptionalPropertyTypes` (17 errors at
decision time) and `noPropertyAccessFromIndexSignature` (178). Turning them on in the final target is a proposal for
Chenzo, not a reversal of that decision. `skipLibCheck` stays on: with it off, all 28 errors measured on 2026-12-18
are inside dependencies (`@electric-sql/pglite`, `ox`), which this repository does not own (`docs/STRICT.md` gives the
same reason).

No ESLint configuration is added: ESLint is not a dependency of this repository (`package.json`), and the repository's
own lint is `npm run lint` plus `npm run check:strict` (`AGENTS.md`, "The gate").

## Gap to final

Measured on 2026-12-18 on `claude/handoff-protocol` unless a document is named.

The complete list of every task to 100/100, scored 47/100 and verified offline with a time on every result, is
`READINESS.md` (generated 2026-12-19T04:31:26Z by Claude on `claude/kit-1.1.0` at `7eabc23`; 48 tasks, R-SEC to R-DOC).

1. `npm test` cancels 7 to 17 tests per run on Node v22.24.0 (files: `tests/fatal.test.ts`, `tests/webhook.test.ts`,
   `tests/rpc-sockets.test.ts`, `tests/bundle.test.ts`); 0 fail. Ledger item
   `unit-suite-cancelled-tests-under-node-22-24-unre` in `OPEN-WORK.json`.
2. `npm run verify` exits 1 here: it stops at `npm test`; run step by step, `npm run test:contract` also exits 1
   because Foundry is not installed. Ledger item `gate-verify-npm-run-verify-exits-1-on-this-works`.
3. The final type check fails with 925 errors with every flag on; measured one flag at a time:
   `noPropertyAccessFromIndexSignature` 811, `exactOptionalPropertyTypes` 109, `noUnusedParameters` 5,
   `allowUnreachableCode: false` 0, `allowUnusedLabels: false` 0.
4. Readiness was `FAIL 35/40` on 2026-12-17: signer key, keeper funded, roles configured, signer is the contract
   operator, keeper authorised (`docs/READINESS.md`, "Where we are now").
5. The operator held 0.00688 ETH, short of the 0.125 ETH worst-case send (`docs/READINESS.md`).
6. Funding decision: NO-GO (`docs/MAINNET-GO-NO-GO.md`).
7. The owner floor target `setMinProfitBps(1)` waits on the cold owner key and has not been sent (`AGENTS.md`).
8. Definition-of-done rows 3 to 9 need funds, a key and a channel (`docs/READINESS.md`).
9. Open standards gaps: no independent security audit, no invariant fuzzing or formal verification, coverage
   unmeasured, no release tag, manual dependency updates, single-EOA owner, finality depth undocumented
   (`docs/STANDARDS.md`, "Gaps, and what closes each").
10. No `LICENSE` file (`RELEASING.md`, check 7: Chenzo picks one).
11. `node .agents/handoff.mjs audit --all` reports 1 silent error, inside the kit's own test fixture
    (`.agents/test/handoff.test.mjs:291`); the fix belongs in the shared kit. Ledger item
    `kit-1-0-0-audit-all-flags-its-own-test-fixture`.
12. No tag exists yet, so `release-check` has no earlier release to compare with (`RELEASING.md`, check 13).

## Building final together (Claude and Freebuff)

- Each gap in "Gap to final" above is a `final-…` ledger item in `OPEN-WORK.json`, claimed on `main` by whoever takes it
  (`node .agents/handoff.mjs claim <id> --agent <a>`).
- Fixes land on `main`: Freebuff pushes them straight to `main` (the push must parse and hold no conflict markers);
  Claude opens pull requests.
- Whoever closes a gap merges `main` into `final`, updates the gap's entry with the command they ran and its result,
  and writes a handoff note for the merge.
- Freebuff checks where `final` stands with `node .agents/handoff.mjs final-pass final --agent freebuff --dry`.
- When "Gap to final" is empty, Claude runs `node .agents/handoff.mjs final-pass final --agent claude` and commits the
  passing record.
- The goal, objective and vision above stay a draft until Chenzo approves them.

## Final pass on final today

`node .agents/handoff.mjs final-pass final --agent claude --dry --list` on 2026-12-19 (kit 1.1.0, `minKill` 0.9,
`mutantsPerFile` 5, `maxTargets` 40), run with no outside network (loopback only):

```
✓ tool handoff check       broke as it should (exit 1)
✓ tool strict check        broke as it should (exit 1)
✓ tool layout check        broke as it should (exit 1)
✓ tool controls check      broke as it should (exit 1)
✓ tool criticality check   broke as it should (exit 1)
✓ tool config keys check   broke as it should (exit 1)
✓ tool docs lint           broke as it should (exit 1)
✓ tool doc constants check broke as it should (exit 1)
✗ tests unit   suite is red before anything is planted (17 cancelled tests on Node v22.24.0)
✗ tests relay  caught 3 of 5 mutants (60%, needs 90%)
✗ files do what they say  11 files state no purpose; 45 files no test names; 124 doc references point at nothing
```

The relay survivors are `deploy/relay/keeper-webhook.js:206` (`env && env.RELAY` to `env || env.RELAY`) and `:226`
(the deduped answer's `ok: true` to `ok: false`). One relay mutant (`i = i + 1` to `i = i - 1` in `same`) loops
forever and is caught only by the 600-second timeout. The unit suite's canaries, planted bugs and mutants wait for a
green baseline. Ledger items on `main`: `final-pass-unit-suite-is-red-before-anything-is-`,
`final-pass-relay-suite-catches-2-of-3-mutants`, `final-pass-11-code-files-do-not-state-their-purp`,
`final-pass-45-code-files-are-named-by-no-test`, `final-pass-131-doc-references-point-at-nothing`.
