# m176 swap-fee second-method check (2026-12-19)

Verifier: Freebuff (verify agent, m176). Read-only check. No secret, token or
key was read or printed. No transaction was sent and no database row was
written.

All California times are America/Los_Angeles (PST, UTC-8 on this date).
Sources and read times are given for every number.

## 1. Document read and paths

The document checked is `docs/profit/swap-fee-2026-12-19.md` at commit
`d4aece00bb1693f04fa4cff6e412750767fb9d86`, which created it.

- Repo root of this clone:
  `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave`.
- File path read resolved from that repo root:
  `docs/profit/swap-fee-2026-12-19.md`, full path
  `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave/docs/profit/swap-fee-2026-12-19.md`.
- Source and time: `sha256sum docs/profit/swap-fee-2026-12-19.md` in the clone
  at commit `3c9d2c0107c5e4a4650a72b176847bd3ce427dae`, read
  2026-12-19 09:16:36 PST (17:16:36 UTC). SHA-256
  `019ad160bdb7556f216c54a49c9247c91b07b69b423592c57d52237205b2d3fd`.
  `git log --oneline -- docs/profit/swap-fee-2026-12-19.md` lists only
  `d4aece0`; `git diff d4aece0 3c9d2c0 -- docs/profit/swap-fee-2026-12-19.md`
  is empty. No other copy of the file was read.

The two nearest accounts are the two lowest health factor values in the doc at
block 26,665,624:

- Nearest: `0x19647b0e6f6e3776378dac18047148d324472e02`, health 1.000684.
- Next: `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, health 1.000693.

Doc claims for these two (table "Per-account swap fee, network fee and net",
rows rank 14 and rank 5):

| Account | Pair | Health | Debt (USD) | First-call repay (USD) | Binds | Swap fee (bps) | Swap fee (USD) |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | wstETH to WETH | 1.000684 | $1,714,194.86 | $857,097.43 | 50% close factor | 1.0460 | $94.14 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | wstETH to WETH | 1.000693 | $2,773,976.11 | $1,386,988.06 | 50% close factor | 1.1011 | $160.36 |

Profit agent method named in the doc: Uniswap V3 QuoterV2
`0x61fFE014bA17989E743c5F6cB21bF9697530B21e` `quoteExactInputSingle` through
`https://ethereum-rpc.publicnode.com`, cross-checked with QuoterV2 through
Tenderly. Pool named: wstETH/WETH 0.01%
`0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa`. The doc defines round-trip loss
bps as `(collateral in - collateral back) / collateral in * 10000`, the
one-way swap fee as half that, the swap fee USD as seized collateral USD times
one-way fee bps divided by 10000, seized collateral as repay times 1.05 at
oracle prices, and first-call repay as 50% of debt (50% close factor above
health 0.95).

## 2. Independent recompute

- Block: `26665624`. Block hash:
  `0xfe71f2c56bd8303990ee710a362df860e62330eec66733781af0ed6975baa7af`.
  Block timestamp: 2026-12-19 08:31:47 PST (16:31:47 UTC).
- Primary RPC host: `https://eth.drpc.org` (different from
  `https://ethereum-rpc.publicnode.com`). Read
  2026-12-19 09:24:53 PST (17:24:53 UTC), 21 calls, 0 failed.
- Cross-check RPC host: `https://eth-mainnet.public.blastapi.io`. Read
  2026-12-19 09:24:53 PST (17:24:53 UTC), 21 calls, 0 failed.
- Source of these times and values: `/tmp/m176-final.mjs` and
  `/tmp/m176-v3sim.mjs`, output `/tmp/m176-result.json`, written
  2026-12-19 09:24:53 PST (17:24:53 UTC).
- Pool read path (different from the profit agent's QuoterV2): direct read of
  the pool contract `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` state with
  `token0`, `token1`, `fee`, `tickSpacing`, `slot0`, `liquidity`, `tickBitmap`
  and `ticks`, then own BigInt exact-input swap simulation. No QuoterV2 call
  was made. The simulation follows the formulas in Uniswap v3-core
  `SwapMath.computeSwapStep`, `SqrtPriceMath`, `TickMath.getSqrtRatioAtTick`
  and `TickBitmap.nextInitializedTickWithinOneWord` (source:
  `https://raw.githubusercontent.com/Uniswap/v3-core/main/contracts/libraries/`,
  fetched 2026-12-19 09:20:27 to 09:20:33 PST).
- Extra cross-check of the simulation: Quoter V1 contract
  `0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6`, function
  `quoteExactInputSingle(address,address,uint24,uint256,uint160)` selector
  `0xf7729d43`. This is a different contract and function from the profit
  agent's QuoterV2. Called on drpc and blastapi at block 26665624. Forward and
  reverse raw outputs equal the simulation to the wei for both accounts on
  both hosts (8 of 8 raw comparisons true).

Pool state at block 26,665,624, equal raw on drpc and blastapi:

| Field | Value |
| --- | --- |
| `token0` | `0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0` (wstETH) |
| `token1` | `0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2` (WETH) |
| `fee` | `100` (0.01%) |
| `tickSpacing` | `1` |
| `sqrtPriceX96` | `88626626049620307751301224352` |
| `tick` | `2242` |
| `liquidity` | `111678024828620768289929612` |

Chain inputs at block 26,665,624, equal raw on drpc and blastapi (source:
`/tmp/m176-result.json`, read 2026-12-19 09:24:53 PST):

- Aave oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`
  `getAssetPrice`: WETH `156071305644` ($1,560.71305644), wstETH
  `195480652902` ($1,954.80652902).
- Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`
  `getUserAccountData`: `0x1964...` health word `1000684894931743809`
  (1.000684894931744), totalDebtBase `171419486188819`
  ($1,714,194.86188819), threshold `9500`; `0x08fc...` health word
  `1000693067204626983` (1.000693067204627), totalDebtBase
  `277397611047725` ($2,773,976.11047725), threshold `9500`.
- Aave variableDebtWETH `0xea51d7853eefb32b6ee06b1c12e6dcca88be0ffe`
  `balanceOf`: `0x1964...` `1098340822366336852772` wei (1098.3408223663369
  WETH); `0x08fc...` `1777377397485679565814` wei (1777.3773974856797 WETH).
- Repay at 50% (floor division by 2): `0x1964...`
  `549170411183168426386` wei WETH ($857,097.4309440942); `0x08fc...`
  `888688698742839782907` wei WETH ($1,386,988.0552386239).
- Seized collateral at the doc's 5% bonus method
  (`repay * 10500 * priceWETH / (10000 * priceWstETH)`, floor):
  `0x1964...` `460379218675144646309` wei wstETH
  (460.37921867514467 wstETH, $899,952.3024912991); `0x08fc...`
  `745003373162794970816` wei wstETH (745.003373162795 wstETH,
  $1,456,337.458000555).

Own simulation results at block 26,665,624 (same raw on drpc and blastapi):

| Account | Direction | Amount in | Amount out | Steps | Ticks crossed |
| --- | --- | ---: | ---: | ---: | --- |
| `0x1964...` | wstETH to WETH | `460379218675144646309` wei wstETH | `576022625871311795228` wei WETH (576.0226258713118) | 1 | none |
| `0x1964...` | WETH to wstETH | `576022625871311795228` wei WETH | `460282902976501604200` wei wstETH (460.2829029765016) | 1 | none |
| `0x08fc...` | wstETH to WETH | `745003373162794970816` wei wstETH | `932134378996871841418` wei WETH (932.1343789968719) | 2 | `2242` |
| `0x08fc...` | WETH to wstETH | `932134378996871841418` wei WETH | `744839309707196551974` wei wstETH (744.8393097071965) | 1 | none |

Derived values from own simulation:

| Account | Round-trip loss (bps) | One-way swap fee (bps) | Swap fee (USD) |
| --- | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `2.092094836952` | `1.046047418476` | `94.1392782773` |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `2.202184063971` | `1.101092031986` | `160.3561570886` |

The USD column uses the full-precision one-way bps, not a rounded intermediate.
Rounding the bps to 6 decimals first gives `$94.13924061641157` and
`$160.35615243047474`; both still round to the doc values `$94.14` and `$160.36`.

Quoter V1 cross-check returned the same raw outputs as the simulation:
`0x1964...` forward `576022625871311795228` wei WETH, reverse
`460282902976501604200` wei wstETH; `0x08fc...` forward
`932134378996871841418` wei WETH, reverse `744839309707196551974` wei
wstETH. Both hosts agreed on every raw value, tick and fee.

## 3. Side-by-side comparison

The doc prints fee bps to 4 decimal places and USD to cents. Stated tolerance:
match if the independent unrounded value rounds to the printed value; gap
tolerance is 0.00005 bps and 0.005 USD. This gap tolerance is a report-local
threshold, not a project standard; no project document or test names it. Gaps
below are independent minus doc. The USD rows use full-precision one-way bps
(1.046047418476 and 1.101092031986); rounding the bps to 6 decimals first gives
`$94.13924061641157` and `$160.35615243047474`, which still round to the doc
values.

| Account | Value | Doc (d4aece0) | Independent (drpc and blastapi) | Gap | Match |
| --- | --- | ---: | ---: | ---: | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Swap fee (bps) | `1.0460` | `1.046047` | `+0.000047` | MATCH (rounds to 1.0460) |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Swap fee (USD) | `$94.14` | `$94.1392782773` | `-$0.000722` | MATCH (rounds to $94.14) |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Swap fee (bps) | `1.1011` | `1.101092` | `-0.000008` | MATCH (rounds to 1.1011) |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Swap fee (USD) | `$160.36` | `$160.3561570886` | `-$0.003843` | MATCH (rounds to $160.36) |

Supporting inputs in the same rows also agree at the printed precision:
debt USD `$1,714,194.86` versus `1714194.86188819`; health `1.000684` versus
`1.000684894931744`; repay USD `$857,097.43` versus `857097.4309440942`;
debt USD `$2,773,976.11` versus `2773976.11047725`; health `1.000693` versus
`1.000693067204627`; repay USD `$1,386,988.06` versus `1386988.0552386239`.

Verdict: both accounts MATCH at the precision printed in the doc. The gaps
are rounding only and are inside the stated tolerance. No read failed on
either host. The two RPC hosts returned exact raw matches for every value.

## m187 archive re-read (2026-12-19)

Source for this section: `docs/audit/evidence/m187-chain-reads.json`, `m176`
section, and the evidence logs in `docs/audit/evidence/`, read 2026-12-19
between 11:53 and 12:18 PST (19:53 to 20:18 UTC). No key was loaded; every
call is a public read-only JSON-RPC call.

- Block 26,665,624 hash `0xfe71f2c56bd8303990ee710a362df860e62330eec66733781af0ed6975baa7af`
  was re-read on `https://eth.drpc.org`, `https://eth-mainnet.public.blastapi.io`
  and `https://cloudflare-eth.com` at 11:53:34 PST. All three hosts returned
  identical raw values for every field below.
- Pool state, oracle prices, account data, debt balances and the four Quoter V1
  outputs equal the values printed above; raw outputs and decoded fields are in
  the evidence file. The seized amounts and the one-way bps recomputed from the
  raw inputs match the corrected table.
- The live wstETH liquidation bonus read from AaveProtocolDataProvider
  `getReserveConfigurationData(wstETH)` at block 26,665,624 is `10600` (6.00%)
  on all three hosts. The other 21 rows of the swap-fee doc were not recomputed;
  that scope limit is the one stated in Limits.
- The original `/tmp/m176-final.mjs`, `/tmp/m176-v3sim.mjs` and
  `/tmp/m176-result.json` are outside this tree and are not tracked. The tracked
  evidence file replaces them for the block values.

## Limits

- The 5% bonus, 50% close factor and oracle-price conversion are applied as
  the doc states; the live wstETH liquidation bonus is 6.00% (re-read in the m187
  section), so a real call would size the swap slightly differently. This check
  verifies the doc's stated method and numbers, not the live bonus outcome.
- Only the two nearest accounts were checked, as asked. The other 21 rows of
  the doc were not recomputed.
- Quoter V1 was used only to confirm the own pool-state simulation; it is a
  second read path, not a replacement for the direct simulation.
