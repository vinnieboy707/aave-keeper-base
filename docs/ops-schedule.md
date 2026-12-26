# One Schedule File and Build Order for Reporting Operations

<style>
@media print { @page { margin: 28mm 24mm 28mm 24mm; } }
article, main { max-width: 72rem; margin-left: auto; margin-right: auto; padding: 3rem 4rem; background: white; }
</style>

[← Documentation map](INDEX.md)

This document is the configuration guide for the reporting, audit, scan and self-healing system. The single machine-readable schedule is `config/ops-schedule.json`. Every job in that file names an npm script that exists in `package.json`. Missing commands are listed separately under planned jobs and are not wired as runnable jobs. No code was added for a new feature in this task.

Page style rule applied here: wide white margins on all four sides, at least 24 mm in print and 3 rem on screen, with a centred content column. Every heading, table column title and section name is a full phrase of at least five words. No charts are used in this document; tables carry all comparisons.

## Purpose and Use of the Single Schedule File

The schedule file is the one place that states when each existing reporting command runs, where its report goes, what it depends on and what happens on failure. Host timers are separate: the cloud wakes are set outside this repository, and the phone or laptop must still install the cron lines in [DAILY-OPS.md](DAILY-OPS.md) or the existing systemd units under `deploy/systemd/`. This file does not install a timer and does not execute a command by itself.

| Field or Section in the Schedule File | What It Configures and How It Is Used | Current Configured Value or Status |
| --- | --- | --- |
| `schema` and `updatedAt` | Version marker and Pacific update timestamp for this schedule record. | `ops-schedule/1`, updated 2026-12-26 09:30 PT. |
| `timezone` and `calendar` | Day boundary, Monday-to-Sunday week rule, 13-week quarters and year close rule. | `America/Los_Angeles`; Week 1 of 2027 starts Monday 2026-12-28. |
| `paths` and `naming` | Report folders, ledger and state paths, backup root and exact report name patterns. | Reports use `reports/`. Weekly use `reports/weekly/`. Quarterly and yearly folders are reserved. |
| `retention` | How long each record class is kept and which source controls the rule. | Ten years for audit, ledger, weekly, monthly, quarterly and yearly records; 365 days hot for daily reports. |
| `backup` | Off-host destination, source folders, immutability and restore drill status. | Destination `$HOME/aave-keeper-backups/aave-keeper-base`; copy command and restore drill are missing. |
| `jobs` | Runnable jobs whose commands exist in `package.json` today. | Thirteen existing jobs wired with times, outputs, dependencies and failure behavior. |
| `plannedJobs` | Needed commands that do not exist yet, listed for the next brief. | Six planned items: quarterly audit, yearly close, weekly deep scan sections, backup command, self-heal report, schedule validator. |

## Complete Report List with Times and Report Paths

| Report Type and Command Name | When Produced in Pacific Time | Report Path and Retention Folder | Required Inputs Before the Report | Pass Condition and Missing Input Behavior |
| --- | --- | --- | --- | --- |
| Daily audit: `daily:audit` | Every day at 00:00 | `reports/audit-YYYY-MM-DD.md` in `reports/` | Policy, three chain configs, audit log and ledger when present, live chain heads and contract state | Pass only when every check passes; a failed check or thrown error still writes a FAIL report and exits 1. |
| Daily profit scan: `daily:profit-scan` | Every day at 03:00 | `reports/profit-scan-YYYY-MM-DD.md` in `reports/` | Profit ledger or attempts ledger, audit log, mainnet contract and owner and operator balances | Pass when reads parse and succeed; malformed rows fail loudly and still write a FAIL report with exit 1. |
| Daily operations snapshot: `daily:ops` | Every day at 04:00 | `reports/daily-ops-YYYY-MM-DD.md` in `reports/` | Three chain heads and gas prices, mainnet contract state, local audit log and ledger | Pass when all reads succeed; any failed read is named as FAIL and exits 1. |
| Daily reconciliation: `daily:reconcile` | Every day at 06:00 | `reports/reconcile-YYYY-MM-DD.md` in `reports/` | Opened ledger, contract owner and operator reads, wallet ETH and reserve holdings before comparison | Pass only when every currency is within tolerance; missing books or discrepancy fails and exits 1. |
| Weekly records export: `records:export` | Every Monday at 00:01 | `logs/records-<UTC-stamp>.csv` in `logs/` | Audit log and Base RPC reads of liquidation events and oracle prices | Exit 1 on missing audit log or failed read; the dated CSV is written only when the command completes. |
| Weekly archive ZIP: `weekly:zip` | Every Monday at 00:05 for the week that just ended | `reports/weekly/<year>-week-<NN>.zip` and `.md` in `reports/weekly/` | Seven audit, seven profit-scan and seven reconcile reports; internal records CSV and summary | Pass only with all 21 daily reports; missing dates are named in markdown, no ZIP is written and exit is 1. |
| Weekly deep scan: `weekly:scan` | Every Monday at 01:00 | `reports/weekly-scan-YYYY-MM-DD.md` in `reports/` | Completed week's 21 daily reports, profit ledger, live chain pool, oracle and gas reads | Pass when reports and market reads succeed; missing reports or failed reads make FAIL and exit 1. Deep sections are still planned. |
| Monthly audit: `monthly:audit` | Day 1 at 02:00 for the previous month | `reports/monthly-audit-YYYY-MM.md` in `reports/` | All daily reports of four daily kinds for every day, every week archive ending in the month, live audit checks | Pass only when every daily report and weekly archive exists and live checks pass; missing dates are all named and exit is 1. |
| Quarterly audit: `quarterly:audit` planned | First day of January, April, July and October at 02:00 | `reports/quarterly/<year>-q<1-4>.md` in `reports/quarterly/` | Thirteen weekly ZIP and markdown pairs, three monthly audits, ledger and reconciliation, key, backup and incident review | Not built. The planned rule is fail closed when any of the 13 weeks or three months is missing. |
| Yearly close: `yearly:close` planned | January 2 at 03:00 | `reports/yearly/<year>-close.md` in `reports/yearly/` | Four quarterly audits, 52 weekly archives, annual ledger and records, key, access, backup and restore review | Not built. The planned rule is fail closed when any quarter, week or annual review is missing. |
| Self-healing action record: `repair` and planned `self-heal:report` | Every 10 minutes for repair; durable report on each pass planned | `state/auto-heal-reports.jsonl` today; planned `reports/self-heal-YYYY-MM-DD.md` | Keeper heartbeat, audit chain tail, RPC probe, alert channel health, repair state and history | Existing repair refuses unsafe actions and writes named escalation; no durable dated report exists yet. |

## Build Order for the Remaining Reporting System

| Build Step Number and Dependency Layer | Report or Layer to Build Next | Data That Must Arrive First | Why This Order Is Required |
| --- | --- | --- | --- |
| Step 1: schedule file validator | `check:schedule` planned command; validates `config/ops-schedule.json` against package scripts and paths | The committed `config/ops-schedule.json` and `package.json` | A schedule that names a missing command or wrong path must fail before any timer depends on it. |
| Step 2: ledger opening and daily reconciliation | No new command; run existing `ledger:open` and keep `daily:reconcile` green | Live contract owner and operator reads; opened `state/ledger.jsonl`; wallet holdings at one block | Wallet reads must happen before reconciliation, and books must exist before daily reconciliation can pass. |
| Step 3: daily report continuity | Existing `daily:audit`, `daily:profit-scan`, `daily:ops`, `daily:reconcile`; keep all seven daily runs | Live chain reads, audit log, profit ledger, opened books | Daily reports are the raw evidence every weekly and monthly report consumes. |
| Step 4: weekly records export and weekly archive | Existing `records:export` then `weekly:zip`; records export runs first and ZIP runs after seven daily report sets exist | Week's audit log rows, seven audit reports, seven profit scans, seven reconciliations | The records export and the 21 daily reports must exist before the ZIP can be complete. |
| Step 5: weekly deep scan sections | Extend existing `weekly:scan` with weekly profit and loss, self-heal summary, incident summary and backup result | Completed week's daily reports, profit ledger, live market reads, repair state and backup result | The deep scan summarizes the week after daily reports and the ZIP inputs exist. |
| Step 6: quarterly audit command | `quarterly:audit` planned command; four quarters of 13 weeks | Thirteen weekly ZIP and markdown pairs, three monthly audits, reconciliation trend, key and access review, backup restore drill, incident review | A quarter is 13 weeks; it cannot be audited before the weekly archives and monthly audits inside it exist. |
| Step 7: yearly close command | `yearly:close` planned command; 52 weeks and four quarters | Four quarterly audits, 52 weekly archives, full-year ledger and records, annual reviews and sign-off | The yearly close is the final rollup and must read finished quarters, not rebuild them from raw logs. |
| Step 8: self-healing durable report and timer | Extend existing `repair` with planned `self-heal:report`; install a host timer only after the validator and report exist | Heartbeat, audit chain tail, repair state and history, alert health, RPC probe, death-loop state | Self-healing needs the reporting and alert paths working first so every action or refusal leaves a checkable record. |
| Step 9: backup copy and restore drill | `backup:ops` planned command and a recorded manual restore into a scratch folder | Logs, state, reports, policy and schedule path; off-host destination `$HOME/aave-keeper-backups/aave-keeper-base` | Backup proof needs a written copy rule and a restore test; retention without restore proof is only a promise. |

## Configured Existing Jobs and Their Output Paths

| Job Name and Real Command | Schedule and Time Zone | Report or State Output Path | Host Requirement and Current Status |
| --- | --- | --- | --- |
| `daily:audit` with `npm run daily:audit` | Daily 00:00 Pacific | `reports/audit-YYYY-MM-DD.md` | Clock only; works in this workspace, cloud wake is external. |
| `daily:profit-scan` with `npm run daily:profit-scan` | Daily 03:00 Pacific | `reports/profit-scan-YYYY-MM-DD.md` | Clock and public RPC; works in this workspace, cloud wake is external. |
| `daily:ops` with `npm run daily:ops` | Daily 04:00 Pacific | `reports/daily-ops-YYYY-MM-DD.md` | Clock and public RPC; works in this workspace, cloud wake is external. |
| `daily:reconcile` with `npm run daily:reconcile` | Daily 06:00 Pacific | `reports/reconcile-YYYY-MM-DD.md` | Needs opened `state/ledger.jsonl`; currently FAIL because books are absent. |
| `records:export` with `npm run records:export` | Monday 00:01 Pacific | `logs/records-<UTC-stamp>.csv` | Needs Base RPC and audit log; no key is printed. |
| `weekly:zip` with `npm run weekly:zip` | Monday 00:05 Pacific | `reports/weekly/<year>-week-<NN>.zip` and `.md` | Needs the week's 21 daily reports; currently fails loudly on missing days. |
| `weekly:scan` with `npm run weekly:scan` | Monday 01:00 Pacific | `reports/weekly-scan-YYYY-MM-DD.md` | Needs the week's 21 daily reports and live chain reads; currently fails on missing days. |
| `monthly:audit` with `npm run monthly:audit` | Day 1 at 02:00 Pacific | `reports/monthly-audit-YYYY-MM.md` | Needs every daily report of the month and weekly archives; currently fails on missing November reports. |
| `job:accountability` with `npm run job:accountability` | Every 15 minutes after 5 minute boot delay | Supabase `public.known_issues` and `public.vp_reports` | Existing systemd unit `aave-keeper-jobs.service`; needs Supabase secrets on host. |
| `job:profit-report` with `npm run job:profit-report` | Every 15 minutes after accountability | Supabase `public.vp_reports` every 100 sent trades | Existing systemd unit `aave-keeper-jobs.service`; needs Supabase secrets on host. |
| `crossing:watch` with `npm run crossing:watch -- --append-history` | Hourly | `data/discovery/crossing-history-2026-12-22.json` and `state/reliquidation/crossing-watch.json` | Existing systemd unit `aave-keeper-crossing-watch.service`; timer is not installed here. |
| `review:idle` with `npm run review:idle -- --once` | Every 5 minutes after 2 minute boot delay | Host log or `logs/review.log`; no dated report | Existing systemd unit `keeper-review.service`; timer is not installed here. |
| `repair` with `npm run repair -- --execute` | Every 10 minutes when a timer is installed | `state/repair-state.json`, `state/repair-history.json`, `state/auto-heal-reports.jsonl` | Existing command; no timer in `deploy/systemd/`; restart needs `KEEPER_UNIT` or `PM2_APP_NAME`. |

## Retention Backup and Restore Configuration

| Data Class and Source Folder | Configured Retention Period and Rule | Backup Destination and Copy Rule |
| --- | --- | --- |
| Audit log and sealed copies in `logs/` | Keep 10 years; never edit or delete; seal legacy lines with `audit:seal`. | Copy to `$HOME/aave-keeper-backups/aave-keeper-base`; keep immutable copy. |
| Double-entry ledger in `state/ledger.jsonl` | Keep 10 years; append only; never rewrite history. | Copy with `state/` to the backup root on the monthly schedule. |
| Daily reports in `reports/` | Keep 365 days hot, then move to backup root; weekly and monthly archives keep the long record. | Copy to backup root after monthly audit; weekly ZIPs hold the 21 daily reports. |
| Weekly archives in `reports/weekly/` | Keep 10 years for all 52 weeks and four quarters of 13 weeks. | Copy immutable ZIP and markdown to backup root. |
| Monthly audits in `reports/` | Keep 10 years; one file per month `YYYY-MM`. | Copy immutable markdown to backup root. |
| Quarterly and yearly reports in reserved folders | Keep 10 years for quarterly and permanently for yearly close. | Copy immutable markdown to backup root after each close. |
| Repair state and runtime logs in `state/` and `logs/` | Prune repair history older than 90 days; prune only non-chain logs above the configured byte limit; never prune `logs/audit.jsonl` or sealed copies. | Copy live `state/` and `logs/` monthly; keep the audit trail immutable. |

The backup destination path is configured as `$HOME/aave-keeper-backups/aave-keeper-base`. It has not been created or tested on a host. There is no backup command or restore drill yet, so the current gap is explicit: retention is configured, copy is manual, and restore is unproven.

## Open Gaps and Decisions Needed from Chenzo

| Open Item and Exact Location | What Is Missing Today | What Is Needed to Close It |
| --- | --- | --- |
| Quarterly audit command and folder | No `quarterly:audit` command and no `reports/quarterly/` writer. | Next brief builds it after 13 weekly archives and 3 monthly audits exist; naming is fixed in `config/ops-schedule.json`. |
| Yearly close command and folder | No `yearly:close` command and no `reports/yearly/` writer. | Next brief builds it after four quarterly audits and 52 weekly archives. |
| Weekly deep scan sections | `weekly:scan` covers market rows and report presence only. | Next brief adds weekly profit and loss, self-heal, incident and backup sections. |
| Backup copy and restore drill | Destination path is configured but no copy command or restore record exists. | Next brief adds a read-only backup command and a scratch restore proof; Chenzo provides host path and storage. |
| Self-healing durable report and timer | `repair` writes state and alerts but no dated report; no repair timer is installed. | Next brief adds the report; Chenzo installs a timer only after reviewing the repair rules and supervisor names. |
| Schedule validator | `config/ops-schedule.json` is checked by reading only in this task. | Next brief adds a check that fails on an unknown script, bad path or bad cron line. |
| Opened ledger and books | `state/ledger.jsonl` is absent, so daily reconciliation fails with missing ETH books. | Chenzo runs `ledger:open` with the live owner and operator setup, or directs the opening entry decision. |
| Host timers and cloud wake truth | No phone or laptop crontab is installed here; cloud wake settings are outside this repository. | Chenzo installs the phone or laptop lines from `DAILY-OPS.md` and confirms the cloud wake sends the matching command. |
| Schedule file validation and gates | No new code or tests were added; only config and docs changed. | Run the existing gates and record exit codes in the handoff and final report. |

## Existing Inventory Links and Source Control

- Schedule data: `config/ops-schedule.json`
- Research record and full script inventory: [research/ops-schedule-research-2026-12-26.md](research/ops-schedule-research-2026-12-26.md)
- Existing seven commands and cron lines: [DAILY-OPS.md](DAILY-OPS.md)
- Existing systemd jobs and crossing watch: [SCHEDULING.md](SCHEDULING.md)
- Existing self-repair rules: [SELF-REPAIR.md](SELF-REPAIR.md)
- Retention, backup and ten-year record rule: [COMPLIANCE.md](COMPLIANCE.md)
- Double-entry books and reconciliation procedure: [MONEY-HANDLING-STANDARD.md](MONEY-HANDLING-STANDARD.md)
