## Cells and tiers

A cell is one unit of work with a name. A cell sits in exactly one of four tiers or is parked. (Source: `vinnieboy707/honeycomb` `docs/COUNCIL.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

| Tier | Name | Job | Signs? |
| --- | --- | --- | --- |
| A | Research | Documents in, rules out | No |
| B | Chain | Hunt, simulate, execute, enforce docs, log. One set per chain | Only the executor asks |
| C | Shared | Logs, vault, keys registry, gateway, registry, maths, deploy | No |
| D | Governance | Votes, maintenance, audit, compliance, chaos | No |

A parked cell keeps its row and history, does no work and does not vote. (Source: `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

## The house rules

1. No mock data and no invented numbers.
2. No live money movement in this repo.
3. No code in this repo signs or sends a transaction.
4. Do not touch the live Base contract.
5. Do not touch the running keeper in aave-keeper-base.
6. Standard library only.
7. A change needs 75% of the bots.

(Source: `docs/COUNCIL.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## Voting

| Decision | Votes needed |
| --- | --- |
| A code change | 75% of all voting cells: `ceil(0.75 * n)` yes |
| A trade | More than half: `n // 2 + 1` yes |
| A veto | One veto from a governance cell or the owner blocks it |

`honeycomb/council.py` holds the rules; `supabase/sql/council_vote.sql` holds the same rules for writers. One vote per cell per proposal. The result is recomputed from vote rows. (Source: `docs/COUNCIL.md`, `honeycomb/council.py`, read 2026-12-25 22:06 PST.)

## CELL VP

VP has four jobs and no more: `decide`, `executive`, `report`, `escalate`. Every decision, allowed or refused, writes one `cell_log` row with its reasons. (Source: `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

VP may never decide alone:

- A mainnet action (`needs_vote`).
- A contract change (`needs_letter`).
- A cap raise or a floor cut (`needs_letter`).
- A secret value write (`needs_letter`).

VP holds no key, no signer and no contract handle. It asks the executor. (Source: `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

## The cells today

The registry seeds 21 cells. The MCP server README states 12 are operational and 9 are declared, and several cells are honestly marked `declared` because they need a funded RPC, a signing key, an audited contract or a model key. (Source: `honeycomb-mcp-server` `README.md`, `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

The council spec also lists 37 rows (and later work adds VP, Supabase, GitHub and Watch). `config/council.json` is the machine-readable twin. Read the count from the file, not from a prose memory. (Source: `docs/COUNCIL.md`, `config/council.json`, read 2026-12-25 22:06 PST.)

## Known limit on `may_execute`

The head repo's `READINESS.md` (2026-12-19) found that `Council.may_execute` trusted the stored `state` field: a forged `state=passed` with zero votes was allowed. It also found `state` was outside the hash chain. That item is open as R-COR-4 in that file; do not treat the vote gate as complete until it is fixed and tested. (Source: `READINESS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)
