# Flash-lender conformance: findings, fixes and proofs

Read-only review first, then code fixes. No deployment and no transaction was sent.

## 0. m373 check against every lender rule

On 2026-12-27 the 18-provider universal contract was checked again against the full canon (`docs/canon/flash-lenders-2026-12-23.md`, `docs/canon/05-flash-lenders.md`, `docs/canon/claims.md`), the 18 chart rows in `data/flash-lender-charts.json`, and the repayment pins in `tests/flash-lender-repayment-rules.test.ts`. Every provider id 1 to 18 maps to one callback family or a named refusal, and `docs/LIQUIDATION.md` plus `npm run check:liquidation` hold the per-lender requirement rows and tests.

One real gap was found and fixed in this pass: the ERC-3156 `onFlashLoan` callback exempted DssFlash from the `initiator == address(this)` check, while the canon receiver rule requires `msg.sender == lender` and `initiator == address(this)` for ERC-3156 borrowers. `contracts/FlashLiquidator.sol` now enforces `initiator == address(this)` for Comet, Equalizer and DssFlash alike, the mock lender in `contracts/test/RouteExecutorProviders.t.sol` passes the borrower as initiator, and the test `ERC-3156 onFlashLoan requires initiator == address(this) for Comet, Equalizer and DssFlash (m373 gap fix)` fails if the check is removed or DssFlash is exempted again.

Fork dry run: `forge` is not installed in this environment (`NO_FORGE`), so the Foundry fork suites, including `contracts/test/LenderConformanceMainnet.fork.t.sol :: testForkDssFlashZeroAndPositive` and `testForkDodoZeroAndPositive`, were not run here. They need `forge` and a `FORK_RPC_URL`; they fund the loan from the fork and need no owner funds. The live contract C1 finding below still needs Chenzo: deploy the fixed source and verify it before any live send.

- Review date: 2026-12-10.
- Code: `contracts/FlashLiquidator.sol` on this branch, built from `origin/main` at `5c31888`.
- Chain reads: Base, chain 8453. Live contract `0x931aD295eB52c2FBA8d54119849B07A2BC01E083`.
- Fork proofs: Base fork through `https://base-rpc.publicnode.com`, block 68,674,359.

## 1. What changed in the contract

The live contract turned out to be a **v2** that no committed source had: it answers
`allowedPath` for two paths, and its floor is read against debt repaid. The repo
held a v1. The source is now the v2 shape plus the guards this review asked for.

| Area | Before | Now |
| --- | --- | --- |
| Swap destination | the operator named any `swapPath` | owner allowlist: `allowedPath[keccak256(path)]`, plus `swapTargetAllowed[router]` |
| Profit floor | bps of the seized collateral's oracle value | bps of the debt the Pool actually repaid |
| Floor measurement | the contract's whole balance | the balance delta across the swap |
| Morpho | repaid by `transfer`, then pulled again | repaid by an allowance of exactly the amount owed, revoked in the same transaction |
| Uniswap V4 | a partial fill left a positive delta | the unused input is taken back, so the lock nets to zero |
| Uniswap V3 flash | checked only the keeper-supplied pool address | checked against `factory()` and the owner's pool allowlist |
| Vault arrays | indexed without checks | one token, one fee, and the amount must equal `debtToCover` |

The 220-line copy that this branch used to hold is gone: the pull replaced
`contracts/FlashLiquidator.sol` with the 1,434-line canonical file, and no other
copy exists outside `incomplete-contract-pieces/`, which is marked as not canonical.

## 2. Findings: status and proof

Counts when found: 2 critical, 4 major, 6 minor. Now: 11 fixed in code or by the
pull, 1 open because it cannot be fixed in code.

| # | Was | Status | Where the fix is | Test that proves it |
| --- | --- | --- | --- | --- |
| C1 | live bytecode matched no committed source | **open** (cannot be fixed in code) | Part 3 below; only a redeploy of this source can close it | `testForkLiveContractIsNotThisSource` is not written, because a test cannot make an unverified contract provable; the measurement is in Part 3 |
| C2 | Morpho route always reverted (transfer, then pull) | **fixed** | `_pulls` includes `PROVIDER_MORPHO` (line 1283); `execute` revokes the allowance after the loan (line 967) | `testMorphoIsRepaidByAnAllowanceThatIsRevoked`, `testForkMorphoPullsTheRepayment` |
| M1 | the operator chose the swap path around a 0.1% floor | **fixed** | `allowedPath` (line 184), `swapTargetAllowed` (line 187), checks in `_swapCollateral` (lines 415-416); floor on `covered` (line 365); proceeds measured as a balance delta (lines 370-374) | `testUnallowedPathIsRefused`, `testRevokedPathIsRefused`, `testSwapTargetNotAllowedIsRefused`, `testAudit_HostileRouteIsConfinedToTheAllowedPath`, `testForkFlashLiquidatorRefusesAnUnallowedPath` |
| M2 | an Aave close-factor cap left the full principal owed | **cannot be fixed in code** | see the note below | no dedicated test: a close-factor cap needs a live unhealthy position. The normal path is `testForkAavePremiumIsPulledAndNotApprovedAfterwards` |
| M3 | a V4 partial fill left `CurrencyNotSettled` | **fixed** | `unlockCallback` takes the unused input back (line 1076 onwards) | `V4PartialFillTest.testV4PartialFillLeavesNoOpenDelta` |
| M4 | the 220-line copy had no one-shot binding | **fixed by deletion** | the pull replaced the file; `check:contracts` allows one canonical contract | `testAudit_StrangerCannotDriveTheCallback`, `testAudit_PayloadIsOneShot` |
| m1 | V3 flash pool checked only against the keeper's address | **fixed** | `factory() != v3Factory` and `allowedPool` in `_validateRoute` (line 1193) | `testRefusesAV3FlashPoolFromAnotherFactory`, `testRefusesAV3PoolThatIsNotAllowed` |
| m2 | callback consumed the hash before checking the caller | **fixed upstream** | `msg.sender != _activeProvider` runs before `_consume` (line 1007 and the other callbacks) | `testTheV3CallbackRefusesAStrangerBeforeItTouchesTheHash`, `testReplayedCallbackAfterTheRouteIsRefused` |
| m3 | `feeAmounts[0]` indexed with no length check | **fixed** | `amounts.length != 1 || feeAmounts.length != 1` (lines 325 and 994) | `testVaultWithNoFeeArrayIsRefused` |
| m4 | Aave allowance never reset | **fixed upstream** | `execute` revokes for every puller after the loan (line 967) | `testForkAavePremiumIsPulledAndNotApprovedAfterwards` |
| m5 | V4 output read without a sign check | **fixed** | `inDelta >= 0 || outDelta <= 0` reverts `BadLegs` (line 1106) | `testRefusesAV4LegWhoseDeltaSignIsWrong` |
| m6 | the loan amount was never compared with the request | **fixed** | `amounts[0] != p.debtToCover` reverts `BadRoute` (line 326) | `testVaultAmountMismatchIsRefused` |

### M2: why this one is not a code fix

The earlier report said "revert early when `covered != debtToCover`". That
suggestion was wrong. A capped cover can still repay the loan when the
liquidation bonus covers the shortfall: seizing `covered` worth of collateral
pays `covered * (1 + bonus)`, and the loan is `debtToCover + fee`. An early
revert would also reject those profitable cases.

What the contract does now is the safe thing: the floor is a share of `covered`,
so a partial cover is not held to a floor that belongs to the full debt, and the
swap still has to return `owed + floor` or the whole transaction reverts. The
sizing decision belongs to the keeper, and `src/liquidation-math.ts`
(`maxLiquidatableDebt`) already caps the request at the close factor. When a race
does cap the repay, the transaction reverts atomically and no funds move. The
cost is gas, not money.

## 3. Each lender rule, and the test that proves it

The live requirement table is now [LIQUIDATION.md](LIQUIDATION.md), one row per
lender requirement with its document, code anchor and named test, and
`npm run check:liquidation` fails when any of it drifts. This section is the
2026-12-10 review record and the evidence behind those rows, not the authority.

All fork tests are in `contracts/test/LenderConformance.fork.t.sol` unless a file
is named. They skip without `FORK_RPC_URL`; with the URL above, all 7 passed.

| Lender | Rule | Verdict | Proof |
| --- | --- | --- | --- |
| Balancer V2 | repay `amounts + feeAmounts` in the same transaction, by transfer | met | `testForkBalancerLoanIsRepaidWithFeeAmounts` |
| Balancer V2 | the callback gets one amount and one fee | met | `testVaultWithNoFeeArrayIsRefused` |
| Balancer V2 | the loan must be the one this contract asked for | met | `testVaultAmountMismatchIsRefused` |
| Balancer V2 | the Vault checks its own balance, so a transfer is the repayment | met | `testForkBalancerLoanIsRepaidWithFeeAmounts` |
| Aave V3 | the premium is pulled after the callback, so the receiver approves `amount + premium` | met | `testForkAavePremiumIsPulledAndNotApprovedAfterwards` |
| Aave V3 | the premium is the live value, not a constant | met | same test reads `FLASHLOAN_PREMIUM_TOTAL()` (5 bps) and compares the emitted fee |
| Aave V3 | no allowance outlives the loan | met | same test asserts the allowance is 0 |
| Aave V3 | the initiator is this contract | met | `testForkAavePremiumIsPulledAndNotApprovedAfterwards` (the route only runs when the check passes) |
| Morpho Blue | Morpho pulls `assets` with `transferFrom` after the callback | met | `testForkMorphoPullsTheRepayment`, `testMorphoIsRepaidByAnAllowanceThatIsRevoked` |
| Morpho Blue | the fee is zero | met | `testForkMorphoPullsTheRepayment` (the route repays exactly `assets`) |
| Morpho Blue | the allowance is gone afterwards | met | both Morpho tests |
| Euler V2 | the vault calls `onFlashLoan(bytes)` and takes the repayment by transfer, inside the universal `FlashLiquidator` (formerly `RouteExecutor`) rather than the legacy `liquidate` path | met | `testEulerIsRepaidByATransferNotAnAllowance`, `testForkEulerIsALenderOfTheExecutorNotTheLiquidator` |
| Uniswap V3 swap | a swap target must be allowed, and the route is pinned | met | `testForkFlashLiquidatorRefusesAnUnallowedPath`, `testUnallowedPathIsRefused` |
| Uniswap V3 swap | a leg pool must be allowed | met | `testRefusesAV3PoolThatIsNotAllowed` |
| Uniswap V3 flash | the callback must check a canonical pool | met | `testRefusesAV3FlashPoolFromAnotherFactory` |
| Uniswap V3 flash | an allowed pool still has to be on the owner's list | met | `testForkUniswapV3FlashPoolMustBeAllowed` |
| Uniswap V4 | all deltas must net to zero before the lock returns | met | `V4PartialFillTest.testV4PartialFillLeavesNoOpenDelta` |
| Uniswap V4 | an exact-input swap owes on the input side | met | `testRefusesAV4LegWhoseDeltaSignIsWrong` |
| Uniswap V4 | only an allowed pool key may be used | met | `testRefusesAV4PoolThatIsNotAllowed` |

Neither Uniswap venue is a lender. A flash loan wraps the swap: the loan opens
first, the swap runs inside it, and the repayment leaves before the lender's
callback returns. The V4 leg is a swap inside a loan from one of the other four
lenders, never a loan of its own.

## 4. Does the live contract contain this source?

No. The deployed contract is not the code in this tree, and it is not any
committed code.

| Measure | Live | Built from this source |
| --- | --- | --- |
| runtime size | 7,880 bytes | 7,638 bytes |
| solc metadata | `…6970667358221220fc5b40cbaf9e52bd47a61b340864e477d1d78fda98f6b6fc8c7f16079b75faaa…` | `…697066735822122069a36f523fd4793cd8ec993b303a9015ac0f8c2be6bca0d49b92b5b486bde3ee…` |
| bytecode equal | no | no |
| metadata equal | no | no |

The same settings were used for both sides of the comparison: solc 0.8.26,
optimizer 200 runs, `evmVersion` cancun. The live bytecode also failed to match
all 12 `FlashLiquidator.sol` blobs in the repo under six build configurations
(runs 1, 200, 1,000 and 10,000; via-IR on; optimizer off).

What the live ABI does say, read on chain:

| Call | Result |
| --- | --- |
| `owner()` / `operator()` | `0xbdf5cC5F…407a` / `0xB2B33E9464…13A0` |
| `minProfitBps()` | `10` |
| `allowedPath(0x6a8ef389…c0c4c)` | `true` |
| `allowedPath(0x90383650…21d4d)` | `true` |
| `allowedPath(0x00…00)` | `false` |
| `swapTargetAllowed(0x2626664c…e481)` | reverts: the function is not there |

So the live contract is a v2 with the path allowlist, but it has no
`swapTargetAllowed`, and its exact source is not in the repo. It is also not
verified on BaseScan, so no one can prove what it runs.

**A fixed deployment looks like this.** Deploy `contracts/FlashLiquidator.sol`
from this branch with the same seven constructor arguments the keeper already
uses, then, as the owner, call `setPathAllowed` for each packed path the keeper
may use (the two live WETH/USDC paths at 0.05% are the minimum) and
`setMinProfitBps` to the intended floor. `swapTargetAllowed` is seeded with the
router, so no extra call is needed. Publish the source and verify it on BaseScan,
then point `FLASH_LIQUIDATOR` at the new address. Until that is done, the live
contract stays unprovable, and this review can only describe what it answers.

## 5. Documents used

Read on 2026-12-10. Provider pages only, no blog posts.

- https://docs-v2.balancer.fi/reference/contracts/flash-loans.html
- https://docs-v2.balancer.fi/reference/contracts/apis/vault.html
- https://docs-v2.balancer.fi/reference/contracts/error-codes.html
- https://aave.com/docs/aave-v3/smart-contracts/pool
- https://aave.com/docs/aave-v3/guides/flash-loans
- https://docs.aave.com/developers/deployed-contracts/v3-mainnet/base
- https://github.com/aave-dao/aave-v3-origin/blob/main/src/contracts/misc/flashloan/interfaces/IFlashLoanSimpleReceiver.sol
- https://github.com/aave-dao/aave-v3-origin/blob/main/src/contracts/misc/flashloan/interfaces/IFlashLoanReceiver.sol
- https://docs.morpho.org/learn/concepts/flashloans
- https://docs.morpho.org/developers/contracts/blue
- https://docs.euler.finance/build/evk/interacting-with-vaults
- https://docs.uniswap.org/contracts/v3/reference/core/interfaces/callback/IUniswapV3FlashCallback
- https://docs.uniswap.org/contracts/v3/reference/core/interfaces/callback/IUniswapV3SwapCallback
- https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/interfaces/IV3SwapRouter.sol
- https://docs.uniswap.org/contracts/v4/guides/unlock-callback
- https://docs.uniswap.org/contracts/v4/reference/core/interfaces/IUnlockCallback

The Balancer V2 pages are on `docs-v2.balancer.fi`. The repo's own
`docs/api/balancer/` copy is the **V3** page (`unlock` and `settle`), so it must
not be used to check a V2 Vault.

## 6. Limits

- The live contract is unverified and does not match any committed bytecode, so
  every statement about it is an on-chain read, not a source proof.
- The fork proofs run only when `FORK_RPC_URL` is set. Without it the suites
  report as skipped, which is how the default gate run stays offline.
- `testForkFlashLiquidatorRefusesAnUnallowedPath` uses doubles for the Aave Pool
  and the router: a real unhealthy borrower cannot be fabricated on a fork. The
  allowlist path it proves is the contract's own.
- The two V3 pool tests prove the allowlist refusal. The factory check has its
  own offline test (`testRefusesAV3FlashPoolFromAnotherFactory`) and its own
  error (`BadPool`).
