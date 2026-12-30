# Liquidation — every lender requirement, the code, and the test that proves it

One row per requirement the flash lenders and the swap venue put on this system.
Each row names the lender, the exact document and its link, the requirement in one
sentence, the code that satisfies it (file and function), the test that proves it by
name, and whether it is `met` or `open`.

`npm run check:liquidation` reads this table and fails when any of it stops being
true: a missing anchor, a test that no longer exists, a lender or a provider id that
has disappeared, an address that the spec does not know, or a document link that is
not https. The counts are printed by that gate, so this page cannot claim a number
the table does not hold.

One universal contract carries these requirements: **`FlashLiquidator`** in
`contracts/FlashLiquidator.sol`. One helper stays a separate deployed contract for
one reason: **`UniversalCallbacks`** (same file, deployed by the `FlashLiquidator`
constructor and called by delegatecall) holds the 18-family loan dispatcher and the
17 provider callbacks, which do not fit with the front door in one 24,576-byte
contract (EIP-170). The names `RouteExecutorBase`, `RouteCallbacks` and
`RouteExecutor` are retired; there is one source of truth.

- **`liquidate(Params)`** is the legacy entry point, kept for the live mainnet ABI:
  Balancer V2 (id 2) funds it and SwapRouter02 swaps one owner-allowed packed path.
- **`liquidateRoute(LiquidationRoute)`** is the universal liquidation: **any
  enabled provider (ids 1 to 18)** funds it, Aave `liquidationCall` repays the
  borrower, and the seized collateral is swapped back to the debt asset through
  V3 or V4 legs (`_runLegs` in `UniversalCallbacks`).
- **`execute(Route)`** is the funding-and-swap route for the same 18 providers.

Per-chain differences are settings, not code. The constructor fixes the Aave Pool,
Balancer V2 Vault, SwapRouter02 and oracle; `configureUniversal` records Morpho, the
V4 PoolManager, the V3 factory, WETH, the default fee tier and which provider ids
exist on that chain. A disabled or unconfigured provider is refused with
`ProviderNotEnabled` before any loan. The per-chain values are in `config/chains/`.

The keeper ranking in `src/loan-source.ts` now lists every wired lender with a known fee per chain: Ethereum 14, Base 9 and Arbitrum 5 (refused, non-lender and unknown-fee ids stay out). Runtime capacity is per lender: `src/market.ts` reads each lender's own live balance of the debt asset (Aave-style pools through their aToken) and refuses an underfunded or unreadable lender instead of sharing one Balancer Vault number. The live per-lender ranking and both-direction pair scan are in [docs/LENDER-PAIR-RULES.md](LENDER-PAIR-RULES.md) and `data/lender-pair-rules-2026-12-28.json` (generated 2026-12-27 20:49:51 PST by `npm run scan:lenders`).

## Which contract can use which lender

The ids are `FlashLiquidator`'s provider ids, and they are also the ids in
`docs/REFERENCE.md`. The gate checks that each id still has its `PROVIDER_*`
constant, and that each entry point and callback named here is still a function in
the canonical file.

<!-- providers:start -->
| id | Family | Entry point in `FlashLiquidator` | Callback | Liquidation path | State |
| --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 | `flashLoanSimple` | `executeOperation` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 2 | Balancer V2 Vault | `flashLoan` | `receiveFlashLoan` | Yes: `liquidateRoute`, and the legacy `liquidate` | live mainnet + verified |
| 3 | Morpho Blue | `flashLoan` | `onMorphoFlashLoan` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 4 | Uniswap V3 pool | `flash` | `uniswapV3FlashCallback` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 5 | Compound V3 Comet | `flashLoan` | `onFlashLoan` | Yes: `liquidateRoute` can borrow from it | wired for compatible lenders; proof test |
| 6 | Euler V2 EVault | `flashLoan` | `onFlashLoan` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 7 | Spark pool | `flashLoan` | `executeOperation` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 8 | Uniswap V2 pair | `swap` | `uniswapV2Call` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 9 | Equalizer | `flashLoan` | `onFlashLoan` | Yes: `liquidateRoute` can borrow from it | wired for compatible lenders; proof test |
| 10 | dYdX Solo Margin | `operate` | `callFunction` | Yes: `liquidateRoute` can borrow from it | wired for compatible markets; proof test |
| 11 | Maker DssFlash | `flashLoan` | `onFlashLoan` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 12 | Aave V3 batch | `flashLoan` | `executeOperation` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 13 | Balancer V3 Vault | `unlock` | `onBalancerV3FlashLoan` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 14 | Uniswap V4 PoolManager | `unlock` | `unlockCallback` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 15 | PancakeSwap V2 pair | `swap` | `pancakeCall` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 16 | PancakeSwap V3 pool | `flash` | `pancakeV3FlashCallback` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 17 | DODO pool | `flashLoan` | `DVMFlashLoanCall` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
| 18 | Fluid (Instadapp) | `flashLoan` | `executeOperation` | Yes: `liquidateRoute` can borrow from it | mainnet verified |
<!-- providers:end -->


All eighteen provider ids are wired in `FlashLiquidator`. On the Ethereum mainnet fork
read of 2026-12-21, fifteen families completed a real loan, a zero-profit repayment
and a positive-profit repayment through the contract (`testFork<Family>ZeroAndPositive`):
ids 1, 2, 3, 4, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17 and 18. Three families cannot
complete a mainnet loan today and each has a proof test instead of a silent skip:
Compound V3 Comet (id 5) has no `flashLoan` on the deployed Comet (`testForkCompoundCometHasNoFlashLoan`),
dYdX Solo Margin (id 10) has every market flagged closing (`testForkSoloMarginIsMarkedNotLendable`),
and Equalizer (id 9) has no mainnet deployment (`testForkEqualizerHasNoMainnetDeployment`).
An unlisted provider address is refused by name (`testForkEveryProviderRefusesAnUnlistedAddress`).
The Base notes above are history; `docs/PROVIDER-AUDIT.md` and
`docs/audit/lender-expansion-audit-2026-12-21.md` record the current read.

## The deployed contracts: mainnet deployed (35/40 readiness), Base universal contract live

The active contract on Ethereum mainnet is FlashLiquidator
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` at block 26,624,213. Readiness is
`FAIL 35/40` on 2026-12-17, so no live mainnet send has happened. Base (chain 8453)
has the live universal FlashLiquidator `0x112099031934f552A4e97c25E7F1746b02e89d91`,
read at block 77,185,216 (2026-12-30 02:43:38 PST): 22,702 bytes, code hash
`0x7fbf97feeaa78c82279b442e783d89d050fcd7b232551959a48ff65b847f725c`,
`minProfitBps` 1, owner the cold owner, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
No Base send has happened. The older Base v4 contract below is history.

The old Base reads were taken on 2026-12-13 with `eth_getCode` and `eth_call` through
`https://base-rpc.publicnode.com`, and the block that first holds its code.

| Read | Value |
| --- | --- |
| Address (Base universal, live) | `0x112099031934f552A4e97c25E7F1746b02e89d91` |
| Address (Base v4, history) | `0xb157626af1AFC4438222895540Fad665D97C807d` |
| Deployed | block 69,192,819, transaction `0xdeeb20be86804988d16790f11cd956bd6ba38d1b94cce98db5beba581ec6efd4`, sent by the cold owner |
| Runtime code | 7,678 bytes, **older hash-only build**: `keccak256(code)` is `0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62`, the `codeHash` in `data/executor-deployment.json`; the source at commit `30aec62` compiles to 7,678 bytes with `keccak256` `0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c`, so this is not a source match (read 2026-12-18 at block 71,913,681) |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| `minProfitBps()` | 1, a share of the debt the Pool repaid (m355 live read 2026-12-25 11:54 PST at block 26,709,586; was 10 at block 26,678,256 on 2026-12-21) |
| `paused()` | false |
| `swapTargetAllowed(router)` | true for `0x2626664c2603336E57B271c5C0b26F421741e481` |
| `vault()`, `pool()`, `router()`, `oracle()` | Balancer Vault, Aave Pool, SwapRouter02, Aave Oracle, as the constructor sets them |
| Allowed swap paths | **16** |

The 16 comes from replaying `PathAllowedChanged` from the deployment block: 16
events, 16 distinct `keccak256(path)` keys, every one `true`. `allowedPath` answers
`true` for exactly those keys and `false` for the two WETH/USDC 0.05% paths that were
allowed on the earlier v2. The superseded v3 held 14. The log is the measurement,
and any hand-over note is checked against it, not the other way round.

## Requirements

Each row is one requirement from one document. `met` means the code and a named test
satisfy it today. `open` means it is not satisfied in code; the reason and the safe
behaviour are in [Open items](#open-items).

<!-- requirements:start -->
| ID | Lender | Document | Requirement | Code | Test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| AAV-01 | Aave V3 | [Pool](https://aave.com/docs/aave-v3/smart-contracts/pool) | `liquidationCall(collateralAsset, debtAsset, user, debtToCover, receiveAToken)` must be called with the two assets, the borrower and the debt amount in the debt asset's own units. | `contracts/FlashLiquidator.sol` — `_liquidateAndMeasure` | `testProfitRoutedToOwnerAndLoanRepaid` | met |
| AAV-02 | Aave V3 | [Liquidations guide](https://docs.aave.com/developers/guides/liquidations) | The caller must approve the Pool to pull `debtToCover` of the debt asset before the call. | `contracts/FlashLiquidator.sol` — `_liquidateAndMeasure` | `testPoolPullsExactlyTheDebtCoveredAndKeepsNoAllowance` | met |
| AAV-03 | Aave V3 | [Pool](https://aave.com/docs/aave-v3/smart-contracts/pool) | Only a position with a health factor below 1 can be liquidated. | `src/policy.ts` — `maxHealthFactor` | `tests/policy.test.ts :: rejections carry a stable rule code for log throttling` | met |
| AAV-04 | Aave V3 | [Liquidations guide](https://docs.aave.com/developers/guides/liquidations) | One call may repay at most 50% of the debt, and the whole reserve debt only when the health factor is at or below 0.95 or one side is under 2,000 base units. | `src/liquidation-math.ts` — `maxLiquidatableDebt` | `tests/liquidation-math.test.ts :: caps at half of total debt, not half of the reserve` | met |
| AAV-05 | Aave V3 | [Pool](https://aave.com/docs/aave-v3/smart-contracts/pool) | An oversized `debtToCover` is capped by the Pool rather than reverted, so the contract must measure what was actually repaid. | `contracts/FlashLiquidator.sol` — `_decrease` | `testAaveCappedCoverReportsCoveredAmount` | met |
| AAV-06 | Aave V3 | [Pool](https://aave.com/docs/aave-v3/smart-contracts/pool) | `receiveAToken` false asks for the underlying collateral and true asks for the aToken form. | `contracts/FlashLiquidator.sol` — `_liquidateAndMeasure` | `testLiquidationAsksForTheUnderlyingNotTheAToken` | met |
| AAV-07 | Aave V3 | [Pool](https://aave.com/docs/aave-v3/smart-contracts/pool) | A capped repay leaves part of the borrowed principal owed, while the swap minimum is still priced on the whole principal, so the contract reverts instead of settling. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan`, and `src/market.ts` — `capDebt` for the request | `testCloseFactorCapRepaysPrincipalAndFeeFromTheUnspentLoan`, `testCappedPositionWhoseSwapCannotCoverPrincipalAndFeeRevertsWithTheNamedReason`, `testForkCappedRepayRepaysPrincipalPlusFeeAndDoesNotRevert` | met |
| AFL-01 | Aave V3 flash loan | [Flash loans](https://aave.com/docs/aave-v3/guides/flash-loans) | The loan is requested with `flashLoanSimple(receiverAddress, asset, amount, params, referralCode)`. | `contracts/FlashLiquidator.sol` — `execute` | `testAaveFlashIsPulledForAmountPlusPremium` | met |
| AFL-02 | Aave V3 flash loan | [Flash loans](https://aave.com/docs/aave-v3/guides/flash-loans) | The receiver implements `executeOperation(asset, amount, premium, initiator, params)` and returns true, with `initiator` the caller of `flashLoanSimple`. | `contracts/FlashLiquidator.sol` — `executeOperation` | `testAaveFlashIsPulledForAmountPlusPremium` | met |
| AFL-03 | Aave V3 flash loan | [Flash loans](https://aave.com/docs/aave-v3/guides/flash-loans) | The receiver must approve the Pool for `amount + premium` before the callback returns, and the Pool then pulls it. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testAaveFlashIsPulledForAmountPlusPremium` | met |
| AFL-04 | Aave V3 flash loan | [Flash loans](https://aave.com/docs/aave-v3/guides/flash-loans) | The premium is the live `FLASHLOAN_PREMIUM_TOTAL`, never a constant. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testForkAaveQuotesAPremiumInsideTheCallback` | met |
| BAL-01 | Balancer V2 Vault | [Vault API](https://docs-v2.balancer.fi/reference/contracts/apis/vault.html) | The loan is requested with `flashLoan(recipient, tokens, amounts, userData)`. | `contracts/FlashLiquidator.sol` — `liquidate` | `testProfitRoutedToOwnerAndLoanRepaid` | met |
| BAL-02 | Balancer V2 Vault | [Flash loans](https://docs-v2.balancer.fi/reference/contracts/flash-loans.html) | The Vault calls `receiveFlashLoan(tokens, amounts, feeAmounts, userData)` on the recipient, and only the Vault may enter it. | `contracts/FlashLiquidator.sol` — `receiveFlashLoan` | `testCallbackRejectsNonVault` | met |
| BAL-03 | Balancer V2 Vault | [Flash loans](https://docs-v2.balancer.fi/reference/contracts/flash-loans.html) | The recipient must return `amounts + feeAmounts` to the Vault before the callback ends, by transfer, because the Vault checks its own balance. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testFeeIsRepaidOutOfProceeds` | met |
| BAL-04 | Balancer V2 Vault | [Vault API](https://docs-v2.balancer.fi/reference/contracts/apis/vault.html) | The fee is what the callback reports as `feeAmounts[0]`, zero today and set by governance, never a constant in the contract. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testFeeIsRepaidOutOfProceeds` | met |
| BAL-05 | Balancer V2 Vault | [Flash loans](https://docs-v2.balancer.fi/reference/contracts/flash-loans.html) | `flashLoan` is permissionless, so a callback this contract did not ask for must be bound to its own request. | `contracts/FlashLiquidator.sol` — `liquidate` | `testCallbackRejectsThirdPartyFlashLoan` | met |
| BAL-06 | Balancer V2 Vault | [Vault reference](https://docs-v2.balancer.fi/reference/contracts/vault.html) | The Vault calls `receiveFlashLoan` with the tokens, the amounts and the fee amounts it expects back, before it checks its own balance. | `contracts/FlashLiquidator.sol` — `receiveFlashLoan` (this contract's own equality check is `BadRoute`) | `testVaultAmountMismatchIsRefused` | met |
| MOR-01 | Morpho Blue | [Blue](https://docs.morpho.org/developers/contracts/blue) | The loan is requested with `flashLoan(token, assets, data)`. | `contracts/FlashLiquidator.sol` — `execute` | `testMorphoIsRepaidByAnAllowanceThatIsRevoked` | met |
| MOR-02 | Morpho Blue | [Flash loans](https://docs.morpho.org/learn/concepts/flashloans) | Morpho calls `onMorphoFlashLoan(assets, data)`, and only Morpho may enter it. | `contracts/FlashLiquidator.sol` — `onMorphoFlashLoan` | `testEveryCallbackRefusesAStranger` | met |
| MOR-03 | Morpho Blue | [Flash loans](https://docs.morpho.org/learn/concepts/flashloans) | The fee is zero, so the repayment is exactly `assets`. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testMorphoIsRepaidByAnAllowanceThatIsRevoked` | met |
| MOR-04 | Morpho Blue | [Flash loans](https://docs.morpho.org/learn/concepts/flashloans) | Morpho pulls the assets back with `transferFrom` after the callback, so the receiver must approve it and the approval must not outlive the loan. | `contracts/FlashLiquidator.sol` — `_pulls` | `testMorphoIsRepaidByAnAllowanceThatIsRevoked` | met |
| EUL-01 | Euler V2 | [Interacting with vaults](https://docs.euler.finance/build/evk/interacting-with-vaults) | The loan is requested with `flashLoan(amount, data)` and carries no token argument. | `contracts/FlashLiquidator.sol` — `execute` | `testEulerIsRepaidByATransferNotAnAllowance` | met |
| EUL-02 | Euler V2 | [Interacting with vaults](https://docs.euler.finance/build/evk/interacting-with-vaults) | The vault calls `onFlashLoan(bytes)` on the caller, and only the vault may enter it. | `contracts/FlashLiquidator.sol` — `onFlashLoan` | `testEulerCallbackRefusesAnyOtherAddress` | met |
| EUL-03 | Euler V2 | [Interacting with vaults](https://docs.euler.finance/build/evk/interacting-with-vaults) | The vault's asset balance must be restored before the callback returns, so the repayment is a transfer and not an approval. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testEulerIsRepaidByATransferNotAnAllowance` | met |
| EUL-04 | Euler V2 | [Hooks](https://docs.euler.finance/concepts/advanced/hooks) | A vault hook can add policy or a fee; the vault enforces repayment itself, so a hooked vault is accepted and its own code is the guard. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testHookedEulerVaultWithNoFeeIsAccepted` | met |
| EUL-05 | Euler V2 | [Hooks](https://docs.euler.finance/concepts/advanced/hooks) | A hook that cannot be read does not refuse a listed lender: the path is lenient and the vault's own repayment check decides. | `contracts/FlashLiquidator.sol` — `_validateRoute` | `testEulerVaultWithUnreadableHookIsAccepted` | met |
| COM-01 | Compound V3 Comet | [ERC-3156](https://eips.ethereum.org/EIPS/eip-3156) | The loan is requested with `flashLoan(receiver, token, amount, data)`. | `contracts/FlashLiquidator.sol` — `execute` | `testCometIsRepaidByTheERC3156PullAndReturnsTheHash` | met |
| COM-02 | Compound V3 Comet | [ERC-3156](https://eips.ethereum.org/EIPS/eip-3156) | The callback is `onFlashLoan(initiator, token, amount, fee, data)` and must return `keccak256("ERC3156FlashBorrower.onFlashLoan")`. | `contracts/FlashLiquidator.sol` — `onFlashLoan` | `testCometIsRepaidByTheERC3156PullAndReturnsTheHash` | met |
| COM-03 | Compound V3 Comet | [ERC-3156](https://eips.ethereum.org/EIPS/eip-3156) | After the callback the lender takes `amount + fee` from the receiver, so the receiver approves exactly that and revokes it. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testCometIsRepaidByTheERC3156PullAndReturnsTheHash` | met |
| COM-04 | Compound V3 Comet | [Comet](https://docs.compound.finance/) | Comet lends only its own base token, so a route for an asset the lender does not hold is refused as unoffered. | `contracts/FlashLiquidator.sol` — `_checkProviderSize` | `testRefusesAProviderHoldingNoneOfTheAsset` | met |
| COM-05 | Compound V3 Comet | [Comet](https://docs.compound.finance/) | Comet must expose a flash-loan entry point for id 5 to complete a loan on mainnet. | `contracts/FlashLiquidator.sol` — `_checkProviderSize` | `testForkCompoundCometHasNoFlashLoan` | not-needed |
| UNI-01 | Uniswap V3 SwapRouter02 | [IV3SwapRouter](https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/interfaces/IV3SwapRouter.sol) | The swap is `exactInput` with `path`, `recipient`, `amountIn` and `amountOutMinimum`. | `contracts/FlashLiquidator.sol` — `_swapPackedPath` | `testProfitRoutedToOwnerAndLoanRepaid` | met |
| UNI-02 | Uniswap V3 SwapRouter02 | [IV3SwapRouter](https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/interfaces/IV3SwapRouter.sol) | `ExactInputParams` has no deadline, so a deadline must be carried by `multicall(uint256, bytes[])`. | `contracts/FlashLiquidator.sol` — `_swapPackedPath` | `testDeadlineReachesTheRouter` | met |
| UNI-03 | Uniswap V3 SwapRouter02 | [Multi-hop swapping](https://developers.uniswap.org/docs/protocols/v3/guides/swapping/multi-hop-swapping) | The path is packed as token, fee, token, and chained token, fee, token again for each hop. | `src/flash.ts` — `swapPathFor` | `tests/flash.test.ts :: encodes a single-hop path as 43 bytes` | met |
| UNI-04 | Uniswap V3 SwapRouter02 | [SwapRouter](https://docs.uniswap.org/contracts/v3/reference/periphery/SwapRouter) | The router pulls `amountIn` from the caller, so the caller approves it and revokes what the route did not spend. | `contracts/FlashLiquidator.sol` — `_swapPackedPath` | `testRouterAllowanceIsZeroWhenTheRouteUnderPulls` | met |
| UNI-05 | Uniswap V3 SwapRouter02 | [SwapRouter](https://docs.uniswap.org/contracts/v3/reference/periphery/SwapRouter) | `amountOutMinimum` reverts the swap when the output is lower, so the loan plus the owner's floor is passed as that minimum. | `contracts/FlashLiquidator.sol` — `_swapPackedPath` | `testMinOutRevertRollsBackEverything` | met |
| UNI-06 | Uniswap V4 PoolManager | [Flash accounting](https://developers.uniswap.org/contracts/v4/concepts/flash-accounting) | A liquidation's seized collateral can be swapped through a Uniswap V4 pool: the owner allowlists the pool key with `setAllowedV4Pool`, and the leg runs inside the PoolManager `unlock` callback from `liquidateRoute`. | `contracts/FlashLiquidator.sol` — `_validateLeg` | `testLiquidateRouteV4LegReachesPoolManager` | met |
| AAB-01 | Aave V3 flash loan | [Flash loans](https://aave.com/docs/aave-v3/guides/flash-loans) | The batch entry point `flashLoan` calls `executeOperation` with arrays and the same approval and repayment rule as `flashLoanSimple`. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testForkAaveBatchZeroAndPositive` | met |
| BLV-01 | Balancer V3 Vault | [Flash loans](https://docs.balancer.fi/concepts/vault/flash-loans.html) | The Vault's `unlock` calls `onBalancerV3FlashLoan`; the borrower sends tokens with `sendTo`, runs the route, repays by transfer and settles the Vault's balance. | `contracts/FlashLiquidator.sol` — `onBalancerV3FlashLoan` | `testForkBalancerV3ZeroAndPositive` | met |
| UNI-07 | Uniswap V3 pool | [Flash integrations](https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors) | A V3 pool calls `uniswapV3FlashCallback` with fee0 and fee1; the borrower repays the pool by the end of the call. | `contracts/FlashLiquidator.sol` — `_settleLiquidationPlan` | `testForkUniV3FlashZeroAndPositive` | met |
| UNI-08 | Uniswap V4 PoolManager | [Flash accounting](https://developers.uniswap.org/contracts/v4/concepts/flash-accounting) | A V4 flash loan takes tokens in `unlockCallback` and settles them with `sync`, transfer and `settle` so every delta nets to zero. | `contracts/FlashLiquidator.sol` — `unlockCallback` | `testForkUniswapV4FlashZeroAndPositive` | met |
| UNI-09 | Uniswap V2 pair | [Flash swaps](https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps) | A V2 pair pays out then calls `uniswapV2Call`; the borrower repays principal plus the pair fee before the k check, and an unset fee uses the 30 bps default. | `contracts/FlashLiquidator.sol` — `_v2Fee` | `testForkUniV2FlashSwapZeroAndPositive` | met |
| PAN-01 | PancakeSwap V2 pair | [PancakeSwap token swaps — V2 fixed 0.25% fee](https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade) (read 2026-12-21) | A Pancake V2 pair pays out then calls `pancakeCall`; repayment includes the 25 bps default fee when no owner override is set. | `contracts/FlashLiquidator.sol` — `_v2Callback` | `testForkPancakeV2FlashSwapZeroAndPositive` | met |
| PAN-02 | PancakeSwap V3 pool | [PancakeSwap docs](https://docs.pancakeswap.finance/) | A Pancake V3 pool calls `pancakeV3FlashCallback` with fee0 and fee1, and the borrower repays the pool before the callback returns. | `contracts/FlashLiquidator.sol` — `pancakeV3FlashCallback` | `testForkPancakeV3FlashZeroAndPositive` | met |
| DOD-01 | DODO pool | [Flash loan](https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan) | A DODO pool calls `DVMFlashLoanCall` (or the DPP/DSP variant) and accepts repayment of the borrowed base or quote amount in the callback. | `contracts/FlashLiquidator.sol` — `_dodoFlashLoan` | `testForkDodoZeroAndPositive` | met |
| FLU-01 | Fluid (Instadapp) | [Fluid docs](https://docs.fluid.instadapp.io/) | The Fluid/Instadapp aggregator calls `executeOperation` and passes the fee to the receiver, which repays the aggregator at settlement. | `contracts/FlashLiquidator.sol` — `executeOperation` | `testForkFluidInstadappZeroAndPositive` | met |
| DSS-01 | Maker DssFlash | [Dai flash mint](https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/) | DssFlash calls ERC-3156 `onFlashLoan` with the toll as the fee; the receiver approves `amount + fee` and returns the callback hash. | `contracts/FlashLiquidator.sol` — `onFlashLoan` | `testForkDssFlashZeroAndPositive` | met |
| SPK-01 | Spark pool | [Flash loans](https://docs.spark.finance/dev/sparklend/features/flash-loans) | The Spark pool calls `executeOperation` with premiums and pulls `amount + premium` through the allowance after the callback. | `contracts/FlashLiquidator.sol` — `executeOperation` | `testForkSparkZeroAndPositive` | met |
<!-- requirements:end -->

## Open items

No requirement is open. One is marked `not-needed`: it asks for code that no contract
in this repository can add. Each entry says why, and what the system does instead,
which is the part an operator has to be able to rely on.

`UNI-06` (a Uniswap V4 leg from a liquidation) was closed in the universal contract:
`liquidateRoute` swaps the seized collateral through V3 or V4 legs, and
`testLiquidateRouteV4LegReachesPoolManager` proves a V4 PoolManager swap inside a
liquidation, while `testV4LegRefusedWhenKeyNotAllowed` proves an unlisted pool key is
refused before any loan.

<!-- open:start -->
| ID | Why it cannot be met in code | Safe behaviour |
| --- | --- | --- |
| COM-05 | **NOT NEEDED — no contract can add this.** The Compound V3 Comets deployed for Ethereum mainnet and Base expose no `flashLoan`, `flashFee` or `maxFlashLoan` in their implementation; calls revert empty. A flash-loan entry point is the lender's own code, not the borrower's, so no contract in this repository can create one, and a wrapper would have no source of funds. Id 5 stays wired for Comet-compatible ERC-3156 lenders only. | No Comet route is attempted; `testForkCompoundCometHasNoFlashLoan` proves the absence on the mainnet fork before any funds move, and `testCometIsRepaidByTheERC3156PullAndReturnsTheHash` proves the id 5 path against an ERC-3156 lender. |
<!-- open:end -->

## How this stays true

| Check | What it proves |
| --- | --- |
| `npm run check:liquidation` | Every row's anchor exists, its named test exists, each lender group and each of the eighteen provider ids is covered, the live address is the one in the spec, and every document link is https |
| `npm run check:spec` | Every address in this page is in `spec/keeper.spec.json`, and the generated pages are fresh |
| `npm run test:contract` | The offline Solidity suites, including every test named above |
| `npm run test:fork` | The fork suites, which need `FORK_RPC_URL`; without it they report SKIPPED, never PASS |

To change a row: change the code and the test first, then the row. The gate does not
read the requirement's meaning, so it cannot catch a sentence that no longer
describes the code; it catches the anchor, the test, the provider, the address and
the lender list, which is what rots first. The prose is reviewed like code.
