# Deploy rollback lines

[← docs map](INDEX.md)

Every deploy path in this repository, with one exact rollback command each.
The contract pause and operator revoke effect is in
[MAINNET-DEPLOY.md](MAINNET-DEPLOY.md#rollback). An on-chain transfer is not
reversible: the contract rollback stops the keeper and revokes the hot key, and
it does not return ETH already sent.

Commands with `<...>` placeholders take the real value at the time of the
rollback. Never put a key, password or token in a command line or in this file.

| Deploy path | What it deploys | Rollback command (exact) |
| --- | --- | --- |
| `.github/workflows/deploy.yml` | Contract deploy from CI via `npm run deploy:contract -- --confirm` | `cast send <contract> "setPaused(bool)" true --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file> && cast send <contract> "setOperator(address)" $(cast address-zero) --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file>` |
| `scripts/deploy.ts` | Local contract deploy from `npm run deploy:contract -- --confirm` | `cast send <contract> "setPaused(bool)" true --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file> && cast send <contract> "setOperator(address)" $(cast address-zero) --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file>` |
| `deploy/termux/finish-mainnet.sh` | Phone live finish: funds the operator, writes `PRIVATE_KEY` and the webhook pair to the phone secret file, runs `keeper live` | `cd "$HOME/aave-keeper-base" && keeper stop && rm -f "$HOME/.config/aave-keeper/secrets.env"` |
| `deploy/termux/deploy-base.sh` | Phone Base deploy wrapper: stage row refresh, offline plan and `npm run deploy:contract -- --confirm` from the phone secret file | `cd "$HOME/aave-keeper-base" && git revert --no-edit <m351 commit>` |
| `scripts/finish-mainnet.ts` | The Node wiring behind `finish-mainnet.sh`, the same live finish steps | `cd "$HOME/aave-keeper-base" && keeper stop && rm -f "$HOME/.config/aave-keeper/secrets.env"` |
| `deploy/termux/install.sh` | The `keeper` command shim at `$PREFIX/bin/keeper` or `$HOME/.local/bin/keeper` | `BIN_DIR="${PREFIX:+$PREFIX/bin}"; rm -f "${BIN_DIR:-$HOME/.local/bin}/keeper"` |
| `deploy/termux/install-autostart.sh` | Boot script, PM2 supervisor and `pm2 save` | `pm2 delete aave-keeper-supervisor && pm2 save && rm -f "$HOME/.termux/boot/start-keeper.sh"` |
| `deploy/termux/install-boot.sh` | `~/.termux/boot/start-keeper.sh` for Termux:Boot | `rm -f "$HOME/.termux/boot/start-keeper.sh"` |
| `deploy/termux/keeper-supervisor.sh` | The phone auto-restart loop started by PM2 or the boot script | `pkill -f deploy/termux/keeper-supervisor.sh; pm2 delete aave-keeper-supervisor; rm -f "$HOME/.termux/boot/start-keeper.sh"` |
| `deploy/termux/keeper-cli.sh` | The runner behind the `keeper` shim | `BIN_DIR="${PREFIX:+$PREFIX/bin}"; rm -f "${BIN_DIR:-$HOME/.local/bin}/keeper"` |
| `deploy/systemd/keeper.service` | The compiled keeper systemd unit | `sudo systemctl disable --now keeper.service && sudo rm -f /etc/systemd/system/keeper.service && sudo systemctl daemon-reload` |
| `deploy/systemd/keeper-headstart.service` | The head-start measurement systemd unit | `sudo systemctl disable --now keeper-headstart.service && sudo rm -f /etc/systemd/system/keeper-headstart.service && sudo systemctl daemon-reload` |
| `deploy/systemd/keeper-dashboard.service` | The read-only dashboard systemd unit | `sudo systemctl disable --now keeper-dashboard.service && sudo rm -f /etc/systemd/system/keeper-dashboard.service && sudo systemctl daemon-reload` |
| `deploy/systemd/keeper-review.service` | The unattended review pass systemd unit | `sudo systemctl disable --now keeper-review.timer && sudo rm -f /etc/systemd/system/keeper-review.service && sudo systemctl daemon-reload` |
| `deploy/systemd/keeper-review.timer` | The timer that starts `keeper-review.service` | `sudo systemctl disable --now keeper-review.timer && sudo rm -f /etc/systemd/system/keeper-review.timer && sudo systemctl daemon-reload` |
| `deploy/systemd/aave-keeper-jobs.service` | The user-level accountability and profit-report jobs unit | `systemctl --user disable --now aave-keeper-jobs.timer && rm -f ~/.config/systemd/user/aave-keeper-jobs.service && systemctl --user daemon-reload` |
| `deploy/systemd/aave-keeper-jobs.timer` | The timer that starts `aave-keeper-jobs.service` | `systemctl --user disable --now aave-keeper-jobs.timer && rm -f ~/.config/systemd/user/aave-keeper-jobs.timer && systemctl --user daemon-reload` |
| `deploy/systemd/aave-keeper-crossing-watch.service` | The user-level hourly crossing watch sample append unit | `systemctl --user disable --now aave-keeper-crossing-watch.timer && rm -f ~/.config/systemd/user/aave-keeper-crossing-watch.service && systemctl --user daemon-reload` |
| `deploy/systemd/aave-keeper-crossing-watch.timer` | The timer that starts `aave-keeper-crossing-watch.service` every hour | `systemctl --user disable --now aave-keeper-crossing-watch.timer && rm -f ~/.config/systemd/user/aave-keeper-crossing-watch.timer && systemctl --user daemon-reload` |
| `deploy/systemd/aave-keeper-liquidation-oracle.service` | The always-on liquidation oracle systemd unit | `sudo systemctl disable --now aave-keeper-liquidation-oracle.service && sudo rm -f /etc/systemd/system/aave-keeper-liquidation-oracle.service && sudo systemctl daemon-reload` |
| `scripts/db-migrate.ts` | Applies `db/schema.sql` and creates the `keeper` schema and its tables | `psql "$DATABASE_URL" -c "drop schema if exists keeper cascade"` |
| `scripts/db-sync.ts` | Mirrors new audit lines, executions, cursor and archives into the Postgres `keeper` schema in one transaction | `psql "$DATABASE_URL" -c "begin; delete from keeper.executions where seq > <last-good-seq>; delete from keeper.audit_lines where seq > <last-good-seq>; delete from keeper.audit_archives where last_seq > <last-good-seq>; update keeper.ingest_cursor set last_seq = <last-good-seq>, last_hash = '<last-good-hash>' where id = 1; commit;"` |
| `scripts/supabase-sync.ts` | Mirrors new audit lines, executions and archives through Supabase REST and Storage, and writes `public.fee_ledger` rows | `psql "$DATABASE_URL" -c "begin; delete from keeper.executions where seq > <last-good-seq>; delete from keeper.audit_lines where seq > <last-good-seq>; delete from keeper.audit_archives where last_seq > <last-good-seq>; update keeper.ingest_cursor set last_seq = <last-good-seq>, last_hash = '<last-good-hash>' where id = 1; commit;"` |

## Notes on the database rollbacks

- `scripts/db-sync.ts` writes in one transaction, so a failed sync rolls itself
  back. The command above is for removing rows from a sync that completed with a
  bad input: replace `<last-good-seq>` and `<last-good-hash>` with the last
  mirrored cursor values known good. Archive rows written to Supabase Storage
  for that range must be removed in the Supabase dashboard with the service key;
  the key is never put in a command line in this tree.
- `scripts/supabase-sync.ts` rows in `public.fee_ledger` are append-only fee
  records. Do not delete them with the mirror rollback: roll a bad `fee_ledger`
  row back by inserting a correcting row, not by deleting the record.
- `scripts/db-migrate.ts` rollback drops the whole `keeper` schema and its data.
  Use it only to undo a migration on a database that holds no needed mirror
  data.

## Referenced relay, not deployed from this repo

`deploy/relay/keeper-webhook.js` is the reviewed reference module for the relay
route. It is not deployed from this repo: the live Cloudflare Worker source is
in `honeycomb-mcp-server/relay-worker/src/index.js`, and deploys wait for Chenzo.
That Worker's rollback is a Worker version rollback in the Cloudflare dashboard
to the previous good version (current live version `79c87355`). This repository
has no relay deploy command, so it has no rollback command here.
