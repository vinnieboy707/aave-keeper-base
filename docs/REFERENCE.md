# API reference — `FlashLiquidator`, addresses and limits

> **Generated — do not edit.** Written by `scripts/docs-gen.ts` from `spec/keeper.spec.json` (spec version 39, updated 2026-12-26). Change the spec, run `npm run docs:gen`, and commit the output. `npm run check:spec` fails when this file is stale.

The live contract is on Ethereum mainnet (chain id 1); the Base history (chain id 8453) is recorded below and Base is not live. Every signature below is read from the compiled artifact named in the spec; the descriptions are spec data.

## Addresses

| Role | Address | State | Chain | First seen (UTC), or the file that names it | Block |
| --- | --- | --- | --- | --- | --- |
| v4 — Base (not live) | `0xb157626af1AFC4438222895540Fad665D97C807d` | Base is not live; mainnet contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` deployed; readiness FAIL 35/40 | 8453 | 2026-12-11T22:42:19Z | 69192819 |
| mainnet — live | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | live on chain 1; readiness FAIL 35/40 (2026-12-17) | 1 | 2026-12-13 | 26624213 |
| v3 — superseded | `0xe6d017c30898077a86fd299ed09e27a48070e2ee` | superseded by v4, still unpaused | 8453 | 2026-12-11 | 68916874 |
| v2 — superseded | `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` | superseded by v3, still unpaused | 8453 | 2026-12-10T05:09:52Z | 68445086 |
| v1 — superseded | `0x1d8030e69E9f356e1c747D00C70371989D835f12` | superseded, still unpaused | 8453 | 2026-12-09T08:43:38Z | 68077215 |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | external | 8453 | src/config.ts DEFAULTS.pool | — |
| AaveProtocolDataProvider | `0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A` | external | 8453 | src/chains.ts; config/scout-targets.json (Base PoolAddressesProvider getPoolDataProvider at block 75386093, 2026-12-25 22:46:33 PST; code 7,435 bytes) | — |
| AaveOracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | external | 8453 | src/config.ts DEFAULTS.oracle | — |
| Uniswap SwapRouter02 | `0x2626664c2603336E57B271c5C0b26F421741e481` | external | 8453 | src/config.ts DEFAULTS.swapRouter | — |
| Uniswap V3 factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | external | 8453 | src/config.ts DEFAULTS.swapFactory | — |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | external | 8453 | contracts/FlashLiquidator.sol constructor argument, scripts/deploy.ts BALANCER_VAULT | — |
| WETH | `0x4200000000000000000000000000000000000006` | external | 8453 | src/config.ts DEFAULTS.weth | — |
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | external | 8453 | src/flash.ts and tests/flash.test.ts, native USDC on Base | — |

The active contract is the deployed Ethereum mainnet FlashLiquidator 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, deployed 2026-12-13 at block 26,624,213; readiness is FAIL 35/40 on 2026-12-17, so no live send has happened. Base is not live; its v4 deployment 0xb157626af1AFC4438222895540Fad665D97C807d is kept as an older hash-only build. Read on Base at block 71,913,681 (2026-12-18T05:51:51Z): v4 is 7,678 bytes with keccak256(code) 0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62, which matches data/executor-deployment.json; the current source at commit 30aec62 (contracts/FlashLiquidator.sol last changed in d50f872, 2026-12-11T09:05:33Z) compiles with solc 0.8.26 optimizer 200 to 7,678 bytes with keccak256 0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c, so v4 is an older hash-only build and its source is not proved against this tree. Earlier Base deployments were read at the same block: v3 7,638 bytes, v2 7,880 bytes with keccak256 0x56b94b1c611c3eb14f8f99ac4878eac3275cbe3a90c3004f9c46560de3b0e336 and no committed source matches it among the 11 commits at 30aec62 (d50f872 back to b45ba7b), so Base v2 source is unverified; v1 7,385 bytes. `npm run verify:contract -- --address 0x…` re-reads the code and compares it with the source; that needs an RPC and is not part of the offline check.

## Constructor

Deploys the universal liquidator and its callback module. The live constructor arguments are unchanged: seven values, the same order as the deployed mainnet contract. The constructor also deploys `UniversalCallbacks` (same owner/pool/vault/router/oracle wiring) and records it as the delegatecall module; it checks the module has code. `owner` is immutable: there is no transferOwnership, and every profit is sent to it.

| Argument | Type | Meaning |
| --- | --- | --- |
| `owner_` | `address` | Cold owner key: the only admin, the only address that receives profit, and immutable for the life of the contract. |
| `operator_` | `address` | Hot keeper key. May call liquidate, liquidateRoute and execute; can never move funds to itself. Must differ from owner_. |
| `vault_` | `address` | Balancer V2 Vault on this chain (provider id 2, and the lender of the legacy liquidate entry point). |
| `pool_` | `address` | Aave V3 Pool on this chain (the liquidation target, and provider ids 1 and 12). |
| `router_` | `address` | Uniswap V3 SwapRouter02 on this chain. Also seeded on the swap-target allowlist. |
| `oracle_` | `address` | Aave oracle on this chain, used to convert the USD profit floor on routes. |
| `minProfitBps_` | `uint256` | Profit floor in basis points of the debt repaid (10 on the live deployment). Must be at most 10000. |

**Reverts:** `ZeroAddress`, `BadRoles`, `BadBps`, `NotInitialised`

Owner, operator, vault, pool, router and oracle are immutable constructor wiring. Everything that differs between chains and can change — Morpho, the V4 PoolManager, the V3 factory, WETH, the default fee tier and which provider ids exist — is set once by the owner with configureUniversal, so one source is valid on Ethereum, Base, Arbitrum and any other EVM chain.

## Functions

### `DPPFlashLoanCall(address , uint256 , uint256 , bytes )`

DODO DPP pool flash-loan callback (id 17). Only the bound pool may call it.

- Signature: `DPPFlashLoanCall(address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound DODO pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender; must be this contract. |
| `arg1` | `uint256` | borrowed base amount. |
| `arg2` | `uint256` | borrowed quote amount. |
| `arg3` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `DSPFlashLoanCall(address , uint256 , uint256 , bytes )`

DODO DSP pool flash-loan callback (id 17). Only the bound pool may call it.

- Signature: `DSPFlashLoanCall(address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound DODO pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender; must be this contract. |
| `arg1` | `uint256` | borrowed base amount. |
| `arg2` | `uint256` | borrowed quote amount. |
| `arg3` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `DVMFlashLoanCall(address , uint256 , uint256 , bytes )`

DODO DVM pool flash-loan callback (id 17). Only the bound pool may call it.

- Signature: `DVMFlashLoanCall(address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound DODO pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender; must be this contract. |
| `arg1` | `uint256` | borrowed base amount. |
| `arg2` | `uint256` | borrowed quote amount. |
| `arg3` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `LEG_V3()`

Leg kind constant for a Uniswap V3 swap leg: 1.

- Signature: `LEG_V3()`
- Mutability: view
- Returns: uint8
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `LEG_V4()`

Leg kind constant for a Uniswap V4 swap leg: 2.

- Signature: `LEG_V4()`
- Mutability: view
- Returns: uint8
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `MAX_BATCH()`

Returns the largest number of liquidation routes one liquidateBatch call accepts (16).

- Signature: `MAX_BATCH()`
- Mutability: view
- Returns: uint256
- Callable by: any caller (view)

**Reverts:** none of its own

**Emits:** nothing

### `allowedPath(bytes32 )`

Answers whether the owner has allowed this packed swap path. The key is keccak256 of the SwapRouter02 path bytes, so it pins every hop's tokens, fee tiers and therefore its pools.

- Signature: `allowedPath(bytes32)`
- Mutability: view
- Returns: bool
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `bytes32` | keccak256 of the packed path, the same bytes the keeper builds with encodePath(). |

**Reverts:** none of its own

**Emits:** nothing

### `allowedPool(address )`

True when the owner allowed this Uniswap V3 pool for a leg or a V3 flash loan.

- Signature: `allowedPool(address)`
- Mutability: view
- Returns: bool
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | Uniswap V3 pool address. |

**Reverts:** none of its own

**Emits:** nothing

### `allowedV4Pool(bytes32 )`

True when the owner allowed this Uniswap V4 pool key hash for a leg or a V4 flash loan.

- Signature: `allowedV4Pool(bytes32)`
- Mutability: view
- Returns: bool
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `bytes32` | keccak256(abi.encode(PoolKey)) of the V4 pool. |

**Reverts:** none of its own

**Emits:** nothing

### `callFunction(address , Params , bytes )`

dYdX Solo Margin callback (id 10). Only the bound Solo contract may call it.

- Signature: `callFunction(address,(address,uint256),bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound Solo Margin only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender account owner. |
| `arg1` | `tuple(address,uint256)` | the account info Solo passes. |
| `arg2` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `clearTreasury()`

Owner-only: clears the optional treasury so all later liquidation and route profit goes to the immutable owner again.

- Signature: `clearTreasury()`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `TreasuryChanged`

### `coinbaseBribeBps()`

Returns the owner-set share of WETH-denominated liquidation profit paid to block.coinbase, in basis points (0 = off, max 2000).

- Signature: `coinbaseBribeBps()`
- Mutability: view
- Returns: uint16
- Callable by: any caller (view)

**Reverts:** none of its own

**Emits:** nothing

### `configureUniversal(Params settings)`

Owner-only, one-time per-chain init: records Morpho, the V4 PoolManager, the V3 factory, WETH and the default swap fee, allowlists the PoolManager as a swap target, and enables the listed provider ids. Refuses a second call; until it runs, execute and liquidateRoute refuse every provider with ProviderNotEnabled.

- Signature: `configureUniversal((address,address,address,address,uint24,uint8[]))`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner, once per deployment

| Input | Type | Meaning |
| --- | --- | --- |
| `settings` | `tuple(address,address,address,address,uint24,uint8[])` | ChainSettings: morpho, poolManager, v3Factory, weth, swapFee (100, 500, 3000 or 10000) and a non-empty list of provider ids 1 to 18 that exist on this chain. |

**Reverts:** `NotOwner`, `AlreadyConfigured`, `ZeroAddress`, `DynamicFeeUnsupported`, `BadRoute`, `UnknownProvider`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Configured`, `ProviderEnabledChanged`

### `emitActiveProviderChanged(address provider)`

Self-call helper that emits ActiveProviderChanged when a route or liquidation starts. Any other caller is refused.

- Signature: `emitActiveProviderChanged(address)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: this contract only, through an internal self-call

| Input | Type | Meaning |
| --- | --- | --- |
| `provider` | `address` | Active flash provider address, or zero when cleared. |

**Reverts:** `NotSelf`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `ActiveProviderChanged`

### `emitCoinbaseBribePaid(address coinbase, uint256 amount)`

Self-call helper that emits CoinbaseBribePaid after a WETH liquidation bribe is computed, before the WETH is unwrapped and sent. Any other caller is refused.

- Signature: `emitCoinbaseBribePaid(address,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: this contract only, through an internal self-call

| Input | Type | Meaning |
| --- | --- | --- |
| `coinbase` | `address` | Block coinbase address that receives the bribe. |
| `amount` | `uint256` | Bribe amount in WETH/wei. |

**Reverts:** `NotSelf`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `CoinbaseBribePaid`

### `emitLiquidated(address user, address debtAsset, address collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)`

Self-call helper that emits the public Liquidated settlement event for the public log after profit has been computed. Any caller other than the contract itself is refused.

- Signature: `emitLiquidated(address,address,address,uint256,uint256,uint256,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: this contract only, through an internal self-call

| Input | Type | Meaning |
| --- | --- | --- |
| `user` | `address` | Borrower whose position was liquidated. |
| `debtAsset` | `address` | Debt asset repaid. |
| `collateralAsset` | `address` | Collateral seized and swapped. |
| `debtCovered` | `uint256` | Debt amount covered. |
| `collateralSeized` | `uint256` | Collateral amount seized. |
| `flashFee` | `uint256` | Flash-loan fee paid. |
| `profit` | `uint256` | Profit sent to the owner. |

**Reverts:** `NotSelf`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Liquidated`

### `emitLiquidationAttempt(address user, uint256 attempt, uint256 amount)`

Self-call helper that emits LiquidationAttempt before each Aave liquidationCall attempt, including 90% retries. Any other caller is refused.

- Signature: `emitLiquidationAttempt(address,uint256,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: this contract only, through an internal self-call

| Input | Type | Meaning |
| --- | --- | --- |
| `user` | `address` | Borrower whose position is liquidated. |
| `attempt` | `uint256` | Attempt number from 1 to 4. |
| `amount` | `uint256` | Debt amount passed to this attempt. |

**Reverts:** `NotSelf`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `LiquidationAttempt`

### `emitPendingChanged(bytes32 pendingHash)`

Self-call helper that emits PendingChanged for the pending route or flash hash. Any other caller is refused.

- Signature: `emitPendingChanged(bytes32)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: this contract only, through an internal self-call

| Input | Type | Meaning |
| --- | --- | --- |
| `pendingHash` | `bytes32` | keccak256 of the encoded route. |

**Reverts:** `NotSelf`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`

### `emitRouteExecuted(uint8 provider, address asset, uint256 borrowed, uint256 fee, uint256 returned, uint256 profit)`

Emits RouteExecuted from the liquidator address; called by the callback module through delegatecall.

- Signature: `emitRouteExecuted(uint8,address,uint256,uint256,uint256,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the contract itself

| Input | Type | Meaning |
| --- | --- | --- |
| `provider` | `uint8` | Provider id that funded the route. |
| `asset` | `address` | Borrowed asset. |
| `borrowed` | `uint256` | Principal lent by the provider. |
| `fee` | `uint256` | Fee repaid to the provider. |
| `returned` | `uint256` | Amount the legs returned. |
| `profit` | `uint256` | Amount sent to the owner. |

**Reverts:** none of its own

**Emits:** `RouteExecuted`

### `execute(Params route)`

Executes a funding-and-swap route: borrows the route asset from any enabled provider, runs up to four V3/V4 legs, repays the lender and sends the profit to the immutable owner.

- Signature: `execute((uint8,address,address,uint256,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[]))`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner or the operator

| Input | Type | Meaning |
| --- | --- | --- |
| `route` | `tuple(uint8,address,address,uint256,uint256,uint256,uint256,tuple[])` | Route: provider, providerAddress, asset, amount, minOut, minProfitUsd, deadline and legs. |

**Reverts:** `NotOperator`, `Paused`, `DeadlineExpired`, `GasCapUnset`, `GasPriceAboveCap`, `BadRoute`, `BadLegs`, `TooManyLegs`, `UnknownProvider`, `ProviderNotEnabled`, `ZeroAddress`, `ProviderMismatch`, `ProviderHasNoCode`, `AssetNotOffered`, `AmountAboveProviderSize`, `BadPool`, `PoolNotAllowed`, `UnsupportedHook`, `DynamicFeeUnsupported`, `TargetNotAllowed`, `PoolKeyNotAllowed`, `CapUnset`, `AboveTradeCap`, `NotPending`, `NotProfitable`, `Reentrancy`, `NotProvider`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `ActiveProviderChanged`, `RouteExecuted`

### `executeOperation(address , uint256 , uint256 , address , bytes )`

Aave V3 callback for flashLoanSimple (id 1) and the batch flashLoan (id 12). Only the Pool may call it: it opens the bound request, checks the provider and the loan, settles and returns true.

- Signature: `executeOperation(address,uint256,uint256,address,bytes)`
- Mutability: nonpayable
- Returns: bool
- Callable by: the Aave V3 Pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | asset (simple loan) or assets array (batch loan). |
| `arg1` | `uint256` | amount (simple loan) or amounts array (batch loan). |
| `arg2` | `uint256` | premium (simple loan) or premiums array (batch loan). |
| `arg3` | `address` | initiator; must be this contract. |
| `arg4` | `bytes` | params: the bound Route or LiquidationRoute. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `executeOperation(address[] , uint256[] , uint256[] , address , bytes )` (overload 2)

Aave V3 callback for flashLoanSimple (id 1) and the batch flashLoan (id 12). Only the Pool may call it: it opens the bound request, checks the provider and the loan, settles and returns true.

- Signature: `executeOperation(address[],uint256[],uint256[],address,bytes)`
- Mutability: nonpayable
- Returns: bool
- Callable by: the Aave V3 Pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address[]` | asset (simple loan) or assets array (batch loan). |
| `arg1` | `uint256[]` | amount (simple loan) or amounts array (batch loan). |
| `arg2` | `uint256[]` | premium (simple loan) or premiums array (batch loan). |
| `arg3` | `address` | initiator; must be this contract. |
| `arg4` | `bytes` | params: the bound Route or LiquidationRoute. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `liquidate(Params p)`

Entry point. Requests the flash loan; the liquidation, the swap and the repayment all happen in the Balancer callback, in the same transaction. The swap path must be one the owner allowed, and the profit floor is a share of the debt the Pool repaid.

- Signature: `liquidate((address,address,address,uint256,bytes,uint256))`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner or the operator, while the contract is unpaused, with an unexpired deadline

| Input | Type | Meaning |
| --- | --- | --- |
| `p` | `tuple(address,address,address,uint256,bytes,uint256)` | The request: collateral asset, debt asset, user, debt to cover, packed swap path and deadline. It is ABI-encoded into the flash-loan userData, so the Vault returns it unchanged. |

**Reverts:** `NotOperator`, `BorrowerHealthy`, `Paused`, `DeadlineExpired`, `NotProfitable`, `BadPrice`, `BadDecimals`, `ApproveFailed`, `TransferFailed`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Liquidated`

### `liquidateBatch(tuple[] routes)`

Executes up to 16 liquidations in one transaction. Each route is validated and settled in order; one failed route reverts the whole batch.

- Signature: `liquidateBatch((uint8,address,address,address,address,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[])[])`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner or the operator

| Input | Type | Meaning |
| --- | --- | --- |
| `routes` | `tuple[]` | Array of LiquidationRoute (1 to MAX_BATCH = 16 entries). |

**Reverts:** `NotOperator`, `BorrowerHealthy`, `Paused`, `DeadlineExpired`, `GasCapUnset`, `GasPriceAboveCap`, `BadRoute`, `TooManyLiquidations`, `BadLegs`, `TooManyLegs`, `UnknownProvider`, `ProviderNotEnabled`, `ZeroAddress`, `ProviderMismatch`, `ProviderHasNoCode`, `AssetNotOffered`, `AmountAboveProviderSize`, `PoolNotAllowed`, `BadPool`, `UnsupportedHook`, `DynamicFeeUnsupported`, `TargetNotAllowed`, `PoolKeyNotAllowed`, `CapUnset`, `AboveTradeCap`, `NotPending`, `NotProfitable`, `RepayShortfall`, `NothingSeized`, `Reentrancy`, `NotProvider`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `ActiveProviderChanged`, `Liquidated`

### `liquidateRoute(Params r)`

Universal liquidation: borrows the debt asset through any enabled provider, calls Aave liquidationCall for the borrower, swaps the seized collateral back to the debt asset through V3 or V4 legs, repays the lender and sends the profit to the immutable owner.

- Signature: `liquidateRoute((uint8,address,address,address,address,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[]))`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner or the operator

| Input | Type | Meaning |
| --- | --- | --- |
| `r` | `tuple(uint8,address,address,address,address,uint256,uint256,uint256,tuple[])` | LiquidationRoute: provider, providerAddress, collateralAsset, debtAsset, user, debtToCover, minProfit, deadline and legs. |

**Reverts:** `NotOperator`, `BorrowerHealthy`, `Paused`, `DeadlineExpired`, `GasCapUnset`, `GasPriceAboveCap`, `BadRoute`, `BadLegs`, `TooManyLegs`, `UnknownProvider`, `ProviderNotEnabled`, `ZeroAddress`, `ProviderMismatch`, `ProviderHasNoCode`, `AssetNotOffered`, `AmountAboveProviderSize`, `PoolNotAllowed`, `BadPool`, `UnsupportedHook`, `DynamicFeeUnsupported`, `TargetNotAllowed`, `PoolKeyNotAllowed`, `CapUnset`, `AboveTradeCap`, `NotPending`, `NotProfitable`, `RepayShortfall`, `NothingSeized`, `Reentrancy`, `NotProvider`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `ActiveProviderChanged`, `Liquidated`

### `maxGasPrice()`

The gas-price cap in wei, set by the owner with setMaxGasPrice. Zero refuses every liquidation.

- Signature: `maxGasPrice()`
- Mutability: view
- Returns: uint256
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `maxLoan(address )`

The largest debt one liquidation may cover for an asset, set by the owner with setMaxLoan. Zero means no liquidation is allowed for that asset.

- Signature: `maxLoan(address)`
- Mutability: view
- Returns: uint256
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | Debt asset to read the cap for. |

**Reverts:** none of its own

**Emits:** nothing

### `minProfitBps()`

The on-chain profit floor in basis points. At startup the keeper and preflight adopt this value when PROFIT_FLOOR_BPS is unset; when it is set, a mismatch refuses to run.

- Signature: `minProfitBps()`
- Mutability: view
- Returns: uint256
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `morpho()`

Morpho Blue address recorded by configureUniversal on this chain.

- Signature: `morpho()`
- Mutability: view
- Returns: address
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `onBalancerV3FlashLoan(bytes )`

Balancer V3 Vault unlock callback (id 13). Only the bound Vault may call it; it settles and sends the repayment back to the Vault.

- Signature: `onBalancerV3FlashLoan(bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound Balancer V3 Vault only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `bytes` | data: the bound Route or LiquidateRoute. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `onFlashLoan(address , address , uint256 , uint256 , bytes )`

ERC-3156 callback for Compound V3 Comet (id 5), Maker DssFlash (id 11) and Fluid (id 18), and Euler V2 onFlashLoan(bytes) (id 6). Only the bound provider may call it; the ERC-3156 form returns the callback hash.

- Signature: `onFlashLoan(address,address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: bytes32
- Callable by: the bound provider only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | initiator (ERC-3156) or the callback data (Euler). |
| `arg1` | `address` | token (ERC-3156 only). |
| `arg2` | `uint256` | amount (ERC-3156 only). |
| `arg3` | `uint256` | fee (ERC-3156 only). |
| `arg4` | `bytes` | data: the bound Route or LiquidationRoute. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `onFlashLoan(bytes )`

ERC-3156 callback for Compound V3 Comet (id 5), Maker DssFlash (id 11) and Fluid (id 18), and Euler V2 onFlashLoan(bytes) (id 6). Only the bound provider may call it; the ERC-3156 form returns the callback hash.

- Signature: `onFlashLoan(bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound provider only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `bytes` | initiator (ERC-3156) or the callback data (Euler). |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `onMorphoFlashLoan(uint256 , bytes )`

Morpho Blue callback (id 3). Only Morpho may call it; it opens the bound request and settles.

- Signature: `onMorphoFlashLoan(uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: Morpho Blue only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `uint256` | assets lent. |
| `arg1` | `bytes` | data: the bound Route or LiquidationRoute. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `operator()`

The hot key that may liquidate. Revocable by the owner.

- Signature: `operator()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `oracle()`

The AaveOracle used to price the floor, set at construction and immutable.

- Signature: `oracle()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `owner()`

The cold owner set at construction. Immutable.

- Signature: `owner()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `pancakeCall(address , uint256 , uint256 , bytes )`

PancakeSwap V2 pair flash-swap callback (id 15). Only the bound pair may call it.

- Signature: `pancakeCall(address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound PancakeSwap V2 pair only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender; must be this contract. |
| `arg1` | `uint256` | amount0Out sent by the pair. |
| `arg2` | `uint256` | amount1Out sent by the pair. |
| `arg3` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `pancakeV3FlashCallback(uint256 , uint256 , bytes )`

PancakeSwap V3 pool flash callback (id 16). Only the bound pool may call it.

- Signature: `pancakeV3FlashCallback(uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound PancakeSwap V3 pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `uint256` | fee0 owed to the pool. |
| `arg1` | `uint256` | fee1 owed to the pool. |
| `arg2` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `paused()`

Whether liquidations are stopped.

- Signature: `paused()`
- Mutability: view
- Returns: bool
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `pending()`

The hash of the flash-loan payload this contract is currently waiting for. Zero except inside a liquidation.

- Signature: `pending()`
- Mutability: view
- Returns: bytes32
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `pool()`

The Aave V3 Pool, set at construction and immutable.

- Signature: `pool()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `poolManager()`

Uniswap V4 PoolManager recorded by configureUniversal; also allowlisted as a swap target for V4 legs.

- Signature: `poolManager()`
- Mutability: view
- Returns: address
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `providerEnabled(uint8 )`

True when the provider id is enabled on this chain (configureUniversal or setProviderEnabled).

- Signature: `providerEnabled(uint8)`
- Mutability: view
- Returns: bool
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `uint8` | Provider id 1 to 18. |

**Reverts:** none of its own

**Emits:** nothing

### `receiveFlashLoan(address[] , uint256[] , uint256[] , bytes )`

Balancer Vault callback. Re-checks three things — the Vault called, the payload hash is the one this contract set, the contract is not paused — then checks the arguments describe the loan this contract asked for, liquidates, swaps on an allowed path, repays the Vault and sends the rest to the owner.

- Signature: `receiveFlashLoan(address[],uint256[],uint256[],bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the Balancer V2 Vault only, in a flash loan started by liquidate

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address[]` | The token list the Vault lent, ignored: the request is in userData. |
| `arg1` | `uint256[]` | The amounts lent. Element 0 is the debt asset, repaid from the seized collateral. |
| `arg2` | `uint256[]` | The Vault's fee, added to what must be returned. |
| `arg3` | `bytes` | The ABI-encoded Params from liquidate. keccak256(userData) must equal pending. |

**Reverts:** `NotVault`, `NotPending`, `Paused`, `NotProfitable`, `BadPrice`, `BadDecimals`, `ApproveFailed`, `TransferFailed`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Liquidated`

### `rescueETH(address to, uint256 amount)`

Owner-only: returns native ETH forced into the contract (for example by selfdestruct). Reentrancy-guarded and callable while paused; refuses zero recipient, zero amount or an amount above the contract balance.

- Signature: `rescueETH(address,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `to` | `address` | Recipient of the forced ETH; zero is refused. |
| `amount` | `uint256` | Amount in wei; zero or above the contract balance is refused with NothingToRescue. |

**Reverts:** `NotOwner`, `ZeroAddress`, `NothingToRescue`, `Reentrancy`, `EthTransferFailed`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Rescued`

### `rescueToken(address token, address to, uint256 amount)`

Returns an ERC-20 stranded in the contract. Nothing should be stranded: profit leaves in the same transaction as the liquidation. The only repo command is `npm run rescue:tokens` (`scripts/rescue-tokens.ts`), which reads every Aave reserve balance and calls rescueToken(token, cold owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, balance); it refuses any other recipient and any non-owner key. Native ETH forced into the contract is returned by rescueETH, which is owner-only and works while paused.

- Signature: `rescueToken(address,address,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner; use `npm run rescue:tokens` so the recipient is locked to the cold owner

| Input | Type | Meaning |
| --- | --- | --- |
| `token` | `address` | ERC-20 to move. |
| `to` | `address` | Recipient in the contract ABI; the repo rescue script locks it to the cold owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a and refuses any other recipient. |
| `amount` | `uint256` | Amount in the token's own units. |

**Reverts:** `NotOwner`, `ZeroAddress`, `Reentrancy`, `TransferFailed`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Rescued`

### `router()`

The Uniswap SwapRouter02, set at construction and immutable.

- Signature: `router()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `setAllowedPool(address pool_, bool allowed)`

Owner-only: allows or revokes a Uniswap V3 pool for a swap leg or a V3 flash loan.

- Signature: `setAllowedPool(address,bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `pool_` | `address` | Pool address; zero is refused. |
| `allowed` | `bool` | true to allow, false to revoke. |

**Reverts:** `NotOwner`, `ZeroAddress`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** nothing

### `setAllowedV4Pool(bytes32 keyHash, bool allowed)`

Owner-only: allows or revokes a Uniswap V4 pool key hash for a swap leg or a V4 flash loan.

- Signature: `setAllowedV4Pool(bytes32,bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `keyHash` | `bytes32` | Hash from v4KeyHash(leg). |
| `allowed` | `bool` | true to allow, false to revoke. |

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** nothing

### `setCoinbaseBribeBps(uint16 bps)`

Owner-only: sets the share of WETH-denominated liquidation profit paid to block.coinbase in basis points; 0 turns it off and the maximum is 2000 (20%). Non-WETH profit pays no bribe.

- Signature: `setCoinbaseBribeBps(uint16)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `bps` | `uint16` | Share in basis points, 0 to 2000. |

**Reverts:** `NotOwner`, `BadBribeBps`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `CoinbaseBribeBpsChanged`

### `setMaxGasPrice(uint256 maxGasPrice_)`

Owner-only: sets the gas-price cap. A tx.gasprice above the cap is refused before any loan, and zero disables all liquidations.

- Signature: `setMaxGasPrice(uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `maxGasPrice_` | `uint256` | Maximum accepted tx.gasprice in wei; zero refuses every liquidation. |

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `MaxGasPriceChanged`

### `setMaxLoan(address asset, uint256 cap)`

Owner-only: sets the largest debt one liquidation may cover for an asset. The entry checks the requested debt against this cap and refuses an oversized request before any loan.

- Signature: `setMaxLoan(address,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `asset` | `address` | Debt asset the cap applies to; zero is refused. |
| `cap` | `uint256` | Maximum amount in the asset's own units; zero refuses every liquidation for that asset. |

**Reverts:** `NotOwner`, `ZeroAddress`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `MaxLoanChanged`

### `setMinProfitBps(uint256 minProfitBps_)`

Sets the on-chain profit floor, in basis points of the debt the Pool actually repaid. The liquidation bonus is also a share of that debt, so the two are directly comparable.

- Signature: `setMinProfitBps(uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `minProfitBps_` | `uint256` | 0..10000. Zero disables the floor; above 10000 reverts BadBps. |

**Reverts:** `NotOwner`, `BadBps`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `MinProfitBpsChanged`

### `setOperator(address operator_)`

Changes which hot key may liquidate. The owner is unchanged and keeps every admin power.

- Signature: `setOperator(address)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `operator_` | `address` | New operator. Zero revokes liquidation rights without a redeploy. |

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `OperatorChanged`

### `setPathAllowed(bytes path, bool allowed)`

Owner-only: allow or revoke one packed swap path. liquidate refuses any path whose hash is not allowed, so this list decides where seized collateral may be sold.

- Signature: `setPathAllowed(bytes,bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `path` | `bytes` | The packed path, token(20) + fee(3) + token(20) per hop, exactly as it will be sent to SwapRouter02. |
| `allowed` | `bool` | true adds the hash, false revokes it. |

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PathAllowedChanged`

### `setPaused(bool paused_)`

Circuit breaker. A paused contract refuses every liquidation, including one started by the owner.

- Signature: `setPaused(bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `paused_` | `bool` | true stops liquidations; false lets them run again. |

**Reverts:** `NotOwner`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PausedChanged`

### `setProviderEnabled(uint8 provider, bool enabled)`

Owner-only: enables or disables one provider id on this chain after init.

- Signature: `setProviderEnabled(uint8,bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `provider` | `uint8` | Provider id 1 to 18. |
| `enabled` | `bool` | true to allow, false to refuse with ProviderNotEnabled. |

**Reverts:** `NotOwner`, `UnknownProvider`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `ProviderEnabledChanged`

### `setSwapTarget(address target, bool allowed)`

Owner-only: allow or revoke a contract the swap may call. Revoking the router stops every liquidation at the swap, before it starts.

- Signature: `setSwapTarget(address,bool)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `target` | `address` | Contract the swap would call. The zero address is refused. |
| `allowed` | `bool` | true adds it, false revokes it. |

**Reverts:** `NotOwner`, `ZeroAddress`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `SwapTargetAllowedChanged`

### `setTreasury(address treasury_)`

Owner-only: sets a non-zero treasury recipient for liquidation and route profit. Zero is refused; use clearTreasury to restore the owner.

- Signature: `setTreasury(address)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `treasury_` | `address` | Profit recipient; zero is refused with BadTreasury. |

**Reverts:** `NotOwner`, `BadTreasury`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `TreasuryChanged`

### `setV2Fee(address pair, uint16 bps)`

Owner-only: records a V2 or Pancake V2 pair fee in basis points (1 to 1000).

- Signature: `setV2Fee(address,uint16)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `pair` | `address` | Pair address; must have code. |
| `bps` | `uint16` | Fee in basis points. |

**Reverts:** `NotOwner`, `BadV2Fee`, `ProviderHasNoCode`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** nothing

### `swapFee()`

Default V3/V4 fee tier recorded by configureUniversal; a leg with fee 0 resolves to it.

- Signature: `swapFee()`
- Mutability: view
- Returns: uint24
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `swapTargetAllowed(address )`

Answers whether a contract may be called by the swap. The router is seeded allowed at deploy, and the owner can revoke it.

- Signature: `swapTargetAllowed(address)`
- Mutability: view
- Returns: bool
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | Contract the swap would call. The router is seeded allowed at deploy. |

**Reverts:** none of its own

**Emits:** nothing

### `treasury()`

Returns the optional profit treasury; zero means profit goes to the immutable owner.

- Signature: `treasury()`
- Mutability: view
- Returns: address
- Callable by: any caller (view)

**Reverts:** none of its own

**Emits:** nothing

### `uniswapV2Call(address , uint256 , uint256 , bytes )`

Uniswap V2 pair flash-swap callback (id 8). Only the bound pair may call it.

- Signature: `uniswapV2Call(address,uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound Uniswap V2 pair only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | sender; must be this contract. |
| `arg1` | `uint256` | amount0Out sent by the pair. |
| `arg2` | `uint256` | amount1Out sent by the pair. |
| `arg3` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `uniswapV3FlashCallback(uint256 , uint256 , bytes )`

Uniswap V3 pool flash callback (id 4). Only the bound pool may call it.

- Signature: `uniswapV3FlashCallback(uint256,uint256,bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the bound Uniswap V3 pool only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `uint256` | fee0 owed to the pool. |
| `arg1` | `uint256` | fee1 owed to the pool. |
| `arg2` | `bytes` | data: the bound request. |

**Reverts:** `NotProvider`, `NotPending`, `BadRoute`, `Paused`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `PendingChanged`, `Liquidated`, `RouteExecuted`

### `unlockCallback(bytes )`

Uniswap V4 PoolManager callback (id 14 and every V4 leg). Only the PoolManager may call it. Handles a V4 flash loan (tagged data) or a V4 leg swap and its zero-delta settlement.

- Signature: `unlockCallback(bytes)`
- Mutability: nonpayable
- Returns: bytes
- Callable by: the Uniswap V4 PoolManager only

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `bytes` | unlock data: the tagged flash data or an encoded leg. |

**Reverts:** `NotProvider`, `Paused`, `NotPending`, `BadRoute`, `BadLegs`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `FlashPendingChanged`, `PendingChanged`

### `v2FeeBps(address )`

Owner-recorded fee of a V2 or Pancake V2 pair in basis points; zero means the family default.

- Signature: `v2FeeBps(address)`
- Mutability: view
- Returns: uint16
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address` | Pair address. |

**Reverts:** none of its own

**Emits:** nothing

### `v3Factory()`

Uniswap V3 factory recorded by configureUniversal; every V3 leg pool must come from it.

- Signature: `v3Factory()`
- Mutability: view
- Returns: address
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

### `v4KeyHash(Params leg)`

Returns the hash a V4 leg is allowlisted by; fee 0 resolves to swapFee first.

- Signature: `v4KeyHash((uint8,address,address,address,uint24,int24,address,bool,uint160))`
- Mutability: view
- Returns: bytes32
- Callable by: anyone (view)

| Input | Type | Meaning |
| --- | --- | --- |
| `leg` | `tuple(uint8,address,address,address,uint24,int24,address,bool,uint160)` | The V4 leg whose PoolKey is hashed. |

**Reverts:** none of its own

**Emits:** nothing

### `vault()`

The Balancer V2 Vault, set at construction and immutable.

- Signature: `vault()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

### `weth()`

Wrapped native token of this chain recorded by configureUniversal.

- Signature: `weth()`
- Mutability: view
- Returns: address
- Callable by: anyone (view)

**Reverts:** none of its own

**Emits:** nothing

## Events

| Event | Fires when | Fields |
| --- | --- | --- |
| `ActiveProviderChanged(address)` | An entry point bound the lender in flight before calling it; cleared when its callback opens the request. | provider (indexed) |
| `AllowedPoolChanged(address,bool)` | setAllowedPool succeeded. It records the pool and the new allow state. | pool (indexed), allowed |
| `AllowedV4PoolChanged(bytes32,bool)` | setAllowedV4Pool succeeded. It records the V4 pool key hash and the new allow state. | keyHash (indexed), allowed |
| `CoinbaseBribeBpsChanged(uint16)` | The owner changed the WETH-profit coinbase bribe share; zero turns it off. | bps |
| `CoinbaseBribePaid(address,uint256)` | A WETH liquidation settled and the configured share of profit was unwrapped and paid to block.coinbase. | coinbase (indexed), amount |
| `Configured(address,address,address,address,uint24)` | configureUniversal recorded the per-chain settings. | morpho, poolManager, v3Factory, weth, swapFee |
| `FlashPendingChanged(bytes32)` | A Uniswap V4 flash-accounting unlock was bound by hash; cleared when the unlock callback opens it. | pendingFlashHash |
| `Liquidated(address,address,address,uint256,uint256,uint256,uint256)` | A liquidation settled: the loan was repaid and the rest was sent to the owner. The keeper counts a send as failed when this event is absent. | user (indexed), debtAsset (indexed), collateralAsset (indexed), debtCovered, collateralSeized, flashFee, profit |
| `LiquidationAttempt(address,uint256,uint256)` | An Aave liquidationCall attempt started, including retries scaled to 90% after a rejected attempt. | user (indexed), attempt, amount |
| `MaxGasPriceChanged(uint256)` | setMaxGasPrice runs. It records the new gas-price cap. | maxGasPrice |
| `MaxLoanChanged(address,uint256)` | setMaxLoan runs. It records the asset and the new cap. | asset (indexed), cap |
| `MinProfitBpsChanged(uint256)` | setMinProfitBps succeeded. | minProfitBps |
| `OperatorChanged(address)` | setOperator succeeded. | operator (indexed) |
| `PathAllowedChanged(bytes32,bool)` | setPathAllowed runs. It records the hash and the new state, so the allowed list can be rebuilt from logs. | pathHash (indexed), allowed |
| `PausedChanged(bool)` | setPaused succeeded. | paused |
| `PendingChanged(bytes32)` | The one-shot request binding changed: set when an entry point starts, cleared when the callback opens the request. | pendingHash |
| `ProviderEnabledChanged(uint8,bool)` | configureUniversal or setProviderEnabled changed whether a provider id is enabled on this chain. | provider (indexed), enabled |
| `Rescued(address,address,uint256)` | rescueToken moved a token out. | token (indexed), to (indexed), amount |
| `RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)` | A funding-and-swap route settled: the loan was repaid and the rest was sent to the owner. | provider (indexed), asset (indexed), borrowed, flashFee, returned, profit |
| `SwapTargetAllowedChanged(address,bool)` | setSwapTarget runs. It records the contract and the new state. | target (indexed), allowed |
| `TreasuryChanged(address)` | The owner set or cleared the optional profit treasury; zero means profit goes to the immutable owner. | treasury (indexed) |
| `V2FeeChanged(address,uint16)` | setV2Fee succeeded. It records the V2 pair and the new fee in bps. | pair (indexed), bps |

## Numbers

| What | Value | Where it comes from |
| --- | --- | --- |
| chainId | `8453` | Base mainnet; every send path refuses another chain |
| minProfitBps | `10` | v2 minProfitBps(), eth_call on 2026-12-10 at blocks 68,666,672 and 68,673,779. The 10 Dec conformance audit recorded 300 from an earlier read; the chain is authoritative. |
| profitFloorDefaultBps | `1` | src/config.ts DEFAULT_PROFIT_FLOOR_BPS = 1, shared with TARGET_MIN_PROFIT_BPS in src/min-profit-bps.ts (the owner target from m122, the lowest non-zero value), overridable with PROFIT_FLOOR_BPS. When PROFIT_FLOOR_BPS is unset the keeper and preflight adopt the chain's minProfitBps; the mainnet chain read 10 on 2026-12-18 until the owner sends setMinProfitBps(1). |
| finishTargetWei | `5000000000000000` wei | src/finish-plan.mjs FINISH_TARGET_WEI = 5_000_000_000_000_000n (0.005 ETH), shared with the MIN_SIGNER_ETH default in src/config.ts and signerFloorWei in src/phone-command.ts. FINISH_MAX_SEND_WEI equals it. planFunding requires only sendWei + 21,000 gas when a send is needed, and 0 from the owner when the operator already holds the target. |
| swapFeeTiers | `100, 500, 3000, 10000` hundredths of a bip | src/config.ts SWAP_FEE_TIERS default; the keeper picks the deepest |
| gasLimit | `2500000` gas | src/config.ts GAS_LIMIT default, overridable with GAS_LIMIT |
| swapDeadlineSeconds | `120` seconds | src/prepared.ts SWAP_DEADLINE_SECONDS |
| maxDebtToCoverUsd | `5000000` USD | policy.json, enforced in src/policy.ts and src/caps.ts. Read on 2026-12-11: the page and this spec said 2500 while the file enforced 5000000. |
| maxDailyRepayUsd | `25000000` USD/day | policy.json. Read on 2026-12-11: this said 10000 while the file enforced 25000000. |
| maxGasUsd | `300` USD | policy.json |
| maxDailyGasUsd | `1000` USD/day | policy.json |
| maxGasPriceGwei | `50` gwei | policy.json |
| maxPriorityFeeGwei | `15` gwei | policy.json |
| minProfitOverGasUsd | `0` USD net over gas | policy.json; Chenzo, 2026-12-23 |
| minBonusBps | `300` bps | policy.json |
| maxSlippageBps | `100` bps | policy.json |
| maxFlashFeeBps | `10` bps | policy.json |
| codeBytes | `7678, 7638, 7880, 7385` bytes (v4, v3, v2, v1) | eth_getCode on 2026-12-13 for v4, on 2026-12-11 for v3 and on 2026-12-10 for v2 and v1; the 24,576-byte limit is the EIP-170 ceiling |
| allowedPaths | `16` paths | PathAllowedChanged on v4 from its deployment block 69,192,819 to latest on 2026-12-13: 16 events, 16 distinct keccak256(path) keys, every one true. The log is the measurement; v3 held 14. |
| buildCodeBytes | `7678` bytes (runtime, current source at commit 30aec62) | solc 0.8.26 optimizer 200 on the v4 source at commit 30aec62: FlashLiquidator runtime is 7,678 bytes with keccak256 0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c. Base v4 at block 69,192,819 is also 7,678 bytes but hashes to 0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62, an older hash-only build, so equal size is not a source match. |
| universalCodeBytes | `20110` bytes (FlashLiquidator runtime) | forge build after the m337 forge lint fix, solc 0.8.26 optimizer 200: FlashLiquidator runtime 20,110 B (margin 4,466 B under EIP-170); m344 was 20,081 B; m247 was 19,763 B |
| callbackModuleCodeBytes | `23533` bytes (UniversalCallbacks runtime, deployed in the constructor) | forge build --sizes on 2026-12-21 after the m247 fixes: UniversalCallbacks runtime 23,533 B (margin 1,043 B under EIP-170); its bytecode is part of the FlashLiquidator init code |

`minProfitBps` above is the value read on chain and recorded in the spec. At startup the keeper
and preflight adopt the live value when `PROFIT_FLOOR_BPS` is unset; when it is set they refuse a mismatch.

## Allowed swap paths

| Path | Bytes | `keccak256` key | Allowed on chain |
| --- | --- | --- | --- |
| WETH → USDC, 0.05% | `0x42000000000000000000000000000000000000060001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x6a8ef389f23d2aced2c20a694ef03b44f647041e5a8f063816a72f35c4ac0c4c` | yes |
| USDC → WETH, 0.05% | `0x833589fcd6edb6e08f4c7c32d4f71b54bda029130001f44200000000000000000000000000000000000006` | `0x9038365004cf431a1e77cd9c36a62fb2d056fa3d0c19b94a047c082cc3b21d4d` | yes |
| cbETH → WETH, 0.01% | `0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220000644200000000000000000000000000000000000006` | `0xe421e1f564e67583b2ae6baa2bb9c3d95c02d81ceebaf88003f40c1c828420b5` | yes |
| cbETH → WETH, 0.05% | `0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220001f44200000000000000000000000000000000000006` | `0x719ae1f582e344f37f3bc3d36ca7390e5d4ba43ee7e8c20741f87d4dac3a26c8` | yes |
| USDbC → WETH, 0.05% | `0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca0001f44200000000000000000000000000000000000006` | `0x9d22cd4d37f19a7f688a16a24db25b44e872236de074f470e987fddaf1ca8f02` | yes |
| wstETH → WETH, 0.01% | `0xc1cba3fcea344f92d9239c08c0568f6f2f0ee4520000644200000000000000000000000000000000000006` | `0xf184291e835b993c3ea75f30e4492584a0a56cd4ba93f34b8e55ce7aea7e9d40` | yes |
| weETH → WETH, 0.01% | `0x04c0599ae5a44757c0af6f9ec3b93da8976c150a0000644200000000000000000000000000000000000006` | `0x4d572479588f352d933ade147839ec372925a789caf9f98244422a5c2aa543c8` | yes |
| weETH → WETH, 0.05% | `0x04c0599ae5a44757c0af6f9ec3b93da8976c150a0001f44200000000000000000000000000000000000006` | `0x36c38ebdebea725763ce10aae9c5090dfa381311a0af19d502eec7e6b8d1702a` | no |
| cbBTC → WETH, 0.05% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006` | `0xb08067bb0623bc8adc47590cf8c52ae3b73a522fdd64c1bccd53e012eff15dc9` | yes |
| cbBTC → WETH, 0.3% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb84200000000000000000000000000000000000006` | `0xfd390cd15ceb89ea7328fa8959afd6168297df1762913fb908566ecdb5223270` | yes |
| cbBTC → WETH, 1% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0027104200000000000000000000000000000000000006` | `0x3af653323fba4ea3417bccded7c04eddf2cc2594b73c19463db92b219b091e92` | yes |
| cbBTC → USDC, 0.05% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x6b3ef0a19baaa87bd17512d4db1863ee90a249a389a99a2de4e8d9a143d82b36` | yes |
| cbBTC → USDC, 0.3% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb8833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0xe446a273ba45ccf679dcc3273b199006699ee2dfd4735018c30b98218aea9f44` | yes |
| EURC → USDC, 0.05% | `0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb420001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x13fc78c7b5f5bdb5bdb0162b92847c27f29818f92b138ea976c034d43abe0c79` | yes |
| AAVE → WETH, 0.3% | `0x63706e401c06ac8513145b7687a14804d17f814b000bb84200000000000000000000000000000000000006` | `0x6cb76a9cf6fcbd9a2314ab994beb518798ed4e395640431c9fd126cd4d531f5b` | yes |
| tBTC → cbBTC 0.01% → USDC 0.05% | `0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0xe4129447d63feae881d6f4e95b909a33ce6582f9f3799bba4db6bd108df5101d` | yes |
| tBTC → cbBTC 0.01% → WETH 0.05% | `0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006` | `0xb115d7f87836897322d2f2c57b9859c2223f152a321e5d7a4bccd32e1a024613` | yes |

The contract reverts `PathNotAllowed` for any path whose hash is not allowed. The keeper builds
its path from the deepest of the configured fee tiers, so an owner must allow each tier it can
choose before the keeper uses it.

## Flash-loan providers

`FlashLiquidator`, the universal contract, borrows from eighteen families through one entry point
and one id: `execute` and `liquidateRoute` can be funded by any enabled provider, and the legacy
`liquidate` entry point is Balancer V2 (id 2). Each row below is spec data: the callback it calls back
on, the fee it quotes, who takes the repayment and when, and the check that guards the callback.

| id | family | entry point | callback | fee | repayment | auth check | Base |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 | `flashLoanSimple(receiverAddress, asset, amount, params, referralCode)` | `executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes params)` | premium, quoted by the pool in the callback. 0.05% on Base at block 68,552,098; it is a pool setting, not a constant. | pulled: the pool takes amount + premium with transferFrom after the callback returns, inside flashLoanSimple. The contract approves exactly that and revokes it when the loan call returns. | msg.sender == aavePool AND initiator == address(this) AND the route hash | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, 1933 B |
| 2 | Balancer V2 Vault | `flashLoan(recipient, tokens, amounts, userData)` | `receiveFlashLoan(address[] tokens, uint256[] amounts, uint256[] feeAmounts, bytes userData)` | feeAmounts[0], passed in the callback. 0 today on Base; it must never be assumed zero, because the collector can change it. | checked: the Vault requires amounts + feeAmounts by the end of the callback and checks its own balance before returning. The contract transfers inside the callback. | msg.sender == balancerVault AND the route hash AND amounts[0] == route.amount | `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, 24512 B |
| 3 | Morpho Blue | `flashLoan(token, assets, data)` | `onMorphoFlashLoan(uint256 amount, bytes data)` | none. The interface has no fee parameter. | pulled: Morpho takes the loan with `transferFrom` after the callback returns. The contract approves exactly the amount owed (MOR-04) and revokes the allowance when the loan call returns. | msg.sender == morpho AND the route hash AND amount == route.amount | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb`, 15623 B |
| 4 | Uniswap V3 pool | `flash(recipient, amount0, amount1, data)` | `uniswapV3FlashCallback(uint256 fee0, uint256 fee1, bytes data)` | fee0 or fee1, whichever side is borrowed, quoted in the callback. It is the pool's own fee tier. | checked: the pool requires balanceOf(token) >= before + fee after the callback. The contract transfers inside the callback. | msg.sender == activeProvider AND route.provider == 4 AND the route hash | `0xd0b53D9277642d899DF5C87A3966A349A798F224`, 22142 B |
| 5 | Compound V3 Comet | `flashLoan(receiver, token, amount, data)` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | fee, passed in the callback. 0 today. | pulled: the contract approves amount + fee and revokes the allowance when the loan call returns. The deployed Comet has not been read here, so 'pull' is the interface shape, not a measurement. | msg.sender == activeProvider AND route.provider == 5 AND initiator == address(this) AND the route hash | `0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf`, 1878 B |
| 6 | Euler V2 EVault | `flashLoan(uint256 amount, bytes data) on the vault: no token argument, the vault moves its own asset` | `onFlashLoan(bytes data): one argument, no fee argument, no return value` | none in the callback. A vault hook can add policy or a fee; the vault enforces its own repayment, so a fee it charges is refused there, not here. A hooked vault, or one whose hook cannot be read, is accepted. | checked: the vault requires its own asset balance restored before the callback returns. The contract transfers the amount back inside the callback; it does not approve. | msg.sender == vault, and route.provider == 6, and the route hash | `0xC64FD6138f980a5587412dAC75E04363046aE32E`, 366 B |
| 7 | Spark | `flashLoan(receiverAddress, assets[], amounts[], modes[], onBehalfOf, params, referralCode)` | `executeOperation(address[] assets, uint256[] amounts, uint256[] premiums, address initiator, bytes params) returns bool` | premiums[0], passed in the callback. | pulled: Aave-style, the pool takes amount + premium after the callback. The contract approves exactly that and revokes it. | msg.sender == activeProvider AND route.provider == 7 AND initiator == address(this) AND the route hash | **not on Base** — SparkLend is not deployed on Base. Base carries Spark Savings, which is a deposit product and has no flash loan. The Spark pool's Ethereum address 0xC13e21B648A5Ee794902342038FF3aDAB66BE987 also reads 0 bytes on Base at block 68,552,098. |
| 8 | Uniswap V2 pair | `swap(amount0Out, amount1Out, to, data)` | `uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes data)` | the pair's own fee, recorded per pair by the owner in v2FeeBps. owed = amount * bps / (10000 - bps) + 1. A pair with no recorded fee is refused with BadV2Fee. | checked: the pair checks its k after the callback. The contract transfers inside the callback. | msg.sender == activeProvider AND route.provider == 8 AND sender == address(this) AND the route hash | `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`, 11293 B |
| 9 | Equalizer | `flashLoan(receiver, token, amount, data)` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | fee, passed in the callback. | pulled: approval of amount + fee, revoked when the loan call returns. Unproven: no address was read. | msg.sender == activeProvider AND route.provider == 9 AND initiator == address(this) AND the route hash | **not on Base** — No Equalizer address on Base this tree can name. None was invented. |
| 10 | dYdX Solo Margin | `operate(Info[] accounts, ActionArgs[] actions) — refused before any call` | `callFunction(address sender, Info accountInfo, bytes data) — not implemented, because the family is refused` | not applicable: the family is refused with UnsupportedProvider | not applicable | refused at execute(): UnsupportedProvider(10) | **not on Base** — dYdX Solo Margin is Ethereum-only. 0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e reads 0 bytes on Base. Solo is also refused by UnsupportedProvider: operate needs a market id the Route tuple has no field for. |
| 11 | Maker DssFlash | `flashLoan(receiver, token, amount, data) returns bool` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | none in the interface. | pulled: approval of amount + fee, revoked when the loan call returns. Unproven: no address was read. | msg.sender == activeProvider AND route.provider == 11 AND the route hash. initiator is not checked because DssFlash does not pass this contract there. | **not on Base** — Maker DssFlash is Ethereum-only and has no Base deployment. No address was invented for it. |
| 12 | Aave V3 batch | `flashLoan(receiverAddress, assets, amounts, interestRateModes, onBehalfOf, params, referralCode)` | `executeOperation(address[] assets, uint256[] amounts, uint256[] premiums, address initiator, bytes params)` | premium, quoted by the pool in the callback. 0.05% on the mainnet Pool at block 26,678,256; it is a pool setting, not a constant. | pulled: the pool takes amount + premium with transferFrom after the callback returns. The contract approves exactly that and revokes it when the loan call returns. | msg.sender == pool AND initiator == address(this) AND amounts[0] == route.amount AND the route hash | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, 1933 B |
| 13 | Balancer V3 Vault | `unlock(bytes data)` | `onBalancerV3FlashLoan(bytes data)` | none on the flash loan itself; the Vault settles its own accounting. | pushed: the contract transfers the borrowed amount back to the Vault before returning from unlock. | msg.sender == vault AND the route hash AND the flash tag in the unlock data | `0xbA1333333333a1BA1108E8412f11850A5C319bA9`, 24538 B |
| 14 | Uniswap V4 PoolManager | `unlock(bytes data)` | `unlockCallback(bytes data)` | none: V4 flash accounting charges nothing for the unlock. | settled: take the asset, sync, and settle the principal so every delta nets to zero before the unlock returns. | msg.sender == poolManager AND the route hash AND the flash tag in the unlock data | `0x498581fF718922c3f8e6A244956aF099B2652b2b`, 24009 B |
| 15 | PancakeSwap V2 pair | `swap(amount0Out, amount1Out, to, data)` | `pancakeCall(address sender, uint256 amount0, uint256 amount1, bytes data)` | 0.25% default (25 bps) unless the owner records v2FeeBps for the pair. | checked: the pair checks its k after the callback; the contract transfers principal plus fee inside the callback. | msg.sender == activeProvider AND provider == 15 AND sender == address(this) AND the route hash | **not on Base** — No PancakeSwap V2 pair on Base this tree can name; the Base read at block 73,298,514 on 2026-12-21 found none. None was invented. |
| 16 | PancakeSwap V3 pool | `flash(recipient, amount0, amount1, data)` | `pancakeV3FlashCallback(uint256 fee0, uint256 fee1, bytes data)` | the pool fee tier set by the pool (not a constant). | pushed: the contract transfers principal plus fee0 and fee1 to the pool before the callback returns. | msg.sender == activeProvider AND provider == 16 AND the route hash | **not on Base** — No PancakeSwap V3 pool on Base this tree can name; the Base read at block 73,298,514 on 2026-12-21 found none. None was invented. |
| 17 | DODO pool | `flashLoan(uint256 baseAmount, uint256 quoteAmount, address assetTo, bytes data)` | `DVMFlashLoanCall(address sender, uint256 baseAmount, uint256 quoteAmount, bytes data)` | the pool state fee (pool-specific, not a constant). | pushed: the contract transfers the borrowed base or quote amount back before the callback returns. | msg.sender == activeProvider AND provider == 17 AND sender == address(this) AND the route hash | **not on Base** — No DODO pool on Base this tree can name; the Base read at block 73,298,514 on 2026-12-21 found none. None was invented. |
| 18 | Fluid (Instadapp) | `flashLoan(address token, uint256 amount, bytes data)` | `executeOperation(address token, uint256 amount, uint256 premium, address initiator, bytes params)` | the aggregator quotes the fee in the callback (0 today). | settled: the contract transfers amount + premium to the aggregator at settlement. | msg.sender == activeProvider AND provider == 18 AND the route hash | **not on Base** — No Fluid / Instadapp aggregator address on Base this tree can name; the Base read at block 73,298,514 on 2026-12-21 found none. None was invented. |

- **Aave V3** — The only provider the live v2 liquidator uses.
- **Balancer V2 Vault** — Tokens must be sorted ascending; a one-token loan is trivially sorted. See the Balancer claim below.
- **Uniswap V3 pool** — The WETH/USDC 0.05% pool, returned by the Base factory at the read block. Any pool works if the route names it and it holds the asset.
- **Compound V3 Comet** — baseToken() on this Comet is 0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA, bridged USDbC, not native USDC. A native-USDC route to it is refused with AssetNotOffered.
- **Euler V2 EVault** — eWETH-38 on Base, asset() = WETH at block 68,559,587. The 366 bytes are a beacon proxy, proved on 2026-12-10: the EIP-1967 implementation and admin slots read zero and implementation() reverts, while the beacon slot 0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50 answers 0x7f321498a801a191a93c840750ed637149ddf8d0. That beacon's implementation() is 0x30a9A9654804F1e5b3291a86E83EdeD7cF281618, 23,147 bytes of code, and its bytecode carries selector 0x5296a431, which is flashLoan(uint256,bytes). symbol() on the proxy answers eWETH-38, which is answered by the implementation. So the flash loan on this vault is proved to exist in code, not only as a 366-byte shell. A hookConfig() call on this proxy answered with two zero words, which is why the row says no hook is set; the second word's meaning is unread. eUSDC-77 at 0xffaabc0bfbcec0355129e7653c6f1923ec533b66 (asset USDC) reads zero in that beacon slot and its implementation is not proved.
- **Uniswap V2 pair** — The WETH/USDC pair, from the Base factory 0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6 at the read block.
- **Aave V3 batch** — The same Pool as id 1: the batch entry point is a second way to borrow the same liquidity. Read on Base at block 73,298,514 on 2026-12-21.
- **Balancer V3 Vault** — Read on Base at block 73,298,514 on 2026-12-21.
- **Uniswap V4 PoolManager** — The same PoolManager that carries V4 swap legs. Read on Base at block 73,298,514 on 2026-12-21.
- **PancakeSwap V2 pair** — Wired on Ethereum mainnet; enable it on a chain only after recording the pair in config/chains.
- **PancakeSwap V3 pool** — Wired on Ethereum mainnet; enable it per chain once the pool is in config/chains.
- **DODO pool** — Wired on Ethereum mainnet; enable it per chain once the pool is in config/chains.
- **Fluid (Instadapp)** — Size check is skipped for this family: the aggregator holds no tokens of its own and borrows from its routes.

Code sizes and the assets behind them were read on Base at block 73,298,514 on 2026-12-21; the older 2026-12-10 reads of ids 1 to 11 agreed.
A row marked not on Base is a family with no address this tree can name, not a guess at one.
`npm run check:spec` fails when a row loses its address or its not-on-Base line.

## Recorded claims

Facts from outside this tree that the code depends on. Each carries its source and the date it
was read, so a later edit that contradicts one has to change this table too.

| Claim | Source | Read |
| --- | --- | --- |
| Balancer V2 flash loans: Vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8. Entry flashLoan(recipient, tokens, amounts, userData); callback receiveFlashLoan(tokens, amounts, feeAmounts, userData). The recipient must repay amounts + feeAmounts by the end of the callback. Tokens must be sorted ascending. The fee is 0 today; feeAmounts is passed and must never be assumed zero. | docs-v2.balancer.fi/reference/contracts/flash-loans.html | 2026-12-10 |
| On 3 November 2025 more than $100M was drained from Balancer v2 across nine chains, by a rounding-direction error in Stable Math reached through Composable Stable Pools. Balancer v3 was not affected. | blog.trailofbits.com, 2025-11-07 | 2026-12-10 |
| Measured on Base at block 68,556,106: the Balancer V2 Vault at 0xBA12222222228d8Ba445958a75a0704d566BF2C8 holds 49,378.57 USDC and 22.2248 WETH. That balance is the real ceiling on any single Balancer-financed loan. | mainnet.base.org eth_call balanceOf at block 68,556,106 | 2026-12-10 |

## Unmeasured

These are named gaps, not estimates. No number is written for them until one is measured.

- **The share of Base liquidations v2 can reach** — The 58.4% / 16.7% / 99-per-month figures in docs/PROFIT-AUDIT-REAL.md and docs/MAKE-A-TRADE.md were computed against v1's floor unit. Re-running `npm run make:trade` over 30 days of logs is the only way to replace them.
- **Gas used by a passing v2 liquidation** — v2 has never executed one. The 2,500,000 limit in src/config.ts is a ceiling from v1 measurements, not a v2 figure.
- **Whether the v2 source is verified on Basescan and matches a committed source** — No. Base v2 returned Contract source code not verified on Basescan on 2026-12-10. Read on 2026-12-18 at Base block 71,913,681 (05:51:51Z): 7,880 bytes, keccak256 0x56b94b1c611c3eb14f8f99ac4878eac3275cbe3a90c3004f9c46560de3b0e336; none of the 11 FlashLiquidator.sol commits at 30aec62 (d50f872 back to b45ba7b) compiled with solc 0.8.26 optimizer 200 hashes to that value, so the source is unverified.
- **The deployed v2 artifact's ABI** — v2 at 0x931aD295eB52c2FBA8d54119849B07A2BC01E083 returns Contract source code not verified on Basescan (checked 2026-12-10), and no committed source matches: read on 2026-12-18 at Base block 71,913,681, the code is 7,880 bytes with keccak256 0x56b94b1c611c3eb14f8f99ac4878eac3275cbe3a90c3004f9c46560de3b0e336, and all 11 FlashLiquidator.sol commits at 30aec62 (d50f872 back to b45ba7b) fail to reproduce it under solc 0.8.26 optimizer 200. Searched: `git log --all -S setPathAllowed` and `git grep setPathAllowed` over every reachable commit return only docs/CHANGELOG.md and docs/CONFORMANCE.md; no file under src/, scripts/, tests/ or fixtures/ holds a setPathAllowed, allowedPath or collateralValue ABI. So the ABI here is v1's and the drift check holds it to v1's artifact; the v2 source is unverified.

## How to re-derive this page

```bash
npm run compile:contract   # writes the artifact the ABI is read from
npm run docs:gen           # rewrites this page and docs/ERRORS.md
npm run check:spec         # fails when either page, the ABI or an address has drifted
```
