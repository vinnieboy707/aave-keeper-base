# Fresh all-route profit scan: zero positive routes on every chain, pair, venue, lender and direction

Date: 2026-12-30 (Pacific). Read-only: no signer key read, no transaction
built, signed or sent, no money moved. Every quote below is a fresh live read
taken after the two scout radar fixes in this bite; the source reports and read
times are named per section. The send gate stayed closed (`sends:false`,
execution mode `SHADOW`).

## 1. Why the first pass failed, and the code changes made

The first fresh run of the existing scout radar at 2026-12-30 17:34:10 PST
returned 0 positive routes but only 72 priced routes out of 3,514 combinations;
3,442 combinations were `quote_failed`. The audit found two code faults.

| # | Fault | Fix | Proof |
|---|-------|-----|-------|
| F1 | The price map read only WETH/USDC from the Aave oracle; every other market token failed with "no Aave oracle price" | `scoutOraclePriceAssets` and `parseScoutOraclePrices` in `src/scout-radar.ts`; `scripts/scout-radar.ts` reads one `getAssetsPrices` for every market token on the chain at the pinned block | row 525, KE-525 |
| F2 | One dRPC host per chain with no fallback; a 429 or rate-budget refusal killed a whole chain. The config fallback rows were wrong chain or wrong path (`tenderly-base` missing `/public/base`, `arbitrum-drpc` falling back to `tenderly-eth`) | `SCOUT_CHAIN_RPC_HOSTS` and `scoutRpcWithHostFailover` in `src/scout-radar.ts`; chain-correct host list, per-host failover on HTTP error, timeout and rate-budget refusal, host failure log in the report | row 526, KE-526 |

Both faults were proven red then green (exit 1 with the fault re-injected, exit
0 restored; restored file sha256
`b2d0ef9a6e074f6285dbf5545c7d3bb43cfb953c75059bca6646bcc89bc5a915`). Two tests
added in `tests/scout-radar.test.ts` (12 tests in that file, all pass).

## 2. Fresh all-pair x venue lane x lender x direction scan

Source: `npx tsx scripts/scout-radar.ts` (read-only), report read time
2026-12-31T01:49:26.141Z = 2026-12-30 17:49:26 PST, run ended 17:58:06 PST.
Pinned blocks: Ethereum 26,747,094; Base 77,456,984; Arbitrum 538,221,184.

- Plan: 26 pairs, 19 lenders, 3,514 eligible combinations. **Positive: 0.
  Candidates: 0.** Priced non-positive lender combinations: 1,098.
- Rejection codes: `net_not_positive` 1,098; `quote_failed` 2,416;
  `lender_fee_unknown` 114; `lender_not_on_chain` 188.
- Fresh direction quotes LIVE (both directions per pair x venue lane):
  Ethereum 74/198; Base 60/156; Arbitrum 3/160.
- Hosts that served reads: Ethereum `eth-drpc` x9 and `tenderly-eth` x273;
  Base `base-drpc` x37 and `tenderly-base` x193; Arbitrum `arbitrum-drpc` x17
  and `official-arbitrum` x9.
- Host failures recorded: `eth-drpc` eth_call HTTP 429; `base-drpc` eth_call
  HTTP 429; `arbitrum-drpc` eth_call HTTP 400 ("Unknown state"); the two
  publicnode Arbitrum hosts HTTP 403 (archive request needs a token).

Best non-positive routes, net after gas, swap cost and flash fee, at $500 size
(the raw report also holds the 25 best rows and the first 25 rejection
samples):

| Chain | Pair | Venue/fee (bps) | Direction | Net USD |
|-------|------|-----------------|-----------|---------|
| Base | WETH/USDC | PancakeSwap V3 100 | A->B | -0.246510 |
| Base | WETH/USDC | PancakeSwap V3 100 | B->A | -0.246535 |
| Arbitrum | DAI/USDC | Uniswap V3 100 | A->B / B->A | -0.260572 |
| Ethereum | DAI/USDC | Uniswap V3 100 | A->B | -0.261036 |
| Ethereum | DAI/USDC | Uniswap V3 100 | B->A | -0.261052 |
| Ethereum | USDT/USDC | Uniswap V3 100 | A->B | -0.265531 |
| Ethereum | USDT/USDC | Uniswap V3 100 | B->A | -0.265535 |
| Ethereum | WETH/USDC | Uniswap V3 100 | A->B | -0.711279 |
| Ethereum | WETH/USDC | Uniswap V3 500 | A->B | -1.321170 |
| Ethereum | WETH/USDC | PancakeSwap V3 100 | A->B | -3.185469 |
| Ethereum | WETH/USDC | Uniswap V3 3000 | A->B | -6.301741 |
| Ethereum | WETH/USDC | SushiSwap V2 | A->B | -10.930899 |
| Ethereum | WETH/USDC | Uniswap V3 10000 | A->B | -20.473149 |

Audit of why this class cannot clear zero: each row is a round trip on one
pool ($500 of token A to B on that lane, then the output back to A on the same
lane). A single-pool round trip pays that pool's fee and price impact twice and
has no second venue to sell at a higher price, so it loses money by
construction; the best row is the 1 bp lane.

## 3. Fresh two-venue executable routes (the arbitrage class)

Source: `npm run arb:scan -- --executable --chain all --size-usd 500 --json`,
read 2026-12-31T02:05:16Z to 02:05:20Z = 2026-12-30 18:05:16 to 18:05:20 PST.
Pair: Uniswap V3 WETH/USDC 500 bps <-> 3000 bps on each chain, both directions,
$500, 30 bps slippage budget, flash fee 0.05%, floor 0.00000000 USD. **All 6
routes: DOES NOT CLEAR FLOOR, `floorCleared:false`, 0 positive.**

| Chain (block) | Route | Gap USD | Swap fee USD | Flash fee USD | Gas USD | L1 fee USD | Slippage USD | Net USD |
|---|---|---|---|---|---|---|---|---|
| Ethereum (26,747,169) | 500 -> 3000 | -2.087546 | 1.74587062 | 0.25 | 0.05184675 | 0 | 1.5 | -5.63526337 |
| Ethereum (26,747,169) | 3000 -> 500 | -1.42105129 | 1.74885612 | 0.25 | 0.05175568 | 0 | 1.5 | -4.97166309 |
| Base (77,461,705) | 500 -> 3000 | -1.78631632 | 1.75103676 | 0.25 | 0.00194258 | 0.00000321 | 1.5 | -5.28929887 |
| Base (77,461,705) | 3000 -> 500 | -1.7363113 | 1.74956515 | 0.25 | 0.00156228 | 0.00000321 | 1.5 | -5.23744194 |
| Arbitrum (538,224,602) | 500 -> 3000 | -1.89698222 | 1.75081195 | 0.25 | 0.0066965 | 0 | 1.5 | -5.40449067 |
| Arbitrum (538,224,602) | 3000 -> 500 | -1.73660519 | 1.74952418 | 0.25 | 0.00669797 | 0 | 1.5 | -5.24282734 |

The gap is negative on both directions on all three chains at $500 (the buy leg
already loses against the sell leg after the two pool fees). Best net is
-$4.97166309 on Ethereum 3000 -> 500.

## 4. Fresh cross-chain routes

Source: the same scout radar report (cross-chain section), read 17:49:31 to
17:58:04 PST (Solana quote 17:58:04 PST). 12 directed routes tested, 2 priced,
0 passed; best overall net -$0.70282081 (`arbitrum->ethereum`, shot false,
margin -14.0564 bps).

| Route | Bridge | Net USD | Gross spread bps | Breakeven bps | Margin bps | Status |
|-------|--------|---------|------------------|---------------|------------|--------|
| ethereum->arbitrum | Chainflip | -4.29678031 | -31.061 | 54.8746 | -85.9356 | priced, negative |
| arbitrum->ethereum | Chainflip | -0.70282081 | 31.1578 | 45.2142 | -14.0564 | priced, negative |

The other 10 routes are FAILED, never zero: the 6 routes that include 0x or
Across need `ZEROEX_API_KEY` / `ACROSS_API_KEY` (NEEDS_KEY); Chainflip does not
serve Base; the 6 routes that include Solana have no common same-asset live
price pair (Jupiter quotes SOL/USDC on Solana only, 1 SOL = 60.927303 USDC, read
17:58:04 PST), and Solana has no wired flash lender (`no_solana_flash_lender` 6
in the plan).

## 5. Fresh liquidation watch

Source: `npm run dive:board` (read-only Ethereum mainnet watchlist board), head
block 26,747,178, read 2026-12-30 18:06:50 PST, 0 failed reads:

- 97 watchlist accounts (large holders, HF <= 1.10 rule), 81 with debt, 16 with
  zero debt.
- Accounts below health 1.00: **0**. Minimum health factor 1.000909648088131235.
- Accounts between HF 1.000 and 1.010: 15, total debt $24,676,124.50. None is
  liquidatable now; a move to health 1.00 is needed first.

Full borrower sweep (all 91,750 committed mainnet borrowers): a fresh sweep was
not run in this bite (long job over many chunks). The last committed sweep,
read 2026-12-25 01:02:01 PST at block 26,706,312, read all 91,750 addresses:
1,206 below health 1.00 with total debt $40.44411610 USD. Of those, 1,138 were
never liquidated before with total debt $7.30289090 USD and the largest single
debt $0.35363785 USD (health 0.959409154025792205). At a 5% liquidation bonus
the largest never-liquidated account pays about $0.0177, below today's measured
Ethereum two-leg gas of $0.05184675 (section 3) before swap and flash fees.
That is a bound from the last sweep, not a fresh full sweep.

## 6. Remaining items

- **Chenzo key:** Arbitrum pinned-block quote coverage. Keyless hosts other than
  `arb1.arbitrum.io/rpc` refuse pinned `eth_call` (dRPC: HTTP 400 "Unknown
  state"; publicnode: HTTP 403 archive token; Tenderly public Arbitrum: 429
  access key). Only `official-arbitrum` answered (9 calls/min operator budget),
  so Arbitrum gave 3/160 LIVE direction quotes. A full Arbitrum scan needs a
  publicnode/Tenderly/dRPC archive key.
- **Chenzo key:** the 0x and Across cross-chain routes need `ZEROEX_API_KEY` and
  `ACROSS_API_KEY`.
- **Chenzo decision:** raise the `official-arbitrum` operator budget above 9
  calls/min (the 12 calls/min cap is a Chenzo order) or leave Arbitrum coverage
  limited; and choose a Solana flash lender, without which no Solana route can
  be sized.
- **Live fact:** a fresh full 91,750-account health sweep, and borrower
  discovery on Base and Arbitrum, were not run; the liquidation bound uses the
  2026-12-25 sweep and today's gas.
- **Live fact:** a cross-venue price gap above costs at $500, and a bridge
  spread above its 45-55 bps breakeven, did not exist in today's fresh reads.
  No positive net after gas and fees means no shot.
- **Chenzo money / signature:** the first live send needs the signer key, gas
  money on the operator, the owner signature path and a deployed ready
  contract; none was touched here. No money moved and no key was read or
  printed.

## 7. Checks

See the handoff note for this item and the commit message for the exact exit
codes of the focused test, lint, typecheck, stats, strict, spec, docs, known
errors, proof register, complete and verify runs at the time of the commit.
