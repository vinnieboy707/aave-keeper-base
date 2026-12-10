# Errors — every revert reason, its cause and the fix

> **Generated — do not edit.** Written by `scripts/docs-gen.ts` from `spec/keeper.spec.json` (spec version 1, updated 2026-12-10). Change the spec, run `npm run docs:gen`, and commit the output. `npm run check:spec` fails when this file is stale.

Read this before a failed run. Each entry names the error exactly as the contract raises it, the condition that raises it, and the one action that resolves it. Reverts raised inside Aave, Uniswap or Balancer are not listed: they are the protocol's, and they keep the protocol's own message.

| Error | Raised when | Fix |
| --- | --- | --- |
| `NotOwner()` | An owner-only function (setOperator, setPaused, setMinProfitBps, rescueToken) was called by another address. | Send it from the address that owner() returns. The owner is immutable, so there is no other way in. |
| `NotOperator()` | liquidate was called by an address that is neither owner() nor operator(). | Call from the owner, or have the owner call setOperator for the key that sends. |
| `Paused()` | The contract is paused. It is checked at the front door and again inside the callback. | Find out why it was paused, then have the owner call setPaused(false). |
| `NotVault()` | receiveFlashLoan was called by something other than the Balancer Vault in vault(). | Call liquidate; the callback is not an entry point. |
| `NotPending()` | The callback's userData does not hash to pending: a Vault flash loan that this contract did not start. | Call liquidate. A stranger's flash loan cannot drive this contract. |
| `ZeroAddress()` | The constructor received a zero owner, vault, pool, router or oracle, or rescueToken received to = 0. | Pass the real address. At deploy time this is fatal and cannot be repaired. |
| `BadRoles()` | The constructor received the same address for owner_ and operator_. | Use two keys. One key in both roles means a stolen keeper key also owns the contract. |
| `BadBps()` | minProfitBps above 10000, in the constructor or in setMinProfitBps. | Pass a value from 0 to 10000. |
| `DeadlineExpired()` | block.timestamp is past p.deadline. Checked at the front door and again immediately before the swap. | Build a fresh payload. The keeper signs one with SWAP_DEADLINE_SECONDS (120 s) of life; a stale payload must expire, not fill. |
| `NotProfitable(uint256,uint256)` | After the swap the debt-asset balance is below what is owed plus the floor. The two numbers are (available, required). | Raise the slippage allowance, use a deeper route, or have the owner lower minProfitBps. On v1 at 500 bps a 5% bonus fails arithmetically; on v2 at 300 bps it clears. |
| `BadPrice()` | The Aave oracle returned 0 for the collateral or the debt asset while the floor was priced. | Skip that asset. A zero price is a broken feed, not a cheap token. |
| `BadDecimals()` | decimals() on a token did not return 32 bytes, reverted, or returned a value above 36. | That token cannot be liquidated through this contract. Choose a pair whose tokens report usable decimals. |
| `ApproveFailed()` | An ERC-20 approve returned false, so a spender could not be authorised. | Use another collateral or debt asset. Some tokens refuse approval from contracts that do not hold a balance yet. |
| `TransferFailed()` | An ERC-20 transfer returned false: a blocklisted owner, a frozen token, or a token that is not a plain ERC-20. | Stop using that asset with this owner. A blocklist is lifted by the token's issuer, not by the keeper. |

## Reading a revert

A 4-byte selector in the transaction error data is the first four bytes of `keccak256` of the
signature column above. `npm run preflight` and `src/readiness.ts` decode the selectors this
contract raises, so a refusal is reported by name instead of as an opaque error.
