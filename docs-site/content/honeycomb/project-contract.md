## One fact, one writer

The contract between the projects says: **a fact lives in one table, and one project writes it.** Every row names the writer in `source_project`. (Source: `vinnieboy707/honeycomb` `docs/CONTRACT.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

| Project | Id | `source_project` | Role |
| --- | --- | --- | --- |
| chronos | 7309A9A4 | `chronos` | The live keeper: observes and executes |
| block recovery | 06BCE36E | `block_recovery` | The money path: fills, reverts and gas |
| honeycomb | 3aef35b8 | `honeycomb` | The head |

(Source: `docs/CONTRACT.md`, read 2026-12-25 22:06 PST.)

The schema is `supabase/sql/contract.sql`. (Source: `docs/CONTRACT.md`, read 2026-12-25 22:06 PST.)

## What chronos writes

| Table | Door | What it holds |
| --- | --- | --- |
| `chain_observations` | `chain_observation_write` | Chain, pool, token, price USD, liquidity USD, block, observed time |
| `chain_candidates` | `chain_candidate_write` | Chain, pool, token, score, reason, state (`seen`, `scored`, `proposed`, `dropped`), first seen time |
| `chain_positions` | `chain_position_write` | A position it really holds; `verified` stays false until a human confirms |

(Source: `docs/CONTRACT.md`, read 2026-12-25 22:06 PST.)

Chronos never writes `chain_fills` or `chain_gas`. A fill is proved by the block, and block recovery is the only project that reads blocks. Chronos may report what it tried; it may not report what happened. (Source: `docs/CONTRACT.md`, read 2026-12-25 22:06 PST.)

## What block recovery writes

The money path is the Base `FlashLiquidator` at `0xb157626af1AFC4438222895540Fad665D97C807d`, its fills, its reverts and its gas. It writes `chain_fills` through `chain_fill_write` and the gas table through its own door. It reads `chain_candidates` for the token of each fill. (Source: `docs/CONTRACT.md`, read 2026-12-25 22:06 PST.)

## What Honeycomb writes

Honeycomb writes the shared lessons, rules and indicators, the council proposals and votes, the project instructions and its own project events. The shared ledger map in the keeper repo names the exact read and write lists per project. (Source: `docs/CONTRACT.md`; `docs/SHARED-LEDGER.md` in aave-keeper-base, read 2026-12-25 22:06 PST.)

## Honest state

The execution queue records Q-039 as open: the contract SQL is written and not applied live, and no other project calls a writer yet. Treat the contract as a written agreement with a SQL schema, not as a live path. (Source: `docs/QUEUE.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)
