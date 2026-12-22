# Reliquidation focus tracker: top 25 partly-liquidated Aave V3 accounts, 2026-12-22

Read-only: no signing, no send, no key, no Supabase writes. Follows `docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md` (m283), which listed the 71 accounts below 1.00 and the 4,345 at or above 1.00.

## Read facts

| Item | Value | Source and time |
| --- | --- | --- |
| Head block | 26686469 (`0x73ee2e264c29b9b31be7495be27d92de0059153e07c07c37491ac2911a59c9d9`) | `https://eth.drpc.org`; block time 2026-12-22 06:14:23 PST (2026-12-22T14:14:23.000Z) |
| Read time (California) | 2026-12-22 06:14:39 PST | 2026-12-22T14:14:39.789Z |
| Focus snapshot | block 26686222 | 2026-12-22 05:25:07 PST (2026-12-22T13:25:07.381Z); `state/reliquidation/since.json` rows from the m283 Etherscan V2 LiquidationCall history |
| First read (method A) | Multicall3 aggregate3 of 25 getUserAccountData calls, viem decode | `https://eth.drpc.org`, one eth_call carrying 25 getUserAccountData calls, at block 26686469 |
| Second read (method B) | direct eth_call getUserAccountData, raw 6-word decode | `https://ethereum-rpc.publicnode.com`, 25 eth_calls, one per account, at block 26686469 |
| ETH/USD (live) | $1,471.58 (raw 147158019927, 8 decimals) | Aave oracle `getAssetPrice(WETH)` at block 26686469 on `https://eth.drpc.org`, `https://ethereum-rpc.publicnode.com`, `https://mainnet.gateway.tenderly.co` |
| ETH/USD read failures | none | same call, failed or disagreeing hosts |
| Gas price for the worth test | 30 gwei (task-fixed) | fixed test price, not live spot |
| Gas units per send | 1169527 | `docs/profit/first-liquidation-net-2026-12-19.md` (m100 simulated repay, `gas_price.gas_units` at block 26,654,592) |
| Gas cost at 30 gwei | $51.63 | 1169527 x 30 gwei x live ETH/USD $1,471.58 |
| Live spot gas price (context only) | 0.4051 gwei | `eth_gasPrice` on `https://eth.drpc.org`; context only, not used in the worth test |

## Ranking rule and formulas

- Focus set: the top 25 partly-liquidated accounts (liquidated before, debt still open, health at or above 1.00 at the snapshot) by **score = debt USD x distance to health 1.00 already covered**.
- Distance covered = clamp((health at last liquidation - health at snapshot) / (health at last liquidation - 1.00), 0, 1). Accounts whose health at last liquidation was null, at or below 1.00, or above 10 are not scored: they had no near-line post-liquidation health (in the m283 list, 171 are null and 315 are above 10, mostly dust debt at the last liquidation block followed by new borrowing).
- The score column is recomputed from the fresh verified first read: debt USD (fresh) x clamp((health at last liquidation - health now) / (health at last liquidation - 1.00), 0, 1). Rank order is the selection order at the snapshot.
- Health change per hour = (health now - health at last liquidation) / hours since the last liquidation block, measured to the fresh read time.
- Hours to 1.00 = (health now - 1.00) / |health change per hour| while health is falling; `n/a` when flat or rising.
- Expected 5% bonus (one send) = 5% x repayable debt = 5% x 50% of debt = 2.5% of debt. The close factor is 5,000 bps (50%) above health 0.95 for a large position (`src/liquidation-math.ts`); an account crossing 1.00 today is near 0.99. Nominal 5% of full debt is shown beside it in the targets table.
- Worth gas = expected 5% bonus > gas cost (1169527 gas units x 30 gwei x live ETH/USD). A verified row worth less than gas stays in the focus 25 table with `no` and is not listed as a target.
- Verification: method A is Multicall3 aggregate3 of 25 getUserAccountData calls, viem decode; method B is direct eth_call getUserAccountData, raw 6-word decode on a different host. A pair more than 0.001 apart in health is UNVERIFIED: both values and both hosts are kept, health is not stated, the account is not scored and is not a target. The reads are never averaged. A failed read is FAILED, never zero.

## Focus 25 (25 rows)

| Rank | Address | Status | Score USD | Coverage | Debt USD | Health now | Health change per hour | Hours to 1.00 | Expected 5% bonus USD | Worth gas at 30 gwei | Target |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `0xc70ad21c69cbf3631637f2796a42e94c42013810` | VERIFIED | $21,276,258.54 | 33.8% | $62,926,600.97 | 1.075197 | -0.0002671 | 282 | $1,573,165.02 | yes | yes |
| 2 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | VERIFIED | $13,295,470.54 | 87.3% | $15,230,531.11 | 1.019967 | -0.0000083 | 2,401 | $380,763.28 | yes | yes |
| 3 | `0x2bd72f8fb377337c9cc16da4dd2dd274537ffb82` | VERIFIED | $9,225,261.54 | 36.3% | $25,399,425.31 | 1.075044 | -0.0002874 | 261 | $634,985.63 | yes | yes |
| 4 | `0x2269ce2753e2967dd5322a56188c3d24435b3588` | VERIFIED | $4,315,481.69 | 33.6% | $12,841,798.57 | 1.075347 | -0.0002652 | 284 | $321,044.96 | yes | yes |
| 5 | `0x34d1231f15da58762a84ead35242896e7fec4ac1` | VERIFIED | $4,056,376.62 | 32.2% | $12,596,311.36 | 1.074915 | -0.0002474 | 303 | $314,907.78 | yes | yes |
| 6 | `0xc3fe8b63ea05e8e27b3f3358d646915d7ed931e4` | VERIFIED | $4,024,702.87 | 34.0% | $11,834,391.40 | 1.074932 | -0.0002685 | 279 | $295,859.79 | yes | yes |
| 7 | `0xa5a1f624e58269f4e0891ad3202c10bd307c3b5d` | VERIFIED | $2,030,715.55 | 33.8% | $6,006,411.90 | 1.075211 | -0.0002671 | 282 | $150,160.30 | yes | yes |
| 8 | `0xf183d5af0552e4a3da385e89c87a46bb09d348ea` | VERIFIED | $589,702.11 | 44.0% | $1,338,791.64 | 1.059837 | -0.0001149 | 521 | $33,469.79 | yes | yes |
| 9 | `0x79792c512d1029a640c86f20c9d30ef3643d4d38` | VERIFIED | $523,215.46 | 70.8% | $738,532.40 | 1.053353 | -0.0000168 | 3,169 | $18,463.31 | yes | yes |
| 10 | `0x3313495b01228b95ae6b0103ce9e4161a32202bf` | VERIFIED | $262,778.83 | 38.6% | $680,433.96 | 1.019602 | -0.0000012 | 16,696 | $17,010.85 | yes | yes |
| 11 | `0xeea0c0e6f8e327bb02231c8ff996b21797d13202` | VERIFIED | $220,609.76 | 60.8% | $363,002.05 | 1.044791 | -0.0001651 | 271 | $9,075.05 | yes | yes |
| 12 | `0xb09daaff1539630a422c676e3456149cceddc09f` | VERIFIED | $168,562.07 | 56.7% | $297,548.87 | 1.053405 | -0.0000059 | 9,092 | $7,438.72 | yes | yes |
| 13 | `0xed1ab35b1d885b561b516dfefbe925b7aa93ad99` | VERIFIED | $119,652.57 | 45.7% | $261,753.04 | 1.060869 | -0.0001212 | 502 | $6,543.83 | yes | yes |
| 14 | `0x63458fb697d5195b0c2c13f1271c71f564884772` | VERIFIED | $125,419.47 | 78.5% | $159,744.22 | 1.192359 | -0.0001084 | 1,774 | $3,993.61 | yes | yes |
| 15 | `0x18c7f129039e2722484024c404e21982a49f4e49` | VERIFIED | $61,803.76 | 41.8% | $147,979.59 | 1.066277 | -0.0001160 | 571 | $3,699.49 | yes | yes |
| 16 | `0x1ded480959ac0ccc36757e26d10f83df44eae808` | VERIFIED | $68,880.97 | 61.1% | $112,706.64 | 1.061175 | -0.0000321 | 1,905 | $2,817.67 | yes | yes |
| 17 | `0x38e3c92a543ed6c87eaed33bcba04b9d30291220` | VERIFIED | $62,964.86 | 26.1% | $241,560.95 | 1.129430 | -0.0000059 | 21,755 | $6,039.02 | yes | yes |
| 18 | `0x9ff679ef5e663a223c5ef07fd191e9e7eda90de5` | VERIFIED | $63,053.79 | 43.2% | $146,030.69 | 1.184964 | -0.0001253 | 1,477 | $3,650.77 | yes | yes |
| 19 | `0x3ca0d0337063d3973f706988401aaab5fe770a80` | VERIFIED | $56,717.46 | 40.4% | $140,487.69 | 1.070200 | -0.0002591 | 271 | $3,512.19 | yes | yes |
| 20 | `0x6dc28076d3a1b2f27ba9d0489307ff72fca8bdd4` | VERIFIED | $53,597.47 | 63.6% | $84,256.73 | 1.044315 | -0.0001892 | 234 | $2,106.42 | yes | yes |
| 21 | `0xacf3e66f755bafb3e9fab16907c666ae87f1561f` | VERIFIED | $52,587.13 | 83.3% | $63,133.84 | 1.036784 | -0.0000239 | 1,538 | $1,578.35 | yes | yes |
| 22 | `0xe4d85925f3fb0e4a70606f00bcb9bc5e25f0b083` | VERIFIED | $46,789.73 | 25.5% | $183,518.53 | 1.102514 | -0.0000021 | 48,217 | $4,587.96 | yes | yes |
| 23 | `0x590a071c877576529fd37088c76dedaac362a8ed` | VERIFIED | $46,371.28 | 85.2% | $54,447.32 | 1.159635 | -0.0001328 | 1,202 | $1,361.18 | yes | yes |
| 24 | `0x360b9df71da3b4271c04d61e4c038e3784158ab7` | VERIFIED | $41,690.96 | 68.5% | $60,884.23 | 1.037967 | -0.0000157 | 2,415 | $1,522.11 | yes | yes |
| 25 | `0x5fbfd8282398446029e7a58987becf73e9a2f6cc` | VERIFIED | $26,948.68 | 7.0% | $382,955.95 | 1.143288 | -0.0000256 | 5,594 | $9,573.90 | yes | yes |

## Targets worth more than gas if they crossed 1.00 today

**25 of 25** verified accounts would pay more than gas at 30 gwei and live ETH/USD $1,471.58 (gas cost $51.63 per send): ranks 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25.

| Rank | Address | Expected 5% bonus USD (one send) | Nominal 5% of full debt USD | Gas cost USD | Net over gas USD |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | `0xc70ad21c69cbf3631637f2796a42e94c42013810` | $1,573,165.02 | $3,146,330.05 | $51.63 | $1,573,113.39 |
| 2 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | $380,763.28 | $761,526.56 | $51.63 | $380,711.65 |
| 3 | `0x2bd72f8fb377337c9cc16da4dd2dd274537ffb82` | $634,985.63 | $1,269,971.27 | $51.63 | $634,934.00 |
| 4 | `0x2269ce2753e2967dd5322a56188c3d24435b3588` | $321,044.96 | $642,089.93 | $51.63 | $320,993.33 |
| 5 | `0x34d1231f15da58762a84ead35242896e7fec4ac1` | $314,907.78 | $629,815.57 | $51.63 | $314,856.15 |
| 6 | `0xc3fe8b63ea05e8e27b3f3358d646915d7ed931e4` | $295,859.79 | $591,719.57 | $51.63 | $295,808.15 |
| 7 | `0xa5a1f624e58269f4e0891ad3202c10bd307c3b5d` | $150,160.30 | $300,320.59 | $51.63 | $150,108.67 |
| 8 | `0xf183d5af0552e4a3da385e89c87a46bb09d348ea` | $33,469.79 | $66,939.58 | $51.63 | $33,418.16 |
| 9 | `0x79792c512d1029a640c86f20c9d30ef3643d4d38` | $18,463.31 | $36,926.62 | $51.63 | $18,411.68 |
| 10 | `0x3313495b01228b95ae6b0103ce9e4161a32202bf` | $17,010.85 | $34,021.70 | $51.63 | $16,959.22 |
| 11 | `0xeea0c0e6f8e327bb02231c8ff996b21797d13202` | $9,075.05 | $18,150.10 | $51.63 | $9,023.42 |
| 12 | `0xb09daaff1539630a422c676e3456149cceddc09f` | $7,438.72 | $14,877.44 | $51.63 | $7,387.09 |
| 13 | `0xed1ab35b1d885b561b516dfefbe925b7aa93ad99` | $6,543.83 | $13,087.65 | $51.63 | $6,492.19 |
| 14 | `0x63458fb697d5195b0c2c13f1271c71f564884772` | $3,993.61 | $7,987.21 | $51.63 | $3,941.97 |
| 15 | `0x18c7f129039e2722484024c404e21982a49f4e49` | $3,699.49 | $7,398.98 | $51.63 | $3,647.86 |
| 16 | `0x1ded480959ac0ccc36757e26d10f83df44eae808` | $2,817.67 | $5,635.33 | $51.63 | $2,766.03 |
| 17 | `0x38e3c92a543ed6c87eaed33bcba04b9d30291220` | $6,039.02 | $12,078.05 | $51.63 | $5,987.39 |
| 18 | `0x9ff679ef5e663a223c5ef07fd191e9e7eda90de5` | $3,650.77 | $7,301.53 | $51.63 | $3,599.14 |
| 19 | `0x3ca0d0337063d3973f706988401aaab5fe770a80` | $3,512.19 | $7,024.38 | $51.63 | $3,460.56 |
| 20 | `0x6dc28076d3a1b2f27ba9d0489307ff72fca8bdd4` | $2,106.42 | $4,212.84 | $51.63 | $2,054.79 |
| 21 | `0xacf3e66f755bafb3e9fab16907c666ae87f1561f` | $1,578.35 | $3,156.69 | $51.63 | $1,526.71 |
| 22 | `0xe4d85925f3fb0e4a70606f00bcb9bc5e25f0b083` | $4,587.96 | $9,175.93 | $51.63 | $4,536.33 |
| 23 | `0x590a071c877576529fd37088c76dedaac362a8ed` | $1,361.18 | $2,722.37 | $51.63 | $1,309.55 |
| 24 | `0x360b9df71da3b4271c04d61e4c038e3784158ab7` | $1,522.11 | $3,044.21 | $51.63 | $1,470.47 |
| 25 | `0x5fbfd8282398446029e7a58987becf73e9a2f6cc` | $9,573.90 | $19,147.80 | $51.63 | $9,522.27 |

**Best one:** rank 1 `0xc70ad21c69cbf3631637f2796a42e94c42013810` pays **$1,573,165.02** expected bonus on one send (50% close factor x 5% liquidation bonus on $62,926,600.97 debt), net $1,573,113.39 after gas. Nominal 5% of its full debt is $3,146,330.05.

## Not worth gas (verified, not targets)

None. Every verified row is worth more than gas at this price.

## UNVERIFIED or FAILED rows (not scored, never averaged)

None. All 25 rows are VERIFIED; largest health gap between method A and method B is 0.000000, at or below 0.001.

## Counts

| Item | Value |
| --- | ---: |
| Focus rows | 25 |
| Verified | 25 |
| Targets worth more than gas | 25 |
| Verified but not worth gas | 0 |
| UNVERIFIED or FAILED | 0 |
| Gas cost at 30 gwei (USD) | $51.63 |
| Largest health gap between reads | 0.000000 |
| Other read failures and notes | none |

## Limits

- Both health reads are pinned to the same block, so this proves host and decode agreement at block 26686469, not that the chain state is right. The health at the last liquidation comes from the m283 archive read at each account's last LiquidationCall block.
- Health moves with collateral prices and interest; this is one block, not a forecast. Hours to 1.00 is a straight-line extrapolation of the average fall since the last liquidation.
- The expected bonus assumes the account crosses 1.00 near 0.99 (50% close factor) and a 5% liquidation bonus; reserve bonuses and the small-position close-factor exception (under $2,000) vary, and swap cost, slippage and flash fee are not deducted.
- Gas units come from the m100 simulated repay; a real send uses the keeper gas limit. 30 gwei is a fixed test price; live spot gas is context only.
- Read-only: no sign, no send, no key, no Supabase write.
