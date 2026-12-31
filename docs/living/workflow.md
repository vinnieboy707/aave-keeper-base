<!-- living-doc: doc=workflow edition=cfd698f4a4ad commit=78bf7e67 date=2026-12-31 -->
# Workflow — jobs, schedules, triggers and order

Purpose: List every job, its schedule or trigger, its command and its order from the real schedule and Worker config.

Edition: commit 78bf7e67 | date 2026-12-31 | edition cfd698f4a4ad

Jobs are listed with their order, schedule or trigger, command and output. Order is the order in `config/ops-schedule.json` and the runtime entry order from `package.json` and the Worker.

## Runtime entry points

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Script | Command | Target |
| --- | --- | --- |
| `dev` | `tsx src/index.ts` | `src/index.ts` |
| `keeper` | `tsx src/index.ts` | `src/index.ts` |
| `once` | `tsx src/index.ts --once` | `src/index.ts` |
| `verify` | `npm run lint:eslint && npm run typecheck && npm run compile:contract && npm run check:contracts && npm run check:contract-address && npm test && npm run test:relay && npm run test:contract && npm run test:balance && npm run test:review && npm run test:audit && npm run test:red && npm run test:empty && npm run brain:test && npm run check:config && npm run check:criticality && npm run check:strict && npm run check:controls && npm run check:caps && npm run check:security && npm run check:secrets && npm run ledger:verify && npm run audit:verify && npm run check:loops && npm run timeline -- --check && npm run check:layout && npm run check:commands && npm run check:docs && npm run check:site && npm run check:swallowed-errors && npm run check:proof-register && npm run check:runbook-lock && npm run check:doc-scripts && npm run check:runbook-sources && npm run check:agent-boards && npm run check:agent-fleet && npm run check:error-ladders && npm run check:index && npm run check:status && npm run check:constants && npm run check:liquidation && npm run check:matrix && npm run check:flash-charts && npm run check:spec && npm run check:workflows && npm run check:fleet && npm run integrity && npm run check:agent-rules && npm run check:rule-tests && npm run check:stats && npm run check:chains && npm run check:active-listening && npm run check:webhook-routing && npm run check:cited && npm run check:canon && npm run check:vocabulary && npm run check:definitions && npm run check:process-order && npm run check:money-plan && npm run check:api-routes && npm run check:model-fallback && npm run check:env-canon && npm run check:known-errors && npm run check:complete && npm run check:profit-track && npm run check:strict-standard && npm run check:dive && npm run check:living` | `(inline command)` |
| `preflight` | `tsx scripts/preflight.ts` | `scripts/preflight.ts` |
| `ready` | `npm run compile:contract && npm run check:config && npm run keys:check && npm run preflight` | `(inline command)` |
| `living:gen` | `tsx scripts/living-docs.ts --write` | `scripts/living-docs.ts` |
| `living:check` | `tsx scripts/living-docs.ts --check` | `scripts/living-docs.ts` |
| `start` | `node dist/index.js` | `(inline command)` |

## Scheduled ops jobs (in order)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Order | Job | Command | Schedule | Readable | Output | Depends on |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `records:export` | `npm run records:export` | `1 0 * * 1` | Every Monday at 00:01 America/Los_Angeles | logs/records-<UTC-stamp>.csv | logs/audit.jsonl; Base RPC read of LiquidationCall and Aave oracle at execution blocks |
| 2 | `weekly:zip` | `npm run weekly:zip` | `5 0 * * 1` | Every Monday at 00:05 America/Los_Angeles for the week that just ended | reports/weekly/<year>-week-<NN>.zip and reports/weekly/<year>-week-<NN>.md | 7 audit reports, 7 profit-scan reports and 7 reconcile reports for the Monday-to-Sunday week; records export built from logs/audit.jsonl inside weekly:zip as records-export.csv; one-page summary.md built inside weekly:zip |
| 3 | `weekly:scan` | `npm run weekly:scan` | `0 1 * * 1` | Every Monday at 01:00 America/Los_Angeles | reports/weekly-scan-YYYY-MM-DD.md | completed week's 21 daily reports; profit ledger or attempts ledger; live Ethereum, Base and Arbitrum pool and oracle reads |
| 4 | `monthly:audit` | `npm run monthly:audit` | `0 2 1 * *` | Day 1 of every month at 02:00 America/Los_Angeles for the month that just ended | reports/monthly-audit-YYYY-MM.md | all daily audit, profit-scan, reconcile and daily-ops reports for every day of the month; weekly zip and markdown for every week ending in the month; daily audit checks: policy, chain configs, audit log, ledger and live contract reads |
| 5 | `daily:audit` | `npm run daily:audit` | `0 0 * * *` | Every day at 00:00 America/Los_Angeles | reports/audit-YYYY-MM-DD.md | policy.json; config/chains/*.json; logs/audit.jsonl when present; state/ledger.jsonl when present; live Ethereum, Base and Arbitrum chain reads and mainnet contract reads |
| 6 | `daily:profit-scan` | `npm run daily:profit-scan` | `0 3 * * *` | Every day at 03:00 America/Los_Angeles | reports/profit-scan-YYYY-MM-DD.md | state/profit-track.jsonl or state/attempts.jsonl when present; logs/audit.jsonl when present; live mainnet contract and wallet balance reads |
| 7 | `daily:ops` | `npm run daily:ops` | `0 4 * * *` | Every day at 04:00 America/Los_Angeles | reports/daily-ops-YYYY-MM-DD.md | live chain head and gas reads for Ethereum, Base and Arbitrum; mainnet contract reads; logs/audit.jsonl and state/ledger.jsonl when present |
| 8 | `daily:reconcile` | `npm run daily:reconcile` | `0 6 * * *` | Every day at 06:00 America/Los_Angeles | reports/reconcile-YYYY-MM-DD.md | state/ledger.jsonl opened by ledger:open; contract owner and operator reads on Ethereum and Base; wallet ETH and reserve token reads before comparison |
| 9 | `job:accountability` | `npm run job:accountability` | `every 15 minutes after a 5 minute boot delay` | Existing systemd timer aave-keeper-jobs.timer; every 15 minutes | Supabase public.known_issues and public.vp_reports rows | SUPABASE_URL and SUPABASE_SERVICE_KEY |
| 10 | `job:profit-report` | `npm run job:profit-report` | `every 15 minutes after job:accountability` | Existing systemd timer aave-keeper-jobs.timer; every 15 minutes | Supabase public.vp_reports row every 100 sent trades | SUPABASE_URL and SUPABASE_SERVICE_KEY; public.money_ledger rows |
| 11 | `crossing:watch` | `npm run crossing:watch -- --append-history` | `0 * * * *` | Existing systemd timer aave-keeper-crossing-watch.timer; hourly | data/discovery/crossing-history-2026-12-22.json, state/reliquidation/crossing-watch.json and the crossing markdown report | focus rows and archive RPC reads |
| 12 | `review:idle` | `npm run review:idle -- --once` | `every 5 minutes after a 2 minute boot delay` | Existing systemd timer keeper-review.timer; every 5 minutes | stdout and host log only, normally logs/review.log or journald | existing gates and logs/audit.jsonl |
| 13 | `repair` | `npm run repair -- --execute` | `*/10 * * * *` | Every 10 minutes when a host timer is installed; existing command has no installed timer | state/repair-state.json, state/repair-history.json, state/auto-heal-reports.jsonl, logs and alerts | state/keeper-heartbeat.json; KEEPER_UNIT or PM2_APP_NAME for restart_keeper; configured alert channel |

## systemd timers

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Timer | Schedule | Service | ExecStart |
| --- | --- | --- | --- |
| `deploy/systemd/aave-keeper-crossing-watch.timer` | `hourly` | `aave-keeper-crossing-watch.service` | `/bin/sh -c 'npm run crossing:watch -- --append-history'` |
| `deploy/systemd/aave-keeper-jobs.timer` | `5min, 15min` | `aave-keeper-jobs.service` | `/bin/sh -c 'npm run job:accountability && npm run job:profit-report'` |
| `deploy/systemd/keeper-review.timer` | `2min, 5min` | `keeper-review.service` | `/usr/bin/env npm run --silent review:idle -- --once` |

## Cloud Brain Worker crons

**What this means:** This section records facts read from this build so a reader can check them without opening code.

Declared in `cloud-brain/wrangler.toml` and routed in `cloud-brain/src/cron.ts`.

| Cron expression | Constant | Tasks |
| --- | --- | --- |
| `7 * * * *` | `HOURLY_RELAY_CRON` | recognized: true, brainTick: true, heartbeat: true, relay: true |
| `*/15 * * * *` | `QUARTER_HOURLY_CRON` | recognized: true, brainTick: true, heartbeat: true, relay: false |
| `*/5 * * * *` | `FIVE_MIN_HEARTBEAT_CRON` | recognized: true, brainTick: false, heartbeat: true, relay: false |

All declared crons in wrangler.toml: `*/5 * * * *`, `*/15 * * * *`, `7 * * * *`.

## GitHub Actions workflows

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| File | Name | Triggers | Jobs |
| --- | --- | --- | --- |
| `.github/workflows/deploy.yml` | deploy | workflow_dispatch | deploy |
| `.github/workflows/self-heal.yml` | Self-heal fixer | workflow_dispatch | self-heal |
| `.github/workflows/verify.yml` | verify | pull_request, push | verify |

## Keeper head triggers

**What this means:** This section records facts read from this build so a reader can check them without opening code.

Defined in `src/triggers.ts`. Each flag is read from env; default is from `DEFAULT_TRIGGER_FLAGS`.

| Trigger | Default | Env flag |
| --- | --- | --- |
| socket | on | `TRIGGER_SOCKET` |
| multicall | on | `TRIGGER_MULTICALL` |
| oracle | on | `TRIGGER_ORACLE` |
| rival | on | `TRIGGER_RIVAL` |

Trigger order on a head: websocket head arrives, one Multicall3 read of watched accounts and reserve prices, oracle-move or pool-log re-read, hot-list priority check, then the loop evaluates policy and may prepare a send. A trigger never signs or sends by itself.
