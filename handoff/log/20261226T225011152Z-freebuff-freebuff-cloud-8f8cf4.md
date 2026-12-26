## 2026-12-26T22:50:11Z · agent: freebuff · device: freebuff-cloud · item: activate-unlisted-rate-budget-hosts-with-named-t · branch: freebuff/cd9fd79c715c9f699b43b82a

- did: Added OPERATOR_BUDGET and NOT_CALLED rate-budget tiers; resolved all 32 FAILED rows (29 OPERATOR_BUDGET, 2 NOT_CALLED explorer link rows, Telegram OK with documented 30 msg/s limit). Updated controller validation/snapshot, radar refusal message, CLI and site telemetry, docs and vocabulary canon.
- next: Replace an operator budget with the real vendor number when a vendor publishes one; keyed providers still need Chenzo keys
- docs: docs/RATE-BUDGET.md, docs/CHANGELOG.md, docs/canon/vocabulary-2026-12-23.md
- verify: tsc exit 0; check:rate-budget exit 0 (0 errors, 246182 safe calls/hour, radar sent 12 skipped 0); live radar exit 0 with 13 requests, 0 rate limits, 0 failed probes; 46 targeted tests pass; check:docs/constants/spec/index/stats/definitions/workflows/known-errors/vocabulary exit 0
- done: config/rate-budget.json has 0 FAILED rows (55 hosts: 24 OK, 29 OPERATOR_BUDGET, 2 NOT_CALLED); data/radar/snapshot-2026-12-26.json shows failed 0 and 7 probed chains RPC OK
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
