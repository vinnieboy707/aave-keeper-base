# System map — how a liquidation becomes money, and where it stops

This is the one document to read before changing anything. It names every
subsystem, the number each one produces, the policy that constrains it, where the
constraint is enforced, and the API it talks to. Every figure is from this
repository's own measurements, with the document it came from; nothing here is an
estimate presented as a fact.

## The model in one paragraph

Base produces unhealthy Aave V3 borrowers. The keeper discovers which ones exist
(`headstart`), watches the hot set every ~250 ms, and computes what each is worth
(`market`). A policy engine says yes or no in a fixed order (`policy`), a gas bid
decides what the win is worth paying (`gas-bid`, `tip-shelf`), a pre-signed payload
is sent through `landing`, the contract liquidates and swaps, and `payout`,
`ledger` and `reconcile` prove what happened. The search space around that — which
flash provider finances it and which pool absorbs the collateral — is measured by
`universe` and `pools`; `paths` asks whether an atomic cycle pays at all.

```text
chain ──► discovery ──► watchlist ──► opportunity ──► policy ──► bid ──► send
 (Base)     headstart     market        market.ts      policy.ts  gas-bid   landing
                                                                    │
                                        settlement ◄── contract ◄────┘
                                        payout/ledger/reconcile ◄── receipts
```

## The subsystems

| Subsystem | Files | The question it answers |
| --- | --- | --- |
| Discovery | `src/headstart.ts`, `scripts/headstart.ts` | Which borrowers are close to liquidation, and how stale is that list? |
| Watchlist | `src/market.ts`, `src/keeper.ts` | What is this borrower worth right now, after gas and slippage? |
| Policy | `src/policy.ts`, `policy.json` | May this trade happen at all, and in what order are the refusals checked? |
| Bidding | `src/gas-bid.ts`, `src/tip-shelf.ts` | What tip wins without donating the profit? |
| Landing | `src/landing.ts` | When do we give up (two blocks) and at what replacement price? |
| Execution | `src/prepared.ts`, `src/signer.ts`, `contracts/FlashLiquidator.sol` | What exactly is signed, by which key, against which floor? |
| Settlement | `src/payout.ts`, `src/ledger.ts`, `src/reconcile.ts` | Did the money actually arrive, and does the book balance? |
| Search space | `src/flash-universe.ts`, `src/pool-board.ts`, `src/route-plan.ts`, `src/v3-math.ts`, `src/path-finder.ts` | Which lender, which pool, which cycle — and does it clear cost? |
| Observation | `src/event-feed.ts`, `src/pool-book.ts`, `src/dislocation.ts` | What is each pool doing now versus its own normal? |
| Evidence | `scripts/audit-verify.ts`, `scripts/timeline.ts`, `src/policy.ts` (`verifyAuditChain`) | Can every claim be re-derived from the chain and the log? |

## Profit indicators, measured

| Indicator | Value | What it means | Source |
| --- | --- | --- | --- |
| Liquidation events, 72 h | 3,278 (`1,925 / 1,335 / 18` per day) | Two cascade days dominate; the third is the steady state | [EDGE-MEASUREMENT.md](EDGE-MEASUREMENT.md) |
| Won at a tip ≤ 1.5 gwei | 51.2 % of wins, **8.0 % of bonus** | Latency wins are real but small; speed alone is not the business | same |
| Tip shelf (p75) | **15.00 gwei exactly** | Two regimes with a hard edge; bid the shelf, not the average | same |
| Clears a $25 gas cap and the 500 bps floor | 16.7 % of events | The floor, not gas, locks out most of the market (58.4 % fail the floor) | same |
| Median debt | $559 (p75 $1,789) | Most events are too small for a $60 gas attempt | same |
| Bonus by tier | 224 × 500 bps, 133 × 600, 7 × 750, 1 × 850 | The 500 bps tier is where the volume is and where the floor bites | same |
| Aave flash premium | **5 bps**, read live | V2's 0.09 % is wrong on V3; never hardcode either | [COMPETITION.md](COMPETITION.md) |
| Balancer flash fee | **0 bps** | The zero-fee lender for the same asset | `npm run universe` |
| Break-even win rate | **5.4–22.3 % per attempt** | Fixed cost is low (0.6–0.8 wins/month); the loss gas is what kills | [PROFIT-AUDIT-REAL.md](PROFIT-AUDIT-REAL.md) |
| Measured win rate | **0 %** | The honest position; 0–2 wins/month is the realistic band | same |
| Quiet pools found | 18 ranked, 6 with ≥10 bps divergence, 14/18 clear the gate | The pool ranking's search space at the sampled blocks | [POOL-SEARCH.md](POOL-SEARCH.md) |
| Atomic cycles | 868 enumerated, 0 profitable at $1,000 | The path scan's answer today, after fees, gas and flash fee | same |
| Latency budget | 805 ms send path vs 2,000 ms block | `POLL_MS ≤ 250`, `ARM_TTL_MS ≤ 5,000`, enforced by `timeline --check` | [TIMELINE.md](TIMELINE.md) |

## Policies, and where each one is enforced

`policy.json` (version 2). Every field is read by `src/policy.ts`; the ones marked
*evaluate* are checked in the fixed refusal order documented in
[POLICY.md](POLICY.md#enforcement-order).

| Field | Value | Enforced by |
| --- | --- | --- |
| `maxDebtToCoverUsd` | 5000000 | evaluate; `src/caps.ts` before signing |
| `maxDailyRepayUsd` | 25000000 | evaluate; caps |
| `maxDailyGasUsd` | 300 | evaluate; `src/ops.ts` |
| `minProfitOverGasUsd` | 0 | evaluate and `src/profit-floor.ts`; net after gas and swap cost must be above zero (m321 removed the positive floor; a positive value is refused at policy load) |
| `maxGasPriceGwei` | 50 | evaluate; `gas-bid` |
| `maxPriorityFeeGwei` | 15 | evaluate; `gas-bid`, `tip-shelf` |
| `maxHealthFactor` | 1.00 | evaluate (not liquidatable above) |
| `minHealthFactor` | 0.5 | evaluate (below is suspect data) |
| `maxSlippageBps` | 100 | evaluate, against the opportunity's own slippage |
| `minBonusBps` | 0 | policy load (no bonus floor; loose-profit rule) |
| `maxGasUsd` | 60 | evaluate; `route-plan` gate; `caps` |
| `tipShareBps` / `maxTipShareBps` | 2000 / 8000 | `competition`, `gas-bid` |
| `tipEscalationStepBps` | 2000 | `gas-bid` ladder |
| `maxFlashFeeBps` | 10 | `keeper`, `payout` (a provider above it is refused) |
| `requirePayoutVerification` | true | `keeper` after the receipt |
| `blockSanctionedBorrowers` | true | `sanctions` via `config` |
| `maxConsecutiveFailures` | 3 | `recordFailure` halts the loop |
| `cooldownMs` | 1000 | evaluate |
| `allowedDebtAssets` / `allowedCollateralAssets` | empty = all | evaluate |
| `requireFlashFunding` | true | evaluate; `keeper` |
| `requireOperatorSeparation` | true | `signer`, `reconcile` |

Changing a limit is a change to `policy.json` plus a test; the digest is printed by
every gate. `tests/policy.test.ts` and `tests/limits.test.ts` pin the values.

## API reference, verified on chain

Every address below was called at least once from this repository and, on
7 December 2026, returned code. Byte counts are from `eth_getCode`, so a proxy or
an EOA masquerading as a protocol is visible before it costs anything.

| API | Address | Code | Entry points used |
| --- | --- | --- | --- |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | 1,933 B | `liquidationCall`, `flashLoanSimple`, `getReserveData`, `getUserAccountData` |
| Aave Oracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | 2,766 B | `getAssetPrice` |
| Aave DataProvider | `0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A` | 7,435 B | `getReserveConfigurationData`, `getReserveTokensAddresses` |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | 24,512 B | `flashLoan`, `getProtocolFeesCollector` |
| Balancer fee collector | via the Vault | — | `getFlashLoanFeePercentage` |
| Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | 15,623 B | `flashLoan` |
| Uniswap V4 PoolManager | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | 24,009 B | `unlock`, `swap`, `sync`, `settle`, `take`, `getSlot0` |
| Uniswap V3 Factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | 24,535 B | `getPool` |
| SwapRouter02 | `0x2626664c2603336E57B271c5C0b26F421741e481` | 24,497 B | `exactInput`, `multicall` |
| QuoterV2 | `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` | 8,273 B | `quoteExactInput` |
| WETH (Base) | `0x4200000000000000000000000000000000000006` | 2,041 B | ERC-20 |
| Winner contracts (3) | `0xd12810b1…4b3f`, `0xd8413bf7…e2e7`, `0x9e83894b…7994` | 170 / 72 / 11,356 B | observed in `data/winners.txt` |
| Empty wallets (2) | `0xB2B33E94…E13A0`, `0xbdf5cC5F…407a` | **none** | documented as unfunded in [INCIDENTS.md](INCIDENTS.md) |

Two addresses in the docs have no code on purpose: they are the empty deploy and
owner wallets from the incident write-up, not protocol references.

## Refusal taxonomy — every "no" has a name

- **Policy** (fixed order, from `evaluate()` in `src/policy.ts`): `halted`,
  `sanctionsUnavailable`, `sanctionedBorrower`, `requireFlashFunding`,
  `unaffordableDirect`, `debtAssetNotAllowed`, `collateralNotAllowed`,
  `minHealthFactor`, `maxHealthFactor`, `minBonusBps`, `maxGasUsd`,
  `maxDebtToCoverUsd`, `maxDailyRepayUsd`, `maxDailyGasUsd`, `minProfitOverGasUsd`,
  `maxGasPriceGwei`, `maxSlippageBps`, `cooldownMs`.
- **Bid**: `clampedBy: 'policy'`, `clampedBy: 'profit'`, `no-bid` when net after
  gas and swap cost is zero or below (`minProfitOverGasUsd` is 0, m321).
- **Provider** (`src/flash-universe.ts`): `asset-not-offered`, `size-too-small`,
  `fee-above-cap`, `no-provider-offers-asset`, `no-provider-with-size`,
  `empty-universe`.
- **Route** (`src/route-plan.ts`): `gas-above-per-trade-cap`, `pool-contested`,
  `pool-illiquid`, `pool-too-shallow`, `floor-unreachable`, `cost-above-bonus`.
- **Contract** (`FlashLiquidator`, `liquidateRoute`/`execute`; the retired `RouteExecutor` name): `UnknownProvider`, `AssetNotOffered`,
  `AmountAboveProviderSize`, `TooManyLegs`, `BadLegs`, `BadPool`,
  `DynamicFeeUnsupported`, `UnsupportedHook`, `BadRoute`, `NotProfitable`,
  `DeadlineExpired`, `Paused`, `NotOperator`, `NotProvider`, `NotPending`.

If a log line says "no", it says which of these. That is the difference between a
system you can operate and one you can only restart.

## Where the money leaks, in order

1. **Gas on lost races.** 5.4–22.3 % of attempts must win just to pay for the
   losses; the keeper has measured 0 %. This is the largest leak.
2. **The profit floor, in the wrong unit.** v1 demanded 500 bps of *seized
   collateral*, which 58.4 % of events cannot clear at any gas price, because a 5%
   bonus is only 476 bps of that value. The live v2 contract demands 300 bps of
   *debt repaid* and a 5% bonus clears it. This leak was the contract's, and the
   contract changed on 9 Dec 2026; the measurement has not been re-run since.
3. **Latency.** 51.2 % of wins are latency wins but carry 8 % of the bonus; the
   remaining value is contested at the 15 gwei shelf, where a slow keeper is not
   present.
4. **Pool choice.** Selling seized collateral into the deepest pool is the trade
   everyone else is in; the ranking exists because that is where the edge is not.

## How to verify each layer

```bash
npm run verify                     # every gate, including the contract and docs
npm run universe                   # discover flash providers, fees and sizes
npm run pools                      # rank pools by neglect, replay the cost gate
npm run paths                      # every cycle, confirmed by QuoterV2
npm run feed                       # per-pool stream and a staleness line
npm run status                     # what the keeper sees right now
npm run preflight                  # policy, keys, signer, wiring, before a live run
npm run timeline -- --check        # latency budget
npm run ledger:verify && npm run audit:verify && npm run reconcile
BASE_RPC_URL=… npm run test:fork   # the multi-provider contract on live Base
```

## What is not wired yet

- The keeper's send path still calls the original single-source `liquidate`. The
  multi-provider `FlashLiquidator.execute` has calldata, a shared fixture, 18 fork tests and
  measured gas, but no deployed address; switching the call site is a deployment,
  not a redesign.
- `npm run feed` is a script, not part of the keeper loop.
- The rolling book and the spread z-score are instrumentation until a sample shows
  either finding a known winner.
- Path scanning is a search, not a strategy: 0 profitable cycles at $1,000 today
  is the measurement, not a defect.
