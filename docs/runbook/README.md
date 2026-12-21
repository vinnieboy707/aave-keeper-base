# Locked runbook v1.0

Version: **v1.0**, locked 2026-12-21 PT. Front door: `docs/RUNBOOK.md`.
Repository: `vinnieboy710/aave-keeper-base` (working repo `vinnieboy707/aave-keeper-base`).
Source inventory: `data/codebase-inventory-2026-12-21.json` (read 2026-12-21 PT).

| Section | File | Content |
| --- | --- | --- |
| Inventory | [INVENTORY.md](INVENTORY.md) | All components, gaps, connections, chains, venues, pairs and API capabilities |
| Money journey | [MONEY-JOURNEY.md](MONEY-JOURNEY.md) | Stages S1 to S7, alerts and status |
| User journey | [USER-JOURNEY.md](USER-JOURNEY.md) | Chenzo steps to the first payout |
| Policies | [POLICIES.md](POLICIES.md) | policy.json, AGENTS.md, M1 to M10, proof register |
| Vocabulary | [VOCABULARY.md](VOCABULARY.md) | 40 terms with evidence |
| Logs | [LOGS.md](LOGS.md) | Supabase log tables and accountability |
| Connections | [CONNECTIONS.md](CONNECTIONS.md) | All projects on the shared Supabase ledger |
| Chains, venues, pairs | [CHAINS-VENUES-PAIRS.md](CHAINS-VENUES-PAIRS.md) | Live-read chain, venue and pair map |
| API capabilities | [API-CAPABILITIES.md](API-CAPABILITIES.md) | 69 API rows with status |
| Lock | [lock.json](lock.json) | Counts, required tokens and locked facts |

Lock rule: a passed gate or recorded fact cannot be removed. It can only be
updated with new proof and date in `lock.json`. Run `npm run check:runbook-lock`.
Mirror to Supabase `public.shared_runbook` with `npm run runbook:sync` after the
SQL `db/shared_runbook_v1.sql` is applied.
