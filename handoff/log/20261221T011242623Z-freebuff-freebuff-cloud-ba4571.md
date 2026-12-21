## 2026-12-21T01:12:42Z · agent: freebuff · device: freebuff-cloud · item: read-only-crossing-eta-calculation-for-near-line · branch: freebuff/e28858df085837b27b42784e

- did: Added the read-only crossing ETA calculation joining all 2593 near accounts at exact 18-decimal bigint health across blocks 26674736 and 26675253, wrote data/discovery/crossing-eta-2026-12-20.json and docs/audit/crossing-eta-2026-12-20.md with INDEX row, and added four red mutation proofs plus green tests
- next: Review docs/audit/crossing-eta-2026-12-20.md and decide the next read window; do not treat linear ETA as a send signal
- docs: docs/audit/crossing-eta-2026-12-20.md; docs/INDEX.md; docs/RUNBOOK.md
- verify: typecheck exit 0; check:docs exit 0; check:index exit 0; tests/crossing-eta.test.ts 6/6 green exit 0; four fault mutations red exit 1
- done: read-only crossing ETA JSON and doc written; 2593 joined, 833 falling, 1760 not falling, 779 low confidence
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
