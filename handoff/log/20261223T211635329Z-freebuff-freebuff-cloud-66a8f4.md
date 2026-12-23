## 2026-12-23T21:16:35Z · agent: freebuff · device: freebuff-cloud · item: m328-doc-and-test-sweep-after-floor-removal · branch: freebuff/e28858df085837b27b42784e

- did: Swept docs/comments/plans/tests for remaining local floor above zero in replay/engine path; fixed stale references; kept on-chain minProfitBps separate; added tests/m328-doc-sweep.test.ts guard; updated criticality/stats/spec/changelog
- next: None; m328 complete
- docs: docs/POLICY.md docs/COMPETITION.md docs/REFERENCE.md docs/PROFIT-AUDIT-REAL.md docs/CRITICALITY.md docs/NAMES.md docs/CHANGELOG.md
- verify: npm run verify -> exit 0; npm test -> 2537 pass 0 fail; npm run check:docs -> exit 0; npm run check:stats -> exit 0
- done: verify exit 0, npm test 2537 pass
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
