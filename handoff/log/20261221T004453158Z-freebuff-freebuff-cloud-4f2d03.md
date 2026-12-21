## 2026-12-21T00:44:53Z · agent: freebuff · device: freebuff-cloud · item: build-watch-near-crossing-watch-for-near-line-aa · branch: freebuff/e28858df085837b27b42784e

- did: Added the near-line set of 2,593 unique accounts from Tables 2 and 3, the read-only watch:near script with 400-call direct Multicall3 batches and at most 2 requests in flight, host switch and backoff on limits, FAILED read handling, state/watch-near/last.json output, the short WATCH-NEAR doc, RUNBOOK script name, INDEX row and 7 tests with four red mutation proofs.
- next: Run npm run watch:near on a schedule or before a liquidation pass and review state/watch-near/last.json; keep the existing watchlist unchanged.
- docs: docs/WATCH-NEAR.md; docs/INDEX.md; docs/RUNBOOK.md
- verify: npm run check:docs -> exit 0; npm run check:index -> exit 0; npm run typecheck -> exit 0; node --import tsx --test tests/watch-near.test.ts -> 7/7 pass exit 0; four mutation proofs exit 1 then restored green; live run -> block 26675253, 2593 read, 0 failed, 0 alerts
- done: data/liquidation-scout/watch-near.json has 164 Table 2 + 2,429 Table 3 = 2,593 unique accounts; live watch:near wrote state/watch-near/last.json at block 26675253 with 2,593 read, 0 failed, 0 alerts; tests pass and four red proofs fail when failed read is zero, threshold drifts, an account is lost, or a duplicate enters.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
