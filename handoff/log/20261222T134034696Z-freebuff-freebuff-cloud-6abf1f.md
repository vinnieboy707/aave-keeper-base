## 2026-12-22T13:40:34Z · agent: freebuff · device: freebuff-cloud · item: m281-guard-unguarded-doc-page-and-test-reference · branch: freebuff/e28858df085837b27b42784e

- did: Fixed dead onboarding links, a missing audit-doc reference in a test comment, and seven m167 faults in the maker-sky research doc (wording and 12 true debt values); added four guards in tests/doc-constants.test.ts and updated stats unit declared 2309 to 2313
- next: Record the fault list and red/green proof in docs/audit/UNGUARDED-FAULTS-2026-12-22.md and changelogs
- docs: docs/onboarding.html docs/research/maker-sky-liquidations-2026-12-19.md tests/doc-constants.test.ts tests/phone-steps-fixes.test.ts data/stats.json
- verify: focused doc-constants 31 pass exit 0; 9 red exit 1 then green exit 0; npm run lint 0; npm test 0 (2355 pass); npm run verify 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
