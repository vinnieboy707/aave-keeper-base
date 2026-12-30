## 2026-12-30T12:01:17Z · agent: freebuff · device: freebuff-cloud · item: apply-the-11-audit-fixes-from-aave-keeper-base-m · branch: main

- did: Use live Base 0x1120...9d91, Arbitrum 0xeD36...C0Fa and chain-entry contracts from config; require operator proof on every configured chain; set minProfitBps 1 on Base and Arbitrum with 1 bps fallbacks; update spec v42, records, docs and tests. Model: Freebuff (Buffy).
- next: Finish the audit fix commits, run npm run verify and push main.
- docs: AGENTS.md, spec/keeper.spec.json, docs/CHANGELOG.md, docs/REFERENCE.md, docs/ERRORS.md, docs/KNOWN-ERRORS.md, docs/LIQUIDATION.md, docs/TERMUX.md, docs/plan/deploy-base-arbitrum-solana-2026-12-23.md
- verify: focused tests chains/startup-operator/arb-heartbeat/readiness-gates/audit-open-faults exit 0; check:contract-address, check:chains, verify:chains, check:spec, check:strict exit 0; full verify running
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
