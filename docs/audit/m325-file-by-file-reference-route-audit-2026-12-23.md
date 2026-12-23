# m325 file-by-file reference and route audit (2026-12-23)

[← docs map](../INDEX.md)

This audit covers every source file, TypeScript definition and type reference,
every relative import, every route and the four chains (Ethereum mainnet chain
1, Base chain 8453, Arbitrum One chain 42161 and Solana mainnet-beta). It is
read-only: no key was read or printed, no money moved, no transaction was signed
or sent, and the contract, the deploy gate and the fee rules were not touched.

Branch: `freebuff/e28858df085837b27b42784e`. Rebase first: `git fetch origin &&
git pull --rebase --autostash origin freebuff/e28858df085837b27b42784e` answered
`Already up to date.` at `fd5fc99`. Live chain reads in this audit: read
2026-12-23T19:06:53Z (2026-12-23 11:06:53 PST).

## 1. Result

- **Source files and types.** 312 runtime source files and 237 test files are
  listed in Appendix A. 157 TypeScript files export 886 interface, type, enum or
  class names (Appendix A.3); every `.d.ts` file is listed there too. Every
  relative import in `src/`, `scripts/`, `cloud-brain/src/`,
  `cloud-brain/scripts/`, `cloud-brain/test/`, `deploy/` and `tests/` resolves
  to an existing file after the fixes in section 2. `npm run typecheck` and
  `npm run brain:typecheck` pass; their exit codes are in section 7.
- **Duplicates and renames.** No two tracked source files have the same content.
  No ambiguous duplicate source module was found, so there was nothing to merge
  or rename. One stale, unreferenced Next.js type file (`instruments/next-env.d.ts`)
  was deleted. The only relay route that existed as a handler but was not
  registered (`GET /errors`) was registered in the reference dispatcher.
- **Routes.** Every documented Cloud Brain, Cloud Brain provider, relay and
  dashboard route has a registered handler branch and a working response. The
  relay dispatcher and the dashboard server are exercised by runtime requests in
  the new test; an unknown path answers 404 on all surfaces. Section 4 lists
  every route.
- **Chains.** Ethereum mainnet PASSED the reference, config, RPC and route
  audit. Base, Arbitrum and Solana are marked FAILED with their reasons in
  section 5. A PASSED chain here means the audit checks passed; no live send was
  part of this task.

## 2. Reference mismatches found and fixed

| # | Mismatch | Where | Fix | State |
| --- | --- | --- | --- | --- |
| 1 | `instruments/next-env.d.ts` imported `./.next/dev/types/routes.d.ts` and `./.next/dev/types/root-params.d.ts`; neither file exists, no file references this stale Next.js type file | `instruments/next-env.d.ts` lines 3-4 | Deleted the stale file (no unique working code) | FIXED |
| 2 | Six stale citations in the Arbitrum chain config: `src/chains.ts:192 (pool)` (twice), `src/chains.ts:195 (Balancer V2 Vault comment)`, `src/chains.ts:199` (factory), and the constructor-word citations `docs/audit/contract-verify-plan-2026-12-20.md:142`, `:143` and `:142-143` | `config/chains/arbitrum.json` | Corrected to `src/chains.ts:198 (pool)`, `:202 (balancerVault)`, `:206 (swapFactory)`, and `docs/audit/contract-verify-plan-2026-12-20.md:141`, `:142`, `:141-142` | FIXED |
| 3 | Relay `GET /errors` handler existed in `deploy/relay/errors-route.js`, but `relayFetch` registered only `/keeper` and `/status`; `/errors` answered 404 | `deploy/relay/keeper-webhook.js` `relayFetch` and `relayStatus`; `docs/API-CLIENTS.md` | Imported the sibling `errorsRoute` and `ERRORS_PATH`; registered `/errors`; added `/errors` to the status route list; added `deploy/relay/keeper-webhook.d.ts`; updated the API client row | FIXED |
| 4 | `docs/ERROR-LADDERS.md` cited `deploy/relay/errors-route.js:60` for the order change (the change is on line 61), and cited `deploy/relay/errors-route.test.mjs`, which is not a file in this repo | `docs/ERROR-LADDERS.md` fault table and Proof paragraph | Corrected to `deploy/relay/errors-route.js:61` and `tests/errors-route.test.ts` | FIXED |
| 5 | `docs/CHANGELOG.md` m262 entry named the same missing test path | `docs/CHANGELOG.md` line 405 | Corrected to `tests/errors-route.test.ts` | FIXED |
| 6 | 67 backticked repository-looking path mentions in historical audits, red-proof rows, explanatory notes and Cloud Brain notes point at files that do not exist in this tree (examples: removed `src/audit.ts`, red-proof fixture `scripts/missing.ts`, Cloud Brain `src/worker.ts` written relative to `cloud-brain/`) | Appendix B | Reported and left unchanged: none is a source import, route or script reference, and historical audit text is kept intact | REPORTED |

No other relative import, package import, script target or route reference was
missing. The `.agents/test/handoff.test.mjs` fixture imports (`../lib/add.mjs`,
`../lib/weak.mjs`, `../lib/more.mjs`) are intentional temporary test fixtures,
not source references. `tests/finish-mainnet.test.ts` and
`tests/keeper-command.test.ts` contain import strings inside test fixture
source, not imports of the test file itself.

## 3. Duplicates, renames and final names

A SHA-256 comparison of every `.ts`, `.mjs` and `.js` file under `src/`,
`scripts/`, `cloud-brain/` and `deploy/` found **no tracked duplicate source
file**. The only identical-content groups found in the whole tree are untracked
and ignored `contracts/cache/` ABI JSON files, which are not tracked or
referenced as source. Wrapper/core pairs such as `scripts/x.ts` and `src/x.ts`
and the separate `cloud-brain/src` application are distinct modules with
distinct roles, not copies.

| Action | File | What pointed to it |
| --- | --- | --- |
| Deleted (stale, no references) | `instruments/next-env.d.ts` | Nothing referenced it |
| Added (exact type file for the JS relay handler) | `deploy/relay/keeper-webhook.d.ts` | New test `tests/m325-reference-route-audit.test.ts` imports the JS module with types |
| Renamed or merged | None | None |

The new guard is `tests/m325-reference-route-audit.test.ts` (7 tests). It fails
on a relative import with no target, two source files with the same content, a
cited file or line that is missing or stale, a chain config that disagrees with
the keeper entry, a documented route with no dispatch branch, and a relay or
dashboard route that does not answer.

## 4. Routes and handlers

| Surface | File | Method and path | Handler | Proof |
| --- | --- | --- | --- | --- |
| Relay reference dispatcher | `deploy/relay/keeper-webhook.js` | `GET /status` | `relayStatus` | Runtime 200, route list has `/keeper`, `/status`, `/errors` |
| Relay reference dispatcher | `deploy/relay/keeper-webhook.js` | any method `/keeper` | `keeperWebhook` | Runtime 401 with no token |
| Relay reference dispatcher | `deploy/relay/keeper-webhook.js` + `deploy/relay/errors-route.js` | `GET /errors` (other methods 405) | `errorsRoute` | Runtime 401 without token, 405 on POST, 400 on bad `since` |
| Relay reference dispatcher | `deploy/relay/keeper-webhook.js` | unknown path | JSON 404 | Runtime 404 |
| Cloud Brain | `cloud-brain/src/worker.ts` | `POST /mcp` | `handleMcp` after bearer auth | Existing Cloud Brain tests; dispatch branch guard |
| Cloud Brain | `cloud-brain/src/worker.ts` | `GET /`, `GET /status` | `renderStatusHtml` | Existing tests; dispatch branch guard |
| Cloud Brain | `cloud-brain/src/worker.ts` | `GET /api/status` | `summarize` JSON | Existing tests; dispatch branch guard |
| Cloud Brain | `cloud-brain/src/worker.ts` | `POST /_heartbeat`, `GET /api/heartbeat` | `writeKeeperHeartbeat`, `readKeeperHeartbeat` | Existing tests; dispatch branch guard |
| Cloud Brain | `cloud-brain/src/worker.ts` | `POST /_cron` | `runCronTasks` | Existing tests; dispatch branch guard |
| Cloud Brain | `cloud-brain/src/worker.ts` | `POST /fix-report` | `callTool('record_fix')` | Existing tests; dispatch branch guard |
| Cloud Brain Durable Object | `cloud-brain/src/worker.ts` `BrainState.fetch` | `POST /_lock` | `handleLockRequest` | Existing send-lock tests; dispatch branch guard |
| Cloud Brain providers | `cloud-brain/src/providers.ts` | `GET /api/providers` | presence list only | Existing provider tests; dispatch branch guard |
| Cloud Brain providers | `cloud-brain/src/providers.ts` | `GET /api/price/oneinch` | 1inch spot price | Existing provider tests; dispatch branch guard |
| Cloud Brain providers | `cloud-brain/src/providers.ts` | `GET /api/quote/uniswap` | Uniswap quote | Existing provider tests; dispatch branch guard |
| Cloud Brain providers | `cloud-brain/src/providers.ts` | `GET /api/chain/arbitrum` | `eth_chainId` read | Existing provider tests; dispatch branch guard |
| Cloud Brain providers | `cloud-brain/src/providers.ts` | `GET /api/chain/solana` | `getHealth` read | Existing provider tests; dispatch branch guard |
| Cloud Brain fallback | `cloud-brain/src/worker.ts` | unknown path | JSON 404 `NOT_FOUND` | Existing tests; dispatch branch guard |
| Dashboard server | `scripts/serve.ts` | `GET /login`, `POST /login`, `POST /logout` | login page, session cookie, cleared cookie | Runtime statuses 200, 303, 303 and `Set-Cookie` checks |
| Dashboard server | `scripts/serve.ts` | `GET /` | dashboard page behind session | Runtime 303 without cookie, 200 with cookie |
| Dashboard server | `scripts/serve.ts` | `GET /api/status`, `GET /api/journal` | JSON status and journal tail behind session | Runtime 401 without cookie, 200 with cookie |
| Dashboard server | `scripts/serve.ts` | `GET /healthz` | `{ ok: true }` behind session | Runtime 200 with cookie |
| Dashboard server | `scripts/serve.ts` | unknown path | JSON 404 | Runtime 404 |

The new test starts the dashboard server once on `127.0.0.1` with a throwaway
local token and stops it again. No route writes a file or a chain.

## 5. Per-chain status

| Chain | Status | Evidence and reason |
| --- | --- | --- |
| Ethereum mainnet (1) | **PASSED** for reference, config, RPC and route wiring | `eth_chainId` 1 at block 26,695,063 (hash `0x5fe2b6543041cb0a5fdeabf363ff5a6de4f3dc61746506e736d171926d3457bd`) on `https://ethereum-rpc.publicnode.com`; `eth_getCode` at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` is 7,678 bytes. `config/chains/ethereum.json` matches the keeper entry (`src/chains.ts`) for chain id, pool, vault, router, oracle, v3 factory, WETH, USDC and RPC host; the chain config citation test passes. All routes and handlers in section 4 are present. Limit: read-only audit, no send made. |
| Base (8453) | **FAILED** | `eth_chainId` 8453 at block 74,312,189 (hash `0x9c4c6a010b5e3950344c7cff516ff279d97deaf863d2a52a5f32f851e7f7649b`) on `https://base.drpc.org`; `eth_getCode` at `0xb157626af1AFC4438222895540Fad665D97C807d` is 7,678 bytes. The config matches the keeper entry and the address exists, but `config/chains/base.json` states: "The old Base v4 FlashLiquidator ... is history, not live. No Base send has happened." No final universal contract is deployed on Base, so the chain is not complete. Reason: old v4 contract only, no live universal executor and no Base send. |
| Arbitrum One (42161) | **FAILED** | `eth_chainId` 42161 at block 536,061,931 (hash `0x221bcc316de9e914916b84d623d536685fd9f92435a7947755be276c8f3a6823`) on `https://arb1.arbitrum.io/rpc`; `eth_getCode` at `0x31837899Aa8e17a5EF802A17e86149216545D076` (older 4-argument live RouteExecutor) is 13,436 bytes. `src/chains.ts` has `flashLiquidator: zeroAddress` for Arbitrum and `config/chains/arbitrum.json` says the live contract has no `operator()` or `minProfitBps()`, the universal contract replaces it at the next deploy, and `minProfitBps`/deploy floor are not live reads. Reason: zero placeholder in the keeper entry, old 4-argument executor, no universal deploy and no Arbitrum send. |
| Solana mainnet-beta | **FAILED** | `https://api.mainnet.solana.com` answered `getHealth` = `ok` and `getGenesisHash` = `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` at read 2026-12-23T19:06:53Z; `config/solana/chain.json` matches `SOLANA_CHAIN` in `src/chains.ts` (genesis hash, RPC URL, Jupiter quote host and URL, decimals). The repository has read-only Solana quote/scan code only; there is no Solana liquidator program, lending market or execution path (Aave is not deployed on Solana). Reason: read-only only, no execution path. |

## 6. Red then green proofs

All proofs ran `node --import tsx --test tests/m325-reference-route-audit.test.ts`.
Logs are under `/tmp/m325/` during the run; the restored tree is clean.

| Guard | Break | Red | Restore | Green |
| --- | --- | --- | --- | --- |
| Missing reference | Added `import './m325-missing-file.js';` to `scripts/chains-config-check.ts` | Exit 1 at 2026-12-23 11:08:05 PST: `AssertionError [ERR_ASSERTION]: relative imports with no target file: scripts/chains-config-check.ts -> ./m325-missing-file.js` | `cmp` 0 against saved copy | Exit 0 at 11:08:09 PST (7 pass, 0 fail) |
| Duplicate file | Copied `src/abi.ts` to `tests/m325-duplicate-copy.tmp.ts` | Exit 1 at 11:08:13 PST: `AssertionError [ERR_ASSERTION]: source files with identical content: src/abi.ts == tests/m325-duplicate-copy.tmp.ts` | File removed | Exit 0 at 11:08:17 PST (7 pass, 0 fail) |
| Route with no handler | Removed the `if (path === ERRORS_PATH) return errorsRoute(...)` branch from `relayFetch` | Exit 1 at 11:08:20 PST: `AssertionError [ERR_ASSERTION]: /errors must reach the errors handler and refuse no token` (`404 !== 401`) | `cmp` 0 against saved copy | Exit 0 at 11:08:24 PST (7 pass, 0 fail) |

Rows for these three guards are in [docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md)
(266 guard proofs total).

## 7. Check results

| Check | Exit code | Detail |
| --- | --- | --- |
| `npm run lint` | 0 | eslint, typecheck, config, strict and docs checks passed |
| `npm test` | 0 | 2026-12-23 11:14:42-11:17:08 PST: 2,530 tests, 2,530 pass, 0 fail, 0 cancelled, 0 skipped |
| `npm run verify` | 0 | 2026-12-23 11:17:20-11:21:44 PST; all verification steps passed |
| `npm run check:stats` | 0 | 5 rules, 0 failed; unit 2,530 tests in 221 files; provenance 31,765 addresses in 147 files |
| `npm run typecheck` | 0 | Includes `tsconfig.tests.json` |
| `npm run brain:typecheck` | 0 | Cloud Brain types |

## 8. Needs from Chenzo

1. Base and Arbitrum: complete and verify the universal contract deploy, or
   confirm the old Base contract is retired; Arbitrum still needs the
   `minProfitBps`, gas floor and candidate `morpho`/`poolManager` confirmations.
   No deploy or money step was taken here.
2. Solana: decide whether to build a Solana execution path; the current code is
   read-only and cannot liquidate.
3. Relay `/errors`: the reference dispatcher now registers `/errors`, but the
   live relay Worker still needs its own deploy and secrets (`CLOUDFLARE_API_TOKEN`,
   `SUPABASE_URL`, a Supabase service key and `RELAY_TOKEN`); this audit did not
   deploy anything.
4. Nothing is blocked on Ethereum for this reference audit. Any live send still
   needs the normal phone operator/key step.

### A.1 Runtime source files (312)

```text
cloud-brain/scripts/deploy-check.ts
cloud-brain/scripts/deploy.ts
cloud-brain/scripts/mutation-check.mjs
cloud-brain/scripts/preflight.ts
cloud-brain/scripts/self-heal.ts
cloud-brain/src/alerts.ts
cloud-brain/src/auth.ts
cloud-brain/src/brain.ts
cloud-brain/src/cron.ts
cloud-brain/src/deploy-check.ts
cloud-brain/src/foresight.ts
cloud-brain/src/gemini.ts
cloud-brain/src/github.ts
cloud-brain/src/heartbeat.ts
cloud-brain/src/mcp.ts
cloud-brain/src/memory.ts
cloud-brain/src/preflight.ts
cloud-brain/src/providers.ts
cloud-brain/src/redact.ts
cloud-brain/src/self-heal.ts
cloud-brain/src/send-lock.ts
cloud-brain/src/shadow.ts
cloud-brain/src/status.ts
cloud-brain/src/tools.ts
cloud-brain/src/types.ts
cloud-brain/src/watch.ts
cloud-brain/src/worker.ts
contracts/FlashLiquidator.sol
contracts/UniversalExecutor.sol
deploy/relay/errors-route.d.ts
deploy/relay/errors-route.js
deploy/relay/keeper-webhook.d.ts
deploy/relay/keeper-webhook.js
deploy/systemd/aave-keeper-crossing-watch.timer
deploy/systemd/aave-keeper-jobs.timer
deploy/systemd/keeper-review.timer
scripts/activate.ts
scripts/agent-board.mjs
scripts/allow-paths.ts
scripts/arbitrage-scan.ts
scripts/audit-seal.ts
scripts/audit-verify.ts
scripts/balance.ts
scripts/bidder.ts
scripts/caps-check.ts
scripts/chains-config-check.ts
scripts/check-agent-boards.mjs
scripts/check-agent-rules.mjs
scripts/check-error-ladders.mjs
scripts/check-rule-tests.mjs
scripts/check-runbook-sources.mjs
scripts/check-stats.mjs
scripts/check-swallowed-errors.mjs
scripts/command-line-check.mjs
scripts/competition.mjs
scripts/config-keys-check.mjs
scripts/contract-address-check.mjs
scripts/contract-connections-read.mjs
scripts/contracts-check.mjs
scripts/controls-check.mjs
scripts/criticality-check.mjs
scripts/crossing-eta.ts
scripts/crossing-watch.ts
scripts/db-migrate.ts
scripts/db-sync.ts
scripts/debt-loop.ts
scripts/deploy-gate.ts
scripts/deploy-universal.ts
scripts/deploy.ts
scripts/device-report.mjs
scripts/doc-constants-check.mjs
scripts/doc-scripts-check.mjs
scripts/docs-check.mjs
scripts/docs-gen.ts
scripts/empty-check.mjs
scripts/ensure-contract-artifact.mjs
scripts/executor.ts
scripts/eyes-scan.ts
scripts/feed.ts
scripts/finish-mainnet.ts
scripts/fleet-check.mjs
scripts/fork-mainnet.ts
scripts/gap-watch.ts
scripts/gate-100.mjs
scripts/guide.ts
scripts/headstart-go.mjs
scripts/headstart.ts
scripts/history-indicators.mjs
scripts/hub.ts
scripts/import-secrets.mjs
scripts/index-check.mjs
scripts/integrity.ts
scripts/jobs.ts
scripts/keeper-alive.ts
scripts/keeper-command.ts
scripts/keys-check.ts
scripts/latency.ts
scripts/layout-check.mjs
scripts/ledger-open.ts
scripts/ledger-verify.ts
scripts/liquidation-check.mjs
scripts/liquidation-scout.mjs
scripts/liquidation-watch.mjs
scripts/live-analysis.ts
scripts/live-start.mjs
scripts/loop.ts
scripts/loops-check.ts
scripts/mainnet-status.mjs
scripts/make-a-trade.ts
scripts/measure-base-venues.ts
scripts/mutation-check.mjs
scripts/oneinch.ts
scripts/ops-apply.ts
scripts/ops-monitor.ts
scripts/path-scan.ts
scripts/phone-jobs.mjs
scripts/phone-live.ts
scripts/phone-sql.mjs
scripts/policy-check.ts
scripts/pool-scan.ts
scripts/posture.mjs
scripts/preflight.ts
scripts/price-shock.ts
scripts/proof-register-check.mjs
scripts/queue-floor-check.mjs
scripts/reconcile.ts
scripts/records-export.ts
scripts/red-check.mjs
scripts/rehearse-first-send.ts
scripts/reliquidation-focus.ts
scripts/repair.ts
scripts/replay.ts
scripts/report.ts
scripts/rescue-tokens.ts
scripts/rpc-check.ts
scripts/runbook-lock-check.mjs
scripts/runbook-sync.mjs
scripts/sanctions-refresh.ts
scripts/secrets-check.ts
scripts/secrets.ts
scripts/security-check.mjs
scripts/serve.ts
scripts/set-min-profit-bps.ts
scripts/set-operator.ts
scripts/solana-scan.ts
scripts/solomon.mjs
scripts/spec-check.ts
scripts/status.mjs
scripts/status.ts
scripts/stop-old-keeper.mjs
scripts/strict-check.mjs
scripts/supabase-sync.ts
scripts/sweep.ts
scripts/telemetry.ts
scripts/terminal-pickup.mjs
scripts/test-fork.mjs
scripts/time-chain-paths.ts
scripts/timeline.ts
scripts/universal-deploy.ts
scripts/universal-owner-setup.mjs
scripts/universal-verify.ts
scripts/universe.ts
scripts/verify-chains.ts
scripts/verify-contract.ts
scripts/watch-near-alerts.ts
scripts/watch-near.mjs
scripts/watch.ts
scripts/winning-contracts-scan.mjs
scripts/workflows-check.mjs
src/abi.ts
src/access.ts
src/account-predictions.ts
src/accountability.ts
src/accuracy.ts
src/activation-state.ts
src/activation.ts
src/alerts.ts
src/allow-paths.ts
src/api-clients.ts
src/arbitrage.ts
src/attempts.ts
src/balance-report.ts
src/bidder.ts
src/borrowers.ts
src/brain-heartbeat.ts
src/bundle-preflight.ts
src/bundle.ts
src/caps.ts
src/chain-paths.ts
src/chain.ts
src/chains.ts
src/clock.ts
src/close-approach.ts
src/competition.ts
src/config.ts
src/crossing-eta.ts
src/crossing-watch.ts
src/dashboard.ts
src/db.ts
src/dburl.ts
src/debt-loop.ts
src/decisions.ts
src/deploy-gate.ts
src/deploy-roles.ts
src/direction.ts
src/dislocation.ts
src/end-to-end.ts
src/event-feed.ts
src/execute.ts
src/executor.ts
src/eyes.ts
src/fatal.ts
src/fee-ledger.ts
src/first-send-rehearsal.ts
src/flash-fee.ts
src/flash-universe.ts
src/flash.ts
src/funding.ts
src/gap-watch.ts
src/gas-bid.ts
src/headstart.ts
src/health-exact.ts
src/heartbeat.ts
src/hidden-input.ts
src/holdings.ts
src/hot-list.ts
src/hub-instructions.ts
src/hub-loop.ts
src/index.ts
src/integrity.ts
src/keeper-help.ts
src/keeper-repair.ts
src/keeper.ts
src/l1-fee.ts
src/landing.ts
src/latency.ts
src/ledger.ts
src/limit.ts
src/liquidation-math.ts
src/loan-source.ts
src/lock.ts
src/logger.ts
src/loop.ts
src/market.ts
src/min-profit-bps.ts
src/money-journey.ts
src/money-policies.ts
src/multichain.ts
src/notices.ts
src/oneinch.ts
src/operator-rotation.ts
src/ops.ts
src/oracle-batch.ts
src/oracle-feed.ts
src/outcome-logs.ts
src/outcomes.ts
src/owner-rescue.ts
src/path-cache-file.ts
src/path-finder.ts
src/payout.ts
src/phone-command.ts
src/phone-finish.ts
src/playbooks.ts
src/policy.ts
src/pool-board.ts
src/pool-book.ts
src/pool-liquidity.ts
src/posture.ts
src/prepared-routes.ts
src/prepared.ts
src/price-hook.ts
src/price-shock.ts
src/price-usd.ts
src/profit-floor.ts
src/push-lane.ts
src/readiness.ts
src/reconcile.ts
src/records.ts
src/reliquidation-focus.ts
src/replay-loop.ts
src/replay.ts
src/roll.ts
src/rounds.ts
src/route-encode.ts
src/route-plan.ts
src/rpc-pool.ts
src/sanctions.ts
src/secrets.ts
src/self-repair.ts
src/send-fees.ts
src/send-proof.ts
src/shared-ledger.ts
src/signer.ts
src/sizing.ts
src/solana.ts
src/spec.ts
src/supabase.ts
src/swap-pause.ts
src/sweep.ts
src/telemetry.ts
src/terminal-style.ts
src/timeline.ts
src/timing.ts
src/tip-shelf.ts
src/triggers.ts
src/tuning.ts
src/v3-math.ts
src/venues-base.ts
src/watch-check.ts
src/watch-near-alerts.ts
src/webhook.ts
src/ws-watch.ts
```

### A.2 Test files (237)

```text
cloud-brain/test/01-auth-and-mcp.test.ts
cloud-brain/test/02-gemini.test.ts
cloud-brain/test/03-foresight.test.ts
cloud-brain/test/04-shadow.test.ts
cloud-brain/test/05-memory.test.ts
cloud-brain/test/06-self-heal.test.ts
cloud-brain/test/07-watch-alerts-tick.test.ts
cloud-brain/test/08-deploy-check.test.ts
cloud-brain/test/09-deploy-script.test.ts
cloud-brain/test/10-preflight.test.ts
cloud-brain/test/11-cron.test.ts
cloud-brain/test/12-heartbeat-kv.test.ts
cloud-brain/test/13-send-lock.test.ts
cloud-brain/test/14-env-names.test.ts
cloud-brain/test/14-providers.test.ts
deploy/relay/keeper-webhook.test.mjs
tests/access.test.ts
tests/account-predictions.test.ts
tests/accountability.test.ts
tests/accuracy.test.ts
tests/activation-state.test.ts
tests/activation.test.ts
tests/agent-boards.test.ts
tests/agents-md-numbers.test.ts
tests/ai-register.test.ts
tests/alerts.test.ts
tests/allow-paths.test.ts
tests/api-clients.test.ts
tests/arbitrage.test.ts
tests/attempt.test.ts
tests/audit-chain.test.ts
tests/audit-m307-m309.test.ts
tests/audit-open-faults.test.ts
tests/balance-report.test.ts
tests/bidder.test.ts
tests/borrowers.test.ts
tests/brain-heartbeat.test.ts
tests/bundle-preflight.test.ts
tests/bundle.test.ts
tests/caps.test.ts
tests/chain-paths.test.ts
tests/chains-config.test.ts
tests/chains.test.ts
tests/check-agent-rules.test.ts
tests/check-rule-tests.test.ts
tests/check-stats.test.ts
tests/chenzo-one-line-commands.test.ts
tests/clock.test.ts
tests/close-approach.test.ts
tests/cloudflare-env-names.test.ts
tests/competition.test.ts
tests/compliance.test.ts
tests/config-alias.test.ts
tests/config-private-key.test.ts
tests/contract-address.test.ts
tests/contract-artifact.test.ts
tests/contract-connections.test.ts
tests/controls-check.test.ts
tests/core-refusal-guards.test.ts
tests/crossing-eta.test.ts
tests/crossing-watch.test.ts
tests/dashboard.test.ts
tests/db-schema.test.ts
tests/db.test.ts
tests/debt-keeper.test.ts
tests/debt-loop.test.ts
tests/debt-money.test.ts
tests/debt-reads.test.ts
tests/debt.test.ts
tests/decisions.test.ts
tests/deploy-gate.test.ts
tests/deploy-roles.test.ts
tests/deploy-units.test.ts
tests/deploy-universal.test.ts
tests/direction.test.ts
tests/dislocation.test.ts
tests/doc-constants.test.ts
tests/doc-scripts.test.ts
tests/end-to-end.test.ts
tests/env-names.test.ts
tests/error-ladders.test.ts
tests/errors-route.test.ts
tests/event-feed.test.ts
tests/execute.test.ts
tests/executor.test.ts
tests/external-docs.test.ts
tests/eyes.test.ts
tests/fatal.test.ts
tests/fee-ledger.test.ts
tests/finish-mainnet.test.ts
tests/first-send-rehearsal.test.ts
tests/flash-fee.test.ts
tests/flash-universe.test.ts
tests/flash.test.ts
tests/fleet-limits.test.ts
tests/floor-fee-sources.test.ts
tests/fork-mainnet.test.ts
tests/freebuff-cli.test.ts
tests/funding.test.ts
tests/gap-watch.test.ts
tests/gas-bid.test.ts
tests/gate-100.test.ts
tests/head-prices.test.ts
tests/header-claims.test.ts
tests/headstart-catchup.test.ts
tests/headstart-state.test.ts
tests/headstart.test.ts
tests/health-exact.test.ts
tests/hidden-prompt-refusal.test.ts
tests/history-indicators.test.ts
tests/hot-list.test.ts
tests/hub-ingest-fake.test.ts
tests/hub-loop.test.ts
tests/import-secrets.test.ts
tests/integrity.test.ts
tests/keeper-alive.test.ts
tests/keeper-command.test.ts
tests/keeper-help.test.ts
tests/keeper-repair.test.ts
tests/keeper-send-ledger.test.ts
tests/keeper-webhook-wiring.test.ts
tests/l1-fee.test.ts
tests/landing.test.ts
tests/latency.test.ts
tests/ledger.test.ts
tests/limits.test.ts
tests/liquidation-math.test.ts
tests/loan-source.test.ts
tests/lock.test.ts
tests/logger.test.ts
tests/loop.test.ts
tests/loops-check.test.ts
tests/m253-audit-closure.test.ts
tests/m257-audit-closure.test.ts
tests/m261-audit-closure.test.ts
tests/m325-reference-route-audit.test.ts
tests/mainnet-status.test.ts
tests/market.test.ts
tests/min-profit-bps.test.ts
tests/money-journey.test.ts
tests/money-policies.test.ts
tests/multichain.test.ts
tests/notices.test.ts
tests/oneinch.test.ts
tests/operator-rotation.test.ts
tests/ops.test.ts
tests/oracle-batch.test.ts
tests/oracle-feed.test.ts
tests/outcome-logs.test.ts
tests/outcomes.test.ts
tests/owner-key.test.ts
tests/owner-rescue.test.ts
tests/path-cache-file.test.ts
tests/path-finder.test.ts
tests/payout-outcome.test.ts
tests/payout.test.ts
tests/phone-lines.test.ts
tests/phone-live-tonight.test.ts
tests/phone-steps-fixes.test.ts
tests/playbooks.test.ts
tests/policy.test.ts
tests/pool-board.test.ts
tests/pool-book.test.ts
tests/posture.test.ts
tests/prepared-routes.test.ts
tests/prepared.test.ts
tests/price-hook.test.ts
tests/price-shock.test.ts
tests/price-usd.test.ts
tests/profit-floor.test.ts
tests/proof-register.test.ts
tests/provider-math.test.ts
tests/push-lane.test.ts
tests/readiness-checks.test.ts
tests/readiness-gates.test.ts
tests/readiness.test.ts
tests/reconcile.test.ts
tests/records-export.test.ts
tests/redaction.test.ts
tests/register-policy.test.ts
tests/reliquidation-focus.test.ts
tests/replay-loop.test.ts
tests/replay.test.ts
tests/roll.test.ts
tests/rollback-lines.test.ts
tests/rounds.test.ts
tests/route-encode.test.ts
tests/route-plan.test.ts
tests/rpc-endpoints.test.ts
tests/rpc-pool.test.ts
tests/rpc-sockets.test.ts
tests/rule-gate.test.ts
tests/runbook-lock.test.ts
tests/sanctions.test.ts
tests/script-failure-gate.test.ts
tests/secret-names.test.ts
tests/secrets.test.ts
tests/security-check.test.ts
tests/self-repair.test.ts
tests/send-fees.test.ts
tests/send-proof.test.ts
tests/shared-ledger.test.ts
tests/signer.test.ts
tests/sizing.test.ts
tests/socket-url.test.ts
tests/solana.test.ts
tests/spec-check.test.ts
tests/standards-hash.test.ts
tests/startup.test.ts
tests/strict-check.test.ts
tests/supabase-gap.test.ts
tests/supabase.test.ts
tests/swap-pause.test.ts
tests/sweep.test.ts
tests/telemetry.test.ts
tests/terminal-pickup.test.ts
tests/terminal-style.test.ts
tests/terminals.test.ts
tests/timeline.test.ts
tests/timing.test.ts
tests/tip-shelf.test.ts
tests/triggers.test.ts
tests/tuning.test.ts
tests/user-journey.test.ts
tests/v3-math.test.ts
tests/venues-base.test.ts
tests/verify-contract.test.ts
tests/verify-gate.test.ts
tests/vocabulary.test.ts
tests/watch-check.test.ts
tests/watch-mainnet-output.test.ts
tests/watch-near-alerts.test.ts
tests/watch-near.test.ts
tests/webhook.test.ts
tests/workflows-check.test.ts
tests/ws-watch.test.ts
tests/zero-liquidity-guard.test.ts
```

### A.3 TypeScript definitions by file (157 files, 886 exported type/interface/enum/class names)

```text
- `cloud-brain/scripts/deploy-check.ts`: `DeployCheckOutput`
- `cloud-brain/src/alerts.ts`: `AlertResult`
- `cloud-brain/src/auth.ts`: `AuthRefusal`, `AuthOk`
- `cloud-brain/src/brain.ts`: `TickSummary`, `BrainEngine`, `StatusView`
- `cloud-brain/src/cron.ts`: `CronTaskPlan`, `CronTickResult`, `CronRunResult`
- `cloud-brain/src/deploy-check.ts`: `DeployCheckInput`, `DeployCheckResult`, `CloudflareAccountsResponse`
- `cloud-brain/src/foresight.ts`: `PredictionStats`
- `cloud-brain/src/gemini.ts`: `DraftRequest`, `DraftResult`, `FallbackEnv`
- `cloud-brain/src/heartbeat.ts`: `KeeperHeartbeatRecord`, `HeartbeatWriteResult`, `HeartbeatReadResult`, `KeeperHeartbeatCheck`, `RelayCheck`
- `cloud-brain/src/memory.ts`: `BrainRefusal`, `SupabaseKeyEnv`, `MemoryWriteResult`, `LocalMemory`, `SupabaseMemoryOptions`, `MemoryClient`
- `cloud-brain/src/preflight.ts`: `TableStatus`, `TableCheckResult`, `PreflightResult`, `TableCheckOptions`, `PreflightOptions`
- `cloud-brain/src/providers.ts`: `ProviderEnvName`, `ProviderId`, `ProviderPacer`
- `cloud-brain/src/redact.ts`: `SecretSource`
- `cloud-brain/src/self-heal.ts`: `SelfHealDeps`, `SelfHealInput`, `SelfHealReport`
- `cloud-brain/src/send-lock.ts`: `AlarmStorage`, `SendLockRecord`, `SendLockResult`, `SendLockAlarmResult`
- `cloud-brain/src/shadow.ts`: `ShadowInput`, `ShadowComputation`, `MissedResult`
- `cloud-brain/src/tools.ts`: `ToolDef`, `ToolContext`
- `cloud-brain/src/types.ts`: `Env`, `KvNamespace`, `BrainNamespace`, `ReadResult`, `WatchAccount`, `WatchSnapshot`, `Prediction`, `ShadowEntry`, `FixRecord`, `RateLimitStatus`, `BrainState`, `MoneyStatus`, `Storage`, `MemoryRow`
- `cloud-brain/src/worker.ts`: `DoStorage`, `BrainState`
- `deploy/relay/errors-route.d.ts`: `ErrorsRouteEnv`
- `scripts/chains-config-check.ts`: `ChainConfig`
- `scripts/deploy-universal.ts`: `Artifact`
- `scripts/repair.ts`: `Performed`, `PerformDeps`
- `scripts/verify-contract.ts`: `VerificationRequest`, `ExplorerReply`, `Submission`
- `src/access.ts`: `TokenParse`, `AttemptLimiter`
- `src/account-predictions.ts`: `PredictionTier`, `IndicatorId`, `ConfirmationTrigger`, `SafetyGate`, `PredictionConfig`, `WatchAccount`, `PredictionRow`, `OraclePoolRead`, `IndicatorInput`, `IndicatorReading`, `AcceptanceInput`, `SafetyCheck`, `AcceptanceDecision`
- `src/accountability.ts`: `IssueSeverity`, `IssueStatus`, `LogRow`, `KnownIssue`, `FailedRead`, `AccountabilityFetch`, `AccountabilityEnv`, `AccountabilityOptions`, `Result`
- `src/accuracy.ts`: `Params`, `Method`, `Attempt`, `Reading`, `Ladder`
- `src/activation-state.ts`: `ActivationState`
- `src/activation.ts`: `Phase`, `ActivationStep`, `StepStatus`, `StepResult`, `EvaluatedStep`, `ActivationView`
- `src/alerts.ts`: `AlertLevel`, `AlertEvent`, `AlertConfig`, `AlertCheck`, `AlertFault`, `OpenAlertState`, `RankedAlert`, `AlertDelivery`, `AlertEscalator`
- `src/allow-paths.ts`: `PathShape`, `PlannedPath`, `PlanRow`
- `src/api-clients.ts`: `FetchLike`, `ApiError`, `OneInchQuote`, `OneInchSwap`, `EtherscanV2Input`, `JupiterQuote`, `ChainlinkRead`
- `src/arbitrage.ts`: `ArbReadStamp`, `ArbVenue`, `ArbPair`, `ArbQuoteOk`, `ArbQuoteFailed`, `ArbQuote`, `ArbQuoteFn`, `EvmQuoteEnv`, `ArbPrices`, `ArbNetInput`, `ArbNetResult`, `ArbRevertResult`, `ArbSendGate`, `ArbDirectionInput`, `ArbDirectionOk`, `ArbDirectionFailed`, `ArbDirectionResult`, `ArbPairScanInput`, `ArbPairScanResult`, `ArbReplayStop`, `ArbReplayQuote`, `ArbReplayDeps`, `ArbReplayResult`
- `src/attempts.ts`: `AttemptPath`, `AttemptOutcome`, `FailedAttemptAudit`, `AttemptRecord`, `AttemptInput`, `AttemptContext`, `WriteAttemptOptions`, `MainnetAttemptGuard`, `MainnetAttemptInput`, `MainnetAttemptDecision`, `Batch4SweepGuard`, `MainnetSweepInput`, `MainnetSweepDecision`, `CurrentFloorGuard`, `MainnetCurrentFloorInput`, `MainnetCurrentFloorDecision`
- `src/balance-report.ts`: `TargetParse`, `HoldingToken`
- `src/bidder.ts`: `BidRefusal`, `BidRequest`, `Bid`, `BidOutcome`
- `src/borrowers.ts`: `BorrowLogHost`, `BorrowLogLogger`, `BorrowerIndexOptions`, `BorrowerIndex`
- `src/brain-heartbeat.ts`: `BrainLog`, `BrainHeartbeatConfig`, `BrainConfigResult`, `BrainHeartbeatFacts`, `BrainHeartbeatStatus`, `BrainHeartbeatPublisher`, `BrainHeartbeatOptions`
- `src/bundle-preflight.ts`: `PreflightCode`, `CheckTiming`, `PreflightRecord`, `PreflightInput`, `PreSendReads`, `PreSendInput`, `PreparedSendGuardInput`
- `src/bundle.ts`: `RelayFetch`, `BundleRefusal`, `BundleBidOk`, `NonceBook`, `RelayAnswer`, `BundleRecord`, `FeeRecipientCheck`
- `src/caps.ts`: `SpendProposal`, `CapVerdict`, `SigningAuthority`, `CapRefusal`, `AuthorizedLiquidation`
- `src/chain-paths.ts`: `ChainReads`, `ChainPathsInput`, `BuiltPath`, `ChainPathsResult`, `BuiltChainPlan`, `PathPlanCache`, `TokenFailure`
- `src/chain.ts`: `WarmRpcResult`, `HostBudget`, `RpcTransportArgs`, `RpcHostTransport`, `RpcHost`, `RpcBudgetLog`, `RpcBudgetOptions`, `RpcBudgetError`, `RpcHostRouter`, `RpcRuntimeOptions`, `WsHostPoolOptions`, `WsHostFailureResult`, `WsHostPool`, `KeeperClient`, `KeeperWallet`
- `src/chains.ts`: `ChainEntry`, `ReadsOnlyRpc`, `NonEvmChainEntry`, `DeployGuardInput`, `ChainCheck`
- `src/clock.ts`: `DualTime`
- `src/close-approach.ts`: `CloseApproachThreshold`, `CloseApproachReading`, `CloseApproachPayload`, `CloseApproachExactRead`, `CloseApproachAccountState`, `CloseApproachGuard`, `CloseApproachDeliveryOptions`, `CloseApproachDeliveryResult`, `CloseApproachDeliverySummary`
- `src/competition.ts`: `Stage`, `BudgetVerdict`, `ContestInput`, `ContestPlan`, `TipPlan`
- `src/config.ts`: `Config`, `EnvChoice`, `RpcEndpoints`, `ContractChoice`
- `src/crossing-eta.ts`: `WatchNearAccount`, `WatchNearInputRead`, `CurrentAccountRead`, `CurrentReadFile`, `CrossingEtaRow`, `BigAccountRow`, `CrossingEtaResult`
- `src/crossing-watch.ts`: `HistorySample`, `HistoryAccountFile`, `HistoryFile`, `HourlySampleInput`, `AppendHourlyResult`, `CrossingWindow`, `RateStatus`, `CrossingRate`, `RateOptions`, `WatchAccountInput`, `CrossingWatchRow`, `CrossingWatchCounts`, `CrossingWatchResult`, `CrossingMethodInfo`, `CrossingWatchReport`
- `src/db.ts`: `AuditRow`, `ExecutionRow`, `Cursor`
- `src/debt-loop.ts`: `DebtLoopLinkName`, `DebtLoopSourceRead`, `DebtLoopEvidence`, `DebtLoopLinkResult`, `DebtLoopAlert`, `DebtLoopVerdict`
- `src/decisions.ts`: `DecisionKind`, `DecisionThrottle`
- `src/deploy-gate.ts`: `DeployGateAgentId`, `DeployGateAgentRole`, `RealStateProof`, `CompletedStageRow`, `AgentPass`, `DeployGateInput`, `DeployGateResult`
- `src/deploy-roles.ts`: `PreDeployRoles`, `PostDeployRoles`
- `src/direction.ts`: `DirectionStat`, `DirectionBook`, `DirectionCandidate`
- `src/dislocation.ts`: `SpreadPoint`, `SpreadState`, `SpreadStats`, `SpreadBook`, `SignalVerdict`
- `src/end-to-end.ts`: `ReadResult`, `CouncilVote`, `CouncilProposal`, `OwnerBalanceProof`
- `src/event-feed.ts`: `FeedToken`, `FeedPool`, `DecodedSwap`, `FeedHandlers`, `Subscribe`, `FeedOptions`, `FeedHealth`, `EventFeed`
- `src/execute.ts`: `ActResult`
- `src/executor.ts`: `RefusalCode`, `Refusal`, `DeploymentRecord`, `ExecutorRpc`, `ExecutionRequest`, `ExecutionPlan`, `PlanResult`
- `src/eyes.ts`: `SingleVenueEntry`, `EyesChain`, `EyesStatus`, `EyesVerdict`, `EyesRow`, `EyesScanInput`, `EyesReport`
- `src/fatal.ts`: `FatalSink`, `FatalEmitter`, `FatalOptions`
- `src/fee-ledger.ts`: `SendFeeLedgerOptions`, `SendFeeLedgerResult`
- `src/first-send-rehearsal.ts`: `RehearsalRefusalCode`, `ForkIdentityInput`, `PreparationFacts`, `SimulationResult`, `LiquidationOutcome`, `StartedFork`, `RehearsalDeps`
- `src/flash-fee.ts`: `FlashFeeReading`
- `src/flash-universe.ts`: `FlashProviderKind`, `FlashAssetOffer`, `FlashProvider`, `ExcludedProvider`, `FlashUniverse`, `SerializedUniverse`, `ProviderCandidate`, `ProviderRejection`, `ProviderChoice`
- `src/flash.ts`: `AllowedPath`, `WeethPoolChoice`, `WeethSelectorInput`, `WeethSelectorDecision`, `AllowlistClient`, `SwapPathClient`, `SwapPathConfig`, `PathAllowlist`
- `src/funding.ts`: `FundingAssessment`
- `src/gap-watch.ts`: `GapWatchStatus`, `GapWatchVerdict`, `GapWatchRow`, `GapWatchBest`, `GapWatchLastState`, `GapWatchHostPick`, `GapWatchHostScheduler`, `GapWatchHostSchedulerInput`
- `src/gas-bid.ts`: `FeeBid`, `BidInput`, `BidResult`
- `src/headstart.ts`: `Verdict`, `Observation`, `AccountRow`, `BlockWindow`, `CatchUpOptions`, `UnreadRange`, `CatchUpResult`, `Coverage`, `HeadstartCounters`, `StoredObservation`, `HeadstartState`, `ParsedState`, `StartPlan`
- `src/health-exact.ts`: `HealthThreshold`, `ExactAccountHealth`, `HealthWebhookPayload`, `ExactHealthGuard`, `WatchlistWebhookEntry`
- `src/heartbeat.ts`: `Heartbeat`
- `src/hidden-input.ts`: `HiddenFeed`, `HiddenInputFilter`, `HiddenInputSource`, `HiddenOutputSink`
- `src/holdings.ts`: `ContractReader`, `ReserveHoldings`
- `src/hot-list.ts`: `HotSource`, `HotEntry`, `HotFreshness`, `HotList`, `PokeReason`, `Poke`
- `src/hub-instructions.ts`: `InstructionPaths`, `HandlerOptions`
- `src/hub-loop.ts`: `HubKind`, `HubMode`, `HubSeverity`, `HubRow`, `HeartbeatFacts`, `DeviceKey`, `KeyLoad`, `HubConfig`, `HubConfigResult`, `HubFetch`, `CallResult`, `EnrollResult`, `HubInstruction`, `InstructionOutcome`, `InstructionHandler`, `HubLog`, `HubStatus`, `HubPublisher`, `PublisherOptions`
- `src/integrity.ts`: `ParamInfo`, `WriteInfo`, `FunctionInfo`, `ImportInfo`, `ModuleInfo`, `ApiMap`, `Problem`, `CoverageEntry`, `Coverage`, `Ledger`, `LiveCatalog`, `IntegrityResult`, `RunOptions`
- `src/keeper-help.ts`: `HelpCommand`, `KeeperSituation`, `GuideChoice`, `StatusHintFacts`
- `src/keeper-repair.ts`: `KeeperRepairAction`, `SwapPauseRepairAction`, `LogPruneRepairAction`, `AlertResendRepairAction`, `RepairCommandResult`, `KeeperRepairDeps`, `KeeperRepairResult`, `SendSafety`, `SwapPauseDeps`, `SwapPauseResult`, `LogPruneInput`, `LogPruneResult`, `AlertSendResult`, `AlertResendDeps`, `AlertResendResult`
- `src/keeper.ts`: `ExactWarnReading`, `RunOptions`
- `src/l1-fee.ts`: `PayloadShape`, `L1Reading`
- `src/landing.ts`: `LandingState`, `LandingVerdict`, `AutoReplaceInput`, `AutoReplaceVerdict`
- `src/latency.ts`: `LatencyRefusal`, `SendTiming`, `LatencySample`, `LatencyResult`, `Percentiles`
- `src/ledger.ts`: `PostingSide`, `LedgerKind`, `OutcomeStatus`, `Posting`, `LedgerDraft`, `LedgerEntry`, `LedgerCheck`, `LedgerAppend`
- `src/liquidation-math.ts`: `SizingInput`, `Sizing`
- `src/loan-source.ts`: `LoanSourceId`, `LoanSource`, `LoanCandidate`, `LoanRejection`, `LoanChoice`
- `src/lock.ts`: `LockOptions`, `LockHandle`
- `src/loop.ts`: `LoopSeverity`, `LoopInstruction`, `LoopFailure`, `EmitResult`, `ReadResult`, `LoopFetch`, `LoopOptions`
- `src/market.ts`: `Asset`, `AccountData`, `AccountReadResult`, `Opportunity`, `SizingOptions`, `MarketReader`
- `src/money-journey.ts`: `StageId`, `BuildStatus`, `JourneyStage`, `StageChange`, `MissedOpportunity`
- `src/money-policies.ts`: `Quote`, `PayoutPath`, `AttemptResult`, `NumberClaim`, `CapState`, `CapLimits`, `Verdict`
- `src/multichain.ts`: `ChainRef`, `ChainBalance`
- `src/notices.ts`: `NoticeLevel`, `NoticeKind`, `Notice`, `SentNotice`
- `src/oneinch.ts`: `OneInchChainId`, `OneInchErrorCode`, `OneInchError`, `OneInchConfig`, `OneInchQuoteParams`, `OneInchQuote`, `OneInchSpotPriceParams`, `OneInchSpotPrices`, `OneInchClient`, `OneInchDeps`
- `src/operator-rotation.ts`: `RotationInput`, `FundingNote`
- `src/ops.ts`: `Severity`, `Finding`, `Snapshot`, `MonitorInput`, `Proposal`
- `src/oracle-batch.ts`: `PriceFailure`, `MulticallCall`, `MulticallRow`, `PriceBatch`
- `src/oracle-feed.ts`: `PricePoint`, `PriceMove`, `PriceWatch`
- `src/outcome-logs.ts`: `SuccessKind`, `MoneyState`, `OutcomeFetch`, `SuccessInput`, `MoneyInput`, `ProfitTrade`, `ProfitReport`
- `src/owner-rescue.ts`: `RescueDestination`, `RescueBalance`, `RescueCall`
- `src/path-cache-file.ts`: `PathCacheKey`, `PathCacheEntry`, `PathCacheRead`
- `src/path-finder.ts`: `Edge`
- `src/payout.ts`: `Payout`, `RawLog`, `PayoutCheck`, `PayoutVerdict`, `VerifyPayoutInput`, `PayoutOutcome`
- `src/phone-command.ts`: `KeeperMode`, `KeeperSubcommand`, `KeeperCommand`, `SaveOwnerKeystoreInput`, `SavedOwnerKeystore`, `OwnerCredentialPlan`, `ReadinessResult`, `LiveGateInput`, `StartReadinessInput`, `StartReadinessOutcome`, `OperatorStatusInput`
- `src/phone-finish.ts`: `FinishSecretName`, `ChainIdentity`, `OwnerKeystoreRead`, `FinishDeps`, `SavedFinishSecrets`
- `src/playbooks.ts`: `PlaybookLink`, `PlaybookRetry`, `Playbook`
- `src/policy.ts`: `Policy`, `PolicyState`, `FundingMode`, `Decision`, `PolicyContext`, `AuditCheck`
- `src/pool-board.ts`: `PoolVenue`, `PoolStats`, `PoolClass`, `PoolVerdict`
- `src/pool-book.ts`: `WindowKey`, `PoolEvent`, `WindowStats`, `PoolSnapshot`, `SerializedBook`, `PoolBook`
- `src/pool-liquidity.ts`: `PoolLiquidityClient`, `PoolLiquidityRead`, `BlockedPoolRecord`
- `src/posture.ts`: `GateResult`, `PostureState`, `PostureEvaluation`
- `src/prepared-routes.ts`: `PreparedRoute`, `RouteObservation`, `RouteInvalidation`, `RouteVerdict`
- `src/prepared.ts`: `LiquidateParams`, `PreparedLiquidation`, `ArmCheck`, `ArmVerdict`
- `src/price-hook.ts`: `Watchlist`, `WatchlistRead`, `ReserveExposure`, `DependencyRead`, `OptimalRangeInput`, `OptimalRangeVerdict`, `RepeatHold`, `AlertRepeatGuard`, `PriceSocket`, `PriceTimers`, `PriceTransport`, `PriceTick`, `PriceFeedLog`, `PriceFeedOptions`, `PriceFeed`, `PriceHookLog`, `OptimalDetail`, `PriceHookOptions`, `PriceHook`, `HookSendGuardInput`, `HookSendRefusal`
- `src/price-shock.ts`: `SelectedAccount`, `RawPosition`, `RawReserveConfig`, `RawPrice`, `RawAccountData`, `RawEMode`, `PriceShockSnapshot`, `CollateralShock`, `PriceShockRow`, `PriceShockResult`
- `src/price-usd.ts`: `EthPriceSource`, `EthPriceCode`, `EthUsdReading`, `EthUsdResult`, `EthUsdUnavailable`, `PriceUsdConfig`, `PriceUsdLog`, `PriceUsdDeps`, `EthUsdPrice`
- `src/profit-floor.ts`: `ProfitFloorVerdict`
- `src/push-lane.ts`: `PoolEventName`, `PoolEvent`, `PoolLog`, `PoolEventRead`, `PushState`, `PushHealth`, `WatchStatus`
- `src/readiness.ts`: `LimitKey`, `CapCeiling`, `WiringValue`, `ProfitFloorWiring`, `RevertKind`, `PreflightRow`, `RevertOutcome`, `KeeperFundedInput`, `ReadinessEntry`, `ReadinessSummary`, `CriticalReadinessFacts`, `AbiFunctionLike`, `PolicyLimitInput`, `AuditChainFacts`, `RolesAssessment`
- `src/reconcile.ts`: `CustodyAddresses`, `BalanceLine`, `Tolerance`, `Discrepancy`, `ReconcileResult`
- `src/records.ts`: `ExecutionRecord`, `ParsedAudit`, `CsvTotals`
- `src/reliquidation-focus.ts`: `FocusStatus`, `HealthRead`, `FocusCandidate`, `RankedCandidate`, `HealthVerification`, `FocusReadPair`, `FocusInput`, `FocusRow`, `FocusCounts`, `FocusResult`, `FocusMethodInfo`, `FocusReport`
- `src/replay-loop.ts`: `ReplayStopReason`, `ReplayStopRecord`, `ReplayLoopQuote`, `FreshReplayQuote`, `ReplayAttemptResult`, `ReplayLoopAttempt`, `ReplayLoopDeps`
- `src/replay.ts`: `ReplayChainId`, `HotRoute`, `WonRoute`, `ReplayQuote`, `ReplayVerdict`, `ReplayBook`
- `src/roll.ts`: `TradeStatus`, `RollSend`, `RollTrade`, `RollSkip`, `RollExecution`, `RollData`, `TradeLine`, `WindowReport`, `FeeLedgerRow`, `PublicFeeLedgerRow`, `AttemptFeeLedgerInput`, `AttemptFeeLedgerRow`, `PolicyCaps`, `SummaryInput`, `Summary`, `RollState`, `PublisherOptions`, `RollPublisher`
- `src/rounds.ts`: `Chain`, `RoundWindow`, `WindowVerdict`
- `src/route-encode.ts`: `ExecutableLeg`, `ExecutableRoute`, `SingleLegInput`
- `src/route-plan.ts`: `RouteRequest`, `PoolOption`, `RouteRejection`, `CostInput`, `CostVerdict`, `PlannedRoute`, `RoutePlan`, `PlanInput`
- `src/rpc-pool.ts`: `PoolFetch`, `RpcPoolOptions`, `RpcAnswer`, `PoolEvent`, `HostEntry`, `RpcRevertError`, `RpcPoolError`, `RpcPool`
- `src/secrets.ts`: `SecretLayer`, `EnvEntry`, `EnvLayers`, `SecretPathOptions`, `LoadSecretsOptions`, `InitResult`, `MergeResult`, `FileSecretValue`, `ImportSummary`
- `src/self-repair.ts`: `RepairRuleId`, `RepairActionKind`, `RepairAction`, `RepairVerdict`, `RepairDecision`, `RepairConfig`, `RepairObservation`
- `src/send-fees.ts`: `PinnedFees`, `FeeEstimate`
- `src/send-proof.ts`: `MoneyRead`, `ChainBalanceRead`, `TokenBalanceProof`, `SendProofOutcome`, `SendProofRecord`, `SendProofCheck`, `SendPathSpec`
- `src/shared-ledger.ts`: `LedgerStatus`, `Outcome`, `ProjectLedger`, `Lesson`, `SharedRule`, `Indicator`
- `src/signer.ts`: `SignerRole`, `SignerSource`, `SignerPlan`, `ResolvedSigner`, `EncryptKeystoreOptions`, `OwnerSource`, `OwnerSignerPlan`, `ResolvedOwnerSigner`
- `src/sizing.ts`: `BindingLimit`, `SizeLimits`, `SizeCosts`, `SizeVerdict`
- `src/solana.ts`: `SolanaReadStamp`, `SolanaErrorCode`, `SolanaError`, `SolanaQuoteLeg`, `SolanaQuoteOk`, `SolanaQuoteFailed`, `SolanaQuoteResult`, `JupiterQuoteInput`, `SolanaRpcCallInput`, `SolanaRpcContext`, `SolanaNetworkFee`, `SolanaNetInput`, `SolanaNetResult`, `SolanaScanInput`, `SolanaScanResult`
- `src/spec.ts`: `AbiInput`, `AbiEntry`, `SpecNumber`, `Deployment`, `FunctionDoc`, `ProviderRow`, `RecordedClaim`, `Spec`, `DocText`
- `src/supabase.ts`: `SupabaseConfig`, `FetchLike`, `PostOptions`, `PostResult`, `FeeLedgerWriteRow`
- `src/swap-pause.ts`: `SwapPause`
- `src/sweep.ts`: `SweepDestination`, `TokenBalance`, `SweepPlan`
- `src/telemetry.ts`: `UsageLane`, `UsageKey`, `UsageRecord`, `UsageSummaryRow`, `UsageSummary`, `RecordResult`
- `src/terminal-style.ts`: `Tone`, `ColorStream`, `ColorEnvironment`, `LogLineParts`
- `src/timeline.ts`: `ProjectPhase`, `ContestStage`, `Violation`, `TimelineVerdict`
- `src/tip-shelf.ts`: `ShelfTransaction`, `ShelfBlock`, `ShelfBook`, `ShelfRefresh`, `ShelfFeeHistory`
- `src/triggers.ts`: `TriggerFlags`, `HeadReport`, `HealthReading`, `HeadPrice`, `DecodedHealthRow`, `RivalTake`, `TriggerSocket`, `TriggerTimers`, `TriggerRunnerOptions`, `TriggerRunner`
- `src/tuning.ts`: `Tunable`, `TuningCheck`, `AppliedTuning`
- `src/v3-math.ts`: `V3PoolState`, `V3Quote`
- `src/venues-base.ts`: `BaseVenuePool`, `BaseVenueMeasurement`
- `src/watch-check.ts`: `WatchFieldName`, `TimedReading`, `WatchCheckFields`, `WatchCheckRecord`, `WatchCheckReaders`, `WatchCheckWriter`
- `src/watch-near-alerts.ts`: `WatchNearAlertKind`, `WatchNearInputAccount`, `WatchNearInput`, `WatchNearReading`, `WatchNearReadFile`, `WatchNearAccountState`, `WatchNearAlertsState`, `WatchNearAlertPayload`, `WatchNearAlertEntry`, `ProcessWatchNearInput`, `ProcessWatchNearResult`
- `src/webhook.ts`: `KeeperEventKind`, `KeeperEvent`, `WebhookConfig`, `WebhookCode`, `WebhookResult`, `HealthWarning`, `WebhookFallback`, `WebhookDeps`, `KeeperWebhook`
- `src/ws-watch.ts`: `Transport`, `WatchHit`, `Socket`, `WatchTimers`, `WatchOptions`, `LiveWatch`
```

### B.1 Remaining missing path mentions in docs and Cloud Brain notes

These are not source imports. They are historical audit rows, red-proof fixture names, notes that name a removed or planned file, or Cloud Brain paths written from the cloud-brain folder. They were reported and left unchanged so history stays intact. 7 additional historical mentions of missing audit documents are counted here but not repeated, because the audit-path gate forbids naming missing audit files in current docs.

```text
- `docs/ARBITRAGE.md` -> `docs/EXECUTOR.md`
- `docs/AUDIT-CLAIMS.md` -> `src/audit.ts`
- `docs/CHANGELOG.md` -> `docs/EXECUTOR.md`
- `docs/CHANGELOG.md` -> `docs/watch-copy.json`
- `docs/CLOUDFLARE.md` -> `src/worker.ts`
- `docs/CLOUDFLARE.md` -> `src/providers.ts`
- `docs/CODEBASE-VALUATION-2026-12-20.md` -> `src/ChronosFlashArbV4.sol`
- `docs/CODEBASE-VALUATION-2026-12-20.md` -> `deploy/worker.js`
- `docs/CODEBASE-VALUATION-2026-12-20.md` -> `deploy/worker.js`
- `docs/INCIDENTS.md` -> `scripts/bootstrap-env.mjs`
- `docs/READINESS.md` -> `tests/records.test.ts`
- `docs/SOLANA.md` -> `src/solana.js`
- `docs/TEST-RED-PROOFS.md` -> `scripts/deploy-check.ts`
- `docs/TEST-RED-PROOFS.md` -> `scripts/missing.ts`
- `docs/TEST-RED-PROOFS.md` -> `docs/watch-copy.json`
- `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` -> `docs/CLOSURE-2026-12-21.md`
- `docs/audit/cloud-brain-guards-2026-12-19.md` -> `src/worker.ts`
- `docs/audit/cloud-brain-guards-2026-12-19.md` -> `scripts/self-heal.ts`
- `docs/audit/cloud-brain-guards-2026-12-19.md` -> `scripts/self-heal.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `scripts/deploy-check.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `scripts/self-heal.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `src/deploy-check.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `scripts/deploy-check.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `scripts/self-heal.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `scripts/deploy-check.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `src/mcp.ts`
- `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` -> `src/redact.ts`
- `docs/audit/cloudflare-build-first-3-2026-12-20.md` -> `cloud-brain/src/cron.js`
- `docs/audit/cloudflare-build-first-3-2026-12-20.md` -> `cloud-brain/src/send-lock.js`
- `docs/audit/contract-verify-plan-2026-12-20.md` -> `contracts/out/FlashLiquidator.sol/RouteExecutor.json`
- `docs/audit/floor-and-fee-fixes-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` -> `docs/FRONTRUN.md`
- `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md` -> `scripts/aave-mainnet-debtors.mjs`
- `docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md` -> `scripts/deploy-check.ts`
- `docs/audit/m265-address-list-2026-12-22.md` -> `docs/m265-fixture-probe.md`
- `docs/audit/m265-address-list-2026-12-22.md` -> `docs/m265-fixture-probe.md`
- `docs/audit/m265-address-list-2026-12-22.md` -> `docs/m265-fixture-probe.md`
- `docs/audit/m265-address-list-2026-12-22.md` -> `data/probe.json`
- `docs/audit/open-queue-2026-12-23.md` -> `scripts/chat-watcher.mjs`
- `docs/audit/open-queue-2026-12-23.md` -> `scripts/chat-watcher.mjs`
- `docs/audit/open-queue-chenzo-lines-2026-12-23.md` -> `scripts/chat-watcher.mjs`
- `docs/audit/open-queue-chenzo-lines-2026-12-23.md` -> `scripts/chat-watcher.mjs`
- `docs/audit/open-queue-chenzo-lines-2026-12-23.md` -> `scripts/fleet-watcher.mjs`
- `docs/audit/open-queue-chenzo-lines-2026-12-23.md` -> `scripts/chat-watcher.mjs`
- `docs/policies/HEADER-AUDIT.md` -> `docs/FRONTRUN.md`
- `docs/policies/RED-PROOF.md` -> `src/zz-new.ts`
- `docs/policies/RED-PROOF.md` -> `src/zz-new.ts`
- `docs/policies/RED-PROOF.md` -> `src/zz-new.ts`
- `docs/standards/POLICIES.md` -> `scripts/check-root-rules.mjs`
- `docs/standards/POLICIES.md` -> `scripts/verify-task.mjs`
- `docs/standards/POLICIES.md` -> `scripts/situation.mjs`
- `docs/standards/POLICIES.md` -> `scripts/wallets.mjs`
- `docs/standards/POLICIES.md` -> `scripts/where.mjs`
- `docs/standards/POLICIES.md` -> `scripts/check-wallet-identity.mjs`
```
