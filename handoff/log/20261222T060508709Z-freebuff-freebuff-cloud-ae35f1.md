## 2026-12-22T06:05:08Z · agent: freebuff · device: freebuff-cloud · item: prove-relay-token-split-and-remove-missing-keepe · branch: freebuff/5a81bbb1ee2aebaff7c0a30b

- did: Align relay token checks with live Worker version dd2004f1: keeper webhook reads KEEPER_TOKEN, core and /errors read RELAY_TOKEN; remove missing keeper token name from code, cloud-brain lists, docs and tests; add split and scan tests plus doc line with source and read time.
- next: Chenzo reviews; no deploy and no secret change needed.
- docs: docs/CLOUDFLARE.md, docs/ERROR-LADDERS.md, docs/WEBHOOKS.md, docs/KEYS.md, docs/CHANGELOG.md, docs/NAMES.md
- verify: npm run verify -> exit 0; npm run test:relay -> 16 pass exit 0; node --import tsx --test tests/cloudflare-env-names.test.ts tests/errors-route.test.ts -> exit 0; red: keeper-webhook RELAY_TOKEN exit 1, errors-route KEEPER_TOKEN exit 1, doc missing name exit 1
- done: verify exit 0; split tests green; grep for missing name returns nothing
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
