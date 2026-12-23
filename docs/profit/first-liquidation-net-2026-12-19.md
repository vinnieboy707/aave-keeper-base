# First liquidation net at block 26,668,138 for the three nearest accounts - 19 December 2026

[← docs map](../INDEX.md)

Read-only measurement (m207) of what one liquidation would actually pay for the
three nearest accounts to health 1.00:
`0x19647b0e6f6e3776378dac18047148d324472e02`,
`0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` and
`0xe83f596297dc4ebbd97e7e17843716103cddbdf6`. Every number was read from
mainnet at one pinned block, 26,668,138, with three RPC hosts. No key was
read, no transaction was sent, no database row was written, and no money
path, swap path, keeper code or test was changed.

**Two corrections to earlier profit docs.** All three accounts are in Aave V3
eMode category 1, "ETH correlated". Aave uses the eMode category liquidation
bonus of 1.00% for their collateral, not the reserve bonus (wstETH 6.00%,
weETH 7.00%). Aave also keeps a liquidation protocol fee from the bonus
collateral: 20% of the bonus for wstETH and 10% for weETH. Earlier docs (m186,
m193, m196) assumed a 5% bonus and did not model eMode or the protocol fee.
Their nets are not the live outcome for these accounts. The numbers below use
the live eMode bonus and subtract the protocol fee.

## Answer in brief

At block 26,668,138 (stamped 2026-12-19 16:55:59 PST) none of the three
accounts can be liquidated now: health is above 1.00 for all three, and 0 of
the 95 watched accounts are at or below 1.00. When health falls below 1.00,
one liquidation at the 50% close factor pays above zero net for all three at
this block's prices and pool state. The weETH account pays at either the 50%
size or the smaller keeper depth-limited size; the keeper would send the
smaller one.

All values are USD at the live Aave oracle, the live pool fee and depth, the
Balancer flash fee, and gas at 30 gwei for 1,169,527 gas units priced with
the live ETH/USD read ($1,563.02). "Net after gas" is the net bonus after the
Aave protocol fee and the pool swap fee, minus gas. "Floor" is gas (zero line)
($54.8498227462), the minimum net after gas that `src/profit-floor.ts`
accepts. "Net after the floor" is the surplus above the floor (net after gas
minus the floor), so it counts gas twice relative to profit before gas. "With
30 bps slippage" also holds back the 30 bps `SLIPPAGE_BPS` reserve on repay.

| Account | Collateral | Health now | 50% repay (USD) | Bonus at live 1.00% (USD) | Aave protocol fee (USD) | Pool swap fee (USD) | Flash fee (USD) | Gas (USD) | Floor (USD) | Net after gas (USD) | Net after the floor (USD) | With 30 bps slippage (USD) | Pays above zero net? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | wstETH | 1.0006659987190911 | 858,380.54512993 | 8,583.8054512993 | 1,716.76109025 | 90.34958332269906 | 0 | 54.8398227462 | 54.8498227462 | 6,721.854954971097 | 6,667.005132224897 | 4,091.8634968351075 | yes |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | wstETH | 1.0006741708376539 | 1,389,064.44000542 | 13,890.644400054201 | 2,778.12888001 | 150.0380206295448 | 0 | 54.8398227462 | 54.8498227462 | 10,907.637676674212 | 10,852.787853928012 | 6,685.594533911753 | yes |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | weETH | 1.0007976457664087 | 1,736,535.6053772 | 17,365.356053772 | 1,736.53560537 | 3,755.147330942069 | 0 | 54.8398227462 | 54.8498227462 | 11,818.833294711718 | 11,763.983471965517 | 6,554.376655833918 | yes |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` at the keeper depth cap | weETH | 1.0007976457664087 | 1,245,031.81643708 | 12,450.318164370801 | 1,245.03181643 | 1,966.9018698693264 | 0 | 54.8398227462 | 54.8498227462 | 9,183.544655324338 | 9,128.694832578138 | 5,393.599383266898 | yes |

The last row is the size the keeper's own depth cap would choose: 50% of the
WETH side of the allowlisted weETH/WETH 0.01% pool (`DEPTH_SHARE_BPS` 5000).
The 50% close-factor debt for that account is larger than the cap, so both
sizes are shown for it.

The quoted-route check agrees on the sign. It replaces the modelled swap fee
with a fresh Uniswap V3 QuoterV2 forward quote of exactly the collateral the
liquidator receives after the Aave protocol fee. WETH out minus repay is
$5,972.013257392449 (A), $9,660.313832838554 (B), $10,203.353045745986 (C at
50%) and $8,040.133749365807 (C at the keeper cap) before gas. After gas and
the floor the surplus is $5,862.323611900049, $9,550.624187346153,
$10,093.663400253585 and $7,930.444103873407.

## What was read, n, window, source and time

Head block 26,668,138, hash
`0x03b6a03f5fb7b3915079c899e5961369c2847c59a16d5db33792646e3c4b6f1f`,
stamped 2026-12-20 00:55:59 UTC (2026-12-19 16:55:59 PST). All reads below use
that pinned block. The probe started at 16:56:10.187 PST (00:56:10.187 UTC)
and finished at 17:00:04.077 PST (01:00:04.077 UTC). Three hosts were used:
primary `https://ethereum-rpc.publicnode.com`, second `https://eth.drpc.org`,
third `https://cloudflare-eth.com`. Result: 0 failed reads and 0 cross-host
mismatches across prices, reserve configs, Pool configs, flash fee, contract
state, path allowlist, pools, target data, watchlist health and every quote.
California time is PST (UTC−8) on this date.

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| Head block, block timestamp, spot gas price and priority fee | 1 block, 3 gas reads | one block | 3 hosts | 26,668,138 | 2026-12-19 16:56:10 PST (block stamped 16:55:59 PST) | 2026-12-20 00:56:10 UTC |
| Aave oracle prices (WETH, wstETH, weETH, cbETH) | 4 prices | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via 3 hosts | 26,668,138 | 2026-12-19 16:56:10 to 16:56:11 PST | 2026-12-20 00:56:10 to 00:56:11 UTC |
| Base fee sample (`eth_feeHistory`) | 21 base-fee entries | blocks 26,668,119 to 26,668,139 (about 4.2 minutes) | 3 hosts | 26,668,138 | 2026-12-19 16:56:10 PST | 2026-12-20 00:56:10 UTC |
| Reserve configuration (`getConfiguration`, data provider rates) for WETH, wstETH, cbETH, weETH | 4 reserves | head block | data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` and Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` via 3 hosts | 26,668,138 | 2026-12-19 16:56:11 to 16:56:13 PST | 2026-12-20 00:56:11 to 00:56:13 UTC |
| Balancer flash fee (collector) and Vault WETH balance | 2 reads | head block | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` via 3 hosts | 26,668,138 | 2026-12-19 16:56:13 PST | 2026-12-20 00:56:13 UTC |
| FlashLiquidator state (`paused`, `minProfitBps`, `owner`, `operator`, `swapTargetAllowed(router)`) and runtime code | 5 state reads, 1 code read | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via 3 hosts | 26,668,138 | 2026-12-19 16:56:13 to 16:56:14 PST | 2026-12-20 00:56:13 to 00:56:14 UTC |
| Swap path allowlist (wstETH, weETH, cbETH at 100, 500 and 3000 bps) | 9 paths | head block | contract via 3 hosts | 26,668,138 | 2026-12-19 16:56:14 to 16:56:15 PST | 2026-12-20 00:56:14 to 00:56:15 UTC |
| Uniswap V3 pools (wstETH, weETH, cbETH at fee tiers 100, 500, 3000: WETH balance, collateral balance, `liquidity`, `slot0`, `fee()`) | 9 pools | head block | factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via 3 hosts | 26,668,138 | 2026-12-19 16:56:15 to 16:57:23 PST | 2026-12-20 00:56:15 to 00:57:23 UTC |
| 95-account watchlist (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 22 hot at or below 1.02, 0 at or below 1.00 | one block | Pool and oracle via 3 hosts | 26,668,138 | 2026-12-19 16:57:23 to 16:58:27 PST | 2026-12-20 00:57:23 to 00:58:27 UTC |
| Target account data and reserve balances (WETH debt plus wstETH or weETH collateral) | 3 accounts, 6 reserve reads | head block | Pool, data provider, aToken and variable debt token balances via 3 hosts | 26,668,138 | 2026-12-19 16:58:27 to 16:58:31 PST | 2026-12-20 00:58:27 to 00:58:31 UTC |
| eMode state (user eMode, category 1 config, reserve IDs, bitmaps, account LTV and LT check) | 3 accounts, 4 reserve IDs | head block | Pool via 3 hosts | 26,668,138 | 2026-12-19 16:58:31 to 16:59:44 PST | 2026-12-20 00:58:31 to 00:59:44 UTC |
| Uniswap V3 QuoterV2 quotes (collateral to WETH forward, then WETH back to collateral) | 12 quote results (fee 100 on 9 scenario records covering 7 distinct sizes, fee 500 on the 3 weETH sizes), 0 failed | head block | QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` via 3 hosts | 26,668,138 | 2026-12-19 16:59:44 to 17:00:04 PST | 2026-12-20 00:59:44 to 01:00:04 UTC |

Supporting reads, same chain and hosts, a few minutes earlier: the Pool
implementation address `0x4295Fe69b3e978Eb511e4558B4407AD871612fCb` and
`POOL_REVISION` 12 at block 26,668,068, read 2026-12-19 16:42:02 PST; the
weETH reserve ID 28 rechecked at block 26,668,077, read 16:48:24 PST; the
packed reserve configurations decoded at block 26,668,077, read 16:51:48 PST
and rechecked on three hosts at 16:52:19 PST. The implementation matches the
Aave address book `POOL_IMPL` for Aave V3 Ethereum.

The Aave rules used below come from the published Aave V3 source:
`LiquidationLogic.sol`
(https://raw.githubusercontent.com/aave/aave-v3-origin/main/src/contracts/protocol/libraries/logic/LiquidationLogic.sol)
for the eMode bonus selection, the close factor, the collateral seized and the
liquidation protocol fee, and `ReserveConfiguration.sol`
(https://raw.githubusercontent.com/aave/aave-v3-core/master/contracts/protocol/libraries/configuration/ReserveConfiguration.sol)
for the packed bit layout. The on-chain values come from the reads above.

## Gas, flash fee and contract state at the read block

| Item | Value | Source and time |
| --- | --- | --- |
| Gas assumption | 30 gwei, 1,169,527 gas units | task-fixed price; units from `m100_mainnet_result.json` (`gas_price.gas_units`, simulated repay at block 26,654,592, 2026-12-17 19:37:14 PST) |
| Gas in ETH | 0.03508581 ETH | 1,169,527 x 30 gwei |
| ETH/USD | $1,563.02 (raw 156302000000, 8 decimals) | Aave oracle via 3 hosts, block 26,668,138, 2026-12-19 16:56:10 to 16:56:11 PST |
| Gas in USD | 54.8398227462 | 0.03508581 x 1,563.02 |
| Profit floor | 54.8498227462 | gas (zero line), per `src/profit-floor.ts` |
| Live spot gas price (context) | 0.045313571 gwei | 3 hosts, block 26,668,138, 2026-12-19 16:56:10 PST |
| Base fee over the last 21 blocks (context) | min 0.039320448, median 0.044431534, max 0.047455929 gwei | 3 hosts, blocks 26,668,119 to 26,668,139, 2026-12-19 16:56:10 PST |
| Priority fee read | 1428 wei | 3 hosts, block 26,668,138, 2026-12-19 16:56:10 PST |
| Balancer flash fee | 0 bps, $0 | collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, block 26,668,138, 2026-12-19 16:56:13 PST |
| Balancer Vault WETH balance | 1,238.194316379948570235 WETH = $1,935,322.480388187 | Vault, block 26,668,138, 2026-12-19 16:56:13 PST |
| FlashLiquidator `paused` | false | contract, block 26,668,138, 2026-12-19 16:56:13 to 16:56:14 PST |
| FlashLiquidator `minProfitBps` | 10 (0.10% of the debt covered) | contract, same read |
| FlashLiquidator `operator` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | contract, same read |
| FlashLiquidator `owner` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | contract, same read |
| Router `swapTargetAllowed(0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)` | true | contract, same read |
| Runtime code | 7,678 bytes, keccak256 `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | contract, block 26,668,138, 2026-12-19 16:56:13 to 16:56:14 PST |

The 30 gwei gas price is the task's conservative assumption. At the live spot
price read at the same block (0.045313571 gwei), one repay of 1,169,527 gas
would cost 0.000052995444750917 ETH = $0.0828329400545783; using the base fee
median over the last 21 blocks (0.044431534 gwei) it would cost
$0.08122058163005863, and using the maximum (0.047455929 gwei)
$0.08674915782054175. Gas is not a material term at either price.

## Live bonus: eMode category 1 at 1.00%, then the Aave protocol fee

| Account | User eMode | Collateral | Collateral reserve eMode category | Category bonus (bps) | Reserve bonus (bps) | Bonus Aave uses | Protocol fee on the bonus (bps) | Effective bonus to liquidator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x1964...72e02` (A) | 1 | wstETH (reserve ID 1) | 1 | 10100 (1.00%) | 10600 (6.00%) | 10100 (1.00%) | 2000 (20% of bonus) | 0.80% |
| `0x08fc...54e8f` (B) | 1 | wstETH (reserve ID 1) | 1 | 10100 (1.00%) | 10600 (6.00%) | 10100 (1.00%) | 2000 (20% of bonus) | 0.80% |
| `0xe83f...bdf6` (C) | 1 | weETH (reserve ID 28) | 1 | 10100 (1.00%) | 10700 (7.00%) | 10100 (1.00%) | 1000 (10% of bonus) | 0.90% |

eMode category 1 "ETH correlated", read at block 26,668,138 on three hosts:
LTV 9300 (93.00%), liquidation threshold 9500 (95.00%), liquidation bonus
10100 (1.00%), collateral bitmap 2952790659 (bits 0, 1, 7, 9, 28, 29 and 31:
WETH 0, wstETH 1, cbETH 7, weETH 28), borrowable bitmap 1 (WETH 0 only). The
three accounts report eMode 1, LTV 9300 and liquidation threshold 9500, which
match the category and not the reserve thresholds (wstETH 8200, weETH 8100).
For the collateral reserves, the packed Pool configuration gives wstETH
liquidation bonus 10600, protocol fee 2000, reserve factor 10000; weETH bonus
10700, protocol fee 1000, reserve factor 10000; cbETH bonus 10750, protocol
fee 1000. WETH bonus 10500, protocol fee 2000, reserve factor 1500.

Aave selects the eMode bonus when the user is in eMode and the collateral
reserve belongs to the same category. The protocol fee is taken from the
bonus portion of the collateral, not from the repay. In Aave's
`_calculateAvailableCollateralToLiquidate`, the base collateral is the debt to
cover converted at oracle prices; the collateral amount is the base
multiplied by the bonus; the bonus portion is
`collateralAmount - percentDiv(collateralAmount, liquidationBonus)`; the
protocol fee is `percentMul(bonusPortion, protocolFee)`; the liquidator
receives the rest. `percentMul(x, bps) = (x * bps + 5000) / 10000` and
`percentDiv(x, bps) = (x * 10000 + bps / 2) / bps` in integer wei. For A at the
50% close factor: gross collateral 442.849325173238584921 wstETH, protocol fee
0.876929356778690267 wstETH ($1,716.76109025), collateral to the liquidator
441.972395816459894654 wstETH.

The 1.00% bonus is much smaller than the 5% earlier docs assumed, and the nets
above are smaller for that reason. If an account leaves eMode 1, or if the
category bonus changes, these nets no longer hold. Neither was the case at
this block.

## The three accounts at the read block

Prices read at block 26,668,138 on 3 hosts (Aave oracle, 8 decimals): WETH
$1,563.02, wstETH $1,957.69599568, weETH $1,736.55282577, cbETH
$1,792.76505513.

| Account | Collateral | Health | Collateral units | Collateral USD | WETH debt units | Debt USD | eMode | 50% close factor repay (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` (A) | wstETH | 1.0006659987190911 (raw 1000665998719091088) | 923.698305902150418896 | 1,808,320.47468103 | 1,098.3615630381428 | 1,716,761.09025987 | 1 | 858,380.54512993 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` (B) | wstETH | 1.0006741708376539 (raw 1000674170837653753) | 1,494.7763620412456 | 2,926,317.69840526 | 1,777.4109608391723 | 2,778,128.88001084 | 1 | 1,389,064.44000542 |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` (C) | weETH | 1.0007976457664087 (raw 1000797645766408788) | 2,106.9215188071125 | 3,658,780.51716011 | 2,222.026084601865 | 3,473,071.2107544 | 1 | 1,736,535.6053772 |

Collateral and debt come from the reserve token balances at block 26,668,138,
read 2026-12-19 16:58:27 to 16:58:31 PST on 3 hosts, multiplied by the oracle
prices above. `getUserAccountData` gives collateral base values that match
these: $1,808,320.47468103 (A), $2,926,317.69840526 (B),
$3,658,780.51716011 (C). It gives debt base values $1,716,761.09025988 (A),
$2,778,128.88001085 (B), $3,473,071.21075441 (C); the debt USD column is the
debt wei times the oracle price, which differs from the base-currency value by
one base unit ($0.00000001).

Health equals collateral USD x 0.95 / debt USD, the 95.00% eMode liquidation
threshold. All three are above 1.00, so no liquidation call can succeed now:
Aave reverts when the health factor is not strictly below 1.00
([docs/LIQUIDATION.md](../LIQUIDATION.md), row AAV-03). The 95-account watch
at this block checked 95 accounts with 0 failed reads, 22 at or below 1.02,
and 0 at or below 1.00. The next two after the three targets are
`0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` (health 1.0007993310630585, debt
$1,759,772.90748451) and `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` (health
1.000838547641643, debt $1,564,723.46912775).

## Limits on the size of one call

| Limit | A | B | C |
| --- | --- | --- | --- |
| 50% close factor (USD) | 858,380.54512993 | 1,389,064.44000542 | 1,736,535.6053772 |
| Collateral at 1.00% bonus, 100/101 of collateral USD | 1,790,416.3115653761 | 2,897,344.2558467924 | 3,622,554.967485258 |
| Allowlisted pool depth ceiling, 50% of the pool's WETH side | 2,482,622.3602910256 | 2,482,622.3602910256 | 1,245,031.8164370917 |
| Balancer Vault WETH capacity | 1,935,322.480388187 | 1,935,322.480388187 | 1,935,322.480388187 |
| $5M policy cap | 5,000,000 | 5,000,000 | 5,000,000 |
| Binding limit for the keeper first call | 50% close factor | 50% close factor | pool depth ceiling |

The 50% close factor is exact from Aave's formula. For health in (0.95, 1.00)
and both the total debt and total collateral above 2000 base units (they are):
`maxDebt = percentMul(totalDebtBase, 5000)` converted back to WETH debt wei
at the debt price, or to the whole reserve debt if that is smaller. Here WETH
is the only debt, so the 50% close factor is half of the WETH debt, rounded
half up in base currency. For C, the keeper's depth cap makes the first call
smaller than the 50% close factor: $1,245,031.81643708 (796.5552689262389
WETH), half of the $2,490,063.6328741834 WETH side of the allowlisted pool.
The 50% close-factor size for C is still below the Balancer Vault capacity.

## Pools and depth at the read block

Read at block 26,668,138, 2026-12-19 16:56:15 to 16:57:23 PST on 3 hosts.
Path allowlist reads at 16:56:14 to 16:56:15 PST say the only allowed exit
for wstETH is fee tier 100 (500 and 3000 are false on all 3 hosts), and the
only allowed exit for weETH is fee tier 100 (500 and 3000 are false on all 3
hosts). cbETH allows 100 and 500, not 3000; no target holds cbETH.

| Pool | Fee tier | Allowlisted on 3 hosts | Collateral balance | WETH balance | WETH side USD | liquidity | tick | sqrtPriceX96 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wstETH/WETH `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 100 (0.01%) | true | 3,950.541402452644736060 wstETH | 3,176.699415606998408069 | 4,965,244.720582051 | 111677456214776686731526941 | 2242 | 88627373964775187463763641120 |
| wstETH/WETH `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 500 (0.05%) | false | 121.610337358681544114 wstETH | 137.187221327843395577 | 214,426.37067984577 | 33628438418788650770155 | 2245 | 88642144437382813310215267401 |
| weETH/WETH `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 (0.01%) | true | 411.262814829979013115 weETH | 1,593.110537852480031448 | 2,490,063.6328741834 | 519117980724812657131062 | -1044 | 75201308913886017695778964245 |
| weETH/WETH `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 (0.05%) | false | 986.686352122026390049 weETH | 3,753.286918290073722846 | 5,866,462.51902575 | 1151854451583096908410940 | -1042 | 75206362672617534531919226869 |

The weETH/WETH 0.01% pool holds 411.262814829979013115 weETH, so it cannot
return more than 411.26 weETH. Where the seized weETH is larger than that, the
reverse leg of the round-trip quote is capped and the swap fee is measured
forward against the pool's mid price from `sqrtPriceX96` instead. The 0.05%
weETH pool is deeper (5,866,462.51902575 WETH side) but it is not on the
swap path allowlist at this block, so the keeper cannot use it.

## One liquidation at 50% close factor: exact units

All values at block 26,668,138 with the reads and times in the tables above.
C is shown at the exact 50% close-factor size and at the keeper depth cap.

| Line | A close50 (wstETH) | B close50 (wstETH) | C close50 (weETH) | C keeper cap (weETH) |
| --- | --- | --- | --- | --- |
| Debt covered (WETH wei) | 549180781519072052820 | 888705480419591559928 | 1111013042300936648283 | 796555268926238947678 |
| Debt covered (WETH units) | 549.1807815190721 | 888.7054804195916 | 1,111.0130423009366 | 796.5552689262389 |
| Debt covered (USD) | 858,380.54512993 | 1,389,064.44000542 | 1,736,535.6053772 | 1,245,031.81643708 |
| Gross collateral seized at 1.00% (units) | 442.8493251732386 | 716.6358247150482 | 1,009.9899844125329 | 724.1254719929894 |
| Gross collateral seized (USD) | 866,964.35058123 | 1,402,955.08440548 | 1,753,900.96143098 | 1,257,482.13460146 |
| Gross bonus at 1.00% (USD) | 8,583.8054512993 | 13,890.644400054201 | 17,365.356053772 | 12,450.318164370801 |
| Aave protocol fee (bps of bonus, USD) | 2000, 1,716.76109025 | 2000, 2,778.12888001 | 1000, 1,736.53560537 | 1000, 1,245.03181643 |
| Protocol fee (collateral units) | 0.876929356778690267 | 1.419080841019897488 | 0.999990083576765156 | 0.716955912864346034 |
| Collateral to liquidator after fee (units) | 441.9723958164599 | 715.2167438740283 | 1,008.9899943289561 | 723.4085160801252 |
| Collateral to liquidator after fee (USD) | 865,247.58949097 | 1,400,176.95552547 | 1,752,164.4258256 | 1,256,237.10278502 |
| Net bonus after protocol fee (USD) | 6,867.044361039996 | 11,112.515520049958 | 15,628.820448399987 | 11,205.286347939866 |
| Allowlisted pool (fee tier) | wstETH/WETH 0.01% | wstETH/WETH 0.01% | weETH/WETH 0.01% | weETH/WETH 0.01% |
| One-way swap fee (bps) | 1.04420497 | 1.071564705 | 21.43147798 | 15.65709105 |
| Swap fee (USD) | 90.34958332269906 | 150.0380206295448 | 3,755.147330942069 | 1,966.9018698693264 |
| Flash fee (0 bps, USD) | 0 | 0 | 0 | 0 |
| Profit before gas (USD) | 6,776.694777717297 | 10,962.477499420413 | 11,873.673117457918 | 9,238.384478070539 |
| Gas (USD) | 54.8398227462 | 54.8398227462 | 54.8398227462 | 54.8398227462 |
| Net after gas (USD) | 6,721.854954971097 | 10,907.637676674212 | 11,818.833294711718 | 9,183.544655324338 |
| Floor (USD, gas (zero line)) | 54.8498227462 | 54.8498227462 | 54.8498227462 | 54.8498227462 |
| Net after the floor (USD) | 6,667.005132224897 | 10,852.787853928012 | 11,763.983471965517 | 9,128.694832578138 |
| 30 bps slippage reserve on repay (USD) | 2,575.14163538979 | 4,167.193320016259 | 5,209.6068161316 | 3,735.09544931124 |
| With 30 bps slippage, net after floor (USD) | 4,091.8634968351075 | 6,685.594533911753 | 6,554.376655833918 | 5,393.599383266898 |

The modelled one-way swap fee is the round-trip loss divided by two where the
reverse quote is valid (wstETH cases): A round trip 2.08840994 bps, B round
trip 2.14312941 bps. For weETH the round trip is capped by the pool's weETH
balance, so the one-way fee is the forward quote against the pool mid. The
C keeper cap row is the first call the keeper's depth cap allows; the C
close50 row is the full 50% close-factor debt requested.

## Quoted-route realization

Fresh QuoterV2 forward quotes of the collateral received after the protocol
fee, on the allowlisted 0.01% pools, at block 26,668,138, read 2026-12-19
16:59:44 to 17:00:04 PST on 3 hosts. All three hosts returned the same quote
outputs for every size.

| Line | A close50 | B close50 | C close50 | C keeper cap |
| --- | --- | --- | --- | --- |
| Collateral in (units) | 441.9723958164599 wstETH | 715.2167438740283 wstETH | 1,008.9899943289561 weETH | 723.4085160801252 weETH |
| Forward WETH out (units) | 553.0015984359269 | 894.8860243875694 | 1,117.541015740647 | 801.6992426113843 |
| Pool mid WETH out from `sqrtPriceX96` (units) | 553.0593523118131 | 894.9819329752874 | 1,119.9412152906905 | 802.9564388190284 |
| Forward output vs pool mid (bps) | 1.0442618 | 1.07162596 | 21.43147798 | 15.65709105 |
| Reverse WETH back to collateral (units) | 441.8800938617759 | 715.0634636697578 | capped | capped |
| Round trip (bps) | 2.08840994 | 2.14312941 | 5,927.71824544 (invalid) | 4,320.09514251 (invalid) |
| One-way fee used (bps), method | 1.04420497, round-trip halved | 1.071564705, round-trip halved | 21.43147798, forward vs pool mid | 15.65709105, forward vs pool mid |
| Ticks crossed | 1 | 1 | 0 | 0 |
| Forward WETH out (USD) | 864,352.5583873225 | 1,398,724.7538382586 | 1,746,738.958422946 | 1,253,071.9501864458 |
| Forward WETH out minus repay (USD, before gas) | 5,972.013257392449 | 9,660.313832838554 | 10,203.353045745986 | 8,040.133749365807 |
| After gas (USD) | 5,917.173434646249 | 9,605.474010092354 | 10,148.513222999785 | 7,985.293926619606 |
| Surplus above the floor (USD) | 5,862.323611900049 | 9,550.624187346153 | 10,093.663400253585 | 7,930.444103873407 |
| Forward output shortfall vs oracle collateral (bps) | 10.344219556556046 | 10.371558262551245 | 30.964373677987343 | 25.195503233880462 |
| Contract floor: 10 bps of repay required (USD) | 858.38054512993 | 1,389.06444000542 | 1,736.5356053772002 | 1,245.0318164370801 |
| Contract floor: quoted profit in wei at $1,563.02 (USD) | 5,972.013257382436 | 9,660.31383282875 | 10,203.353045736196 | 8,040.133749355855 |
| Contract floor pass by quote | true | true | true | true |

The contract requires the profit in WETH to be at least 0.10% of the debt
covered (`minProfitBps` 10). All four 50% or keeper-cap cases clear it by a
wide margin. The quoted output is below the oracle value of the collateral in
every case (shortfall 10.34 to 30.96 bps), which the net figures above absorb
through the swap fee and the 30 bps slippage term. The quoted-route net is
lower than the modelled net because the forward quote already includes the
pool fee and price impact; the modelled net charges only the one-way fee
estimate on the oracle collateral value.

## Target C at 100% close factor, and the weETH 0.05% pool

If health reaches 0.95 or below, the close factor becomes 100% of the chosen
reserve debt (both totals stay above 2000 base units). The same quotes are
taken at that size. The 0.05% weETH pool is shown for context only: it is not
on the swap path allowlist at block 26,668,138.

| Line | A full debt, 0.01% pool | B full debt, 0.01% pool | C full debt, 0.01% pool (allowlisted) | C full debt, 0.05% pool (not allowlisted, context) |
| --- | --- | --- | --- | --- |
| Debt covered (WETH units) | 1,098.3615630381428 | 1,777.4109608391723 | 2,222.026084601865 | 2,222.026084601865 |
| Debt covered (USD) | 1,716,761.09025987 | 2,778,128.88001084 | 3,473,071.2107544 | 3,473,071.2107544 |
| Gross bonus at 1.00% (USD) | 17,167.6109025987 | 27,781.288800108403 | 34,730.712107544 | 34,730.712107544 |
| Protocol fee (USD) | 3,433.52218051 | 5,556.25776002 | 3,473.07121075 | 3,473.07121075 |
| Collateral after fee (units) | 883.944791632918712791 wstETH | 1,430.4334877480478 wstETH | 2,017.9799886579046 weETH | 2,017.9799886579046 weETH |
| Collateral after fee (USD) | 1,730,495.17898195 | 2,800,353.91105092 | 3,504,328.85165119 | 3,504,328.85165119 |
| One-way swap fee (bps) | 1.08845916 | 1.14317736 | 2,888.48386491 | 23.41694624 |
| Swap fee (USD) | 188.3573328898743 | 320.1301191100865 | 1,012,219.7345333052 | 8,206.068032639685 |
| Profit before gas (USD) | 13,545.731389190118 | 21,904.900920969805 | -980,962.0936365154 | 23,051.572864150045 |
| Net after gas (USD) | 13,490.891566443917 | 21,850.061098223607 | -981,016.9334592617 | 22,996.733041403848 |
| Net after the floor (USD) | 13,436.041743697717 | 21,795.211275477406 | -981,071.7832820079 | 22,941.883218657647 |
| With 30 bps slippage, net after floor (USD) | 8,285.758472918105 | 13,460.824635444886 | -991,490.9969142711 | 12,522.669586394446 |
| Forward WETH out (units) | 1,105.9983010338865 | 1,789.7592281699644 | 1,592.8960045771887 | 2,234.336991239579 |
| Forward WETH out (USD) | 1,728,697.4644819852 | 2,797,429.468814218 | 2,489,728.3130742377 | 3,492,313.404047287 |
| Forward WETH out minus repay (USD, before gas) | 11,936.374222115148 | 19,300.588803377934 | -983,342.8976801625 | 19,242.19329288695 |
| Surplus above the floor (USD) | 11,826.684576622747 | 19,190.899157885535 | -983,452.5873256549 | 19,132.50364739455 |
| Contract floor required, 10 bps of repay (USD) | 1,716.7610902598701 | 2,778.12888001084 | 3,473.0712107544005 | 3,473.0712107544005 |
| Contract floor pass by quote | true | true | false | true, but the path is not allowlisted |
| Pays above zero net | yes | yes | no | context only |

For C at full debt the allowlisted 0.01% pool holds only 1,593.110537852480
WETH and the forward quote crosses 12 ticks and returns 1,592.8960045771887
WETH, nearly draining the pool. That is 28.88% below the pool mid value of
the collateral (2,239.8824305813723 WETH), a loss of $983,342.8976801625
before gas. The contract floor check fails, so the call would revert. The
keeper's depth cap prevents that size: the first call would be
$1,245,031.81643708 and pay $9,128.694832578138 after gas and above the floor.

## What health value would make it pay

- No health at or above 1.00 pays, because the liquidation call reverts. At
  this block the three health values are A 1.0006659987190911, B
  1.0006741708376539 and C 1.0007976457664087, so none pays today.
- Between 0.95 and 1.00 (strictly below 1.00, above 0.95) the close factor is
  50%, so one liquidation pays the table numbers for any health in that open
  interval, at this block's prices and pool state: A +$6,667.005132224897, B
  +$10,852.787853928012, C +$11,763.983471965517 at the 50% size, or C
  +$9,128.694832578138 at the keeper depth cap (net after gas and above the
  floor). The net does not fall toward zero as health approaches 1.00: the
  close factor is a constant slice of the debt, and bonus, protocol fee and
  swap fee all scale with it.
- At 0.95 or below the close factor becomes 100% of the chosen reserve debt.
  A and B then pay more: +$13,436.041743697717 and +$21,795.211275477406 net
  after gas and above the floor through the allowlisted wstETH/WETH 0.01%
  pool. C at 100% through the allowlisted weETH/WETH 0.01% pool does not pay:
  modelled net after gas -$981,016.9334592617, above the floor
  -$981,071.7832820079, and -$983,452.5873256549 above the floor on the quoted
  route; the contract floor check fails. With the depth cap in force, C's call
  stays at $1,245,031.81643708 and pays regardless of how far health falls.
- In one line: the health value that makes a liquidation pay is any value
  strictly below 1.000000000000000000 at these prices and pool state, with
  the keeper depth cap in force for C. The only health that stops it paying is
  1.00 or above, where Aave does not allow the call.
- Timing context from m201 ([health-velocity-2026-12-19.md](health-velocity-2026-12-19.md)):
  linear ETAs to 1.00 from the block 26,667,731 read were A 297.67 h, B
  301.31 h, C 346.74 h. Those are linear projections from measured velocity,
  not predictions; this read at block 26,668,138 still shows all three above
  1.00 and 0 of 95 accounts at or below 1.00.

## What still blocks a real send, and what this measurement does not prove

- No account is liquidatable now: 0 of 95 watched accounts at or below 1.00 at
  block 26,668,138 (read 2026-12-19 16:57:23 to 16:58:27 PST on 3 hosts).
- Keeper readiness: the latest recorded status says readiness FAIL 35/40
  because the loaded key is the old operator
  `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not the live operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (docs/STATUS.md section 2;
  readiness read at block 26,664,059, 2026-12-19 03:18:01 to 03:18:03 PST,
  cited in docs/profit/mainnet-gap-2026-12-19.md:91). This run read the live
  operator from chain (0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f) but read no
  secret and did not run readiness, so whether the phone signer is fixed is
  not verified here.
- Not simulated: this probe did not run `eth_call` or a transaction
  simulation of the full FlashLiquidator liquidation. The 1,169,527 gas units
  come from the recorded m100 simulation at block 26,654,592 (2026-12-17
  19:37:14 PST), not from this block. The QuoterV2 quotes are read-only
  quotes at block 26,668,138; a real call also depends on state at the
  execution block (prices, pool liquidity, other liquidations and the exact
  allowlisted path).
- Slippage: 30 bps is the configured `SLIPPAGE_BPS` value, applied here to
  repay. The contract's own floor check is `minProfitBps` 10 of the debt
  covered: $858.38054512993 (A), $1,389.06444000542 (B), $1,736.5356053772002
  (C at 50%) and $1,245.0318164370801 (C at the cap). The quoted routes pass
  it for the 50% and cap cases and fail it for C full debt.
- Read-only: no key was read, no transaction was sent, no database row was
  written, and no keeper code, money path, flag or test was changed.

## Sources

- Chain reads at block 26,668,138 via `https://ethereum-rpc.publicnode.com`,
  `https://eth.drpc.org` and `https://cloudflare-eth.com`: probe output
  `m207_probe.json` (chat workspace), 2026-12-19 16:56:10 to 17:00:04 PST,
  0 failed reads, 0 mismatches.
- Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, data provider
  `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, oracle
  `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, Pool implementation
  `0x4295Fe69b3e978Eb511e4558B4407AD871612fCb` (revision 12), all Aave V3
  Ethereum.
- Aave V3 source: `LiquidationLogic.sol` and `ReserveConfiguration.sol` (links
  in the read section above).
- FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, SwapRouter02
  `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45`, QuoterV2
  `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, Uniswap V3 factory
  `0x1F98431c8aD98523631AE4a59f267346ea31F984`, Balancer Vault
  `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, Balancer collector
  `0xce88686553686DA562CE7Cea497CE749DA109f9F`.
- Repo rules: `src/profit-floor.ts` (floor is gas (zero line) on net after
  gas), `src/config.ts` (`SLIPPAGE_BPS` 30, `DEPTH_SHARE_BPS` 5000),
  [docs/LIQUIDATION.md](../LIQUIDATION.md) row AAV-03 (health must be below
  1.00), `docs/STATUS.md` section 2 (readiness and operator).
