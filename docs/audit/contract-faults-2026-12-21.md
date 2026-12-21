# Contract fault audit and fixes: contracts/FlashLiquidator.sol (m247, 2026-12-21)

Read-only fault audit of the single contract file `contracts/FlashLiquidator.sol`
(`UniversalLiquidatorBase`, `UniversalCallbacks`, `FlashLiquidator`) across the
eight areas the m247 brief names. Every fault that was clearly safe to fix is
fixed in the source, with a forge test that fails without the fix (red) and
passes with it (green).

**No deploy, no transaction, no key read.** The only network calls were
read-only: `eth_getCode`, `eth_call`, `eth_blockNumber` on chain 1 and Arbitrum
One, and mainnet fork tests with `FORK_RPC_URL`. No live contract was changed.

| Item | Value |
| --- | --- |
| Source under audit | `contracts/FlashLiquidator.sol` at `3e4c32f` (2,067 lines, `fa47547` source) |
| Fixed source | `contracts/FlashLiquidator.sol`, 2,075 lines, 90,691 bytes |
| Toolchain | forge 1.11.0, solc 0.8.26, optimizer 200 runs, cancun, warnings as errors |
| Live read, chain 1 | block 26,681,063, `https://ethereum-rpc.publicnode.com` |
| Live read, Arbitrum One | block 535,460,175, `https://arbitrum-one-rpc.publicnode.com` |
| Fixed code | F1, F2, F3, F4 (all bytecode changes, no constructor or ABI change) |
| Doc / prose fixes | D1 (Euler hook comment, spec row 6, regenerated `docs/REFERENCE.md`), plan names and Step 0a |
| New deploy | Required for F1-F4. Not deployed. Step listed in `docs/UNIVERSAL-DEPLOY-PLAN.md` Step 0a |

## Verdict by area

| # | Area | Fault in the new source? | Fixed | New deploy |
| --- | --- | --- | --- | --- |
| 1 | Access | No. Every setter, rescue and pause path is owner-only; every entry is keeper-only; every callback is bound to the lender in flight. Observations only | none | no |
| 2 | Reentrancy | Yes, F1: repay-allowance revoke after the loan targeted the cleared `_activeProvider`. State ordering elsewhere clean | F1 | yes |
| 3 | Arbitrary calls | No outside caller can make the contract call a target or spend an allowance, once F1 is fixed | F1 | yes |
| 4 | Repayment | No short repayment passes. F1 left an allowance open if a puller took less than owed; F2 zero cover on legacy entry; F4 Solo rounding headroom | F1, F2, F4 | yes |
| 5 | Token handling | No fault. Fee-on-transfer, rebasing, no-return tokens and non-18 decimals are listed below | none | no |
| 6 | Math | F3: `_floor` read the oracle and decimals even when the USD floor was off; F2 zero amount; F4 rounding | F2, F3, F4 | yes |
| 7 | Stuck funds | No fault in the front door: `rescueETH` and `rescueToken` are owner-only and work while paused. Module address has no rescue (limit) | none | no |
| 8 | Old live contracts | Mainnet: F2 present, F1/F3/F4 absent. Arbitrum: unverified source; F4 absent, F1 and F2 unread, F3 not applicable | no change | n/a |

## Faults fixed, with file, line, fix and test

Line numbers give the fixed tree first, then the line in `3e4c32f` (the source
before m247).

### F1 (High, fixed): allowance revoke targeted `address(0)` after the callback cleared `_activeProvider`

| | |
| --- | --- |
| File | `contracts/FlashLiquidator.sol` |
| Functions | `liquidateRoute` and `execute` |
| Was | lines 1647 and 1681: `if (_pulls(r.provider)) _approve(r.debtAsset, _activeProvider, 0);` and `if (_pulls(route.provider)) _approve(route.asset, _activeProvider, 0);` |
| Is | `provider` local at lines 1645 and 1680; revoke at lines 1654 and 1689: `_approve(r.debtAsset, provider, 0)` and `_approve(route.asset, provider, 0)` |
| Fix | `address provider = _providerOf(r.provider, r.providerAddress);` (and for `route`), use it for `_activeProvider` and for the revoke after `_borrow` |
| Tests | `testExecuteUnderPullingProviderLeavesNoAllowance` and `testLiquidateRouteUnderPullingProviderLeavesNoAllowance` |

Why it is a fault. Before the loan, `_activeProvider` is set to the provider so
the callback can check `msg.sender`. Every callback then calls
`_clearActiveProvider()` (for example lines 1014, 1032, 1043, 1060, 1072, 1086,
1109, 1125, 1145, 1161, 1188), which sets `_activeProvider = address(0)` before
settlement. Settlement approves `owed = borrowed + fee` to the right provider
(lines 1278 and 1318). When `_borrow` returns, the revoke read
`_activeProvider`, which is now zero. The call became
`token.approve(address(0), 0)`: the real allowance stayed at `owed - pulled`.
A puller that takes only part of the allowance (or none) keeps an open
allowance to the contract's token balance after the trade. Any tokens later
sent to the contract (a rescue top-up, a residual balance) could be pulled by
that provider. On a token that rejects approvals to the zero address, the
revoke call itself would also revert. The old `RouteExecutor` at `d50f872` line
967 did this correctly with `_providerOf(route)`; the universal rewrite
regressed it. Existing tests passed because every mock puller pulled the full
allowance, which leaves nothing for the revoke to clear.

Smallest safe fix: compute the provider address once and use it for the revoke.

Needs a new deploy: **yes**. ABI and constructor are unchanged.

### F2 (Low, fixed): legacy `liquidate` accepted `debtToCover == 0`

| | |
| --- | --- |
| File | `contracts/FlashLiquidator.sol` |
| Function | `liquidate` (line 1596) |
| Was | lines 1593-1601: no zero check before the Balancer loan |
| Is | line 1600: `if (p.debtToCover == 0) revert BadRoute();` |
| Fix | Same guard `liquidateRoute` (line 1630) and `execute` (line 1666) already had |
| Test | `testLegacyLiquidateZeroDebtRefused` |

Why it is a fault. With a zero cover the contract still approves zero, calls
Aave `liquidationCall(..., 0, false)` and relies on Aave to refuse or return
nothing. A real Pool either reverts or seizes nothing, and the contract's own
`NothingSeized` guard (line 1343) would catch a zero seizure. The missing guard
is still a gap in the contract's own input checks: a mock pool in the test
seizes collateral for a zero cover, and on the unfixed code the call succeeded
and paid 10.5 mock debt to the owner as "profit" from nothing. The other two
entry points already refuse zero with `BadRoute`; the legacy entry now matches
them, and it costs one comparison.

Needs a new deploy: **yes**.

### F3 (Low, fixed): `_floor` read the oracle and decimals when the USD floor was off

| | |
| --- | --- |
| File | `contracts/FlashLiquidator.sol` |
| Function | `_floor` (line 711), called by `_settleRoutePlan` (line 1265) |
| Was | lines 710-718: `oracle.getAssetPrice(asset)` and `_decimals(asset)` ran first, then `fromBps` and `fromUsd` |
| Is | lines 711-720: `fromBps` is computed first (line 712); `if (minProfitUsd == 0) return fromBps;` (line 713); oracle and decimals are read only when `minProfitUsd > 0` (lines 714-717) |
| Fix | Return the bps floor without the oracle/decimals read when the USD floor is zero |
| Test | `testRouteFloorWithoutUsdDoesNotReadTheOracle` |

Why it is a fault. `fromBps` uses only `minProfitBps` and `borrowed`. The
oracle price and the token decimals are needed only to convert `minProfitUsd`
into the asset. With `minProfitUsd == 0` (the route field's default and the
only value the keeper sends) a zero oracle price reverted `BadPrice`, and a
token without a readable `decimals()` reverted `BadDecimals`, even though
neither value was used. That is a needless refusal of a route that meets the
bps floor. The USD floor keeps its oracle and decimals reads and still reverts
`BadPrice`/`BadDecimals` when `minProfitUsd > 0`.

Needs a new deploy: **yes**. The bps floor is asset-denominated and does not
need a price, so no price check is lost.

### F4 (Medium-low, fixed; latent, not proven on live Solo): Solo loan had no par-rounding headroom

| | |
| --- | --- |
| File | `contracts/FlashLiquidator.sol` |
| Functions | `callFunction` (line 1084), `_soloFlashLoan` (line 1430), `borrow` dispatch `PROVIDER_SOLO` (line 953) |
| Was | line 1089: `_close(q, q.amount, 0);`; line 1438: Deposit action `amount` |
| Is | line 1092: `_close(q, q.amount, 2);`; line 1441: Deposit action `amount + 2` |
| Fix | Deposit `amount + 2` wei and settle with `fee = 2` so the contract approves and Solo pulls `amount + 2` |
| Test | `testSoloRepaymentCarriesTheRoundingHeadroom` |

Why it is a fault. A Solo flash loan is one `operate` with Withdraw (1), Call
(8), Deposit (0). Solo tracks balances in par, with a supply index near 1e18.
A Withdraw of `amount` wei burns par rounded up; a Deposit of the same wei
mints par rounded down. With an index that does not divide evenly, the account
ends a tiny amount undercollateralized and Solo's
`OperationImpl._verifyFinalState` reverts with "Undercollateralized account".
Solo flash-loan examples deposit and approve `amount + 1` or `amount + 2` for
this reason. The unfixed contract deposited exactly `amount`. The fix carries
2 wei: pending trade profit is lower by 2 wei, and the `fee` in the
`Liquidated`/`RouteExecuted` event for a Solo loan is 2 wei.

Limit of the proof: all mainnet Solo markets are marked not lendable
(`testForkSoloMarginIsMarkedNotLendable`), so this cannot be shown against
live Solo today. The red/green test uses `MockSolo`, which models the par
rounding (index 1e18 + 1e9, Withdraw par rounds up, Deposit par rounds down,
pulls the Deposit with `transferFrom`, reverts "Undercollateralized account"
when par goes negative). It proves the contract against that model, not against
live Solo. No Solo route was run by the keeper.

Needs a new deploy: **yes**.

### D1 (doc and comment, fixed): Euler hook prose contradicted the code

The contract accepts a hooked Euler vault and a vault whose hook getter cannot
be read; the guards do not check the hook, and two tests prove it:
`testHookedEulerVaultWithNoFeeIsAccepted` and
`testEulerVaultWithUnreadableHookIsAccepted` in
`contracts/test/RouteExecutorProviders.t.sol`. Three stale texts said the
opposite:

| Where | Was | Is |
| --- | --- | --- |
| `contracts/FlashLiquidator.sol` lines 216-222 (was 213-221) | "a vault with a hook set is refused before anything is borrowed" | "the vault enforces its own repayment, so a fee it charges is refused there, not here. A hooked vault is accepted when it can be read." |
| `spec/keeper.spec.json` line 4194, provider 6 `fee` | refused with `HookConfigured` and `HookUnreadable` (errors that do not exist in the ABI) | accepted when hooked or when the hook cannot be read |
| `docs/REFERENCE.md` line 1215 (generated) | same stale text | regenerated by `npm run docs:gen` |

This is a prose fix only. No error, no guard and no ABI entry changed.
`docs/PROVIDER-AUDIT.md` and `docs/LIQUIDATION.md` (EUL-04, EUL-05) already
said accepted.

### Observations with no code change

| Observation | Where | Why no change |
| --- | --- | --- |
| `setOperator` accepts `operator_ == owner`, while the constructor refuses `BadRoles` | `setOperator` lines 1699-1708; constructor line 623 | Owner-only call, and the owner already has every keeper right. Calls to the contract from the owner address still pass `onlyKeeper`. Not a fault |
| `setAllowedPool` and `setAllowedV4Pool` emit no event | lines 1758-1768 | Owner-only; readback is in the deploy plan. Not a fault |
| `rescueToken` allows `amount == 0` and emits `Rescued` before the transfer | lines 1786-1792 | Owner-only; a zero transfer moves nothing. `rescueETH` refuses zero and over-balance with `NothingToRescue` (lines 1794-1803) |
| Module `UniversalCallbacks` has no rescue function and no `receive` | contract at line 849 | It holds no funds in normal flow, and `borrow` refuses a direct call (`address(this) == _self`, line 932). Do not send funds to the module address |

## 1. Access

Every state-changing function in the file, with its guard (fixed tree lines):

| Function | Guard | Line |
| --- | --- | --- |
| `configureUniversal` | `msg.sender != owner` → `NotOwner`; one-time (`AlreadyConfigured`) | 1547-1548, 1549-1551 |
| `setProviderEnabled` | owner-only; id range 1..18 | 1586-1587 |
| `setOperator` | owner-only | 1699-1700 |
| `setPaused` | owner-only | 1710-1711 |
| `setMinProfitBps` | owner-only; at most 10,000 | 1717-1718 |
| `setPathAllowed` | owner-only | 1725-1726 |
| `setSwapTarget` | owner-only; zero address refused | 1734-1735 |
| `setMaxLoan` | owner-only; zero address and code-less asset refused | 1742-1743 |
| `setMaxGasPrice` | owner-only | 1751-1752 |
| `setAllowedPool` | owner-only; zero address refused | 1758-1759 |
| `setAllowedV4Pool` | owner-only | 1765-1766 |
| `setV2Fee` | owner-only; 1 to 1000 bps; code required | 1778-1779 |
| `rescueToken` | owner-only, `nonReentrant`, works while paused | 1786-1787 |
| `rescueETH` | owner-only, `nonReentrant`, works while paused | 1794-1795 |
| `liquidate`, `liquidateRoute`, `execute` | `onlyKeeper` (owner or operator, line 639) and `nonReentrant` | 1596, 1626, 1662 |
| `emitLiquidated`, `emitRouteExecuted` | only this contract (`msg.sender != address(this)` → `NotSelf`) | 1804, 1818 |
| `borrow` (module) | only by delegatecall from the front door (`address(this) == _self` → `NotSelf`) | 929-932, called from `_borrow` 2067 |
| `executeOperation` (Aave simple, provider 1) | `msg.sender == pool`, `initiator == this`, hash bound | 1009-1013 |
| `receiveFlashLoan` (Balancer V2, provider 2) | `msg.sender == vault`, hash bound | 1025-1032 |
| `onMorphoFlashLoan` (provider 3) | `msg.sender == morpho`, hash bound | 1041-1043 |
| V3 flash callbacks (providers 4, 16) | `msg.sender == _activeProvider`, provider id and hash bound | 1050-1068 |
| `onBalancerV3FlashLoan` (provider 13) | `msg.sender == _activeProvider`, provider id and hash bound | 1070-1076 |
| `callFunction` (Solo, provider 10) | `msg.sender == _activeProvider`, sender and account owner are this contract, hash bound | 1084-1090 |
| DODO callbacks (provider 17) | `msg.sender == _activeProvider`, sender, provider id and amount bound | 1095-1118 |
| `onFlashLoan` (providers 5, 9, 11) | `msg.sender == _activeProvider`, token and amount bound; hash bound | 1120-1140 |
| `onFlashLoan(bytes)` (Euler, provider 6) | `msg.sender == _activeProvider`, provider id and hash bound | 1143-1148 |
| `executeOperation` batch (providers 7, 12, 18) | `msg.sender == _activeProvider`, assets, amounts and initiator bound | 1153-1174 |
| V2 callbacks (providers 8, 15) | `msg.sender == _activeProvider`, sender and amount bound | 1176-1195 |
| `unlockCallback` (provider 14 and V4 legs) | `msg.sender == poolManager`; bound by `_pendingFlash` (loan) or `_pendingUnlock` (leg) hash | 1197-1220 |

Pause switch: `setPaused` is owner-only (1710). Every entry checks `paused`
first (1597, 1627, 1663), `_open` checks it again inside the callback (878),
and `unlockCallback` checks it (1199). Pausing blocks all three entries and
leaves the owner's rescue functions usable: `rescueToken` and `rescueETH` have
no pause check, proven by `testRescueTokenWorksWhilePaused` and
`testRescueCoversEthAndTokensForOwnerWhilePaused`.

Verdict: no access fault.

## 2. Reentrancy

The three entries carry `nonReentrant` (line 643), a transient-storage lock
(EIP-1153, `_enter`/`_exit` lines 650-665). A nested entry reverts
`Reentrancy` (`testReentrantExecuteIsRefusedAndProfitIsPaidOnce`,
`testReentrancyLockedDuringCallback`).

A second layer binds every callback to the call in flight: `pending` holds
`keccak256(data)` and is cleared in `_open` (lines 872-880); `_activeProvider`
is cleared in each callback; and after the loan returns, each entry requires
both to be zero (`NotPending`, lines 1655-1656, 1690-1691, 1622-1623). A
callback replayed after the route is refused
(`testReplayedCallbackAfterTheRouteIsRefused`).

External calls that move tokens or ETH, and the state order around them:

| Call | Line | State / measurement order | Verdict |
| --- | --- | --- | --- |
| `pool.liquidationCall` | 1340 | Approve exact `debtToCover` (1337); record debt and collateral balances (1338-1339); call; measure `covered` and `seized` as balance deltas (1341-1342); require `seized > 0` (`NothingSeized`, 1343); revoke pool allowance (1344). Aave's return values are not trusted; only the measured deltas count | clean |
| `IERC20.balanceOf` / `_transfer` in settlement | 1272, 1278-1283, 1312-1323 | Final balance is measured before any repayment; `available >= owed` and the floor are checked first; repayment to the provider is approved or transferred, then profit to the owner last | clean |
| Balancer V2 loan and callback | 1620, 1025 | `pending`, kind and `_activeProvider` are set before the call; callback clears them before settlement; the Vault's reported amount and fee array are checked against the plan | clean |
| Other loans via `_borrow` / module `borrow` | 1652, 1687, 2067, 929 | Same binding for all 18 lenders; `_pendingFlash` and `_pendingUnlock` bind V4 loans and V4 legs | clean |
| Router `multicall` (packed path) | 1361 | Allowlist checks (1354-1355) before approval; exact approval (1357); one result required (1362); revoke (1370); `amountOutMinimum` passed to the router and the final balance measured at 1305 and 1311 | clean |
| Router `multicall` (V3 leg) | 1417 | `swapTargetAllowed[router]` check (1407); exact approval (1408); one result required (1418); revoke (1421); per-leg balance delta measured before and after (1391, 1400-1402) and `afterBalance > before` required | clean |
| V4 `unlockCallback` swap | 1213-1255 | Bound by `_pendingUnlock`; input settled by transfer + `settle` (1424-1430); delta sign checked (`inDelta >= 0 || outDelta <= 0` reverts, 1247); partial-fill remainder returned to this contract (1252); output taken to this contract (1254) | clean |
| Post-loan allowance revoke | 1654, 1689 | Was **F1**: the revoke used the cleared `_activeProvider` and targeted `address(0)`. Now uses the provider local (fixed) | F1 fixed |
| `rescueToken` / `rescueETH` | 1791, 1799 | `nonReentrant`, owner-only; no state changed before the transfer except the event; `rescueToken` uses `_transfer`, `rescueETH` uses `call` with a success check | clean |

Verdict: F1 was the only reentrancy-adjacent fault (a post-callback external
call with the wrong state read). No other fault.

## 3. Arbitrary calls and allowance spending

- Only the owner or the operator can start a loan (`onlyKeeper`, line 638).
  An outside caller cannot call `liquidate`, `liquidateRoute` or `execute`;
  proven by `testStrangerCannotLiquidate` and `testOperatorCannotAdmin`.
- An outside caller cannot drive a callback: each callback checks the caller
  against the fixed lender address or `_activeProvider`, and the one-shot
  `pending` hash is a hash of the keeper's own calldata
  (`testDirectCallbacksRefused`, `testEveryCallbackRefusesAStranger`,
  `testReplayedCallbackAfterTheRouteIsRefused`).
- Targets cannot be chosen freely. The pool, vault, router and oracle are
  constructor immutables. Morpho and the V4 PoolManager come from the one-time
  owner `configureUniversal`. Swap targets and routers need
  `swapTargetAllowed[target]` (1407, 1355) and an owner-set target list; V3
  legs need the pool returned by `v3Factory.getPool` and `allowedPool[pool]`
  (`_validateLeg`, lines 1988-1997); V4 legs need `allowedV4Pool[keyHash]`
  (line 2004), refuse hooks and a zero price limit (lines 1998-2007); V2 pairs, V3 pools and DODO
  pools are checked against the asset's token pair; V2 fees must be owner-set
  (`setV2Fee`).
- Lender addresses: ids 1, 2, 3, 12 and 14 are tied to the constructor/config
  addresses (`_checkProviderAddress`, 2050-2062 → `_providerOf`, 722);
  variable ids need code at the supplied address; V3/V2 pools must contain the
  asset; DODO pools must hold the asset as base or quote; Spark must answer
  `getReserveData` with an aToken; DssFlash has `maxFlashLoan` read.
- `borrow` on the module is refused on a direct call (`address(this) == _self`
  at 932, `NotSelf`). The front door reaches it only through the private
  `_borrow` (2067) after input validation.
- Allowances: the pool gets exactly `debtToCover` for the liquidation call and
  is zeroed at 1344; the router gets exactly each leg's input and is zeroed at
  1421 (and 1370 on the packed path); a puller lender gets exactly
  `borrowed + fee` and is zeroed after the loan at 1654/1689. After the F1
  fix, no allowance outlives the call, and no allowance is ever given to an
  address other than the fixed pool, the fixed router or the validated lender.
  Tests: `testMorphoIsRepaidByAnAllowanceThatIsRevoked`,
  `testAaveFlashIsPulledForAmountPlusPremium`,
  `testCometIsRepaidByTheERC3156PullAndReturnsTheHash`,
  `testLiquidateRouteBalancerLoanV3LegPaysOwner` (checks both allowances are
  zero), and the two F1 tests.

Verdict: no arbitrary-call or allowance-spending fault after F1 is fixed.

## 4. Repayment and short repayment

Repayment by lender style (`_pulls`, line 732):

| Style | Provider ids | What the contract does | What stops a short repayment |
| --- | --- | --- | --- |
| Pull with `transferFrom` after the callback | 1 Aave, 12 Aave batch, 7 Spark, 5 Compound, 9 Equalizer, 11 DssFlash, 3 Morpho, 10 Solo | Settlement approves exactly `owed = borrowed + fee` to `_providerOf(...)` (1278, 1318). The lender pulls it itself after the callback returns | The lender's own `transferFrom` reverts if allowance or balance is short. The contract also checks `available >= owed` before approving (1273, 1312) |
| Transfer inside the callback | 2 Balancer V2, 13 Balancer V3, 6 Euler, 4/16 V3, 15 Pancake V2, 8 Uniswap V2, 17 DODO, 18 Fluid, 14 Uniswap V4 | Settlement transfers exactly `owed` to `_providerOf(...)` (1280, 1320); V4 also checks `settle() >= q.amount` (1214); Balancer V3 checks `settle >= q.amount` (1078) | `available < owed` reverts `RepayShortfall` (1312) or `NotProfitable` (1273) before any transfer. A Vault or pool that checks its own balance sees the exact amount |
| Legacy entry | `liquidate` uses Balancer V2 | `receiveFlashLoan` requires one token, one amount equal to `q.amount`, one fee (1025-1038); settlement uses the bps floor on the debt Aave actually covered (`_profitFloor`, 703) | Same checks; `available < owed` reverts `RepayShortfall` |

- The loan parameters are bound by `pending = keccak256(data)` and the provider
  id (`_open`, 872-890). A provider that returns without calling back leaves
  `pending != 0` and `_activeProvider != 0`, and the entry reverts
  `NotPending` (lines 1622-1623, 1655-1656, 1690-1691;
  `testProviderReturningWithoutCallbackIsRefused`).
- Aave close factor: `_settleLiquidationPlan` counts the part of the loan Aave
  did not pull as `unspent = borrowed - covered` (1304) and adds it to
  `available` (1311), so a partial cover still repays the full loan
  (`testCloseFactorPartialCoverStillRepays`).
- Fee: the fee is the lender's own reported fee (Aave premium, V3 fee, Balancer
  fee, Comet fee, V2 bps from the owner setter), never a caller field.
- Short repayment: cannot pass. The contract checks `available` against `owed`
  and the floor before approving or transferring, and a puller's own pull
  reverts if the approval or balance is short. F1 (open remainder allowance),
  F2 (zero cover on the legacy entry) and F4 (Solo rounding) were the
  repayment-related faults; all three are fixed.

Verdict: no short-repayment path remains.

## 5. Token handling

| Case | Evidence | Verdict |
| --- | --- | --- |
| Fee-on-transfer | Every amount is measured as a balance delta: liquidation `covered` and `seized` (1341-1342), leg outputs (`afterBalance - before`, 1400-1402), final `available` (1272, 1310). A transfer fee reduces what is measured, so the floor or repayment check reverts if the route is short. Approvals are exact | No fault. A fee-on-transfer asset is not a valid route asset for the listed lenders anyway; the contract will not treat a short amount as paid |
| Rebasing | Balance-delta measurement absorbs a rebase that happens during the call as a change in `returned` / `available`. A negative rebase could make a route fail its floor; a positive one adds to `available` and is paid to the owner. No rebasing token is in the plan's asset set (WETH, USDC, cbETH, wstETH, weETH, cbBTC, EURC, AAVE, tBTC) | Accepted limit, not a fault |
| No-return tokens (USDT-style) | `_approve` (688) and `_transfer` (694) accept an empty return or `abi.decode(data, (bool)) == true`; `false` or a revert gives `ApproveFailed` / `TransferFailed`. Return data shorter than 32 bytes reverts in `abi.decode` (no silent success) | No fault |
| Non-18 decimals | Amounts are in token units. The only decimal use is `_floor` (`10 ** decimals`, line 717), and `_decimals` (680) accepts 0..36 decimals via `staticcall` and rejects a missing or over-36 answer with `BadDecimals`. USDC (6) and WETH (18) are both in config and tests. After F3 the read happens only when `minProfitUsd > 0` | No fault |
| Tokens with unusual `approve` (must be zero first) | `_approve(..., 0)` after every use (1344, 1370, 1421, 1654, 1689) and no approval over a non-zero existing value to the same spender within one call | No fault |

## 6. Math

- Solidity 0.8.26 checked arithmetic: overflow and underflow revert (panic),
  they do not wrap. `_decimals` caps decimals at 36, so `10 ** decimals` fits.
- Multiply before divide everywhere: `_profitFloor` (703) is
  `(covered * bps) / 10_000`; `_floor` (712, 717) is
  `(borrowed * minProfitBps) / 10_000` and `(minProfitUsd * (10 ** decimals)) / price`.
  Floors round down, in favour of passing a route only when the floor is
  genuinely met (a lower floor requirement than an exact fractional amount).
- Casts: V4 deltas are masked with `& type(uint128).max` only after the sign
  checks at 1247; `_toUint256` and `_negateAmount` reject out-of-range values.
- Zero amounts: `liquidate` now reverts `BadRoute` at line 1600 (F2);
  `liquidateRoute` at 1630; `execute` at 1666. `_profitFloor` returns 0 when
  `covered == 0` (line 705). `_swapPackedPath` returns on `amountIn == 0`
  (1350), but a liquidation cannot reach it with zero seized because of
  `NothingSeized` (1343).
- Zero switch values: `setMaxLoan(asset, 0)` means unset (`CapUnset`);
  `setMaxGasPrice(0)` disables every entry (`GasCapUnset`); `setMinProfitBps(0)`
  disables the bps floor (documented; the m122 owner target is 1 bps);
  `rescueETH` refuses zero (1797).
- F3 removed an unneeded oracle read in `_floor`; F4 added the 2 wei Solo
  headroom.

Verdict: F2, F3 and F4 fixed; no other math fault.

## 7. Stuck funds

| Fund | Can it get stuck? | Recovery |
| --- | --- | --- |
| ETH | The front door has no payable function and no `receive`/`fallback`, so ETH arrives only by force (selfdestruct or a block reward to the address) | `rescueETH(address to, uint256 amount)` at 1794: owner-only, `nonReentrant`, works while paused, refuses zero or more than the balance (`NothingToRescue`), reverts `EthTransferFailed` on a failed send. Proven by `testRescueCoversEthAndTokensForOwnerWhilePaused` |
| Tokens | Tokens can sit in the contract after a puller under-pulls its allowance (its unpaid share), after a V4 partial fill (remainder returned to the contract, counted in `available` and paid to the owner), or by direct transfer | `rescueToken(address token, address to, uint256 amount)` at 1786: owner-only, `nonReentrant`, works while paused. A normal route leaves the contract at zero (`testLiquidateRouteBalancerLoanV3LegPaysOwner`: "nothing left in the contract") |
| Dust sent before a call | Excluded from `returned` (legs are measured by their own balance delta), so dust cannot make a losing route pass its floor. In a profitable route the final balance counts in `available` and any excess over `owed` goes to the owner with the profit; otherwise the owner rescues it | As above |
| Tokens or ETH sent to the callback module `UniversalCallbacks` | Stuck: the module has no rescue function and no `receive`. It holds nothing in normal flow and refuses direct calls to `borrow` (932) | Limit. Do not send funds to the module address |
| Funds after the owner key is lost | Stuck: `owner` is immutable and is the only admin and only profit payee (468, constructor 628) | By design; owner is the cold wallet |

Verdict: no stuck-funds fault in the front door.

## 8. The old live contracts

Read-only evidence, 2026-12-21:

| Contract | Chain and block | Code size | keccak256 of runtime | owner() | paused() | Source |
| --- | --- | --- | --- | --- | --- | --- |
| `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | chain 1, block 26,681,063 | 7,678 B | `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | false | Verified source in `docs/verification/flash-liquidator.standard-input.json` (lines: contract 93, owner 222, `liquidate` 233, `rescueToken` 300, pool allowance revoke 343, `_profitFloor` 392, router allowance revoke 435) |
| `0x31837899Aa8e17a5EF802A17e86149216545D076` | Arbitrum One, block 535,460,175 | 13,436 B | `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | false | **Unverified source.** No matching source in this repo's history; selector scan read-only from `eth_getCode` |

### Which faults exist in the old live ones

| Fault | New source | Old live mainnet `0xeD36…C0Fa` | Old live Arbitrum `0x3183…D076` |
| --- | --- | --- | --- |
| F1 allowance revoke to `address(0)` | Present at `3e4c32f`, fixed in 1654/1689 | **Not present.** The contract has no `execute`/`liquidateRoute` and no puller lender; the only lender is Balancer V2, repaid by transfer. Its two approvals are revoked explicitly: debt to the pool at source line 343, collateral to the router at 435 | **Unproven.** The live code has puller callbacks `executeOperation(address,uint256,uint256,address,bytes)` (0x1b11d0ff, Aave simple) and `onMorphoFlashLoan(uint256,bytes)` (0x31f57072), so the same allowance-after-loan risk class exists. Whether it revokes after the loan cannot be read from bytecode without source. Treat as unproven, not clean |
| F2 zero-cover guard missing | Present, fixed in `liquidate` at 1600 | **Present.** `liquidate` at source line 233 has no zero check; the same gap as the new source had. On real Aave a zero cover reverts or seizes nothing and `NothingSeized` would revert | **Unread.** The two entry selectors (0x60d1adee big tuple, 0x84382a29 `(uint256,address,uint256,uint256,bytes)`) are not in this repo's ABI, so the zero path cannot be checked without source |
| F3 `_floor` oracle read when USD floor off | Present, fixed at 711-720 | **Not present.** The contract has no `_floor`; its floor is `_profitFloor(covered)` at source line 392, a bps share of the covered debt. The oracle is not read in settlement | **Not applicable.** Four constructor addresses (Aave pool, Balancer vault, Morpho, V4 PoolManager; getters `POOL()`, `VAULT()`, `MORPHO()`, `V4()`), no oracle floor |
| F4 Solo par-rounding headroom | Present, fixed at 1092/1441 | **Not present.** No Solo code in the 470-line source | **Not present.** No `callFunction(address,(address,uint256),bytes)` selector in the live bytecode: Solo is not supported |

Other live-contract facts found in the same read-only scan (not the four
faults, listed so nothing is silent):

- Old mainnet `0xeD36…`: single entry `liquidate` (Balancer V2 only), no
  reentrancy lock, no `maxLoan` cap, no gas-price cap, no route allow-lists,
  no `rescueETH` (forced ETH is stuck), owner-only `rescueToken` at source line
  300, no ownership transfer. `liquidate` is callable by the owner or the
  operator of the live contract (the source is in the standard-input file).
- Old Arbitrum `0x3183…`: selectors present include Ownable2Step (`owner`,
  `pendingOwner`, `transferOwnership`, `acceptOwnership`, `renounceOwnership`),
  `pause`/`unpause`/`paused`, `operators(address)` and
  `setOperator(address,bool)`, `setMaxLoan(address,uint256)`/`maxLoan(address)`,
  `setRouter(address,bool)`/`allowedRouters(address)`,
  `allowedFactories(address)`, `setCurvePool(address,bool)`/
  `allowedCurvePools(address)`, `v2FeeBps(address)`, `withdraw(address,uint256)`,
  `receiveFlashLoan(address[],uint256[],uint256[],bytes)`,
  `unlockCallback(bytes)`, and swap callbacks for Uniswap V3, Pancake V3,
  Algebra, Solidly V3 and Ramses V2. Selectors absent: `callFunction` (no Solo),
  `onFlashLoan` (no ERC-3156), `rescueToken`, `rescueETH`, `setMaxGasPrice`,
  `maxGasPrice`, `setPathAllowed`, `setSwapTarget`, `setAllowedPool`,
  `setProviderEnabled`. It is a broader, different contract from the
  `RouteExecutor` in this repo at `d50f872` (which had `setOperator(address)`
  and no Curve/Algebra/Solidly/Ramses callbacks). No `rescueETH` selector: if
  `withdraw(address,uint256)` does not handle ETH, forced ETH is stuck
  (unread). No gas-price cap selector.

## Red then green proof

Five new forge tests, added before the source fixes and run against the
unfixed source (`3e4c32f`):

| Test | File | Red on the unfixed source |
| --- | --- | --- |
| `testUnderPullingProviderLeavesNoAllowanceAfterExecute` | `contracts/test/RouteExecutorProviders.t.sol` | FAIL: the allowance outlived the route (50 ether left approved) |
| `testSoloRepaymentCarriesTheRoundingHeadroom` | `contracts/test/RouteExecutorProviders.t.sol` | FAIL: Undercollateralized account (Solo par model reverted) |
| `testLiquidateRouteUnderPullingProviderLeavesNoAllowance` | `contracts/test/UniversalLiquidation.t.sol` | FAIL: allowance outlived the route (5e18 left approved of the 10e18 loan) |
| `testLegacyLiquidateZeroDebtRefused` | `contracts/test/UniversalLiquidation.t.sol` | FAIL: call was accepted (the mock pool seized 10.5e18 for a zero cover and the owner was paid 10.5e18) |
| `testRouteFloorWithoutUsdDoesNotReadTheOracle` | `contracts/test/UniversalLiquidation.t.sol` | FAIL: BadPrice() |

Red output, verbatim lines from the forge run on the unfixed source:
`[FAIL: call was accepted] testLegacyLiquidateZeroDebtRefused()`,
`[FAIL: allowance outlived the route] testLiquidateRouteUnderPullingProviderLeavesNoAllowance()`,
`[FAIL: BadPrice()] testRouteFloorWithoutUsdDoesNotReadTheOracle()`,
`[FAIL: Undercollateralized account] testSoloRepaymentCarriesTheRoundingHeadroom()`,
`[FAIL: the allowance outlived the route] testUnderPullingProviderLeavesNoAllowanceAfterExecute()`;
suite result 0 passed, 5 failed.

After the four fixes, the same five tests: 5 passed, 0 failed:

- `RouteExecutorProvidersTest`: `testSoloRepaymentCarriesTheRoundingHeadroom`,
  `testUnderPullingProviderLeavesNoAllowanceAfterExecute` passed.
- `UniversalLiquidationTest`: `testLegacyLiquidateZeroDebtRefused`,
  `testLiquidateRouteUnderPullingProviderLeavesNoAllowance`,
  `testRouteFloorWithoutUsdDoesNotReadTheOracle` passed.

The new mocks are `MockUnderPuller` and `MockSolo` in
`contracts/test/RouteExecutorProviders.t.sol`, and `ULTComet` in
`contracts/test/UniversalLiquidation.t.sol`. The existing suites, the product
and audit forge suites, and `npm run verify` are recorded in the commit
message and the handoff log for this item.

## Checks run on the fixed tree

| Check | Result |
| --- | --- |
| `npm run compile:contract` | exit 0; creation code 45,042 B, `UniversalCallbacks` 24,314 B; only the known transient-storage warning at line 657 |
| `forge build --sizes` | exit 0; `FlashLiquidator` 19,763 B runtime / 45,042 B initcode; `UniversalCallbacks` 23,533 B runtime / 24,314 B initcode |
| `npm run test:contract` (inside verify): forge product suite | 112 passed, 0 failed, 31 skipped (15 suites, 143 total); `UniversalLiquidationTest` 38 passed, `RouteExecutorProvidersTest` 30 passed, `FlashLiquidatorTest` 35 passed |
| `FOUNDRY_TEST=tests-audit forge test` (inside verify) | 130 passed, 0 failed, 31 skipped (16 suites, 161 total) |
| `npm test` (inside verify) | 2103 tests, 2103 pass, 0 fail, 0 cancelled, 0 skipped |
| `npm run verify` | exit 0 (first attempt stopped at `check:contracts` on the untracked `.audit-scratch/` source copies; removed, second run exit 0) |
| `FORK_RPC_URL=https://ethereum-rpc.publicnode.com forge test --fork-url ... --match-path contracts/test/UniversalLiquidation.fork.t.sol` | 1 passed, 0 failed (real Balancer V2 loan, real SwapRouter02 V3 swap, profit to owner, allowances zero) |
| `FORK_RPC_URL=https://ethereum-rpc.publicnode.com forge test --match-contract LenderConformanceMainnetForkTest` | 19 passed, 0 failed, 0 skipped |

## New deploy step and what Chenzo must do

All four code fixes change the bytecode of `contracts/FlashLiquidator.sol` and
of the constructor-deployed `UniversalCallbacks`. No constructor argument, no
ABI entry and no error changed. **None of it is deployed.** The live mainnet
`0xeD36…C0Fa` and the live Arbitrum `0x3183…D076` still run their old code.

Sizes after the fixes (`forge build --sizes` and `npm run compile:contract`,
solc 0.8.26, optimizer 200):

| Contract | Was | Now |
| --- | --- | --- |
| `FlashLiquidator` runtime | 19,747 B (margin 4,829 B) | 19,763 B (margin 4,813 B) |
| `FlashLiquidator` creation code | 45,009 B | 45,042 B |
| Initcode with 7 constructor arguments | 45,233 B | 45,266 B |
| `UniversalCallbacks` runtime | 23,516 B (margin 1,060 B) | 23,533 B (margin 1,043 B) |

The new deploy plan step is **Step 0a** in `docs/UNIVERSAL-DEPLOY-PLAN.md`, in
the deploy section. It lists F1-F4, the new sizes and the rebuild command
(`npm run compile:contract`). The plan's constructor table and the seven
constructor arguments are unchanged. `spec/keeper.spec.json` numbers
`universalCodeBytes` (19,763) and `callbackModuleCodeBytes` (23,533) and
`docs/REFERENCE.md` were regenerated. `tests/deploy-universal.test.ts` now
expects the 45,042-byte creation code.

What Chenzo must do:

1. Decide to deploy the universal contract on a chain (Ethereum mainnet, Base,
   or Arbitrum One). F1-F4 need a new deploy; there is no other way to put
   them on chain. No script run here sends anything.
2. Run `npm run compile:contract`, then read the offline plan with
   `npm run deploy:universal -- --chain ethereum` (or `base`; Arbitrum refuses
   until the Morpho `0x6c24…8F5e` and V4 PoolManager `0x360E…FB32` candidates
   are confirmed on chain and `--accept-candidates` is passed on purpose).
3. Send the deploy from the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`
   through the normal gate, with the new initcode (45,266 B). The owner is
   immutable and is the cold owner from the constructor; the deployer owns
   nothing.
4. Run the owner setup calls in `docs/UNIVERSAL-DEPLOY-PLAN.md` Step 1 in
   order (rows 1 to 8, including row 1a `setProviderEnabled` only if a provider
   must be switched later), then `setMinProfitBps(1)` as the owner target from
   m122, after the plan's readbacks.
5. Verify the source on the explorer with solc 0.8.26, optimizer 200, the
   fixed `contracts/FlashLiquidator.sol`, and the ABI-encoded constructor
   arguments; compare the runtime keccak256 with the artifact before recording
   the address. `docs/UNIVERSAL-CONTRACT.md` and `src/chains.ts` still name the
   old live mainnet address; update them per plan Step 3.
6. Do nothing to the old live contracts: no key, no transaction, no call was
   made from here. The old mainnet contract carries F2 and lacks the lender
   caps, the gas cap and ETH rescue; the old Arbitrum contract is unverified
   and its F1/F2 state cannot be read. Migration to the new deploy closes both.

## Limits: what this audit did not prove

- No transaction was simulated against the live chain and no setter was
  called. Access control is proven from the source guard on each function and
  from unit tests, not from live calls.
- F4 is proven against `MockSolo`, a model of Solo's par rounding, not against
  live Solo Margin: every mainnet Solo market is marked not lendable
  (`testForkSoloMarginIsMarkedNotLendable`). On a chain with an active Solo
  market the +2 wei change is the standard headroom but was not observed in a
  real Solo `operate`.
- The old Arbitrum contract `0x3183…D076` has no source in this repo and is
  unverified on the explorer. Only its selectors and two getters were read.
  Its F1/F2 state is unproven; its other entry functions are unknown.
- Aave V3.8 flash-loan callback composition (a liquidation call inside
  `flashLoanSimple`, provider 1) is taken from Aave's own documentation and
  covered by unit tests with `ULTPool`; the mainnet fork tests cover the
  Balancer V2 loan path (`testForkLiquidateRouteRealBalancerLoanAndV3Swap`) and
  19 lender-conformance paths (`LenderConformanceMainnet.fork.t.sol`), not an
  Aave-funded liquidation against a live Pool.
- Mainnet fork tests run with `FORK_RPC_URL` (publicnode) on 2026-12-21:
  `UniversalLiquidation.fork.t.sol` 1 passed (real Balancer V2 loan, real
  SwapRouter02 V3 swap, profit paid, allowances zero);
  `LenderConformanceMainnet.fork.t.sol` 19 passed, 0 failed.
- Fee-on-transfer and rebasing tokens are analysed from the code paths, not
  tested with such a token; no such token is a configured route asset.
- This audit reads the single canonical file `contracts/FlashLiquidator.sol`.
  The `incomplete-contract-pieces/` directory is not part of the build or the
  deploy and was not audited.
