## 2026-12-22T07:12:39Z · agent: freebuff · device: freebuff-cloud · item: m265-every-address-provenance-with-chain-reads-f · branch: freebuff/e28858df085837b27b42784e

- did: Added data/address-provenance.json with real eth_getCode chain reads at named blocks for all 31,742 addresses in 133 files (31,618 chain 1, 77 Base, 47 Arbitrum One; 15 known_non_wallet marks), the full per-file address list docs/audit/m265-address-list-2026-12-22.md, a fourth provenance rule in scripts/check-stats.mjs, red/green fixture tests in tests/check-stats.test.ts (unit declared 2272 -> 2274), and updated RUNBOOK, INDEX, CHANGELOG, criticality, contract-address allowlist.
- next: none
- docs: docs/audit/m265-address-list-2026-12-22.md, docs/RUNBOOK.md, docs/INDEX.md, docs/CHANGELOG.md, docs/CRITICALITY.md, README.md
- verify: node --import tsx --test tests/check-stats.test.ts -> 13 pass; npm run check:stats -> exit 0 (4 rules); npm run verify -> exit 0
- done: 31,742 addresses have a chain read (1 before m265); fixture fake address proof exit 1 then removed exit 0; npm run verify exit 0; full commit hash reported after commit
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
