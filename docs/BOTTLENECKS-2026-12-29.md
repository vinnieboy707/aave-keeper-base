# Measured bottlenecks and what we can exploit today

Read and written 2026-12-29 PT. This page lists the competitor bottlenecks we
have measured, each with its source and PT read time, and names the one our
system can exploit today without Chenzo's key, money or signature.

No money moved, no transaction was sent and no owner command ran for this page.

## Bottleneck list

| # | Bottleneck | Measured fact | Source | PT read time | Exploitable today without Chenzo's key, money or signature? |
|---|---|---|---|---|---|
| 1 | Mainnet winner fragmentation | 6 liquidations in 25h (blocks 26,723,348-26,733,847), 6 different winners, none of them us. No one dominates. | Chenzo measured-facts brief; local liquidation scan | 2026-12-28 21:24 PT | Detection and preparation only: read-only every-block watch and pre-built calldata run today. A winning send needs a key, money and a signature. |
| 2 | Ethereum arbitrage tip war | Bitquery 12 Dec 2026: Ethereum arbitrage bots keep about 9% of gross and give about 81% to block builders. | Chenzo measured-facts brief (citing Bitquery 12 Dec 2026) | 2026-12-28 21:24 PT | Ranking only: mainnet liquidations rank ahead of tip-war arbitrage and skip that gas today. Capturing arb profit needs key, money and signature. |
| 3 | Base leader priority fee | Base leaders pay 15 gwei priority, about 76% of profit. | Chenzo measured-facts brief | 2026-12-28 21:24 PT | No. The ranking can defer it, but a send or bid needs key, money and signature. |
| 4 | Arbitrum same-chain dead ground | Arbitrum same-chain arb nets about $142/day total and median $0.00 per trade. | Chenzo measured-facts brief | 2026-12-28 21:24 PT | Ranking only: Arbitrum is skipped unless a measured gap is fresh and large, so no gas is planned on dead ground today. Sending still needs key, money and signature. |
| 5 | CEX-DEX concentration | Top 3 searchers take about 73% of CEX-DEX arbitrage. | Chenzo measured-facts brief | 2026-12-28 21:24 PT | No. Research and ranking only; competing needs key, money and signature. |
| 6 | Slow liquidation ETA | Watch covers 95 accounts, 19 hot, top debt about $3.5M at health 1.0009; ETA about 405 to 455 hours at current drift. | Chenzo measured-facts brief; refreshed hot-19 snapshot at block 26734379 (19 accounts, top debt $3,488,169.16 at health 1.000889) | 2026-12-28 21:24 PT; snapshot 2026-12-28 23:15:56 PST | Every-block watch and pre-built calldata run today read-only. Actual capture needs key, money and signature. |
| 7 | Public RPC latency | Arbitrum public RPC p95 134.3 ms is slower than the 125 ms round; local pipeline p95 0.008 ms. | [docs/FRONT-RUNNING.md](FRONT-RUNNING.md) measured 12 Dec 2026 | 2026-12-12 (measured); read 2026-12-29 | No. A faster private or paid read host needs money or decision; a send needs key, money and signature. |
| 8 | Mainnet builder landscape | 20 events, 14 unique winning txs: crossing and win in the same block 10 of 20; 7 of 20 winners paid no priority fee; Titan built 10 of 14 blocks; median gas 622,971, max 7,691,214. | [docs/BUNDLE-SEND.md](BUNDLE-SEND.md) and `data/bundle-gas-mainnet-2026-12-21.json` | 2026-12-21 11:24:47 PST (read); re-read 2026-12-29 | Private bundle planning is built and off by default; a real bundle send needs key, money and signature. |

## What our system can exploit today without Chenzo's key, money or signature

The one bottleneck our system can exploit today without Chenzo's key, money or
signature is **mainnet winner fragmentation (row 1), through the read-only half
of the race**:

- **Every-block watch on the 19 hot accounts.** `src/every-block-watch.ts` and
  `npm run watch:every-block` read fresh health at each block, retry another host
  when a block read fails and record FAILED, never zero. The keeper trigger reads
  the same 19 accounts on every head through `everyBlockUsers`.
- **Pre-built calldata and latency measurement.** `src/crossing-ready.ts` builds
  the liquidation calldata before the crossing and returns a ready record in the
  crossing block; `sameBlockReadyViolation` rejects a one-block delay. The
  pre-signed path is ready in code, but signing with a live key is not part of
  the read-only exploit.
- **Gas-saving ranking.** `src/opportunity-ranking.ts` skips Arbitrum without a
  fresh and large measured gap, and ranks mainnet liquidations ahead of tip-war
  arbitrage, so the system does not plan gas on dead ground or the 81% builder
  transfer.

This read-only pipeline runs now. There is no send, no key read and no owner
command in it. Every actual profit capture still needs Chenzo's key, money and
signature.

## Guard tests (red then green)

Each test failed with exit code 1 before the module or document existed and
passed with exit code 0 after it was added.

| Guard | Red exit | Green exit | What a regression breaks |
|---|---|---|---|
| `node --import tsx --test tests/every-block-watch.test.ts` | 1 | 0 | A skipped block, a 15-minute timer, a failed host not retried, or FAILED turned into zero. |
| `node --import tsx --test tests/crossing-ready.test.ts` | 1 | 0 | Calldata or signature rebuilt after the block, or readiness in a later block. |
| `node --import tsx --test tests/fork-crossing-delay.test.ts` | 1 | 0 | The local fork model accepting a one-block delay from crossing to ready. |
| `node --import tsx --test tests/private-submission.test.ts` | 1 | 0 | Private submission on by default, a non-zero default tip, or a missing payment silently dropping a configured tip. |
| `node --import tsx --test tests/opportunity-ranking.test.ts` | 1 | 0 | Arbitrum ranked without a fresh large gap, or mainnet tip-war arbitrage ranked ahead of a liquidation. |
| `node --import tsx --test tests/bottlenecks-doc.test.ts` | 1 | 0 | A measured bottleneck, its source/PT read time, or the named read-only exploit dropped from this page. |

The fork proof is a deterministic local fork model because Foundry (`forge`,
`anvil`) is not installed in this workspace. A live on-chain fork run remains
an outside live fact.

## Remaining items and their gates

- Live pre-signing and broadcast with the operator key: chenzo-key and
  chenzo-signature. No send was made here.
- Gas, builder payment funding and any wallet balance: chenzo-money.
- Turning `PRIVATE_SUBMISSION=true`, choosing `PRIVATE_SUBMISSION_MODE=bundle`
  and setting `BUILDER_TIP_SHARE_BPS` above 0: chenzo-decision.
- Changing Base `minProfitBps=1`: chenzo-decision, and it was not changed here.
- A live Anvil/forge fork run and a live block-crossing send: outside live fact
  reach in this workspace (no forge/anvil installed; no live send allowed).
- Exact Etherscan full match for the old Arbitrum RouteExecutor: outside live
  fact reach; the original 2.9.30 build input and remappings are not in the
  repo or archive. The old mainnet and Base contracts matched exactly earlier;
  no old contract was changed or redeployed.
