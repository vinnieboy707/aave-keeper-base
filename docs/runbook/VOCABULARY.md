# Runbook: vocabulary

Source: inventory `vocabulary` (40 terms). Guard: `tests/vocabulary.test.ts`.

| # | Term | Evidence |
| --- | --- | --- |
| 1 | keeper | src/keeper.ts |
| 2 | liquidator / FlashLiquidator | contracts/FlashLiquidator.sol:87 |
| 3 | RouteExecutor | contracts/FlashLiquidator.sol:688 |
| 4 | flash lender | contracts/FlashLiquidator.sol:741-751 |
| 5 | flash loan | docs/GLOSSARY.md |
| 6 | provider id | contracts/FlashLiquidator.sol:741-751 |
| 7 | liquidationCall | docs/GLOSSARY.md |
| 8 | liquidator | docs/GLOSSARY.md |
| 9 | health factor (HF) | docs/GLOSSARY.md |
| 10 | close factor | docs/GLOSSARY.md; src/liquidation-math.ts |
| 11 | liquidation bonus | docs/GLOSSARY.md; src/market.ts |
| 12 | minProfitBps | contracts/FlashLiquidator.sol; spec/keeper.spec.json |
| 13 | minProfitOverGasUsd (profit floor) | policy.json; src/profit-floor.ts:17 |
| 14 | policy | policy.json; src/policy.ts |
| 15 | owner / cold owner | docs/GLOSSARY.md |
| 16 | operator | docs/GLOSSARY.md |
| 17 | operator separation | policy.json requireOperatorSeparation; src/readiness.ts |
| 18 | dry run | src/config.ts:670 DRY_RUN |
| 19 | live mode | docs/TERMUX.md |
| 20 | allowlist / allowedPath | contracts/FlashLiquidator.sol:184,283 |
| 21 | swapTargetAllowed | contracts/FlashLiquidator.sol:184 |
| 22 | packed path | spec/keeper.spec.json swapPaths; src/route-encode.ts |
| 23 | readiness row | src/readiness.ts; scripts/preflight.ts |
| 24 | readiness line | src/phone-command.ts; docs/READINESS-BLOCKERS.md |
| 25 | file lock / state/keeper.lock | src/lock.ts |
| 26 | tip shelf / priority fee bid | src/tip-shelf.ts; src/bidder.ts; src/gas-bid.ts |
| 27 | policy state | state/policy-state.json; src/policy.ts |
| 28 | audit chain | logs/audit.jsonl; scripts/audit-verify.ts |
| 29 | ledger | state/ledger.jsonl; src/ledger.ts |
| 30 | attempt | state/attempts.jsonl; src/attempts.ts |
| 31 | watchlist / hot account | data/liquidation-scout/watchlist.json; src/hot-list.ts |
| 32 | trigger | src/triggers.ts; docs/TRIGGERS-KEEPER.md |
| 33 | push lane | src/push-lane.ts; docs/WEBHOOKS.md |
| 34 | self-repair | src/self-repair.ts; docs/SELF-REPAIR.md |
| 35 | swap pause | src/swap-pause.ts |
| 36 | kill switch / STOP | src/config.ts KILL_SWITCH_FILE; src/keeper.ts |
| 37 | transition / Worker cron | cloud-brain/wrangler.toml |
| 38 | relay token | KEEPER_WEBHOOK_TOKEN / KEEPER_TOKEN / RELAY_TOKEN |
| 39 | operator reserve MIN_SIGNER_ETH | src/config.ts; src/gas-bid.ts |
| 40 | owner rescue | src/owner-rescue.ts; scripts/rescue-tokens.ts; docs/RESCUE.md |
