# Daily, weekly and monthly operations

[← docs map](INDEX.md)

Seven scheduled, read-only commands live beside the keeper. The single machine-readable schedule for these commands and the existing operational jobs is `config/ops-schedule.json`, explained in [ops-schedule.md](ops-schedule.md). These commands write one
report each, prove the report exists and is not empty, and exit 1 when any
check fails. Running the same command twice in one Pacific day overwrites the
same report path, so a retry is safe. Nothing signs, sends, changes a contract
or prints a key. Money-moving tools still need `--confirm` and honour
`DRY_RUN=true`; these operations commands never move money.

- Library: `src/daily-ops.ts`
- CLI dispatcher: `scripts/daily-ops.ts`
- Tests: `tests/daily-ops.test.ts`

## Commands, times and reports

| When (America/Los_Angeles) | Command | Report |
| --- | --- | --- |
| Daily 00:00 | `npm run daily:audit` | `reports/audit-YYYY-MM-DD.md` |
| Daily 03:00 | `npm run daily:profit-scan` | `reports/profit-scan-YYYY-MM-DD.md` |
| Daily 04:00 | `npm run daily:ops` | `reports/daily-ops-YYYY-MM-DD.md` |
| Daily 06:00 | `npm run daily:reconcile` | `reports/reconcile-YYYY-MM-DD.md` |
| Monday 00:05 | `npm run weekly:zip` | `reports/weekly/<year>-week-<NN>.zip` and `.md` |
| Monday 01:00 | `npm run weekly:scan` | `reports/weekly-scan-YYYY-MM-DD.md` |
| 1st 02:00 | `npm run monthly:audit` | `reports/monthly-audit-YYYY-MM.md` |

Optional flags: `--date YYYY-MM-DD` (Pacific report date), `--root DIR` (test
workspace), `--week-end YYYY-MM-DD` for `weekly:zip`, `--month YYYY-MM` for
`monthly:audit`.

## Coverage

- **`daily:audit`**: parses `policy.json`, the three chain configs and the
  scheduled npm scripts; checks `logs/audit.jsonl` lines and
  `state/ledger.jsonl` hash chain when present; reads chain id, block and gas
  price for Ethereum, Base and Arbitrum; reads the mainnet FlashLiquidator code
  size, owner, operator, paused flag and `minProfitBps`.
- **`daily:profit-scan`**: summarises `state/profit-track.jsonl` (or
  `state/attempts.jsonl`) since consolidation: attempts, wins, losses, net USD
  and break-even; checks audit log lines and malformed rows; reads the mainnet
  contract state and owner/operator ETH, WETH and USDC balances.
- **`daily:ops`**: reads RPC health and latency per chain (configured primary
  and public fallback), the three chain heads and gas prices, the mainnet
  contract state, keeper health from `state/keeper.lock` and
  `state/keeper-heartbeat.json`, keeper log line counts, the operator nonce and
  owner and operator ETH, WETH and USDC balances on Ethereum, Base and Arbitrum,
  env-name-only secrets and keys presence, the sanctions list address count and
  fetch time, today's missing-report guard, the Solomon error roll-up from
  `public.error_log` (FAILED when Supabase is not configured), and a read-only
  Borrow-log and LiquidationCall target scan on all three chains that reports
  accounts at health 1.00 or below with debt split into first-time and partly
  liquidated in the scanned window. It also reads the local audit log, ledger,
  and the `logs`, `state` and `reports` directories.
- **`daily:reconcile`**: verifies the ledger hash chain, reads owner and
  operator from the contract, reads gas-wallet ETH and all Aave reserve
  holdings for both custody wallets, and compares them to the keeper's books
  within the shared tolerance on Ethereum and Base (Arbitrum is named and
  skipped while its address is the zero placeholder). A missing ledger while a
  wallet holds ETH is reported as `ETH missing-from-books` and exits 1; it is
  not hidden.
- **`weekly:zip`**: weeks run Monday to Sunday. Week 1 is the Monday-to-Sunday
  week containing January 1, so   Week 1 of 2027 is Mon 2026-12-28 to Sun
  2027-01-03. By default it zips the week ending on the most recent Sunday
  strictly before the run date (Monday 00:05 therefore zips the week that just
  ended), or pass `--week-end YYYY-MM-DD` to name a week.
  The ZIP holds 21 daily reports (7 audit, 7 profit-scan, 7 reconcile),
  `records-export.csv` (audit log rows whose Pacific date is in the week) and
  one-page `summary.md`. `reports/weekly/<year>-week-<NN>.md` lists every file,
  its size and the California generation time. Any missing daily report is
  named by date and kind; no ZIP is written and any stale ZIP for that week is
  removed; the command exits 1.
- **`weekly:scan`**: summarises profit and the completed week's 21 reports;
  reads each chain's block, gas, Aave flash-loan premium, WETH oracle price,
  both executable Uniswap V3 pools' slot0, liquidity and fee, and reports the
  approximate spot gap against round-trip fees as a read-only observation, not
  a profit claim.
- **`monthly:audit`**: checks every daily report of the four daily kinds for
  every day of the month (default: previous month), checks weekly zip/md for
  each week ending in the month, then runs the daily audit checks.

## Failure and missing data

Read failures, malformed JSON lines, missing reports and failed checks produce
`FAIL` in the report and exit code 1. A missing local audit log or absent
ledger is named in the report; the reconcile job fails loudly if chain ETH has
no matching book. No failed read is reported as zero.

## Cron install lines

The cloud scheduler sends the matching command at each time. For the phone
(Termux), install all seven lines in one command, replacing any previous
`aave-keeper-base-ops` block:

```sh
( crontab -l 2>/dev/null | grep -v '# aave-keeper-base-ops' ; printf '%s\n' 'CRON_TZ=America/Los_Angeles' '0 0 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run daily:audit >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 3 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run daily:profit-scan >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 4 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run daily:ops >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 6 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run daily:reconcile >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '5 0 * * 1 cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run weekly:zip >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 1 * * 1 cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run weekly:scan >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 2 1 * * cd "$HOME/aave-keeper-base" && PATH="$HOME/../usr/bin:$PATH" npm run monthly:audit >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' ) | crontab -
```

For the laptop (vdizzle terminal), install all seven lines in one command,
replacing any previous `aave-keeper-base-ops` block:

```sh
( crontab -l 2>/dev/null | grep -v '# aave-keeper-base-ops' ; printf '%s\n' 'CRON_TZ=America/Los_Angeles' '0 0 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run daily:audit >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 3 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run daily:profit-scan >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 4 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run daily:ops >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 6 * * * cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run daily:reconcile >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '5 0 * * 1 cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run weekly:zip >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 1 * * 1 cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run weekly:scan >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' '0 2 1 * * cd "$HOME/aave-keeper-base" && PATH="$HOME/.local/bin:/usr/local/bin:$PATH" npm run monthly:audit >> logs/cron-ops.log 2>&1 # aave-keeper-base-ops' ) | crontab -
```

Adjust the repo path if it is elsewhere. If the machine's cron does not support
`CRON_TZ`, set the system timezone to `America/Los_Angeles` or convert the hours.
