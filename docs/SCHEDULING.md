# Scheduling: accountability pass, profit report and hourly crossing watch

Read date: 2026-12-21 PT for the jobs; 2026-12-22 PT for the crossing watch. Code: `scripts/jobs.ts` and `scripts/crossing-watch.ts`. Units: `deploy/systemd/aave-keeper-jobs.service`, `aave-keeper-jobs.timer`, `deploy/systemd/aave-keeper-crossing-watch.service` and `aave-keeper-crossing-watch.timer`. The single schedule across reporting, audit, scan and self-healing jobs is `config/ops-schedule.json`, explained in [ops-schedule.md](ops-schedule.md); this page keeps the host unit details.

| Job | Command | Schedule | What it does | Failed read |
| --- | --- | --- | --- | --- |
| Accountability pass | `npm run job:accountability` | Every 15 minutes through the timer | Reads `project_events` and `known_issues`, writes `known_issues`, then writes a `vp_reports` row listing every open issue | Exits 1 with `FAILED`, never zero |
| Profit report | `npm run job:profit-report` | After the accountability pass, every 15 minutes | Reads `money_ledger`; when sent trades reach a positive multiple of 100, writes the report | Exits 1 with `FAILED`, never zero |
| Crossing watch hourly append | `npm run crossing:watch -- --append-history` | Every hour (`OnCalendar=hourly`, `Persistent=true`) through `aave-keeper-crossing-watch.timer` | Reads the current head block, reads health for the 25 focus accounts at that block (Multicall3 aggregate3, viem decode), appends one sample per account to `data/discovery/crossing-history-2026-12-22.json`, then runs the dual-method current reads and report; a repeated block is skipped, any other duplicate or older sample throws | Exits 1 with `crossing watch FAILED` or `hourly append FAILED`, never zero |

Install on the phone or laptop after the SQL and secrets are set:

```bash
mkdir -p ~/.config/systemd/user
cp deploy/systemd/aave-keeper-jobs.service deploy/systemd/aave-keeper-jobs.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now aave-keeper-jobs.timer
```

The timer was not installed in this workspace. No Supabase key is present, so
both jobs report `FAILED` here until Chenzo sets `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY`.

## Crossing watch: hourly history append

The history file has one health sample per account per hour. The 1-hour window
rule connects consecutive samples 55 to 65 minutes apart, so the timer runs once
per hour: each run adds exactly one sample per account and each adjacent pair
makes one 1-hour window. A faster timer would hit the same hour again (the
append refuses a duplicate); a slower timer would leave gaps wider than 65
minutes and break those windows.

Exact one-line command, run from the repository root:

```bash
npm run crossing:watch -- --append-history
```

The timer is not installed in this workspace. It needs Chenzo, or the phone or
laptop that hosts the checkout, to enable it. After the repo is pulled on that
host, run:

```bash
mkdir -p ~/.config/systemd/user
cp deploy/systemd/aave-keeper-crossing-watch.service deploy/systemd/aave-keeper-crossing-watch.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now aave-keeper-crossing-watch.timer
```

Check it with `systemctl --user list-timers aave-keeper-crossing-watch.timer`.
The job is read-only on chain: it signs nothing, sends nothing, reads no key
and writes only the history file, the crossing report and local state.
