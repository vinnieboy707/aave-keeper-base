# Deeper weETH/WETH 0.05% pool: case, owner transaction, gas and payback at block 26,665,951 - 19 December 2026

[← docs map](../INDEX.md)

Read-only case for the deeper weETH/WETH 0.05% pool
`0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3`, which the contract allowlist
rejects, against the allowed 0.01% pool
`0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` at a fresh mainnet block. This
section measures the extra net the 0.05% pool would add on the nearest two
weETH accounts, names the exact owner transaction the change needs, prices its
gas in dollars, and gives the payback in days at that extra net per liquidation.
No key was read for signing, no transaction was sent, no database row was
written, and no money path was changed.

## What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC−8) and UTC. Head block 26,665,951
was stamped 2026-12-19 09:37:23 PST (17:37:23 UTC). The probe started at
09:37:31.913 PST and finished at 09:38:46.901 PST (17:37:31.913 to 17:38:46.901
UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Account detail (collateral and debt mix, liquidity rate) | 23 hot accounts, 4 reserves each (92 calls), 0 failed | block 26,665,951 | `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Gas price (spot `eth_gasPrice`) | 1 | head block | `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,665,932–26,665,951 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,665,932–26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| ETH/USD and collateral prices (Aave oracle) | 4 prices (WETH, wstETH, weETH, cbETH) | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Reserve config and collateral bonus (wstETH, weETH, cbETH) | 3 reserves | head block | data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Balancer flash fee | 1 | head block | Vault collector `0xce88686553686DA562CE7Cea497CE749DA109f9F` via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Contract state and mainnet path allowlist (each path bytes, hash, `allowedPath`) | 1 state read, 9 path reads | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| weETH/WETH pools (0.01%, 0.05%, 0.30% fee tiers): WETH balance, weETH balance, `liquidity`, `slot0`, `fee` | 3 pools read (2 compared); 0 failed | head block | Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31 PST | 2026-12-19 17:37:31 UTC |
| Round-trip swap quotes (Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`) | 19 hot accounts with weETH collateral, 3 quote sets each (0.01% at 0.01%-sized amount, 0.05% at same amount, 0.05% at 0.05%-sized amount): 57 round trips, 114 quote calls, 0 failed | block 26,665,951 | QuoterV2 via `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Second-provider cross-check of prices, contract state, allowlist, both weETH pools, quotes and owner transaction reads | 5 prices, 5 contract values, 9 paths, 2 pools, 6 target round trips (12 calls), owner balance and nonce, gas estimate, `estimateFeesPerGas`; 0 mismatches | block 26,665,951 | `https://cloudflare-eth.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Owner transaction gas estimate (`eth_estimateGas` from the owner) | 1 call, 2 providers agree at 47,090 gas | block 26,665,951 | `https://ethereum-rpc.publicnode.com` and `https://cloudflare-eth.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Fee estimate (`estimateFeesPerGas`) | 1 call, 2 providers agree | block 26,665,951 | `https://ethereum-rpc.publicnode.com` and `https://cloudflare-eth.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Owner balance and nonce | 1 each, 2 providers agree | block 26,665,951 | `https://ethereum-rpc.publicnode.com` and `https://cloudflare-eth.com` | 26,665,951 | 2026-12-19 09:37:31–09:38:46 PST | 2026-12-19 17:37:31–17:38:46 UTC |
| Pinned-block static call of the owner transaction from owner, operator and a random address | 3 calls (`eth_call`) | block 26,665,951 | `https://ethereum-rpc.publicnode.com` | 26,665,951 | 2026-12-19 09:42:12 PST | 2026-12-19 17:42:12 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |

The watch at block 26,665,951 read all 95 accounts with 0 failures: 23 at or
under health 1.02 and **0 at or below health 1.00**. The 23 hot accounts are
the same set as the earlier same-day sections in
[mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md) and
[swap-fee-2026-12-19.md](swap-fee-2026-12-19.md).

## Which two accounts

The nearest two accounts overall at this block are wstETH accounts:

- `0x19647b0e6f6e3776378dac18047148d324472e02`, health 1.000682,
  wstETH→WETH, first-call repay $842,454.25.
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, health 1.000690,
  wstETH→WETH, first-call repay $1,363,291.89.

The 0.05% weETH/WETH pool cannot serve either of them, so the extra net it
would add on the nearest two accounts overall is **$0.00 each**.

The nearest two accounts that hold weETH and would be liquidated through a
weETH/WETH pool (the two the case measures) are:

| Account | Health | Debt (USD) | weETH collateral (USD) | weETH units | Debt asset |
| --- | ---: | ---: | ---: | ---: | --- |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000771 | $3,408,632.24 | $3,590,800.56 | 2,106.92 | WETH |
| `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000772 | $1,727,122.28 | $1,819,428.34 | 1,067.56 | WETH |

Three other hot accounts (`0xaaf5…fb13`, `0x2de2…4a12`, `0xca68…487a`) hold
weETH as well as wstETH. Their best allowed first-call exit is wstETH 0.01%,
so their liquidation path is wstETH→WETH and the weETH pool does not apply to
them. The 16 weETH-only hot accounts were all quoted at both fee tiers for
context in the table below the two target rows.

## The two weETH/WETH pools

Both pools read at block 26,665,951, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 09:37:31 PST
(17:37:31 UTC). The second provider `https://cloudflare-eth.com` returned the
same WETH balance, weETH balance, `liquidity`, `slot0` tick and `fee()` for both
pools at the same block.

| Pair | Fee tier | Pool | On-chain `fee()` | Allowed | WETH side (USD) | weETH side (USD) | weETH units | Tick | Liquidity | Depth ceiling (50% of WETH side) |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| weETH/WETH | 0.01% | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | true | $2,429,247.31 | $715,578.32 | 419.87 | -1043 | 519,117,980,724,812,657,131,062 | $1,214,623.65 |
| weETH/WETH | 0.05% | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | **false** | $5,756,176.53 | $1,683,133.19 | 987.59 | -1042 | 1,151,854,451,583,096,908,412,940 | $2,878,088.27 |

The 0.05% pool holds 2.37 times the WETH of the allowed 0.01% pool and 2.35
times the weETH. Its depth ceiling, $2,878,088.27, is above the Balancer Vault
WETH capacity $1,905,532.83 at this block, so for the largest weETH accounts
the Vault capacity binds before the 0.05% pool depth. The weETH/WETH 0.30% pool
`0x6f5C74e2170cfD6F5B7829F4742Dc54CEC42eA07` holds $5.48 of WETH and is not
relevant.

Balancer Vault capacity: 1,242.162193437413796255 WETH = $1,905,532.83 at
$1,534.0451 per WETH. Flash fee 0 bps.

Contract and allowlist at block 26,665,951, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 09:37:31 PST
(17:37:31 UTC); second provider `https://cloudflare-eth.com` agrees on all
values:

- `paused` false, `minProfitBps` 10, `owner()`
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  `swapTargetAllowed(SwapRouter02 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)`
  true.
- weETH→WETH 0.01% `allowedPath` true, 0.05% false, 0.30% false (both
  providers). The 0.05% path is the packed 43 bytes
  `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`
  (weETH `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee`, fee 500, WETH
  `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`), with
  `keccak256(path)` =
  `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`.
- wstETH→WETH 0.01% true (0.05% and 0.30% false); cbETH→WETH 0.01% and 0.05%
  true (0.30% false), the same 9 results as the earlier reads.

## Method and values

- **Pool comparison and sizing:** for each account the first-call repay is the
  smallest of Aave's 50% close factor above health 0.95, the $5,000,000 policy
  per-trade cap, the keeper's depth ceiling (50% of the WETH side of the pool
  used, never below the $10,000 ticket while the pool holds it;
  `DEPTH_SHARE_BPS` default 5,000 in `src/config.ts`, `sizeTrade` and
  `exitDepthUsd` in `src/market.ts`), the Balancer Vault WETH capacity, and the
  seized collateral fitting the position at a 5% bonus. The allowed 0.01% pool
  uses the 0.01% pool's WETH side. The 0.05% case uses the 0.05% pool's WETH
  side, which is what the keeper would read from the route it resolves
  (`exitDepthUsd` reads the last hop's pool). Two comparisons are shown:
  **same size** keeps the 0.01%-sized repay so only the swap fee and price
  impact change; **re-sized** lets the deeper pool raise the first call.
- **Swap fee:** one `quoteExactInputSingle` from weETH to WETH, then one from
  WETH back to weETH with the first output, at the pinned block and the given
  fee tier (100 or 500). Loss bps is
  `(weETH in − weETH back) / weETH in × 10,000`; the one-way swap fee is half
  that, as in [swap-fee-2026-12-19.md](swap-fee-2026-12-19.md). Where the
  reverse leg is capped by the pool's weETH balance (seized amount at or above
  the pool's weETH inventory), the round-trip loss is a pool inventory cap, not
  a fee, and the swap fee is the forward QuoterV2 quote measured against the
  pool `slot0` mid price: fee plus price impact, with no oracle basis.
- **Round-trip cross-check:** across all 28 valid 0.05% round-trip quotes at
  this block (16 same-size and 12 re-sized), round-trip / 2 agrees with
  forward-versus-mid within 0.01 bps; on the 5 valid 0.01% round trips it
  agrees within 0.005 bps. The 0.01% baseline for both targets
  is reverse-capped, so its fee is forward-versus-mid. The 0.05% re-sized quote
  for `0xe83f…bdf6` (1,050.02 weETH) is also reverse-capped against the 987.59
  weETH the 0.05% pool holds, so its fee is forward-versus-mid. The second
  provider returned the exact same 12 calls (amount in, WETH out, weETH back)
  for the two target accounts at the same block: 0 mismatches.
- **Range of the one-way swap fee:** weETH 0.01% baseline 2.4350 to 22.6700 bps
  across 19 accounts with weETH collateral; weETH 0.05% at the same size
  5.6450 to 14.7700 bps; 0.05% re-sized 5.6450 to 15.7200 bps. Every fee is
  above the pool fee because it includes measured price impact where the quote
  method includes it.
- **Network fee:** spot gas price 0.215988206 gwei (n=1 at block 26,665,951).
  The 20-block base fee sample (21 entries, blocks 26,665,932–26,665,951) has
  median 0.228856039 gwei, min 0.205849963 gwei, max 0.242724224 gwei. Spot is
  used for the liquidation net. ETH/USD $1,534.0451 (Aave oracle, n=1).
  Gas cost of one repay = 1,169,527 gas × 0.215988206 gwei × $1,534.0451 =
  **$0.387506**. **Floor:** gas (zero line) = **$0.397506** for every account.
- **Other values:** weETH $1,704.28776423, wstETH $1,921.40468417, cbETH
  $1,759.53119492 (n=1 each at the same block; the second provider agrees on
  all four oracle prices). Live liquidation bonus weETH 7.00%, wstETH 6.00%,
  cbETH 7.50%; the 5% bonus asked for is applied to the debt repaid. Slippage
  reserve 30 bps (`SLIPPAGE_BPS` default 30 in `src/config.ts`). Contract floor
  `minProfitBps` 10. Flash fee 0 bps.
- **Net formula:** net = 5% bonus − swap fee − 30 bps slippage − network fee −
  flash fee (0). Bonus USD = repay × 500 / 10,000; slippage USD = repay × 30 /
  10,000; swap fee USD = seized collateral USD × one-way fee bps / 10,000,
  where seized collateral USD = repay × 1.05.

## Extra net on the nearest two weETH accounts

All values at block 26,665,951, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 09:37:31–09:38:46 PST
(17:37:31–17:38:46 UTC); second provider `https://cloudflare-eth.com` matches
all target quotes, both weETH pools, all prices and the contract reads
(0 mismatches). Gas is $0.387506 and the floor is $0.397506 for every row.

| Account | Pool used | First-call repay (USD) | Binds | Seized weETH | Swap fee (bps) | Swap fee method | Swap fee (USD) | 5% bonus (USD) | 30 bps slippage (USD) | Network fee (USD) | Net after fees (USD) | Extra net vs allowed 0.01% (USD) |
| --- | --- | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xe83f…bdf6` | allowed 0.01% | $1,214,623.65 | weETH 0.01% depth | 748.32 | 16.1600 | forward vs mid (reverse capped) | $2,060.97 | $60,731.18 | $3,643.87 | $0.387506 | $55,025.95 | baseline |
| `0xe83f…bdf6` | 0.05%, same size | $1,214,623.65 | weETH 0.01% depth | 748.32 | 11.8200 | round-trip halved (RT 23.6400, mid 11.8300) | $1,507.47 | $60,731.18 | $3,643.87 | $0.387506 | $55,579.45 | **+$553.50** |
| `0xe83f…bdf6` | 0.05%, re-sized | $1,704,316.12 | 50% close factor | 1,050.02 | 14.5900 | forward vs mid (reverse capped) | $2,610.93 | $85,215.81 | $5,112.95 | $0.387506 | $77,491.54 | **+$22,465.59** |
| `0x47f6…5292` | allowed 0.01% | $863,561.14 | 50% close factor | 532.03 | 11.7800 | forward vs mid (reverse capped) | $1,068.14 | $43,178.06 | $2,590.68 | $0.387506 | $39,518.85 | baseline |
| `0x47f6…5292` | 0.05%, same size and re-sized | $863,561.14 | 50% close factor | 532.03 | 9.8500 | round-trip halved (RT 19.7000, mid 9.8600) | $893.14 | $43,178.06 | $2,590.68 | $0.387506 | $39,693.85 | **+$175.00** |

The two comparisons:

- **`0xe83f…bdf6`: extra net +$22,465.59 per liquidation when the 0.05% pool
  is used and the keeper re-sizes to it; +$553.50 if the size is held at the
  current 0.01% first call.** Of the re-sized extra, $553.50 is the lower swap
  fee at the same size and $21,912.09 is the larger first call the deeper pool
  allows: repay rises from $1,214,623.65 to $1,704,316.12 (the 50% close
  factor binds instead of the 0.01% pool depth), with bonus +$24,484.62,
  slippage +$1,469.08 and swap fee +$1,103.46 against the allowed baseline.
  The 0.05% re-sized swap quote is 1,050.02 weETH in, above the 987.59 weETH
  the pool holds; the reverse leg returns 986.45 weETH (the pool inventory
  cap), so the fee is the forward quote against mid (14.5900 bps) and not a
  round-trip.
- **`0x47f6…5292`: extra net +$175.00 per liquidation.** The 50% close factor
  binds at the same repay in both pools ($863,561.14), so the whole extra is
  the lower swap fee: 11.7800 bps at 0.01% (forward against mid) falls to
  9.8500 bps at 0.05% (round-trip halved; forward against mid is 9.8600 bps).

Context across the other weETH holders at the same block and source, same
size: the 0.05% pool adds net on 15 of the 19 hot accounts with weETH
collateral, but **loses net on 4 of the 16 weETH-only accounts** at the current
first-call sizes: `0xb9ab…01f2` −$38.80 (5.6450 bps vs 2.4350 bps),
`0x525f…47f2` −$39.97 (5.6700 vs 2.4950), `0xba48…7d7d` −$46.00 (5.8200 vs
2.8200) and `0xe264…f8ee` −$54.88 (7.1550 vs 5.7950). For those small trades
the 1 bp pool's fee plus impact is cheaper than the 0.05% pool's 5 bps fee.
The 0.05% pool is not a blanket replacement: the keeper must pick it per
account (the two nearest weETH accounts and the larger weETH accounts gain;
the four small ones lose today). Re-sized extras on the other large weETH-only
accounts: `0xbc81…a9e7` +$31,388.43, `0xee28…1268` +$31,388.43, `0x1b57…7881`
+$31,388.43 (Vault capacity binds at $1,905,532.83).

## The exact owner transaction

`setPathAllowed` is owner-only (`contracts/FlashLiquidator.sol` line 283:
`if (msg.sender != owner) revert NotOwner();`). The owner at this block is
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`. This is the exact call:

| Field | Value |
| --- | --- |
| Chain ID | 1 (Ethereum mainnet) |
| Type | 2 (EIP-1559) |
| From | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (contract `owner()`) |
| To | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (FlashLiquidator) |
| Nonce | 19 (read at block 26,665,951; both providers agree) |
| Value | 0 wei |
| Gas limit | 47,090 (owner `eth_estimateGas` at block 26,665,951; both providers agree) |
| Max fee per gas | 259,185,136 wei = 0.259185136 gwei (owner `estimateFeesPerGas`; both providers agree) |
| Max priority fee per gas | 3,554 wei = 0.000003554 gwei (owner `estimateFeesPerGas`; both providers agree) |
| Function | `setPathAllowed(bytes path, bool allowed)` (selector `0x24b4bc43`) |
| `path` | `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2` |
| `allowed` | `true` |
| `keccak256(path)` | `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e` |
| Calldata | `0x24b4bc4300000000000000000000000000000000000000000000000000000000000000400000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000002bcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2000000000000000000000000000000000000000000` |
| Event on success | `PathAllowedChanged(0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e, true)` |

Static check at the same pinned block 26,665,951, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 09:42:12 PST
(17:42:12 UTC): `eth_call` with this calldata from the owner returns `0x` (no
revert); the same call from the operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` and from a random address
`0x0000000000000000000000000000000000000001` both revert with
`0x30cd7471`, which is `NotOwner()`. The operator key cannot do this job; the
owner key is required.

The allowlist script `scripts/allow-paths.ts` builds its list from
`SWAP_PATHS` in `src/flash.ts`, which had 16 paths and did **not** include
`weETH → WETH, 0.05%` at the m177 read. So `CHAIN_ID=1 npm run allow:paths`
would not list or send this path then; the owner transaction had to be sent
from the owner key with the fields above. m185 later added the
`weETH → WETH, 0.05%` entry to `SWAP_PATHS` behind the off-by-default
`WEETH_DEEPER_POOL` flag, so `allow:paths` now lists it as a pending path on
chain 1.

## Gas cost in dollars

- **Gas units:** 47,090 (n=1, `eth_estimateGas` from the owner at block
  26,665,951; `https://ethereum-rpc.publicnode.com` and
  `https://cloudflare-eth.com` both return `0xb7f2` = 47,090).
- **Pinned fee:** `estimateFeesPerGas` max fee 0.259185136 gwei, tip
  0.000003554 gwei (n=1, both providers identical). This is the repo's rule
  for owner scripts (`gasCostAtMaxFee` in `src/send-fees.ts`: gas ×
  `maxFeePerGas`).
- **Cost at the pinned max fee:** 47,090 gas × 0.259185136 gwei =
  0.00001220502805424 ETH; at ETH/USD $1,534.0451 (Aave oracle, n=1) this is
  **$0.018723**.
- **Cost at spot gas:** 47,090 gas × 0.215988206 gwei (spot `eth_gasPrice`,
  n=1) = 0.000010170884620540 ETH = **$0.015603**. The 20-block base fee
  sample (21 entries, blocks 26,665,932–26,665,951) has median 0.228856039
  gwei, min 0.205849963 gwei, max 0.242724224 gwei. The pinned max fee figure
  $0.018723 is the one used for payback; the spot figure is $0.015603.
- **Owner can pay:** owner balance at block 26,665,951 is
  0.000182879385719561 ETH = **$0.280545** (both providers agree). That covers
  the pinned cost $0.018723 about 15.0 times; the cost is 6.67% of the
  balance. No funding transaction is needed for the owner.

## Payback in days

Payback = owner transaction gas cost ÷ extra net per liquidation, stated at
one such liquidation per day; liquidations to break even = the same ratio.
Owner transaction cost is $0.018723 (pinned max fee, above).

| Account | Extra net per liquidation (USD) | Payback (days at one liquidation per day) | Payback (seconds) | Liquidations to break even |
| --- | ---: | ---: | ---: | ---: |
| `0xe83f…bdf6` (re-sized, headline) | +$22,465.59 | 0.0000008334 days | 0.07 s | 0.0000008334 of one liquidation |
| `0xe83f…bdf6` (fee only, same size) | +$553.50 | 0.00003383 days | 2.92 s | 0.00003383 of one liquidation |
| `0x47f6…5292` (same size and re-sized) | +$175.00 | 0.00010699 days | 9.24 s | 0.000107 of one liquidation |

The owner transaction is paid back by the first such liquidation, in less than
10 seconds of extra net for either account. At spot gas $0.015603 the payback
figures are smaller by the same 0.8334 ratio. This is a read-only projection:
the extra net is measured from QuoterV2 quotes at block 26,665,951 and no
liquidation has happened.

## What the change needs besides the owner key

The owner transaction alone does not make the keeper use the 0.05% pool:

1. **Keeper path list (code change, not an owner transaction):**
   `SWAP_PATHS` in `src/flash.ts` has `weETH → WETH, 0.01%` (fee 100) and no
   `weETH → WETH, 0.05%` (fee 500) entry. Mainnet paths are built from those
   labels (`src/chain-paths.ts`), and `PathAllowlist.resolve` returns the first
   allowed path in list order. If the owner allows the 0.05% path and
   `weETH → WETH, 0.05%` is added after the 0.01% entry, the keeper still
   resolves 0.01%. Adding the entry and selecting the 0.05% path only when it
   gives the higher net (it loses net on the four small weETH accounts above)
   was a code change in `src/flash.ts` (plus `spec/keeper.spec.json` and tests
   that hold the path table). It was not made for this read-only case; m185
   later made it behind the off-by-default `WEETH_DEEPER_POOL` flag, with the
   selector and tests recorded in `docs/CHANGELOG.md` m185. The owner key is
   still required to allow the path on chain 1.
2. **Owner key (needs Chenzo):** the owner key for
   `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` must be used, from the phone
   store or hidden prompt, never in chat or a file. The operator key reverts
   `NotOwner()` in the static check above.
3. **A tracked borrower below health 1.00:** 0 of 95 accounts is at or below
   health 1.00 at block 26,665,951 (nearest 1.000682). No liquidation call is
   allowed today under the acceptance rule, with or without the 0.05% pool.

## Can any account pay today?

**No account can pay today.** 0 of 95 tracked accounts is at or below health
1.00 on the fresh read at block 26,665,951. Every hot account's first call
would clear the $0.397506 floor at its first-call size with the allowed pools.
The 0.05% pool would add $22,465.59 on `0xe83f…bdf6` and $175.00 on
`0x47f6…5292` per liquidation once the owner transaction and the keeper path
change are in place, but it does not change the health blocker. The other
live blockers stand as in section 3 of
[mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md): the keeper signer is
not the live operator, and no tracked borrower is below health 1.00.
