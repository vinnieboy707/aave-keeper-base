## 2026-12-22T14:20:36Z · agent: freebuff · device: freebuff-cloud · item: m288-eyes-size-sweep-best-pairs-per-chain · branch: freebuff/e28858df085837b27b42784e

- did: Closed m288: live read-only size sweep recorded in docs/EYES-SIZE-SWEEP-2026-12-22.md and failed-quote test added.
- next: None; m288 complete. Chenzo re-runs when a deeper venue or different block is wanted.
- docs: docs/EYES-SIZE-SWEEP-2026-12-22.md, docs/INDEX.md, CHANGELOG.md
- verify: npm run lint exit 0; npm run check:stats exit 0; npm test exit 0 (2359 pass, 0 fail, 0 skipped); red exit 1 then green exit 0 for failed-quote test at 2026-12-22 06:13 AM PST
- done: m288 proof: blocks 26686435 (Ethereum mainnet, ethereum-rpc.publicnode.com, gas 0.432620787 gwei) and 535687040 (Arbitrum, arbitrum-one-rpc.publicnode.com, gas 0.020196 gwei) read 2026-12-22 06:08 AM PST; 60 rows OK, 0 FAILED, 0 CLEARS; best size $100 both chains (mainnet cbETH/WETH net -0.86421467 USD floor 0.15358183 distance -1.01779650; Arbitrum WETH/USDC net -0.51513318 USD floor 0.01666679 distance -0.53179997); slippage allowance dominates cost lines (mainnet $0.30 54.2%, Arbitrum $0.30 72.0%), gas $0.1436 mainnet, venue fees $0.0597/$0.0600; failed-quote test red exit 1 green exit 0; npm run lint exit 0; npm test exit 0 (2359 pass); docs/EYES-SIZE-SWEEP-2026-12-22.md.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
