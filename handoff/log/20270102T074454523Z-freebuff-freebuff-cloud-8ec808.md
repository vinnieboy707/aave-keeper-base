## 2027-01-02T07:44:54Z · agent: freebuff · device: freebuff-cloud · item: liquidation-indicators-and-historical-backfill · branch: freebuff/36af70ae62a2d22cad8bde5c

- did: Added src/liquidation-indicators.ts with per-chain indicators and indicator-driven rule feedback; scripts/backfill-liquidations.ts for historical LiquidationCall backfill, scoring and indicator storage; extended scripts/liquidation-oracle.ts to store and report chain_indicators and feed indicators into the rule; added keeper.liquidation_indicators and keeper.liquidation_backfill_cursor tables and drop asset columns; 8 new tests; updated stats/criticality/docs.
- next: Apply updated db/liquidation_oracle_v1.sql in Supabase; run backfill on host
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
