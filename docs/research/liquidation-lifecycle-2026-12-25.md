# Liquidation lifecycle map: health 1.00 to the cold owner wallet, 2026-12-25 (m355 deliverable 1)

[← docs map](../INDEX.md)

Read time: 2026-12-25 11:39 PST (America/Los_Angeles). Branch: `freebuff/e28858df085837b27b42784e`. No transaction was signed or sent and no key was printed. Every external fact names its source URL and read time in California time. A read that failed is FAILED, never zero.

This page maps one liquidation step by step for the four chains the project targets: Ethereum mainnet (chain 1), Base (8453), Arbitrum One (42161) and Solana. The project code is the canonical `contracts/FlashLiquidator.sol` (one universal contract with a `UniversalCallbacks` delegatecall module) driven by `src/keeper.ts`, `src/market.ts` and `src/execute.ts`, with `contracts/UniversalExecutor.sol` as the earlier reference executor that is not deployed. Per-chain settings live in `config/chains/ethereum.json`, `config/chains/base.json`, `config/chains/arbitrum.json` and `config/solana/liquidation.json`.

## 1. Sources read

| ID | Source | Read time (PT) | Result |
| --- | --- | --- | --- |
| A01 | Etherscan V2 `getsourcecode` for Aave Pool proxy `0x87870Bca3F3fD6335C3F4CE8392D69350B4fA4E2`, chain 1: <https://etherscan.io/address/0x87870Bca3F3fD6335C3F4CE8392D69350B4fA4E2> | 2026-12-25 11:35 PST | OK. Proxy, `ContractName` `InitializableImmutableAdminUpgradeabilityProxy` |
| A02 | Etherscan V2 `getsourcecode` for the implementation read from EIP-1967 slot `0x3608...bbc`: `0x4295fE69B3E978eb511e4558b4407Ad871612fcB`, chain 1: <https://etherscan.io/address/0x4295fE69B3E978eb511e4558b4407Ad871612fcB> | 2026-12-25 11:36 PST | OK. `PoolInstance`, solc `v0.8.27+commit.40a35a09`, includes `Pool.sol`, `LiquidationLogic.sol`, `FlashLoanLogic.sol`, `ValidationLogic.sol` |
| A03 | EIP-1967 implementation slot read on `https://ethereum-rpc.publicnode.com` | 2026-12-25 11:36 PST | OK. `0x0000000000000000000000004295fe69b3e978eb511e4558b4407ad871612fcb` |
| P01 | `data/bundle-gas-mainnet-2026-12-21.json` (mainnet winning-tx gas, 20 events, 14 unique txs, blocks 26,408,300-26,624,300) | source read 2026-12-21 11:24:47 PST | OK |
| P02 | `data/base-gas-tips-2026-12-21.json` (Base gas and tips, 9 events, blocks 66,176,414-66,176,501) | source read 2026-12-21 11:24:46 PST | OK |
| P03 | `docs/PROFIT-AUDIT-REAL.md` (4,081 mainnet receipts, blocks 54,050,000-67,079,583) | source dated 2026-12-07 | OK |
| P04 | `docs/canon/claims.md` row N01-1 (Solana base fee 5,000 lamports, max 1.4M CU): <https://solana.com/developers/docs/core> | 2026-12-25 07:43:23 PST | OK |

Aave Pool source line numbers below are from the verified `PoolInstance` source at A02, stored as `lib/aave-v3-origin-private/src/contracts/protocol/pool/Pool.sol`, `.../libraries/logic/LiquidationLogic.sol` and `.../libraries/logic/FlashLoanLogic.sol` in the Etherscan source bundle. The proxy at `0x87870...` is the address the project calls; the logic is in the implementation at `0x4295fE...`.

## 2. Per-chain addresses and settings

| Item | Ethereum mainnet (1) | Base (8453) | Arbitrum One (42161) | Solana |
| --- | --- | --- | --- | --- |
| Aave Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` (`src/chains.ts:163`) | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` (`src/chains.ts:138`) | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` (`src/chains.ts:199`) | Not Aave; venues in `config/solana/liquidation.json` (Kamino, marginfi, Save) |
| Aave data provider | `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` (`src/chains.ts:168`) | `0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac` (`src/chains.ts:139`) | `0x243Aa95cAC2a25651eda86e80bEe66114413c43b` (`src/chains.ts:200`) | Not applicable |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (`src/chains.ts:169`) | same address (`src/chains.ts:140`) | same address (`config/chains/arbitrum.json`) | Not applicable |
| SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (`src/chains.ts:170`) | `0x2626664c2603336E57B271c5C0b26F421741e481` (`src/chains.ts:141`) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (`config/chains/arbitrum.json`) | Jupiter quote host `api.jup.ag` (`src/chains.ts:250`) |
| Deployed liquidator | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (`src/chains.ts:175`, legacy build) | `0xb157626af1AFC4438222895540Fad665D97C807d` (`src/chains.ts:144`, old v4 build, not live) | old RouteExecutor `0x31837899Aa8e17a5EF802A17e86149216545D076` (no getter for `minProfitBps`) | none deployed; skeleton `solana/program/src/lib.rs` |
| Enabled provider ids (`config/chains/*.json`) | 1,2,3,4,5,6,7,8,10,11,12,13,14,15,16,17,18 | 1,2,3,4,5,6,8,12,13,14 | 1,2,4,12,13 | none |
| Max loan cap (WETH) | `3359366181663773132595` token units (`config/chains/ethereum.json`) | `3348593849993210660336` token units (`config/chains/base.json`) | from `config/chains/arbitrum.json` | not set |
| `minProfitBps` | live 1 at block 26,709,586 (read 2026-12-25 11:54 PST, `eth_call` on `https://ethereum-rpc.publicnode.com`; owner target 1). `config/chains/ethereum.json` still recorded 10 from block 26,678,256 (2026-12-21); updated to 1 in this task | 10 at block 73,298,514 (`config/chains/base.json`) | unread, copied as 10 (`config/chains/arbitrum.json`) | not applicable |
| Repo config read time | 2026-12-21 02:47:52 PST (block 26,678,256) | 2026-12-21 02:47:58 PST (block 73,298,514) | 2026-12-21 02:48:02 PST (block 535,337,098) | 2026-12-24 05:06:56-05:07:00 PST |

## 3. The map: step by step

Each row names: the step, the contract and function, the caller, the state change, the event, the gas cost, the failure mode, and the project code. Gas per individual step is not measured in the repository; measured whole-attempt numbers are named where they exist and labelled MEASURED. A per-step gas figure marked "not measured" is a gap, not zero.

### 3.1 Detection: an account crosses health 1.00

| Field | Detail |
| --- | --- |
| Step | Watch the Aave Pool events and read each watched account's health factor; health below 1.00 opens a candidate. |
| Contract / function | `Pool.getUserAccountData(address)` at Aave Pool `Pool.sol:485-513` (calls `PoolLogic.executeGetUserAccountData`); push source is the Pool log stream (`src/push-lane.ts`, `src/triggers.ts`). |
| Caller | The keeper process (`src/keeper.ts` `runKeeper`, line 290) and its head watcher; read-only RPC call. |
| State change | None on chain. Keeper state: watchlist, webhook entries, exact health guard (`src/keeper.ts:767-778`). |
| Event emitted | None by this step. Downstream alerts use `sendAlert`. Aave emits events on the Pool; the keeper subscribes to Pool events. |
| Gas cost | Zero (read-only `eth_call`, `eth_getLogs`, WebSocket subscription). |
| Failure mode | RPC read fails -> reported FAILED with the host name, never "no accounts" (`src/borrowers.ts` host failure summaries; `src/keeper.ts:1369-1379`). A stale oracle price makes the account unreadable and skipped (`src/market.ts:1373-1383`). |
| Code | `src/keeper.ts:290` `runKeeper`, `:767` `ExactHealthGuard`, `:1180-1220` watch reads, `:1270` `reader.assess`; health math in `src/health-exact.ts:91-115` (`healthFactorRaw18`, `crossedHealthThresholds`); Aave health formula `GenericLogic.calculateUserAccountData`. |

Aave's health factor is `(totalCollateralBase * liquidationThreshold) / totalDebtBase` scaled to 1e18; `ValidationLogic.validateLiquidationCall` requires `params.healthFactor < 1e18` (`ValidationLogic.sol:281-284`, constant `HEALTH_FACTOR_LIQUIDATION_THRESHOLD = 1e18` at `ValidationLogic.sol:32`). The contract repeats this guard before any loan: `FlashLiquidator._requireLiquidatable` (`contracts/FlashLiquidator.sol:1674-1685`) reads `getUserAccountData(user)` by staticcall and reverts `BorrowerHealthy(user, healthFactor)` when `healthFactor >= 1e18`.

### 3.2 Candidate selection: choose debt asset, collateral asset and close factor

| Field | Detail |
| --- | --- |
| Step | `MarketReader.assess(user, known, allowHealthy, at, fresh)` skips healthy accounts (`healthFactor >= 1` unless `allowHealthy`), reads every reserve meta and price, builds debt sides and collateral sides, filters frozen reserves, ranks by bonus (`rankByBonus`), and returns an `Opportunity`. |
| Contract / function | Off-chain only: Aave `ProtocolDataProvider.getReserveConfigurationData` and `getUserReserveData`; `src/market.ts:1309-1740` (`assess`), `:280` `rankByBonus`, `:333` `refuseOversized`. |
| Caller | Keeper loop (`src/keeper.ts:1270`, `:2916`, `:3123`). |
| State change | None on chain. |
| Event emitted | `src/logger.ts` / `src/alerts.ts` only; no chain event. |
| Gas cost | Zero (reads). |
| Failure mode | A reserve read revert drops that reserve loudly; every reserve failing throws `all N reserves failed to read ... refusing to report a healthy position` (`src/market.ts:1426-1430`). An unpriced reserve skips the whole account (`src/market.ts:1376-1383`). A stale quote or missing ticket refuses the asset (`src/market.ts:1509-1516`). |
| Code | `src/market.ts:1309` `assess`, `:1432` debt sides sort, `:1501` `bonusBps = liquidationBonusBps - 10_000`, `:1520-1530` live flash fee refusal above policy stop, `:1534-1546` loan source choice and fee, `:1608-1633` `sizeTrade`. |

Close factor and bonus math are Aave rules, implemented in `src/liquidation-math.ts`:

| Rule | Aave source (verified at A02) | Repo code |
| --- | --- | --- |
| Health below 1.00 required | `ValidationLogic.sol:281-284` | `src/market.ts:1318`, `contracts/FlashLiquidator.sol:1682` |
| Default close factor 50% (`0.5e4`) when reserve collateral >= `2000e8` base units, reserve debt >= `2000e8`, and health > `0.95e18` | `LiquidationLogic.sol:43,49,56-64,258-278` | `src/liquidation-math.ts:29-30,52-78` (`maxLiquidatableDebt`), `CLOSE_FACTOR_HF_THRESHOLD = 0.95`, `SMALL_POSITION_USD = 2000` |
| Otherwise the whole reserve debt can be liquidated | `LiquidationLogic.sol:258-278` | `src/liquidation-math.ts:64-65` |
| Oversized `debtToCover` is capped, not reverted: `actualDebtToLiquidate = min(debtToCover, maxLiquidatableDebt)` | `LiquidationLogic.sol:280-282` | `src/market.ts:1491` (`protocolMax`), `contracts/FlashLiquidator.sol:1412` measures the actual delta |
| Liquidation bonus per collateral reserve (bps, >10000) or e-mode category bonus | `LiquidationLogic.sol:226-239` | `src/market.ts:999,1079` reads `liquidationBonus`; `:1501` converts to bonus above 100% |
| Collateral seized = debt value x bonus in value, then converted to collateral units | `LiquidationLogic.sol:598-612` (`baseCollateral`, `percentMulFloor(liquidationBonus)`) | `src/liquidation-math.ts:81-97` (`sizeLiquidation`) |
| Protocol fee taken from the bonus when configured | `LiquidationLogic.sol:614-623` | Not modelled in `sizeLiquidation` (gap) |
| Dust rule: must liquidate all debt, all collateral, or leave >= 1000e8 base (`MIN_LEFTOVER_BASE`) | `LiquidationLogic.sol:64,299-325` | Not modelled off-chain (gap) |
| Aave V3.7 grace period check | `ValidationLogic.sol:275-279` | Not modelled off-chain (gap) |

### 3.3 Sizing, quote and profit math

| Field | Detail |
| --- | --- |
| Step | Size the trade to the smallest of protocol max, ticket floor, depth ceiling, slice cap, hard cap and lender capacity; price the swap; charge bonus minus flash fee, pool fee, slippage, impact, floor and gas; refuse when net is not above zero. |
| Contract / function | Off-chain: `src/sizing.ts` `sizeTrade` (called at `src/market.ts:1608`), `src/profit-floor.ts` `requiredNetProfitUsd`, `src/v3-math.ts` `quotePath`, `src/route-plan.ts:117-155` `costGate`, `:172-295` `planRoutes`. |
| Caller | Keeper assessment path. |
| State change | None on chain. `public.attempt_fee_ledger` row is written for a refused or sent attempt (`src/keeper.ts` `fileRefusedAttempt`, `persistAttempt`). |
| Event emitted | No chain event. |
| Gas cost | Zero (quotes and arithmetic); the gas estimate enters the net as `gasUsd` and on Arbitrum as `l1FeeUsd` (`src/market.ts:1629-1630`). |
| Failure mode | Cost at or above bonus (`cost-above-bonus`), floor unreachable (`floor-unreachable`), invalid floor, gas above per-trade cap (`gas-above-per-trade-cap`), gas cap invalid (`src/route-plan.ts:117-155,190-200`). A stale quote is refused and logged. |
| Code | `src/route-plan.ts:117` `costGate` (`costBps = flashFeeBps + swapFeeBps + slippageBps + gasBps`, `netBps = bonusBps - costBps`, `floorMarginBps = bonusBps - swapFeeBps - slippageBps - floorBps`), `src/market.ts:1608-1633`, `docs/LIQUIDATION.md`. |

Profit formula on chain (per unit, in debt-asset units): `profit = available - (borrowed + fee)`, where `available = unspent principal + swap output`, `unspent = borrowed - covered` when Aave caps, and the floor is `floor = max(covered * minProfitBps / 10000, minProfit)` in `_profitFloor` and `_settleLiquidationPlan` (`contracts/FlashLiquidator.sol:750-768,1339-1385`). The live mainnet contract read `minProfitBps = 1` at block 26,709,586 (2026-12-25 11:54 PST), which is the owner target; the repo config and several docs still recorded 10 from block 26,678,256 (2026-12-21).

### 3.4 Approval and entry

| Field | Detail |
| --- | --- |
| Step | The keeper builds `liquidate`, `liquidateRoute`, `liquidateBatch` or `execute` calldata; the operator EOA signs and sends it. For the direct (non-flash) path the keeper first approves the Pool for exactly `debtToCover`. |
| Contract / function | `FlashLiquidator.liquidate(Params)` (`contracts/FlashLiquidator.sol:1687-1716`), `liquidateRoute(LiquidationRoute)` (`:1718-1723`), `liquidateBatch(LiquidationRoute[])` (`:1725-1729`), `execute(Route)` (`:1773-1798`). |
| Caller | `msg.sender` must be `owner` or `operator` (`onlyKeeper`, `:679-682`); the hot operator is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. |
| State change | `pending = keccak256(encoded request)`, pending kind set, `_activeProvider = provider`, transient reentrancy lock set (slot 0, EIP-1153). |
| Event emitted | `PendingChanged` and `ActiveProviderChanged` (`emit` helpers at `:1973-1990`), plus `Approval` on the ERC-20 for the direct path. |
| Gas cost | Not measured per step. A mainnet winning liquidation transaction used a median 622,971 gas (14 unique txs) and a median 1,198,285 gas per event (20 events), min 284,202, max 7,691,214; policy bound `BUNDLE_GAS_BOUND` 9,229,457 = `ceil(7,691,214 * 1.20)` (P01, read 2026-12-21 11:24:47 PST). Base median 823,671 gas, min 539,528, max 1,365,342 (P02, read 2026-12-21 11:24:46 PST). |
| Failure mode | `NotOperator`, `Paused`, `DeadlineExpired`, `GasCapUnset` / `GasPriceAboveCap`, `CapUnset` / `AboveTradeCap`, `BadRoute`, `NotPending`. For `liquidateRoute`: `ProviderNotEnabled`, `UnknownProvider`, `ProviderHasNoCode`, `ProviderMismatch`, `AssetNotOffered`, `AmountAboveProviderSize`, `TooManyLegs`, `BadLegs`, `PoolNotAllowed`, `PoolKeyNotAllowed`, `TargetNotAllowed`, `DynamicFeeUnsupported`, `UnsupportedHook` (`contracts/FlashLiquidator.sol:359-417,1736-1771`). |
| Code | Entry guards `:1674-1685` `_requireLiquidatable`, `:1736-1771` `_liquidateRoute`, `:1773-1798` `execute`; keeper send path `src/keeper.ts:2100-2580`, `src/execute.ts:51-359` (`sendAndCharge`, `act`, `actFlash`, `actDirect`); signing `src/signer.ts`; pre-send checks `src/write-path.ts`, `src/bundle-preflight.ts`. |

### 3.5 Flash loan request

| Field | Detail |
| --- | --- |
| Step | The contract calls the chosen provider. Provider ids 1 to 18 are defined at `contracts/FlashLiquidator.sol:460-477`; the dispatcher is `UniversalCallbacks.borrow` (`:976-1054`). `liquidate` always uses Balancer V2 (id 2); `liquidateRoute` and `execute` use any enabled id. |
| Contract / function | `borrow(uint8 provider, address providerAddress, address asset, uint256 amount, bytes data)` in `UniversalCallbacks`, reached by delegatecall from `FlashLiquidator.entry` (`:1994-2025`). Example lender calls: Aave `flashLoanSimple`, Balancer V2 `flashLoan`, Morpho `flashLoan`, Uni V3 `flash`, Uni V2 `swap`, Euler `flashLoan`, Spark `flashLoan`, DssFlash `flashLoan`, Uni V4 `unlock`, Balancer V3 `unlock`, DODO `flashLoan`, Fluid `flashLoan`, Solo `operate`. |
| Caller | `FlashLiquidator` itself; the callback module rejects a direct call with `NotSelf` (`:979`). |
| State change | Provider moves the debt asset to `address(this)`; `pending` is the one-shot binding consumed in `_open` (`:919-962`), `_activeProvider` is cleared in the callback. |
| Event emitted | Provider's own event: Aave `FlashLoan` (`FlashLoanLogic.sol:144,243`). Contract emits `FlashLoanPending`/`PendingChanged` where set. |
| Gas cost | Not measured per step. The flash-loan provider's callback gas is paid by the borrower because it runs inside the same transaction; the fee is a token cost, not gas. Mainnet whole-attempt median 622,971 gas (P01); Base whole-attempt median 823,671 gas (P02). |
| Failure mode | `UnknownProvider`, `UnsupportedProvider`, `ProviderNotEnabled`, `ProviderHasNoCode`, `ProviderMismatch`, `CapUnset`, `AboveTradeCap`, `AmountAboveProviderSize`, lender-side revert or insufficient liquidity, callback not invoked (`NotPending` after the outer call at `:1712-1714,1795-1797`). |
| Code | `contracts/FlashLiquidator.sol:976-1054`, `:1623-1660` `configureUniversal`, keeper route select `src/route-encode.ts` `encodeExecuteRoute`, `src/route-plan.ts:255-290`. |

### 3.6 Aave liquidationCall: repay debt, seize collateral

| Field | Detail |
| --- | --- |
| Step | In the provider callback, the contract approves the Pool for `debtToCover` (or `covered` path), calls `pool.liquidationCall(collateralAsset, debtAsset, user, amount, false)`, measures the debt pulled and collateral received as balance deltas, revokes the approval. If Aave reverts, it retries with 90% of the amount up to 4 attempts. |
| Contract / function | `FlashLiquidator._settleLiquidationPlan` (`:1339-1385`), `_liquidateAndMeasure` (`:1390-1400`), `_attemptLiquidation` (`:1402-1422`), calling `IAavePoolRoute.liquidationCall`; Aave `Pool.liquidationCall` (`Pool.sol:363-387`) -> `LiquidationLogic.executeLiquidationCall` (`LiquidationLogic.sol:166-460`). |
| Caller | `FlashLiquidator` (the liquidator inside Aave: `msg.sender` passed as `params.liquidator` at `Pool.sol:376`). |
| State change | Aave: borrower debt burned up to `actualDebtToLiquidate`, borrower aTokens burned and underlying sent to the liquidator (`LiquidationLogic.sol:469-492`), protocol fee aTokens minted to treasury when configured (`:614-623,430-435`), bad debt burned when no collateral left (`:440-442`), Pool reserve indexes and rates updated. Contract: debt allowance set then revoked to zero, `covered` and `seized` measured, `NothingSeized` when seized is 0. |
| Event emitted | Aave `LiquidationCall(collateralAsset, debtAsset, borrower, actualDebtToLiquidate, actualCollateralToLiquidate, liquidator, receiveAToken)` (`LiquidationLogic.sol:451-459`); contract `LiquidationAttempt(user, attempt, amount)` (`FlashLiquidator.sol:1408,1973-1977`). |
| Gas cost | Not measured per step. Whole mainnet winning tx median 622,971 gas (P01); Base median 823,671 gas (P02); mainnet historical median 1.14M gas per receipt (P03, 4,081 receipts, 2026-12-07). Aave source comment at `LiquidationLogic.sol:438` notes each extra debt asset adds around 75k gas. |
| Failure mode | `BorrowerHealthy` at entry; `HealthFactorNotBelowThreshold`, `ReserveInactive`, `ReservePaused`, `SelfLiquidation`, `LiquidationGraceSentinelCheckFailed`, `CollateralCannotBeLiquidated`, `MustNotLeaveDust`, insufficient liquidity, insufficient allowance (`pool.sol` errors via `Errors.sol`), `NothingSeized`, `ApproveFailed`. Aave caps `debtToCover` instead of reverting on close factor (`LiquidationLogic.sol:280-282`), so the contract measures the delta. |
| Code | `contracts/FlashLiquidator.sol:1339-1422`; sizing `src/liquidation-math.ts:52-97`; allowance approval in `src/execute.ts:427-470` for the direct path. |

### 3.7 Swap seized collateral back to the debt asset

| Field | Detail |
| --- | --- |
| Step | The seized collateral is approved to SwapRouter02 and swapped through the owner-allowed packed path (`liquidate` legacy) or through 1 to 4 allowed legs (`liquidateRoute`), each V3 or V4, with `amountOutMinimum` priced to cover loan + fee + floor or zero per leg with the final balance checked. |
| Contract / function | `_settleLiquidationPlan` (`:1339-1385`), `_swapPackedPath` (`:1424-1451`), `_runLegs`/`_runLegFrom`/`_runLeg`/`_swapV3` (`:1454-1535`), V4 `unlockCallback` (`:1218-1270`). |
| Caller | `FlashLiquidator`; router or PoolManager is the external call target; both must be allowlisted (`swapTargetAllowed`, `allowedPool`, `allowedV4Pool`). |
| State change | Collateral balance of the contract goes to ~0; debt-asset balance increases by swap output; router allowance set to amount and revoked to 0. |
| Event emitted | Uniswap `Swap` from the pool; contract emits none for the swap itself. |
| Gas cost | Not measured per step. Swap is inside the same transaction; the whole mainnet tx median is 622,971 gas (P01). |
| Failure mode | `PathNotAllowed`, `SwapTargetNotAllowed`, `DeadlineExpired`, `PoolNotAllowed`, `PoolKeyNotAllowed`, `TargetNotAllowed`, `DynamicFeeUnsupported`, `BadLegs`, `BadRoute`, router revert (`STF`, `Too little received`), `NothingSeized`. The legacy path passes `amountOutMinimum = required - unspent`, so a short swap reverts inside the router. |
| Code | `contracts/FlashLiquidator.sol:1424-1535`, `:1218-1270`; path allowlist in `src/flash.ts:191,407-504` (`SWAP_PATHS`, `encodePath`, `swapPathFor`, `sendSwapPathFor`); per-chain venue fees in `data/ethereum-venue-fees-2026-12-21.json`, `data/arbitrum-venue-fees-2026-12-21.json`, `data/base-venues.json`. |

### 3.8 Repay the lender and pay profit to the owner

| Field | Detail |
| --- | --- |
| Step | `available` must be at least `owed = borrowed + fee` (`RepayShortfall` when not) and at least `owed + floor` (`NotProfitable` when not). The contract repays pullers by approving exactly `owed` (revoked after the outer call to zero) and non-pullers by transfer. Profit pays only the immutable cold owner; the treasury switch was removed on 2026-12-27. WETH profit with `coinbaseBribeBps` pays a bribe to `block.coinbase` (max 2,000 bps). The public `Liquidated` event is emitted. |
| Contract / function | `_settleLiquidationPlan` (`:1339-1385`), `_pulls` (`:779-783`), `_approve`/`_transfer` (`:735-749`), `_profitRecipient` (`:691-695`). |
| Caller | `FlashLiquidator`; lender pulls via `transferFrom` or receives transfer; immutable owner receives the ERC-20 transfer. |
| State change | Debt-asset balance returns to zero except dust; lender allowance zero; owner ERC-20 balance increases by `profit`. |
| Event emitted | Contract `Liquidated(user, debtAsset, collateralAsset, debtCovered, collateralSeized, flashFee, profit)` (`:421-429`, emitted at `:1378-1380,1940-1952`); `CoinbaseBribePaid` when a bribe is paid; Aave/Lender `FlashLoan` repayment side effects. |
| Gas cost | Not measured per step. Whole-attempt measured values as above (P01, P02, P03). Rolling the `Liquidated` event is read by `src/payout.ts` `findPayout`. |
| Failure mode | `RepayShortfall`, `NotProfitable`, `TransferFailed`, `ApproveFailed`, `BribeFailed`, `EthTransferFailed`; lender repayment failure reverts the entire transaction; `Reverted` receipt path in `src/keeper.ts:1559-1615` records gas burned and no profit. |
| Code | `contracts/FlashLiquidator.sol:1339-1385`; keeper receipt and payout verification `src/keeper.ts:1413-1800`, `src/payout.ts:39-189` (`verifyPayout`, `payoutOutcome`), ledger write `src/fee-ledger.ts` `writeSendFeeLedger`. |

### 3.9 Profit lands in the cold owner wallet

| Field | Detail |
| --- | --- |
| Step | The transaction receipt is waited for. The keeper finds the `Liquidated` event, reads the owner's debt-asset balance before and after, verifies profit >= floor and owner balance increased by at least profit, then records success/failure. A later sweep can move stray keeper tokens/ETH to the same owner. |
| Contract / function | Off-chain `src/keeper.ts:1413` `confirm`, `:1688-1790` payout verification, `src/payout.ts` `findPayout`/`verifyPayout`, `src/sweep.ts` `resolveSweepDestination`/`planSweep`/`sweepGasRefusal`. |
| Caller | Keeper process; the sweep is a separate operator transaction (never automatic to another address). |
| State change | Owner wallet ERC-20 balance up by `profit` in the debt asset (for example USDC or WETH). Keeper state, ledger row and success log written. |
| Event emitted | On chain none beyond the `transfer`/`Transfer` from step 3.8; off-chain alerts and rows. |
| Gas cost | Zero to owner (contract pays the transfer gas inside the liquidation tx). A separate sweep costs a plain transfer (21,000 gas intrinsic plus token transfer cost) and is gated by a gas reserve (`src/sweep.ts:107-137`). |
| Failure mode | No `Liquidated` event -> payout verification fails (`event` check); profit below floor (`profitAboveMin`); owner balance did not increase (`paidToOwner`, alert not fault); flash fee above cap (`flashFee`); covered above request (`notOverRequested`). A failed read of owner balance is reported as FAILED, not zero. |
| Code | `src/payout.ts:39-189`, `src/keeper.ts:1413-1800`, `src/sweep.ts:1-139` (`SWEEP_OWNER = 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` at `src/sweep.ts:15`), `src/execute.ts:51-359`. |

## 4. The same path on each chain

### 4.1 Ethereum mainnet (chain 1)

- Live contract: `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, deployed 2026-12-13 block 26,624,213 from source at commit `d50f872`; 7,678 bytes; owner `0xbdf5...407a`; operator `0x7e0E...350f`; `minProfitBps` reads **1** at block 26,709,586 (2026-12-25 11:54 PST), and was 10 at block 26,678,256 (2026-12-21 02:47:52 PST). The live build is the legacy Balancer V2 `liquidate(Params)` ABI; the universal `liquidateRoute`/`execute` exists in the repo source and waits for the next deploy (`docs/UNIVERSAL-CONTRACT.md`).
- Path: keeper detection -> `MarketReader.assess` -> `sizeTrade`/`costGate` -> `planRoutes` -> `liquidateData(liquidateParams(...))` (`src/abi.ts`) -> operator signs -> `FlashLiquidator.liquidate` -> Balancer V2 flash loan -> Aave Pool `liquidationCall` -> SwapRouter02 `multicall(exactInput)` -> repay Vault -> profit to owner -> `Liquidated` -> `verifyPayout`.
- L1 gas: a winning mainnet liquidation transaction used median 622,971 gas per unique tx and median 1,198,285 per event; min 284,202; max 7,691,214; bound 9,229,457 (P01, read 2026-12-21 11:24:47 PST). Mainnet historical receipts: median 1.14M gas, median gas cost $4.93, gas price median $5.90/M (P03, 2026-12-07).
- Gaps: live default build has no on-chain USD floor (`minProfit` in debt units), no deadline field in the legacy `Params` in the old ABI? The repo source `Params` has `deadline` (`:565-575`); the deployed 7,678-byte build at commit `d50f872` predates the universal contract, so bytecode vs repo source is a known mismatch (`docs/LIQUIDATION.md`).

### 4.2 Base (8453)

- Live contract: Base v4 `0xb157626af1AFC4438222895540Fad665D97C807d` is the old build and is not live; no Base send has happened (`README.md`, `config/chains/base.json` notes). The universal source in the repo targets Base with provider ids 1,2,3,4,5,6,8,12,13,14.
- Path: same keeper and contract path; Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`; SwapRouter02 `0x2626664c2603336E57B271c5C0b26F421741e481`; Balancer Vault `0xBA1222...BF2C8`.
- L2 gas: 9 measured events in blocks 66,176,414-66,176,501: gas used median 823,671, min 539,528, max 1,365,342; priority fee min 0.002, max 1.085510207, median 0.217605928 gwei (P02, read 2026-12-21 11:24:46 PST). Base receipts historical median 1,140,000 gas (P03, 4,081 receipts, 2026-12-07).
- Base also charges an L1 data fee on top of execution gas; the keeper adds `l1FeeUsd` for it (`src/execute.ts:142-188`, `src/l1-fee.ts`). The amount is read per send, not a constant.
- Gaps: no live Base deployment of the universal contract; the old contract bytecode does not match current source (`docs/LIQUIDATION.md` table).

### 4.3 Arbitrum One (42161)

- Live contract: old RouteExecutor `0x31837899Aa8e17a5EF802A17e86149216545D076` with a 4-argument constructor, no `operator()` getter and no `minProfitBps()` getter (read reverted at block 535,337,098, 2026-12-21 02:48:02 PST). The active repo target is the universal FlashLiquidator with provider ids 1,2,4,12,13.
- Path: Pool `0x794a61358D6845594F94dc1DB02A252b5b4814aD`; SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45`; Balancer Vault `0xBA1222...BF2C8`. The Camelot V2 router `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` is NOT this project's contract and is not an allowed swap target in the config read here.
- Gas: Arbitrum priority gas auction model; the keeper has a shared Arbitrum priority rule (`src/arb-priority.ts`, `tests/arb-priority.test.ts`). No Arbitrum liquidation receipt sample exists in the data read here; that is a gap, not zero.
- Gaps: `minProfitBps` unread on Arbitrum; Morpho and PoolManager addresses in `config/chains/arbitrum.json` are marked candidate fields from the old constructor and must be confirmed before deploy.

### 4.4 Solana

- Status: prepare-only. No deployed program (`config/solana/liquidation.json`: `program.programId: null`, `INTERFACE_SKELETON_NOT_COMPILED`); `solana/program/src/lib.rs:28-39` rejects every instruction until venue accounts are verified.
- Venues and rules from `config/solana/liquidation.json` (read 2026-12-24 05:06:56-05:07:00 PST): Kamino Lend (dynamic bonus, permissionless, flash-loan CPI `NOT PROVEN`, program id `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` confirmed by official docs/GitHub and Solana RPC at slot 486072727, layout `UNVERIFIED_S02_HTTP_410`); marginfi (base premium 6% Dec 2026, flash loans 0 fee but NOT CPI-callable, must be first and last in the transaction and only one per transaction); Save (stated 5% extra bonus, repay 20% of borrow, flash loans warned against for liquidations).
- The same-transaction repayment model is `buildSameTransactionLiquidationPlan` and `assertSameTransactionRepayment` (`src/solana-liquidation.ts:145-247`): instructions at index 0 `flashBorrow`, 1 `liquidate`, 2 `flashRepay`; refund refusal codes `missing_program_id`, `different_transaction`, `flash_loan_not_cpi_callable`, `account_layout_unverified`, `repay_shortfall`, `bad_amount`.
- Fees: base fee 5,000 lamports per signature plus optional priority fee per compute unit, max 1.4M CU per transaction (P04, N01-1, read 2026-12-25 07:43:23 PST). `solanaNetworkFee` computes an upper bound from the max recent prioritization fee x 1,400,000 CU (`src/solana.ts:424-451`).
- Gaps: venue program addresses, Kamino account layout, funded Solana deploy wallet and funding decision all need Chenzo; toolchain absent in this sandbox (`solanaLiquidationReadiness`, `src/solana-liquidation.ts:77-121`).

## 5. Event and failure reference

| Event | Emitted by | When | Source |
| --- | --- | --- | --- |
| `LiquidationCall` | Aave Pool | Every liquidation, with actual debt and collateral | `LiquidationLogic.sol:451-459` |
| `FlashLoan` | Aave Pool | Aave flash loan, including premium and initiator | `FlashLoanLogic.sol:144,243` |
| `Liquidated` | `FlashLiquidator` | Successful liquidation after profit paid | `contracts/FlashLiquidator.sol:421-429,1378-1380` |
| `RouteExecuted` | `FlashLiquidator` | Successful `execute(Route)` after profit paid | `contracts/FlashLiquidator.sol:431-437,1325-1327` |
| `LiquidationAttempt` | `FlashLiquidator` | Each `liquidationCall` attempt including 90% retries | `contracts/FlashLiquidator.sol:1408,1973-1977` |
| `PendingChanged` / `ActiveProviderChanged` | `FlashLiquidator` | Binding set and consumed | `contracts/FlashLiquidator.sol:447-448,1967-1990` |
| `CoinbaseBribePaid` | `FlashLiquidator` | WETH profit bribe to block.coinbase | `contracts/FlashLiquidator.sol:456,1364-1377` |
| `Rescued` | `FlashLiquidator` | Owner rescue of stranded tokens or ETH | `contracts/FlashLiquidator.sol:444,1920-1936` |
| `OperatorChanged`, `PausedChanged`, `MinProfitBpsChanged`, `PathAllowedChanged`, `SwapTargetAllowedChanged`, `MaxLoanChanged`, `MaxGasPriceChanged`, `Configured`, `ProviderEnabledChanged`, `TreasuryChanged`, `CoinbaseBribeBpsChanged` | `FlashLiquidator` | Owner admin changes | `contracts/FlashLiquidator.sol:439-456` |

## 6. Named gaps in the lifecycle

1. Per-step gas is not measured anywhere in the repository. Only whole-attempt receipts exist (mainnet P01 and P03, Base P02); an exact split by liquidation, swap, flash loan and transfer needs a new fork or mainnet trace read.
2. The live mainnet contract `0xeD36...` is an older 7,678-byte Balancer-only build, not the universal source; `liquidateRoute`, `execute`, the USD floor, `minProfitBps` target 1 and the multi-lender dispatch are not live on chain 1.
3. Arbitrum and Base have no live universal deployment; Arbitrum `minProfitBps` is unread and its Morpho/PoolManager addresses are candidates.
4. Solana is a prepare-only skeleton with no program id, no venue program addresses and no compiled program.
5. Off-chain sizing does not model Aave's liquidation protocol fee deducted from the bonus (`LiquidationLogic.sol:614-623`), the dust rule (`:299-325`) or the V3.7 grace period (`ValidationLogic.sol:275-279`); an off-chain estimate can differ from the on-chain seized amount for those reasons.
6. The repo's `docs/LIQUIDATION.md` and `config/chains/ethereum.json` said the live mainnet `minProfitBps` is 10; the chain read at block 26,709,586 (2026-12-25 11:54 PST) is 1, and this task updated those records to 1. Re-read `minProfitBps()` before claiming either value.

## 7. Dive board: mainnet dive board and per-minute watcher (m358)

Read time: 2026-12-25 19:31:07 PST (America/Los_Angeles). Read-only: no key, no signing, no send. Code: `src/dive-board.mjs` (pure bigint rules), `scripts/dive-board.mjs` (`npm run dive:board`), `scripts/watch-dive.mjs` (`npm run watch:dive`), `scripts/dive-board-check.mjs` (`npm run check:dive`) and `tests/dive-board.test.ts`. Outputs: `jobs/dive-board/latest.json`, `jobs/dive-board/latest.md`, and watcher files under `state/dive-board/`.

**Coverage.** The board reads the whole fixed watchlist `data/liquidation-scout/watchlist.json` (the list `watch:mainnet` uses), not a hot subset. Live read at block 26,711,857, 2026-12-25 19:31:07 PST, on `https://ethereum-rpc.publicnode.com` with `https://mainnet.gateway.tenderly.co` as the retry host: 97 accounts listed (97 = 84 with debt + 13 zero-debt + 0 failed account reads); 120 collateral rows; market price OK 118, NO_POOL 2, failed 0; failed reads 0. The earlier "95 accounts" count was stale; the board reports the count it actually read and never drops an account. Every zero-debt account is listed with `status: zero-debt`, `healthFactor: null` and a plain reason, never as a zero health factor. Every collateral asset with no market pool keeps its row with `marketPriceStatus: NO_POOL`, `gapToTriggerPct: null` and `gapToTriggerStatus: NO_MARKET`, never a silent drop (live: syrupUSDT, 2 rows).

**Reads and sources (all at the pinned head block).** Aave Pool (`getReservesList`, `getReservesCount`, `getReserveAddressById`, `getConfiguration`, `getUserAccountData`, `getUserEMode`, `getEModeCategoryData`, `getEModeCategoryCollateralBitmap`); Aave protocol data provider (`getReserveConfigurationData`, `getUserReserveData`); Aave oracle (`getAssetPrice`, `getSourceOfAsset`); Chainlink AggregatorV3 `latestRoundData` and `decimals` on the oracle source (a source whose `latestRoundData` reverts is named `NOT_AGGREGATOR`, not a transport failure); Uniswap V3 factory (`getPool(asset, quote, fee)`) and pool `liquidity()`, `slot0()`, `token0()`, `token1()`. Exact pool, provider, oracle and factory addresses are constants in `src/dive-board.mjs` and in `scripts/dive-board.mjs`; the pool and data provider match section 2. Quote tokens WETH, USDC and USDT are discovered by symbol from Aave reserves; fee tiers 100, 500, 3000 and 10,000. Reads use Multicall3 in chunks of 300 at one block with a request pause, and the first 429 or limit error prints a host-switch line, backs off and moves to the other host. A failed read is printed as FAILED with the reason, retried on the other host and makes the board exit 1 without overwriting the last clean output.

**Formulas (bigint only; USD at 8 decimals, thresholds in bps, truncation never rounding up).**

- Collateral value base: `valueBase_i = floor(amountRaw_i * oraclePrice8_i / 10^decimals_i)`.
- Effective threshold `L_i`: when the account eMode id is not 0 and reserve index `i` is enabled in that category's `collateralBitmap` read by `getEModeCategoryCollateralBitmap(id)` (bit `i` set), `L_i` is the category's `liquidationThreshold`; otherwise `L_i` is the reserve's own `liquidationThreshold`. Source: Aave V3 `GenericLogic.calculateUserAccountData` condition `params.userEModeCategory != 0 && EModeConfiguration.isReserveEnabledOnBitmap(vars.eModeCollateralBitmap, vars.i)` (aave-v3-origin `GenericLogic.sol` and `EModeConfiguration.sol`, read 2026-12-25 19:22 PST); the per-reserve `eModeCategory` byte is not the test. Live checks: eMode 3 bitmap bits {1,7,28,36} give wstETH and cbETH the category threshold and AAVE its reserve threshold; eMode 34 bitmap bits {30,55,60} gives USDe the category threshold and weETH its reserve threshold. The computed health factor matched `getUserAccountData` health factor for all 84 debt accounts within 1e-6 after this rule.
- Health factor: `healthFactorRaw = floor(sum(valueBase_i * L_i) * 1e18 / (debtBase * 10000))`.
- Trigger price of collateral `j` at health exactly 1.00, other collateral prices and debt flat: `triggerPrice8_j = floor((debtBase * 10000 - sum_{i != j}(valueBase_i * L_i)) * 10^decimals_j / (L_j * amountRaw_j))`. The exact numerator and denominator are stored as `triggerPriceFraction`, the raw 8-decimal integer is `triggerPriceRaw`, and the decimal string is `triggerPriceUsd` (never rounded). If the other collateral alone covers the debt, the row gets `triggerPriceStatus: NO_TRIGGER_PRICE`, trigger 0 and `gapToTriggerPct: null`: that asset falling to zero cannot trigger a liquidation. If account health is already below 1.00, `belowHealthOne` is true and the gap is `0.000000` (gap closed).
- Market mid in USD: from Uniswap V3 `slot0.sqrtPriceX96` with tokens sorted `token0 < token1`. If the asset is token0, raw quote per asset = `sqrtPriceX96^2 / 2^192`; if token1, raw quote per asset = `2^192 / sqrtPriceX96^2`. Multiply by `10^(decimalsAsset - decimalsQuote)` and by the quote token's Aave oracle 8-decimal price, truncating to 8 decimals. The chosen pool is the one with the highest positive in-range `liquidity()` among the discovered pools, and its pool address, fee tier, liquidity, sqrtPriceX96, quote token, block, host and read time are stored as the source.
- Gaps: `gapToTriggerPct = (marketPrice8 - triggerPrice8) / marketPrice8 * 100` (signed; negative means the market mid is already below the trigger); `gapMarketVsFeedPct = (marketPrice8 - oraclePrice8) / oraclePrice8 * 100`. Both are stored as signed 6-decimal strings truncated toward zero, with status fields. A missing market gives `NO_MARKET`; a failed read gives `FAILED`; neither is turned into zero. The Aave oracle source is also read as a Chainlink feed where it is an AggregatorV3 and stored with decimals, round id, updatedAt, source, host, block and read time; `gapMarketVsChainlinkPct` and `gapMarketVsChainlinkStatus` report it separately, never replacing the Aave oracle price.

**Watcher (`npm run watch:dive`).** Runs `scripts/dive-board.mjs` each minute (interval 60 s after the board finishes; `--once`, `--interval-ms`, `--step-pct` and `--max-cycles` for controlled runs) and compares the new board with `state/dive-board/watch-state.json`. Default step is 0.25 percentage points. Mark kinds: `first_fall` when an account's nearest gap to trigger is narrower than the previous cycle and it was not already falling; `gap_step` when the gap shrank by at least the step since that account's last mark; `gap_closed` when the gap reaches 0 or below, or on baseline for an account already below 1.00. Marks are appended as one JSON object per line to `state/dive-board/marks.jsonl` and printed on stdout as one `MARK` line each. No webhook and no phone push is sent here; a later cron or phone step can read the marks file. When the gap widens, the last-mark baseline follows the widening gap and `falling` resets. Three board failures in a row with the same error stop the watcher with a named `DEATH LOOP` message (exit 2) instead of spinning; a state file that is malformed or fails schema validation exits 1 loudly and is not overwritten. Live smoke run at block 26,711,857 (2026-12-25 19:31:07 PST) wrote the baseline state and printed 9 `gap_closed` marks for accounts whose market mid was already below the trigger, with 0 failed reads; the marks were written to `state/dive-board/marks.jsonl` and stdout only, no push sent.

**Checks.** `npm run check:dive` runs `scripts/dive-board-check.mjs` offline (no key, no network, no write): exact trigger and bps math, 6/18-decimal handling, market price ordering and decimal mismatch, eMode bitmap threshold, build-board coverage of debt, zero-debt, failed and no-pool rows, failed oracle staying FAILED/null, watcher marks at the step, real watchlist parse and package/doc wiring. `tests/dive-board.test.ts` holds 21 unit tests for the same rules and the watcher state machine; red then green proofs are rows 336 to 341 of [docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md) and KE-336 to KE-341 of [docs/KNOWN-ERRORS.md](../KNOWN-ERRORS.md). Remaining items need only Chenzo or a live fact outside the sandbox: a phone/cron step to forward marks (webhook/ntfy) needs Chenzo's choice and key; an alert send is not part of this read-only cloud task; live market mid for a collateral with no WETH/USDC/USDT Uniswap V3 pool stays `NO_POOL` until such a pool exists or Chenzo chooses another market source; the board reads a snapshot at one block, so every number is a point-in-time read, not a prediction.
