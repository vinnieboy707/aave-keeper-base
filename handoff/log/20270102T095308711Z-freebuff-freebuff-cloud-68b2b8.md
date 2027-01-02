## 2027-01-02T09:53:08Z · agent: freebuff · device: freebuff-cloud · item: loose-profit-rule-take-any-net-above-zero · branch: freebuff/9cd91e435c29f834163e7f96

- did: Loose-profit rule (Chenzo 2027-01-02): policy.json minBonusBps 0, loadPolicy refuses positive minBonusBps, evaluate no longer refuses on bonus, sizeTrade takes a size below the measured ticket when net is above zero; readiness row 5 passes only at 0; docs and registers updated.
- next: None for repo work; Arbitrum keeper live and operator funded; remaining: phone alert channel, phone keeper start on Arbitrum, a borrower below HF 1.00, Base operator short 0.000052843336145266 ETH.
- docs: docs/POLICY.md, docs/READINESS.md, docs/CONTROLS.md, docs/PROOF-REGISTER.md, docs/NAMES.md, docs/COMPETITION.md, docs/SYSTEM-MAP.md, docs/REFERENCE.md, docs/CHANGELOG.md
- verify: npx tsx --test tests/profit-floor.test.ts tests/policy.test.ts tests/sizing.test.ts tests/m341-decisions.test.ts tests/readiness-checks.test.ts -> 47 pass 0 fail after red proof (5 fail at minBonusBps 300); typecheck, check:stats, check:docs, check:proof-register, check:controls, check:criticality, check:constants, check:config, check:spec, check:commands exit 0
- done: red: minBonusBps 300 fails 5 tests; green: minBonusBps 0 passes 47; Arbitrum preflight 39/40 (only cloud alert channel)
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
