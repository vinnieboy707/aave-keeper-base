## 2026-12-21T00:35:29Z · agent: freebuff · device: freebuff-cloud · item: none · branch: freebuff/18cde1a2ec9ac65ebfddb70c

- did: Landed the official dRPC general docs ingest at docs/drpc-2026-12-20.md and its INDEX row: 57 of 57 pages, rate limits, plans and prices, endpoint auth, the three NOT STATED items, and the gap that code budgets RPS but does not count the 50M CU per 30 days.
- next: Decide whether to add a Compute Unit counter and 30-day budget for free dRPC endpoints; keep readers under 25 RPS with headroom.
- docs: docs/drpc-2026-12-20.md, docs/INDEX.md
- verify: npm run check:docs -> 0; npm run check:index -> 0; npm run typecheck -> 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
