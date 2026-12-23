## 2026-12-23T16:52:20Z · agent: freebuff · device: freebuff-cloud · item: m299-rank-collaterals-and-targets-by-live-aave-l · branch: freebuff/e28858df085837b27b42784e

- did: Ranked collaterals and keeper targets by live Aave liquidation bonus that clears swap cost and gas (rankByBonus in src/market.ts, actOn in src/keeper.ts), and charged price impact above the safe depth share in src/sizing.ts so a thin pool with a big bonus cannot win; added 3 tests with red/green proof, docs, changelog, criticality, stats 2521 and maps.
- next: None; m299 complete and pushed
- docs: docs/POLICY.md, docs/TEST-RED-PROOFS.md, docs/INDEX.md, docs/CHANGELOG.md, docs/CRITICALITY.md, docs/NAMES.md, docs/MAP.md, CHANGELOG.md
- verify: focused 3 tests red 1 each at 08:34:30 PST and green 0 each at 08:34:32 PST; npm run check:spec 0; npm run lint 0; npm run check:stats 0; npm test 0 (2521 pass 0 fail, 08:39:21-08:41:32 PST); npm run verify 0 (08:47:48-08:52:xx PST)
- done: Red exit 1 each: higher-bonus collateral (AssertionError: highest bonus that clears costs must win over a higher net), thin pool (AssertionError: thin pool whose price impact eats the bonus must not win), rankByBonus target order (AssertionError: market.ts must export rankByBonus). Green exit 0 each. lint 0, check:stats 0, npm test 0 2521 pass 0 fail 08:39:21-08:41:32 PST, verify 0.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
