# API reference — `FlashLiquidator`, addresses and limits

> **Generated — do not edit.** Written by `scripts/docs-gen.ts` from `spec/keeper.spec.json` (spec version 1, updated 2026-12-10). Change the spec, run `npm run docs:gen`, and commit the output. `npm run check:spec` fails when this file is stale.

The contract on Base (chain id 8453). Every signature below is read from the compiled artifact named in the spec; the descriptions are spec data.

## Addresses

| Role | Address | State | Chain | First seen (UTC), or the file that names it | Block |
| --- | --- | --- | --- | --- | --- |
| v2 — live | `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` | live | 8453 | 2026-12-10T05:09:52Z | 68445086 |
| v1 — superseded | `0x1d8030e69E9f356e1c747D00C70371989D835f12` | superseded, still unpaused | 8453 | 2026-12-09T08:43:38Z | 68077215 |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | external | 8453 | src/config.ts DEFAULTS.pool | — |
| AaveProtocolDataProvider | `0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac` | external | 8453 | src/config.ts DEFAULTS.dataProvider | — |
| AaveOracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | external | 8453 | src/config.ts DEFAULTS.oracle | — |
| Uniswap SwapRouter02 | `0x2626664c2603336E57B271c5C0b26F421741e481` | external | 8453 | src/config.ts DEFAULTS.swapRouter | — |
| Uniswap V3 factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | external | 8453 | src/config.ts DEFAULTS.swapFactory | — |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | external | 8453 | contracts/FlashLiquidator.sol constructor argument, scripts/deploy.ts BALANCER_VAULT | — |
| WETH | `0x4200000000000000000000000000000000000006` | external | 8453 | src/config.ts DEFAULTS.weth | — |
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | external | 8453 | src/flash.ts and tests/flash.test.ts, native USDC on Base | — |

Addresses were read from Base (8453) on 2026-12-10 with eth_getCode, owner(), operator(), minProfitBps(), paused() and allowedPath(). `npm run verify:contract -- --address 0x…` re-reads the code and compares it with the source; that needs an RPC and is not part of the offline check.

## Constructor

Both roles are arguments, so the key that signs the deploy becomes neither the owner nor the operator.

| Argument | Type | Meaning |
| --- | --- | --- |
| `owner_` | `address` | Cold owner: may pause, set the operator, set the floor and rescue dust. It cannot redirect a liquidation's profit. |
| `operator_` | `address` | Hot keeper key: may call liquidate. Must differ from owner_. |
| `vault_` | `address` | Balancer V2 Vault the flash loan comes from. |
| `pool_` | `address` | Aave V3 Pool that holds the position. |
| `router_` | `address` | Uniswap SwapRouter02 that sells the seized collateral. |
| `oracle_` | `address` | AaveOracle, used only to price the floor on v1 and by the keeper's view. |
| `minProfitBps_` | `uint256` | 0..10000. Refused above 10000. |

**Reverts:** `ZeroAddress`, `BadRoles`, `BadBps`

The owner is immutable: a wrong owner_ cannot be repaired after the deploy.

## Functions

### `liquidate(Params p)`

Entry point. Requests the flash loan; the liquidation, the swap and the repayment all happen in the Balancer callback, in the same transaction.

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

### `minProfitBps()`

The on-chain profit floor in basis points. The keeper reads this at startup and refuses to run when it differs from PROFIT_FLOOR_BPS.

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

Balancer Vault callback. Re-checks three things — the Vault called, the payload hash is the one this contract set, the contract is not paused — then liquidates, swaps, repays the Vault and sends the rest to the owner.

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

### `rescueToken(address token, address to, uint256 amount)`

Returns an ERC-20 stranded in the contract. Nothing should be stranded: profit leaves in the same transaction as the liquidation.

- Signature: `rescueToken(address,address,uint256)`
- Mutability: nonpayable
- Returns: nothing
- Callable by: the owner

| Input | Type | Meaning |
| --- | --- | --- |
| `token` | `address` | ERC-20 to move. |
| `to` | `address` | Recipient. The zero address is refused. |
| `amount` | `uint256` | Amount in the token's own units. |

**Reverts:** `NotOwner`, `ZeroAddress`, `TransferFailed`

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

### `setMinProfitBps(uint256 minProfitBps_)`

Sets the on-chain profit floor. On this contract the unit is basis points of the seized collateral's oracle value, not of the debt.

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
| `MinProfitBpsChanged(uint256)` | setMinProfitBps succeeded. | minProfitBps |
| `OperatorChanged(address)` | setOperator succeeded. | operator (indexed) |
| `PausedChanged(bool)` | setPaused succeeded. | paused |
| `Rescued(address,address,uint256)` | rescueToken moved a token out. | token (indexed), to (indexed), amount |

## Numbers

| What | Value | Where it comes from |
| --- | --- | --- |
| chainId | `8453` | Base mainnet; every send path refuses another chain |
| minProfitBps | `300` | v2 minProfitBps(), read on chain 2026-12-10 |
| profitFloorDefaultBps | `300` | src/config.ts DEFAULT_PROFIT_FLOOR_BPS, overridable with PROFIT_FLOOR_BPS |
| swapFeeTiers | `100, 500, 3000, 10000` hundredths of a bip | src/config.ts SWAP_FEE_TIERS default; the keeper picks the deepest |
| gasLimit | `2500000` gas | src/config.ts GAS_LIMIT default, overridable with GAS_LIMIT |
| swapDeadlineSeconds | `120` seconds | src/prepared.ts SWAP_DEADLINE_SECONDS |
| maxDebtToCoverUsd | `2500` USD | policy.json, enforced in src/policy.ts |
| maxDailyRepayUsd | `10000` USD/day | policy.json |
| maxGasUsd | `60` USD | policy.json |
| maxDailyGasUsd | `300` USD/day | policy.json |
| maxGasPriceGwei | `50` gwei | policy.json |
| maxPriorityFeeGwei | `15` gwei | policy.json |
| minNetProfitUsd | `5` USD | policy.json |
| minBonusBps | `300` bps | policy.json |
| maxSlippageBps | `100` bps | policy.json |
| maxFlashFeeBps | `10` bps | policy.json |
| codeBytes | `7880, 7385` bytes (v2, v1) | eth_getCode on 2026-12-10; the 24,576-byte limit is the EIP-170 ceiling |

`minProfitBps` above is the value read on chain and recorded in the spec. The keeper reads the
live value at startup and refuses to run when it differs from `PROFIT_FLOOR_BPS`.

## Allowed swap paths

| Path | Bytes | `keccak256` key | Allowed on chain |
| --- | --- | --- | --- |
| WETH → USDC, 0.05% | `0x42000000000000000000000000000000000000060001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x6a8ef389f23d2aced2c20a694ef03b44f647041e5a8f063816a72f35c4ac0c4c` | yes |
| USDC → WETH, 0.05% | `0x833589fcd6edb6e08f4c7c32d4f71b54bda029130001f44200000000000000000000000000000000000006` | `0x9038365004cf431a1e77cd9c36a62fb2d056fa3d0c19b94a047c082cc3b21d4d` | yes |

The contract reverts `PathNotAllowed` for any path whose hash is not allowed. The keeper builds
its path from the deepest of the configured fee tiers, so an owner must allow each tier it can
choose before the keeper uses it.

## Unmeasured

These are named gaps, not estimates. No number is written for them until one is measured.

- **The share of Base liquidations v2 can reach** — The 58.4% / 16.7% / 99-per-month figures in docs/PROFIT-AUDIT-REAL.md and docs/MAKE-A-TRADE.md were computed against v1's floor unit. Re-running `npm run make:trade` over 30 days of logs is the only way to replace them.
- **Gas used by a passing v2 liquidation** — v2 has never executed one. The 2,500,000 limit in src/config.ts is a ceiling from v1 measurements, not a v2 figure.
- **Whether the v2 source is verified on Basescan** — Not read from here. The bytecode is 7,880 bytes on chain; source verification is a separate website step and is not proved by it.
- **The deployed v2 artifact's ABI** — The ABI in this spec comes from contracts/FlashLiquidator.sol, the v1 source in this tree. v2 lives in the audit tree; its ABI differs by setPathAllowed, allowedPath and collateralValue, so this reference describes v1's call surface, which is the one the keeper uses.

## How to re-derive this page

```bash
npm run compile:contract   # writes the artifact the ABI is read from
npm run docs:gen           # rewrites this page and docs/ERRORS.md
npm run check:spec         # fails when either page, the ABI or an address has drifted
```
