# Yearly Schedule for Every Job and Watch in 2027

Read time: 2026-12-26 PT. This is the 2027 job list for the aave-keeper-base operation. Every job has a repo or phone home first and a Freebuff cloud wake as the outside check. The cron lines are installed from the one-line commands in docs/OPS-SELF-MAINTAIN.md.

## Every Job and Where It Runs

| Job Name and Purpose | Where the Job Runs | Cron Schedule in Pacific Time | Exact Command Line | Output Record Path | Outside Check from Freebuff Cloud Wake |
| --- | --- | --- | --- | --- | --- |
| `daily:audit` Daily audit report | PHONE (Termux) cron | `0 0 * * *` | `npm run daily:audit` | `reports/audit-YYYY-MM-DD.md` | Freebuff 15-minute cloud wake runs npm run daily:audit when the report is missing |
| `daily:profit-scan` Daily profit scan report | PHONE (Termux) cron | `0 3 * * *` | `npm run daily:profit-scan` | `reports/profit-scan-YYYY-MM-DD.md` | Freebuff 15-minute cloud wake runs npm run daily:profit-scan when the report is missing |
| `daily:ops` Daily operations report | PHONE (Termux) cron | `0 4 * * *` | `npm run daily:ops` | `reports/daily-ops-YYYY-MM-DD.md` | Freebuff 15-minute cloud wake runs npm run daily:ops when the report is missing |
| `daily:reconcile` Daily ledger reconcile report | PHONE (Termux) cron | `0 6 * * *` | `npm run daily:reconcile` | `reports/reconcile-YYYY-MM-DD.md` | Freebuff 15-minute cloud wake runs npm run daily:reconcile when the report is missing |
| `daily:report` Daily 8 AM report to Chenzo | PHONE (Termux) cron | `0 8 * * *` | `npm run daily:report` | `reports/REPORT-YYYY-MM-DD.md` | Freebuff cloud wake runs npm run daily:report when the 8 AM PT report is missing |
| `records:export` Weekly records export | PHONE (Termux) cron | `1 0 * * 1` | `npm run records:export` | `logs/records-<UTC-stamp>.csv` | Freebuff Monday cloud wake checks logs/records and starts records:export |
| `weekly:zip` Weekly archive zip and summary | PHONE (Termux) cron | `5 0 * * 1` | `npm run weekly:zip` | `reports/weekly/<year>-week-<NN>.zip` | Freebuff Monday cloud wake checks the weekly zip and starts weekly:zip |
| `weekly:scan` Weekly deep scan report | LAPTOP (vdizzle) cron | `0 1 * * 1` | `npm run weekly:scan` | `reports/weekly-scan-YYYY-MM-DD.md` | Freebuff Monday cloud wake checks the weekly scan report and starts weekly:scan |
| `monthly:audit` Monthly audit report | PHONE (Termux) cron | `0 2 1 * *` | `npm run monthly:audit` | `reports/monthly-audit-YYYY-MM.md` | Freebuff first-of-month cloud wake checks the monthly audit and starts monthly:audit |
| `monthly:maintenance` Monthly maintenance and restore drill | LAPTOP (vdizzle) cron | `0 3 1 * *` | `npm run ops:self-maintain -- --run` | `state/restore-drill.json` | Freebuff first-of-month cloud wake checks the restore drill record and starts maintenance |
| `backup:run` Local backup copy of records | PHONE (Termux) cron | `30 2 1 * *` | `npm run backup:run` | `state/backups/latest.json` | Freebuff first-of-month cloud wake checks the backup manifest and starts backup:run |
| `restore:drill` Monthly scratch restore test | LAPTOP (vdizzle) cron | `0 4 1 * *` | `npm run restore:drill` | `state/restore-drill.json` | Freebuff first-of-month cloud wake checks the restore drill and starts restore:drill |
| `quarterly:audit` Quarterly audit report | LAPTOP (vdizzle) cron | `0 2 1 1,4,7,10 *` | `npm run quarterly:audit` | `reports/quarterly/<year>-q<1-4>.md` | Freebuff first-day-of-quarter cloud wake starts quarterly:audit when missing |
| `yearly:close` Yearly close report | LAPTOP (vdizzle) cron | `0 3 2 1 *` | `npm run yearly:close` | `reports/yearly/<year>-close.md` | Freebuff January 2 cloud wake starts yearly:close when missing |
| `watch:15m` Fifteen minute watch and heartbeat check | PHONE (Termux) cron | `*/15 * * * *` | `npm run ops:self-maintain -- --run` | `state/heartbeats.jsonl` | Freebuff cloud wake every 15 minutes runs the same heartbeat check when the phone is dead |
| `watch:30m` Thirty minute watch and repair check | PHONE (Termux) cron | `*/30 * * * *` | `npm run repair -- --execute` | `state/auto-heal-reports.jsonl` | Freebuff cloud wake every 30 minutes runs the repair check when the phone is dead |
| `watchdog:5m` Five minute keeper watchdog | PHONE (Termux) PM2 | `*/5 * * * *` | `npm run ops:self-maintain -- --watchdog` | `state/watchdog.jsonl` | Freebuff cloud wake checks the keeper heartbeat and runs the watchdog when missing |

## Weekly Monthly and Yearly Cadence

- Daily jobs run every day in Pacific time; the daily report runs at 8:00 AM PT.
- Weekly jobs run on Monday; the weekly archive covers the Monday-to-Sunday week that just ended.
- Monthly jobs run on day 1; the monthly maintenance run also tests one restore in a scratch folder.
- Quarterly audits run on January 1, April 1, July 1 and October 1 at 02:00 PT.
- The yearly close runs on January 2 at 03:00 PT after the fourth quarter audit.
- The 15 minute watch, 30 minute repair check and 5 minute keeper watchdog fill the gaps between daily reports.
