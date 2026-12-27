# Fire guardrails (m374)

Chenzo's order, 2026-12-26 20:19 PST: "once it's burning we want to protect it
and keep it burning we need policies and parameters and rules to enforce this
end to end".

Ten rules protect a burning keeper. Every rule has one name, one value with its
source and California read time, the code that enforces it, what happens on a
trip, and a test that fails when the rule is removed. When a number or a read is
missing, the rule refuses; it never invents a value or treats a failed read as
zero.

Source: `src/fire-guardrails.ts`. Gate: `npm run check:active-listening`.
Tests: `tests/fire-guardrails.test.ts`, `tests/continuous-runner.test.ts`,
`tests/runner-health.test.ts`. Red proofs: `docs/TEST-RED-PROOFS.md` rows
376 to 385.

| # | Rule | Value and source (California read time) | Code | On trip | Test |
| --- | --- | --- | --- | --- | --- |
| 1 | Wallet floor | One live gas attempt: `walletBalanceUsd >= gasPerAttemptUsd`; live gas read, no fixed dollar floor (read 2026-12-26 22:10 PST) | `src/runner-health.ts` `evaluateRunnerHealth`; `src/fire-guardrails.ts` `walletFloorRefusal`; `src/continuous-runner.ts` dead branch | State `dead`; no quote, dry run or submit; report to Chenzo once and stop | `tests/runner-health.test.ts`; `rule 1 ...` in `tests/fire-guardrails.test.ts` |
| 2 | Per-attempt and daily gas caps | Per-attempt `min(maxGasUsd 300 USD, operator ceiling 150 USD, operator balance)`; daily `min(maxDailyGasUsd 1000 USD, operator ceiling 150 USD, operator balance)`. Policy `policy.json` read 2026-12-21 PT; Chenzo order 150 USD ceiling 2026-12-26 20:19 PST | `evaluateGasCaps`; `src/continuous-runner.ts` before dry run and submit | Refuse `gas_cap` or `daily_gas_cap`; no dry run and no send; back off and halve size | `rule 2 ...`; `continuous runner refuses ...` |
| 3 | Loss streak breaker and pair blacklist | `N=3` consecutive reverts on one route (`policy.maxConsecutiveFailures` 3, `policy.json` read 2026-12-21 PT); route cold for its existing rule backoff 1 to 60 minutes and at least 1 minute (`src/revert-taxonomy.ts`, read 2026-12-26 22:10 PST); a second cold trip blacklists the pair until Chenzo clears it | `applyLossStreak`; `clearLossStreak`; `src/continuous-runner.ts` refusal path and `findEligible` | Route goes cold; second trip sets `pairBlacklist`; no quote or send for a blacklisted pair | `rule 3 ...`; `continuous runner makes a route cold ...` |
| 4 | Size discipline | `size <= min(poolDepthUsd * depthShareBps 5000/10000, lenderLimitUsd) * sizeMultiplier`; halve to `0.5` while hurting; restore `2x` capped at `1` only after a verified winning receipt. `depthShareBps` 5000 from `src/config.ts` (measured-depth comment, 2026-12-10); `sizeFactor` 0.5 from `src/revert-taxonomy.ts` | `evaluateSize`; `restoreSizeAfterWin`; `src/continuous-runner.ts` before dry run and success path | Refuse `size_limit`; no dry run and no send; missing depth or lender limit refuses | `rule 4 ...`; `continuous runner stops on kill switch ...` |
| 5 | Price freshness and two-block agreement | Two reads at different blocks; each age `<= 4000 ms` (`TIMING.maxObservationLagMs`, Base block 200 ms, `src/timing.ts`, read 2026-12-26 22:10 PST); net gap `<= 100 bps` (`policy.maxSlippageBps` 100, read 2026-12-21 PT); both nets clear every fee and the profit bar; stale or missing read time puts the pair on hold 5 minutes | `evaluatePriceFreshness`; `src/continuous-runner.ts` quote path | Refuse `stale_feed` or `quote_inconsistent`; pair is on hold; no dry run or send | `rule 5 ...`; `the runner requires exactly two fresh quotes ...` |
| 6 | Allowlist and owner-only profit | `routeAllowed`, `lenderAllowed`, `lenderDocsIngested` and `forkDryRunPassed` all true; `profitRecipient` equals the owner wallet; a new route stays blocked until lender docs are ingested and a fork dry run passes. Sources: `contracts/FlashLiquidator.sol`, `src/allow-paths.ts`, `docs/ALLOW-PATHS-MAINNET.md`, `scripts/fork-mainnet.ts` (read 2026-12-26 22:10 PST) | `evaluateAllowlist`; `src/continuous-runner.ts`; receipt owner check | Refuse `allowlist_refused`; no dry run and no send; an unknown flag refuses | `rule 6 ...`; `continuous runner refuses a disallowed route ...` |
| 7 | Money moves stay Chenzo's | Owner command, contract change or spend needs `--confirm`, `chenzoConfirmed=true`, `allowSubmit=true` and `DRY_RUN=false`; `--dry-run` always refuses. Chenzo order 2026-12-26 20:19 PST; existing `ownerCallDryRun` in `src/allow-paths.ts` | `evaluateMoneyMove`; `src/continuous-runner.ts` Chenzo gate; `scripts/continuous-runner.ts` `--confirm --chenzo-yes`; `src/allow-paths.ts` | Refuse `chenzo_gate`; no sign, send or contract change; dry run stays the default | `rule 7 ...`; `rule 10 ...` |
| 8 | Kill switch and host faults | STOP file, `hostFailure`, `rateLimited`, heartbeat age above `30000 ms` or missing heartbeat trips the switch. `killSwitchEngaged` in `src/policy.ts`; `ACTIVE_LISTENING_MAX_AGE_MS` 30000 in `src/active-listening.ts` (read 2026-12-26 22:10 PST) | `evaluateKillSwitch`; `src/continuous-runner.ts` checked every cycle and every loop pass; `scripts/continuous-runner.ts` STOP and heartbeat wiring | Code `kill_switch`; stop firing at once; leave positions untouched; no quote, dry run or submit | `rule 8 ...`; `continuous runner stops on kill switch ...` |
| 9 | Alive, hurting and dead | Alive: window net positive and loss share under 20% hurting share. Hurting: net not positive or loss share at or above 20% while gas can be paid. Dead: wallet `<= 0` or below gas for one attempt. `src/runner-health.ts` `DEFAULT_HURTING_LOSS_SHARE` 0.2 (read 2026-12-26 22:10 PST) | `src/runner-health.ts`; `src/continuous-runner.ts` `refreshHealth` and `reportDeadIfNeeded` | Dead stops and reports once; hurting halves size; alive restores size after a measured win | `rule 9 ...`; `tests/continuous-runner.test.ts` health cases |
| 10 | No silent failure | Every fault is logged `FAILED`; every failed attempt writes code, reason, rule, item, pair and time to a failure record. `scripts/strict-check.mjs` requires zero silent catches; `state/runner/failures.jsonl` writer in `scripts/continuous-runner.ts` (read 2026-12-26 22:10 PST) | `failureRecordFor`; `ruleForOutcome`; `src/continuous-runner.ts` refusal and failed-submit paths; `scripts/continuous-runner.ts` `recordFailure` | `FAILED` line and JSONL record; no refusal is hidden as zero or success | `rule 10 ...`; `tests/strict-check.test.ts` |

## Red and green proof

Each row 376 to 385 in `docs/TEST-RED-PROOFS.md` records one rule removed from
the code, the guarding test command that exited 1, the byte-identical restore,
and the same command that exited 0. `docs/KNOWN-ERRORS.md` rows KE-376 to
KE-385 name the guarding test for each row.

## Values that refuse instead of guessing

- Operator balance or gas read missing or non-finite: `gas_cap` refusal.
- Pool depth or lender limit missing: `size_limit` refusal.
- Quote read time missing or older than 4000 ms: `stale_feed`, pair on hold.
- Allowlist, lender docs or fork dry run flag missing: `allowlist_refused`.
- Heartbeat missing: kill switch trips.
- A failed read is FAILED and never zero; `npm run check:strict` fails on a
  silent catch.
