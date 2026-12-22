## 2026-12-22T13:36:56Z · agent: freebuff · device: freebuff-cloud · item: m284-fix-single-venue-skipped-and-retry-revertin · branch: freebuff/e28858df085837b27b42784e

- did: single-venue rows are SKIPPED with reason needs two venues, never FAILED or zero, exit 0 when no FAILED; failed EVM quotes retry once on a second recorded host at the same block; twice-failed rows are FAILED with revert detail and both hosts; added 2 tests; live mainnet rerun ok 6 skipped 6 failed 2 best net -4.32805359 at block 26686272
- next: commit synced maps, stats and strictness then run full test
- docs: docs/EYES.md, CHANGELOG.md
- verify: focused eyes+arbitrage tests 20 pass exit 0; both new tests red exit 1 then green exit 0; lint exit 0; stats exit 0; integrity exit 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
