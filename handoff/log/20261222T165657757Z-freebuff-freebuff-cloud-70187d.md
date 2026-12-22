## 2026-12-22T16:56:57Z · agent: freebuff · device: freebuff-cloud · item: m301-no-silent-failures-in-scripts · branch: freebuff/e28858df085837b27b42784e

- did: Fixed three read-only scanners that printed FAILED and exited 0: arbitrage-scan.ts now sets exit 1 on a failed route, L1 fee fallback or failed replay pass; liquidation-scout.mjs and competition.mjs set exit 1 when any failure was recorded; added a source guard test.
- next: Update CHANGELOG and docs, run npm test and npm run verify, then push.
- verify: node --import tsx --test tests/script-failure-gate.test.ts -> 42 pass, 0 fail
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
