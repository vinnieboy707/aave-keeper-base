<!-- living-doc: doc=maps edition=5528e9a5f76d commit=78bf7e67 date=2026-12-31 -->
# Maps — system map, file map and data flow map

Purpose: Show the system components, the file areas with counts and the data flow from detection to payout, mirror and alert.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 5528e9a5f76d

## System map

**What this means:** This section records facts read from this build so a reader can check them without opening code.

```text
chain RPC + websocket heads
  -> src/triggers.ts, src/oracle-feed.ts, src/event-feed.ts
  -> src/borrowers.ts, src/hot-list.ts, src/health-exact.ts
  -> src/policy.ts, src/profit-floor.ts, src/sizing.ts, src/caps.ts
  -> src/bundle.ts, src/bundle-preflight.ts, src/signer.ts, src/execute.ts
  -> contracts/FlashLiquidator.sol (or UniversalExecutor.sol) on chain 1 / 8453 / 42161
  -> src/payout.ts, src/ledger.ts, src/records.ts, logs/audit.jsonl
  -> scripts/db-sync.ts -> db/schema.sql mirror (Postgres / Supabase)
  -> src/webhook.ts -> deploy/relay/keeper-webhook.js -> ntfy phone topic
  -> cloud-brain/src/worker.ts cron every 5/15 min + hour:7 -> heartbeat check, brain tick, relay check
  -> scripts/serve.ts dashboard on loopback (default port 8787)
```

## File map

**What this means:** This section records facts read from this build so a reader can check them without opening code.

Counts of files per top-level area (excluding .git, node_modules, dist and build):

| Area | Files |
| --- | --- |
| `.` | 22 |
| `.agents` | 5 |
| `.claude` | 1 |
| `.eslint` | 4 |
| `.githooks` | 4 |
| `.github` | 3 |
| `.verify` | 1 |
| `cloud-brain` | 50 |
| `config` | 11 |
| `contracts` | 19 |
| `data` | 52 |
| `db` | 9 |
| `deploy` | 26 |
| `docs` | 370 |
| `docs-site` | 56 |
| `fixtures` | 16 |
| `handoff` | 2 |
| `incomplete-contract-pieces` | 4 |
| `jobs` | 8 |
| `reports` | 13 |
| `schedules` | 1 |
| `scripts` | 202 |
| `solana` | 2 |
| `spec` | 1 |
| `src` | 227 |
| `tests` | 307 |
| `tests-audit` | 1 |
| `tests-red` | 1 |

Script entry points from `package.json` (script -> first code target in its command):

| Script | Target |
| --- | --- |
| `dev` | `src/index.ts` |
| `keeper` | `src/index.ts` |
| `once` | `src/index.ts` |
| `brain:typecheck` | `cloud-brain/tsconfig.json` |
| `brain:test` | `cloud-brain/test/*.test.ts` |
| `brain:mutation` | `cloud-brain/scripts/mutation-check.mjs` |
| `brain:preflight` | `cloud-brain/scripts/preflight.ts` |
| `brain:deploy` | `cloud-brain/scripts/deploy-check.ts` |
| `brain:verify` | `(inline command)` |
| `build` | `(inline command)` |
| `typecheck` | `(inline command)` |
| `compile:contract` | `contracts/build` |
| `pretest` | `scripts/ensure-contract-artifact.mjs` |
| `test` | `(inline command)` |
| `test:red` | `scripts/red-check.mjs` |
| `test:relay` | `deploy/relay/keeper-webhook.test.mjs` |
| `test:empty` | `scripts/empty-check.mjs` |
| `test:mutation` | `scripts/mutation-check.mjs` |
| `verify` | `(inline command)` |
| `preflight` | `scripts/preflight.ts` |
| `make:trade` | `scripts/make-a-trade.ts` |
| `env:init` | `scripts/secrets.ts` |
| `secrets:import` | `scripts/secrets.ts` |
| `secrets:import:all` | `scripts/import-secrets.mjs` |
| `ready` | `(inline command)` |
| `sanctions:refresh` | `scripts/sanctions-refresh.ts` |
| `sweep` | `scripts/sweep.ts` |
| `balance` | `scripts/balance.ts` |
| `records:export` | `scripts/records-export.ts` |
| `db:migrate` | `scripts/db-migrate.ts` |
| `db:sync` | `scripts/db-sync.ts` |
| `db:check` | `scripts/db-sync.ts` |
| `supabase:check` | `scripts/supabase-sync.ts` |
| `supabase:sync` | `scripts/supabase-sync.ts` |
| `ops:monitor` | `scripts/ops-monitor.ts` |
| `ops:apply` | `scripts/ops-apply.ts` |
| `activate` | `scripts/activate.ts` |
| `telemetry` | `scripts/telemetry.ts` |
| `guide` | `scripts/guide.ts` |
| `check:agent-rules` | `scripts/check-agent-rules.mjs` |
| `check:commands` | `scripts/command-line-check.mjs` |
| `check:rule-tests` | `scripts/check-rule-tests.mjs` |
| `check:config` | `scripts/config-keys-check.mjs` |
| `check:contracts` | `scripts/contracts-check.mjs` |
| `check:contract-address` | `scripts/contract-address-check.mjs` |
| `check:criticality` | `scripts/criticality-check.mjs` |
| `check:security` | `scripts/security-check.mjs` |
| `check:secrets` | `scripts/secrets-check.ts` |
| `check:layout` | `scripts/layout-check.mjs` |
| `check:docs` | `scripts/docs-check.mjs` |
| `check:site` | `scripts/docs-site-check.mjs` |
| `check:runbook-sources` | `scripts/check-runbook-sources.mjs` |
| `check:doc-scripts` | `scripts/doc-scripts-check.mjs` |
| `check:agent-boards` | `scripts/check-agent-boards.mjs` |
| `agent:fleet` | `scripts/agent-fleet.ts` |
| `check:agent-fleet` | `scripts/agent-fleet.ts` |
| `check:error-ladders` | `scripts/check-error-ladders.mjs` |
| `agent:board` | `scripts/agent-board.mjs` |
| `solomon` | `scripts/solomon.mjs` |
| `check:swallowed-errors` | `scripts/check-swallowed-errors.mjs` |
| `check:posture` | `scripts/posture.mjs` |
| `check:proof-register` | `scripts/proof-register-check.mjs` |
| `check:fleet` | `scripts/fleet-check.mjs` |
| `check:index` | `scripts/index-check.mjs` |
| `check:queue-floor` | `scripts/queue-floor-check.mjs` |
| `check:status` | `scripts/status.mjs` |
| `check:constants` | `scripts/doc-constants-check.mjs` |
| `check:stats` | `scripts/check-stats.mjs` |
| `check:liquidation` | `scripts/liquidation-check.mjs` |
| `check:matrix` | `scripts/matrix-check.mjs` |
| `check:flash-charts` | `scripts/flash-lender-charts.ts` |
| `check:chains` | `scripts/chains-config-check.ts` |
| `check:active-listening` | `scripts/active-listening-check.mjs` |
| `check:webhook-routing` | `scripts/webhook-routing-check.mjs` |
| `check:cited` | `scripts/cited-check.mjs` |
| `check:canon` | `scripts/canon-check.mjs` |
| `check:process-order` | `scripts/process-order-check.mjs` |
| `check:money-plan` | `scripts/money-plan-check.mjs` |
| `check:api-routes` | `scripts/api-routes-check.ts` |
| `api:routes` | `scripts/api-routes.ts` |
| `ai:status` | `scripts/ai-status.ts` |
| `check:model-fallback` | `scripts/model-fallback-check.ts` |
| `model:status` | `scripts/model-providers.ts` |
| `money:capabilities` | `scripts/money-capabilities.ts` |
| `docs:gen` | `scripts/docs-gen.ts` |
| `docs:site` | `scripts/docs-site-build.mjs` |
| `site:build` | `scripts/site-build.ts` |
| `site:check` | `scripts/site-check.ts` |
| `site:serve` | `scripts/site-serve.ts` |
| `integrity` | `scripts/integrity.ts` |
| `integrity:sync` | `scripts/integrity.ts` |
| `check:spec` | `scripts/spec-check.ts` |
| `check:workflows` | `scripts/workflows-check.mjs` |
| `layout:sync` | `scripts/layout-check.mjs` |
| `audit:verify` | `scripts/audit-verify.ts` |
| `audit:seal` | `scripts/audit-seal.ts` |
| `criticality:sync` | `scripts/criticality-check.mjs` |
| `policy:check` | `scripts/policy-check.ts` |
| `analyze:live` | `scripts/live-analysis.ts` |
| `replay` | `scripts/replay.ts` |
| `scout:mainnet` | `scripts/liquidation-scout.mjs` |
| `scout:base` | `scripts/liquidation-scout.mjs` |
| `scout:arbitrum` | `scripts/liquidation-scout.mjs` |
| `watch:mainnet` | `scripts/liquidation-watch.mjs` |
| `watch:base` | `scripts/liquidation-watch.mjs` |
| `watch:arbitrum` | `scripts/liquidation-watch.mjs` |
| `dive:board` | `scripts/dive-board.mjs` |
| `watch:dive` | `scripts/watch-dive.mjs` |
| `check:dive` | `scripts/dive-board-check.mjs` |
| `living:gen` | `scripts/living-docs.ts` |
| `living:check` | `scripts/living-docs.ts` |
| `check:living` | `scripts/living-docs.ts` |
| `watch:near` | `scripts/watch-near.mjs` |
| `watch:near:alerts` | `scripts/watch-near-alerts.ts` |
| `price:ping` | `scripts/price-ping.ts` |
| `crossing:eta` | `scripts/crossing-eta.ts` |
| `crossing:watch` | `scripts/crossing-watch.ts` |
| `price:shock` | `scripts/price-shock.ts` |
| `focus:reliquidation` | `scripts/reliquidation-focus.ts` |
| `competition:mainnet` | `scripts/competition.mjs` |
| `history:indicators` | `scripts/history-indicators.mjs` |
| `history:scan` | `scripts/aave-history-scan.ts` |
| `health:sweep` | `scripts/aave-health-sweep.ts` |
| `buckets:scan` | `scripts/borrower-buckets-scan.mjs` |
| `buckets:enrich` | `scripts/borrower-buckets-enrich.mjs` |
| `buckets:quotes` | `scripts/borrower-buckets-quotes.mjs` |
| `buckets:score` | `scripts/borrower-buckets-lib.mjs` |
| `winning:scan` | `scripts/winning-contracts-scan.mjs` |
| `deploy:gate` | `scripts/deploy-gate.ts` |
| `deploy:stage` | `scripts/deploy-stage.ts` |
| `debt-loop` | `scripts/debt-loop.ts` |
| `deploy:contract` | `scripts/deploy.ts` |
| `deploy:universal` | `scripts/deploy-universal.ts` |
| `verify:universal` | `scripts/universal-verify.ts` |
| `verify:chains` | `scripts/verify-chains.ts` |
| `headstart` | `scripts/headstart.ts` |
| `headstart:go` | `scripts/headstart-go.mjs` |
| `status` | `scripts/status.ts` |
| `dash` | `scripts/dashboard.sh` |
| `serve` | `scripts/serve.ts` |
| `start` | `(inline command)` |
| `keys:check` | `scripts/keys-check.ts` |
| `oneinch:check` | `scripts/oneinch.ts` |
| `verify:contract` | `scripts/verify-contract.ts` |
| `test:contract` | `scripts/test-contract.sh` |
| `test:balance` | `(inline command)` |
| `test:review` | `scripts/test-review-idle.sh` |
| `test:audit` | `scripts/test-audit-verify.sh` |
| `test:fork` | `scripts/test-fork.mjs` |
| `check:strict` | `scripts/strict-check.mjs` |
| `check:controls` | `scripts/controls-check.mjs` |
| `check:caps` | `scripts/caps-check.ts` |
| `ledger:verify` | `scripts/ledger-verify.ts` |
| `ledger:open` | `scripts/ledger-open.ts` |
| `reconcile` | `scripts/reconcile.ts` |
| `controls:sync` | `scripts/controls-check.mjs` |
| `timeline` | `scripts/timeline.ts` |
| `check:loops` | `scripts/loops-check.ts` |
| `review:idle` | `scripts/review-idle.sh` |
| `lint:eslint` | `.verify/verify.mjs` |
| `lint` | `(inline command)` |
| `universe` | `scripts/universe.ts` |
| `pools` | `scripts/pool-scan.ts` |
| `feed` | `scripts/feed.ts` |
| `paths` | `scripts/path-scan.ts` |
| `allow:paths` | `scripts/allow-paths.ts` |
| `rescue:tokens` | `scripts/rescue-tokens.ts` |
| `set:min-profit-bps` | `scripts/set-min-profit-bps.ts` |
| `send:mainnet-gas` | `scripts/send-mainnet-gas.ts` |
| `set:operator` | `scripts/set-operator.ts` |
| `report` | `scripts/report.ts` |
| `loop` | `scripts/loop.ts` |
| `hub:enroll` | `scripts/hub.ts` |
| `hub:check` | `scripts/hub.ts` |
| `executor` | `scripts/executor.ts` |
| `executor:double-tap` | `scripts/executor-double-tap.ts` |
| `continuous:runner` | `scripts/continuous-runner.ts` |
| `watch` | `scripts/watch.ts` |
| `repair` | `scripts/repair.ts` |
| `bid` | `scripts/bidder.ts` |
| `latency` | `scripts/latency.ts` |
| `rpc:check` | `scripts/rpc-check.ts` |
| `fork:mainnet` | `scripts/fork-mainnet.ts` |
| `rehearse:first-send` | `scripts/rehearse-first-send.ts` |
| `keeper:command` | `scripts/keeper-command.ts` |
| `keeper:alive` | `scripts/keeper-alive.ts` |
| `finish:mainnet` | `scripts/finish-mainnet.ts` |
| `status:mainnet` | `scripts/mainnet-status.mjs` |
| `status:page` | `scripts/status.mjs` |
| `device:report` | `scripts/device-report.mjs` |
| `terminal:pickup` | `scripts/terminal-pickup.mjs` |
| `gate:100` | `scripts/gate-100.mjs` |
| `measure:base-venues` | `scripts/measure-base-venues.ts` |
| `time:chain-paths` | `scripts/time-chain-paths.ts` |
| `check:runbook-lock` | `scripts/runbook-lock-check.mjs` |
| `runbook:sync` | `scripts/runbook-sync.mjs` |
| `job:accountability` | `scripts/jobs.ts` |
| `job:profit-report` | `scripts/jobs.ts` |
| `live:start` | `scripts/live-start.mjs` |
| `owner:universal` | `scripts/universal-owner-setup.mjs` |
| `phone:sql` | `scripts/phone-sql.mjs` |
| `phone:jobs` | `scripts/phone-jobs.mjs` |
| `phone:live` | `scripts/phone-live.ts` |
| `stop:old-keeper` | `scripts/stop-old-keeper.mjs` |
| `universal:deploy` | `scripts/universal-deploy.ts` |
| `arb:scan` | `scripts/arbitrage-scan.ts` |
| `arb:heartbeat` | `scripts/arb-heartbeat.ts` |
| `arb:spray` | `scripts/arb-spray.ts` |
| `spray:fork` | `scripts/arb-spray-fork.ts` |
| `spray:measure` | `scripts/arb-spray-measure.ts` |
| `spray:ready` | `scripts/arb-spray-ready.ts` |
| `spray:ping` | `scripts/arb-spray-ping.ts` |
| `radar:scan` | `scripts/opportunity-radar.ts` |
| `daily:audit` | `scripts/daily-ops.ts` |
| `daily:profit-scan` | `scripts/daily-ops.ts` |
| `daily:ops` | `scripts/daily-ops.ts` |
| `daily:reconcile` | `scripts/daily-ops.ts` |
| `weekly:zip` | `scripts/daily-ops.ts` |
| `weekly:scan` | `scripts/daily-ops.ts` |
| `monthly:audit` | `scripts/daily-ops.ts` |
| `sol:scan` | `scripts/solana-scan.ts` |
| `eyes:scan` | `scripts/eyes-scan.ts` |
| `gap:watch` | `scripts/gap-watch.ts` |
| `audit:connections` | `scripts/contract-connections-read.mjs` |
| `latency:hosts` | `scripts/host-latency.mjs` |
| `discover:venues` | `scripts/venue-lender-matrix.ts` |
| `check:env-canon` | `scripts/env-canon-check.ts` |
| `check:known-errors` | `scripts/known-errors-check.ts` |
| `check:complete` | `scripts/complete-check.ts` |
| `check:profit-track` | `scripts/profit-track-check.ts` |
| `check:strict-standard` | `scripts/strict-standard-check.ts` |
| `profit:report` | `scripts/profit-report.ts` |
| `payout:report` | `scripts/payout-report.ts` |
| `integrations:status` | `scripts/integrations-status.ts` |
| `verify:strict` | `(inline command)` |
| `check:vocabulary` | `scripts/vocabulary-canon-check.ts` |
| `check:definitions` | `scripts/definitions-check.mjs` |
| `rate:budget` | `scripts/rate-budget.ts` |
| `check:rate-budget` | `scripts/rate-budget.ts` |
| `ops:self-maintain` | `scripts/ops-self-maintain.ts` |
| `check:self-maintain` | `scripts/ops-self-maintain.ts` |
| `daily:report` | `scripts/ops-self-maintain.ts` |
| `backup:run` | `scripts/ops-self-maintain.ts` |
| `restore:drill` | `scripts/ops-self-maintain.ts` |
| `quarterly:audit` | `scripts/period-reports.ts` |
| `yearly:close` | `scripts/period-reports.ts` |
| `matrix:venues` | `scripts/venue-matrix.ts` |
| `scan:lenders` | `scripts/lender-pair-scan.ts` |
| `system:one` | `scripts/system-one.ts` |
| `scout:radar` | `scripts/scout-radar.ts` |

Living docs: `docs/living/README.md`, `docs/living/schema.md`, `docs/living/workflow.md`, `docs/living/user-journey.md`, `docs/living/endpoints.md`, `docs/living/webhooks.md`, `docs/living/api-routes.md`, `docs/living/env-variables.md`, `docs/living/env-secrets.md`, `docs/living/maps.md`, `docs/living/changelog.md`, `docs/living/glossary.md`, `docs/living/policies.md`, `docs/living/known-faults.md`.

## Data flow map

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Stage | Code files | Input | Output |
| --- | --- | --- | --- |
| 1. Detect | `src/triggers.ts`, `src/event-feed.ts`, `src/oracle-feed.ts` | block head, pool logs, oracle updates | watched accounts and prices at head |
| 2. Read health | `src/borrowers.ts`, `src/health-exact.ts`, `src/market.ts` | RPC read | health factor and debt/collateral |
| 3. Decide | `src/policy.ts`, `src/profit-floor.ts`, `src/sizing.ts`, `src/caps.ts`, `src/loan-source.ts` | policy.json, state, health | candidate, size, route or refusal |
| 4. Prepare | `src/prepared.ts`, `src/prepared-routes.ts`, `src/route-plan.ts`, `src/flash.ts`, `src/bundle.ts` | funding, swap route | calldata and minimums |
| 5. Send | `src/signer.ts`, `src/execute.ts`, `src/write-path.ts` | prepared transaction, operator key | signed transaction, tx hash |
| 6. Verify and record | `src/payout.ts`, `src/ledger.ts`, `src/records.ts`, `src/fee-ledger.ts` | receipt, balance reads | payout check, audit line, ledger row |
| 7. Mirror and alert | `scripts/db-sync.ts`, `src/webhook.ts`, `deploy/relay/keeper-webhook.js` | audit chain, events | DB mirror, ntfy phone message |

Chain ids in `src/chains.ts` and config: Base 8453 (default), Ethereum mainnet 1, Arbitrum One 42161. See `docs/living/policies.md` for every policy limit that gates stage 3 and 4.
