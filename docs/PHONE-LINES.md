# Phone lines for mainnet live tonight

Read date: 2026-12-21 PT. Each line is ONE copy-paste line. Each line stops with
a clear `FAILED` reason when a required env name is missing. No key is printed.
Run them in order from the phone in Termux.

## PHONE line 1: apply the four SQL files to Supabase project cgahfflzotplqsanetbb

Needs `SUPABASE_ACCESS_TOKEN`. Applies `db/log_accountability_v1.sql`,
`db/outcome_logs_v1.sql`, `db/shared_runbook_v1.sql` and `db/shared_ledger_v1.sql`.
A missing name prints `FAILED phone sql: missing SUPABASE_ACCESS_TOKEN` and exits 1.

```bash
cd "$HOME/aave-keeper-base" && npm run -s phone:sql
```

## PHONE line 2: sync the runbook and run the accountability and profit-report jobs once

Needs `SUPABASE_URL` and one key from `SUPABASE_SERVICE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` or `SUPABASE_KEY`.
It stops on the first job that fails.

```bash
cd "$HOME/aave-keeper-base" && npm run -s phone:jobs
```

## PHONE line 3: check secrets by name, then start LIVE on mainnet and prove alive

Needs `RPC_URL`, `OWNER_ADDRESS`, `OPERATOR_ADDRESS`, `OPERATOR_PRIVATE_KEY`,
`KEEPER_WEBHOOK_TOKEN`, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`.
It prints the operator ETH balance at startup. Below 0.005 ETH it prints a loud
`FAILED REFUSED` line and stops. Nothing is sent. It then stops any old keeper
(pm2, pid file and raw pid), starts LIVE on mainnet and runs `keeper:alive`.
Offline rehearsal: `npm run phone:live -- --offline-rehearsal` with `DRY_RUN=1`.

```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run -s phone:live
```

## One live line for each chain

Each line starts LIVE on that chain. Replace the RPC URL if a private endpoint is used.

```bash
cd "$HOME/aave-keeper-base" && CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run -s live:start
cd "$HOME/aave-keeper-base" && CHAIN_ID=8453 RPC_URL=https://base-rpc.publicnode.com npm run -s live:start
cd "$HOME/aave-keeper-base" && CHAIN_ID=42161 RPC_URL=https://arbitrum-one-rpc.publicnode.com npm run -s live:start
```

## Previous helpers

Dry run: `npm run live:start -- --dry-run`.
Owner setup: `npm run owner:universal` (add `-- --confirm` to send). Note:
`setPathAllowed` and `transferOwnership` do not exist on UniversalExecutor.
`setAllowedCall` gates calls, and the cold owner is set at deploy.
