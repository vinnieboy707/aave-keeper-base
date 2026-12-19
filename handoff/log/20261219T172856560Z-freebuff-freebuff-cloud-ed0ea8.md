## 2026-12-19T17:28:56Z · agent: freebuff · device: freebuff-cloud · item: m176-verify-swap-fee-sheet-by-second-method · branch: main

- did: Verified the swap-fee numbers in docs/profit/swap-fee-2026-12-19.md at d4aece0 by a second method: direct pool-state V3 simulation on eth.drpc.org and blastapi, cross-checked with Quoter V1, for the two nearest accounts at block 26665624; wrote docs/audit/m176-swap-fee-verify-2026-12-19.md
- next: none; Chenzo can use the proof to confirm both nearest-account swap fees round to the doc values
- docs: docs/audit/m176-swap-fee-verify-2026-12-19.md
- verify: check:docs exit 0; check:strict exit 0; check:layout exit 0; check:constants exit 0; drpc and blastapi raw match; Quoter V1 8/8 raw match
- done: docs/audit/m176-swap-fee-verify-2026-12-19.md records: block 26665624 hash 0xfe71f2c5..., hosts eth.drpc.org and eth-mainnet.public.blastapi.io read 2026-12-19 09:24:53 PST, pool 0x109830a1... direct slot0/liquidity/tickbitmap/ticks simulation (not QuoterV2), Quoter V1 cross-check exact; 0x1964... fee 1.046047 bps / $94.13924061641158 vs doc 1.0460 bps / $94.14 (gaps +0.000047 bps / -$0.000759); 0x08fc... fee 1.101092 bps / $160.35615243047468 vs doc 1.1011 bps / $160.36 (gaps -0.000008 bps / -$0.003848); both MATCH at printed precision; no secret read, no send, no DB write
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
