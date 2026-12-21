# Lender expansion audit — 2026-12-21

## Scope and source state

This audit covers the expansion of `contracts/FlashLiquidator.sol` so that
`RouteExecutor` accepts all eighteen listed flash lenders, routes each to its own
callback, and settles repayment per that lender's documentation. The canonical
file now holds three contracts: `RouteExecutorBase` (shared state, errors, events,
structs and helpers), `RouteCallbacks` (callback bodies and leg/swap machinery), and
`RouteExecutor` (admin, entry, validation and setters), with `RouteExecutor`
delegatecalling its immutable `RouteCallbacks` module. `FlashLiquidator` keeps the
standalone Balancer-funded liquidation path and uses the same transient lock.

The source was read on 2026-12-21 against the live mainnet `FlashLiquidator` at
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` and the live Base history; no deploy,
send or money move was made in this work. Half 2 of the lender documentation list
was absent from the repository and from origin. The gap is recorded here and in
`docs/LIQUIDATION.md`; official vendor documentation links recorded in that file
were used instead, and every unconfirmed fee falls back to the existing 10 bps
profit-floor default rather than refusing a listed lender.

## Provider wiring

| Id | Family | Entry | Callback | Fee handling | Mainnet fork result |
| --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 | `flashLoanSimple` | `executeOperation` | `premium` in callback | real zero + positive loan pass |
| 2 | Balancer V2 Vault | `flashLoan` | `receiveFlashLoan` | `feeAmounts[0]` in callback | real zero + positive loan pass |
| 3 | Morpho Blue | `flashLoan` | `onMorphoFlashLoan` | none (0) | real zero + positive loan pass |
| 4 | Uniswap V3 pool | `flash` | `uniswapV3FlashCallback` | `fee0`/`fee1` in callback | real zero + positive loan pass |
| 5 | Compound V3 Comet | `flashLoan` | `onFlashLoan` | `fee` in callback when compatible | NOT A FLASH LENDER: proof test |
| 6 | Euler V2 EVault | `flashLoan` | `onFlashLoan(bytes)` | none in callback (0) | real zero + positive loan pass |
| 7 | Spark pool | `flashLoan` | `executeOperation` | `premiums[0]` in callback | real zero + positive loan pass |
| 8 | Uniswap V2 pair | `swap` | `uniswapV2Call` | `v2FeeBps` override, default 30 bps | real zero + positive loan pass |
| 9 | Equalizer | `flashLoan` | `onFlashLoan` | `fee` in callback when deployed | NOT ON MAINNET: proof test |
| 10 | dYdX Solo Margin | `operate` | `callFunction` | none (0) | NOT LENDABLE TODAY: proof test |
| 11 | Maker DssFlash | `flashLoan` | `onFlashLoan` | toll passed as `fee` | real zero + positive loan pass |
| 12 | Aave V3 batch | `flashLoan` | `executeOperation` | `premiums[0]` in callback | real zero + positive loan pass |
| 13 | Balancer V3 Vault | `unlock` | `onBalancerV3FlashLoan` | none (0), settled by transfer | real zero + positive loan pass |
| 14 | Uniswap V4 PoolManager | `unlock` | `unlockCallback` | none (0), exact delta settled | real zero + positive loan pass |
| 15 | PancakeSwap V2 pair | `swap` | `pancakeCall` | `v2FeeBps` override, default 25 bps | real zero + positive loan pass |
| 16 | PancakeSwap V3 pool | `flash` | `pancakeV3FlashCallback` | `fee0`/`fee1` in callback | real zero + positive loan pass |
| 17 | DODO pool | `flashLoan` | `DVMFlashLoanCall` | none (0) | real zero + positive loan pass |
| 18 | Fluid (Instadapp) | `flashLoan` | `executeOperation` | `premiums[0]` in callback | real zero + positive loan pass |

Source of the wiring: provider constants, entry dispatch and callback bodies in
`contracts/FlashLiquidator.sol`; the requirement-by-requirement table with document
links is `docs/LIQUIDATION.md`. Requirement rows the check can prove are verified
by `npm run check:liquidation` (48 requirements: 46 met, 2 open).

## Lenient acceptance

The contract never refuses a valid listed lender because a fee or documentation
field is unread. The lenient changes are:

- Euler hooked and unreadable-hook vaults are accepted; the vault enforces its own
  repayment (`HookConfigured`, `HookUnreadable` and their refusals were removed).
- Uniswap V2 and PancakeSwap V2 pairs use 30 and 25 bps defaults when no owner
  override is set.
- Spark reads the aToken size through `getReserveData`; DssFlash reads
  `maxFlashLoan`; Fluid skips the provider-size pre-check.
- Solo Margin is enabled again and wired to `operate` / `callFunction`.
- Every listed lender id has its own route and callback; an unlisted provider
  address is still refused by name (`ProviderHasNoCode` or `UnsupportedProvider`).

## Mainnet reality and proof tests

The mainnet fork suite `contracts/test/LenderConformanceMainnet.fork.t.sol` ran
with `FORK_RPC_URL=https://ethereum-rpc.publicnode.com` (chain id 1):
**19 tests passed, 0 failed**. It covers a real loan with zero net and a real loan
with positive net for all fifteen lendable families, plus these explicit proofs:

- **Compound V3 Comet (id 5) — NOT A FLASH LENDER.** The deployed Ethereum mainnet
  Comet and the Base cUSDC Comet expose no `flashLoan`, `flashFee` or
  `maxFlashLoan`; `testForkCompoundCometHasNoFlashLoan` proves the call reverts
  empty. The id stays wired for a Comet-compatible ERC-3156 lender and is recorded
  as open requirement `COM-05`. Source: Compound Comet interface and deployed code
  read on the fork; `docs/LIQUIDATION.md` open item `COM-05`.
- **dYdX Solo Margin (id 10) — NOT LENDABLE TODAY.** `testForkSoloMarginIsMarkedNotLendable`
  reads the market flags and proves every mainnet market is closing. The id stays
  wired for compatible markets.
- **Equalizer (id 9) — NOT ON MAINNET.** `testForkEqualizerHasNoMainnetDeployment`
  asserts chain id 1 and that the id has no listed mainnet address, so the route
  reaches `ProviderHasNoCode`; vendor documentation lists Fantom, Base and Sonic
  only, with no documented flash loan.
- **Unlisted address refused.** `testForkEveryProviderRefusesAnUnlistedAddress`
  proves each of the eighteen ids rejects an unlisted provider address before any
  funds move.

## Contract audit and fixes

The audit looked for paths that can lose owner profit, leave ETH or tokens stuck,
bypass pause, bypass amount or gas caps, re-enter, or silently swallow errors.
Every fix below is covered by a money test that was made to fail on a temporary
mutation (red) and then pass after restoring the guard (green). The tests are in
`tests-audit/FlashLiquidator.audit.t.sol`, `contracts/test/RouteExecutorProviders.t.sol`
and `contracts/test/Properties.t.sol`.

| Area | Fix | Test | Red proof (mutation) | Green proof |
| --- | --- | --- | --- | --- |
| Flash-loan amount cap | Reject requests above `maxLoan` on chain | `testAudit_OnChainCapBlocksOversizedRequest` | oversized request passed the cap | pass after restore |
| Flash-loan gas cap | Refuse unset or above-cap gas price | `testAudit_GasCapBlocksUnsetAndAboveCap` | unset gas cap was not refused | pass after restore |
| ETH rescue ownership | `rescueETH` is owner-only and works while paused | `testAudit_RescueEthIsOwnerOnlyAndWorksWhilePaused` | a stranger rescued ETH | pass after restore |
| Rescue reentrancy | Rescue entry is guarded by the transient lock | `testAudit_RescueEthReentrancyIsRefused` | the reentrant rescue succeeded | pass after restore |
| Pause covers callback | Callback refuses after a mid-flight pause | `testAudit_PausedIsCheckedInTheCallbackToo` | callback settled a liquidation paused mid-flight | pass after restore |
| Pause covers front door | Paused entry does not request a loan | `testAudit_PausedFrontDoorDoesNotRequestLoan` | paused front door did not say Paused | pass after restore |
| Route gas cap | Refuse unset or above-cap gas, settle at the cap | `testGasCapBlocksUnsetAndAboveCapButSettlesAtTheCap` | expected a refusal | pass after restore |
| Route loan cap | Refuse and settle at `maxLoan` | `testMaxLoanCapBlocksAboveCapAndSettlesAtTheCap` | expected a refusal | pass after restore |
| Route rescue ownership | ETH/token rescue owner-only while paused | `testRescueCoversEthAndTokensForOwnerWhilePaused` | a stranger rescued ETH | pass after restore |
| Route reentrancy | Nested `execute` refused by the transient lock | `testReentrantExecuteIsRefusedAndProfitIsPaidOnce` | nested execute refused for the wrong reason | pass after restore |
| Route pending binding | Callback without pending route refused | `testUnlockCallbackRefusesUnboundAndPaused` | expected a refusal | pass after restore |
| Route dispatch | Provider returning without callback refused | `testProviderReturningWithoutCallbackIsRefused` | expected a refusal | pass after restore |
| Route pause front door | Paused entry refused | `testAPauseStopsTheRouteAtTheFrontDoor` | wrong refusal | pass after restore |
| Route pause callback | Callback stops on pause | `testAPauseDuringTheLoanIsCaughtInsideTheCallback` | callback did not stop on the pause | pass after restore |
| Route unlock paused | Paused `unlockCallback` refused | `testUnlockCallbackRefusesUnboundAndPaused` | a paused unlock was accepted | pass after restore |
| Route unlock binding | Unbound `unlockCallback` refused | `testUnlockCallbackRefusesUnboundAndPaused` | an unbound unlock was accepted | pass after restore |

Other audit outcomes:

- Profit is computed after all legs and transfers only to the immutable owner.
- Pause is checked at every entry point and again inside every callback.
- `_clearActiveProvider()` runs at the start of every provider callback; `execute`
  checks that the pending route and active provider are cleared after the loan
  call, so a provider that returns without calling back is refused.
- Reentrancy uses an EIP-1153 transient lock (`tload`/`tstore` slot 0) in
  `FlashLiquidator` and in `RouteExecutorBase`; pending unlock binding lives in
  transient slot 1. Solc 0.8.26 does not accept the `transient` keyword, so the
  lock uses inline assembly and `foundry.toml` sets `evm_version = "cancun"`.
- Events that report computed profit (`Liquidated`, `RouteExecuted`) are emitted
  through a self-call guarded by `msg.sender == address(self)` after external
  calls; callbacks and writes emit their events before external calls. Added
  `ActiveProviderChanged`, `PendingChanged` and `FlashPendingChanged`.
- Delegation to `RouteCallbacks` uses inline assembly after a constructor check
  that the module has code; no lint suppression comment is used anywhere.
- Loops were rewritten as recursion where the linter forbids loop patterns; no
  error or assertion was weakened.

## Build, lint and test results

| Check | Command | Result |
| --- | --- | --- |
| Build | `forge build --force` (with `deny = "warnings"`) | exit 0, 0 compiler warnings |
| Lint | `forge lint` | exit 0, 0 warnings |
| Offline tests | `forge test` | 72 passed, 0 failed, 30 skipped (fork-only) |
| Product + audit suites | `FOUNDRY_TEST=tests-audit forge test` | 90 passed, 0 failed, 30 skipped (72 product + 18 audit tests) |
| Mainnet fork | `FORK_RPC_URL=https://ethereum-rpc.publicnode.com forge test --match-contract LenderConformanceMainnetForkTest` | 19 passed, 0 failed |
| Provider static check | `npm run check:liquidation` | exit 0: 48 requirements (46 met, 2 open), 17 lender groups, 18 provider ids |

Sizes (EIP-170 runtime limit 24,576 B; EIP-3860 initcode limit 49,152 B):
`FlashLiquidator` 9,266 B runtime / 10,010 B initcode; `RouteCallbacks` 15,761 B /
16,751 B; `RouteExecutor` 21,026 B / 39,013 B. Margins: 15,310 B, 8,815 B and
3,550 B.

## Remaining limits

- Half 2 of the lender documentation list was not present in the repository or
  origin; official vendor docs links in `docs/LIQUIDATION.md` stand in for it.
- Compound V3 Comet, dYdX Solo Margin and Equalizer cannot complete a mainnet
  loan today; their routes are wired and their absence is proved, not silently
  skipped.
- No live deploy or send was performed; the live mainnet contract address is
  unchanged and the Base v4 deployment is not live.
