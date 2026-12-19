# m200 profit baseline second-method verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m200). Read-only check. No secret, token or
key was read or printed. No transaction was sent and no database row was
written.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
number names its source and read time. No value below is a zero for a failed
read, and failed reads are named as FAILED.

## 1. Document checked

- Path: `docs/profit/baseline-snapshot-2026-12-19.md`.
- Commit that created it: `e8489e7aa2e2fb84b0f5e11f8063698bcb108e1e`
  (`docs: profit baseline snapshot for 23 hot accounts at block 26,667,356
  (m196)`).
- SHA-256: `fbfce9a4a97290eb563468944d4ef4214e3da3052f9505859cef60d08b86ac48`.
  Source: `sha256sum docs/profit/baseline-snapshot-2026-12-19.md` and
  `git log -- docs/profit/baseline-snapshot-2026-12-19.md` in the clone
  `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave` at commit
  `b0baa19`, read 2026-12-19 14:58 to 14:59 PST (22:58 to 22:59 UTC). The file
  has had one commit, `e8489e7`.
- Claims checked:
  - the largest gap **+$90,418.58** at block 26,667,356, tied by the four
    accounts `0xe37ef305844d71d67b75b2c364b70a802fec9e5d`,
    `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13`,
    `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` and
    `0xca686974913389d42f3c5f61010503daccdb487a`, each with best net $90,418.70
    through wstETH/WETH 0.01% at repay $1,928,561.25 where Balancer Vault WETH
    capacity binds;
  - the smallest gap **+$5,453.48** at
    `0xb9ab2491935fba03920cd66c206aa98a25c501f2`, best net $5,453.60 through
    weETH/WETH 0.01% at repay $116,671.90 where the 50% close factor binds.
    The task wording said "around $5,499"; the doc's own smallest row is
    $5,453.48 and the next row is $5,679.39, so this check recomputes the
    doc's printed smallest row;
  - the shared inputs for those rows: block hash, prices, floor $0.120344,
    gas $0.110344, pool state, allowlist, Vault WETH capacity, reserve
    bonuses and sizing binds.

## 2. Independent recompute setup

- Block: 26,667,356 (hex `0x196d7dc`), the doc's own pinned block, so this
  check tests the doc's inputs and arithmetic. Hash
  `0xe64b5c0b96b10287cbfbfe47db09f5c8e9ed975a013d6f255ed1f441996f5d3f`,
  timestamp 2026-12-19 14:18:59 PST (22:18:59 UTC), `baseFeePerGas`
  `0x39de946` (60,680,518 wei). Hash and timestamp equal the doc and are
  equal raw on both hosts.
- Primary RPC host: `https://cloudflare-eth.com`. Not named in the doc for
  current reads (the doc used `https://ethereum-rpc.publicnode.com` and
  `https://eth.drpc.org`). Read 2026-12-19 15:06:53 to 15:07:44 PST
  (23:06:53 to 23:07:44 UTC), 78 `eth_call` and JSON-RPC requests total, 1
  failed probe named below.
- Secondary RPC host: `https://mainnet.gateway.tenderly.co`. Not named in the
  doc. Read 2026-12-19 15:07:44 to 15:08:20 PST (23:07:44 to 23:08:20 UTC),
  78 requests total, 1 failed probe named below.
- Pool read path, different from the doc's QuoterV2
  `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`:
  - Direct pool state reads (`token0`, `token1`, `fee`, `tickSpacing`,
    `slot0`, `liquidity`, tick bitmap and ticks) and my own BigInt
    exact-input swap simulation, using the formulas in Uniswap v3-core
    `SwapMath`, `SqrtPriceMath`, `TickMath` and `TickBitmap` (the same
    simulator as m176, m188 and m195). No QuoterV2 call was made.
  - Cross-check path: Quoter V1
    `0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6`, `quoteExactInputSingle`,
    selector `0xf7729d43`, on both hosts at the same block.
  - The own simulation and Quoter V1 outputs are equal to the wei on both
    hosts for both legs of both cases (4 of 4 leg comparisons true per host).
- Pinned reads equal raw on both hosts (0 mismatches for all block, price,
  contract, reserve, Vault, pool, account, sizing and quote reads). The fresh
  `eth_gasPrice` value differs by nature because it cannot be pinned to a past
  block; both values are reported in Section 4.
- Failed read, reported FAILED:
  - `getFlashFee(WETH, 1e18)` on the Balancer collector
    `0xce88686553686DA562CE7Cea497CE749DA109f9F` selector `0x96acf774`
    reverted (`rpc 3: execution reverted`) on both hosts. That selector was
    not used. `getFlashLoanFeePercentage()` selector `0xd877845c` succeeded
    on both hosts (raw `0`), matching the doc's flash fee of 0 bps. No other
    read failed.
- Source files and hashes, read 2026-12-19 15:08 to 15:09 PST:
  - `/tmp/m200-verify.mjs`, SHA-256
    `ad3f8096abbdfd30ce6efb49394c55e9f91c2fe7ef86040edc2f5a57880f1a7f`
  - `/tmp/m200-result.json`, SHA-256
    `9a0b8ac517a3e9913d0f604f350fe13692bb07a2c8ef50ef14aa47ba65814a5d`
  - `/tmp/m176-v3sim.mjs`, SHA-256
    `fefe8ada4fe5a52e80c8a9742f24ada3341115b2f15a1f4cd38c62c80dd4e194`
- Contracts: Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, Aave
  oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, Aave data provider
  `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, Uniswap V3 factory
  `0x1F98431c8aD98523631AE4a59f267346ea31F984`, FlashLiquidator
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, Balancer Vault
  `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, wstETH
  `0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0`, weETH
  `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee`, cbETH
  `0xBe9895146f7AF43049ca1c1AE358B0541Ea49704`, WETH
  `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`.

## 3. Chain reads at block 26,667,356

Every value below was equal raw on cloudflare-eth and
mainnet.gateway.tenderly.co (0 mismatches), source `/tmp/m200-result.json`,
read 2026-12-19 15:06:53 to 15:08:20 PST (23:06:53 to 23:08:20 UTC). n = 1
read per value at the pinned block per host, 2 hosts.

Oracle `getAssetPrice`, all equal to the doc's printed prices:

| Asset | Raw price | USD |
| --- | ---: | ---: |
| WETH | `155481335153` | $1,554.81335153 |
| wstETH | `194741709787` | $1,947.41709787 |
| weETH | `172739788615` | $1,727.39788615 |
| cbETH | `178335212849` | $1,783.35212849 |

Reserve config from the data provider matches the doc's live bonuses:
wstETH liquidation bonus 10600 (6.00%), weETH 10700 (7.00%), cbETH 10750
(7.50%); `usageAsCollateralEnabled` true for all three. The snapshot uses the
conservative 5% bonus as the doc states.

Contract state matches the doc: `paused` false, `minProfitBps` 10, `owner()`
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Allowed paths match the doc's
list: wstETH 0.01% true, 0.05% and 0.30% false; weETH 0.01% true, 0.05% and
0.30% false; cbETH 0.01% and 0.05% true, 0.30% false.

Balancer Vault WETH balance `1240381199840364353351` wei =
1,240.3811998403644 WETH = $1,928,561.250499 at the WETH price, matching the
doc's $1,928,561.25. Collector `getFlashLoanFeePercentage` raw `0`, matching
the doc's flash fee of 0 bps.

Pools from the factory `getPool(tokenA, tokenB, fee)` and direct pool reads:

| Pool | Address | `token0` | `token1` | `fee` | `tickSpacing` | `sqrtPriceX96` | tick | `liquidity` | WETH balance (wei) | Collateral balance (wei) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wstETH/WETH 0.01% | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | wstETH | WETH | 100 | 1 | `88627144726386560719291944768` | 2242 | `111678024828620768289929612` | `2853547237994582751852` | `4208785085360374725366` |
| weETH/WETH 0.01% | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | WETH | weETH | 100 | 1 | `75202676432033689379056358643` | -1043 | `519117980724812657131062` | `1583164191818131191541` | `420223052112631502160` |

Derived pool sides: wstETH/WETH 0.01% WETH side 2,853.547237994583 WETH =
$4,436,733.34 and collateral side 4,208.785085360375 wstETH = $8,196,260.04,
matching the doc's table; weETH/WETH 0.01% WETH side 1,583.1641918181312 WETH
= $2,461,524.82 and collateral side 420.2230521126315 weETH = $725,892.41,
matching the doc's table. Both pool addresses match the doc.

Accounts at block 26,667,356, equal raw on both hosts. Reserve tokens: wstETH
aToken `0x0b925ed163218f6662a35e0f0371ac234f9e9371`, weETH aToken
`0xbdfa7b7893081b35fb54027489e2bc7a38275129`, cbETH aToken
`0x977b6fc5de62598b08c85ac8cf2b745874e8b78c`, WETH variable debt token
`0xea51d7853eefb32b6ee06b1c12e6dcca88be0ffe`.

| Account | Health | Health raw | Debt (USD) | WETH debt (wei) | wstETH collateral (wei) | weETH collateral (wei) | cbETH collateral (wei) | Doc debt gap (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011278 | `1011278367330336245` | 5,200,137.45 | `3344541285486904418097` | `2842516248261597043977` | 0 | 0 | -0.004582 |
| `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011429 | `1011429179493997203` | 7,975,477.30 | `5129540012789327771234` | `2001738573851146359917` | `2658895250056266864813` | 0 | -0.000908 |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014086 | `1014086057389416038` | 7,195,335.87 | `4627781116148530012475` | `1129578804253779730934` | `3172960354264246816748` | 0 | -0.002654 |
| `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018793 (raw 1.018793530) | `1018793530298588969` | 52,800,581.66 | `33959434169765814018381` | `7445060819900528763969` | `22801851439744041418537` | `1535079371700904178466` | -0.002444 |
| `0xb9ab2491935fba03920cd66c206aa98a25c501f2` | 1.001223 | `1001223221676097342` | 233,343.79 | `150078329826672531820` | 0 | `142367603315927660717` | 0 | +0.000990 |

The debt gap is recomputed raw debt USD minus the doc's printed cents; every
value rounds to the doc's printed debt. Four health values match the doc's
six-decimal display when rounded. For `0xca68...db487a` the raw health
1.0187935302985889 truncates to the doc's 1.018793 and rounds to 1.018794: a
last-digit display difference of 0.000001 (the raw word is the input used),
and it does not change any net or gap.

## 4. Sizing, quotes, fees and net recompute

Sizing from raw words using the doc's rule: minimum of the Aave 50% close
factor above health 0.95, the $5,000,000 policy cap, the pool depth ceiling
(50% of the pool WETH side, never below the $10,000 ticket while the pool
holds it), the Balancer Vault WETH capacity, and the seized collateral
fitting the position at a 5% bonus. Source `/tmp/m200-result.json`, read
2026-12-19 15:06:53 to 15:08:20 PST.

| Account | 50% close factor (USD) | Policy cap (USD) | Pool depth ceiling (USD) | Vault capacity (USD) | Collateral fit (USD) | Binds | Repay (USD) | Repay (wei) | Seized (USD) | Seized (wei) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| `0xe37e...c9e5d` | 2,600,068.72 | 5,000,000.00 | 2,218,366.67 | 1,928,561.25 | 5,271,966.42 | Balancer Vault capacity | 1,928,561.250499 | `1240381199840364353351` | 2,024,989.313024 | `1039833385071115320632` |
| `0xaaf5...b1fb13` | 3,987,738.65 | 5,000,000.00 | 2,218,366.67 | 1,928,561.25 | 3,712,590.40 | Balancer Vault capacity | 1,928,561.250499 | `1240381199840364353351` | 2,024,989.313024 | `1039833385071115320632` |
| `0x2de2...a4a12` | 3,597,667.93 | 5,000,000.00 | 2,218,366.67 | 1,928,561.25 | 2,095,010.55 | Balancer Vault capacity | 1,928,561.250499 | `1240381199840364353351` | 2,024,989.313024 | `1039833385071115320632` |
| `0xca68...db487a` | 26,400,290.83 | 5,000,000.00 | 2,218,366.67 | 1,928,561.25 | 13,808,227.37 | Balancer Vault capacity | 1,928,561.250499 | `1240381199840364353351` | 2,024,989.313024 | `1039833385071115320632` |
| `0xb9ab...c1f2` | 116,671.90 | 5,000,000.00 | 1,230,762.41 | 1,928,561.25 | 234,214.76 | 50% close factor | 116,671.895495 | `75039164913336265910` | 122,505.490270 | `70919092382763698030` |

The four largest accounts tie at the Vault capacity because each has enough
debt and collateral for the full Vault WETH size, and all four have the same
wstETH/WETH 0.01% pool and prices. The smallest binds on the 50% close factor
because its repayment is below the policy cap, depth ceiling, Vault capacity
and collateral fit. Repay gaps against the doc (recomputed minus printed):
+$0.000499 for each of the four largest, -$0.004505 for the smallest; all
round to the doc's printed cents.

Seized amounts are below both pool inventories (1,039.833385071115 wstETH
against 4,208.785085360375 wstETH held; 70.9190923827637 weETH against
420.2230521126315 weETH held), so both cases use the round-trip loss halved
method as the doc states; no reverse leg is capped. Quote outputs at block
26,667,356, equal to the wei on both hosts:

| Case | Pool | Input (wei) | Quoter V1 forward out (wei) | Quoter V1 back out (wei) | Own simulation forward out (wei) | Own simulation back out (wei) | Sim equals Quoter V1 | One-way fee bps |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| wstETH 0.01%, four largest | `0x1098...7dAa` | `1039833385071115320632` | `1301038507524648002847` | `1039603775900729744714` | equal | equal | true, both legs | 1.104067121146 |
| weETH 0.01%, smallest | `0x202A...49b93` | `70919092382763698030` | `78695484622704992475` | `70884507892733329929` | equal | equal | true, both legs | 2.438306023694 |

Each simulated leg crossed 0 ticks in 1 step (no bitmap scan needed), and the
simulation bit-for-bit equals Quoter V1. The doc's printed fee bps are 1.1041
and 2.4383; fee gaps are -0.000033 bps and +0.000006 bps, both inside the
0.00005 bps tolerance.

Gas and floor use the doc's stated inputs so gas time drift does not distort
the net: 1,169,527 gas at 0.060682159 gwei (60,682,159 wei) and WETH
$1,554.81335153 gives gas **$0.110344207** and floor gas plus $0.01 =
**$0.120344207**, matching the doc's $0.110344 and $0.120344. Fresh
`eth_gasPrice` read separately (not pinned): cloudflare-eth 63,504,980 wei
gives $0.115477 at the same gas units and WETH price; Tenderly 64,533,198 wei
gives $0.117347. The net recompute uses the doc's spot gas input for a
like-for-like arithmetic test.

Net formula as the doc states: bonus = repay USD x 500 / 10,000; slippage =
repay USD x 30 / 10,000; swap fee = seized USD x one-way fee bps / 10,000;
net = bonus minus swap fee minus slippage minus gas minus flash fee (0);
gap = net minus floor. Tolerance, as in m176, m188 and m195: $0.005 for USD
and 0.00005 bps for bps; gaps are recomputed minus doc.

| Account | Side | Repay (USD) | Bonus (USD) | Swap fee (USD) | Slippage (USD) | Net recomputed (USD) | Doc net (USD) | Net gap (USD) | Floor (USD) | Gap recomputed (USD) | Doc gap (USD) | Gap gap (USD) | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `0xe37e...c9e5d` | largest | 1,928,561.25 | 96,428.062525 | 223.572412 | 5,785.683751 | **90,418.696017** | **90,418.70** | -0.003983 | 0.120344 | **90,418.575673** | **90,418.58** | -0.004327 | **MATCH** |
| `0xaaf5...b1fb13` | largest | 1,928,561.25 | 96,428.062525 | 223.572412 | 5,785.683751 | **90,418.696017** | **90,418.70** | -0.003983 | 0.120344 | **90,418.575673** | **90,418.58** | -0.004327 | **MATCH** |
| `0x2de2...a4a12` | largest | 1,928,561.25 | 96,428.062525 | 223.572412 | 5,785.683751 | **90,418.696017** | **90,418.70** | -0.003983 | 0.120344 | **90,418.575673** | **90,418.58** | -0.004327 | **MATCH** |
| `0xca68...db487a` | largest | 1,928,561.25 | 96,428.062525 | 223.572412 | 5,785.683751 | **90,418.696017** | **90,418.70** | -0.003983 | 0.120344 | **90,418.575673** | **90,418.58** | -0.004327 | **MATCH** |
| `0xb9ab...c1f2` | smallest | 116,671.90 | 5,833.594775 | 29.870587 | 350.015686 | **5,453.598157** | **5,453.60** | -0.001843 | 0.120344 | **5,453.477812** | **5,453.48** | -0.002188 | **MATCH** |

All net and gap gaps are inside the $0.005 tolerance and round to the doc's
printed cents. The four largest rows are equal to each other in every recompute
column, matching the doc's four-way tie. No mismatch was found.

## 5. Verdict summary

| Claim in `docs/profit/baseline-snapshot-2026-12-19.md` | Host | Block | Pools | n | Read time (California) | Result |
| --- | --- | ---: | --- | --- | --- | --- |
| Largest gap +$90,418.58, net $90,418.70, four accounts tied, wstETH/WETH 0.01%, repay $1,928,561.25 at Vault capacity | cloudflare-eth and Tenderly gateway | 26,667,356 | wstETH/WETH 0.01% `0x1098...7dAa`; Vault WETH balance | 4 accounts, 1 block, 2 hosts, 1 quote case per host | 2026-12-19 15:06:53 to 15:08:20 PST | **MATCH**, net gap -$0.003983, gap gap -$0.004327 |
| Smallest gap +$5,453.48, net $5,453.60, weETH/WETH 0.01%, repay $116,671.90 at 50% close factor | cloudflare-eth and Tenderly gateway | 26,667,356 | weETH/WETH 0.01% `0x202A...49b93` | 1 account, 1 block, 2 hosts, 1 quote case per host | 2026-12-19 15:06:53 to 15:08:20 PST | **MATCH**, net gap -$0.001843, gap gap -$0.002188 |

Both required claims match. The three shared inputs checked for these rows
also match: floor $0.120344 (gas $0.110344), prices and bonuses, and the
allowlist with Vault capacity binding for the largest and close factor
binding for the smallest. The only display note is the last-digit health
print for `0xca68...db487a` (doc 1.018793, raw 1.018793530, rounded 1.018794)
and the prompt's "around $5,499" against the doc's actual smallest $5,453.48.

## Limits

- I pinned the doc's block 26,667,356 so the recompute tests the doc's inputs
  and arithmetic. No newer block was priced.
- I recomputed the four accounts tied for the largest gap and the one account
  with the smallest gap. The other 18 hot-account rows were not recomputed.
- I used the doc's conservative 5% bonus. The live bonuses read on chain are
  wstETH 6.00%, weETH 7.00% and cbETH 7.50%; using them would raise the
  liquidation bonus and the swap fee, which the doc does not claim.
- The repay gas units 1,169,527 come from the doc's recorded m100 simulation
  at block 26,654,592 and were not re-simulated here. `eth_gasPrice` cannot be
  pinned to a past block; fresh values are given separately.
- Only the two named accounts were checked. No transaction was sent, no
  secret was read or printed, and no database row was written.
