## 2027-01-02T08:27:37Z · agent: freebuff · device: freebuff-cloud · item: harden-backfill-rpc-reads · branch: freebuff/36af70ae62a2d22cad8bde5c

- did: Backfill resumes from keeper.liquidation_backfill_cursor and hardens RPC reads: src/backfill-rpc.ts adds host fallback with retries and log-range splitting (min 10 blocks); backfill uses all callHosts for head, logs and block time. Cleared stale repo gates from the oracle work (criticality, env canon, rate-budget bypass, spec docAddresses, vocabulary terms, proof/known-error rows, service lists, watchlist counts, priority accounts) and synced generated docs.
- next: Apply db/liquidation_oracle_v1.sql in Supabase and run backfill on host
- verify: npm run typecheck -> exit 0; npm test -> 3442 pass, 0 fail, exit 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
