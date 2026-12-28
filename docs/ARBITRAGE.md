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

## 8. Same-router executable routes and deploy readiness (2026-12-26)

### 8.1 Why these pairs

The canonical `contracts/FlashLiquidator.sol` `execute(Route)` borrows from an enabled flash lender, runs up to four `Leg`s and repays in the same transaction. A V3 leg uses the one immutable `router` (SwapRouter02) and validates `IUniswapV3Factory(v3Factory).getPool(tokenIn, tokenOut, fee) == leg.pool` plus `allowedPool[leg.pool]`. A pair whose second venue is Aerodrome Slipstream or PancakeSwap V3 needs another router (or factory), so it stays quote-only and cannot run through the canonical contract without a new contract and a new audit.

To make every chain executable with the existing canonical contract, `ARB_EXECUTABLE_PAIRS` uses two Uniswap V3 WETH/USDC fee tiers on the chain's single factory and router: 0.05% and 0.30%. All six pools were read live on 2026-12-26 at 08:31 PST (`2026-12-26T16:31Z`): Ethereum block 26,715,775, Base block 75,564,450, Arbitrum block 536,921,603. `factory.getPool(WETH, USDC, fee)` returned each pool, `fee()` matched the tier and `liquidity()` was above zero. The deploy configs now list both pools in `swapPools` so `setAllowedPool` allows them. The older `ARB_PAIRS` Aerodrome and Pancake quote pairs remain for research, but `arbExecutablePairForChain` and `buildArbExecuteRoute` do not accept them.

`buildArbExecuteRoute` encodes `FlashLiquidator.execute(Route)` with provider 1 (Aave V3 `flashLoanSimple`), `asset` WETH, leg 1 base -> quote on the chosen venue and leg 2 quote -> base on the other. It refuses a non-executable pair, an unknown venue, a zero amount and a `minOut` below the loan. `encodeArbExecuteRoute` returns unsigned calldata. The scanner probes the deployed contract read-only for `maxLoan`, `allowedPool` on both pools, `providerEnabled(1)`, `maxGasPrice`, `paused` and `operator`; it prints `execute readiness: READY` or `NOT READY` with the named reason. It also prepares an execute plan only when the net floor clears and the expected return covers loan + flash fee + contract floor; otherwise it says `NOT PREPARED` and why. No send is wired and no transaction was signed or sent.

New optional env name: `ETHEREUM_RPC_URL` (HTTP/HTTPS only; default `https://ethereum-rpc.publicnode.com`). Existing `BASE_RPC_URL` and `ARBITRUM_RPC_URL` are unchanged.

### 8.2 Fresh measured routes at 08:46 PST (read-only, $500, 30 bps slippage)

Command: `npx tsx scripts/arbitrage-scan.ts --executable --chain all --size-usd 500`. Read at 2026-12-26 08:46 PST (`2026-12-26T16:46Z`). Live Aave flash premium was 5 bps on all three chains; ETH/USD came from the same-block Aave oracle plus market fallback in `src/price-usd.ts`. Every route below has negative net after both pool fees, flash fee, gas, L1 fee (Base only) and slippage. **Every route is NOT PROFITABLE.**

| Chain | Block | Pool A / Pool B | Size WETH | Gross gap USD | Swap fees USD | Flash fee USD | Gas USD | L1 USD | Slippage USD | Net USD | Verdict |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Ethereum (1) | 26,715,800 | Uni V3 0.05% `0x88e6…5640` -> Uni V3 0.30% `0x8ad5…e6D8` | 332,097,178,211,440,691 wei; leg 2 out 316,169,056,964,426,028 wei | -2.36349961 | 1.74978045 | 0.25000000 | 0.02020199 | 0 | 1.50000000 | **-5.88348205** | DOES NOT CLEAR |
| Ethereum (1) | 26,715,800 | Uni V3 0.30% -> Uni V3 0.05% | leg 1 out 499,353,720 USDC; leg 2 out 316,943,463,212,751,963 wei | -1.14461747 | 1.74964491 | 0.25000000 | 0.01923232 | 0 | 1.50000000 | **-4.66349470** | DOES NOT CLEAR |
| Base (8453) | 75,565,999 | Uni V3 0.05% `0xd0b5…F224` -> Uni V3 0.30% `0x6c56…1372` | 332,092,994,042,516,949 wei; leg 1 out 499,660,141 USDC; leg 2 out 316,038,813,302,320,773 wei | -2.01354163 | 1.74875989 | 0.25000000 | 0.00150682 | 0.00000108 | 1.50000000 | **-5.51380942** | DOES NOT CLEAR |
| Base (8453) | 75,565,999 | Uni V3 0.30% -> Uni V3 0.05% | leg 1 out 498,673,996 USDC; leg 2 out 316,354,366,613,135,735 wei | -1.51632018 | 1.74930032 | 0.25000000 | 0.00158826 | 0.00000108 | 1.50000000 | **-5.01720984** | DOES NOT CLEAR |
| Arbitrum (42161) | 536,922,619 | Uni V3 0.05% `0xC696…8D0` -> Uni V3 0.30% `0xc473…B57c` | 332,206,150,520,646,146 wei; leg 1 out 499,822,866 USDC; leg 2 out 316,102,737,829,104,042 wei | -2.15124990 | 1.74921273 | 0.25000000 | 0.00657933 | 0 | 1.50000000 | **-5.65704196** | DOES NOT CLEAR |
| Arbitrum (42161) | 536,922,619 | Uni V3 0.30% -> Uni V3 0.05% | leg 1 out 498,859,297 USDC; leg 2 out 316,530,844,233,734,284 wei | -1.47700001 | 1.74938709 | 0.25000000 | 0.00630569 | 0 | 1.50000000 | **-4.98269279** | DOES NOT CLEAR |

Readiness from the same scan: Ethereum `NOT READY` — deployed `0xeD36…C0Fa` does not answer `allowedPool` (old 7,678-byte build); Base `NOT READY` — deployed `0xb157…807d` does not answer `maxGasPrice` (old 4-argument build); Arbitrum `NOT READY` — no `FlashLiquidator` is recorded (`src/chains.ts` zero placeholder; old `RouteExecutor` is not the canonical contract). All three plans are `NOT PREPARED` because no route clears the net floor. The scan exits 1 because the routes are not profitable and the readiness is false; that is the intended loud result.

### 8.3 Deploy readiness per chain (no transaction sent)

Fresh read at 2026-12-26 08:47 PST (`2026-12-26T16:47Z`): deploy gas estimated with `eth_estimateGas` on the compiled 48,894-byte initcode and config constructor args; gas price from `eth_gasPrice`; ETH/USD from that chain's Aave oracle at the same block. Estimate is an upper bound before the send; re-read before any `--confirm`.

| Chain | Contract | Exact deploy command | Read block | Gas estimate | Gas price | Cost ETH | ETH/USD | Cost USD | Paying wallet |
| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | --- |
| Ethereum (1) | `FlashLiquidator` + constructor-deployed `UniversalCallbacks` | preflight `CHAIN_ID=1 npm run deploy:contract`; send `CHAIN_ID=1 npm run deploy:contract -- --confirm` | 26,715,802 | 10,459,257 | 65,234,644 wei | 0.0006823059 | $1,573.96 | $1.0739 | funded `DEPLOYER_ADDRESS` key (`DEPLOY_KEY`); owner/operator are constructor args only |
| Base (8453) | same | preflight `CHAIN_ID=8453 npm run deploy:contract`; send `CHAIN_ID=8453 npm run deploy:contract -- --confirm` | 75,566,130 | 10,459,257 | 6,000,000 wei | 0.0000627555 | $1,575.71 | $0.0989 | funded `DEPLOYER_ADDRESS` key |
| Arbitrum (42161) | same | preflight `CHAIN_ID=42161 npm run deploy:contract`; send `CHAIN_ID=42161 npm run deploy:contract -- --confirm` | 536,922,705 | 10,490,321 | 20,012,000 wei | 0.0002099323 | $1,574.96 | $0.3306 | funded `DEPLOYER_ADDRESS` key |

Offline plan check: `npm run deploy:universal` (Ethereum), `npm run deploy:universal -- --chain base`, `npm run deploy:universal -- --chain arbitrum`. Arbitrum Morpho and PoolManager were confirmed against official protocol docs on 2026-12-28, so `--accept-candidates` is not needed. `CHAIN_ID=42161 npm run deploy:contract` currently refuses before the key read because `src/chains.ts` holds the zero placeholder and `deployEntryRefusal` rejects it; that guard is pinned by tests and needs Chenzo's decision or the real address recorded after a deploy. The deploy script also uses `MIN_PROFIT_BPS = 1`; the config records 10 for Base/Arbitrum from history, so the owner setup and record must reconcile that after deploy. Every owner command and money script honours `DRY_RUN=true` and needs `--confirm`; this environment has `DEPLOY_KEY` and `DEPLOYER_ADDRESS` unset.


## 9. Arbitrage heartbeat — all venues, all pairs, all chains (m374)

**Definition.** [docs/definitions/arbitrage.md](definitions/arbitrage.md) is the one
normative definition, now indexed in `docs/VOCABULARY.md` rows 61-65 (arbitrage,
price discrepancy, price heartbeat, venue, executable route) and explained in
`docs/GLOSSARY.md`. The code points at that definition: `src/arb-heartbeat.ts`
holds `ARBITRAGE_DEFINITION_PATH` and `ARBITRAGE_REQUIRED_TERMS` matching
`data/canon/arbitrage.json`.

**What the heartbeat does.** `npm run arb:heartbeat` (`scripts/arb-heartbeat.ts`)
probes every configured pair and venue on Ethereum, Base, Arbitrum and Solana,
returns every venue price observation with source and California read time,
compares every same-chain pair across venues, and evaluates every route with the
eight required cost terms from the definition (gross output, input, flash-lender
fee, both swap-leg fees, L2/L1 data fee, base fee and priority-fee bid) plus the
slippage allowance. A positive net builds an unsigned
`FlashLiquidator.execute(Route)` plan with selector, calldata, exact `minOut`
(loan + flash fee + contract floor), deadline and expected return. A quote-only
pair (a venue needing another router or factory) is reported as a candidate with
`NOT PREPARED` and the reason, never as an executable route.

**Rules.**
- A failed price or failed leg quote is `FAILED` with no price and exit code 1;
  it is never zero.
- Cross-chain moves, overnight inventory, liquidation bonuses and unpriced legs
  are not arbitrage and are refused or never candidates.
- Prices for the same pair on different chains are compared separately; a
  discrepancy alone is not profit, only net above zero after all costs is.
- `--send`/`--live` needs `DRY_RUN=false` and `--confirm`; even then this build
  holds no live signer, so nothing is signed or sent. The deployed contracts are
  still `NOT READY` for `execute(Route)` (section 8.2); the plans are unsigned
  preparation, not a claim of execution.
- Single-venue Ethereum pools are returned as `SKIPPED` probes with the reason
  that one venue cannot form a same-chain comparison.

**Tests.** `tests/arb-heartbeat.test.ts` pins the eight-term net, dust profit,
all-price comparison, FAILED-never-zero, per-venue price extraction, profitable
executable plan, quote-only and cross-chain refusals, priority-fee erosion, send
gate and vocabulary/glossary/definition consistency. Evidence: offline fake
prices and routes only; no live network probe was run by the test suite.

## 10. Small spray runner — measured answer, build and fork proof (2026-12-27)

### 10.1 Measured answer: no $100 or $1,000 flash loan pays

Re-measured fresh with the repo scanner on 2026-12-27 from **01:57:24.555Z to
21:58:38.570Z** (`2026-12-27 01:57 PM PST` to `2026-12-27 01:58 PM PST`), 12
read-only `npm run arb:scan -- --chain all --size-usd {100,1000} --json`
samples: 3 quote-mode and 3 `--executable` samples per size across Base,
Arbitrum One and Ethereum mainnet (72 route rows, 0 FAILED rows). Ethereum's
only known pair is the executable Uniswap V3 500<->3000 route, so its row below
combines n=6 across both modes; Base and Arbitrum quote-only rows n=3 and
executable rows n=3. Source: `arb:scan`, public RPCs named per route in
`data/arb-spray-measurement-2026-12-27.json` (`ethereum-rpc.publicnode.com`,
`base-rpc.publicnode.com`, `arb1.arbitrum.io`), 30 bps slippage allowance, live
flash premium 5 bps, gas and L1 read at each block. Summary generated
`2026-12-27 02:05 PM PST` by `npm run spray:measure -- --sample-dir ... --out
data/arb-spray-measurement-2026-12-27.json`. Every cost line is from the
scanner; net is `gap - swap - flash - gas - L1 - slippage`. The gap is already
negative in every measured direction, so there is no gross spread to keep
before any cost is applied. A failed read is shown as `FAILED`, never zero.

**Executable pair: Uniswap V3 WETH/USDC 500 <-> 3000 (best direction per chain)**

| Chain | Size | n | Blocks (first..last) | Read (California) | Best direction | Gap (gross) | Swap | Flash premium | Gas | L1 | Slippage | Net (latest) | Best net | Verdict |
| --- | --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Ethereum mainnet | $100 | 6 | 26724494..26724496 | 2026-12-27 01:57 PM PST | 3000->500 | -$0.29438779 | $0.34987163 | $0.05000000 | $0.01461140 | $0 | $0.30000000 | -$1.00887082 | **-$0.96766467** | DOES NOT CLEAR |
| Ethereum mainnet | $1,000 | 6 | 26724497..26724500 | 2026-12-27 01:58 PM PST | 3000->500 | -$3.00655055 | $3.49871445 | $0.50000000 | $0.01343556 | $0 | $3.00000000 | -$10.01870056 | **-$10.00587473** | DOES NOT CLEAR |
| Base | $100 | 3 | 76091466..76091527 | 2026-12-27 01:57 PM PST | 3000->500 | -$0.33263469 | $0.34989344 | $0.05000000 | $0.00151417 | $0.00000083 | $0.30000000 | -$1.03404313 | **-$1.01121052** | DOES NOT CLEAR |
| Base | $1,000 | 3 | 76091655..76091718 | 2026-12-27 01:58 PM PST | 3000->500 | -$3.38084159 | $3.49893365 | $0.50000000 | $0.00159673 | $0.00000086 | $3.00000000 | -$10.38137283 | **-$10.38136725** | DOES NOT CLEAR |
| Arbitrum One | $100 | 3 | 537259135..537259180 | 2026-12-27 01:57 PM PST | 3000->500 | -$0.32993022 | $0.34988287 | $0.05000000 | $0.00609770 | $0 | $0.30000000 | -$1.03591079 | **-$1.02192991** | DOES NOT CLEAR |
| Arbitrum One | $1,000 | 3 | 537259259..537259301 | 2026-12-27 01:58 PM PST | 3000->500 | -$3.54755906 | $3.49871846 | $0.50000000 | $0.00661714 | $0 | $3.00000000 | -$10.55289466 | **-$10.55289466** | DOES NOT CLEAR |

The other executable direction was also negative on every chain: Ethereum $100
-$1.12012318, $1,000 -$11.04441824; Base $100 -$1.06984783, $1,000
-$10.73937573; Arbitrum $100 -$1.08154760, $1,000 -$10.99832708.

**Quote-only venue pairs (candidates, not executable routes)**

| Chain | Pair | Size | n | Blocks (first..last) | Read (California) | Best direction | Gap (gross) | Swap | Flash premium | Gas | L1 | Slippage | Net (latest) | Best net | Verdict |
| --- | --- | --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Base | Uni500 <-> Slipstream | $100 | 3 | 76091370..76091431 | 2026-12-27 01:57 PM PST | Slipstream->Uni500 | -$0.03090007 | $0.06462062 | $0.05000000 | $0.00305790 | $0.00000083 | $0.30000000 | -$0.44857942 | **-$0.44170276** | DOES NOT CLEAR |
| Base | Uni500 <-> Slipstream | $1,000 | 3 | 76091562..76091624 | 2026-12-27 01:58 PM PST | Uni500->Slipstream | -$0.75137748 | $0.63801838 | $0.50000000 | $0.00242741 | $0.00000087 | $3.00000000 | -$4.89182414 | **-$4.89182414** | DOES NOT CLEAR |
| Arbitrum One | Uni500 <-> Pancake500 | $100 | 3 | 537259079..537259112 | 2026-12-27 01:57 PM PST | Uni500->Pancake500 | -$0.10228035 | $0.05999595 | $0.05000000 | $0.00826255 | $0 | $0.30000000 | -$0.52053885 | **-$0.51380294** | DOES NOT CLEAR |
| Arbitrum One | Uni500 <-> Pancake500 | $1,000 | 3 | 537259135..537259180 | 2026-12-27 01:58 PM PST | Pancake500->Uni500 | -$1.67848385 | $0.59965395 | $0.50000000 | $0.00842805 | $0 | $3.00000000 | -$5.78656585 | **-$5.78640646** | DOES NOT CLEAR |

The other quote-only direction was also negative at every size: Base $100
-$0.51772806, $1,000 -$4.92442782; Arbitrum $100 -$0.52832432, $1,000
-$5.78986057. All 72 route rows, including both directions and each sample's
block, read time and RPC host, are in `data/arb-spray-measurement-2026-12-27.json`.
No row cleared. Every direction had a negative gross gap at both $100 and
$1,000; gas, the 5 bps flash premium and the 30 bps slippage allowance make the
loss larger.

**Break-even gap needed to clear every cost (incl. 30 bps slippage allowance):**

| Size | Mode | Required gross gap (USD) | Required gap (bps) | Latest gap measured | Gap must improve by |
| --- | --- | ---: | ---: | ---: | ---: |
| $100 | quote-only (Base Slipstream->Uni500) | **$0.41767935** | 41.77 bps | -$0.03090007 | $0.44857942 |
| $100 | executable (Ethereum 3000->500) | **$0.71448303** | 71.45 bps | -$0.29438779 | $1.00887082 |
| $1,000 | quote-only (Base Uni500->Slipstream) | **$4.14044666** | 41.40 bps | -$0.75137748 | $4.89182414 |
| $1,000 | executable (Ethereum 3000->500) | **$7.01215001** | 70.12 bps | -$3.00655055 | $10.01870056 |

**Plain answer.** No. At $100 the best net was **-$0.44170276** on Base
Slipstream->Uni500 (n=3, 01:57 PM PST); the best executable net was
**-$0.96766467** on Ethereum mainnet 3000->500 (n=6, 01:57–01:58 PM PST). At
$1,000 the best net was **-$4.89182414** on Base Uni500->Slipstream (n=3, 01:58
PM PST); the best executable net was **-$10.00587473** on Ethereum mainnet
3000->500 (n=6, 01:58 PM PST). The fire cannot stay lit at $100 or $1,000 now:
the gross gap must turn positive by more than **$0.417679** at $100 (quote-only)
or **$0.714483** at $100 (executable), and by more than **$4.140447** at $1,000
(quote-only) or **$7.012150** at $1,000 (executable), to pay swap fees, flash
premium, gas, L1 fee and the 30 bps slippage allowance. No live transaction was
sent.

### 10.2 What was built

- Policy module: `src/arb-spray.ts`. Defaults: $100 per attempt, burst cap 100
  (hard maximum 100). Every attempt reads a fresh quote; a successful attempt
  resets the consecutive-revert counter and repeats the same opportunity at the
  fresh quote pace until the edge stops clearing the floor, a policy cap is hit,
  the send gate or position check refuses, the burst cap is reached, or two
  consecutive attempts revert. A stale, duplicate, changed-edge or failed quote
  stops the burst loudly.
- CLI: `scripts/arb-spray.ts` (`npm run arb:spray`). Strict flags: `--chain`,
  `--size-usd`, `--burst`, `--slippage-bps`, `--rpc-url`, `--contract`,
  `--confirm`, `--dry-run`. It honours `DRY_RUN=true` by default and never sends
  without `--confirm` and `DRY_RUN=false`. A live send also needs the shared send
  gate allowed, the keeper signer equal to `operator()`, contract readiness,
  simulation through `client.call`, pinned fees under the contract gas cap and
  enough gas balance. The signer is resolved only after the gate allows. Every
  attempt prints and appends one durable record to
  `state/arb-spray/attempts.jsonl`: chain, edge, attempt, quote id, block, size,
  result (`success` or `revert`), profit (`netUsd`), gas, worst-case gas, UTC and
  California time. A failed log write prints `FAILED` and exits 1.
- Measurement summary: `src/arb-spray-measure.ts` and
  `scripts/arb-spray-measure.ts` (`npm run spray:measure`). It reads saved
  `arb:scan --json` samples or runs the read-only scanner with `--live`, then
  writes `data/arb-spray-measurement-<date>.json` with n, the read window in
  California and UTC time, blocks, RPC hosts, latest cost breakdown, best and
  worst net, required gross gap, bps and how far the gap must improve. A FAILED
  route stays FAILED with its reason; a malformed or missing cost refuses loud
  and is never zero. No signer, no send, no `--confirm`.
- Front-runner readiness: `src/arb-spray-ready.ts` and
  `scripts/arb-spray-ready.ts` (`npm run spray:ready`). It reads the target
  contract fresh at one pinned block and checks code present, owner and operator
  nonzero and different, `minProfitBps <= 10,000`, gas cap set and at least the
  block gas price, `maxLoan(WETH)` at least the oracle-sized $100 loan, not
  paused, Aave provider 1 enabled, both executable pools allowed, and router,
  V3 factory, WETH, Aave pool and oracle matching the chain pair. Missing code
  or a failed canonical view (including a reverting `maxLoan`) is `FAILED stale
  address ...` and exits 1. `--contract 0x...` lets Chenzo test the newly deployed
  address without a code change. No key, no signer, no send.
- Position check: `sprayPositionVerdict` uses the committed latency research
  `data/host-latency-2026-12-23.json` through `measuredP95FromSweep` and the
  round windows in `src/rounds.ts`: Base `next_block_front` 2,000 ms, Arbitrum
  `round_front` 125 ms, Ethereum `private_backrun` 12 s. It requires
  p95 + the 40 ms sign budget to fit in the window; missing or failed latency
  refuses, a closed window waits and re-quotes, and crossing a boundary refuses.
  Live Ethereum writes use `mainnetWriteTransport` (Flashbots Protect Fast Mode).
- Fork proof: `scripts/arb-spray-fork.ts` (`npm run spray:fork`) starts a local
  anvil fork, deploys the compiled `FlashLiquidator` artifact, configures
  provider 1, both pools, caps and gas, skews the pool with a 10,000 WETH sale,
  then runs the real CLI with `DRY_RUN=false --confirm --burst 2` against the
  local fork only. It uses random local owner/operator keys and prints no key.
- Tests: `tests/arb-spray.test.ts` (28 tests), `tests/arb-spray-measure.test.ts`
  (9 tests) and `tests/arb-spray-ready.test.ts` (9 tests): 46 tests. Every one
  has its own red-then-green proof (mutation, red exit 1 with the named test
  failing, byte-identical restore with sha256 checked, green exit 0 with 1 pass,
  0 fail). Rows 432–477 are in `docs/TEST-RED-PROOFS.md` (477 guard proofs) and
  the matching `KE-432`–`KE-477` rows are in `docs/KNOWN-ERRORS.md` (477 rows).
  Strict mode and typecheck pass; no key printed, no money moved, no paid
  service.

### 10.3 Fork proof (local anvil only, no mainnet send)

Run on 2026-12-27 12:23 PM PST (2026-12-27T20:23:30.779Z), fork block
26724024, upstream `ethereum-rpc.publicnode.com`. Two real Aave flash loans
completed in local fork transactions:

- tx `0x5fffe7d0906f80a292de4b4e6af9932f3dbb6ae65f1454819229bb8f939474b7`
  (block 26724034): Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`
  `FlashLoan` 62,352,626,061,358,467 wei WETH, premium 31,176,313,030,680 wei,
  returned 72,216,021,938,494,177 wei, profit 9,832,219,564,105,030 wei;
  `RouteExecuted` present.
- tx `0xe7761ca4f069d361dfbf78920f116702e9246f2ca931bb0f6cae2b46cd1d0039`
  (block 26724035): same 62,352,626,061,358,467 wei WETH loan and
  31,176,313,030,680 wei premium, returned 72,215,707,278,651,460 wei, profit
  9,831,904,904,262,313 wei; `RouteExecuted` present.
- Owner WETH grew by 19,664,124,468,367,343 wei; contract WETH ended at 0.
  Both attempts succeeded; the spray stopped at its 2-attempt burst cap.
  Log: `/tmp/spray-fork-final.log`. Fork numbers come from a deliberately skewed
  local pool and are proof of mechanics only, not a live opportunity.

### 10.4 Front-runner readiness (fresh chain read, 2026-12-27 02:05 PM PST)

`npm run spray:ready -- --chain ethereum` read the configured mainnet address
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` fresh at block **26724534**
(2026-12-27 02:05 PM PST, `2026-12-27T22:05:23.701Z`,
`ethereum-rpc.publicnode.com`). Code is present (7,678 bytes, the old build),
but the canonical `maxLoan` view reverted. Verdict: **FAILED stale address**,
exit 1. The Base config address `0xb157626af1AFC4438222895540Fad665D97C807d`
is also the old build and Arbitrum is the zero placeholder, so none of the three
configured addresses is ready. No new deploy address is in the repo or env in
this turn; Chenzo is deploying on his own machine.

The readiness command is ready to run the second Chenzo supplies the new
address. It prints READY only when code answers every canonical view and all
wiring matches; otherwise it prints every failed condition and exits 1.

```bash
npm run spray:ready -- --chain ethereum --contract 0x<new-contract>
```

**Exact one-line live fire (not run; blocked until Chenzo's key and a deployed
ready contract exist).**

Machine: BOTH (same command on either). Put the new address in `--contract`.

```bash
DRY_RUN=false npm run arb:spray -- --chain ethereum --size-usd 100 --burst 100 --contract 0x<new-contract> --confirm
```

A live send needs the updated `FlashLiquidator` deployed and ready, the operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` key in `PRIVATE_KEY` (the keeper
key), gas on that operator, and Chenzo's yes on a shown transaction. None of
those exist in this turn, so no live transaction was sent.

### 10.5 Repeat ping tracker (2026-12-27)

When a read-only scan finds a route whose gross gap is strictly above the
measured break-even gap for its size and mode, and whose net after fees and gas
is above zero, the tracker records one opportunity under a stable id
(`opp-<chain>-<size>-<hash>`) with chain, route, size, gross gap, net after fees
and gas, block, first-seen California and UTC time, every ping time, and the
gap-closed time. It pings the same chain/route/size on the named steady interval
`REPEAT_PING_INTERVAL_MS` (60,000 ms, `60 seconds`) until the net closes below
break-even, then stops at that moment. `REPEAT_PING_RATE_LIMIT_BACKOFF_MS`
(300,000 ms) backs off once at the first rate-limit error.

The measured break-even gross-gap thresholds are constants with their source,
read time in California time and sample count (from
`data/arb-spray-measurement-2026-12-27.json`, read 2026-12-27 02:05 PM PST):

| Size and mode | Break-even gross gap | bps | n | Source window |
| --- | --- | --- | --- | --- |
| $100 quote-only | $0.41767935 | 41.767935 | 3 | Base Slipstream->Uni500 |
| $100 executable | $0.71448303 | 71.448303 | 6 | Ethereum Uni3000->500 |
| $1,000 quote-only | $4.14044666 | 41.4044666 | 3 | Base Uni500->Slipstream |
| $1,000 executable | $7.01215001 | 70.1215001 | 6 | Ethereum Uni3000->500 |

`src/arb-spray-ping.ts` is pure (caller injects fresh sample, sleep and log
writer); `scripts/arb-spray-ping.ts` (`npm run spray:ping`) reuses
`arbOpportunitySource` and the shared `createEvmQuoteFn`, writes the durable
ping log to `data/arb-spray-pings.json` and prints one plain-words line per ping
with California time. A failed read is recorded as `FAILED` with null numbers
and its reason, never zero; it stops with no gap-closed time. The CLI never
signs, sends, reads an operator key or accepts `--confirm`/`--send`/`--live`.

Every RPC read in the scanner asks the shared host rate budget first through
`budgetedFetch` under job `spray-ping` (`REPEAT_PING_RATE_BUDGET_JOB` in
`config/rate-budget.json`, hosts `publicnode-eth`, `eth-drpc`,
`publicnode-base`, `base-drpc`, `official-arbitrum`, `arbitrum-drpc`). The
viem transport runs with `retryCount: 0`, so the budget controller owns retries
and host fallbacks. The first rate-limit error during the initial scan also
prints `FAILED` (never zero), backs off for the named
`REPEAT_PING_RATE_LIMIT_BACKOFF_MS` (300,000 ms) once and retries that chain
once; a second failure stops as `FAILED`. The same first-limit backoff rule
holds across the whole initial scan and during tracked pings.

```bash
npm run spray:ping -- --chain ethereum --size-usd 100
```

### 10.6 Consecutive hit streak report (2026-12-27)

The spray runner still hits the same opportunity back to back with a fresh
quote for every attempt and stops on a missed net floor, the policy or burst
cap, or two reverts in a row, exactly as before. Its result and terminal output
now report the streak: `hitsInARow` (highest consecutive hits),
`hitsInStreak`, `currentHitsInARow`, `totalPaidUsd` (sum of worst-case gas plus
L1 for every attempt in the streak, the same basis as the gas cap),
`totalQuotedGasUsd`, `sampleCount` (attempts in the streak), and `endedBy`:
`gap_closed` (missed floor), `cap_reached` (burst or policy cap),
`second_revert`, `not_started` (no hit) or `other` (another loud stop). The
report carries its source (`src/arb-spray.ts` fresh quotes), California read
time and sample count. `scripts/arb-spray.ts` prints one `streak:` line with
those fields.

```bash
npm run arb:spray -- --chain ethereum --size-usd 100 --burst 100
```

Rows 478–485 of `docs/TEST-RED-PROOFS.md` prove the 8 repeat-ping tests,
rows 486–491 prove the 6 consecutive-hit streak tests, and row 492 proves the
initial-scan shared rate budget and first-rate-limit backoff test (15 tests,
492 guard proofs and KE-478–KE-492 in `docs/KNOWN-ERRORS.md`). Each was broken,
run red with exit 1, restored byte-identical (sha256 checked) and run green exit
0. No key was read, nothing was signed or sent, no gas was funded and no paid
service was used. Rows 478–492 live in `docs/TEST-RED-PROOFS.md` (492 guard
proofs) and the matching `KE-478`–`KE-492` rows are in `docs/KNOWN-ERRORS.md`
(492 rows).
