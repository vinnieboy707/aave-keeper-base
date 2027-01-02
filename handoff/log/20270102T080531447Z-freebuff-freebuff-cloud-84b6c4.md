## 2027-01-02T08:05:31Z · agent: freebuff · device: freebuff-cloud · item: backfill-cursor-resume-and-failed-status · branch: freebuff/36af70ae62a2d22cad8bde5c

- did: scripts/backfill-liquidations.ts reads keeper.liquidation_backfill_cursor, resumes at to_block+1, writes running progress after each chunk (drops inserted before the cursor moves), marks complete at the end, and marks failed at the last scanned block when a chain scan aborts. Indicators now build from all stored liquidated drops for the chain. Added src/backfill-cursor.ts and 9 tests.
- next: Apply db/liquidation_oracle_v1.sql in Supabase; run backfill on host
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
