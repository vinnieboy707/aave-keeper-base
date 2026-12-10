# Reference: everything this system uses, A–Z

One alphabetical table of every name the keeper reads, runs or trusts:
environment variables, policy parameters, config fields, npm scripts, modules,
contracts, endpoints and documents. Each row carries its provenance — the file
that defines it — and the files that use it. Both are derived from the tree, not
written by hand, so a name that stops being used stops being listed and a name
that is used without a definition cannot appear.

This is an index, not a source of authority. [`policy.json`](../policy.json)
holds the money limits and [POLICY.md](POLICY.md) explains them;
[CONTROLS.md](CONTROLS.md) maps each limit to the code that enforces it. If this
table and the code disagree, the table is stale and `npm run check:layout` fails.

The table is generated. Do not hand-edit inside the markers: `npm run
layout:sync` rewrites it, and the gate fails on drift.

<!-- reference:all:start -->
**333 names · 41 config field · 1 contract · 36 doc · 26 endpoint · 62 env · 69 module · 73 npm script · 24 policy · 1 schema**

| Name | Kind | Value or definition | Where | Used by |
| --- | --- | --- | --- | --- |
| `abi.ts` | module | Every ABI and event the keeper encodes or decodes: pool, data provider, oracle, ERC-20, FlashLiquidator (liquidate, roles, pause, rescue), Uniswap factory and pool, and the Borrow event. | `src/abi.ts` | prepared.test.ts |
| `access.ts` | module | Device-only dashboard access policy: token parsing, constant-time digest comparison, private-bind classification, session cookies and the failed-login limiter. Pure; no filesystem or network access. | `src/access.ts` | access.test.ts |
| `activate` | npm script | tsx scripts/activate.ts | `package.json` | manual |
| `ACTIVATION` | doc | Activation, telemetry and failure playbooks | `docs/ACTIVATION.md` | README |
| `activation-state.ts` | module | Atomic persistence of step results and sent notices. | `src/activation-state.ts` | activation-state.test.ts |
| `activation.ts` | module | The 16-step activation graph, its states, the ramp gauge and the resume point. | `src/activation.ts` | activation.test.ts, playbooks.test.ts, timeline.test.ts |
| `AI_API_KEY` | env | (empty; set at runtime) | `.env.example` | scripts/ops-monitor.ts |
| `AI_BASE_URL` | env | https://api.openai.com/v1 | `.env.example` | scripts/ops-monitor.ts |
| `AI_MODEL` | env | (empty; set at runtime) | `.env.example` | scripts/ops-monitor.ts |
| `ALERT_WEBHOOK_URL` | env | (empty; set at runtime) | `.env.example` | src/alerts.ts, src/keeper.ts, src/playbooks.ts, scripts/keys-check.ts |
| `alerts.ts` | module | Alert delivery, channel validation and key redaction. | `src/alerts.ts` | alerts.test.ts |
| `allowedCollateralAssets` | policy | [] | `policy.json` | P-21 |
| `allowedDebtAssets` | policy | [] | `policy.json` | P-20 |
| `analyze:live` | npm script | tsx scripts/live-analysis.ts | `package.json` | manual |
| `ARM_HEALTH_FACTOR` | env | 1.02 | `.env.example` | src/config.ts |
| `ARM_TTL_MS` | env | 1200 | `.env.example` | src/competition.ts, src/config.ts, src/prepared.ts, src/tuning.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts, scripts/timeline.ts |
| `ARMED_SENDS` | env | true | `.env.example` | src/config.ts |
| `AUDIT_LOG` | env | logs/audit.jsonl | `.env.example` | src/policy.ts, scripts/audit-seal.ts, scripts/audit-verify.ts, scripts/db-sync.ts, scripts/records-export.ts, scripts/report.ts, scripts/supabase-sync.ts |
| `AUDIT-2026-12-06` | doc | First-party security audit — 6 December 2026 | `docs/AUDIT-2026-12-06.md` | README |
| `AUDIT-CANONICAL-537f581` | doc | Audit of the canonical contract at 537f581 | `docs/AUDIT-CANONICAL-537f581.md` | README |
| `audit:seal` | npm script | tsx scripts/audit-seal.ts | `package.json` | manual |
| `audit:verify` | npm script | tsx scripts/audit-verify.ts | `package.json` | verify |
| `balance` | npm script | tsx scripts/balance.ts | `package.json` | manual |
| `balance-report.ts` | module | Report contract for balances and funding diagnosis: status line, token lines and the no-ETH/tokens-only distinction. | `src/balance-report.ts` | balance-report.test.ts |
| `BASE_WS_RPC_URL` | env | wss://base-mainnet.g.alchemy.com/v2/<key> | `.env.example` | src/config.ts, scripts/status.ts |
| `BASESCAN_API_KEY` | env | (empty; set at runtime) | `.env.example` | scripts/keys-check.ts, scripts/status.ts, scripts/verify-contract.ts |
| `blockSanctionedBorrowers` | policy | true | `policy.json` | P-17 |
| `borrowers.ts` | module | Rebuilds the borrower set from Borrow logs in chunked getLogs calls with backoff. | `src/borrowers.ts` | no pin |
| `build` | npm script | tsc -p tsconfig.json | `package.json` | manual |
| `caps.ts` | module | The spend caps at the signing boundary, and the only constructor of an authorised liquidation. | `src/caps.ts` | limits.test.ts, caps.test.ts |
| `cfg.armedSends` | config field | boolean | `src/config.ts` | src/keeper.ts |
| `cfg.armHealthFactor` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.armTtlMs` | config field | number | `src/config.ts` | src/keeper.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `cfg.closeFactorBps` | config field | bigint | `src/config.ts` | src/market.ts, scripts/replay.ts |
| `cfg.concurrency` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.dataProvider` | config field | Address | `src/config.ts` | src/market.ts, scripts/headstart.ts, scripts/live-analysis.ts, scripts/replay.ts |
| `cfg.debug` | config field | boolean | `src/config.ts` | src/index.ts |
| `cfg.decisionLogRepeatMs` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.dryRun` | config field | boolean | `src/config.ts` | src/index.ts, src/keeper.ts, scripts/headstart.ts, scripts/preflight.ts |
| `cfg.flashLiquidator` | config field | Address | `src/config.ts` | src/execute.ts, src/keeper.ts, src/prepared.ts, scripts/keys-check.ts, scripts/ledger-open.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/report.ts, scripts/status.ts |
| `cfg.flashLiquidatorSource` | config field | string | `src/config.ts` | src/keeper.ts, scripts/preflight.ts |
| `cfg.gasLimit` | config field | bigint | `src/config.ts` | src/execute.ts, src/keeper.ts, src/market.ts, src/prepared.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/replay.ts |
| `cfg.hotHealthFactor` | config field | number | `src/config.ts` | src/keeper.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `cfg.hotMax` | config field | number | `src/config.ts` | src/keeper.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `cfg.keystoreFile` | config field | string | `src/config.ts` | scripts/preflight.ts, scripts/status.ts |
| `cfg.maxBorrowers` | config field | number | `src/config.ts` | src/borrowers.ts |
| `cfg.minSignerEthWei` | config field | bigint | `src/config.ts` | scripts/deploy.ts, scripts/preflight.ts |
| `cfg.operatorAddress` | config field | Address | `src/config.ts` | src/index.ts, src/signer.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/preflight.ts, scripts/status.ts, scripts/verify-contract.ts |
| `cfg.oracle` | config field | Address | `src/config.ts` | src/market.ts, src/oracle-feed.ts, scripts/deploy.ts, scripts/headstart.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/records-export.ts, scripts/replay.ts, scripts/verify-contract.ts |
| `cfg.oracleMoveBps` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.oraclePaceMs` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.ownerAddress` | config field | Address | `src/config.ts` | src/index.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/preflight.ts, scripts/status.ts, scripts/verify-contract.ts |
| `cfg.pollMs` | config field | number | `src/config.ts` | src/keeper.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `cfg.poolAddress` | config field | Address | `src/config.ts` | src/borrowers.ts, src/execute.ts, src/keeper.ts, src/market.ts, src/oracle-feed.ts, scripts/balance.ts, scripts/config-keys-check.mjs, scripts/deploy.ts, scripts/headstart.ts, scripts/ledger-open.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/records-export.ts, scripts/replay.ts, scripts/sweep.ts, scripts/verify-contract.ts |
| `cfg.priorityFeeGwei` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.privateKey` | config field | Hex | `src/config.ts` | src/chain.ts, src/index.ts, src/signer.ts, scripts/balance.ts, scripts/keys-check.ts, scripts/ledger-open.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/report.ts, scripts/status.ts, scripts/sweep.ts |
| `cfg.profitFloorBps` | config field | number | `src/config.ts` | src/keeper.ts, scripts/preflight.ts |
| `cfg.refreshMs` | config field | number | `src/config.ts` | src/keeper.ts |
| `cfg.rpcSource` | config field | string | `src/config.ts` | config only |
| `cfg.rpcUrls` | config field | string[] | `src/config.ts` | src/chain.ts, scripts/balance.ts, scripts/deploy.ts, scripts/headstart.ts, scripts/keys-check.ts, scripts/ledger-open.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/records-export.ts, scripts/replay.ts, scripts/report.ts, scripts/sweep.ts, scripts/verify-contract.ts |
| `cfg.sanctionsFile` | config field | string | `src/config.ts` | src/keeper.ts, scripts/preflight.ts, scripts/sanctions-refresh.ts |
| `cfg.scanBlocks` | config field | bigint | `src/config.ts` | src/keeper.ts, scripts/headstart.ts |
| `cfg.slippageBps` | config field | number | `src/config.ts` | src/market.ts, scripts/live-analysis.ts |
| `cfg.swapFactory` | config field | Address | `src/config.ts` | src/flash.ts, scripts/live-analysis.ts, scripts/replay.ts |
| `cfg.swapFeeTiers` | config field | number[] | `src/config.ts` | src/flash.ts, scripts/replay.ts |
| `cfg.swapRouter` | config field | Address | `src/config.ts` | scripts/deploy.ts, scripts/preflight.ts, scripts/verify-contract.ts |
| `cfg.sweepMs` | config field | number | `src/config.ts` | src/keeper.ts, scripts/headstart.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `cfg.tuning` | config field | { knob: string; value: number }[] | `src/config.ts` | src/keeper.ts |
| `cfg.weth` | config field | Address | `src/config.ts` | src/flash.ts, src/keeper.ts, src/market.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/replay.ts |
| `cfg.wsRpcUrl` | config field | string | `src/config.ts` | src/chain.ts |
| `cfg.wsSource` | config field | string | `src/config.ts` | config only |
| `chain.ts` | module | Builds the Base public client (multicall batching, 250 ms polling) and the signing wallet from cfg.privateKey, with endpoint failover. | `src/chain.ts` | prepared.test.ts |
| `check:caps` | npm script | tsx scripts/caps-check.ts | `package.json` | verify |
| `check:config` | npm script | node scripts/config-keys-check.mjs | `package.json` | verify |
| `check:contracts` | npm script | node scripts/contracts-check.mjs | `package.json` | verify |
| `check:controls` | npm script | node scripts/controls-check.mjs | `package.json` | verify |
| `check:criticality` | npm script | node scripts/criticality-check.mjs | `package.json` | verify |
| `check:docs` | npm script | node scripts/docs-check.mjs | `package.json` | verify |
| `check:layout` | npm script | node scripts/layout-check.mjs | `package.json` | verify |
| `check:loops` | npm script | tsx scripts/loops-check.ts | `package.json` | verify |
| `check:secrets` | npm script | tsx scripts/secrets-check.ts | `package.json` | verify |
| `check:security` | npm script | node scripts/security-check.mjs | `package.json` | verify |
| `check:strict` | npm script | node scripts/strict-check.mjs | `package.json` | verify |
| `check:workflows` | npm script | node scripts/workflows-check.mjs | `package.json` | verify |
| `CLOSE_FACTOR_BPS` | env | 5000 | `.env.example` | src/config.ts |
| `COMPETITION` | doc | Winning a contested liquidation | `docs/COMPETITION.md` | README |
| `competition.ts` | module | The contest policy: latency budget, tip ladder, chase stop. Decides how much of the headroom a race may cost. | `src/competition.ts` | competition.test.ts, timeline.test.ts |
| `compile:contract` | npm script | solcjs --bin --abi --optimize --output-dir contracts/build contracts/FlashLiquidator.sol && find contracts/build -name '*.bin' -empty -delete | `package.json` | verify |
| `COMPLIANCE` | doc | Compliance staging | `docs/COMPLIANCE.md` | README |
| `CONCURRENCY` | env | 6 | `.env.example` | src/config.ts, scripts/headstart.ts, scripts/replay.ts |
| `config.ts` | module | Loads .env, validates and bounds every parameter, normalizes PRIVATE_KEY, detects world-readable secret files, and exposes the typed Config. | `src/config.ts` | config-alias.test.ts, config-private-key.test.ts, prepared.test.ts |
| `CONFORMANCE` | doc | Conformance audit — keeper versus the standards it claims, 10 December 2026 | `docs/CONFORMANCE.md` | README |
| `CONTROLS` | doc | Controls, and the gate that keeps them true | `docs/CONTROLS.md` | README |
| `controls:sync` | npm script | node scripts/controls-check.mjs --write | `package.json` | manual |
| `cooldownMs` | policy | 1000 | `policy.json` | P-19 |
| `CRITICALITY` | doc | Code criticality ledger | `docs/CRITICALITY.md` | README |
| `criticality:sync` | npm script | node scripts/criticality-check.mjs --write | `package.json` | manual |
| `DASH_ALLOW_PUBLIC` | env | false | `.env.example` | src/access.ts, scripts/serve.ts |
| `DASH_HOST` | env | 127.0.0.1 | `.env.example` | scripts/serve.ts |
| `DASH_PORT` | env | 8787 | `.env.example` | scripts/serve.ts |
| `DASH_TOKEN` | env | (empty; set at runtime) | `.env.example` | src/access.ts, scripts/serve.ts |
| `dashboard.ts` | module | The dashboard and login pages as pure strings: self-contained HTML, inline CSS and browser JS with escaping, no external resource and no camera/microphone/location API. Tested rather than trusted. | `src/dashboard.ts` | dashboard.test.ts |
| `DATABASE_SSL` | env | verify | `.env.example` | src/dburl.ts |
| `DATABASE_STATEMENT_TIMEOUT_MS` | env | 30000 | `.env.example` | src/dburl.ts |
| `DATABASE_URL` | env | postgresql://postgres.<project-ref>:<password>@<host>:5432/postgres | `.env.example` | src/activation.ts, src/dburl.ts, src/playbooks.ts, scripts/db-migrate.ts |
| `db:check` | npm script | tsx scripts/db-sync.ts --dry-run | `package.json` | manual |
| `db:migrate` | npm script | tsx scripts/db-migrate.ts | `package.json` | manual |
| `db:sync` | npm script | tsx scripts/db-sync.ts | `package.json` | manual |
| `db.ts` | module | Maps the audit chain to mirror rows, refuses divergence, and holds the SQL that the sync and its schema test share. | `src/db.ts` | db-schema.test.ts, db.test.ts |
| `dburl.ts` | module | One place that decides which Postgres a tool talks to, and never prints the credentials. | `src/dburl.ts` | no pin |
| `DEBUG` | env | false | `.env.example` | src/config.ts |
| `DECISION_LOG_REPEAT_MS` | env | 300000 | `.env.example` | src/config.ts |
| `decisions.ts` | module | Per-position, per-rule log throttle so a hot tick cannot flood the audit trail. | `src/decisions.ts` | decisions.test.ts |
| `DEPLOY_KEY` | env | (empty; set at runtime) | `.env.example` | src/config.ts, src/signer.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/preflight.ts |
| `DEPLOY_KEYSTORE_FILE` | env | /absolute/path/to/owner-keystore.json | `.env.example` | src/signer.ts, scripts/deploy.ts, scripts/preflight.ts |
| `DEPLOY_KEYSTORE_PASSWORD` | env | <inline password; prefer the file> | `.env.example` | src/signer.ts, scripts/deploy.ts |
| `DEPLOY_KEYSTORE_PASSWORD_FILE` | env | /absolute/path/to/owner-password.txt | `.env.example` | src/signer.ts, scripts/preflight.ts |
| `deploy-roles.ts` | module | The role half of a deployment as pure rules: the refusals before a transaction is built (unset roles, one key in both, keeper key material named as the owner) and the read-back that owner() and operator() are exactly the addresses asked for. | `src/deploy-roles.ts` | deploy-roles.test.ts |
| `deploy:contract` | npm script | tsx scripts/deploy.ts | `package.json` | manual |
| `dev` | npm script | tsx src/index.ts | `package.json` | manual |
| `direction.ts` | module | Which way round a route pays: per-direction wins, misses and recent nets, persisted in state/directions.json, pruned by age, size and sample window, and used to stop trying a direction that has never won. | `src/direction.ts` | direction.test.ts |
| `dislocation.ts` | module | Spread z-score per pair against its own rolling mean and standard deviation, with named states (warming, stale-venue, noise, dislocated), a cost-gated verdict, and the pool book's activity signal. | `src/dislocation.ts` | dislocation.test.ts |
| `DRY_RUN` | env | true | `.env.example` | src/activation.ts, src/config.ts, src/index.ts, scripts/headstart-go.mjs, scripts/headstart.ts, scripts/preflight.ts, scripts/status.ts |
| `EDGE-MEASUREMENT` | doc | Edge measurement — what the chain says about winning a liquidation | `docs/EDGE-MEASUREMENT.md` | README |
| `env:init` | npm script | tsx scripts/secrets.ts init | `package.json` | manual |
| `event-feed.ts` | module | Per-pool subscription feed feeding the rolling book, with per-pool exponential reconnect, named stale/degraded states and a one-line health report. | `src/event-feed.ts` | event-feed.test.ts, feed.ts |
| `execute.ts` | module | Flash and direct execution paths: builds the call, simulates, sends, and charges the daily budget only when a transaction hash exists. | `src/execute.ts` | execute.test.ts |
| `fatal.ts` | module | Process-level failure path: log, audit, halt, alert and exit non-zero on an uncaught error, with a bounded alert wait. | `src/fatal.ts` | fatal.test.ts |
| `feed` | npm script | tsx scripts/feed.ts | `package.json` | manual |
| `FLASH_LIQUIDATOR` | env | (empty; set at runtime) | `.env.example` | src/activation.ts, src/config.ts, src/execute.ts, src/index.ts, src/keeper.ts, src/playbooks.ts, src/policy.ts, src/prepared.ts, scripts/keys-check.ts, scripts/preflight.ts, scripts/status.ts |
| `flash-universe.ts` | module | The flash-loan search space: providers, fees, every lendable asset with its available size, persistence, digest, and selection by size then fee with named rejections. | `src/flash-universe.ts` | flash-universe.test.ts, universe.ts |
| `flash.ts` | module | Uniswap V3 packed path encoding and the route choice from collateral to debt, with a short liquidity cache. | `src/flash.ts` | flash.test.ts, prepared.test.ts |
| `FlashLiquidator.fork.t.sol` | module | Live-Base fork suite: real Balancer flash loan, live protocol code and ABI checks. | `contracts/test/FlashLiquidator.fork.t.sol` | no pin |
| `FlashLiquidator.sol` | contract | Balancer V2 flash-funded Aave V3 liquidation with separated duties: the owner and operator are constructor arguments (a zero owner or one key in both roles is refused), the flash-loan callback is bound to the call that requested it, the owner receives profit under an oracle-priced floor the caller cannot lower, both approvals are revoked after use, a revocable hot operator can liquidate but not redirect, and the owner controls the pause and dust rescue. Also carries RouteExecutor: multi-provider flash (Aave, Balancer, Morpho, a V3 pool) with up to four V3/V4 legs and route-level bounds. | `contracts/FlashLiquidator.sol` | FlashLiquidator.fork.t.sol, RouteExecutor.fork.t.sol, FlashLiquidator.t.sol, FlashLiquidator.audit.t.sol |
| `FlashLiquidator.t.sol` | module | Forge suite for the custody contract. | `contracts/test/FlashLiquidator.t.sol` | no pin |
| `funding.ts` | module | bufferedCost / requiredBalance / assessFunding: how much ETH must exist before a send or a deploy. | `src/funding.ts` | funding.test.ts |
| `GAS_LIMIT` | env | 2500000 | `.env.example` | src/config.ts |
| `gas-bid.ts` | module | EIP-1559 bid: the worst-case cost of the whole gas limit must clear minNetProfitUsd; share-based tip with lost-race escalation bounded by the policy cap. | `src/gas-bid.ts` | gas-bid.test.ts, prepared.test.ts, limits.test.ts |
| `GLOSSARY` | doc | Vocabulary — Enterprise-Grade Definitions for On-Chain Money Handling | `docs/GLOSSARY.md` | README |
| `guide` | npm script | tsx scripts/guide.ts | `package.json` | manual |
| `headstart` | npm script | tsx scripts/headstart.ts | `package.json` | manual |
| `headstart:go` | npm script | node scripts/headstart-go.mjs | `package.json` | manual |
| `headstart.ts` | module | The head-start measurement's pure rules: ranks borrowers by health factor for the watchlist and grades each liquidation against the earliest observation (early, same-block, missed, not-watched). No money path, no chain access. | `src/headstart.ts` | deploy-units.test.ts, headstart-state.test.ts, headstart.test.ts, headstart-catchup.test.ts |
| `holdings.ts` | module | Reads every pool reserve balance for an address through getReservesList. | `src/holdings.ts` | no pin |
| `HOT_HEALTH_FACTOR` | env | 1.05 | `.env.example` | src/config.ts, src/tuning.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `HOT_MAX` | env | 64 | `.env.example` | src/config.ts, src/tuning.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `https://<ref>.supabase.co` | endpoint | https://<ref>.supabase.co | `src/supabase.ts` | src/supabase.ts |
| `https://aave.com/docs/aave-v3/overview` | endpoint | https://aave.com/docs/aave-v3/overview | `src/playbooks.ts` | src/playbooks.ts |
| `https://api.balancer.fi/pools/8453` | endpoint | https://api.balancer.fi/pools/8453 | `scripts/universe.ts` | scripts/universe.ts |
| `https://api.etherscan.io/v2/api` | endpoint | https://api.etherscan.io/v2/api | `scripts/keys-check.ts` | scripts/keys-check.ts, scripts/verify-contract.ts |
| `https://api.openai.com/v1` | endpoint | https://api.openai.com/v1 | `scripts/ops-monitor.ts` | scripts/ops-monitor.ts |
| `https://api.telegram.org/bot…/getMe` | endpoint | https://api.telegram.org/bot…/getMe | `src/alerts.ts` | src/alerts.ts |
| `https://api.telegram.org/bot…/sendMessage` | endpoint | https://api.telegram.org/bot…/sendMessage | `src/alerts.ts` | src/alerts.ts |
| `https://arbitrum-one-rpc.publicnode.com` | endpoint | https://arbitrum-one-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts |
| `https://base-rpc.publicnode.com` | endpoint | https://base-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts, scripts/make-a-trade.ts, scripts/path-scan.ts, scripts/pool-scan.ts, scripts/universe.ts |
| `https://base-rpc.publicnode.com,https://gateway.tenderly.co/public/base,https://base.drpc.org` | endpoint | https://base-rpc.publicnode.com,https://gateway.tenderly.co/public/base,https://base.drpc.org | `src/config.ts` | src/config.ts |
| `https://basescan.org` | endpoint | https://basescan.org | `src/playbooks.ts` | src/playbooks.ts |
| `https://basescan.org/verifyContract` | endpoint | https://basescan.org/verifyContract | `scripts/verify-contract.ts` | scripts/verify-contract.ts |
| `https://book.getfoundry.sh/` | endpoint | https://book.getfoundry.sh/ | `src/playbooks.ts` | src/playbooks.ts |
| `https://book.getfoundry.sh/reference/cli/cast/wallet` | endpoint | https://book.getfoundry.sh/reference/cli/cast/wallet | `src/playbooks.ts` | src/playbooks.ts |
| `https://bridge.base.org/deposit` | endpoint | https://bridge.base.org/deposit | `src/playbooks.ts` | src/playbooks.ts |
| `https://bsc-rpc.publicnode.com` | endpoint | https://bsc-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts |
| `https://docs.base.org/tools/node-providers` | endpoint | https://docs.base.org/tools/node-providers | `src/playbooks.ts` | src/playbooks.ts |
| `https://ethereum-rpc.publicnode.com` | endpoint | https://ethereum-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts |
| `https://optimism-rpc.publicnode.com` | endpoint | https://optimism-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts |
| `https://platform.openai.com/api-keys` | endpoint | https://platform.openai.com/api-keys | `src/playbooks.ts` | src/playbooks.ts |
| `https://polygon-bor-rpc.publicnode.com` | endpoint | https://polygon-bor-rpc.publicnode.com | `src/multichain.ts` | src/multichain.ts |
| `https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_ETH.txt` | endpoint | https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_ETH.txt | `src/sanctions.ts` | src/sanctions.ts |
| `https://status.base.org` | endpoint | https://status.base.org | `src/playbooks.ts` | src/playbooks.ts |
| `https://supabase.com/dashboard/project/cgahfflzotplqsanetbb` | endpoint | https://supabase.com/dashboard/project/cgahfflzotplqsanetbb | `src/playbooks.ts` | src/playbooks.ts |
| `https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks` | endpoint | https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks | `src/playbooks.ts` | src/playbooks.ts |
| `https://t.me/BotFather` | endpoint | https://t.me/BotFather | `src/playbooks.ts` | src/playbooks.ts |
| `INCIDENTS` | doc | Incidents and the guards that prevent them | `docs/INCIDENTS.md` | README |
| `INDEX` | doc | Documentation map | `docs/INDEX.md` | README |
| `index.ts` | module | CLI entry: flags, live/dry mode selection, client and wallet wiring. | `src/index.ts` | no pin |
| `keeper.ts` | module | The control loop: full sweep, hot watchlist, pre-arm, policy gate, send, payout verification, budget and state updates, alerts, periodic sweep. | `src/keeper.ts` | no pin |
| `KEYS` | doc | Keys, Validation and Compliance | `docs/KEYS.md` | README |
| `keys:check` | npm script | tsx scripts/keys-check.ts | `package.json` | manual |
| `KEYSTORE_FILE` | env | /absolute/path/to/keeper-keystore.json | `.env.example` | src/config.ts, src/index.ts, src/signer.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/ledger-open.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/secrets.ts, scripts/status.ts |
| `KEYSTORE_PASSWORD` | env | <inline password; prefer the file so it is not in the environment> | `.env.example` | src/signer.ts |
| `KEYSTORE_PASSWORD_FILE` | env | /absolute/path/to/keeper-password.txt | `.env.example` | src/signer.ts, scripts/preflight.ts |
| `KILL_SWITCH_FILE` | env | STOP | `.env.example` | src/policy.ts |
| `landing.ts` | module | How long a bid may sit: two blocks, then the opportunity is abandoned rather than replaced, with a lagging head treated as pending rather than stale. | `src/landing.ts` | landing.test.ts |
| `layout:sync` | npm script | node scripts/layout-check.mjs --write | `package.json` | manual |
| `ledger:open` | npm script | tsx scripts/ledger-open.ts | `package.json` | manual |
| `ledger:verify` | npm script | tsx scripts/ledger-verify.ts | `package.json` | verify |
| `ledger.ts` | module | Append-only double-entry ledger: refuses an unbalanced transaction, requires an intent before an outcome, hash-chains every line. | `src/ledger.ts` | ledger.test.ts |
| `limit.ts` | module | Bounded-concurrency helper shared by the keeper, the replay tool and the head-start runner: at most N calls in flight, results in input order. | `src/limit.ts` | no pin |
| `lint` | npm script | npm run typecheck && npm run check:config && npm run check:strict && npm run check:docs | `package.json` | manual |
| `liquidation-math.ts` | module | maxLiquidatableDebt (close factor with the small-position and 0.95 exceptions) and sizeLiquidation bonus/seize arithmetic in token units. | `src/liquidation-math.ts` | liquidation-math.test.ts |
| `lock.ts` | module | One keeper per host: an exclusive pid lock so two processes cannot each hold a full daily budget and sign against one key. | `src/lock.ts` | lock.test.ts |
| `logger.ts` | module | Single-line structured logging on the send path, debug gate, never-throwing metadata serialization, and USD formatting. | `src/logger.ts` | logger.test.ts |
| `MAINNET-GO-NO-GO` | doc | Mainnet GO / NO-GO — 10 December 2026 | `docs/MAINNET-GO-NO-GO.md` | README |
| `MAKE-A-TRADE` | doc | Make a trade happen — 10 December 2026 | `docs/MAKE-A-TRADE.md` | README |
| `make:trade` | npm script | tsx scripts/make-a-trade.ts | `package.json` | manual |
| `market.ts` | module | Reads account data, reserve configuration and oracle prices; prices every debt/collateral pair and returns the most profitable opportunity. | `src/market.ts` | execute.test.ts, market.test.ts, policy.test.ts, prepared.test.ts |
| `MAX_BORROWERS` | env | 5000 | `.env.example` | src/config.ts, scripts/live-analysis.ts |
| `maxConsecutiveFailures` | policy | 3 | `policy.json` | P-18 |
| `maxDailyGasUsd` | policy | 300 | `policy.json` | P-03, CAPS-CHECK |
| `maxDailyRepayUsd` | policy | 10000 | `policy.json` | P-02, CAPS-CHECK |
| `maxDebtToCoverUsd` | policy | 2500 | `policy.json` | P-01, CAPS-CHECK |
| `maxFlashFeeBps` | policy | 10 | `policy.json` | P-15 |
| `maxGasPriceGwei` | policy | 50 | `policy.json` | P-05 |
| `maxGasUsd` | policy | 60 | `policy.json` | P-11, CAPS-CHECK |
| `maxHealthFactor` | policy | 0.999 | `policy.json` | P-07 |
| `maxPriorityFeeGwei` | policy | 15 | `policy.json` | P-06 |
| `maxSlippageBps` | policy | 100 | `policy.json` | P-09 |
| `maxTipShareBps` | policy | 8000 | `policy.json` | P-13 |
| `MIN_SIGNER_ETH` | env | 0.005 | `.env.example` | src/balance-report.ts, src/config.ts, src/funding.ts, src/playbooks.ts, scripts/deploy.ts, scripts/preflight.ts |
| `minBonusBps` | policy | 300 | `policy.json` | P-10 |
| `minHealthFactor` | policy | 0.5 | `policy.json` | P-08 |
| `minNetProfitUsd` | policy | 5 | `policy.json` | P-04 |
| `MONEY-HANDLING-STANDARD` | doc | Money-Handling Standard | `docs/MONEY-HANDLING-STANDARD.md` | README |
| `multichain.ts` | module | Reads native balances across the chains an operator might have funded and turns a Base zero into a statement about where the money actually is. | `src/multichain.ts` | multichain.test.ts |
| `notices.ts` | module | Lifecycle notices for idle, stable, resolved and blocked states, with throttle windows. | `src/notices.ts` | activation-state.test.ts, notices.test.ts |
| `once` | npm script | tsx src/index.ts --once | `package.json` | manual |
| `OPERATOR_ADDRESS` | env | 0x... | `.env.example` | src/config.ts, src/deploy-roles.ts, src/index.ts, src/playbooks.ts, src/signer.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/preflight.ts, scripts/status.ts, scripts/verify-contract.ts |
| `ops:apply` | npm script | tsx scripts/ops-apply.ts | `package.json` | manual |
| `ops:monitor` | npm script | tsx scripts/ops-monitor.ts | `package.json` | manual |
| `ops.ts` | module | Deterministic findings over the mirror, and the only shape an AI proposal may take. | `src/ops.ts` | ops.test.ts |
| `ORACLE_MOVE_BPS` | env | 10 | `.env.example` | src/config.ts |
| `ORACLE_POLL_MS` | env | 100 | `.env.example` | src/config.ts |
| `oracle-feed.ts` | module | Price baseline and bps moves for the fast path; missing data never looks like a crash. | `src/oracle-feed.ts` | oracle-feed.test.ts |
| `outcomes.ts` | module | isOurFault: a failed attempt counts against the keeper only when the position is still liquidatable afterwards. | `src/outcomes.ts` | outcomes.test.ts |
| `OWNER_ADDRESS` | env | 0x... | `.env.example` | src/config.ts, src/deploy-roles.ts, src/readiness.ts, src/signer.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/preflight.ts, scripts/status.ts, scripts/verify-contract.ts |
| `path-finder.ts` | module | Enumerates every simple directed cycle up to a hop cap, deduplicating rotations but not directions. | `src/path-finder.ts` | path-finder.test.ts |
| `paths` | npm script | tsx scripts/path-scan.ts | `package.json` | manual |
| `payout.ts` | module | Decodes the Liquidated event and verifies the owner actually received the profit the contract reported; the verification rules are pure. | `src/payout.ts` | payout.test.ts, payout-outcome.test.ts |
| `playbooks.ts` | module | The failure catalogue: meaning, automatic response, human steps, links and retry policy. | `src/playbooks.ts` | playbooks.test.ts |
| `POLICY` | doc | Policy and Verification | `docs/POLICY.md` | README |
| `POLICY_FILE` | env | policy.json | `.env.example` | src/policy.ts |
| `POLICY_STATE_FILE` | env | state/policy-state.json | `.env.example` | src/policy.ts, scripts/layout-check.mjs |
| `policy:check` | npm script | tsx scripts/policy-check.ts | `package.json` | manual |
| `policy.ts` | module | Machine-enforced risk limits, daily budget, cooldown, breaker, kill switch, state persistence, the policy digest, and a hash-chained audit trail with a verifier. | `src/policy.ts` | audit-chain.test.ts, compliance.test.ts, execute.test.ts, gas-bid.test.ts, outcomes.test.ts, policy.test.ts, prepared.test.ts, limits.test.ts |
| `POLL_MS` | env | 100 | `.env.example` | src/competition.ts, src/config.ts, src/tuning.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts, scripts/timeline.ts |
| `pool-board.ts` | module | Competition scoring: swaps/hour, trader diversity, staleness, depth, neighbour fee and winner contact into a 0-100 neglect score, with contested/illiquid exclusions, ranking and log-return divergence. | `src/pool-board.ts` | pool-board.test.ts |
| `pool-book.ts` | module | A bounded rolling book per pool (1m/5m/1h/24h): swaps, volume, imbalance, price velocity, volatility, and blocks since the last $100 swap, with stream gaps and disappearing venues reported as gaps. | `src/pool-book.ts` | pool-book.test.ts |
| `POOL-SEARCH` | doc | The flash universe and the pool board | `docs/POOL-SEARCH.md` | README |
| `pools` | npm script | tsx scripts/pool-scan.ts | `package.json` | manual |
| `preflight` | npm script | tsx scripts/preflight.ts | `package.json` | manual |
| `prepared.ts` | module | Pre-signs the flash liquidation within a short TTL, leaves the profit floor to the contract so the payload cannot lower it, re-checks validity against the deciding read, and broadcasts the raw transaction. | `src/prepared.ts` | prepared.test.ts |
| `PRIORITY_FEE_GWEI` | env | 0.3 | `.env.example` | src/config.ts |
| `PRIVATE_KEY` | env | 0x... | `.env.example` | src/chain.ts, src/config.ts, src/execute.ts, src/index.ts, src/signer.ts, scripts/balance.ts, scripts/deploy.ts, scripts/keys-check.ts, scripts/ledger-open.ts, scripts/preflight.ts, scripts/reconcile.ts, scripts/secrets.ts, scripts/security-check.mjs, scripts/status.ts, scripts/sweep.ts |
| `PROFIT_FLOOR_BPS` | env | 300 | `.env.example` | src/config.ts, src/market.ts, scripts/preflight.ts |
| `PROFIT-AUDIT-REAL` | doc | Profit audit, re-derived from Base — 7 December 2026 | `docs/PROFIT-AUDIT-REAL.md` | README |
| `PROFIT-OPTIONS` | doc | Profit options — measured on Base, 6 December 2026 | `docs/PROFIT-OPTIONS.md` | README |
| `READINESS` | doc | Destination and readiness | `docs/READINESS.md` | README |
| `readiness.ts` | module | The pure rules preflight applies to a deployed contract: the approved cap ceilings, the seven constructor values compared with the config, and what a revert from liquidate means, so an authorisation refusal cannot be read as a normal protocol revert. | `src/readiness.ts` | readiness.test.ts |
| `ready` | npm script | npm run check:config && npm run keys:check && npm run preflight | `package.json` | manual |
| `REBUILD` | doc | Rebuild from nothing | `docs/REBUILD.md` | README |
| `reconcile` | npm script | tsx scripts/reconcile.ts | `package.json` | manual |
| `reconcile.ts` | module | Compares the books with a chain reading under a stated tolerance. | `src/reconcile.ts` | reconcile.test.ts |
| `records:export` | npm script | tsx scripts/records-export.ts | `package.json` | manual |
| `records.ts` | module | Turns the audit trail into filing rows: parses executed lines, computes USD in 8-decimal integers, renders CSV without dropping a row. | `src/records.ts` | records-export.test.ts |
| `REFERENCE` | doc | Reference: everything this system uses, A–Z | `docs/REFERENCE.md` | README |
| `REFRESH_MS` | env | 600000 | `.env.example` | src/config.ts |
| `replay` | npm script | tsx scripts/replay.ts | `package.json` | manual |
| `replay.ts` | module | Decides whether a route that just won may fire again: replays only on a fresh quote that clears the contract floor and both caps, pauses 2 s after one revert, retires after two, and keeps at most eight routes for five minutes. | `src/replay.ts` | replay.test.ts |
| `report` | npm script | tsx scripts/report.ts | `package.json` | manual |
| `REPORTING` | doc | The roll — one report per 100 executions | `docs/REPORTING.md` | README |
| `requireFlashFunding` | policy | true | `policy.json` | P-22 |
| `requireOperatorSeparation` | policy | true | `policy.json` | P-23 |
| `requirePayoutVerification` | policy | true | `policy.json` | P-16 |
| `review:idle` | npm script | bash scripts/review-idle.sh | `package.json` | manual |
| `roll.ts` | module | The roll: reads the audit chain, builds a 100-transaction window with exact integer USD, renders the lifetime summary, and queues an undelivered report for retry. | `src/roll.ts` | roll.test.ts |
| `route-encode.ts` | module | Encodes the exact RouteExecutor calldata the keeper signs: provider id, asset, amount, legs, and the two route-level bounds. Shared fixture with the Solidity fork test. | `src/route-encode.ts` | route-encode.test.ts |
| `route-plan.ts` | module | The cost gate in bps of debt and the provider x pool route planner: floor-unreachable, cost-above-bonus, gas cap, and a named rule for every rejected route. | `src/route-plan.ts` | route-plan.test.ts |
| `RouteExecutor.fork.t.sol` | module | Fork suite for the route executor: two-leg crossing tiers, three-hop, V4 leg, Balancer baseline, one refusal per guard, and the shared fixture. | `contracts/test/RouteExecutor.fork.t.sol` | no pin |
| `RPC_URL` | env | https://base-rpc.publicnode.com,https://gateway.tenderly.co/public/base,https://base.drpc.org | `.env.example` | src/config.ts, src/index.ts, src/logger.ts, src/playbooks.ts, scripts/feed.ts, scripts/keys-check.ts, scripts/path-scan.ts, scripts/pool-scan.ts, scripts/replay.ts, scripts/status.ts, scripts/universe.ts |
| `RUNBOOK` | doc | Runbook | `docs/RUNBOOK.md` | README |
| `RUNBOOK-OPS` | doc | Operations runbook — the 72-hour head-start measurement | `docs/RUNBOOK-OPS.md` | README |
| `SANCTIONS_FILE` | env | data/sanctions.txt | `.env.example` | src/config.ts |
| `sanctions:refresh` | npm script | tsx scripts/sanctions-refresh.ts | `package.json` | manual |
| `sanctions.ts` | module | Parses the OFAC ETH list, fails closed when it is missing or empty, and computes a digest of the screening set. | `src/sanctions.ts` | sanctions.test.ts |
| `SCAN_BLOCKS` | env | 432000 | `.env.example` | src/config.ts |
| `schema.sql` | schema | The committed Postgres schema for the records mirror: chain lines, executions, cursor and byte-exact archives, with RLS on and anon revoked. | `db/schema.sql` | no pin |
| `secrets:import` | npm script | tsx scripts/secrets.ts import | `package.json` | manual |
| `secrets.ts` | module | One resolver for where a setting comes from: real environment, then the user-level secrets file ($XDG_CONFIG_HOME/aave-keeper/secrets.env, default ~/.config), then the project .env, then the .env.example defaults. Parses KEY=VALUE without printing values, records the winning layer for status, creates both files at mode 600 and repairs loose modes, and merges an exported file into the user file with a mode-600 backup. | `src/secrets.ts` | secrets.test.ts |
| `SECURITY` | doc | Security controls | `docs/SECURITY.md` | README |
| `serve` | npm script | tsx scripts/serve.ts | `package.json` | manual |
| `SERVER` | doc | The dashboard server | `docs/SERVER.md` | README |
| `signer.ts` | module | The single seam that decides which key signs: raw env key or encrypted v3 keystore, owner-only file checks, scrypt/PBKDF2 decryption, MAC and address verification, operator-address match, and the live operator-separation law. | `src/signer.ts` | signer.test.ts |
| `SLIPPAGE_BPS` | env | 30 | `.env.example` | src/config.ts, src/market.ts |
| `STANDARDS` | doc | Standards conformance | `docs/STANDARDS.md` | README |
| `start` | npm script | node dist/index.js | `package.json` | manual |
| `START-HERE` | doc | Start here | `docs/START-HERE.md` | README |
| `status` | npm script | tsx scripts/status.ts | `package.json` | manual |
| `STRICT` | doc | Strict mode | `docs/STRICT.md` | README |
| `supabase:check` | npm script | tsx scripts/supabase-sync.ts --dry-run | `package.json` | manual |
| `supabase:sync` | npm script | tsx scripts/supabase-sync.ts | `package.json` | manual |
| `supabase.ts` | module | Talks to Supabase over PostgREST and Storage: the keeper schema profile, append-only inserts, batching, retry, and error text that never carries the service key. | `src/supabase.ts` | supabase.test.ts |
| `SWAP_FACTORY` | env | 0x33128a8fC17869897dcE68Ed026d694621f6FDfD | `.env.example` | src/config.ts |
| `SWAP_FEE_TIERS` | env | 100,500,3000,10000 | `.env.example` | src/config.ts |
| `SWAP_ROUTER` | env | 0x2626664c2603336E57B271c5C0b26F421741e481 | `.env.example` | src/config.ts |
| `sweep` | npm script | tsx scripts/sweep.ts | `package.json` | manual |
| `SWEEP_KEEP_ETH` | env | 0.005 | `.env.example` | scripts/sweep.ts |
| `SWEEP_MS` | env | 15000 | `.env.example` | src/config.ts, src/tuning.ts, scripts/ops-apply.ts, scripts/ops-monitor.ts |
| `SWEEP_TO` | env | (empty; set at runtime) | `.env.example` | scripts/sweep.ts |
| `sweep.ts` | module | Pure sweep arithmetic: which non-zero tokens to move and how much ETH to keep as the gas reserve. | `src/sweep.ts` | sweep.test.ts |
| `SYSTEM-MAP` | doc | System map — how a liquidation becomes money, and where it stops | `docs/SYSTEM-MAP.md` | README |
| `TELEGRAM_BOT_TOKEN` | env | (empty; set at runtime) | `.env.example` | src/alerts.ts, src/keeper.ts, src/playbooks.ts |
| `TELEGRAM_CHAT_ID` | env | (empty; set at runtime) | `.env.example` | src/alerts.ts, src/keeper.ts, src/playbooks.ts |
| `telemetry` | npm script | tsx scripts/telemetry.ts | `package.json` | manual |
| `telemetry.ts` | module | Records which key did what, at what latency, and refuses a credential-shaped value. | `src/telemetry.ts` | telemetry.test.ts |
| `TERMUX` | doc | Termux setup | `docs/TERMUX.md` | README |
| `test` | npm script | node --import tsx --test tests/*.test.ts | `package.json` | verify |
| `test:audit` | npm script | bash scripts/test-audit-verify.sh | `package.json` | verify |
| `test:balance` | npm script | node --import tsx --test tests/balance-report.test.ts | `package.json` | verify |
| `test:contract` | npm script | bash scripts/test-contract.sh | `package.json` | verify |
| `test:empty` | npm script | node scripts/empty-check.mjs | `package.json` | verify |
| `test:fork` | npm script | node scripts/test-fork.mjs | `package.json` | manual |
| `test:mutation` | npm script | node scripts/mutation-check.mjs | `package.json` | manual |
| `test:red` | npm script | node scripts/red-check.mjs | `package.json` | verify |
| `test:review` | npm script | bash scripts/test-review-idle.sh | `package.json` | verify |
| `TIMELINE` | doc | The timeline, and the laws that keep it in order | `docs/TIMELINE.md` | README |
| `timeline` | npm script | tsx scripts/timeline.ts | `package.json` | verify |
| `timeline.ts` | module | The ordering laws between the project clock and the contest clock; a checker, not a send-path module. | `src/timeline.ts` | timeline.test.ts |
| `TIMING` | doc | Timing and location | `docs/TIMING.md` | README |
| `timing.ts` | module | Timing and location policy for the head-start measurement: monotonic-vs-wall-clock rules, chain-clock skew, observation staleness, millisecond head start and endpoint host. Pure; no chain or filesystem access. | `src/timing.ts` | timing.test.ts |
| `tip-shelf.ts` | module | The tip shelf: reads landed transactions' effective offers from the last twenty blocks, bids the nearest-rank p75, decays each sample's excess over the operator floor by half every minute, and refreshes off the send path. | `src/tip-shelf.ts` | tip-shelf.test.ts |
| `tipEscalationStepBps` | policy | 2000 | `policy.json` | P-14 |
| `tipShareBps` | policy | 2000 | `policy.json` | P-12 |
| `TROUBLESHOOTING` | doc | Advanced troubleshooting | `docs/TROUBLESHOOTING.md` | README |
| `TUNING_FILE` | env | state/tuning.json | `.env.example` | src/config.ts, scripts/ops-apply.ts |
| `tuning.ts` | module | The bounded operational knob allowlist. Money parameters have no name here, so no file, row or prompt can reach one. | `src/tuning.ts` | tuning.test.ts |
| `typecheck` | npm script | tsc --noEmit -p tsconfig.json && tsc -p tsconfig.scripts.json && tsc --noEmit -p tsconfig.tests.json | `package.json` | verify |
| `universe` | npm script | tsx scripts/universe.ts | `package.json` | manual |
| `v3-math.ts` | module | Exact Uniswap V3 exact-input quote from sqrtPriceX96 and in-range liquidity, with price limits and a path composer. | `src/v3-math.ts` | v3-math.test.ts |
| `verify` | npm script | npm run typecheck && npm run compile:contract && npm run check:contracts && npm test && npm run test:contract && npm run test:balance && npm run test:review && npm run… | `package.json` | the one gate |
| `VERIFY_API_URL` | env | https://api.etherscan.io/v2/api | `.env.example` | scripts/keys-check.ts, scripts/verify-contract.ts |
| `verify:contract` | npm script | tsx scripts/verify-contract.ts | `package.json` | manual |
| `version` | policy | 2 | `policy.json` | P-24 |
| `WETH` | env | 0x4200000000000000000000000000000000000006 | `.env.example` | src/config.ts, src/pool-board.ts, scripts/caps-check.ts, scripts/deploy.ts, scripts/live-analysis.ts, scripts/preflight.ts, scripts/records-export.ts, scripts/replay.ts |

<!-- reference:all:end -->

## The API call budget

What every outbound call is for, the parameters it uses, and why it is the
smallest number of calls that can do the job. Numbers marked *measured* were
taken against Base mainnet on 2026-12-05 from this repository; the rest are the
constants in `src/chain.ts`, `src/market.ts`, `src/borrowers.ts` and
`src/config.ts`.

### JSON-RPC (Base mainnet only)

| Call | Parameters | Cadence | Why it is not waste |
| --- | --- | --- | --- |
| `eth_chainId` | none | once at startup | The one call that proves the RPC is 8453 before a wallet exists. |
| `eth_blockNumber` | none | startup, then once per borrower refresh (`REFRESH_MS`, 600s) | The scan cursor. Never polled for its own sake. |
| `eth_getLogs` | `address` = Aave pool, `event` = `Borrow` (topic0 filter), 40,000-block window, halves to 250 on refusal | once per refresh, ~10 calls for a day of history *(measured)* | Filtered at the node: one event, one contract. A 2,000-block window measured 216 calls for the same day; 40,000 measured 10 and 80,000 is refused. |
| `eth_call` `getUserAccountData` | one borrower per call | every sweep (`SWEEP_MS`, 15s) for all tracked borrowers; every hot tick (`POLL_MS`, 100ms) for watchlist members (`HOT_MAX`, 64) | The only read that decides whether a position is worth the per-reserve scan. Passed forward into `assess()` so the same tick never repeats it. |
| `eth_call` `getUserReserveData` | one reserve per call | only for a position already below 1.0 | 15 calls on Base, and only after the cheap account read said the position is unhealthy. |
| `eth_call` `getReservesList` | none | once per 600s *(one cache, shared)* | `MarketReader` owns the cache and hands the list to the price watch; before this, both components asked separately. |
| `eth_call` `getReserveConfigurationData` + `symbol` | one reserve per call | per reserve, cached 300s | Decimals and liquidation bonus do not change per tick. |
| `eth_call` Multicall3 `aggregate3` | `getAssetPrice` for every reserve, `allowFailure: true` | one call per `ORACLE_POLL_MS` (100ms) | All 15 Base prices in a single call, so a board-wide check costs one round trip. `allowFailure` means one dead feed neither blinds the board nor triggers a retry. |
| `eth_call` `getAssetPrice` | one asset | on demand, cached 30s | The per-asset price used to size profit when the multicall is not the caller. |
| `eth_gasPrice` | none | cached 15s | Feeds the profit estimate, not the bid: the bid reads the block base fee instead. |
| `eth_getBlockByNumber` | `latest`, `includeTransactions: false` | once per fee bid | The base fee of the block the transaction will compete for. Bodies (`includeTransactions: true`) are never fetched. |
| `eth_call` `balanceOf` | the operator address | once before a flash send, once after the receipt | The payout proof: without both reads, "profit reached the wallet" is an assertion, not a fact. |
| `eth_call` `allowance` | operator → Aave pool | once per direct-mode send | Only direct funding needs it; flash mode never holds the debt asset. |
| `eth_getTransactionCount` | `pending` | once per pre-signed payload, refreshed every `ARM_TTL_MS` (1,200ms) | A signature is bound to a nonce; the count is read when the payload is built, not per tick. |
| `eth_estimateGas` / `eth_call` simulation | the exact liquidation calldata | once per send on the simulated path | Skipped entirely when a valid pre-signed payload is broadcast. |
| `eth_sendRawTransaction` | one signed transaction | once per send | The only irreversible call. |
| `eth_getTransactionReceipt` | the send hash | polled at `pollingInterval` 250ms until mined | Base seals a block every 200ms; viem's 4s default would add 20 blocks of latency. |

### Other APIs

| API | Parameters | Cadence |
| --- | --- | --- |
| Etherscan v2 (Basescan) verify | one `POST` (contract source), then one `GET` (`getsourcecode`) to confirm | once per `npm run verify:contract` |
| Telegram Bot API | one `POST sendMessage` per alert; one `getMe` per `npm run keys:check` | per event |
| Discord webhook | one `POST` per alert | per event |
| Aave, Balancer, Uniswap reads | none beyond the JSON-RPC calls above | — |

There is no analytics, telemetry, hosted database or third-party price feed in
the runtime path.

### Transport and cache parameters

| Parameter | Value | Where | Why |
| --- | --- | --- | --- |
| JSON-RPC batch (`batch.multicall`) | true | `src/chain.ts` | Concurrent `eth_call`s in one tick are coalesced into one HTTP request. 90 calls for six borrowers cost one round trip, not 90. |
| `pollingInterval` | 250ms | `src/chain.ts` | Matches Base's 200ms block cadence. |
| `retryCount` / `retryDelay` | 2 / 400ms | `src/chain.ts` | Bounded retries; a dead endpoint fails over instead of hanging. |
| Read / write timeout | 20s / 30s | `src/chain.ts` | A read may retry; a signed write must not be resubmitted ambiguously. |
| Endpoint fallback | `rank: false` | `src/chain.ts` | Stay on the first endpoint. Ranking would probe every other endpoint with an extra call per check. |
| Price cache | 30s | `src/market.ts` | Prices move, but not between two reads of the same tick. |
| Reserve metadata cache | 300s | `src/market.ts` | Decimals and bonus are effectively static. |
| Reserve list cache | 600s | `src/market.ts` | A new reserve is a governance event, not a tick event. |
| Gas price cache | 15s | `src/market.ts` | Used for the profit estimate only; the send path reads the live base fee. |
| `eth_getLogs` window | 40,000 blocks, min 250 | `src/borrowers.ts` | Measured: 10 calls per day of history instead of 216, on the same public endpoint. |
| Decision log repeat | 300s | `src/decisions.ts` | One audit line per position per decision window, not ~172,800 a day. |

### The rules that keep it zero-waste

1. **A read made this tick is passed forward.** `assess(user, known)` never
   re-reads `getUserAccountData` that `screen()` just fetched.
2. **Fan out, then batch.** Per-reserve reads are issued together so viem sends
   them as one HTTP request; nothing is awaited in a serial loop that could be
   parallel.
3. **Cache by change rate.** A value that cannot change inside the window is not
   re-read, and a value that must be fresh (base fee, balances) is never cached.
4. **Filter at the node.** Logs are requested by contract and topic, never
   fetched whole and filtered locally.
5. **One owner per cache.** Two components do not each keep their own copy of
   the same on-chain state; the reserve list has one cache and one reader.
6. **Live runs need a paid RPC.** The public endpoint refuses an 80,000-block
   `eth_getLogs` window and throttles reads; it is the floor this code degrades
   gracefully to, not the endpoint to run live on.
