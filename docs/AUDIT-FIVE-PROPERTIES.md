# Five properties, and the tests that hold them

This page answers one question: what stops this executor from losing money, and which test proves it. Each property names a test. A property with no test is called what it is: unproven.

Both Solidity suites ran on this host on 2026-12-10 with `forge` 1.10.1: `forge test` gives 45 passed, 0 failed, 22 skipped (the fork suites skip without a URL), and `forge test --fork-url https://base-rpc.publicnode.com --fork-block-number 68559587` gives 73 passed, 0 failed, 0 skipped. The integer maths is also mirrored in `tests/provider-math.test.ts`, which proves the direction of each division for concrete inputs. What a passing fork run does **not** prove is a completed repayment: see (b).

## The table

| # | Property | Test | Status |
| --- | --- | --- | --- |
| a | Every division rounds the way the protocol needs | `tests/provider-math.test.ts` (executed) and `Properties.fork.t.sol` (written) | **Executed** for the maths; contract not executed |
| b | A non-zero fee still repays; an uncoverable loan reverts by name | `Properties.fork.t.sol` — `testForkAaveQuotesAPremiumInsideTheCallback`, `testForkBalancerQuotesItsFeeInsideTheCallback`, `testForkMorphoRunsTheCallback`, `testForkV3PoolQuotesItsFeeInsideTheCallback`, `testForkLosingRouteStopsAtTheRepaymentCheck`, `testForkRefusesMoreThanTheProviderHolds` | **Ran, all pass**. The named error and the repayment gate are proved; a *completed* repayment is **unproven** |
| c | A callback is entered only by its provider, only for a live route | `Properties.t.sol` — `testTheV3CallbackRefusesAStrangerBeforeItTouchesTheHash`, `testNoCallbackRunsWithoutALiveRoute`; `RouteExecutorProviders.t.sol` — `testEveryCallbackRefusesAStranger` | **Ran, all pass** |
| d | Pause, per-trade cap and per-day cap hold when hit mid-flight | `Properties.t.sol` — `testAPauseDuringTheLoanIsCaughtInsideTheCallback`, `testAPauseStopsTheRouteAtTheFrontDoor`, `testAmountAboveTheCapIsRefusedByName`, `testAnAssetWithNoCapCannotTrade` | Pause: **ran, passes**. Per-trade cap: **ran, passes**. Per-day cap: **unproven** — the contract has no view of a day (F2) |
| e | Balance never ends below pre-loan; hash used once; no callback without a route | `Properties.fork.t.sol` — `testForkBalanceNeverEndsBelowPreLoan`; `Properties.t.sol` — the two above | **Ran, all pass** |

## a. Rounding, every division

`contracts/FlashLiquidator.sol`, both contracts. "Down" means truncation: the result is at or below the exact value. The three oracle-priced rows this table used to carry were v1 arithmetic: the deployed floor is now a share of the debt the Pool actually repaid (`_profitFloor`, line 391), and the `oracle` immutable is kept for the constructor only.

| Where | Expression | Direction | Who wins |
| --- | --- | --- | --- |
| `FlashLiquidator` floor | `_profitFloor(covered)`: `(covered * bps) / 10_000` | down | the caller, by less than one unit of debt |
| `RouteExecutor._floor` | `((borrowed * price) / 10**dec) * bps / 10_000` | down twice | the caller, by at most one wei |
| `RouteExecutor._floor` | `* 10**dec / price` | down | the caller, by at most one wei |
| `RouteExecutor._v2Fee` | `(borrowed * bps) / (10_000 - bps) + 1` | down, then **up by one** | **the protocol** |

The measured result: the profit floor is at or below the exact floor and never more than 1 wei below it. A Uniswap V2 repayment is at or above what the pair's `k` check needs, and at most 1 wei above it.

That last row is the Origin lesson. In their Balancer strategy audit, exact maths left the required withdrawal 2 wei short and the call reverted. Our V2 path has the opposite guard: the `+1` is exactly the wei that a pair's ceiling division would otherwise take. `tests/provider-math.test.ts` shows the case: 1 WETH at 30 bps requires 1 wei more than the exact division returns, and the `+1` supplies it.

Can any amount come out 1 wei short? **No, not on the repayment side.** Aave, Balancer, Morpho and the V3 pool are repaid with exact sums (`amount + fee`), which the provider accepts at equality. The V2 pair is repaid with the ceiling plus one. The floor is the only value that rounds down, and a floor is a minimum profit, not a debt: 1 wei under exact costs 1 wei of profit and cannot cause a revert.

## b. Repayment

**The named-error half is covered. The completed-repayment half is not.**

`testForkRefusesMoreThanTheProviderHolds` borrows one wei more than the Vault holds and asserts `AmountAboveProviderSize` — a named error, raised before any loan is requested. That is the "not an empty revert" requirement, and it is written.

The four quote tests (`testForkAaveQuotesAPremiumInsideTheCallback`, `testForkBalancerQuotesItsFeeInsideTheCallback`, `testForkMorphoRunsTheCallback`, `testForkV3PoolQuotesItsFeeInsideTheCallback`) each run a real route with an unreachable floor and require the refusal to be `NotProfitable(available, required)`. Reaching that point means the provider was entered, paid out, and its callback ran with the fee it quoted.

What none of them proves is a **completed repayment**, because that needs a route that clears its own fee and floor, and a fork route cannot be tuned to do that blind: WETH to USDC and back loses the pool fees every time. A profitable route is a market condition, not a test fixture. `testForkLosingRouteStopsAtTheRepaymentCheck` states the limit precisely: a losing loop reaches the repayment gate with `required == 1 ether` and `available < required`. So property (b) is: entry, fee quoting, refusal by name and the repayment gate, **proved on a fork**; a repayment actually taken, **unproven**. The honest fix is a fork pool the test seeds itself at a price it controls, or a mock lender that pays out and asserts it was repaid.

One real constraint the fork found, now written down: a Uniswap V3 flash **locks its own pool** for the whole callback, so a route financed by that pool cannot swap through it — the pool reverts `LOK`. The V3 test borrows from the 0.05% pool and swaps through the 0.01% and 0.3% tiers.

## c. Callback auth

One check per family, and all of them now check the *provider of the route in flight* before the route hash is consumed. The regression test for the ordering bug is `testTheV3CallbackRefusesAStrangerBeforeItTouchesTheHash`: it calls `uniswapV3FlashCallback` with well-formed data from an address that is not the provider, and asserts the refusal is `NotProvider`. Under the old order — `_consume` first — the refusal would have been `NotPending`, and the stranger would have burned the hash. The test fails if the order is ever put back.

## d. Controls

| Control | Enforced where | What it stops |
| --- | --- | --- |
| Owner pause | `RouteExecutor.setPaused`, checked at `execute` and again in `_consume` inside the callback | a route that starts after the owner stopped trading, and a route already in flight |
| Per-trade cap | `RouteExecutor.maxLoan` (`AboveTradeCap`) and, for the keeper, `src/caps.ts` (`maxDebtToCoverUsd`) | an oversized trade, whoever signs it |
| Per-day cap | **`src/caps.ts` only** (`maxDailyRepayUsd`) | overspending a day — the contract has no view of a day |

The pause tests are written: one pauses at the front door, one arms a lender that pauses *inside* the loan and asserts `Paused` from the callback. The cap row is the finding below.

## e. Invariants

- **Balance never ends below pre-loan.** `testForkBalanceNeverEndsBelowPreLoan` snapshots the asset balance before `execute` and asserts the after balance is at least the before balance plus the floor. Written, not run.
- **A hash is used once.** `_consume` zeroes `pending` before decoding, and `_activeProvider` is cleared with it, so a second callback with the same data is refused by name. Covered in `RouteExecutorProviders.t.sol` (`testReplayedCallbackAfterTheRouteIsRefused`).
- **No callback without a live route.** `_activeProvider` is zero outside `execute`, and every callback checks it first. Covered by `testNoCallbackRunsWithoutALiveRoute` and the per-family strangers test.

## Risks found

| # | Severity | Risk | Fix |
| --- | --- | --- | --- |
| F2 | **High** | **The contract had no spending cap.** The per-trade and per-day caps lived in `src/caps.ts`, on the keeper, so the operator key could borrow a provider's whole balance: at block 68,556,106 the Balancer Vault held **49,378.57 USDC and 22.2248 WETH**. | **Fixed in code, not deployed.** `maxLoan[asset]` is owner-set and checked in `execute`: `AboveTradeCap` above it, `CapUnset` when it was never set. Tests: `testAmountAboveTheCapIsRefusedByName`, `testAnAssetWithNoCapCannotTrade`, `testOnlyTheOwnerSetsTheCap` (written, not run). |
| F4 | Medium | Four repayment paths (Comet, Euler, Equalizer, DssFlash) are allowance-based by interface shape, not by reading deployed code. | Read each contract, or drop the four. |
| F3 | Medium | `_checkProviderSize` reads the provider's own token balance. For Aave that is the aToken's balance of the underlying — an upper bound, not lendable liquidity. A request inside the bound can still revert inside Aave, and that revert is the protocol's, not ours. | Size against available liquidity, and decode provider reverts in the keeper so a failed route is reported by name. |
| F5 | Low | A stale or manipulated oracle price moves the profit floor, and the floor is the only profit gate. | The floor is a minimum, so a bad price can only ask for more profit, never less. Keep the oracle immutable. |
| F6 | Low | The floor rounds down by up to 1 wei. | Intended: a floor is a minimum, and rounding it up would refuse a route for 1 wei. Recorded, not fixed. |
| F7 | Low | `setV2Fee` accepts up to 1,000 bps, and a wrong value makes a route fail on the pair's `k` check after the loan is live. | Set it from the pair's own parameters, and treat a mismatch as a test failure. |

## The v2 gap (Job A)

The deployed v2 at `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` returns "Contract source code not verified" on Basescan, checked 2026-12-10. The search in this repository found no source and no ABI:

- `git log --all -S setPathAllowed` returns two commits, and both only touch `docs/CHANGELOG.md` and `docs/CONFORMANCE.md`. No source file.
- `git grep setPathAllowed` over every reachable commit returns the same two documents and nothing else.
- No file under `src/`, `scripts/`, `tests/` or `fixtures/` defines or imports an ABI with `setPathAllowed`, `allowedPath` or `collateralValue`. `tests/flash.test.ts` names `allowedPath` in a comment about the two path keys, and that is all.

That search was run before the pull. It is kept here because it is the evidence that the v2 shape was not written from memory. The pull then replaced `contracts/FlashLiquidator.sol` with a source that carries the v2 surface: `setPathAllowed` (line 283), `allowedPath` (line 184) and `swapTargetAllowed` (line 187), and the spec now matches that artifact (`npm run check:spec`).

What is still open is narrower and different: this source is **not** the bytecode the chain runs. The deployed v2 is 7,880 bytes, no build of this source matches it under any of six configurations, and it has no `swapTargetAllowed` at all ([flash-lender-conformance.md](flash-lender-conformance.md) Part 4). So the ABI in `docs/REFERENCE.md` describes this source, and every statement about the live contract is an on-chain read. A redeploy of this source, verified on BaseScan, is the only thing that closes that row.

## What could not be run

Nothing on this page is now unrun except the repayment itself. `forge` 1.10.1 is installed at `~/.foundry/bin`: `forge test` gives 45 passed, 0 failed, 22 skipped; the Base fork at block 68,559,587 gives 73 passed, 0 failed, 0 skipped. A **completed** repayment for any family is still unproven, and so is a per-day cap inside the contract.
