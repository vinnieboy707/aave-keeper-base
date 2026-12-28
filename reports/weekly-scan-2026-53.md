# Weekly scan — ISO week 2026-53 (2026-12-28 to 2027-01-03)

- Run date: 2026-12-28, America/Los_Angeles (PST, UTC-8)
- Branch: `freebuff/e28858df085837b27b42784e`; rebased onto `origin/main` at `5879647b` before the run
- Generated: 2026-12-28 01:34 PST
- Overall result: **FAIL**
- Read-only: no transaction was signed or sent, no money moved, no key value was printed, and no secret was written to this report.

## 1. Section results

| Section | Result | One-line result |
| --- | --- | --- |
| `npm run weekly:scan` | FAIL | Missing 15 daily reports for week 2026-week-52; the three live market rows passed. |
| Ethereum mainnet full-history Borrow-log rescan | PASS | 209/209 chunks, 100.0000%, 966,438 Borrow logs, 92,180 unique borrowers. |
| Ethereum mainnet full-history LiquidationCall and health sweep | PASS | 91,750 addresses read, 1,247 below 1.00, 35,313 LiquidationCall events, 0 failed chunks. |
| Base full-history liquidation rescan | FAILED | No Base full-history runner exists in the repo; the 30-day `scout:base` run passed. |
| Arbitrum full-history liquidation rescan | FAILED | No Arbitrum full-history runner exists; `scout:arbitrum` failed on 4,726 archive reads and a null `nearest` crash. |
| Universe refresh | PASS | Base block 76,294,906: 14 providers, 10 assets, 35 offers. |
| Feed refresh | FAILED (refusal) | `feed -- --once` exited 1: no pool in `state/pool-board.json` diverges by 10 bps or more. |
| Pools refresh | PASS with FAILED windows | Exit 0; 22 failed log windows and 7 failed balance reads were recorded, never shown as zero. |
| Paths refresh | PASS | Exit 0; 2,506 cycles priced, 0 confirmed profitable, 5 pool read failures recorded. |
| Live lender fee re-read | PASS | 18 providers checked on 3 chains; 248 pair-directions; 1,614 eligible lender rows, 2,850 rejected. |
| Kamino program address check | PASS | Live Solana `getAccountInfo`: executable true, BPFLoaderUpgrade owner. |
| `competition:mainnet` | PASS | 20 events, 13 winners, 14/20 won in the crossing block, median gap 0 blocks. |
| `check:agent-rules` | PASS | 5 rule files, 3 money folders, shared hashes printed. |
| `check:rule-tests` | PASS | 6 rules, 6 with a test, 0 without. |
| `check:docs` | PASS | 135 documents agree. |
| `check:spec` | PASS | ABI 141 entries, 18 providers, changelog at spec-version 41. |
| `check:workflows` | PASS | 3 workflow files, built-in rules only. |
| `integrity` | PASS | 0 contradictions, 0 dead exports, 0 drift, 0 untested; live catalog not run (Supabase keys absent). |
| Provenance of the week's numbers | PASS (final) | `check:stats` final: 31,956 addresses in 183 files keep a chain read; an earlier run failed on 5,374 new scout addresses and was cleaned. |
| Local backup and read-back | PASS | 21 files copied; restore drill restored 21 of 21 into a scratch folder. |
| Google Drive backup | FAILED | Not uploaded: 5 Drive accounts are connected and no account was named; no Drive read-back exists. |
| API/RPC quota and subscription cost review | PASS | 55 hosts, 26 jobs, 0 errors; only Etherscan V2 has a paid-plan decision; no other paid tier bought. |
| Weekly summary | FAIL | 0 attempts, 0 wins, 0 losses, net $0; no market gap clears the 40 bps round trip; daily reports incomplete. |

## 2. `npm run weekly:scan`

Source: live `npm run weekly:scan` (`tsx scripts/daily-ops.ts weekly-scan`) at 2026-12-28 01:06 PST. The command wrote its own ignored report `reports/weekly-scan-2026-12-28.md` and reported the Monday-to-Sunday week that just ended (`2026-week-52`).

| Check | Result | Number and source | California read time |
| --- | --- | --- | --- |
| profit ledger | PASS | No `state/profit-track.jsonl` or `state/attempts.jsonl`; 0 rows | 2026-12-28 01:06 PST |
| weekly reports | FAIL | Missing 15 daily reports for `2026-week-52`: 2026-12-21, 2026-12-22, 2026-12-23, 2026-12-24, 2026-12-25 (three report kinds each) | 2026-12-28 01:06 PST |
| scan ethereum | PASS | Block 26727818, gas 73,516,132 wei, flash fee 5 bps, WETH $1,534.08 | 2026-12-28 01:06 PST |
| scan base | PASS | Block 76291991, gas 6,000,000 wei, flash fee 5 bps, WETH $1,531.97 | 2026-12-28 01:06 PST |
| scan arbitrum | PASS | Block 537396094, gas 20,000,000 wei, flash fee 5 bps, WETH $1,532.32 | 2026-12-28 01:06 PST |

Weekly-scan detail (all from the same `npm run weekly:scan` read at 2026-12-28 01:06 PST):

- Profit source: none; attempts 0; wins 0; losses 0; net USD 0.000000; break-even: no attempts recorded yet.
- Ethereum WETH/USDC at block 26727818: 0.05% pool liquidity 1323579431859365518; 0.30% pool liquidity 5974395354974505946; spot gap 0.50 bps; round-trip fee + flash 40.00 bps; clears fees before impact: no.
- Base WETH/USDC at block 76291991: 0.05% pool liquidity 440345932839466145; 0.30% pool liquidity 12656722718713052175; spot gap 3.60 bps; round-trip fee + flash 40.00 bps; clears fees before impact: no.
- Arbitrum WETH/USDC at block 537396094: 0.05% pool liquidity 865093484609901326; 0.30% pool liquidity 110133248130272314; spot gap 11.66 bps; round-trip fee + flash 40.00 bps; clears fees before impact: no.

## 3. Full-history liquidation rescans and refresh scans

### 3.1 Ethereum mainnet full-history Borrow logs — PASS

Source: live `npm run history:scan` (`node --import tsx scripts/aave-history-scan.ts`), start 2026-12-28 01:14:04 PST, end 2026-12-28 01:27:37 PST.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Pinned head | Block 26727857, hash `0x4a37e0819905492aeeace3254674c77547d84b21cb69780999e922ba72c3c3c1` | `eth_getBlockByNumber` from history-scan output | 2026-12-28 01:13:59 PST |
| Range and coverage | Blocks 16,291,127..26,727,857; 10,436,731 blocks; 209 chunks of 50,000; 100.0000% | `npm run history:scan` | 2026-12-28 01:27:37 PST |
| Borrow logs / unique borrowers | 966,438 logs / 92,180 unique `onBehalfOf` addresses | `npm run history:scan` | 2026-12-28 01:27:37 PST |
| Hosts and retries | `etherscan-v2` 97 chunks, `tenderly-rpc` 112 chunks; 8 retried chunks, 8 failed attempts, 0 failed chunks | `npm run history:scan` | 2026-12-28 01:27:37 PST |

The 8 Etherscan failures were page-11 result-window refusals; each chunk succeeded on Tenderly. No chunk was recorded as zero.

### 3.2 Ethereum mainnet full-history LiquidationCall + health sweep — PASS

Source: live `npm run health:sweep` (`node --import tsx scripts/aave-health-sweep.ts`), start 2026-12-28 01:21:59 PST, completed 2026-12-28 01:31:39 PST.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Pinned head | Block 26727896, hash `0xaf8522915a6ea23b97386634ac979b675f4a0e2927ae10b5e4433004b07992ce`; block time 01:21:47 PST | health-sweep output / pinned head read | 2026-12-28 01:22:00 PST |
| Health sweep | 367 chunks of 250; 91,750 of 91,750 addresses read; 0 failed chunks; 0 failed address reads | health-sweep output | 2026-12-28 01:22:00–01:27:08 PST |
| Accounts below 1.00 | 1,247 accounts; total debt $40.40079040 | health-sweep manifest summary | 2026-12-28 01:31:39 PST |
| Never liquidated below 1.00 | 1,176 accounts; debt $7.53599889 | health-sweep manifest summary | 2026-12-28 01:31:39 PST |
| Liquidated before, still below 1.00 | 71 accounts; debt $32.86479151 | health-sweep manifest summary | 2026-12-28 01:31:39 PST |
| Full-history LiquidationCall | 209 chunks of 50,000 blocks, blocks 16,291,127..26,727,896; 35,313 events; 14,529 unique liquidated accounts; 0 failed chunks | health-sweep manifest summary | 2026-12-28 01:27:09–01:31:39 PST |

Health hosts: `eth.drpc.org`, `mainnet.gateway.tenderly.co`, `ethereum-rpc.publicnode.com`. Liquidation host: `etherscan-v2` (209 chunks). The live run rewrote the dated manifest `data/discovery/aave-health-sweep-2026-12-25.json` and proof page; those generated files were restored to their committed baseline after the read so the provenance gate stays on the stored baseline. The numbers above are the live run values at 2026-12-28 01:31:39 PST.

### 3.3 Ethereum mainnet liquidation scout (30-day cache extension) — PASS

Source: live `npm run scout:mainnet` (`node scripts/liquidation-scout.mjs`), 2026-12-28 01:20:32–01:21:01 PST.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Head / window | Block 26727889 (block time 01:20:23 PST); 30-day window 216,000 blocks; cached set 8,355 addresses from block 26,623,545, read 26,623,546..26,727,889 | `npm run scout:mainnet` | 2026-12-28 01:20:32 PST |
| Borrow events / borrowers | 10,937 Borrow events in this run; 9,405 unique `onBehalfOf` borrowers read | `npm run scout:mainnet` | 2026-12-28 01:21:01 PST |
| Debt rows | 7,835 with debt; under 1.00: 11; under 1.05: 126; under 1.10: 276; failed: 0 | `npm run scout:mainnet` | 2026-12-28 01:21:01 PST |
| Debt ≥ $1,000 | 6,568 accounts; under 1.00 among them: 0; nearest `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` HF 1.0009, debt $3,410,275.41; watchlist 104 accounts (debt ≥ $100,000, HF < 1.1) | `npm run scout:mainnet` | 2026-12-28 01:21:01 PST |
| Hosts / runtime | Logs: `mainnet.gateway.tenderly.co` after fallback; 28.0 s | `npm run scout:mainnet` | 2026-12-28 01:21:01 PST |

### 3.4 Base liquidation scout (30 days) — PASS; Base full-history — FAILED

Source: live `npm run scout:base` (`node scripts/liquidation-scout.mjs --chain base`), 2026-12-28 01:14:04–01:14:09 PST.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Head / window | Block 76294352 (block time 01:14:06 PST); 30 days = 1,296,000 blocks, blocks 74,998,352..76,294,352; 40,000-block chunks; 33 log requests | `npm run scout:base` | 2026-12-28 01:14:09 PST |
| Borrow logs / borrowers | 3,884 Borrow events; 1,108 unique `onBehalfOf`; 1,108 account rows read; 920 with debt; failed: 0 | `npm run scout:base` | 2026-12-28 01:14:09 PST |
| Health bands | Under 1.00: 0; under 1.05: 16 (debt $3,309,317.08); under 1.10: 41 (debt $34,633,776.59) | `npm run scout:base` | 2026-12-28 01:14:09 PST |
| Debt ≥ $1,000 | 395 accounts; under 1.00: 0; nearest `0xea5cb7958e580b2e7e89e41264502744efdac43f` HF 1.0162, debt $109,349.32; watchlist 6 | `npm run scout:base` | 2026-12-28 01:14:09 PST |
| Hosts / runtime | Logs: `base-rpc.publicnode.com`; calls: `base.drpc.org`; 3.9 s | `npm run scout:base` | 2026-12-28 01:14:09 PST |

Base full-history result: **FAILED — no full-history Base runner exists.** `scripts/aave-history-scan.ts` and `scripts/aave-health-sweep.ts` are fixed to Ethereum mainnet constants and accept no chain flag; only the 30-day scout above ran. Fix: make the two runners chain-aware from `config/scout-targets.json` and run Base from the Aave V3 Pool deployment block.

### 3.5 Arbitrum liquidation scout — FAILED; Arbitrum full-history — FAILED

Source: live `npm run scout:arbitrum` (`node scripts/liquidation-scout.mjs --chain arbitrum`), 2026-12-28 01:14:04–01:15:37 PST, exit 1.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Head / borrowers | Block 537397731 (read 01:15:34 PST); 4,726 unique `onBehalfOf` borrowers found | `npm run scout:arbitrum` | 2026-12-28 01:15:34 PST |
| Account rows read | 0 rows; 4,726 failed account reads (100%) | `data/liquidation-scout/arbitrum.json` partial file from the failed run, read before cleanup | 2026-12-28 01:15:34 PST |
| Failure reason | HTTP 403 "Archive requests require a personal token" from `https://arbitrum-one-rpc.publicnode.com/` on `getUserAccountData` eth_calls | `npm run scout:arbitrum` log | 2026-12-28 01:15:34 PST |
| Crash | `TypeError: Cannot read properties of undefined (reading 'address')` at `scripts/liquidation-scout.mjs:413` (`nearest.address`) when no row had debt ≥ $1,000 | Node stack trace | 2026-12-28 01:15:37 PST |

This run is FAILED, not zero: all 4,726 account reads failed, no rows or bands exist, and no `watchlist-arbitrum.json` value is claimed. Arbitrum full-history is also **FAILED** because no Arbitrum full-history runner exists. Fix: use `arb1.arbitrum.io` as the first Arbitrum archive `eth_call` host and guard `nearest === undefined` so the scout writes a FAILED report with the failed count and exits 1 cleanly.

### 3.6 Universe, feed, pools and paths refresh (Base)

| Scan | Result | Numbers and source | California read time |
| --- | --- | --- | --- |
| `npm run universe` | PASS | Block 76,294,906; 14 providers; 10 assets; 35 offers; 151 s. Initial invocation at 01:15:37 failed because the environment `BASE_RPC_URL` is a `wss://` URL used by an HTTP transport; rerun with `BASE_RPC_URL=https://base.drpc.org` passed. | 2026-12-28 01:18:26 PST |
| `npm run feed -- --once` | FAILED (refusal) | Exit 1: "no pool in `state/pool-board.json` diverges by 10 bps or more". No live subscription started. | 2026-12-28 01:20:41 PST |
| `npm run pools` | PASS with FAILED windows | Block 76,296,021; 9 sampled hours (6 h plus 1 h at 24 h, 48 h, 72 h); window 1,000 blocks; 18 pairs; 5 pools with depth; 22 failed windows; 5 quiet; 13 dropped; 0 with divergence; gate clears 4/5. Logged balance read failures: 7 (tenderly "Request exceeds defined limit", 4 attempts each). | 2026-12-28 01:20:32 PST |
| `npm run paths -- --max-hops 4 --notional-usd 5000` | PASS | Block 76,296,246; 84 edges; 2,506 cycles; 0 quoter rejections; 2,464 implausible; 5 pool read failures; profitable: false; best: null; 48 s. Initial attempt at 01:19:13 failed with HTTP 429 on `base.drpc.org`; rerun on `https://base.gateway.tenderly.co` passed. | 2026-12-28 01:20:24 PST |

## 4. Live lender fee re-read

Source: live `npm run scan:lenders` (`tsx scripts/lender-pair-scan.ts`), 2026-12-28 01:10:00–01:13:08 PST, exit 0. Output file: `data/lender-pair-rules-2026-12-28.json`, `generatedAtPt` 2026-12-28 01:13:08 PST.

Chain heads read by this scan:

| Chain | Head block | Host | California read time |
| --- | ---: | --- | --- |
| Ethereum mainnet (1) | 26,727,837 | `ethereum-rpc.publicnode.com` | 2026-12-28 01:10:01 PST |
| Base (8453) | 76,293,359 | `base.drpc.org` | 2026-12-28 01:10:47 PST |
| Arbitrum One (42161) | 537,397,457 | `arb1.arbitrum.io` | 2026-12-28 01:12:50 PST |

Scan totals at 2026-12-28 01:13:08 PST: Ethereum 47 pairs, 13 eligible lenders; Base 41 pairs, 8 eligible lenders; Arbitrum 36 pairs, 5 eligible lenders; 248 pair-directions, 248 combinations, 1,614 eligible lender rows, 2,850 rejected rows.

### 4.1 Requested lender fee re-read

| Lender (provider id) | Fee read | Chains and live instance evidence | Source and California read time |
| --- | --- | --- | --- |
| Morpho Blue (3) | 0 bps, `feeStatus: known` | Ethereum `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb`; Base `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb`; eligible on Ethereum and Base; no Arbitrum instance | Docs: `https://docs.morpho.org/developers/contracts/blue` ("`flashFee` is zero"), read 2026-12-25 21:01 PST; `https://docs.morpho.org/learn/concepts/flashloans/`, read 2026-12-24 05:06:44 PST; live instance/capacity rows read 2026-12-28 01:10:01 PST (ETH) and 01:10:47 PST (Base) |
| Euler V2 EVault (6) | 0 bps built-in; `hookConfig() = (0x0, 0)` | Ethereum vault `0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2`; Base vault `0xC64FD6138f980a5587412dAC75E04363046aE32E`; eligible on Ethereum and Base; no Arbitrum instance | Whitepaper/docs `https://docs.euler.finance/build/evk/interacting-with-vaults/` and Euler vault-kit whitepaper, read 2026-12-25 21:01 PST; live `hookConfig()` on Ethereum at block 26,727,837 read 2026-12-28 01:10:25 PST; on Base at block 76,293,359 read 2026-12-28 01:11:57 PST |
| Balancer V3 Vault (13) | 0 bps, `feeStatus: known` | `0xbA1333333333a1BA1108E8412f11850A5C319bA9` on Ethereum, Base and Arbitrum; eligible on Ethereum and Arbitrum; Base instance present but not eligible | Docs: `https://docs.balancer.fi/concepts/governance/protocol-fees.html` ("flash loan fees disabled"), read 2026-12-25 21:01 PST; live chain rows read 2026-12-28 01:10:01 PST (ETH), 01:10:47 PST (Base), 01:12:50 PST (Arb) |
| Uniswap V4 PoolManager (14) | 0 bps, `feeStatus: known` | Ethereum `0x000000000004444c5dc75cB358380D2e3dE08A90`; Base `0x498581fF718922c3f8e6A244956aF099B2652b2b`; eligible on Ethereum and Base; no Arbitrum instance | OpenZeppelin v4-core audit "free flash loans" and `https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting`, read 2026-12-25 21:01 PST; live chain rows read 2026-12-28 01:10:01 PST (ETH) and 01:10:47 PST (Base) |
| DODO pool (17) | Variable preview transaction fee; no fixed bps published; `feeBps: null`, `feeStatus: unknown` | Ethereum `0x3058EF90929cb8180174D74C507176ccA6835D73`; no Base/Arbitrum instance; not eligible under the pair rule because the fee is unknown | Docs: `https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan` ("preview transaction fee as the flashloan fee"), read 2026-12-25 21:01 PST; instance row read 2026-12-28 01:10:01 PST |
| Fluid / Instadapp (18) | 5 bps on route 9, `feeStatus: known` | Ethereum `0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882`; `InstaFeeBPS() = 5`; no Base/Arbitrum instance; not eligible under the live pair capacity rule | `config/chains/ethereum.json` providerEvidence id 18 (`contracts/test/LenderConformanceMainnet.fork.t.sol:156`) and `https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html`, read 2026-12-24 05:06:55 PST; live `InstaFeeBPS()` and `calculateFeeBPS(9, 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa) = 5` on `ethereum-rpc.publicnode.com` at block 26,727,837 read 2026-12-28 01:10:45 PST |
| Kamino Lend program address | Not a fee row; program address check only | Solana program `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD`; live `getAccountInfo` at slot 486,942,521: `executable: true`, owner `BPFLoaderUpgradeab1e11111111111111111111111`, space 36, lamports 33,141,440 | Live Solana JSON-RPC `https://api.mainnet.solana.com` `getAccountInfo` read 2026-12-28 01:14:20 PST; program address docs `https://docs.kamino.com/build/resources/program-addresses` and `https://raw.githubusercontent.com/Kamino-Finance/klend/master/programs/klend/src/lib.rs`, read 2026-12-25 21:01 PST. Account layout remains unverified (S02 HTTP 410); no fee or layout invented. |

All other providers and per-chain fee/capacity rows are in `data/lender-pair-rules-2026-12-28.json`, generated 2026-12-28 01:13:08 PST. No failed read was shown as zero.

## 5. `competition:mainnet`

Source: live `npm run competition:mainnet` (`node scripts/competition.mjs`), start 2026-12-28 01:08:14 PST, end 2026-12-28 01:09:55 PST, exit 0. Output page: `docs/COMPETITION-MAINNET.md` (regenerated at 01:09:55 PST).

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Window | 30 days, blocks 26,511,828..26,727,828 (216,001 blocks); 2026-11-28T06:07:59Z to 2026-12-28T09:08:11Z | `npm run competition:mainnet` / `docs/COMPETITION-MAINNET.md` | 2026-12-28 01:09:55 PST |
| Log host / requests | `https://mainnet.gateway.tenderly.co`; 578 requests; largest accepted chunk 195 blocks | same | 2026-12-28 01:09:55 PST |
| Liquidation calls / borrowers / blocks | 6,254 calls; 3,609 borrowers; 846 blocks with a liquidation | same | 2026-12-28 01:09:55 PST |
| Events in table | 20 last events; 16/20 resolved crossings; 4 gap FAILED (blocks 26696704, 26704052, 26719882, 26725411); 0 events with failed state reads | same | 2026-12-28 01:09:55 PST |
| Winners and speed | 13 different winners; 19 different winning transactions; busiest winner 4/20; 14/20 (70%) won in the crossing block; median gap 0 blocks / 0 s; worst gap 1,702 blocks | same | 2026-12-28 01:09:55 PST |
| Priority fee and gas | Median priority 0.005 gwei; highest 15.413 gwei; 8/20 paid no priority fee; median gas price 0.202 gwei; median gas used 685,291.5 | same | 2026-12-28 01:09:55 PST |
| Size | Median repaid $210.96; median bonus $10.50; total bonus all 20 $2,929.29; 8/20 dust events under $10 repaid | same | 2026-12-28 01:09:55 PST |

The 4 unresolved crossing gaps are reported as FAILED, not as zero.

## 6. Gate checks

| Check | Result | Detail and source | California read time |
| --- | --- | --- | --- |
| `npm run check:agent-rules` | PASS, exit 0 | 5 rule files, 3 money folders; shared `STRICT-MODE.md` hash `f124a0df70ef`, `CLOUD-RESOURCES.md` `2d05cb0abc85` (0 sibling repos compared) | 2026-12-28 01:07:53 PST |
| `npm run check:rule-tests` | PASS, exit 0 | 6 rules, 6 with a test, 0 without; 2 AGENTS.md policies; 9 policy tests; 29 rule tests mapped; canaries rejected | 2026-12-28 01:07:53 PST |
| `npm run check:docs` | PASS, exit 0 | 135 documents; links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree | 2026-12-28 01:32:37 PST |
| `npm run check:spec` | PASS, exit 0 | ABI matches artifact (141 entries); 66 functions and 50 errors documented; 5 deployments; 12 doc claims; 18 providers (10 on Base, 8 not); 3 recorded claims; changelog at spec-version 41 | 2026-12-28 01:07:53 PST |
| `npm run check:workflows` | PASS, exit 0 | 3 files; built-in rules only (actionlint not installed) | 2026-12-28 01:07:54 PST |
| `npm run integrity` | PASS, exit 0 | 310 modules; 1,209 functions; 6,005 calls mapped; 0 contradictions; 0 dead exports; 0 drift; 0 untested; live catalog: not run (Supabase URL and secret not both set) | 2026-12-28 01:08:05 PST |

## 7. Provenance of the week's numbers

Source: `npm run check:stats`, final run exit 0 at 2026-12-28 01:32:36 PST.

| Rule | Result | Numbers and source | California read time |
| --- | --- | --- | --- |
| Figures | PASS | 14 figures keep n, window, source and bound and match their source file | 2026-12-28 01:32:36 PST |
| Tests | PASS | Unit 3,233 tests / 290 files; brain 134/16; relay 15/1; contracts 194/16; audit 18/1; declared counts match | 2026-12-28 01:32:36 PST |
| Address records | PASS | 2 address records keep chain id, block, read time and code hash and match `src/config.ts` or `src/chains.ts` | 2026-12-28 01:32:36 PST |
| Address provenance | PASS | 31,956 addresses in 183 files keep a chain read at a named block; 18 known non-wallet marks; new addresses without a read fail | 2026-12-28 01:32:36 PST |
| Criticality | PASS | `criticality.json` declares the same unit count as `data/stats.json`: 3,233 tests, 290 files | 2026-12-28 01:32:36 PST |

An earlier `npm run check:stats` at 2026-12-28 01:20:59 PST failed with 5,374 provenance failures because the refreshed scout runs added borrower addresses in `data/liquidation-scout/arbitrum.json` (4,364 failures), `data/liquidation-scout/base.json` (830) and `data/liquidation-scout/cache-base.json` (180). Those generated scan caches/borrower files and the stale overwritten baseline files were restored/removed; the final run above passes. No number in this report lacks a source command, block/slot and California read time.

## 8. Backup and read-back check

| Check | Result | Numbers and source | California read time |
| --- | --- | --- | --- |
| `npm run backup:run` | PASS, exit 0 | 21 files copied to `/workspace/chats/cd9fd79c715c9f699b43b82a/state/backups/1798449261504`; manifest `state/backups/latest.json` (`self-maintain-backup/v1`), 21 files, destination is the local backup area (not Google Drive) | 2026-12-28 01:14:21 PST |
| `npm run restore:drill` | PASS, exit 0 | 21 of 21 files restored into `/workspace/chats/cd9fd79c715c9f699b43b82a/state/restore-scratch/1798449273251`; `state/restore-drill.json` `ok: true`, restored 21, expected 21 | 2026-12-28 01:14:33 PST (record says 01:14:33 PT) |
| Google Drive backup | FAILED | No Google Drive upload and no Drive read-back: `npm run integrations:status` shows Google Drive `CONNECTED_AGENT_ONLY`, and 5 Google Drive accounts are connected with no account named for backup. The local 21/21 restore above is the only read-back proof. | 2026-12-28 01:14:20 PST |

## 9. API/RPC quota and subscription cost review

Sources: `npm run check:rate-budget` (exit 0, 2026-12-28 01:14:21 PST), `npm run rate:budget -- --no-probe` (exit 0, 2026-12-28 01:15:20 PST), `config/rate-budget.json` (`readAt` 2026-12-26 16:12 PST), `config/opportunity-radar.json`, and `npm run integrations:status` (exit 0, 2026-12-28 01:14:20 PST). No key value was printed.

| Measure | Value | Source | California read time |
| --- | --- | --- | --- |
| Rate budget config | 55 hosts, 26 jobs, 0 errors; safe calls/hour 29,203,467; radar scan cost before 12 calls, after planned 12, sent 12, skipped 0 | `npm run check:rate-budget` | 2026-12-28 01:14:21 PST |
| Host limit classes | 33 `OK` (numeric vendor limit), 20 `OPERATOR_BUDGET` (no numeric vendor limit, operator self-budget), 2 `NOT_CALLED` (link-only) | `config/rate-budget.json` | 2026-12-26 16:12 PST |
| Host kinds | 30 RPC, 5 model, 4 quote, 4 price, 3 storage, 2 explorer-link, 2 worker, 2 alert, 1 explorer, 1 lender, 1 API | `config/rate-budget.json` | 2026-12-26 16:12 PST |
| Paid-plan decision | Only `etherscan-v2` has a paid decision: "Chenzo: paid Etherscan plan to cover Base and Arbitrum log reads"; 54 other hosts have no paid decision recorded. Free Ethereum limits: 3 calls/s, 100,000/day; Base (8453) is paid-only on the free plan | `config/rate-budget.json`; `https://docs.etherscan.io/rate-limits` read 2026-12-23 15:35:58 PST | 2026-12-26 16:12 PST |
| RPC quotas in use | `base.drpc.org` free tier 25 requests/s, 50 million compute units per 30 days at least 10 CU/call -> budget 92 calls/min; `tenderly-base` 5 calls/s eth_call -> 240/min; `etherscan-v2` 3 calls/s -> 55/min; public `base.drpc.org` returned HTTP 429 during `paths` at 01:19:13 PST and was replaced by `base.gateway.tenderly.co` for the passing read | `config/rate-budget.json`; live `paths` run | 2026-12-23 15:35:58 PST; live 2026-12-28 01:19:13 PST |
| Paid tiers not bought / free tiers | `1rpc` default 200 requests/day (paid Starter 1,000/day mentioned, not bought); `cloudflare-eth` usage-based billing with operator budget 12 calls/min by Chenzo order; `coindesk` free tier retired 2026-05-21 and operator budget used; Cloudflare Workers free 100,000 requests/day; `pollinations` free 100 replies/day; `alchemy-prices` free 300/hour; `alchemy` integration is `DEAD_REFUSED` (API key absent) | `config/rate-budget.json`; `npm run integrations:status` | 2026-12-26 16:12 PST; live 2026-12-28 01:14:20 PST |
| Connected keys | Etherscan V2 `CONNECTED_AND_USED` (`ETHERSCAN_API_KEY=PRESENT`); GitHub token present; Google Docs/Drive/Calendar/Gmail/Google Super/Google Analytics connected agent-only with no env key; Gemini and Uniswap API connected but key ABSENT; Supabase connected but URL/service key ABSENT; Stripe and PayPal NOT_CONNECTED; Alchemy DEAD_REFUSED | `npm run integrations:status` | 2026-12-28 01:14:20 PST |
| Subscription cost conclusion | No recurring paid subscription is proven by the repo except the Etherscan V2 paid plan decision; its monthly price is not recorded in the repo, so the exact cost is UNKNOWN and not invented. No other paid tier is recorded as bought. | `config/rate-budget.json`, `npm run integrations:status` | 2026-12-28 01:14:20 PST |

## 10. Weekly summary

- Profit: no `state/profit-track.jsonl` or `state/attempts.jsonl`; 0 attempts, 0 wins, 0 losses, net USD 0.000000 (source `npm run weekly:scan`, 2026-12-28 01:06 PST).
- Market rows: Ethereum spot gap 0.50 bps, Base 3.60 bps, Arbitrum 11.66 bps, all below the 40.00 bps round-trip fee + flash hurdle; none clears before impact (source `npm run weekly:scan`, 01:06 PST).
- Liquidation inventory: Ethereum mainnet full history has 1,247 accounts below 1.00 at block 26,727,896, total debt $40.40079040, of which 1,176 never liquidated ($7.53599889) and 71 liquidated before ($32.86479151) (source `npm run health:sweep`, 01:31:39 PST). No account below 1.00 with debt ≥ $1,000 was found by `scout:mainnet` at block 26,727,889; the nearest is HF 1.0009 with $3,410,275.41 debt (01:21:01 PST). Base scout found 0 under 1.00 and nearest HF 1.0162 with $109,349.32 debt (01:14:09 PST). Arbitrum scout is FAILED (all 4,726 account reads failed).
- Paths and pools: no profitable path at $5,000 notional (2,506 cycles, 0 confirmed); pools showed 0 divergences ≥10 bps, so `feed` refused by name (01:20:24–01:20:41 PST).
- Competition: 13 winners in 20 mainnet liquidations; 14/20 won in the crossing block; median gap 0 blocks; 4 crossings FAILED (01:09:55 PST).
- Weekly-report completeness: week 2026-week-52 is missing 15 daily reports (2026-12-21 through 2026-12-25, three kinds each); this is the reason `npm run weekly:scan` exits FAIL.

## 11. Failing checks and one-line fixes

| Failing check | Evidence | One-line fix |
| --- | --- | --- |
| `npm run weekly:scan` | Missing 15 daily reports for week 2026-week-52 (2026-12-21..25) at 2026-12-28 01:06 PST | Generate or restore the missing audit, profit-scan and reconcile daily reports for 2026-12-21 through 2026-12-25, then rerun `npm run weekly:scan`. |
| Base full-history liquidation rescan | No Base full-history runner; only 30-day `scout:base` passed at 01:14:09 PST | Make `aave-history-scan.ts` and `aave-health-sweep.ts` chain-aware from `config/scout-targets.json` and run them on Base from the Pool deployment block. |
| Arbitrum full-history liquidation rescan | No Arbitrum full-history runner exists | Add the same chain-aware full-history runners for Arbitrum and run from the Pool deployment block. |
| `npm run scout:arbitrum` | Exit 1 at 01:15:37 PST: 4,726/4,726 account reads failed with HTTP 403 archive-token refusal; then `TypeError` on `nearest.address` at `scripts/liquidation-scout.mjs:413` | Put `https://arb1.arbitrum.io` first for Arbitrum archive `eth_call` reads and guard `nearest === undefined` so the scan writes FAILED with the failed-read count and exits 1 cleanly. |
| `npm run feed -- --once` | Exit 1 at 01:20:41 PST: no pool in `state/pool-board.json` diverges by 10 bps or more | Rerun after `npm run pools` reports a pool at ≥10 bps divergence, or add an explicit pool override for the feed; the current refusal is not a read zero. |
| Google Drive backup | No Drive upload/read-back; 5 connected Drive accounts and no account named; local backup and restore passed 21/21 at 01:14:21–01:14:33 PST | Name the Google Drive account, upload the backup archive to it, read it back, and record the Drive file id, hash and California read time. |
| Pools/Paths partial reads | `pools` 22 failed windows and 7 balance read failures; `paths` 5 pool read failures (01:20:32 and 01:20:24 PST) | Retry failed windows on `base-rpc.publicnode.com` or a Tenderly archive-capable host and keep failed counts as FAILED, never zero. |
| Initial provenance run (cleared) | `check:stats` failed 5,374 provenance checks at 01:20:59 PST on refreshed scout borrower caches; final `check:stats` passed at 01:32:36 PST after restoring/removing generated scout files | Do not commit new borrower/address caches without a chain read in `data/address-provenance.json`; keep the stored baseline or add provenance rows first. |
