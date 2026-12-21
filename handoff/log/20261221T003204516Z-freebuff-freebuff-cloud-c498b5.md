## 2026-12-21T00:32:04Z · agent: freebuff · device: freebuff-cloud · item: read-only-aave-targets-below-1-00-and-partly-liq · branch: freebuff/e28858df085837b27b42784e

- did: Added the read-only targets-below-1 cut: 1,256 accounts strictly below 1.00 split into 1,185 never liquidated and 71 liquidated before with largest collateral/debt assets from one pinned Multicall3 pass, 164 partly liquidated survivors <=1.05, and 2,429 never-liquidated <=1.05 not on the watchlist; added the INDEX row.
- next: Review docs/audit/targets-below-1-2026-12-20.md; do not change the watchlist from this read-only cut.
- docs: docs/audit/targets-below-1-2026-12-20.md; docs/INDEX.md
- verify: npm run check:docs -> exit 0; npm run check:index -> exit 0; npm run typecheck -> exit 0
- done: Block 26674736; 86,664/86,664 position calls succeeded; 2,640/2,640 liquidation queries succeeded; zero failures; three tables and INDEX row added.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
