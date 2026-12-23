## 2026-12-23T12:03:19Z · agent: freebuff · device: freebuff-cloud · item: measure-cbbtc-weth-1-pool-round-trip-at-a-fresh- · branch: freebuff/e28858df085837b27b42784e

- did: Recorded the fresh cbBTC/WETH 1% round-trip read, FAILED quote and fee-only gap in docs, data and provenance; removed the raw pool address from EYES.md to satisfy spec-check
- next: Run npm test and npm run verify to exit 0 and report the net
- docs: data/ethereum-venue-fees-2026-12-21.json, data/address-provenance.json, docs/audit/floor-and-fee-fixes-2026-12-21.md, docs/EYES.md, AGENTS.md, CHANGELOG.md
- verify: lint exit 0; check:docs exit 0; check:stats 5 rules 0 failed; spec-check exit 0; eyes+script-failure-gate tests 53 pass
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
