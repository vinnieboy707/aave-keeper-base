# AGENTS.md — the contract, `contracts/`

Read this before you edit `contracts/FlashLiquidator.sol`, or before a script
calls `operator()`, `owner()`, `minProfitBps`, `maxLoan`, `setPathAllowed`,
`allowedPath` or `setPaused`.

Only `contracts/FlashLiquidator.sol` is deployable. `contracts/test/` and
`incomplete-contract-pieces/` are reference only. Never build or deploy them.

## Contract map (2026-12-21)

- `contracts/FlashLiquidator.sol` holds `RouteExecutorBase`, `RouteCallbacks`,
  `RouteExecutor` and `FlashLiquidator`. `RouteExecutor` delegates callbacks and
  leg machinery to its immutable `RouteCallbacks` module through an assembly
  delegatecall guarded by a constructor code check. `FlashLiquidator` remains the
  standalone Balancer V2 liquidation path.
- `RouteExecutor` serves eighteen provider ids, 1 to 18, defined by `PROVIDER_*`
  constants. Each id has two requirement-doc rows and a mainnet fork test in
  `contracts/test/LenderConformanceMainnet.fork.t.sol`; the static doc check is
  `npm run check:liquidation`.
- `maxLoan` caps a flash-loan request on chain; the gas cap refuses an unset or
  above-cap gas price. Both are checked at entry and again on the route path.
- `paused` is checked at every entry point and every callback. Profit goes only to
  the immutable owner. `rescueETH` and `rescueToken` are owner-only and callable
  while paused.
- Reentrancy uses an EIP-1153 transient lock in `FlashLiquidator` and in
  `RouteExecutorBase` (slot 0); the pending V4 unlock binding uses transient slot
  1. Solc 0.8.26 does not accept the `transient` keyword, so the code uses inline
  `tload`/`tstore` assembly and `foundry.toml` sets `evm_version = "cancun"`.
- `foundry.toml` sets `deny = "warnings"`. Run the smallest check that covers a
  contract edit: `forge build`, `forge lint`, `forge test`, and
  `FOUNDRY_TEST=tests-audit forge test`. A collaboration rule: never weaken a
  guard, never skip or loosen a test, and never add a lint suppression comment.

## R1 money-safe-coding

- No code that signs a transaction or moves funds ships without the bank-level
  checks: chain id, checksummed address, amount, destination, sender balance,
  gas, nonce, and a proven refusal path. Prove the refusal with a test, not with
  a comment.
- Never take a private key, seed or API secret in chat. Secrets live on the
  operator's device or in Supabase `public.cell_secret_cells`. Keys are never
  printed, never committed.
- Every terminal command for Chenzo is ONE line, copy-paste ready. No heredocs,
  no backslash continuations, no `!`. Termux garbles multi-line pastes.
- Phone Termux is the main device. If a paste is garbled, give the vdizzle
  (Linux) form.
- Stop conditions that must refuse instead of continue: chain id mismatch,
  unknown token mapping, missing allowance for the flash loan, stale quote, gas
  above the ceiling, balance below the amount plus gas, vote not passed.
- Money moves, contract changes, cap raises and floor cuts wait for Chenzo. The
  one exception is a trade that passed its vote, has good numbers, and has gas
  plus a fresh quote.

## Never

- A deploy from a key that is not the intended owner. The deployer becomes the
  immutable owner.
- A change to the contract without a forge test that fails without it.
- A destination the record does not allow. `data/executor-deployment.json` has
  exactly one: `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

Long form: `docs/skills/R1-money-safe-coding.md`.
