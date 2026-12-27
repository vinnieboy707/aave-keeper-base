# Errors — every revert reason, its cause and the fix

> **Generated — do not edit.** Written by `scripts/docs-gen.ts` from `spec/keeper.spec.json` (spec version 40, updated 2026-12-27). Change the spec, run `npm run docs:gen`, and commit the output. `npm run check:spec` fails when this file is stale.

Read this before a failed run. Each entry names the error exactly as the contract raises it, the condition that raises it, and the one action that resolves it. Reverts raised inside Aave, Uniswap or Balancer are not listed: they are the protocol's, and they keep the protocol's own message.

| Error | Raised when | Fix |
| --- | --- | --- |
| `AboveTradeCap(uint256,uint256)` | The requested debt is above the on-chain maxLoan cap for the asset. | Lower the requested debt below the cap or have the owner raise the cap with setMaxLoan. |
| `AlreadyConfigured()` | configureUniversal was called a second time on this deployment. | Settings are one-time. Read the recorded values (morpho, poolManager, v3Factory, weth, swapFee); use setProviderEnabled for later provider changes. |
| `AmountAboveProviderSize(uint256,uint256)` | The requested amount is larger than the provider's own balance of the asset at execution time. | Lower the amount, or pick a provider that holds more. The check runs before the loan is requested. |
| `ApproveFailed()` | An ERC-20 approve returned false, so a spender could not be authorised. | Use another collateral or debt asset. Some tokens refuse approval from contracts that do not hold a balance yet. |
| `AssetNotOffered(address)` | The provider holds none of the asset, or a Uniswap pool does not contain it. | Borrow a different asset, or name a pool that holds this one. |
| `BadBps()` | minProfitBps above 10000, in the constructor or in setMinProfitBps. | Pass a value from 0 to 10000. |
| `BadBribeBps(uint16)` | setCoinbaseBribeBps was called with bps above 2000. | Use 0 to 2000 bps. |
| `BadDecimals()` | decimals() on a token did not return 32 bytes, reverted, or returned a value above 36. | That token cannot be liquidated through this contract. Choose a pair whose tokens report usable decimals. |
| `BadLegs(uint256)` | A leg in the route is broken: wrong tokenIn, the same token twice on one leg, a leg kind the contract does not know, or a leg that produced nothing. | Rebuild the route: each leg must take the previous leg's output and the last leg must return the borrowed asset. |
| `BadPool(address)` | A V3 leg named a pool that the factory does not return for that pair and fee. | Use the pool address the factory returns, not a pool address from memory. |
| `BadPrice()` | The Aave oracle returned 0 for the collateral or the debt asset while the floor was priced. | Skip that asset. A zero price is a broken feed, not a cheap token. |
| `BadRoles()` | The constructor received the same address for owner_ and operator_. | Use two keys. One key in both roles means a stolen keeper key also owns the contract. |
| `BadRoute()` | The Vault callback arrived with a different number of amounts or fees than one, or with amounts[0] different from the debtToCover this contract approved. | Treat it as a wiring bug: the contract refuses a loan it did not ask for. Check the flash-loan amount in the prepared payload. |
| `BadTreasury()` | setTreasury was called with the zero address. | Pass a non-zero recipient or call clearTreasury. |
| `BadV2Fee(uint16)` | A Uniswap V2 pair has no recorded fee, or the fee passed to the setter is 0 or above 1000 bps. | Have the owner call setV2Fee with the pair's real fee before planning a route through it. |
| `BorrowerHealthy(address,uint256)` | Aave reports the borrower health factor at 1.00 or above (1e18 = 1.00); checked first in both liquidation entry points before pause, deadline, gas cap or loan. | Do not send; wait for the borrower health factor to fall below 1.00 before liquidating. |
| `BribeFailed()` | Reserved for a failed native ETH transfer to block.coinbase; the current bribe uses a checked transfer. | Check the coinbase address and contract ETH balance. |
| `CapUnset(address)` | No maxLoan cap is set for the debt asset, so the liquidation is refused before any loan is requested. | The owner sets the cap with setMaxLoan for that asset. |
| `DeadlineExpired()` | block.timestamp is past p.deadline. Checked at the front door and again immediately before the swap. | Build a fresh payload. The keeper signs one with SWAP_DEADLINE_SECONDS (120 s) of life; a stale payload must expire, not fill. |
| `DynamicFeeUnsupported(uint24)` | A Uniswap V4 leg named a dynamic-fee pool, or a V3 leg used a fee tier that is not one of 100, 500, 3000, 10000. | Use a fixed fee tier. A dynamic fee cannot be priced before execution, so it cannot be checked against the floor. |
| `EthTransferFailed()` | The native ETH transfer in rescueETH returned false. | Use a recipient that accepts ETH, or check the recipient contract's receive function. |
| `GasCapUnset()` | No maxGasPrice cap is set, so every liquidation is refused before any loan is requested. | The owner sets a non-zero cap with setMaxGasPrice. |
| `GasPriceAboveCap(uint256,uint256)` | tx.gasprice is above the configured maxGasPrice cap. | Wait for a lower gas price or have the owner raise the cap with setMaxGasPrice. |
| `HealthReadFailed()` | The Aave account-data read failed or returned fewer than 192 bytes, so the contract cannot prove the borrower is liquidatable. | Retry when the Aave Pool and oracle are reachable; do not treat a failed read as a healthy borrower. |
| `NotInitialised()` | The contract was used before its wiring was set. | Deploy with every constructor argument set; this is a deploy-time fault, not a runtime one. |
| `NotOperator()` | liquidate was called by an address that is neither owner() nor operator(). | Call from the owner, or have the owner call setOperator for the key that sends. |
| `NotOwner()` | An owner-only function (setOperator, setPaused, setMinProfitBps, rescueToken) was called by another address. | Send it from the address that owner() returns. The owner is immutable, so there is no other way in. |
| `NotPending()` | The callback's userData does not hash to pending: a Vault flash loan that this contract did not start. | Call liquidate. A stranger's flash loan cannot drive this contract. |
| `NotProfitable(uint256,uint256)` | After the swap the debt-asset balance is below what is owed plus the floor. The two numbers are (available, required). | Raise the slippage allowance, use a deeper route, or have the owner lower minProfitBps. On v1 at 500 bps a 5% bonus fails arithmetically; on v2 at 300 bps it clears. |
| `NotProvider(address)` | A callback was entered by an address that is not the provider of the route in flight. | Call execute(). The callback is not an entry point, and the address allowed in is cleared when the route ends. |
| `NotSelf()` | The public event helper emitLiquidated was called by an address other than the contract itself. | Call liquidate instead; the contract emits the settlement event through its guarded self-call after profit is computed. |
| `NothingSeized()` | Aave's liquidationCall returned no collateral, so there is nothing to sell and the loan cannot be repaid. | Check the close factor and the position. The transaction stops before any swap, so only gas is spent. |
| `NothingToRescue()` | rescueETH was called with a zero amount or an amount above the contract's ETH balance. | Read the contract's ETH balance and request a non-zero amount no larger than it. |
| `PathNotAllowed(bytes32)` | The swap was about to run with a packed path whose keccak256 is not on allowedPath. | The owner sends setPathAllowed(path, true) for the exact bytes the keeper sends. The keeper must hash the same bytes it will put in the call. |
| `Paused()` | The contract is paused. It is checked at the front door and again inside the callback. | Find out why it was paused, then have the owner call setPaused(false). |
| `PoolKeyNotAllowed(bytes32)` | A Uniswap V4 leg's PoolKey hash is not on the owner's list. | Read the hash with v4KeyHash(leg) and have the owner send setAllowedV4Pool(hash, true). |
| `PoolNotAllowed(address)` | A route named a Uniswap V3 pool, for a leg or for a flash loan, that the owner has not allowed. | The owner sends setAllowedPool(pool, true), or the planner picks a pool that is already allowed. |
| `ProviderHasNoCode(address)` | A provider id named an address that holds no code on this chain. | Use a real provider address for this chain. A route to an address with no code would revert inside the provider call, not here. |
| `ProviderMismatch(uint8,address)` | A route named an address for provider id 1, 2 or 3, which are immutable and cannot be re-pointed. | Leave providerAddress empty for Aave, Balancer and Morpho, or name the address the contract already holds. |
| `ProviderNotEnabled(uint8)` | The request names a provider id that this chain did not enable in configureUniversal, or that the owner disabled. | Enable the family on this chain with setProviderEnabled(id, true), or configure the chain with configureUniversal if it never ran; otherwise pick a provider that exists on the chain. |
| `Reentrancy()` | A guarded entry point was re-entered while the transient reentrancy lock was held, including a reentrant rescue attempt. | Finish the outer call without re-entering the contract; the lock clears when the outer call exits. |
| `RepayShortfall(uint256,uint256)` | Aave repaid less than the loan (the close factor), and the unspent part of the loan plus what the swap returned cannot cover the borrowed principal plus the flash fee. | The route under-delivered its own amountOutMinimum, or the flash loan was for more than the position would repay. Neither leaves a shortfall to the Vault: the call reverts and the loan unwinds. |
| `SwapTargetNotAllowed(address)` | The swap target is not on swapTargetAllowed, most often because the owner revoked the router. | The owner sends setSwapTarget(router, true), or repairs the wiring. No liquidation can swap while it is revoked. |
| `TargetNotAllowed(address)` | The router or the V4 PoolManager is not an allowed target, most often because the owner revoked it. | The owner sends setSwapTarget(target, true), or repairs the wiring. |
| `TooManyLegs(uint256)` | The route has more than 4 legs. | Split the route or use a venue that reaches further in one hop. |
| `TooManyLiquidations(uint256)` | liquidateBatch received more than 16 routes. | Send at most 16 routes per batch. |
| `TransferFailed()` | An ERC-20 transfer returned false: a blocklisted owner, a frozen token, or a token that is not a plain ERC-20. | Stop using that asset with this owner. A blocklist is lifted by the token's issuer, not by the keeper. |
| `UnknownProvider(uint8)` | The provider id is outside 1 to 18. | Use an id from 1 to 18 in the provider table in docs/LIQUIDATION.md. |
| `UnsupportedHook(address)` | A Uniswap V4 leg named a pool with a hook. | Use a hookless pool: a hook can return a balance delta the route cannot price. |
| `UnsupportedProvider(uint8)` | A provider id outside the eighteen wired families was named by the route validation. | Use one of the eighteen wired provider ids; each listed lender has an entry call and a callback in docs/LIQUIDATION.md. |
| `ZeroAddress()` | The constructor received a zero owner, vault, pool, router or oracle, or rescueToken received to = 0. | Pass the real address. At deploy time this is fatal and cannot be repaired. |

## Reading a revert

A 4-byte selector in the transaction error data is the first four bytes of `keccak256` of the
signature column above. `npm run preflight` and `src/readiness.ts` decode the selectors this
contract raises, so a refusal is reported by name instead of as an opaque error.
