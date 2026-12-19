# m188 nearest-accounts net second-method verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m188). Read-only check. No secret, token or
key was read or printed. No transaction was sent and no database row was
written.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
number names its source and read time. No value below is a zero for a failed
read.

## 1. Document checked

- Path: `docs/profit/nearest-accounts-net-2026-12-19.md`.
- Commit that created it: `8367585baba9ac55fd60194a77ad4a2c455b8c91`
  (`docs: nearest accounts net after all fees at block 26,666,546 (m186)`).
- SHA-256: `90eba746cb0287da4ef031b00128d002ee70d19be16a839cc244bb600de0ed93`.
  Source: `sha256sum docs/profit/nearest-accounts-net-2026-12-19.md` in the
  clone `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave` at commit
  `2aa971424fff1522d0312c550d558dda48eafdea`, read 2026-12-19 12:05:03 PST
  (20:05:03 UTC). `git log --oneline -- docs/profit/nearest-accounts-net-2026-12-19.md`
  lists only `8367585`.
- Claims checked (table "Net per account against the floor"): net after all
  fees at block 26,666,546 is $39,829.23 for
  `0x19647b0e6f6e3776378dac18047148d324472e02` and $64,449.64 for
  `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, with the inputs printed in the
  same table and section.

## 2. Independent recompute setup

- Block: 26,666,546 (hex `0x196e632`), hash
  `0x57f7fb006c44bf1c8f4a36f5f63025185ccccf7def008b71a62a2120ada94f66`,
  timestamp 2026-12-19 11:36:23 PST (19:36:23 UTC), equal on both hosts. I
  pinned the doc's own block so the recompute tests the doc's inputs and
  arithmetic against the doc's numbers.
- Primary RPC host: `https://eth-mainnet.public.blastapi.io`. This host is not
  named in the doc. Read 2026-12-19 12:03:07.355 to 12:03:07.931 PST
  (20:03:07.355 to 20:03:07.931 UTC), 22 JSON-RPC requests (1 block header, 19
  `eth_call`, 2 gas reads), 0 failed.
- Second RPC host: `https://eth.drpc.org`. Read 2026-12-19 12:03:07.931 to
  12:03:08.332 PST (20:03:07.931 to 20:03:08.332 UTC), 22 JSON-RPC requests,
  0 failed. Every raw value below is identical on both hosts.
- Pool read path (different from the doc's QuoterV2
  `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`): direct read of the pool
  `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` state (`token0`, `token1`,
  `fee`, `tickSpacing`, `slot0`, `liquidity`, `tickBitmap` word) and my own
  BigInt exact-input swap simulation. The simulation follows the formulas in
  Uniswap v3-core `SwapMath`, `SqrtPriceMath`, `TickMath` and `TickBitmap`, the
  same simulator used in the m176 proof. No QuoterV2 call was made.
- Extra cross-check path: Quoter V1 `0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6`,
  `quoteExactInputSingle(address,address,uint24,uint256,uint160)`, selector
  `0xf7729d43`, called on both hosts at the same block.
- Follow-up probe: `https://eth-mainnet.public.blastapi.io`, read 2026-12-19
  12:03:49.599 to 12:03:49.729 PST (20:03:49.599 to 20:03:49.729 UTC), 1
  bitmap word read, 0 failed. It re-simulated the doc's exact printed quote
  inputs to separate input rounding from fee arithmetic.
- Source files and hashes, read 2026-12-19 12:05:03 PST (20:05:03 UTC):
  - `/tmp/m188-final.mjs`, SHA-256
    `2c2d8585b4a12dc8b210c1cd1b6c1a2197f2949e001987030b7bfe28dd4a92da`
  - `/tmp/m188-result.json`, SHA-256
    `21ffb41842205fb5115e091893359f012a7bb30eb4a7b72f892eb5651c173920`
  - `/tmp/m188-doc-input.mjs`, SHA-256
    `545ce076528ec893f76f43cde7f2576400f3cc2ff4e83140e9a5906dcb73a0e8`
  - `/tmp/m188-doc-input.json`, SHA-256
    `33c70fd7711cc2660e3b55e085a1763cfec7e95558bff83b0ec250e9fbea0d3f`
- n and contracts:
  - 2 accounts, 2 hosts, 19 `eth_call` reads per host, 0 failed.
  - Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, Aave oracle
    `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, Aave data provider
    `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`.
  - Variable debt token (WETH)
    `0xea51d7853eefb32b6ee06b1c12e6dcca88be0ffe`.
  - wstETH/WETH 0.01% pool `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa`;
    wstETH `0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0`, WETH
    `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`.

Pool state at block 26,666,546, equal raw on both hosts:

| Field | Value |
| --- | --- |
| `token0` | `0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0` (wstETH) |
| `token1` | `0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2` (WETH) |
| `fee` | `100` (0.01%) |
| `tickSpacing` | `1` |
| `sqrtPriceX96` | `88626888542923334482858655228` |
| `tick` | `2242` |
| `liquidity` | `111678024828620768289929612` |

Aave oracle `getAssetPrice` at the same block, equal raw on both hosts:
WETH `154671370735` ($1,546.71370735), wstETH `193727222386`
($1,937.27222386) (n=1 each).

Account reads at the same block, equal raw on both hosts (source
`/tmp/m188-result.json`, read 2026-12-19 12:03:07 to 12:03:08 PST):

| Account | Health raw | Health | WETH variable debt (wei) | Repay at 50% (wei) | Seized at 5% (wei) | Debt (USD) | Repay (USD) | Seized (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `1000677974132345966` | 1.000677974 | `1098348418614359881488` | `549174209307179940744` | `460382402708671858579` | 1,698,830.554517 | 849,415.277259 | 891,886.041121 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `1000686146348705875` | 1.000686146 | `1777389690026634875320` | `888694845013317437660` | `745008525688412575634` | 2,749,112.996867 | 1,374,556.498433 | 1,443,284.323355 |

Both health raw words equal the doc's printed health raw values exactly. The
repay is floor(WETH variable debt / 2); the seized amount is
floor(repay x 10500 x priceWETH / (10000 x priceWSTETH)), as the doc states.

Swap outputs at block 26,666,546. The Quoter V1 forward and reverse outputs
equal my pool-state simulation to the wei on both hosts for both accounts (8
of 8 raw comparisons true):

| Account | Input (wei wstETH or WETH) | Direction | Simulation output (wei) | Quoter V1 output (wei) | Equal |
| --- | ---: | --- | ---: | ---: | --- |
| `0x1964...` | `460382402708671858579` wstETH | wstETH to WETH | `576030021823965750679` WETH | `576030021823965750679` WETH | yes |
| `0x1964...` | `576030021823965750679` WETH | WETH to wstETH | `460286086301972482631` wstETH | `460286086301972482631` wstETH | yes |
| `0x08fc...` | `745008525688412575634` wstETH | wstETH to WETH | `932151297336846918187` WETH | `932151297336846918187` WETH | yes |
| `0x08fc...` | `932151297336846918187` WETH | WETH to wstETH | `744848416363801997779` wstETH | `744848416363801997779` wstETH | yes |

Doc quote input re-simulated at the follow-up probe: with the doc's own
printed inputs, my pool-state simulation reproduces the doc's printed outputs
to the wei:

| Account | Doc input (wei) | Doc forward (wei) | Sim forward (wei) | Forward gap (wei) | Doc back (wei) | Sim back (wei) | Back gap (wei) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x1964...` | `460382402708671861546` wstETH | `576030021823965754390` | `576030021823965754390` | 0 | `460286086301972485596` | `460286086301972485596` | 0 |
| `0x08fc...` | `745008525688412760246` wstETH | `932151297336847149170` | `932151297336847149170` | 0 | `744848416363802182348` | `744848416363802182348` | 0 |

The doc's quote input is 2,967 wei (`0x1964...`) and 184,612 wei (`0x08fc...`)
higher than my integer seized formula. That is 6e-15 and 2.5e-13 of the input,
worth less than $0.000001 at the oracle prices, and does not change any USD
value at the printed precision.

Round-trip loss and one-way fee from the exact quote amounts:

| Account | Round-trip loss (bps) | One-way swap fee, full precision (bps) | Simulation from my seized input (bps) | Quoter V1 (bps) | Doc printed one-way (bps) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0x1964...` | `2.092095` | `1.0460475` | `1.0460475` | `1.0460475` | `1.0450` |
| `0x08fc...` | `2.149093` | `1.0745465` | `1.0745465` | `1.0745465` | `1.0700` |

Forward versus mid from `slot0`: `0x1964...` 1.046105 bps, `0x08fc...`
1.074609 bps. The doc prints 1.04 bps and 1.07 bps (truncated, inside 0.01
bps).

Gas and prices at block 26,666,546, equal raw on both hosts:

- Block header `baseFeePerGas` 46,393,425 wei = 0.046393425 gwei.
- `eth_maxPriorityFeePerGas` read 2026-12-19 12:03:07 PST: 2,020 wei =
  0.00000202 gwei.
- Base fee plus tip = 46,395,445 wei = 0.046395445 gwei, equal to the doc's
  spot gas price.
- Gas cost of one repay = 1,169,527 gas x 0.046395445 gwei x $1,546.71370735
  = $0.083925808, which rounds to the doc's $0.083926. Floor = gas + $0.01 =
  $0.093925808, which rounds to $0.093926.
- Limit: `eth_gasPrice` cannot be pinned to a past block. A fresh
  `eth_gasPrice` at 12:03:07 PST was 58,238,773 wei = 0.058238773 gwei on
  both hosts. At that spot gas is $0.105349 and net would be $39,829.16 and
  $64,449.01. The verdict below uses the pinned block base fee plus the tip,
  because that sum equals the doc's gas input exactly.

Net recompute with the doc's stated formula: bonus = repay USD x 500 / 10000;
slippage = repay USD x 30 / 10000; swap fee = seized USD x one-way fee bps /
10000 using the full-precision one-way bps; net = bonus - swap fee - slippage
- gas.

| Account | Bonus (USD) | Swap fee (USD) | Slippage (USD) | Gas (USD) | Net (USD) | Floor (USD) | Above floor (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 42,470.763863 | 93.295516 | 2,548.245832 | 0.083925808 | 39,829.138589 | 0.093925808 | 39,829.044663 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 68,727.824922 | 155.087612 | 4,123.669495 | 0.083925808 | 64,448.983889 | 0.093925808 | 64,448.889963 |

## 3. Side-by-side comparison

Tolerance, as in m176: match when the recomputed unrounded value rounds to
the doc's printed value at the doc's printed precision; gap tolerance $0.005
for USD and 0.00005 bps for bps. Gaps are recomputed minus doc.

Account `0x19647b0e6f6e3776378dac18047148d324472e02`:

| Value | Doc (8367585) | Recomputed (blastapi and drpc) | Gap | Verdict |
| --- | ---: | ---: | ---: | --- |
| Health | 1.000677 | 1.000677974 | +0.000000974 | MATCH at 6 dp (raw health word equal) |
| Debt (USD) | 1,698,830.55 | 1,698,830.554517 | +0.004517 | MATCH (rounds to .55) |
| Repay (USD) | 849,415.28 | 849,415.277259 | -0.002741 | MATCH (rounds to .28) |
| Seized (USD) | 891,886.04 | 891,886.041121 | +0.001121 | MATCH (rounds to .04) |
| Bonus at 5% (USD) | 42,470.76 | 42,470.763863 | +0.003863 | MATCH (rounds to .76) |
| One-way swap fee (bps) | 1.0450 | 1.0460475 | +0.0010475 | MISMATCH |
| Swap fee (USD) | 93.20 | 93.295516 | +0.095516 | MISMATCH |
| Slippage 30 bps (USD) | 2,548.25 | 2,548.245832 | -0.004168 | MATCH (rounds to .25) |
| Gas (USD) | 0.083926 | 0.083925808 | -0.000000192 | MATCH (rounds to .083926) |
| **Net after all fees (USD)** | **39,829.23** | **39,829.138589** | **-0.091411** | **MISMATCH** |
| Floor (USD) | 0.093926 | 0.093925808 | -0.000000192 | MATCH (rounds to .093926) |
| **Above floor (USD)** | **39,829.14** | **39,829.044663** | **-0.095337** | **MISMATCH** |

Account `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`:

| Value | Doc (8367585) | Recomputed (blastapi and drpc) | Gap | Verdict |
| --- | ---: | ---: | ---: | --- |
| Health | 1.000686 | 1.000686146 | +0.000000146 | MATCH at 6 dp (raw health word equal) |
| Debt (USD) | 2,749,113.00 | 2,749,112.996867 | -0.003133 | MATCH (rounds to .00) |
| Repay (USD) | 1,374,556.50 | 1,374,556.498433 | -0.001567 | MATCH (rounds to .50) |
| Seized (USD) | 1,443,284.32 | 1,443,284.323355 | +0.003355 | MATCH (rounds to .32) |
| Bonus at 5% (USD) | 68,727.82 | 68,727.824922 | +0.004922 | MATCH (rounds to .82) |
| One-way swap fee (bps) | 1.0700 | 1.0745465 | +0.0045465 | MISMATCH |
| Swap fee (USD) | 154.43 | 155.087612 | +0.657612 | MISMATCH |
| Slippage 30 bps (USD) | 4,123.67 | 4,123.669495 | -0.000505 | MATCH (rounds to .67) |
| Gas (USD) | 0.083926 | 0.083925808 | -0.000000192 | MATCH (rounds to .083926) |
| **Net after all fees (USD)** | **64,449.64** | **64,448.983889** | **-0.656111** | **MISMATCH** |
| Floor (USD) | 0.093926 | 0.093925808 | -0.000000192 | MATCH (rounds to .093926) |
| **Above floor (USD)** | **64,449.55** | **64,448.889963** | **-0.660037** | **MISMATCH** |

## 4. Cause of the gap

The doc's quoted swap amounts are exact. Feeding the doc's printed quote
input into the pool-state simulation reproduces its forward and reverse
outputs to the wei for both accounts (Section 2). The mismatch is in the
doc's one-way fee arithmetic, not in its chain reads or its quotes.

- From the doc's own printed quote amounts, the round-trip loss is 2.092095
  bps (`0x1964...`) and 2.149093 bps (`0x08fc...`). One-way is half of that:
  1.0460475 and 1.0745465 bps.
- The doc text prints "Round-trip loss 2.09 bps; one-way swap fee 1.0450
  bps" and "Round-trip loss 2.14 bps; one-way swap fee 1.0700 bps". The
  one-way values are half of the round-trip loss cut to two decimals (2.09 /
  2 = 1.045, 2.14 / 2 = 1.07), not half of the full value. The second
  round-trip loss is also cut, not rounded: 2.149093 rounds to 2.15.
- That lower one-way bps feeds the swap fee USD and then the net USD. It
  makes the doc's net $0.091 higher for `0x1964...` and $0.656 higher for
  `0x08fc...` than the recompute.

## 5. Verdict

- `0x19647b0e6f6e3776378dac18047148d324472e02`: **MISMATCH**. Doc net
  $39,829.23; recomputed net $39,829.14; gap -$0.09 (-$0.091411), recomputed
  lower. Doc above floor $39,829.14; recomputed $39,829.04; gap -$0.10
  (-$0.095337).
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`: **MISMATCH**. Doc net
  $64,449.64; recomputed net $64,448.98; gap -$0.66 (-$0.656111), recomputed
  lower. Doc above floor $64,449.55; recomputed $64,448.89; gap -$0.66
  (-$0.660037).
- All chain inputs, health, debt, sizing, gas and floor agree at the doc's
  printed precision. The gap comes only from the one-way swap fee bps.
- Both accounts still clear the floor (gas + $0.01 = $0.093926) by more than
  $64,000. The mismatch does not change which account is nearest or whether
  it clears the floor.
- No read failed on either host, and blastapi and drpc returned identical raw
  values for every read (0 mismatches).

## Limits

- I pinned the doc's block 26,666,546 so the recompute tests the doc's inputs
  and method. No newer block was measured.
- The 5% bonus, 50% close factor and oracle-price conversion are applied as
  the doc states. The live wstETH liquidation bonus is 6.00%, so a real call
  would size the swap slightly differently. This check verifies the doc's
  stated method and numbers, not the live bonus outcome.
- Only the two nearest accounts were checked.
- `eth_gasPrice` cannot be pinned to a past block. The recompute uses the
  pinned block base fee plus the tip read now, which equals the doc's
  0.046395445 gwei; the fresh spot alternative is given in Section 2.
