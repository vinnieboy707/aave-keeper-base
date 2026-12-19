## 2026-12-19T16:35:58Z · agent: freebuff · device: freebuff-cloud · item: m168-audit-m161-and-m164-proof-docs-for-false-cl · branch: freebuff/20542283addc5115a412e2dc

- did: Audited the m161 proof doc (2ca491d) and the m164 preflight record (937c8d4): re-ran every cited command, hash, file hash, exit code and red proof in scratch copies; wrote docs/audit/m168-m161-m164-claim-audit-2026-12-19.md and linked it in docs/INDEX.md
- next: Have the m161 B5 sentence corrected if that proof table is cited as exact; unrelated rule-gate failure on main is docs/audit/m165-deploy-check-verify-2026-12-19.md from 9c0ca7b
- docs: docs/audit/m168-m161-m164-claim-audit-2026-12-19.md, docs/INDEX.md
- verify: m161 and m164 re-runs: focused 19/19, brain 19/19, npm test 1843/1843, verify exit 0, brain:test 72/72, brain:mutation 21/21, m164 brain:verify 85/85 and 25 rules, m164 npm test 1843/1843, m164 verify exit 0, 19/19 m161 red proofs exit 1 and restored, 12/12 m164 red proofs exit 1 and restored; check:docs exit 0; check:commands exit 0; tests/rule-gate.test.ts exit 1 only on pre-existing docs/audit/m165-deploy-check-verify-2026-12-19.md
- done: All re-runnable m161 and m164 claims pass except one m161 B5 overstatement: 6 failed and 13 passed of 19, not every sentinel refusal test; report committed and pushed; no deploy, transaction, DB write or secret read
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
