# Arbitrage — second opportunity source (read-only)

[← docs map](INDEX.md)

**Definition:** [docs/definitions/arbitrage.md](definitions/arbitrage.md) defines arbitrage across all chains and flash lenders, with machine data `data/canon/arbitrage.json`. This page documents the read-only scanner beside it.

`src/arbitrage.ts` is the second opportunity source beside liquidations. It
quotes two venues for the same pair at one block, computes the gap, and counts
the net as the gap minus the swap fee on both legs, the flash-loan fee, gas,
the Base L1 fee and the slippage allowance. Every number comes from a live read
or quote and names its source and its California read time. A failed quote is
reported as `FAILED` with its reason and is never a zero.

- Library: `src/arbitrage.ts`
- Read-only scanner: `scripts/arbitrage-scan.ts` (`npm run arb:scan`)
- Rule tests: `tests/arbitrage.test.ts`
- Default mode: read-only. `DRY_RUN` is true by default. A send needs `--confirm`
  and `DRY_RUN=false`, and this build has no on-chain arbitrage executor wired,
  so the scanner refuses and prints the read-only boundary.

## 1. What was copied from the working Chronos repos

Read 2026-12-22 in America/Los_Angeles from `vinnieboy707/chronos-console`
(cloned at main `a9711c9`) and `vinnieboy707/chronos-arb-contracts` (README and
`docs/EXECUTOR.md` fetched through the GitHub API).

| Source (file and lines) | What it does there | What was copied here |
| --- | --- | --- |
| `chronos-console/ingest/chronos-console/lib/engine.cjs` lines 11-12 | `flashPremium(amount, premiumBps) = ceil(amount * bps / 10000)` | The rule that the flash fee is rounded up, and the live Aave `FLASHLOAN_PREMIUM_TOTAL()` (5 bps at the read) as the input fee in `evaluateArbDirection` / `arbOpportunitySource`. |
| `chronos-console/ingest/chronos-console/lib/engine.cjs` lines 31-46 | `evaluateCycle`: quote every leg in order, `gross = end - start`, `contractProfit = gross - premium`, `net = contractProfit - gasCostAsset`; a failed or zero quote returns null | The two-leg direction shape in `evaluateArbDirection`: leg 1 quotes base→quote, leg 2 quotes quote→base with the exact leg 1 output, and the net formula in `computeArbNet`. The null return is fixed to a loud `FAILED` (F2). |
| `chronos-console/ingest/chronos-console/lib/engine.cjs` lines 127-140, 152-170 | `impactBps`; `decide` refuses a route below the floor (`netUsd < floorUsd`) or over the impact cap | The floor rule is delegated to the keeper's `src/profit-floor.ts` and the cap rule to `src/caps.ts`, so both opportunity sources share one rule (F3, F5). |
| `chronos-console/ingest/chronos-console/lib/costbreak.cjs` lines 25-28 | named cost parts (pool fee, price impact, flash loan, gas) and `rawBps = netBps + totalBps` | `computeArbNet` subtracts each cost by name: swap fee on leg 1 and leg 2, flash fee, gas, L1 fee, slippage (F4). |
| `chronos-console/ingest/chronos-console/lib/scan.cjs` lines 160-170, 240-300 | screen and optimise the best cycles, count the lender fee in the floor | Read only. Its venue discovery/lender machinery and its quote-budget loop were not copied: the keeper quotes two named venues and reports every quote loudly. |
| `chronos-console/ingest/chronos-console/venues.json` (uniswap_v3, pancake_v3, source notes read 2026-12-22) | Arbitrum Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, PancakeSwap V3 QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, Pancake WETH/USDC pool `0x7fCDC35463E3770c2fB992716Cd070B63540b947` | The two Arbitrum venues in `ARB_PAIRS`. |
| `chronos-arb-contracts/docs/EXECUTOR.md` lines 23-25, 64-65, 95-109 (read 2026-12-22) | Aave flash premium 5 bps read by `FLASHLOAN_PREMIUM_TOTAL()`, lender fee in the floor, refuse when `profit - gasCostAsset` is not strictly above 1 cent | Live `FLASHLOAN_PREMIUM_TOTAL()` read in the scanner and the zero line via `arbFloorVerdict` (F3). |
| `chronos-arb-contracts/README.md` lines 155-166 (read 2026-12-22) | Honest economics: no competitive edge on a major pair; the executor is an instrument that trades when an edge clears fees, gas and the 1-cent floor | Recorded as the baseline for the live result in section 3; the deployed inert Arbitrum contract is NOT copied (F7). |

What was NOT copied: the Chronos contract itself, its lender selection, its
five-leg cycle search, its quote cache, its receive path and its send/keys
code. Only the working cycle math, the named cost decomposition and the venue
addresses were used.

## 2. Venues, pairs, sources and read times

Every address in this document is an external venue, pool, quoter or oracle contract: example address, not ours — 0x61fFE014bA17989E743c5F6cB21bF9697530B21e, 0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997, 0x7fCDC35463E3770c2fB992716Cd070B63540b947, 0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a, 0xd0b53D9277642d899DF5C87A3966A349A798F224, 0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0, 0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59, 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156, 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5, 0xC6962004f452bE9203591991D15f6b388e09E8D0, 0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7, 0x794a61358D6845594F94dc1DB02A252b5b4814aD.

| Chain | Pair | Venue A (quoter, pool) | Venue B (quoter, pool) | Source and California read time |
| --- | --- | --- | --- | --- |
| Base (8453) | WETH/USDC | Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, pool `0xd0b53D9277642d899DF5C87A3966A349A798F224`, fee tier 500 (5 bps) | Aerodrome Slipstream Quoter `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0`, pool `0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59`, tickSpacing 100, live fee() 146 (1.46 bps) | `data/base-venues.json` read 2026-12-18 02:06:36 PST; `docs/audit/m231-base-weth-usdc-roundtrip-2026-12-20.md` read 2026-12-20 08:48:23 PST; oracle `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`, Aave pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` (`src/chains.ts` lines 138-143, read 2026-12-22). |
| Arbitrum One (42161) | WETH/USDC | Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, pool `0xC6962004f452bE9203591991D15f6b388e09E8D0`, fee tier 500 (5 bps) | PancakeSwap V3 QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, pool `0x7fCDC35463E3770c2fB992716Cd070B63540b947`, fee tier 500, live fee() 100 (1 bps) | `chronos-console/venues.json` read 2026-12-22; `data/arbitrum-venue-fees-2026-12-21.json` read 2026-12-21 11:21:54 PST; oracle `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7`, Aave pool `0x794a61358D6845594F94dc1DB02A252b5b4814aD` (`src/chains.ts` lines 198-208, read 2026-12-22; `config/chains/arbitrum.json` read 2026-12-21 10:48:02 UTC = 02:48:02 PST). |

The scanner pins one block, reads both Aave oracle prices, the Aave
`FLASHLOAN_PREMIUM_TOTAL()`, the gas price and each pool's `fee()` at that
block, and quotes every leg through the venue's own quoter. On Base it also
reads the OP-stack `GasPriceOracle.getL1Fee` through `src/l1-fee.ts`; on
Arbitrum it records zero L1 fee with the reason.

## 3. Live quote numbers measured

Command: `npm run arb:scan -- --chain all --size-usd 500` (read-only, no key,
public RPC endpoints: `base-rpc.publicnode.com` and `arb1.arbitrum.io`).

| Chain | Block | Quote read (California) | Direction | Leg 1 out | Leg 2 out | Gap USD | Swap fees USD | Flash fee USD | Gas USD | L1 USD | Slippage USD (30 bps) | Net USD | Floor USD (gas (zero line)) | Verdict |
| --- | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Base | 73,600,709 | 2026-12-21 07:35 PM PST (`2026-12-22T03:35:19Z`) | Uniswap V3 → Slipstream | 332,092,994,042,516,949 wei WETH → 499,678,019 USDC (Uniswap V3, gas 81,586, read 07:35:17 PM PST) | 499,678,019 USDC → 331,910,505,685,677,750 wei WETH (Slipstream, gas 199,042, read 07:35:18 PM PST) | -0.27475490 | 0.32293621 | 0.25000000 | 0.00253509 | 0.00000117 | 1.50000000 | **-2.35022737** | 0.01253509 | DOES NOT CLEAR |
| Base | 73,600,709 | 2026-12-21 07:35 PM PST | Slipstream → Uniswap V3 | 332,092,994,042,516,949 wei WETH → 499,621,814 USDC (gas 202,740) | 499,621,814 USDC → 331,698,751,991,016,341 wei WETH (gas 86,327) | -0.59357177 | 0.32275345 | 0.25000000 | 0.00261132 | 0.00000117 | 1.50000000 | **-2.66893771** | 0.01261132 | DOES NOT CLEAR |
| Arbitrum | 535,551,733 | 2026-12-21 07:35 PM PST (`2026-12-22T03:35:21Z`) | Uniswap V3 → Pancake V3 | 332,206,150,520,646,146 wei WETH → 499,814,669 USDC (Uniswap V3, gas 106,035, read 07:35:19 PM PST) | 499,814,669 USDC → 331,677,597,824,469,978 wei WETH (Pancake V3, gas 125,825, read 07:35:20 PM PST) | -0.79551913 | 0.29997167 | 0.25000000 | 0.00697940 | 0 | 1.50000000 | **-2.85247020** | 0.01697940 | DOES NOT CLEAR |
| Arbitrum | 535,551,733 | 2026-12-21 07:35 PM PST | Pancake V3 → Uniswap V3 | 332,206,150,520,646,146 wei WETH → 499,818,260 USDC (gas 162,774) | 499,818,260 USDC → 331,867,220,028,882,959 wei WETH (gas 93,988) | -0.51012074 | 0.29986016 | 0.25000000 | 0.00772900 | 0 | 1.50000000 | **-2.56770990** | 0.01772900 | DOES NOT CLEAR |

Inputs in that read: Base amount in 332,092,994,042,516,949 wei WETH, oracle
WETH $1505.60 and USDC $0.99977, gas price 6,000,000 wei; Arbitrum amount in
332,206,150,520,646,146 wei WETH, gas price 20,000,000 wei, oracle WETH price
from the same block. Every quote succeeded (0 failed quotes in this read). The
result matches `chronos-arb-contracts/README.md` lines 155-166 (read
2026-12-22) and `docs/PROFIT-OPTIONS.md` Track B (read 2026-12-22): a major
pair loses money on a round trip after both pool fees and gas, before any
slippage allowance. The scan is honest about that instead of reporting zero.

## 4. Faults and missing pieces, fixed with a test

Each row names the source and read time, the fix in this repo, and the guard
test in `tests/arbitrage.test.ts` that fails if the fault returns.

| ID | Fault or missing piece (source, read time) | Fix in this repo | Guard test |
| --- | --- | --- | --- |
| F1 | `aave-keeper-base` had no arbitrage opportunity source; liquidations were the only source (`src/keeper.ts` pass and `docs/PROFIT-OPTIONS.md` Track B, read 2026-12-22). | New `src/arbitrage.ts` (`arbOpportunitySource`, `evaluateArbDirection`) and read-only `scripts/arbitrage-scan.ts` (`npm run arb:scan`) beside the liquidation path; listed in `docs/RUNBOOK.md` and `docs/INDEX.md`. | `opportunity source quotes both venues read-only and reports FAILED when all fail`; `arbitrage docs name every source, fault, fix and read time` |
| F2 | Chronos drops a failed quote from the route silently: `engine.cjs` line 37 returns null when a leg quote fails, and `scan.cjs` leaves failed quotes out of the screen (read 2026-12-22). | Any failed leg (network, revert, zero output, missing gas estimate) returns `status: 'FAILED'` with the venue, leg and reason; a failed leg has no `amountOut` and no `net`, never 0. | `failed live quote is reported FAILED and never zero` |
| F3 | Chronos uses its own `floorUsd`/`MIN_PROFIT_USD`; the keeper zero line is net after gas above zero, with no extra floor (`src/profit-floor.ts`; `chronos-arb-contracts/docs/EXECUTOR.md` lines 64-65, both read 2026-12-22). | `arbFloorVerdict` delegates to `profitFloorVerdict` with `DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0` and the route's live quote gas cost; net zero or below is refused (m321). | `floor: net must be above zero after gas (m321 zero line)` |
| F4 | Chronos `engine.cjs` lines 37-44 subtract only the flash premium and gas inside `evaluateCycle`; pool fees, impact and slippage are counted separately in `costbreak.cjs` lines 25-28 (read 2026-12-22). The task requires them all in net. | `computeArbNet` subtracts the gap minus swap fee on both legs, flash fee, gas, L1 fee and slippage, each by name; a NaN or negative input throws. | `net math: gap minus both swap fees, flash fee, gas, L1 and slippage` |
| F5 | Chronos caps are scanner-local (`MAX_SLIPPAGE_BPS`, `decide` lines 152-170, read 2026-12-22) and are not the keeper's policy caps. | `arbCapVerdict` delegates to `checkCaps` in `src/caps.ts`, so trade, gas and daily caps apply and daily caps cannot be overridden. | `cap: policy trade, gas and daily caps refuse the route` |
| F6 | A Chronos replay/executor can send; the keeper rules are: stop after two reverts, replay with a fresh quote until it stops clearing the floor, DRY_RUN true by default, any send needs `--confirm`, surface read-only (`src/allow-paths.ts` line 72, `src/replay.ts` line 48, read 2026-12-22). | `recordArbRevert` stops at 2 consecutive reverts; `runArbReplay` re-quotes every pass and stops at floor, cap, failed quote, send gate or two reverts; `arbSendGate` refuses without `--confirm`, while `DRY_RUN` is unset/true, or with `--dry-run`; `arbReadOnlyGuard` names the read-only boundary. | `two reverts in a row stop the route and a success resets the count`; `no send without --confirm`; `no send while DRY_RUN is true (the default)`; `replay re-quotes a winner until it stops clearing the floor` |
| F7 | No key-free live quote path in the keeper: `src/oneinch.ts` requires `ONEINCH_API` (read 2026-12-22) and `chronos-arb-contracts/README.md` line 5 (read 2026-12-22) says the canonical `ChronosFlashArbV4` is not deployed; no arbitrage executor is wired in `aave-keeper-base`. | Direct on-chain quotes through each venue's own QuoterV2 / Slipstream Quoter over public RPC; live pool `fee()`, live Aave `FLASHLOAN_PREMIUM_TOTAL()` and live Base `GasPriceOracle.getL1Fee`; no key read, no contract copied, no send wired. | `arbitrage docs name every source, fault, fix and read time`; `opportunity source quotes both venues read-only and reports FAILED when all fail` |
| F8 | `BASE_RPC_URL` in this workspace is a `wss:` URL; an HTTP client against it failed with `HTTP request failed` (first `npm run arb:scan` run, 2026-12-21 07:34 PM PST). | The scanner accepts an env RPC only when it is `http:` or `https:` and otherwise uses the documented public HTTP endpoint (`base-rpc.publicnode.com` / `arb1.arbitrum.io`); the first good run at 07:35 PM PST read both chains. | `arbitrage docs name every source, fault, fix and read time` |

## 5. Commands

```bash
npm run arb:scan                                  # both chains, $500, 30 bps slippage, read-only
npm run arb:scan -- --chain base --json           # Base only, machine-readable
npm run arb:scan -- --chain arbitrum --replay     # fresh quotes each pass, stop below floor
npm run arb:scan -- --send                        # refused: needs --confirm; read-only build
npm test -- tests/arbitrage.test.ts               # rule tests
```

Pace: the scanner waits 250 ms between quote calls and pins one block per
chain, so a full both-chain read is about 12 RPC calls. It never signs, never
sends and never reads a key.

## 6. Red then green proofs (run 2026-12-21 07:40 PM PST, `2026-12-22T03:40Z`)

Each rule test was run against a one-line revert of `src/arbitrage.ts`, then
run again with the file restored (`cmp` confirmed the restore). Command:
`node --import tsx --test --test-name-pattern=<name> tests/arbitrage.test.ts`.

| Rule | Reverted change | Red exit | Green exit |
| --- | --- | ---: | ---: |
| net math | `netUsd` dropped the swap fees, L1 fee and slippage | 1 | 0 |
| floor | default margin changed from `DEFAULT_MIN_PROFIT_OVER_GAS_USD` (0.01) to 0 | 1 | 0 |
| cap | `arbCapVerdict` returned `{ ok: true }` | 1 | 0 |
| two reverts | stop threshold changed from `ARB_MAX_CONSECUTIVE_REVERTS` (2) to 99 | 1 | 0 |
| failed quote loud | leg 1 failure reason changed to a generic string without the quote reason | 1 | 0 |
| no send without `--confirm` | `--confirm` check disabled | 1 | 0 |
| no send while `DRY_RUN` | `DRY_RUN` default flipped to false | 1 | 0 |
| fresh-quote replay | floor stop disabled in `runArbReplay` | 1 | 0 |

The full file then passed 10 of 10 tests, exit 0.

## 7. Optimal size (m348)

The section 6 argmax of [docs/definitions/arbitrage.md](definitions/arbitrage.md) is implemented in `src/arb-size.ts` (`optimiseArbSize`), with the machine record in `data/canon/arbitrage.json` and pinned tests in `tests/arb-size.test.ts`. For a two-leg round trip it simulates both legs from measured pool state (`slot0().sqrtPriceX96`, `liquidity()`, `fee()`, `token0()`, `token1()`, `decimals()` for both tokens), subtracts the flash-lender fee, both swap fees, price impact and the measured fixed costs, and returns L_star over the feasible range set by the lender's measured liquidity and each leg's measured pool depth. There is no fixed cap; a safety cap at or below L_star marks the result `capped`, not `optimal`. `readArbPoolDepth` makes the listed reads and returns FAILED on any failed read, zero liquidity or missing USD price.

The read-only scanner `scripts/arbitrage-scan.ts` (`npm run arb:scan`) now wires the optimiser at the same pinned block: it reads both venue pools with `readArbPoolDepth`, reads the Aave V3 lender capacity with `readAaveAvailableLiquidity` (`getReserveData(base).aTokenAddress` then `balanceOf(aToken)`), and bounds each leg with `readArbTickBound`, which makes the tick-crossing reads (`slot0().tick`, `tickSpacing()`, `tickBitmap(int16)`, `ticks(int24)`) to find the next initialized tick in the swap direction. The scanner reports one `optimalSize` object per route: `OK` with the size and net, or `FAILED` / `REFUSED_TICK_CROSSING` with the reason. A size that would cross an initialized tick is never used; the scan prints the tick bound and exits non-zero. Fixed costs passed to the optimiser are the route's measured gas USD, measured Base L1 fee USD and zero extra priority bid above `eth_gasPrice`. The argmax wiring is pinned by `tests/arb-size.test.ts` and was typechecked and checked by the repo gate; no live read was made for this doc change.
