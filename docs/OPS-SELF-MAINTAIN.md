# Self-Maintaining Operations and Reporting System

Read time: 2026-12-26 PT. This page is the operator guide for the self-maintain system built in m369. It never signs, sends, moves money, changes a contract or prints a key. Money and contract changes wait for Chenzo.

## Every Job Has a Home and a Guard

Every scheduled job is listed in `schedules/2027-schedule.md` and in `src/self-maintain.ts` with its phone or repo home, cron line, output, and the Freebuff cloud wake that checks it from outside. The outside check starts a job when the phone heartbeat is missing, so a dead phone cannot stop a daily, weekly, monthly, quarterly or yearly report.

- Each run writes its report and one heartbeat row in `state/heartbeats.jsonl` through `writeHeartbeat`.
- A missing heartbeat past two cadences raises one plain line with the job name, the time since the last beat and the one step the system will try (`missingHeartbeats`). A job that has never run stays quiet until its first full window has passed since `state/jobs-started.json` recorded the roster's first observation; after that window it alerts like any other missing heartbeat. A job that ran and then went stale still alerts.
- A job run is safe to repeat and resumes from its saved step: `beginJob` returns `fresh`, `resume` or `already_done` using `state/job-runs.json`; `advanceJob` saves the next step.
- Jobs are safe to run twice because report writes are atomic and a same-day completed job returns `already_done` without repeating side effects.

## The Fault Ladder and Known Fixes

On any failed read or failed step the ladder runs in this fixed order: retry, then change method or host, then repair, then tell Chenzo only if the ladder is exhausted. Every rung logs its exit code (`runFaultLadder`). A failed rung returns exit 1; a fixed rung returns exit 0; escalation text starts with `NEEDS CHENZO:`.

Known faults and the named fix the system applies by itself:

- Stale heartbeat: rewrite the heartbeat from the live process or restart the keeper.
- Dead process: PM2 or the supervisor restarts the keeper, with backoff and escalation after three restarts in ten minutes.
- RPC error: switch the read to the next healthy host in the rate budget order and cool the failed host.
- Rate limit near: use the m368 rate budget controller to move to the next fallback host before the limit is reached.
- Report missing: run the report command again and write the missing report.
- Backup missing: write a local reversible backup copy and manifest under `state/backups/`.
- Nonce stuck: set the local swap pause flag, sign nothing, and escalate the replacement decision to Chenzo.
- Balance low on a cap wallet: set the local swap pause flag, move no funds, and escalate the funding decision to Chenzo.
- Contract paused unexpectedly: set the local swap pause flag, change no contract, and tell Chenzo the exact pause text.
- Ledger out of step with chain: write a reconcile note, rewrite no history, and escalate the correcting entry.

Every automatic repair is reversible and local. No repair moves funds, changes a contract or prints a key. The phone self-healing loops stay in place: PM2 autorestart, the Termux boot hook (`deploy/termux/install-boot.sh`), the supervisor watchdog (`deploy/termux/keeper-supervisor.sh`), and the restart counter with backoff and escalation after three restarts in ten minutes (`restartDecision`).

## Continuous Maintenance and Fix-on-Find

`runMaintenance` checks Node version against the baseline major 24, dependencies against the lockfile, docs against code, presence of the guarding tests, ledger presence and lag, backup existence, and one restore test each calendar month. A missing backup or missing restore drill is fixed in the same run and recorded as fixed; a missing report is fixed by the repair rung. Anything code cannot fix (Node baseline drift, missing keys, ledger opening, host storage) is listed for Chenzo.

`npm run check:self-maintain` validates job homes, npm scripts, required docs, status-page headings and margins offline. `npm run ops:self-maintain -- --run` runs maintenance, writes a heartbeat, the daily report and the status page. `npm run backup:run` writes a local backup copy and manifest. `npm run restore:drill` restores the latest backup into a scratch folder and records the passing result in `state/restore-drill.json`.

## Reports and the Single Status Page

- One daily report at 8:00 AM PT is written to `reports/REPORT-YYYY-MM-DD.md` with five headings: What Ran Today, What Passed Today, What Was Fixed Today, What Is Open Today, What Needs Chenzo Today.
- A short text is sent only when something broke, was repaired, earned money, or needs Chenzo (`shortTextFor`). Silence means nothing needs him.
- Every fault, cause, repair and duration is written to `state/incidents.jsonl` and `docs/INCIDENT-LOG.md` in California time.
- The single status page is `docs/OPS-STATUS.md`. It lists every job, last run, next run, health, last repair and the open items that need Chenzo. It uses wide white margins (`padding: 2.5rem 5rem`) and every heading and table column is a full phrase of four to five words or more. The two bar charts show healthy and failed job counts.
- Site telemetry remains the live website view; the status page is the single operator file page.

## Fault Drills and Exit Codes

`tests/self-maintain.test.ts` holds the fault drills and rule guards. It was proved red exit 1 then green exit 0 on 2026-12-26: kill the keeper, break the RPC host, remove a report, fill a rate budget, and pause the contract in a fork snapshot. The fork drill uses a recorded fork-state input because no Foundry toolchain is installed in this workspace; the contract pause is simulated, not a live fork send. The exact text Chenzo receives is asserted for each drill.

## Copy-Paste Install Lines

Install the phone cron and watchdog entries with the single PHONE line below. It installs the cron block, the PM2 keeper supervisor with autorestart, and the Termux boot hook. No heredoc and no backslash continuation is used.

PHONE (Termux): `(crontab -l 2>/dev/null; echo '0 0 * * * cd $HOME/aave-keeper-base && npm run daily:audit >> logs/cron-ops.log 2>&1'; echo '0 3 * * * cd $HOME/aave-keeper-base && npm run daily:profit-scan >> logs/cron-ops.log 2>&1'; echo '0 4 * * * cd $HOME/aave-keeper-base && npm run daily:ops >> logs/cron-ops.log 2>&1'; echo '0 6 * * * cd $HOME/aave-keeper-base && npm run daily:reconcile >> logs/cron-ops.log 2>&1'; echo '0 8 * * * cd $HOME/aave-keeper-base && npm run daily:report >> logs/cron-ops.log 2>&1'; echo '*/15 * * * * cd $HOME/aave-keeper-base && npm run ops:self-maintain -- --run >> logs/cron-ops.log 2>&1'; echo '*/30 * * * * cd $HOME/aave-keeper-base && npm run repair -- --execute >> logs/cron-ops.log 2>&1'; echo '*/5 * * * * cd $HOME/aave-keeper-base && npm run ops:self-maintain -- --watchdog >> logs/cron-ops.log 2>&1'; echo '1 0 * * 1 cd $HOME/aave-keeper-base && npm run records:export >> logs/cron-ops.log 2>&1'; echo '5 0 * * 1 cd $HOME/aave-keeper-base && npm run weekly:zip >> logs/cron-ops.log 2>&1'; echo '0 1 * * 1 cd $HOME/aave-keeper-base && npm run weekly:scan >> logs/cron-ops.log 2>&1'; echo '0 2 1 * * cd $HOME/aave-keeper-base && npm run monthly:audit >> logs/cron-ops.log 2>&1'; echo '30 2 1 * * cd $HOME/aave-keeper-base && npm run backup:run >> logs/cron-ops.log 2>&1'; echo '0 4 1 * * cd $HOME/aave-keeper-base && npm run restore:drill >> logs/cron-ops.log 2>&1'; echo '0 2 1 1,4,7,10 * cd $HOME/aave-keeper-base && npm run quarterly:audit >> logs/cron-ops.log 2>&1'; echo '0 3 2 1 * cd $HOME/aave-keeper-base && npm run yearly:close >> logs/cron-ops.log 2>&1') | crontab - && cd $HOME/aave-keeper-base && mkdir -p logs && (pm2 describe aave-keeper-supervisor >/dev/null 2>&1 || pm2 start deploy/termux/keeper-supervisor.sh --name aave-keeper-supervisor --interpreter bash --restart-delay 5000) && pm2 save && bash deploy/termux/install-boot.sh && npm run check:self-maintain`

LAPTOP (vdizzle): `(crontab -l 2>/dev/null; echo '0 8 * * * cd $HOME/aave-keeper-base && npm run daily:report >> logs/cron-ops.log 2>&1'; echo '0 1 * * 1 cd $HOME/aave-keeper-base && npm run weekly:scan >> logs/cron-ops.log 2>&1'; echo '0 3 1 * * cd $HOME/aave-keeper-base && npm run ops:self-maintain -- --run >> logs/cron-ops.log 2>&1'; echo '0 4 1 * * cd $HOME/aave-keeper-base && npm run restore:drill >> logs/cron-ops.log 2>&1'; echo '0 2 1 1,4,7,10 * cd $HOME/aave-keeper-base && npm run quarterly:audit >> logs/cron-ops.log 2>&1'; echo '0 3 2 1 * cd $HOME/aave-keeper-base && npm run yearly:close >> logs/cron-ops.log 2>&1'; echo '*/15 * * * * cd $HOME/aave-keeper-base && npm run ops:self-maintain -- --check >> logs/cron-ops.log 2>&1') | crontab - && cd $HOME/aave-keeper-base && mkdir -p logs && npm run check:self-maintain`

Freebuff cloud wake outside check: run `npm run ops:self-maintain -- --run` and `npm run daily:report` at the wake when the phone heartbeat is missing, so a dead phone cannot stop a report.

## Open Items That Need Chenzo

- Install the PHONE and LAPTOP lines on the real machines; the cloud workspace cannot reach Chenzo's phone or laptop.
- Open the ledger with the live owner setup (`state/ledger.jsonl` is absent, so daily reconciliation reports FAILED).
- The Node baseline is major 24 (`NODE_BASELINE_MAJOR` in `src/self-maintain.ts`), matching the phone and CI. A host on another major fails the Node baseline test and lists the drift.
- Configure the text delivery channel for short alerts (Telegram or ntfy has no documented numeric limit, so it is FAILED in the rate budget until Chenzo provides one).
- A live Foundry fork is not installed here; the paused-contract drill uses a fork-state snapshot. Chenzo or the host must install Foundry for a live fork drill.
