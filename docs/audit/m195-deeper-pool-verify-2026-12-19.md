# m195 deeper-pool net second-method verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m195). Read-only check. No secret, token or
key was read or printed. No transaction was sent and no database row was
written.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
number names its source and read time. No value below is a zero for a failed
read, and failed reads are named as FAILED.

## 1. Document checked

- Path: `docs/profit/deeper-pool-flag-net-2026-12-19.md`.
- Commit that created it: `a43d96786d00e08875537e88088a265975dfcddc`
  (`docs: full-send net for nearest accounts with WEETH_DEEPER_POOL flag at
  block 26,667,058 (m193)`).
- SHA-256: `f5eea88680bd058c26d26b24efb45c324f7e7d6874eff70bfac4deda8bd640dd`.
  Source: `sha256sum docs/profit/deeper-pool-flag-net-2026-12-19.md` and
  `git show a43d967:docs/profit/deeper-pool-flag-net-2026-12-19.md | sha256sum`
  in the clone `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave`
  at commit `564add0`, read 2026-12-19 14:18:57 PST (22:18:57 UTC). The file
  has had one commit, `a43d967`.
- Claims checked: the net table per account and pool at block 26,667,058,
  the $0.00 gain from turning `WEETH_DEEPER_POOL` on for both nearest accounts,
  the owner `setPathAllowed` gas figure of 47,090 and its cost, and the
  weETH/WETH 0.05% pool N/A verdict.

## 2. Independent recompute setup

- Block: 26,667,058 (hex `0x196e9b2`), the doc's own pinned block, so this
  check tests the doc's inputs and arithmetic. Hash
  `0x786c40d4345b980357fa0c1c896bca1f3b443b5bd510ced44abf8db8982c8622`,
  timestamp 2026-12-19 13:19:23 PST (21:19:23 UTC), `baseFeePerGas`
  66,953,816 wei (0.066953816 gwei). Equal raw on both hosts.
- Primary RPC host: `https://cloudflare-eth.com`. Not named in the doc for
  current reads. Read 2026-12-19 14:16:35 to 14:17:32 PST (22:16:35 to
  22:17:32 UTC), 69 `eth_call` calls and 76 JSON-RPC requests, 0 failed.
- Secondary RPC host: `https://mainnet.gateway.tenderly.co`. Not named in the
  doc. Read 2026-12-19 14:17:32 to 14:18:03 PST (22:17:32 to 22:18:03 UTC),
  69 `eth_call` calls and 76 JSON-RPC requests, 0 failed.
- Pool read path (different from the doc's QuoterV2
  `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`):
  - Direct pool state reads (`token0`, `token1`, `fee`, `tickSpacing`,
    `slot0`, `liquidity`, `tickBitmap`, `ticks`, token balances) and my own
    BigInt exact-input swap simulation, using the formulas in Uniswap
    v3-core `SwapMath`, `SqrtPriceMath`, `TickMath` and `TickBitmap` (the same
    simulator as m176 and m188). No QuoterV2 call was made.
  - Extra cross-check path: Quoter V1 `0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6`,
    `quoteExactInputSingle(address,address,uint24,uint256,uint160)`, selector
    `0xf7729d43`, on both hosts at the same block.
- Simulator coverage: the own simulation ran for the allowlisted 0.01% pool
  both directions and for the re-sized 0.05% case both directions. For the
  same-size 0.05% case the swap drains the pool and would scan the full
  tick bitmap, so the own simulation was not run for that case; Quoter V1 gave
  its forward output and capped reverse output, and forward versus mid was
  computed from the direct `slot0` read.
- Follow-up probe: the doc's printed quote inputs were fed to Quoter V1 on
  both hosts at the same block. Primary read 2026-12-19 14:19:43 to 14:19:49
  PST (22:19:43 to 22:19:49 UTC), 10 calls, 0 failed. Secondary read
  14:19:49 to 14:19:50 PST (22:19:49 to 22:19:50 UTC), 10 calls, 0 failed.
- Failed reads and hosts, reported FAILED:
  - Earlier probes on 2026-12-19 14:10:42 to 14:11:21 PST:
    `https://eth-mainnet.public.blastapi.io` answered HTTP 429 "exceeded its
    compute units per second capacity" (FAILED);
    `https://eth.meowrpc.com` answered `-32000: The method eth_call is not
    supported` (FAILED).
  - On `https://cloudflare-eth.com`, `eth_maxPriorityFeePerGas` answered
    `-32601: Method not found` (FAILED, both the first attempt and the final
    run). The tip used below comes from the secondary host, 1,641 wei.
    `eth_gasPrice` on cloudflare-eth succeeded, 67,017,235 wei.
- Source files and hashes, read 2026-12-19 14:18:57 to 14:20 PST:
  - `/tmp/m195-verify.mjs`, SHA-256
    `2aa43f803792ca23b419fbd18a8d0aafa4eeb413b8b7be024fd2c49a532435f1`
  - `/tmp/m195-result.json`, SHA-256
    `49e13dbdefce6891182ec2b6383a1a120af9284a11b1cde25feb97b61fb42036`
  - `/tmp/m195-docquote.mjs`, SHA-256
    `e514c0c7aab4c0ec525f44241d18ed51a2645d18db0a6a1d4236b922003d47af`
  - `/tmp/m195-docquote.json`, SHA-256
    `bb130ed5421d4e23c935879c1350989a9a53a647201628b387f1a3221f2908c5`
- Contracts: Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, Aave
  oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, Aave data provider
  `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, Uniswap V3 factory
  `0x1F98431c8aD98523631AE4a59f267346ea31F984`, FlashLiquidator
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, wstETH
  `0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0`, weETH
  `0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee`, WETH
  `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`.

## 3. Chain reads at block 26,667,058

Every value below was equal raw on cloudflare-eth and
mainnet.gateway.tenderly.co (0 mismatches), source `/tmp/m195-result.json`,
read 2026-12-19 14:16:35 to 14:18:03 PST (22:16:35 to 22:18:03 UTC). n = 2
hosts, 1 read per value at the pinned block.

Pool state and factory addresses from `getPool(tokenA, tokenB, fee)`. The
three pool addresses match the doc's table:

| Pool | Address | `token0` | `token1` | `fee` | `tickSpacing` | `sqrtPriceX96` | tick | `liquidity` | WETH balance (wei) | Collateral balance (wei) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wstETH/WETH 0.01% | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | wstETH | WETH | 100 | 1 | `88627144571751018401498330189` | 2242 | `111678024828620768289929612` | `2853329214220719823562` | `4208959250062098127478` |
| wstETH/WETH 0.05% | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | wstETH | WETH | 500 | 10 | `88642144437382813310215267401` | 2245 | `33628438418788650770155` | `137187221327843395577` | `121610337358681544114` |
| weETH/WETH 0.05% | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | WETH | weETH | 500 | 10 | `75206424618884059367749868044` | -1042 | `1151854451583096908412940` | `3752286918290073722846` | `987586954642534657947` |

Derived from those raw balances and the WETH price: wstETH 0.05% WETH side is
137.1872213278434 WETH = $213,992.502374, so its 50% depth ceiling is
$106,996.251187 (rounds to the doc's $106,996.25). wstETH 0.01% WETH balance
is 2,853.3292142207198 WETH and its collateral balance is
4,208.959250062098 wstETH, matching the doc's printed balances. The factory
also returns weETH/WETH 0.01% pool
`0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`, matching the doc.

Aave oracle `getAssetPrice`: WETH `155985740000` ($1,559.8574), wstETH
`195373481197` ($1,953.73481197), weETH `173300182482` ($1,733.00182482).
Equal raw on both hosts and equal to the doc's prices.

Contract state at block 26,667,058, equal raw on both hosts: `owner()`
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, `paused` false, `minProfitBps`
10, `allowedPath`: wstETH 0.01% true, wstETH 0.05% false, weETH 0.01% true,
weETH 0.05% false. Owner balance `182879385719561` wei, nonce 19; operator
balance `6881669985099840` wei, nonce 2. All match the doc.

Account reads, equal raw on both hosts. Reserve tokens: wstETH aToken
`0x0b925ed163218f6662a35e0f0371ac234f9e9371`, weETH aToken
`0xbdfa7b7893081b35fb54027489e2bc7a38275129`, WETH variable debt token
`0xea51d7853eefb32b6ee06b1c12e6dcca88be0ffe`.

| Account | Health | Health raw | Debt (USD) | WETH debt (wei) | wstETH collateral (wei) | weETH collateral (wei) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000674113 | `1000674113412554706` | 1,713,273.52 | `1098352656172656250755` | `923698305902150418896` | 0 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000682286 | `1000682285597389232` | 2,772,485.16 | `1777396547406587545918` | `1494776362041245546435` | 0 |

Both raw health words equal the doc's printed health raw values. Both
accounts hold **0 wei weETH** on both hosts (not a failed read). Debt units
are 1,098.3526561726563 WETH and 1,777.3965474065875 WETH; the doc prints
1,098.3526561726562 and 1,777.3965474065876, a last-digit display difference
only (raw wei is the input used). Collateral units are 923.6983059021504
wstETH and 1,494.7763620412455 wstETH, matching the doc at printed precision.

Sizing from raw words and the 5% formula the doc states (seized = repay x
1.05, repay USD x 10,000 / 10,000):

| Account | Size | Repay (USD) | Repay wei | Seized wstETH (wei) | Doc quote input (wei) | Input gap (wei) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `0x1964...72e02` | 50% close factor | 856,636.759270 | `549176328086328125377` | `460384178918757285686` | `460384178918757299925` | 14,239 |
| `0x08fc...54e8f` | 50% close factor | 1,386,242.578603 | `888698273703293772959` | `745011400019944952452` | `745011400019945085660` | 133,208 |
| both | 0.05% re-sized depth ceiling | 106,996.251187 | `68593610663921697788` | `57503230764925393008` | `57503230764925400000` | 6,992 |

The input gap is 1.4e-14 to 1.3e-13 of the input (worth less than $0.000001)
between my integer formula and the doc's printed quote input. The re-sized
repay is 50% of the wstETH 0.05% pool WETH balance, which is less than the
50% close factor for both accounts, so it binds as the doc says. For the
allowlisted 0.01% pool the 50% close factor binds for both accounts.

## 4. Quotes, fee bps and net recompute

Quotes at block 26,667,058, source `/tmp/m195-result.json`, read 2026-12-19
14:16:35 to 14:18:03 PST. The Quoter V1 outputs and my pool-state simulation
outputs are equal to the wei on both hosts for all 8 comparisons where the
simulation ran (allowlisted forward and reverse, re-sized forward and
reverse, 2 accounts x 2 directions = 8 of 8 true per host). For the same-size
0.05% case Quoter V1 only was used.

| Account | Case | Input (wei) | Quoter V1 forward out (wei) | Quoter V1 back out (wei) | Simulation forward out (wei) | Simulation back out (wei) | Fee bps recomputed | Doc fee bps | Fee gap (bps) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x1964...` | wstETH 0.01% | `460384178918757285686` | `576035572332239733687` | `460287862111820193188` | equal | equal | 1.0460481848 | 1.04604818 | +0.0000000048 |
| `0x1964...` | wstETH 0.05% same size | `460384178918757285686` | `137018251379202414850` | `108995719425965259809` | not run (drains pool) | not run | 7622.4115104852 | 7622.41151048 | +0.0000000052 |
| `0x1964...` | wstETH 0.05% re-sized | `57503230764925393008` | `71801827896877869850` | `57220644082662484801` | equal | equal | 24.5713743822 | 24.57137438 | +0.0000000022 |
| `0x08fc...` | wstETH 0.01% | `745011400019944952452` | `932160279339459808758` | `744851290002621347295` | equal | equal | 1.0745474318 | 1.07454743 | +0.0000000018 |
| `0x08fc...` | wstETH 0.05% same size | `745011400019944952452` | `137018251379202414850` | `108995719425965259809` | not run (drains pool) | not run | 8530.7552011652 | 8530.75520116 | +0.0000000052 |
| `0x08fc...` | wstETH 0.05% re-sized | `57503230764925393008` | `71801827896877869850` | `57220644082662484801` | equal | equal | 24.5713743822 | 24.57137438 | +0.0000000022 |

Method per case, as in the doc: allowlisted 0.01% and re-sized 0.05% use the
round-trip loss halved; same-size 0.05% uses forward versus mid from `slot0`
because the reverse leg is capped by the pool's wstETH inventory. Forward
versus mid from my reads: 1.0461053129 bps and 1.0746091795 bps for the 0.01%
pool; 7622.4115104852 bps and 8530.7552011652 bps for the same-size 0.05%
pool; 24.7930587037 bps for the re-sized 0.05% case. All equal the doc's
printed cross-check values at 8 decimal places.

Follow-up probe with the doc's own printed quote inputs, source
`/tmp/m195-docquote.json`, read 2026-12-19 14:19:43 to 14:19:50 PST, 10
Quoter V1 calls per host, 0 failed:

- wstETH 0.01% and same-size 0.05%: on both hosts Quoter V1 reproduces the
  doc's printed forward and back outputs to the wei for both accounts (8 of
  8 forward and back comparisons true). Its forward/back values are
  `576035572332239751503` / `460287862111820207424` (`0x1964...`),
  `932160279339459975427` / `744851290002621480472` (`0x08fc...`), and
  `137018251379202414850` / `108995719425965259809` (0.05% same size, both
  accounts).
- Re-sized 0.05%: the doc prints the input as 57.5032307649254 wstETH and the
  outputs as 71.80182789687788 and 57.22064408266249 wstETH, which are
  rounded displays of `57503230764925393008` in and
  `71801827896877869850` / `57220644082662484801` back. With the doc's
  rounded input `57503230764925400000`, Quoter V1 gives
  `71801827896877878564` and `57220644082662491732` on both hosts; feeding
  my exact integer input gives the values above, which round to the doc's
  printed strings. Gap is under $0.000001.

Net recompute uses the doc's stated formula: bonus = repay USD x 500 / 10,000;
slippage = repay USD x 30 / 10,000; swap fee = seized USD x one-way fee bps /
10,000; net = bonus - swap fee - slippage - gas - flash fee (0). Gas USD uses
the doc's stated spot gas price 66,955,701 wei, gas units 1,169,527 and WETH
$1,559.8574: $0.122146974. Floor = gas + $0.01 = $0.132146974. Values below
are from the primary host; the secondary host produced identical raw values
and identical nets (0 mismatches). Tolerance, as in m176 and m188: $0.005
for USD and 0.00005 bps for bps; gaps are recomputed minus doc.

Account `0x19647b0e6f6e3776378dac18047148d324472e02`:

| Pool | Size | Repay (USD) | Bonus (USD) | Swap fee (USD) | Slippage (USD) | Net (USD) | Above floor (USD) | Doc net | Net gap | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| wstETH/WETH 0.01% allowlisted | 50% close factor | 856,636.76 | 42,831.84 | 94.09 | 2,569.91 | **40,167.716789** | **40,167.584642** | **40,167.72** | -0.003211 | **MATCH** |
| weETH/WETH 0.05% flag pool | N/A | N/A | N/A | N/A | N/A | **N/A** | N/A | N/A | N/A | **MATCH (N/A)** |
| wstETH/WETH 0.05% separate | same size | 856,636.76 | 42,831.84 | 685,611.98 | 2,569.91 | **-645,350.173349** | **-645,350.305496** | **-645,350.17** | -0.003349 | **MATCH** |
| wstETH/WETH 0.05% separate | re-sized | 106,996.25 | 5,349.81 | 276.05 | 320.99 | **4,752.651940** | **4,752.519793** | **4,752.65** | +0.001940 | **MATCH** |

Account `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`:

| Pool | Size | Repay (USD) | Bonus (USD) | Swap fee (USD) | Slippage (USD) | Net (USD) | Above floor (USD) | Doc net | Net gap | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| wstETH/WETH 0.01% allowlisted | 50% close factor | 1,386,242.58 | 69,312.13 | 156.41 | 4,158.73 | **64,996.872790** | **64,996.740643** | **64,996.87** | +0.002790 | **MATCH** |
| weETH/WETH 0.05% flag pool | N/A | N/A | N/A | N/A | N/A | **N/A** | N/A | N/A | N/A | **MATCH (N/A)** |
| wstETH/WETH 0.05% separate | same size | 1,386,242.58 | 69,312.13 | 1,241,698.09 | 4,158.73 | **-1,176,544.810140** | **-1,176,544.942287** | **-1,176,544.81** | -0.000140 | **MATCH** |
| wstETH/WETH 0.05% separate | re-sized | 106,996.25 | 5,349.81 | 276.05 | 320.99 | **4,752.651940** | **4,752.519793** | **4,752.65** | +0.001940 | **MATCH** |

Above-floor gaps, recomputed minus doc: `0x1964...` allowlisted +$0.004642
(doc $40,167.58 vs $40,167.584642), same-size 0.05% +$0.004504 (doc
-$645,350.31 vs -$645,350.305496), re-sized -$0.000207 (doc $4,752.52 vs
$4,752.519793); `0x08fc...` allowlisted +$0.000643 (doc $64,996.74 vs
$64,996.740643), same-size 0.05% -$0.002287 (doc -$1,176,544.94 vs
-$1,176,544.942287), re-sized -$0.000207 (doc $4,752.52 vs $4,752.519793).
All are within the $0.005 tolerance and round to the doc's printed cents.
Repay gaps: `0x1964...` -$0.000730, `0x08fc...` -$0.001397, re-sized
+$0.001187. Swap fee USD gaps, recomputed minus doc: `0x1964...`
allowlisted -$0.001251 ($94.088749 vs $94.09), same-size -$0.001113
($685,611.978887 vs $685,611.98), re-sized -$0.000281 ($276.049719 vs
$276.05); `0x08fc...` allowlisted -$0.003743 ($156.406257 vs $156.41),
same-size -$0.000813 ($1,241,698.089187 vs $1,241,698.09), re-sized
-$0.000281.

The flag pool `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` is the weETH/WETH
0.05% pool (read above). Both accounts hold 0 weETH and their allowlisted exit
is wstETH/WETH 0.01%. The flag adds only the `weETH → WETH, 0.05%` path
(`src/flash.ts:108`, `src/flash.ts:221`, `src/config.ts:700`), and the selector
runs only when the allowlisted pair label is `weETH → WETH, 0.01%`
(`src/flash.ts:354`, `src/market.ts:1582-1583`). It adds no wstETH route, so
turning it on changes each account's net by **$0.00**, and the net stays the
allowlisted $40,167.72 and $64,996.87. The doc's $0.00 gain claim is a MATCH.
The separate wstETH/WETH 0.05% pool is worse by $35,415.06 and $60,244.22 at
the re-sized first call (40,167.716789 - 4,752.651940 = 35,415.064850;
64,996.872790 - 4,752.651940 = 60,244.220851), matching the doc.

## 5. Owner `setPathAllowed` gas figure

The doc's owner call is `setPathAllowed(bytes,bool)` selector `0x24b4bc43`
with the 43-byte weETH 0.05% path and `allowed = true`. Encoding the same
fields with my own ABI encoder gives the exact 330-character calldata printed
in the doc (byte-equal, `calldataMatchesDoc` true; 42 hex zero padding bytes
after the 43-byte path). Source:
`/tmp/m195-result.json`, read 2026-12-19 14:16:35 to 14:18:03 PST.

| Check | cloudflare-eth | Tenderly gateway | Doc | Verdict |
| --- | ---: | ---: | ---: | --- |
| `eth_estimateGas` owner, weETH 500 path, block 26,667,058 | 47,090 | 47,090 | 47,090 | **STILL RIGHT** |
| `eth_estimateGas` owner, wstETH 500 path, block 26,667,058 | 47,090 | 47,090 | 47,090 | STILL RIGHT |
| `eth_estimateGas` owner, weETH 500 path, latest head | 47,090 (head 26,667,348) | 47,090 (head 26,667,351) | not stated | unchanged |
| `eth_call` from owner at block | `0x` | `0x` | `0x` | MATCH |
| `eth_call` from operator at block | revert code 3, data `0x30cd7471` | same | revert `0x30cd7471` | MATCH |
| `eth_call` from `0x...0001` at block | revert code 3, data `0x30cd7471` | same | revert `0x30cd7471` | MATCH |

Cost with the doc's prices and inputs: 47,090 gas x 80,346,464 wei (doc max
fee) = 0.00000378351498976 ETH x $1,559.8574 = **$0.005901744**, which rounds
to the doc's **$0.005902**. At the doc spot gas 66,955,701 wei the cost is
$0.004918143, matching the doc's $0.004918. At fresh spot gas read at
14:17 PST the cost is $0.004922663 on cloudflare-eth (67,017,235 wei) and
$0.004901129 on Tenderly (66,724,073 wei). Owner balance 182,879,385,719,561
wei = 0.000182879385719561 ETH = $0.285265763 at $1,559.8574, covering the
doc max-fee cost 48.34 times.

Max-fee arithmetic: block base fee 66,953,816 wei x 12 / 10 = 80,344,579 wei
(floor) plus the doc tip 1,885 wei = 80,346,464 wei, matching the doc's max
fee. The fresh Tenderly tip is 1,641 wei, giving 80,346,220 wei (a 244 wei
difference from the tip alone, under $0.000001 on the transaction cost). The
cloudflare tip read is FAILED (`-32601 Method not found`), so the tip number
comes from Tenderly only.

**Gas figure verdict: 47,090 is still right.** It is the same at the doc's
block on both hosts, for both owner paths, and at the current head on both
hosts. The $0.005902 cost at the doc's max fee is also still right.

## 6. Verdict summary

| Pool | Account `0x19647b0e6f6e3776378dac18047148d324472e02` | Account `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` |
| --- | --- | --- |
| wstETH/WETH 0.01% allowlisted | **MATCH**, net $40,167.72, gap -$0.003211 | **MATCH**, net $64,996.87, gap +$0.002790 |
| weETH/WETH 0.05% behind `WEETH_DEEPER_POOL` | **MATCH (N/A, 0 weETH)**, flag gain $0.00, gap $0.00 | **MATCH (N/A, 0 weETH)**, flag gain $0.00, gap $0.00 |
| wstETH/WETH 0.05% separate, same size | **MATCH**, net -$645,350.17, gap -$0.003349 | **MATCH**, net -$1,176,544.81, gap -$0.000140 |
| wstETH/WETH 0.05% separate, re-sized | **MATCH**, net $4,752.65, gap +$0.001940 | **MATCH**, net $4,752.65, gap +$0.001940 |
| Owner `setPathAllowed` gas | **47,090 STILL RIGHT**; $0.005902 at max fee | **47,090 STILL RIGHT**; $0.005902 at max fee |

No mismatch was found in the doc's net table, the $0.00 flag gain, the N/A
verdict for the flag pool, or the owner gas figure. Both hosts returned
identical raw values for every read (0 host mismatches), and the only failed
reads were the extra hosts and the tip read named in Section 2.

## Limits

- I pinned the doc's block 26,667,058 so the recompute tests the doc's inputs
  and arithmetic. No newer block was priced.
- The same-size 0.05% own simulation was not run because it drains the pool
  and would need a full tick-bitmap scan. That case uses Quoter V1 (not
  QuoterV2) plus a direct `slot0` read for forward versus mid.
- The 5% bonus and 50% close factor are applied as the doc states. The live
  reserve bonus configuration was not re-read in this check; only the reserve
  token addresses and the weETH aToken balances were read.
- `eth_gasPrice` cannot be pinned to a past block. The net verdict uses the
  doc's stated spot gas input so the arithmetic is tested like for like; the
  fresh spot gas costs are given in Section 5.
- Only the two named accounts were checked. No transaction was sent, no
  secret was read or printed, and no database row was written.
