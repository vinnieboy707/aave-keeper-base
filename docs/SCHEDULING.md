# Scheduling: accountability pass and profit report

Read date: 2026-12-21 PT. Code: `scripts/jobs.ts`. Units:
`deploy/systemd/aave-keeper-jobs.service` and `aave-keeper-jobs.timer`.

| Job | Command | Schedule | What it does | Failed read |
| --- | --- | --- | --- | --- |
| Accountability pass | `npm run job:accountability` | Every 15 minutes through the timer | Reads `project_events` and `known_issues`, writes `known_issues`, then writes a `vp_reports` row listing every open issue | Exits 1 with `FAILED`, never zero |
| Profit report | `npm run job:profit-report` | After the accountability pass, every 15 minutes | Reads `money_ledger`; when sent trades reach a positive multiple of 100, writes the report | Exits 1 with `FAILED`, never zero |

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
