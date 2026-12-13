# TRIGGERS — what you are about to do, and the rule to read first

Find your line. Read the rule file before the edit, not after.

| Trigger | Where it lives | Rule |
| --- | --- | --- |
| You touch a signer, a send, a wallet or a nonce | `src/executor.ts`, `src/signer.ts`, `scripts/deploy.ts`, `scripts/executor.ts` | R1 `docs/skills/R1-money-safe-coding.md` |
| You set an allowance, an approve or a swap path | `contracts/FlashLiquidator.sol`, `src/executor.ts`, `scripts/allow-paths.ts` | R1 `docs/skills/R1-money-safe-coding.md` |
| You read a private key or a secret | `src/secrets.ts`, `scripts/secrets.ts`, `scripts/keys-check.ts` | R1 `docs/skills/R1-money-safe-coding.md` |
| You change the contract or deploy one | `contracts/FlashLiquidator.sol`, `scripts/deploy.ts`, `script/` in the Arbitrum repo | R1 `docs/skills/R1-money-safe-coding.md` |
| You read keeper health, gas, nonce or an alert | `src/heartbeat.ts`, `src/self-repair.ts`, `src/swap-pause.ts`, `scripts/ops-monitor.ts`, `scripts/status.ts` | R3 `docs/skills/R3-keeper-health-and-repair.md` |
| You repair, restart or switch the RPC | `src/self-repair.ts`, `scripts/repair.ts`, `src/rpc-pool.ts` | R3 `docs/skills/R3-keeper-health-and-repair.md` |
| You write `chain_trade_intents`, `fee_ledger` or the Supabase mirror | `src/ledger.ts`, `src/db.ts`, `scripts/db-sync.ts`, `db/schema.sql` | R2 `docs/skills/R2-honeycomb-ops.md` |
| You count a vote or read a council row | `src/ledger.ts`, `scripts/db-sync.ts`, `db/schema.sql` | R2 `docs/skills/R2-honeycomb-ops.md` |
| You change a route, a venue, a probe size or a fee line | `src/policy.ts`, `src/bidder.ts`, `src/path-finder.ts`, `policy.json` | R4 `docs/skills/R4-measured-edge.md` |
| You book a profit, a PnL total or a break-even | `src/balance-report.ts`, `scripts/balance.ts`, `scripts/reconcile.ts` | R7 `docs/skills/R7-profit-and-positions.md` |
| You state that money moved | `src/ledger.ts`, `scripts/reconcile.ts`, `docs/REPORTING.md` | R2 `docs/skills/R2-honeycomb-ops.md` and R7 `docs/skills/R7-profit-and-positions.md` |

If your change is not in this table, read the root `AGENTS.md` and the
`AGENTS.md` of the folder you are editing.

A rule id with no file under `docs/skills/` is a failure. `node
scripts/check-agent-rules.mjs` proves the table and the files agree.
