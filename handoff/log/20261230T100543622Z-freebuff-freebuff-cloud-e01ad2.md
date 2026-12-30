## 2026-12-30T10:05:43Z · agent: freebuff · device: freebuff-cloud · item: fix-websocket-rpc-host-mapping-in-the-shared-rat · branch: freebuff/e28858df085837b27b42784e

- did: RateBudgetController.hostIdFor() now parses any URL scheme so websocket RPC URLs (wss://eth.drpc.org/) map to the same host row as http; added the websocket regression test, docs note, changelog and stats 3,325 tests in 297 files.
- next: Push to main and run the full gate; then Chenzo restarts the phone keeper with WS_RPC_URL=wss://eth.drpc.org and confirms startup clears the rate-table error.
- docs: docs/RATE-BUDGET.md, CHANGELOG.md, docs/CHANGELOG.md
- verify: targeted tests/rate-budget.test.ts 15 pass exit 0; typecheck exit 0; lint exit 0; check:stats exit 0; check:criticality exit 0; check:layout exit 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
