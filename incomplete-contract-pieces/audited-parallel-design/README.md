# The audited parallel design

Two files, both reference only:

- `FlashLiquidator.sol` — the first complete implementation of the liquidator,
  written on branch `freebuff/f0d97a7bf7a5eb0781a35384` and then audited; the fix
  commits `e1d987f..20ef4c3` bind the callback to an initiation, price the swap
  from the Aave oracle, read the payout from the contract's `owner()`, swap only
  the seizure delta, and add a deadline through the router's `multicall`.
- `FlashLiquidator.audit.t.sol` — the adversarial suite that pins it: a
  permissionless Balancer Vault, a lender that caps instead of reverting, a router
  that pulls the path's first token, and tampering doubles. Its seven original
  exploit tests were inverted into refusals as the fixes landed.

It is here because `origin/main` carries a second, later design at
`contracts/FlashLiquidator.sol`, and two files that both look deployable is how the
wrong one gets audited. That is exactly what happened: the audit below was written
against this file, not against the one that ships.

The APIs are not compatible — the canonical contract has `minProfitBps`,
`setMinProfitBps` and a params struct with no `minProfit` — so these files neither
compile into the build nor run in `forge test`. Do not deploy them.
