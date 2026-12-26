## Daily watch

| Watch | Where | Healthy |
| --- | --- | --- |
| Engine alive | Portal Engine page, dashboard header | Heartbeat under 90 seconds old |
| Scans current | Dashboard Path to profit, stage 2 | Last scan within 3 times the scan interval |
| Block feed | Portal Scanner, dashboard System tab | At least one websocket feed up |
| What blocks trades | Portal Scanner "blocked by", dashboard Measure tab | Understood; change a limit only on purpose |
| Shadow results | Portal Shadow tests | Wins before LIVE |
| Realized profit | Portal Realized (receipts only) | Positive after gas |
| Approvals | Portal Needs your approval | Decided before they expire |
| Real checks | Portal Real checks, `chronos verify-real` | No fail; "not run" only where nothing is configured |
| Your contract | Portal Scanner "your contract" | Version 2 or later for Balancer and direct pools |

(Source: `ingest/chronos-console/docs/OPERATIONS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Heartbeat

The engine writes its row to `public.heartbeats` at the top of a loop pass. It writes when the mode, status, version, paused flag or block bucket changes, and otherwise at least once a minute. `chronos beat` prints the newest row and its age and exits 1 when it is older than 5 minutes by default. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)

The Supabase key to use is the secret key that starts with `sb_secret_`. The console reads the first set of `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and never prints its value. `HTTP 401` means the wrong key for that header. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)

## Restart under PM2

PM2 keeps the old script path. To restart cleanly in the folder that holds `bin/chronos.cjs`:

```sh
pm2 delete all
chronos service install
pm2 save
```

Then check `pm2 list`, `chronos beat` and the logs. `pm2 delete all` removes your other PM2 apps too; start them again if needed. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)

## Phone and service commands

| Command | What it does | Source |
| --- | --- | --- |
| `chronos phone` | Keeps the engine running on this phone: starts it, restarts on Termux open, wake lock, boot start | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos service …` | Background engine: `install`, `status`, `start`, `stop`, `restart`, `logs`, `uninstall` | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos logs [n]` | Every device log in one view; exit 1 when a tail holds an error | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos watch-logs` | Reviews logs and the portal for incidents and a stuck queue | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos cadence` | The real gap between scans and waits for long gaps | `COMMANDS.md`, read 2026-12-25 22:06 PST |

## Update, rollback and incident

Automatic updates check hourly on the phone and verify the archive sha256 before install; `.env` and `data/` are kept. Contract changes are never automatic. Rollback and incident steps are in `docs/OPERATIONS.md` sections Rollback and Incident response. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)
