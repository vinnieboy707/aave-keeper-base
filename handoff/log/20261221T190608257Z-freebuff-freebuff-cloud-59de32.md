## 2026-12-21T19:06:08Z · agent: freebuff · device: freebuff-cloud · item: m245-audit-profit-floors-and-fee-numbers-against · branch: freebuff/e28858df085837b27b42784e

- did: Wrote docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md and added its docs/INDEX.md row. Listed every profit floor, 1inch fee, flash loan fee, swap venue fee, slippage value and gas estimate/floor with code line, cited source, live read date, and exact fix for 6 mismatches, 11 UNTRACED rows and 4 FAILED sources.
- next: none
- docs: docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md; docs/INDEX.md
- verify: npm run check:docs -> exit 0; npm run check:index -> exit 0; npm run check:criticality -> exit 0
- done: Audit doc and INDEX row committed at 2026-12-21; check:docs, check:index and check:criticality all exit 0.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
