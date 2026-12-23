## 2026-12-23T18:07:15Z · agent: freebuff · device: freebuff-cloud · item: m321-remove-profit-floor-above-zero-and-keep-fro · branch: freebuff/e28858df085837b27b42784e

- did: Removed the engine profit floor above zero in src/profit-floor.ts and src/policy.ts (minProfitOverGasUsd must be 0), kept every cap, gas, allowance and safety gate, and excluded frozen/inactive collateral from ranking in src/market.ts collateralSides; added red/green guards for both, docs with Chenzo quote and reason, 262 proofs.
- next: None; m321 complete and pushed
- docs: AGENTS.md, docs/POLICY.md, docs/CHANGELOG.md, CHANGELOG.md, docs/TEST-RED-PROOFS.md, docs/INDEX.md, docs/PROOF-REGISTER.*, docs/policies/REGISTER.md, docs/skills/rule-tests.json, criticality.json, data/stats.json
- verify: npm run lint → exit 0; npm test → exit 0 (2521 pass, 0 fail, 2026-12-23 09:59:03-10:01:35 PST); npm run verify → exit 0; npm run check:stats → exit 0; red/green proofs: floor exit 1 at 09:54:30 PST / exit 0 at 09:54:32 PST, frozen exit 1 at 09:54:31 PST / exit 0 at 09:54:32 PST
- done: m321 done: floor zero line in src/profit-floor.ts profitFloorVerdict, loadPolicy refuses positive margin, frozen reserves filtered in src/market.ts collateralSides; 2521 tests pass, 262 guard proofs, verify exit 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
