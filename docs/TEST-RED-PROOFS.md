# Test red proofs

Eight guard proofs, recorded on 16 December 2026. For each guard, break the
guarded thing, run its test, record the red line, restore the file, and run the
test green again. The tree is clean after each restore.

| Guard | Break | Red test output | Green rerun |
| --- | --- | --- | --- |
| Swap pause block | Replaced `readSwapPause()` in `src/keeper.ts` with a fixed no-pause value | `AssertionError: src/keeper.ts must consult the swap pause` | `tests/swap-pause.test.ts`: 4 pass, 0 fail |
| Readiness gate on start | Changed the `start` case in `scripts/keeper-command.ts` to call `launchKeeper('dry')` directly | `AssertionError: keeper start goes through the readiness recheck` | `tests/keeper-command.test.ts`: 36 pass, 0 fail |
| Standards hash guard | Appended `tamper` to `docs/standards/DEFINITIONS.md` | `AssertionError: ../docs/standards/DEFINITIONS.md differs from the recorded SHA-256; copy the root standard file again` | `tests/standards-hash.test.ts`: 4 pass, 0 fail |
| Closed-finding doc gate | Added `H-1` as an open row in `docs/AUDIT-RESOLUTION.md` | `docs/AUDIT-RESOLUTION.md:51: finding H-1 is already closed in its source audit and must not be listed as open` | `tests/doc-constants.test.ts`: 8 pass, 0 fail |
| Runbook mentions Termux files | Removed the `src/keeper-repair.ts` line from `docs/RUNBOOK.md` | `docs/RUNBOOK.md:1: does not name src/keeper-repair.ts` | `tests/doc-constants.test.ts`: 8 pass, 0 fail |
| Paused contract halts sends | Bypassed the `input.contractPaused` check in `src/keeper-repair.ts` (`if (false)`) | `AssertionError: contract_paused must pause sends` | `tests/keeper-repair.test.ts`: 6 pass, 0 fail |
| Changed operator halts sends | Bypassed the `!input.operatorMatches` check in `src/keeper-repair.ts` (`if (false && !input.operatorMatches)`) | `AssertionError: operator_mismatch must pause sends` | `tests/keeper-repair.test.ts`: 6 pass, 0 fail |
| Runbook names every npm script (rule 12, `scripts/docs-check.mjs:349-357`, 16 December 2026) | Removed rule 12 from `scripts/docs-check.mjs` and ran the new test | `AssertionError: an npm script missing from the runbook must fail, not warn` | `tests/doc-constants.test.ts`: 12 pass, 0 fail |
