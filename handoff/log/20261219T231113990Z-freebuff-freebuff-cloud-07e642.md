## 2026-12-19T23:11:13Z · agent: freebuff · device: freebuff-cloud · item: m200-second-method-verify-profit-baseline-snapsh · branch: main

- did: Second-method verified docs/profit/baseline-snapshot-2026-12-19.md at block 26,667,356 from cloudflare-eth and the Tenderly gateway with direct pool state and Quoter V1 instead of QuoterV2; all four tied largest accounts net $90,418.696017 (gap -$0.003983) and gap $90,418.575673 (gap -$0.004327) MATCH, smallest account 0xb9ab... net $5,453.598157 (gap -$0.001843) and gap $5,453.477812 (gap -$0.002188) MATCH; floor $0.120344, prices, bonuses, allowlist and Vault capacity confirmed; wrote docs/audit/m200-baseline-verify-2026-12-19.md and added the INDEX row
- next: none
- docs: docs/audit/m200-baseline-verify-2026-12-19.md, docs/INDEX.md
- verify: check:index, check:docs, check:strict, doc-constants tests and wrapup ALL CHECKS PASS
- done: docs/audit/m200-baseline-verify-2026-12-19.md records all MATCH verdicts at block 26,667,356 from cloudflare-eth and Tenderly gateway on two hosts with 0 pinned mismatches: largest 4 accounts net $90,418.696017 gap -$0.003983 and gap $90,418.575673 gap -$0.004327, smallest 0xb9ab net $5,453.598157 gap -$0.001843 and gap $5,453.477812 gap -$0.002188; n=1 block, 2 hosts, 5 accounts, 2 quote cases
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
