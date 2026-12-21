# User journey: Chenzo to the first payout

Read date: 2026-12-21 PT. This is the shortest path from today to the first
payout. It never asks for a Basescan API key: one `ETHERSCAN_API_KEY` covers Base
(`chainid=8453`) and Arbitrum (`chainid=42161`). No key value is printed.

| Step | What Chenzo does | What the app does | What Chenzo sees | One command or click | Already done |
| --- | --- | --- | --- | --- | --- |
| 1 | Open the repo on the phone or laptop | Loads the checked tree | Current commit and docs | `git pull` | No |
| 2 | Put secrets in `secrets.env` outside the tree: `ETHERSCAN_API_KEY`, `SUPABASE_URL`, the Supabase service key, RPC URL, owner and operator addresses | Reads the names only, never prints values | `ok`, `skip` or `fail` per name | `npm run keys:check` | No: no key is set in this workspace |
| 3 | Run the read-only gate | Typecheck, docs, index, policy, vocabulary, AI, log and posture checks | `posture: score N, peak N, no drop` | `npm run check:posture` | Yes: score 10/10 in this tree |
| 4 | Run the full local gate | Tests, strict checks, spec, contracts | `verify` exit 0 | `npm run verify` | Partial: focused checks pass; `check:queue-floor` needs `SUPABASE_URL` and a key |
| 5 | Fund the operator wallet with at least 0.005 ETH | Checks the balance floor and readiness | Target 0.005 ETH and the current balance | `npm run finish:mainnet` | No: owner action |
| 6 | Run preflight | Reads chain, roles, contract code, gas and caps | `READINESS: PASS 40/40` or the failed rows | `npm run preflight` | No: needs secrets and funding |
| 7 | Owner sets swap paths, operator and floor on chain 1 | Sends the owner-only calls after printing the plan | Plan, then tx hash | `npm run allow:paths -- --confirm` | No: owner send not made |
| 8 | Owner verifies the contract source | Sends the Etherscan V2 request for chain 1, 8453 or 42161 | Pass or the plan refusal | `npm run verify:universal -- --address 0x...` | No: needs `ETHERSCAN_API_KEY` and paid plan for verify |
| 9 | Start the keeper in dry run, then live | Watches health, sizes, checks floor and quote, simulates | `DRY_RUN=true`, then `DRY_RUN=false` | `npm start` | No: live start waits on steps 2 to 7 |
| 10 | Wait for the first liquidation tx | Sends one tx, waits for receipt, checks payout, writes success and money rows | Stage alerts S1 to S7, tx hash, explorer link, net after gas | `npm run keeper:alive` | No: no live send yet |
| 11 | Confirm the money arrived | S6 owner balance before and after, fee ledger row, gas subtracted | Owner balance delta and fee row | `npm run ledger:verify` | Partial: payout check and fee row exist; owner balance before/after NOT BUILT |
| 12 | Apply the new Supabase tables and read the report | Creates `known_issues`, `vp_reports`, `success_log`, `money_ledger` | Rows with proof, source and PT time | run `db/log_accountability_v1.sql` and `db/outcome_logs_v1.sql` in the Supabase SQL editor | No: Chenzo action |

## What happens between steps

- The keeper starts at S1 discovery. Every stage change sends an alert with the
  source and Pacific time (`docs/MONEY-JOURNEY.md`).
- A missed opportunity sends an alert with the missed profit, reason, cost, fix
  owner and next capture step.
- Profit is counted only after S6 passes. Before S6 the amount is expected.
- A failed read is shown as `FAILED`. It is never shown as zero.

## Current state, in one line

Code and guards are built and pass the focused checks. The mainnet contract
exists on chain 1. Live money is not moved: secrets, owner sends, live SQL
tables and the first payout still need Chenzo.
