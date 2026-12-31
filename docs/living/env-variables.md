<!-- living-doc: doc=env-variables edition=8c487700082b commit=78bf7e67 date=2026-12-31 -->
# Environment variables — name, required flag, default and where read

Purpose: List each environment variable name, whether it is required, its documented default and where it is read, from env canon and source scan.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 8c487700082b

Names: 221. Required: 9. Optional: 212. Source of truth: `data/env-canon.json`; defaults shown are active assignments in `.env.example` only.

| Name | Required | Kind | Default in .env.example | Where read or referenced |
| --- | --- | --- | --- | --- |
| `ACROSS_API_KEY` | optional | setting | not set in .env.example | `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `scripts/scout-radar.ts` |
| `ACTIONLINT_BIN` | optional | runtime | not set in .env.example | `scripts/workflows-check.mjs` |
| `AGENT_BOARDS_FILE` | optional | runtime | not set in .env.example | `src/solomon.mjs`, `scripts/agent-board.mjs`, `scripts/check-agent-boards.mjs` |
| `AI_API_KEY` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `scripts/ops-monitor.ts`, `.env.example` |
| `AI_BASE_URL` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `scripts/ops-monitor.ts`, `.env.example` |
| `AI_MODEL` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `scripts/ops-monitor.ts`, `.env.example` |
| `ALCHEMY_API_KEY` | optional | runtime | not set in .env.example | `src/integrations.ts`, `scripts/api-routes-check.ts`, `scripts/host-latency.mjs` |
| `ALERT_NTFY_TOKEN` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/finish-plan.mjs`, `src/phone-command.ts` |
| `ALERT_NTFY_TOPIC` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/finish-plan.mjs`, `src/money-capabilities.ts` |
| `ALERT_NTFY_URL` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/finish-plan.mjs`, `src/money-capabilities.ts` |
| `ALERT_WEBHOOK_URL` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/keeper.ts`, `src/money-capabilities.ts` |
| `ARB_ONE_RPC` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts`, `cloud-brain/src/providers.ts` |
| `ARB_ONE_WSS` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts`, `cloud-brain/src/providers.ts` |
| `ARB_SPRAY_FORK_LOOPBACK` | optional | runtime | not set in .env.example | `scripts/arb-spray-fork.ts`, `scripts/arb-spray.ts`, `.env.example` |
| `ARB_SPRAY_FORK_PORT` | optional | runtime | not set in .env.example | `scripts/arb-spray-fork.ts`, `.env.example` |
| `ARBITRUM_RPC_URL` | optional | runtime | not set in .env.example | `scripts/arb-heartbeat.ts`, `scripts/arb-spray-ping.ts`, `scripts/arb-spray-ready.ts` |
| `ARM_HEALTH_FACTOR` | optional | setting | 1.02 | `src/config.ts`, `.env.example` |
| `ARM_TTL_MS` | optional | setting | 1200 | `src/competition.ts`, `src/config.ts`, `src/keeper.ts` |
| `ARMED_SENDS` | optional | setting | true | `src/config.ts`, `.env.example` |
| `ATTEMPTS_LOG` | optional | runtime | not set in .env.example | `src/attempts.ts` |
| `AUDIT_LOG` | optional | setting | not set in .env.example | `src/policy.ts`, `scripts/audit-seal.ts`, `scripts/audit-verify.ts` |
| `AUTO_MAX_TRADE_USD` | optional | setting | not set in .env.example | `src/config.ts`, `src/market.ts`, `src/sizing.ts` |
| `BASE_RPC_URL` | optional | runtime | not set in .env.example | `src/config.ts`, `src/rpc-pool.ts`, `scripts/arb-heartbeat.ts` |
| `BASE_WS_RPC_URL` | optional | setting | not set in .env.example | `src/config.ts`, `scripts/host-latency.mjs`, `scripts/import-secrets.mjs` |
| `BASE_WS_URL` | optional | runtime | not set in .env.example | `scripts/watch.ts` |
| `BRAIN_HEARTBEAT_MS` | optional | setting | not set in .env.example | `src/brain-heartbeat.ts`, `.env.example` |
| `BRAIN_TOKEN` | optional | setting | not set in .env.example | `src/brain-heartbeat.ts`, `src/keeper.ts`, `scripts/api-routes-check.ts` |
| `BRAIN_URL` | optional | setting | not set in .env.example | `src/brain-heartbeat.ts`, `scripts/import-secrets.mjs`, `.env.example` |
| `BUCKETS_SCAN_LIMIT` | optional | runtime | not set in .env.example | `scripts/borrower-buckets-scan.mjs` |
| `BUNDLE_ABOVE_NET_USD` | optional | setting | not set in .env.example | `src/config.ts`, `.env.example` |
| `CHAIN_ID` | optional | setting | not set in .env.example | `src/allow-paths.ts`, `src/chains.ts`, `src/config.ts` |
| `CLOSE_FACTOR_BPS` | required | setting | 5000 | `src/config.ts`, `src/reliquidation-focus.ts`, `scripts/fork-mainnet.ts` |
| `CLOUDFLARE_ACC_ID` | optional | setting | not set in .env.example | `scripts/host-latency.mjs`, `scripts/import-secrets.mjs`, `scripts/model-fallback-check.ts` |
| `CLOUDFLARE_ACCESS_KEY_ID` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/providers.ts`, `cloud-brain/src/types.ts` |
| `CLOUDFLARE_ACCOUNT_ID` | optional | setting | not set in .env.example | `src/model-fallback.ts`, `scripts/daily-ops.ts`, `scripts/import-secrets.mjs` |
| `CLOUDFLARE_API_TOKEN` | optional | setting | not set in .env.example | `src/model-fallback.ts`, `scripts/daily-ops.ts`, `scripts/host-latency.mjs` |
| `CLOUDFLARE_S3_API_ENDPOINT` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/providers.ts`, `cloud-brain/src/redact.ts` |
| `CLOUDFLARE_SECRET_ACCESS_KEY` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/providers.ts`, `cloud-brain/src/types.ts` |
| `COINMARKETCAP_API_KEY` | optional | setting | (empty) | `src/api-routes.ts`, `src/money-alerts.ts`, `src/money-capabilities.ts` |
| `CONCURRENCY` | optional | setting | 6 | `src/config.ts`, `scripts/headstart.ts`, `scripts/replay.ts` |
| `CRYPTOCOMPARE_API_KEY` | optional | setting | (empty) | `src/api-routes.ts`, `src/money-alerts.ts`, `src/money-capabilities.ts` |
| `DASH_ALLOW_PUBLIC` | optional | setting | not set in .env.example | `src/access.ts`, `scripts/serve.ts`, `scripts/site-serve.ts` |
| `DASH_BASHRC` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_CHRONOS_URL` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_HOME` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_HOST` | optional | setting | not set in .env.example | `scripts/dashboard.sh`, `scripts/serve.ts`, `scripts/site-serve.ts` |
| `DASH_KEEPER_SITE_URL` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_PM2_NAME` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_PORT` | optional | setting | not set in .env.example | `scripts/dashboard.sh`, `scripts/serve.ts`, `scripts/site-serve.ts` |
| `DASH_PUBLIC_ORIGIN` | optional | setting | not set in .env.example | `scripts/serve.ts`, `.env.example` |
| `DASH_REMOTE_HOST` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_REMOTE_PORT` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_REMOTE_SHARED_DIR` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_REMOTE_USER` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_REPO_ROOT` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_SHARED_DIR` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_STARTUP_SCREEN` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DASH_TOKEN` | optional | setting | not set in .env.example | `src/access.ts`, `src/site-pages.ts`, `scripts/dashboard.sh` |
| `DASH_WORKSPACES_ROOT` | optional | setting | not set in .env.example | `scripts/dashboard.sh` |
| `DATABASE_SSL` | optional | setting | not set in .env.example | `src/dburl.ts`, `.env.example` |
| `DATABASE_STATEMENT_TIMEOUT_MS` | optional | setting | not set in .env.example | `src/dburl.ts`, `.env.example` |
| `DATABASE_URL` | optional | setting | not set in .env.example | `src/activation.ts`, `src/dburl.ts`, `src/playbooks.ts` |
| `DEBT_LOOP_FILE` | optional | runtime | not set in .env.example | `scripts/debt-loop.ts` |
| `DEBUG` | optional | setting | false | `src/config.ts`, `src/terminal-style.ts`, `.env.example` |
| `DECISION_LOG_REPEAT_MS` | optional | setting | 300000 | `src/config.ts`, `.env.example` |
| `DEPLOY_GATE_STAGE_FILE` | optional | runtime | not set in .env.example | `scripts/deploy-gate.ts`, `scripts/deploy-stage.ts` |
| `DEPLOY_GATE_STAGE_JSON` | optional | runtime | not set in .env.example | `scripts/deploy-gate.ts`, `deploy/termux/deploy-base.sh`, `.github/workflows/deploy.yml` |
| `DEPLOY_KEY` | optional | setting | not set in .env.example | `src/config.ts`, `src/money-capabilities.ts`, `src/phone-finish.ts` |
| `DEPLOY_KEYSTORE_FILE` | optional | setting | not set in .env.example | `src/signer.ts`, `scripts/deploy.ts`, `scripts/import-secrets.mjs` |
| `DEPLOY_KEYSTORE_PASSWORD` | optional | setting | not set in .env.example | `src/signer.ts`, `scripts/deploy.ts`, `scripts/import-secrets.mjs` |
| `DEPLOY_KEYSTORE_PASSWORD_FILE` | optional | setting | not set in .env.example | `src/signer.ts`, `scripts/import-secrets.mjs`, `scripts/preflight.ts` |
| `DEPLOY_MAX_USD` | optional | setting | not set in .env.example | `scripts/deploy.ts`, `deploy/termux/deploy-base.sh`, `.env.example` |
| `DEPLOYER_ADDRESS` | optional | setting | not set in .env.example | `src/chains.ts`, `src/config.ts`, `src/signer.ts` |
| `DEPTH_SHARE_BPS` | optional | setting | not set in .env.example | `src/config.ts`, `src/fire-guardrails.ts`, `scripts/active-listening-check.mjs` |
| `DIRECTION_STATE_FILE` | optional | runtime | not set in .env.example | `src/direction.ts` |
| `DRY_RUN` | required | setting | true | `src/activation.ts`, `src/allow-paths.ts`, `src/arb-spray.ts` |
| `ERROR_LADDER_RECORDS` | optional | runtime | not set in .env.example | `scripts/check-error-ladders.mjs` |
| `ETHEREUM_RPC_URL` | optional | runtime | not set in .env.example | `scripts/arb-heartbeat.ts`, `scripts/arb-spray-fork.ts`, `scripts/arb-spray-ping.ts` |
| `ETHERSCAN_API_KEY` | optional | setting | not set in .env.example | `src/integrations.ts`, `src/scout-radar.ts`, `scripts/aave-health-sweep.ts` |
| `EXECUTOR_WEBHOOK_TOKEN` | optional | runtime | not set in .env.example | `src/watch-near-alerts.ts`, `scripts/watch-near-alerts.ts` |
| `EXECUTOR_WEBHOOK_URL` | optional | runtime | not set in .env.example | `src/watch-near-alerts.ts` |
| `FLASH_LIQUIDATOR` | optional | setting | not set in .env.example | `src/activation.ts`, `src/bundle-preflight.ts`, `src/chains.ts` |
| `FLASH_UNIVERSE_FILE` | optional | runtime | not set in .env.example | `src/flash-universe.ts` |
| `FLEET_STATE_FILE` | optional | runtime | not set in .env.example | `scripts/fleet-check.mjs` |
| `FORCE_COLOR` | optional | runtime | not set in .env.example | `src/terminal-style.ts` |
| `FORGE_BIN` | optional | runtime | not set in .env.example | `scripts/universal-verify.ts` |
| `FORK_RPC_URL` | optional | runtime | not set in .env.example | `scripts/test-fork.mjs` |
| `GAS_LIMIT` | required | setting | 2500000 | `src/config.ts`, `scripts/executor.ts`, `scripts/latency.ts` |
| `GEMINI_API_KEY` | optional | setting | not set in .env.example | `src/integrations.ts`, `src/model-fallback.ts`, `scripts/api-routes-check.ts` |
| `GITHUB_TOKEN` | optional | runtime | not set in .env.example | `src/integrations.ts`, `scripts/api-routes-check.ts`, `scripts/daily-ops.ts` |
| `GROQ_API_KEY` | optional | setting | not set in .env.example | `src/model-fallback.ts`, `scripts/daily-ops.ts`, `scripts/import-secrets.mjs` |
| `HEADSTART_CHUNK_MINUTES` | optional | runtime | not set in .env.example | `scripts/headstart-go.mjs` |
| `HOME` | optional | runtime | not set in .env.example | `scripts/dashboard.sh`, `scripts/device-report.mjs`, `scripts/send-mainnet-gas.ts` |
| `HOT_HEALTH_FACTOR` | optional | setting | 1.05 | `src/config.ts`, `src/keeper.ts`, `src/tuning.ts` |
| `HOT_MAX` | optional | setting | 64 | `src/config.ts`, `src/keeper.ts`, `src/tuning.ts` |
| `HUB_DEVICE_KEY_FILE` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `src/keeper.ts`, `scripts/hub.ts` |
| `HUB_HEARTBEAT_MS` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `.env.example` |
| `HUB_INGEST_URL` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `src/keeper.ts`, `scripts/hub.ts` |
| `HUB_INSTRUCTIONS` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `.env.example` |
| `HUB_POLL_MS` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `.env.example` |
| `HUB_TIMEOUT_MS` | optional | setting | not set in .env.example | `src/hub-loop.ts`, `.env.example` |
| `KEEPER_HEARTBEAT_FILE` | optional | setting | not set in .env.example | `src/heartbeat.ts`, `.env.example` |
| `KEEPER_LOCK_FILE` | optional | runtime | not set in .env.example | `src/index.ts`, `scripts/daily-ops.ts`, `scripts/keeper-alive.ts` |
| `KEEPER_PID_FILE` | optional | runtime | not set in .env.example | `scripts/stop-old-keeper.mjs` |
| `KEEPER_UNIT` | optional | setting | not set in .env.example | `src/self-repair.ts`, `scripts/repair.ts`, `.env.example` |
| `KEEPER_WEBHOOK_DEDUPE_MS` | optional | setting | not set in .env.example | `src/webhook.ts`, `.env.example` |
| `KEEPER_WEBHOOK_MAX_PER_HOUR` | optional | setting | not set in .env.example | `src/webhook.ts`, `.env.example` |
| `KEEPER_WEBHOOK_TIMEOUT_MS` | optional | runtime | not set in .env.example | `src/webhook.ts` |
| `KEEPER_WEBHOOK_TOKEN` | optional | setting | not set in .env.example | `src/close-approach.ts`, `src/gate-100-core.mjs`, `src/keeper.ts` |
| `KEEPER_WEBHOOK_URL` | optional | setting | not set in .env.example | `src/close-approach.ts`, `src/gate-100-core.mjs`, `src/keeper.ts` |
| `KEYSTORE_FILE` | optional | setting | not set in .env.example | `src/config.ts`, `src/index.ts`, `src/money-capabilities.ts` |
| `KEYSTORE_PASSWORD` | optional | setting | not set in .env.example | `src/phone-finish.ts`, `src/signer.ts`, `scripts/arb-spray-fork.ts` |
| `KEYSTORE_PASSWORD_FILE` | optional | setting | not set in .env.example | `src/index.ts`, `src/phone-finish.ts`, `src/signer.ts` |
| `KILL_SWITCH_FILE` | optional | setting | not set in .env.example | `src/hub-instructions.ts`, `src/policy.ts`, `.env.example` |
| `LIVE` | optional | runtime | not set in .env.example | `src/keeper.ts`, `src/phone-finish.ts`, `src/shared-ledger.ts` |
| `LOGNAME` | optional | runtime | not set in .env.example | `scripts/ops-apply.ts` |
| `MAINNET_FORK_BLOCK` | optional | runtime | not set in .env.example | `src/first-send-rehearsal.ts`, `scripts/arb-spray-fork.ts`, `scripts/fork-mainnet.ts` |
| `MAINNET_FORK_PORT` | optional | runtime | not set in .env.example | `src/first-send-rehearsal.ts`, `scripts/fork-mainnet.ts` |
| `MAINNET_FORK_RPC_URL` | optional | runtime | not set in .env.example | `src/first-send-rehearsal.ts`, `scripts/arb-spray-fork.ts`, `scripts/fork-mainnet.ts` |
| `MAX_BORROWERS` | optional | setting | 5000 | `src/config.ts`, `scripts/live-analysis.ts`, `.env.example` |
| `MAX_DAILY_GAS_USD` | optional | setting | not set in .env.example | `src/policy.ts`, `.env.example` |
| `MAX_DAILY_REPAY_USD` | optional | setting | not set in .env.example | `src/policy.ts`, `.env.example` |
| `MAX_DEBT_TO_COVER_USD` | optional | setting | not set in .env.example | `src/policy.ts`, `.env.example` |
| `MIN_PROFIT_OVER_GAS_USD` | optional | setting | not set in .env.example | `src/policy.ts`, `.env.example` |
| `MIN_SIGNER_ETH` | required | setting | 0.005 | `src/balance-report.ts`, `src/config.ts`, `src/finish-plan.mjs` |
| `NEXT_PUBLIC_SUPABASE_URL` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/loop.ts` |
| `NO_COLOR` | optional | runtime | not set in .env.example | `src/keeper-help.ts`, `src/terminal-style.ts`, `scripts/dashboard.sh` |
| `NODECLOUD_KEYS_API` | optional | setting | not set in .env.example | `scripts/host-latency.mjs`, `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts` |
| `NODECLOUD_STAT_API` | optional | setting | not set in .env.example | `scripts/host-latency.mjs`, `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts` |
| `NODECORE_API` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts`, `cloud-brain/src/providers.ts` |
| `ONEINCH_API` | optional | setting | not set in .env.example | `src/money-capabilities.ts`, `src/oneinch.ts`, `src/scout-radar.ts` |
| `OPENROUTER_API_KEY` | optional | setting | not set in .env.example | `src/api-routes.ts`, `src/model-fallback.ts`, `src/money-capabilities.ts` |
| `OPERATOR_ADDRESS` | optional | setting | not set in .env.example | `src/chains.ts`, `src/config.ts`, `src/deploy-roles.ts` |
| `OPERATOR_PRIVATE_KEY` | optional | runtime | not set in .env.example | `scripts/finish-mainnet.ts`, `scripts/live-start.mjs`, `scripts/phone-live.ts` |
| `ORACLE_MOVE_BPS` | optional | setting | 10 | `src/config.ts`, `.env.example` |
| `ORACLE_POLL_MS` | optional | setting | 100 | `src/config.ts`, `src/phone-command.ts`, `.env.example` |
| `OWNER_ADDRESS` | optional | setting | not set in .env.example | `src/allow-paths.ts`, `src/chains.ts`, `src/config.ts` |
| `OWNER_GAS_CEILING_USD` | required | setting | 1.00 | `src/allow-paths.ts`, `scripts/allow-paths.ts`, `scripts/rescue-tokens.ts` |
| `OWNER_KEY` | optional | runtime | not set in .env.example | `src/config.ts`, `src/phone-command.ts`, `src/phone-finish.ts` |
| `OWNER_KEYSTORE_FILE` | optional | runtime | not set in .env.example | `src/phone-command.ts`, `src/signer.ts`, `scripts/allow-paths.ts` |
| `OWNER_KEYSTORE_PASSWORD` | optional | runtime | not set in .env.example | `src/phone-command.ts`, `src/signer.ts`, `scripts/import-secrets.mjs` |
| `OWNER_KEYSTORE_PASSWORD_FILE` | optional | runtime | not set in .env.example | `src/phone-command.ts`, `src/signer.ts`, `scripts/import-secrets.mjs` |
| `OWNER_PRIVATE_KEY` | optional | runtime | not set in .env.example | `src/config.ts`, `src/phone-command.ts`, `src/signer.ts` |
| `OWNER_WALLET` | optional | runtime | not set in .env.example | `src/config.ts`, `scripts/continuous-runner.ts`, `scripts/executor-double-tap.ts` |
| `PATH_SCAN_DEBUG` | optional | runtime | not set in .env.example | `scripts/path-scan.ts` |
| `PM2_APP_NAME` | optional | setting | not set in .env.example | `src/self-repair.ts`, `scripts/repair.ts`, `.env.example` |
| `POLICY_FILE` | optional | setting | not set in .env.example | `src/policy.ts`, `.env.example` |
| `POLICY_STATE_FILE` | optional | setting | not set in .env.example | `src/policy.ts`, `scripts/arb-spray-fork.ts`, `scripts/layout-check.mjs` |
| `POLL_MS` | optional | setting | 100 | `src/competition.ts`, `src/config.ts`, `src/keeper.ts` |
| `PREFIX` | optional | runtime | not set in .env.example | `scripts/dashboard.sh`, `scripts/device-report.mjs`, `scripts/terminal-pickup.mjs` |
| `PRIORITY_FEE_GWEI` | required | setting | 0.3 | `src/arb-priority.ts`, `src/config.ts`, `src/execute.ts` |
| `PRIVATE_KEY` | optional | setting | not set in .env.example | `src/chain.ts`, `src/config.ts`, `src/execute.ts` |
| `PROFIT_FLOOR_BPS` | optional | setting | not set in .env.example | `src/config.ts`, `src/keeper.ts`, `src/market.ts` |
| `REFRESH_MS` | optional | setting | 600000 | `src/config.ts`, `.env.example` |
| `RELAY_KEEPER_TOKEN` | optional | setting | not set in .env.example | `src/gate-100-core.mjs`, `src/phone-finish.ts`, `src/system-one.ts` |
| `RENDER_API_KEY` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts`, `cloud-brain/src/providers.ts` |
| `REPAIR_ALERT_COOLDOWN_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_ALERT_FAILURES` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_ENABLED` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_LOG_CAP_BYTES` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_LOG_COOLDOWN_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_LOG_KEEP_BYTES` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_OFF` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_RESTART_AFTER_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_RESTART_COOLDOWN_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_RESTART_QUIET_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_RPC_COOLDOWN_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_RPC_FAILURES` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_SWAP_COOLDOWN_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_SWAP_FAILURES` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `REPAIR_SWAP_WINDOW_MS` | optional | setting | not set in .env.example | `src/self-repair.ts`, `.env.example` |
| `RESET_KEYS` | optional | runtime | not set in .env.example | `src/phone-finish.ts`, `scripts/finish-mainnet.ts`, `scripts/status.mjs` |
| `ROLL_STATE_FILE` | optional | runtime | not set in .env.example | `src/roll.ts` |
| `RPC_URL` | optional | setting | not set in .env.example | `src/config.ts`, `src/finish-plan.mjs`, `src/index.ts` |
| `SANCTIONS_FILE` | required | setting | data/sanctions.txt | `src/config.ts`, `.env.example` |
| `SCAN_BLOCKS` | optional | setting | 432000 | `src/config.ts`, `.env.example` |
| `SERVICE_ROLE_KEY` | optional | runtime | not set in .env.example | `src/error-log.mjs`, `src/integrity.ts`, `src/loop.ts` |
| `SHELL` | optional | runtime | not set in .env.example | `scripts/device-report.mjs` |
| `SIGNER_ADDRESS` | optional | runtime | not set in .env.example | `src/gate-100-core.mjs`, `scripts/gate-100.mjs` |
| `SLIPPAGE_BPS` | required | setting | 30 | `src/config.ts`, `src/cross-chain-radar.ts`, `src/market.ts` |
| `SOL_RPC` | optional | setting | not set in .env.example | `src/arbitrage-playbooks.ts`, `src/chains.ts`, `src/eyes.ts` |
| `SOL_WSS` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `cloud-brain/src/deploy-check.ts`, `cloud-brain/src/providers.ts` |
| `SOLOMON_SINCE` | optional | runtime | not set in .env.example | `scripts/solomon.mjs` |
| `SUPABASE_ACCESS_TOKEN` | optional | runtime | not set in .env.example | `scripts/phone-sql.mjs` |
| `SUPABASE_KEEPER_SCHEMA` | optional | setting | not set in .env.example | `src/supabase.ts`, `scripts/import-secrets.mjs`, `cloud-brain/src/providers.ts` |
| `SUPABASE_KEY` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/loop.ts` |
| `SUPABASE_MANAGEMENT_URL` | optional | runtime | not set in .env.example | `scripts/phone-sql.mjs` |
| `SUPABASE_SECRET_KEY` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/integrity.ts` |
| `SUPABASE_SERVICE_KEY` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/integrity.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/integrations.ts` |
| `SUPABASE_URL` | optional | setting | not set in .env.example | `src/accountability.ts`, `src/error-log.mjs`, `src/fee-ledger.ts` |
| `SWAP_FACTORY` | optional | setting | not set in .env.example | `src/chains.ts`, `src/config.ts`, `.env.example` |
| `SWAP_FEE_TIERS` | optional | setting | not set in .env.example | `src/config.ts`, `.env.example` |
| `SWAP_PAUSE_FILE` | optional | setting | not set in .env.example | `src/swap-pause.ts`, `.env.example` |
| `SWAP_ROUTER` | optional | setting | not set in .env.example | `src/config.ts`, `.env.example` |
| `SWEEP_KEEP_ETH` | required | setting | 0.005 | `src/sweep.ts`, `scripts/import-secrets.mjs`, `scripts/sweep.ts` |
| `SWEEP_MS` | optional | setting | 15000 | `src/config.ts`, `src/keeper.ts`, `src/phone-command.ts` |
| `SWEEP_TO` | optional | setting | (empty) | `src/sweep.ts`, `scripts/import-secrets.mjs`, `scripts/sweep.ts` |
| `TELEGRAM_BOT_TOKEN` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/keeper.ts`, `src/money-capabilities.ts` |
| `TELEGRAM_CHAT_ID` | optional | setting | not set in .env.example | `src/alerts.ts`, `src/keeper.ts`, `src/money-capabilities.ts` |
| `TERM` | optional | runtime | not set in .env.example | `src/terminal-style.ts`, `scripts/device-report.mjs`, `scripts/review-idle.sh` |
| `TERM_PROGRAM` | optional | runtime | not set in .env.example | `scripts/device-report.mjs` |
| `TERMUX_VERSION` | optional | runtime | not set in .env.example | `scripts/command-line-check.mjs`, `scripts/dashboard.sh`, `scripts/device-report.mjs` |
| `TRIGGER_MULTICALL` | optional | setting | not set in .env.example | `src/triggers.ts`, `.env.example` |
| `TRIGGER_ORACLE` | optional | setting | not set in .env.example | `src/triggers.ts`, `.env.example` |
| `TRIGGER_RIVAL` | optional | setting | not set in .env.example | `src/triggers.ts`, `.env.example` |
| `TRIGGER_SOCKET` | optional | setting | not set in .env.example | `src/triggers.ts`, `.env.example` |
| `TUNING_FILE` | optional | setting | not set in .env.example | `src/config.ts`, `src/hub-instructions.ts`, `scripts/ops-apply.ts` |
| `UNISWAP_API_KEY` | optional | setting | not set in .env.example | `src/integrations.ts`, `scripts/daily-ops.ts`, `scripts/host-latency.mjs` |
| `USER` | optional | runtime | not set in .env.example | `scripts/dive-board-check.mjs`, `scripts/ops-apply.ts` |
| `VERIFY_API_URL` | optional | setting | not set in .env.example | `scripts/import-secrets.mjs`, `scripts/keys-check.ts`, `scripts/verify-contract.ts` |
| `WATCH_CHECK_FILE` | optional | runtime | not set in .env.example | `src/watch-check.ts` |
| `WATCH_NEAR_WEBHOOK_DEDUPE_MS` | optional | runtime | not set in .env.example | `src/watch-near-alerts.ts` |
| `WATCH_NEAR_WEBHOOK_MAX_PER_HOUR` | optional | runtime | not set in .env.example | `src/watch-near-alerts.ts` |
| `WATCH_NEAR_WEBHOOK_TIMEOUT_MS` | optional | runtime | not set in .env.example | `src/watch-near-alerts.ts` |
| `WEETH_DEEPER_POOL` | optional | setting | not set in .env.example | `src/config.ts`, `src/flash.ts`, `src/money-capabilities.ts` |
| `WETH` | optional | setting | not set in .env.example | `src/account-predictions.ts`, `src/allow-paths.ts`, `src/arb-backlog-gaps.ts` |
| `WS_RPC_URL` | optional | runtime | not set in .env.example | `src/chains.ts`, `src/config.ts`, `src/phone-command.ts` |
| `XDG_CONFIG_HOME` | optional | runtime | not set in .env.example | `src/phone-command.ts`, `src/secrets.ts`, `scripts/deploy-gate.ts` |
| `XDG_CURRENT_DESKTOP` | optional | runtime | not set in .env.example | `scripts/device-report.mjs` |
| `ZEROEX_API_KEY` | optional | setting | not set in .env.example | `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `scripts/scout-radar.ts` |

## Relay Worker bindings (not in env canon)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

- `NTFY_TOPIC`: read by `deploy/relay/*.js`; held as a Cloudflare Worker binding or secret on honeycomb-relay.
- `RELAY`: read by `deploy/relay/*.js`; held as a Cloudflare Worker binding or secret on honeycomb-relay.
- `RELAY_TOKEN`: read by `deploy/relay/*.js`; held as a Cloudflare Worker binding or secret on honeycomb-relay.

## Unknown env reads

**What this means:** This section records facts read from this build so a reader can check them without opening code.

None. Every env name read by `src/` and `scripts/` is in `data/env-canon.json`.

Boot rule: a required name that is missing or empty stops the keeper at boot with the name, never a silent default (`src/env-canon.ts`).
