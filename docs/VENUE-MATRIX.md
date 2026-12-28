# Same-asset venue matrix (2026-12-28)

Read-only scan of every reachable venue and chain for the same asset. The data
file is [data/venue-matrix-2026-12-28.json](../data/venue-matrix-2026-12-28.json).
`npm run matrix:venues` writes it and prints the top 20 per size. It never
signs, never sends, never reads a key, and refuses `--send`, `--confirm` and
`--live`.

## Live run

- Window: 2026-12-27 17:56:59 PST to 2026-12-27 18:02:49 PST (5 min 50 s,
  including two rate-budget waits on Base).
- Chains: Ethereum (chain id 1, block 26725683 to 26725692), Base (8453, block
  76163219 to 76164970), Arbitrum One (42161, block 537308020 to 537308677).
  No chain failed (`chainErrors` is empty).
- Assets (13): AAVE, DAI, ETH, LINK, UNI, USDC, USDT, WBTC, cbBTC, cbETH, rETH,
  weETH, wstETH. ETH is the WETH reserve underlying.
- Venue rows read: 173. OK: 129. FAILED: 44. Pairs: 1017 (758 tradable venue to
  venue, 259 Aave oracle cross-chain). Read calls: 1233. RPC failures: 51.
  Addresses read by `eth_getCode`: 176, all recorded in
  `data/address-provenance.json`.
- Slippage allowance: 30 bps (`SPRAY_DEFAULT_SLIPPAGE_BPS`, operator
  assumption).

## Cost model

For each pair of rows of the same asset on different venues or chains, the
cheaper row is the buy side and the dearer row is the sell side. Every size
($100, $1,000, $10,000) has a live exact-in quote on each leg:

- Buy leg: USDC to asset on the cheap venue. Effective buy price = size / asset
  out.
- Sell leg: asset to USDC on the dear venue. Effective sell price = USDC out /
  asset in.
- Executable gross = size * (sell effective / buy effective - 1). Pool fee and
  price impact are already inside those quotes; they are shown separately and
  are never subtracted twice.
- Net = executable gross - slippage (30 bps of size) - gas - bridge.
- Gas = gas units from the quoter or the fixed SushiSwap V2 figure, times the
  block base fee (not a priority fee), times the chain ETH price from the Aave
  oracle. Ethereum gas 47,868,493 wei, Base 5,000,000 wei, Arbitrum 20,000,000
  wei at scan start.
- Bridge (only when the two legs are on different chains): Across, fixed $0.04
  and 4 minutes, read 2026-12-28 01:20 PST from
  https://docs.across.to/user-docs/how-across-works/speed. Bound: varies with
  route and load.
- A phrase "gross gap" in a row is the spot price gap in bps and USD; net uses
  the executable quotes above. A FAILED row or FAILED size is null, never zero.

## Result (n, window, source)

Source for every number: `npm run matrix:venues`, read-only live `eth_call`
quotes at latest state during the scan window, pool/token `eth_getCode` reads,
and Aave oracle `getAssetPrice` at the chain head block. Window as above.

| Size | Tradable pairs OK | Pair rows FAILED | Clear zero net | Best net | Best pair |
| --- | --- | --- | --- | --- | --- |
| $100 | 757 | 1 | 0 | -$0.305912 (-30.5912 bps) | ETH buy Base PancakeSwap V3 0.01% -> sell Base Aerodrome Slipstream tickSpacing 100 (no bridge) |
| $1,000 | 757 | 1 | 0 | -$3.152318 (-31.5232 bps) | DAI buy Ethereum Uniswap V3 0.01% -> sell Ethereum PancakeSwap V3 0.01% (no bridge) |
| $10,000 | 743 | 17 | 0 | -$32.059901 (-32.0599 bps) | DAI buy Ethereum Uniswap V3 0.01% -> sell Arbitrum Uniswap V3 0.01% (Across, $0.04, 4 min) |

No pair clears zero net at any size in this window. The best executable gross
gaps are a few bps, far below the 30 bps slippage allowance, so the 30 bps
allowance sets the best net near -30 bps. Some $10,000 legs fail because the
quote reverts when the pool cannot fill that size; those rows are FAILED.

## Aave oracle cross-chain gaps (spot, no cost model)

21 rows. Top 5: AAVE Base $93.66893 vs Ethereum $94.17428366 = $0.505354
(53.951 bps); AAVE Base vs Arbitrum $94.07014124 = $0.401211 (42.8329 bps);
cbBTC Base $48784.76407866 vs Ethereum $48868.69137319 = $83.927295
(17.2036 bps); WBTC Arbitrum $48801.20905641 vs Ethereum $48870.42963254 =
$69.220576 (14.1842 bps); LINK Arbitrum $7.64958 vs Ethereum $7.65882994 =
$0.00925 (12.0921 bps).

## Venues read, and what was not read

Read on Ethereum: Aave V3 oracle; Uniswap V3 (0.01%, 0.05%, 0.3%, 1%);
PancakeSwap V3 (0.01%, 0.05%, 0.25%, 1%); SushiSwap V2. On Base: Aave V3
oracle; Uniswap V3 (four fee tiers); PancakeSwap V3 (four fee tiers); Aerodrome
Slipstream (tick spacings 1, 50, 100, 200, 2000). On Arbitrum One: Aave V3
oracle; Uniswap V3 (four fee tiers); PancakeSwap V3 (0.01%, 0.05%, 0.25%, 1%);
Camelot V3; SushiSwap V2.

Recorded in `notRead` with reasons, not as zero: Uniswap V4 (no confirmed
Quoter address and PoolKey in the repo), Curve (no confirmed pool or Router NG
route in the repo), Balancer V2 (no confirmed pool id), 1inch aggregator (API
key marked dead), Aerodrome V2, Base SushiSwap, Camelot V2, Optimism Velodrome,
and Solana. Camelot V3 and SushiSwap V2 rows that failed on-chain reads stay
FAILED rows with the revert reason.

## Checks

- `tests/venue-matrix.test.ts`: 7 tests (exact net arithmetic from executable
  quotes, same-asset pairing and FAILED never zero, failed size is null, top 20
  and clears-zero count, bridge citation and oracle gap, first rate-limit
  backoff, CLI wiring and saved data file). Red proof row 493 in
  `docs/TEST-RED-PROOFS.md` and KE-493 in `docs/KNOWN-ERRORS.md`.
- `tests/script-failure-gate.test.ts` lists `scripts/venue-matrix.ts` as a
  network CLI.
- Limits: latest-state quotes are not a single pinned block on every call;
  `block` is the chain head at scan start and `blockEnd` at scan end. Gas uses
  the base fee only (no priority fee). Slippage 30 bps is an operator
  assumption, not a measured value. Bridge cost is a cited typical value.
