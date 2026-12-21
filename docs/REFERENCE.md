# API reference — `FlashLiquidator`, addresses and limits

> **Generated — do not edit.** Written by `scripts/docs-gen.ts` from `spec/keeper.spec.json` (spec version 37, updated 2026-12-21). Change the spec, run `npm run docs:gen`, and commit the output. `npm run check:spec` fails when this file is stale.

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
| AaveProtocolDataProvider | `0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac` | external | 8453 | src/config.ts DEFAULTS.dataProvider | — |
| AaveOracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | external | 8453 | src/config.ts DEFAULTS.oracle | — |
| Uniswap SwapRouter02 | `0x2626664c2603336E57B271c5C0b26F421741e481` | external | 8453 | src/config.ts DEFAULTS.swapRouter | — |
| Uniswap V3 factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | external | 8453 | src/config.ts DEFAULTS.swapFactory | — |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | external | 8453 | contracts/FlashLiquidator.sol constructor argument, scripts/deploy.ts BALANCER_VAULT | — |
| WETH | `0x4200000000000000000000000000000000000006` | external | 8453 | src/config.ts DEFAULTS.weth | — |
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | external | 8453 | src/flash.ts and tests/flash.test.ts, native USDC on Base | — |

The active contract is the deployed Ethereum mainnet FlashLiquidator 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, deployed 2026-12-13 at block 26,624,213; readiness is FAIL 35/40 on 2026-12-17, so no live send has happened. Base is not live; its v4 deployment 0xb157626af1AFC4438222895540Fad665D97C807d is kept as an older hash-only build. Read on Base at block 71,913,681 (2026-12-18T05:51:51Z): v4 is 7,678 bytes with keccak256(code) 0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62, which matches data/executor-deployment.json; the current source at commit 30aec62 (contracts/FlashLiquidator.sol last changed in d50f872, 2026-12-11T09:05:33Z) compiles with solc 0.8.26 optimizer 200 to 7,678 bytes with keccak256 0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c, so v4 is an older hash-only build and its source is not proved against this tree. Earlier Base deployments were read at the same block: v3 7,638 bytes, v2 7,880 bytes with keccak256 0x56b94b1c611c3eb14f8f99ac4878eac3275cbe3a90c3004f9c46560de3b0e336 and no committed source matches it among the 11 commits at 30aec62 (d50f872 back to b45ba7b), so Base v2 source is unverified; v1 7,385 bytes. `npm run verify:contract -- --address 0x…` re-reads the code and compares it with the source; that needs an RPC and is not part of the offline check.

## Constructor

Both roles are arguments, so the key that signs the deploy becomes neither the owner nor the operator.

| Argument | Type | Meaning |
| --- | --- | --- |
| `owner_` | `address` | Cold owner: may pause, set the operator, set the floor and rescue dust. It cannot redirect a liquidation's profit. |
| `operator_` | `address` | Hot keeper key: may call liquidate. Must differ from owner_. |
| `vault_` | `address` | Balancer V2 Vault the flash loan comes from. |
| `pool_` | `address` | Aave V3 Pool that holds the position. |
| `router_` | `address` | Uniswap SwapRouter02 that sells the seized collateral. |
| `oracle_` | `address` | AaveOracle. Kept so the constructor and the keeper view keep their shape; the floor no longer reads a price. |
| `minProfitBps_` | `uint256` | 0..10000. Refused above 10000. |

**Reverts:** `ZeroAddress`, `BadRoles`, `BadBps`

The owner is immutable: a wrong owner_ cannot be repaired after the deploy. The router is seeded as the one allowed swap target.

## Functions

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

### `liquidate(Params p)`

Entry point. Requests the flash loan; the liquidation, the swap and the repayment all happen in the Balancer callback, in the same transaction. The swap path must be one the owner allowed, and the profit floor is a share of the debt the Pool repaid.

- Signature: `liquidate((address,address,address,uint256,bytes,uint256))`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner or the operator, while the contract is unpaused, with an unexpired deadline

| Input | Type | Meaning |
| --- | --- | --- |
| `p` | `tuple(address,address,address,uint256,bytes,uint256)` | The request: collateral asset, debt asset, user, debt to cover, packed swap path and deadline. It is ABI-encoded into the flash-loan userData, so the Vault returns it unchanged. |

**Reverts:** `NotOperator`, `Paused`, `DeadlineExpired`, `NotProfitable`, `BadPrice`, `BadDecimals`, `ApproveFailed`, `TransferFailed`

See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.

**Emits:** `Liquidated`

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

### `receiveFlashLoan(address[] , uint256[] amounts, uint256[] feeAmounts, bytes userData)`

Balancer Vault callback. Re-checks three things — the Vault called, the payload hash is the one this contract set, the contract is not paused — then checks the arguments describe the loan this contract asked for, liquidates, swaps on an allowed path, repays the Vault and sends the rest to the owner.

- Signature: `receiveFlashLoan(address[],uint256[],uint256[],bytes)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the Balancer V2 Vault only, in a flash loan started by liquidate

| Input | Type | Meaning |
| --- | --- | --- |
| `arg0` | `address[]` | The token list the Vault lent, ignored: the request is in userData. |
| `amounts` | `uint256[]` | The amounts lent. Element 0 is the debt asset, repaid from the seized collateral. |
| `feeAmounts` | `uint256[]` | The Vault's fee, added to what must be returned. |
| `userData` | `bytes` | The ABI-encoded Params from liquidate. keccak256(userData) must equal pending. |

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

### `vault()`

The Balancer V2 Vault, set at construction and immutable.

- Signature: `vault()`
- Mutability: view
- Returns: address
- Callable by: anyone

**Reverts:** none of its own

**Emits:** nothing

## Events

| Event | Fires when | Fields |
| --- | --- | --- |
| `Liquidated(address,address,address,uint256,uint256,uint256,uint256)` | A liquidation settled: the loan was repaid and the rest was sent to the owner. The keeper counts a send as failed when this event is absent. | user (indexed), debtAsset (indexed), collateralAsset (indexed), debtCovered, collateralSeized, flashFee, profit |
| `MaxGasPriceChanged(uint256)` | setMaxGasPrice runs. It records the new gas-price cap. | maxGasPrice |
| `MaxLoanChanged(address,uint256)` | setMaxLoan runs. It records the asset and the new cap. | asset (indexed), cap |
| `MinProfitBpsChanged(uint256)` | setMinProfitBps succeeded. | minProfitBps |
| `OperatorChanged(address)` | setOperator succeeded. | operator (indexed) |
| `PathAllowedChanged(bytes32,bool)` | setPathAllowed runs. It records the hash and the new state, so the allowed list can be rebuilt from logs. | pathHash (indexed), allowed |
| `PausedChanged(bool)` | setPaused succeeded. | paused |
| `Rescued(address,address,uint256)` | rescueToken moved a token out. | token (indexed), to (indexed), amount |
| `SwapTargetAllowedChanged(address,bool)` | setSwapTarget runs. It records the contract and the new state. | target (indexed), allowed |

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
| minProfitOverGasUsd | `0.01` USD net over gas | policy.json; Chenzo, 2026-12-17 22:29 PT |
| minBonusBps | `300` bps | policy.json |
| maxSlippageBps | `100` bps | policy.json |
| maxFlashFeeBps | `10` bps | policy.json |
| codeBytes | `7678, 7638, 7880, 7385` bytes (v4, v3, v2, v1) | eth_getCode on 2026-12-13 for v4, on 2026-12-11 for v3 and on 2026-12-10 for v2 and v1; the 24,576-byte limit is the EIP-170 ceiling |
| allowedPaths | `16` paths | PathAllowedChanged on v4 from its deployment block 69,192,819 to latest on 2026-12-13: 16 events, 16 distinct keccak256(path) keys, every one true. The log is the measurement; v3 held 14. |
| buildCodeBytes | `7678` bytes (runtime, current source at commit 30aec62) | solc 0.8.26 optimizer 200 on current source at commit 30aec62: FlashLiquidator runtime is 7,678 bytes with keccak256 0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c. Base v4 at block 69,192,819 is also 7,678 bytes but hashes to 0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62, an older hash-only build, so equal size is not a source match. |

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

`RouteExecutor`, the second contract in this file, borrows from eleven families through one
entry point and one id. Each row below is spec data: the callback it calls back on, the fee it
quotes, who takes the repayment and when, and the check that guards the callback.

| id | family | entry point | callback | fee | repayment | auth check | Base |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 | `flashLoanSimple(receiverAddress, asset, amount, params, referralCode)` | `executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes params)` | premium, quoted by the pool in the callback. 0.05% on Base at block 68,552,098; it is a pool setting, not a constant. | pulled: the pool takes amount + premium with transferFrom after the callback returns, inside flashLoanSimple. The contract approves exactly that and revokes it when the loan call returns. | msg.sender == aavePool AND initiator == address(this) AND the route hash | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, 1933 B |
| 2 | Balancer V2 Vault | `flashLoan(recipient, tokens, amounts, userData)` | `receiveFlashLoan(address[] tokens, uint256[] amounts, uint256[] feeAmounts, bytes userData)` | feeAmounts[0], passed in the callback. 0 today on Base; it must never be assumed zero, because the collector can change it. | checked: the Vault requires amounts + feeAmounts by the end of the callback and checks its own balance before returning. The contract transfers inside the callback. | msg.sender == balancerVault AND the route hash AND amounts[0] == route.amount | `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, 24512 B |
| 3 | Morpho Blue | `flashLoan(token, assets, data)` | `onMorphoFlashLoan(uint256 amount, bytes data)` | none. The interface has no fee parameter. | pulled: Morpho takes the loan with `transferFrom` after the callback returns. The contract approves exactly the amount owed (MOR-04) and revokes the allowance when the loan call returns. | msg.sender == morpho AND the route hash AND amount == route.amount | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb`, 15623 B |
| 4 | Uniswap V3 pool | `flash(recipient, amount0, amount1, data)` | `uniswapV3FlashCallback(uint256 fee0, uint256 fee1, bytes data)` | fee0 or fee1, whichever side is borrowed, quoted in the callback. It is the pool's own fee tier. | checked: the pool requires balanceOf(token) >= before + fee after the callback. The contract transfers inside the callback. | msg.sender == activeProvider AND route.provider == 4 AND the route hash | `0xd0b53D9277642d899DF5C87A3966A349A798F224`, 22142 B |
| 5 | Compound V3 Comet | `flashLoan(receiver, token, amount, data)` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | fee, passed in the callback. 0 today. | pulled: the contract approves amount + fee and revokes the allowance when the loan call returns. The deployed Comet has not been read here, so 'pull' is the interface shape, not a measurement. | msg.sender == activeProvider AND route.provider == 5 AND initiator == address(this) AND the route hash | `0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf`, 1878 B |
| 6 | Euler V2 EVault | `flashLoan(uint256 amount, bytes data) on the vault: no token argument, the vault moves its own asset` | `onFlashLoan(bytes data): one argument, no fee argument, no return value` | none in the callback. A vault hook can add policy or a fee, so a vault whose hookConfig() names a hook is refused with HookConfigured, and one whose hook cannot be read is refused with HookUnreadable. | checked: the vault requires its own asset balance restored before the callback returns. The contract transfers the amount back inside the callback; it does not approve. | msg.sender == vault, and route.provider == 6, and the route hash | `0xC64FD6138f980a5587412dAC75E04363046aE32E`, 366 B |
| 7 | Spark | `flashLoan(receiverAddress, assets[], amounts[], modes[], onBehalfOf, params, referralCode)` | `executeOperation(address[] assets, uint256[] amounts, uint256[] premiums, address initiator, bytes params) returns bool` | premiums[0], passed in the callback. | pulled: Aave-style, the pool takes amount + premium after the callback. The contract approves exactly that and revokes it. | msg.sender == activeProvider AND route.provider == 7 AND initiator == address(this) AND the route hash | **not on Base** — SparkLend is not deployed on Base. Base carries Spark Savings, which is a deposit product and has no flash loan. The Spark pool's Ethereum address 0xC13e21B648A5Ee794902342038FF3aDAB66BE987 also reads 0 bytes on Base at block 68,552,098. |
| 8 | Uniswap V2 pair | `swap(amount0Out, amount1Out, to, data)` | `uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes data)` | the pair's own fee, recorded per pair by the owner in v2FeeBps. owed = amount * bps / (10000 - bps) + 1. A pair with no recorded fee is refused with BadV2Fee. | checked: the pair checks its k after the callback. The contract transfers inside the callback. | msg.sender == activeProvider AND route.provider == 8 AND sender == address(this) AND the route hash | `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`, 11293 B |
| 9 | Equalizer | `flashLoan(receiver, token, amount, data)` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | fee, passed in the callback. | pulled: approval of amount + fee, revoked when the loan call returns. Unproven: no address was read. | msg.sender == activeProvider AND route.provider == 9 AND initiator == address(this) AND the route hash | **not on Base** — No Equalizer address on Base this tree can name. None was invented. |
| 10 | dYdX Solo Margin | `operate(Info[] accounts, ActionArgs[] actions) — refused before any call` | `callFunction(address sender, Info accountInfo, bytes data) — not implemented, because the family is refused` | not applicable: the family is refused with UnsupportedProvider | not applicable | refused at execute(): UnsupportedProvider(10) | **not on Base** — dYdX Solo Margin is Ethereum-only. 0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e reads 0 bytes on Base. Solo is also refused by UnsupportedProvider: operate needs a market id the Route tuple has no field for. |
| 11 | Maker DssFlash | `flashLoan(receiver, token, amount, data) returns bool` | `onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes data) returns bytes32` | none in the interface. | pulled: approval of amount + fee, revoked when the loan call returns. Unproven: no address was read. | msg.sender == activeProvider AND route.provider == 11 AND the route hash. initiator is not checked because DssFlash does not pass this contract there. | **not on Base** — Maker DssFlash is Ethereum-only and has no Base deployment. No address was invented for it. |

- **Aave V3** — The only provider the live v2 liquidator uses.
- **Balancer V2 Vault** — Tokens must be sorted ascending; a one-token loan is trivially sorted. See the Balancer claim below.
- **Uniswap V3 pool** — The WETH/USDC 0.05% pool, returned by the Base factory at the read block. Any pool works if the route names it and it holds the asset.
- **Compound V3 Comet** — baseToken() on this Comet is 0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA, bridged USDbC, not native USDC. A native-USDC route to it is refused with AssetNotOffered.
- **Euler V2 EVault** — eWETH-38 on Base, asset() = WETH at block 68,559,587. The 366 bytes are a beacon proxy, proved on 2026-12-10: the EIP-1967 implementation and admin slots read zero and implementation() reverts, while the beacon slot 0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50 answers 0x7f321498a801a191a93c840750ed637149ddf8d0. That beacon's implementation() is 0x30a9A9654804F1e5b3291a86E83EdeD7cF281618, 23,147 bytes of code, and its bytecode carries selector 0x5296a431, which is flashLoan(uint256,bytes). symbol() on the proxy answers eWETH-38, which is answered by the implementation. So the flash loan on this vault is proved to exist in code, not only as a 366-byte shell. A hookConfig() call on this proxy answered with two zero words, which is why the row says no hook is set; the second word's meaning is unread. eUSDC-77 at 0xffaabc0bfbcec0355129e7653c6f1923ec533b66 (asset USDC) reads zero in that beacon slot and its implementation is not proved.
- **Uniswap V2 pair** — The WETH/USDC pair, from the Base factory 0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6 at the read block.

Code sizes and the assets behind them were read on Base at block 68,552,098 on 2026-12-10.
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
