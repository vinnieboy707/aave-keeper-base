# m355 deep contract audit: Chenzo's contracts and live deployments (2026-12-25)

[← docs map](../INDEX.md) · [repo contract](../UNIVERSAL-CONTRACT.md) · [liquidation requirements](../LIQUIDATION.md) · [prior contract audit 2026-12-20](contract-audit-2026-12-20.md) · [contract faults 2026-12-21](contract-faults-2026-12-21.md)

Read-only audit for task m355. **No contract was changed, no transaction was signed or sent, no money moved, and no key value was printed.** Every live number below is a read made in this session. All times are America/Los_Angeles (PST, UTC-8 on 2026-12-25). Where a read failed it is marked **FAILED**, never zero. Where an explorer page had no verified source, the source state is marked **not verified** and no storage layout is invented from memory.

## 1. Method and sources

| Source | What was read | Read time (PST) |
| --- | --- | --- |
| `contracts/FlashLiquidator.sol` (repo, 2,235 lines) | Full source: `UniversalLiquidatorBase`, `UniversalCallbacks`, `FlashLiquidator` | 2026-12-25 (file read) |
| `contracts/UniversalExecutor.sol` (repo, 654 lines) | Full source: retired multi-provider executor | 2026-12-25 (file read) |
| `docs/verification/flash-liquidator.standard-input.json` | Stored Standard JSON source for the 7,678-byte mainnet build (66,781 source bytes) | 2026-12-25 (file read) |
| `docs/audit/contract-audit-2026-12-20.md`, `contract-faults-2026-12-21.md`, `m352-contract-completeness-2026-12-24.md`, `data/mainnet-deployment.json`, `data/executor-deployment.json`, `data/contract-connections-2026-12-23.json` | Prior findings, hashes and blocks | 2026-12-25 (file read) |
| Etherscan V2 `getsourcecode` (single `ETHERSCAN_API_KEY`, never printed) | chain 1 `0xeD36…C0Fa`, chain 42161 `0x3183…D076`, chain 8453 `0xb157…807d`, chain 1 Aave Pool and implementation, Spark Pool and implementation, DssFlash | 2026-12-25 11:38:05–11:43 PST (19:38–19:43 UTC) |
| Etherscan V2 `getcontractcreation` | chain 1 `0xeD36…C0Fa`, chain 1 Aave implementation `0x4295…2fcb`, chain 42161 `0x3183…D076`, chain 8453 `0xb157…807d` | 2026-12-25 11:45 PST (19:45 UTC) |
| PublicNode JSON-RPC: `ethereum-rpc.publicnode.com`, `base-rpc.publicnode.com`, `arbitrum-one-rpc.publicnode.com` | `eth_blockNumber`, `eth_getCode`, `eth_getStorageAt`, `eth_getBalance`, `eth_getTransactionCount`, `eth_call` | 2026-12-25 11:39:50–11:45:57 PST (19:39:50–19:45:57 UTC) |

### 1.1 Reads that failed (FAILED, not zero)

| Read | Target | Result | Substitute used |
| --- | --- | --- | --- |
| Etherscan V2 `getsourcecode` on Base (chainid 8453) | `0xb157626af1AFC4438222895540Fad665D97C807d` | **FAILED**: `NOTOK Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage.` | `eth_getCode` and `eth_call` on `base-rpc.publicnode.com`; Basescan URL named, source state not verified |
| Etherscan V2 `getcontractcreation` on Base (chainid 8453) | `0xb157626af1AFC4438222895540Fad665D97C807d` | **FAILED** with the same free-plan message | Deployment block 69,192,819 and tx from repository record `docs/LIQUIDATION.md` (read 2026-12-13), marked as repository record not a fresh explorer read |
| Etherscan V2 `getsourcecode` on chain 1 | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `status 1 OK`, `ContractName` empty, `SourceCode` empty — **not verified** | Repository Standard JSON `docs/verification/flash-liquidator.standard-input.json`; runtime hash matches live bytecode |
| Etherscan V2 `getsourcecode` on chain 42161 | `0x31837899Aa8e17a5EF802A17e86149216545D076` | `status 1 OK`, `ContractName` empty, `SourceCode` empty — **not verified** | None. Bytecode read only; no source, so functions and storage of the live Arbitrum contract are marked unverified |
| `eth_call` getters absent on live contracts | `treasury()`, `coinbaseBribeBps()`, `maxGasPrice()`, `morpho()`, `poolManager()`, `v3Factory()`, `weth()`, `swapFee()` on mainnet/Base/Aribtrum older builds; `operator()`, `vault()`, `pool()`, `router()`, `oracle()`, `minProfitBps()`, `pending()` on Arbitrum | `execution reverted` | These getters do not exist in the older builds; recorded as absent, not zero |
| `toll()` on DssFlash `0x6074…04FA` | call returned `execution reverted` | Verified source shows the live DssFlash V1 has no `toll()`; `flashFee` returns `0` and `max` is `5e26` wei DAI | Etherscan verified DssFlash source, read 2026-12-25 11:43 PST |

## 2. Live deployment inventory

Live read block and time: Ethereum block **26,709,543** at 2026-12-25 11:45:57 PST (19:45:57 UTC); Base block **75,187,840** at 11:45 PST; Arbitrum block **536,673,212** at 11:45 PST. `eth_getCode` keccak was computed on the bytes returned in this session.

| Contract | Chain id | Address | Runtime bytes | Runtime keccak256 | Verified source on explorer | Creation (fresh explorer read) | Live state (fresh reads) |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `FlashLiquidator` (older single-path build) | 1 Ethereum | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | 7,678 | `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | **No** — Etherscan source empty; matches repo Standard JSON source byte-for-byte per `docs/verification/check-source.mjs` record | Creator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, tx `0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433`, block `26,624,213` | `owner()` `0xbdf5…407a`; `operator()` `0x7e0E…350f`; `minProfitBps()` **1**; `paused()` false; `pending()` 0 |
| `RouteExecutor` (older 4-argument build) | 42161 Arbitrum | `0x31837899Aa8e17a5EF802A17e86149216545D076` | 13,436 | `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a` | **No** — Arbiscan source empty; solc metadata tail 0.8.24; does not match repo source | Creator `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, tx `0x393f3a92b97cfeeea8ae3f94897dda361eb91de6bf5d295ea4769ef42fe5ef67`, block `527,701,563` | `owner()` `0xbdf5…407a`; `paused()` false; `operator()` / `minProfitBps()` revert (absent) |
| Base v4 `FlashLiquidator` (older build) | 8453 Base | `0xb157626af1AFC4438222895540Fad665D97C807d` | 7,678 | `0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62` | **No** — Etherscan Base FAILED (paid plan); Basescan page not read; code hash is not the mainnet hash and not the current source hash | Repository record: block 69,192,819, tx `0xdeeb20be…efd4` (read 2026-12-13) | `owner()` `0xbdf5…407a`; `operator()` `0x7e0E…350f`; `minProfitBps()` 10; `paused()` false |
| Base v2 (the repo `fl-v2` lineage) | 8453 Base | `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` | 7,880 | not captured in this session | **No** (same Base Etherscan FAILED) | Repository record block 71,913,681 (2026-12-18) | `owner()` `0xbdf5…407a`; `operator()` `0xB2B3…13A0` (old operator); `minProfitBps()` 10; `paused()` false |
| Base v3 (superseded) | 8453 Base | `0xe6d0…e2ee` | 7,638 | not captured in this session | **No** | Repository record only | `owner()` `0xbdf5…407a`; `operator()` `0xB2B3…13A0`; `minProfitBps()` 10; `paused()` false |
| Base v1 (history) | 8453 Base | `0x1d8030e69E9f356e1c747D00C70371989D835f12` | 7,385 | not captured in this session | **No** | Repository record only | `owner()` `0xbdf5…407a`; `operator()` `0xB2B3…13A0`; `minProfitBps()` 500; `paused()` false |
| Predicted Base universal deploy address | 8453 Base | `0x112099031934f552a4e97c25e7f1746b02e89d91` | 0 (`0x`) | n/a | n/a | none — not deployed | no code, not a contract |

**Name check for “Base fl-v2 live”.** No contract in this repo or its config is named `fl-v2`. `fl-v2` is a separate public repository holding a 76-byte README and `dist/fl-v2.zip` (valuation record `docs/CODEBASE-VALUATION-2026-12-20.md`). The Base deployment history in `spec/keeper.spec.json` is: v1 `0x1d80…5f12`, v2 `0x931a…E083`, v3 `0xe6d0…e2ee`, v4 `0xb157…807d`. The live Base v2 contract (`0x931a…E083`, 7,880 bytes) is audited below as the `fl-v2` lineage target; the live Base v4 contract (`0xb157…807d`) is audited in its own section as the task's named Base v4. The Base universal deploy predicted at `0x1120…9d91` from operator nonce 1 was checked and holds 0 bytes at block 75,186,320.

## 3. Roles and wallets across the three EVM chains

Read at 2026-12-25 11:40:37 PST (19:40:37 UTC), blocks: Ethereum 26,709,516; Base 75,186,320; Arbitrum 536,672,313. `eth_getCode` bytes and `eth_getBalance` wei are fresh reads.

| Role | Address | Ethereum code / balance (wei) / nonce | Base code / balance (wei) / nonce | Arbitrum code / balance (wei) / nonce |
| --- | --- | --- | --- | --- |
| Owner / cold | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0 / 176,715,260,154,035 / 21 | 0 / 1,361,236,485,031,348 / 50 | **23 bytes** / 105,706,366,398,474 / 903 |
| Operator | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0 / 6,881,669,985,099,840 / 2 | 0 / 5,009,860,812,694,344 / 1 | 0 / 4,800,000,000,000,000 / 0 |
| Executor | `0xf98C2648D480DfBe80F79c97Ac2ce476C20B6362` | 0 / 0 / 0 | 0 / 720,915,486,099 / 2 | 0 / 5,000,000,000,000,000 / 2 |
| Spare | `0xc21d8Dd14FE393c3CDEbE3B81F76D1A0aC51f6Bf` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Camelot V2 router (not Chenzo's) | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` | 0 / 1,793,440,924,854,188,815 / 0 | 0 / 102,563,091,456,735,129 / 0 | 14,739 / 0 / 1 |

### 3.1 Finding: the cold owner address carries EIP-7702 delegation on Arbitrum

`eth_getCode(0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a)` on Arbitrum One at block 536,672,313 returned **`0xef010063c0c19a282a1b52b07dd5a65b58948a07dae32b`** (23 bytes). The prefix `0xef0100` is the EIP-7702 delegation designator; it delegates execution at the owner address to `0x63c0c19a282a1b52b07dd5a65b58948a07dae32b`. On Ethereum and Base the same address has 0 code bytes. This is a live fact that contradicts “the cold owner is a plain EOA” on Arbitrum; the Arbitrum owner address is a delegated account whose implementation is external. It does not affect the mainnet contract `owner()` (the immutable value is the address, and `msg.sender == owner` still holds when the delegated account calls), but it changes the trust assumption for who can sign as owner on Arbitrum. **No change proposed; reported for Chenzo.**

`operator()` and `owner()` of the live mainnet and Base v4 contracts are the addresses above. `executor` and `spare` hold no role in any deployed contract in this repo (the older contracts expose only `owner` and `operator`; the current universal source has `owner`, `operator`, `treasury`). The Arbitrum `RouteExecutor` exposes only `owner()` and `paused()`.

## 4. Aave V3 Pool functions used by the contracts (mainnet)

Source: Etherscan V2 verified source of the mainnet Pool implementation behind proxy `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`. Proxy read: `InitializableImmutableAdminUpgradeabilityProxy`, implementation **`0x4295fe69b3e978eb511e4558b4407ad871612fcb`**, compiler `v0.8.27+commit.40a35a09`; implementation created block 26,285,530 by factory `0x914d…43d7`; source files read 2026-12-25 11:43 PST (19:43 UTC). Line numbers are in the implementation's verified source files.

| Aave function | File and lines | Behaviour the contract relies on |
| --- | --- | --- |
| `liquidationCall(collateralAsset, debtAsset, borrower, debtToCover, receiveAToken)` | `Pool.sol:363-385` (proxy implementation) | `nonReentrant`; calls `LiquidationLogic.executeLiquidationCall`, which validates and transfers collateral to `msg.sender` (`_msgSender()`), pulls `debtAsset` from the liquidator, burns the borrower's debt. It does not return values; the keeper measures balance deltas. |
| `getUserAccountData(user)` | `Pool.sol:485-509` | Returns six values in base currency; sixth is health factor `1e18 = 1.00`. Calls `PoolLogic.executeGetUserAccountData`. |
| `flashLoanSimple(receiver, asset, amount, params, referralCode)` | `Pool.sol:427-446`; `FlashLoanLogic.sol:177` | `onlyNotReentrant`; `totalPremium = amount.percentMulCeil(flashLoanPremium)` (rounds up); calls `receiver.executeOperation(asset, amount, totalPremium, msg.sender, params)`, requires `true`, then pulls `amount + totalPremium` with `safeTransferFrom` (`FlashLoanLogic.sol:210-255`). |
| `flashLoan(...)` (batch) | `Pool.sol:390-425` | Same premium logic; premium is waived for an authorized flash borrower (`FlashLoanLogic.sol` docs/comments at lines 46-48, 159-161). |
| `FLASHLOAN_PREMIUM_TOTAL()` / `FLASHLOAN_PREMIUM_TO_PROTOCOL()` | `Pool.sol:576-583` | Reads `_flashLoanPremium`; live reads at block 26,709,528: `FLASHLOAN_PREMIUM_TOTAL()` = **5** (5 bps = 0.05%), `FLASHLOAN_PREMIUM_TO_PROTOCOL()` = **10000**. |
| Liquidation rules | `LiquidationLogic.sol:43,49,56`; `ValidationLogic.sol:253-290` | `DEFAULT_LIQUIDATION_CLOSE_FACTOR = 0.5e4` (50%); `CLOSE_FACTOR_HF_THRESHOLD = 0.95e18`; `MIN_BASE_MAX_CLOSE_FACTOR_THRESHOLD = 2000e8`; health factor must be `< 1e18`; collateral and debt reserves must be active and not paused; liquidation grace period must have expired; lender cannot be the borrower; collateral must be enabled as collateral by the borrower. |
| Close factor and collateral math | `LiquidationLogic.sol:253-305, 583-640` | Whole reserve debt liquidatable only when both reserve amounts are below `2000e8` base units or health factor is at or below `0.95e18`; otherwise the cap is 50% of total debt in base currency when the reserve debt exceeds that; `actualDebtToLiquidate = min(debtToCover, maxLiquidatableDebt)`. Collateral seized is `debtToCover * collateralPrice * liquidationBonus / (...)` with protocol fee taken from the bonus when configured (`LiquidationLogic.sol:583-640`). |
| Dust guard | `LiquidationLogic.sol:318-340` | Reverts `MustNotLeaveDust` when a partial liquidation leaves both collateral and debt below `MIN_LEFTOVER_BASE` (unless all debt or all collateral is liquidated). This is a real revert path the contract's retry logic will catch and retry smaller. |

This confirms the contract's design assumptions: an oversized `debtToCover` is capped, not reverted (so measuring `covered` and `seized` is required); the health factor check is at the Pool (the contract's own `_requireLiquidatable` pre-check is an extra gas-saving guard); and flash-loan premium is taken in the borrowed asset by `transferFrom` after the callback.

## 5. Live Ethereum mainnet FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`

### 5.1 Source and bytecode match

- Runtime **7,678 bytes**; keccak256 **`0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`** (fresh `eth_getCode` at block 26,709,518, 2026-12-25 11:40:56 PST). This matches `data/mainnet-deployment.json` and `docs/audit/contract-verify-plan-2026-12-20.md`.
- Etherscan source read is empty (**not verified**). The repository Standard JSON `docs/verification/flash-liquidator.standard-input.json` holds the source (66,781 bytes) whose compiled runtime after immutable filling was proven byte-for-byte equal to live by `docs/verification/check-source.mjs` (recorded 2026-12-20). The source line numbers below are from that Standard JSON file.
- The current repo `contracts/FlashLiquidator.sol` is the universal contract (22,681 B runtime, not deployed). It does **not** match the live bytecode. The live mainnet contract is the pre-universal 7,678-byte build with `liquidate`, Balancer V2 only, and no multi-provider callbacks.

### 5.2 Storage layout (live read at block 26,709,513, 2026-12-25 11:39:50 PST)

Solidity packs `operator` (20 bytes) and `paused` (1 byte) into slot 0. Confirmed by reads: slot 0 low 20 bytes = `0x7e0e…350f` and byte 20 = 0 (paused false); slot 1 = 1 (`minProfitBps` = 1); slot 2 = 0 (`pending`); slots 3 and 4 are mapping bases.

| Slot | Variable | Type | Live value | Notes |
| --- | --- | --- | --- | --- |
| immutables (bytecode, no slot) | `vault`, `pool`, `router`, `oracle`, `owner` | address immutables | `0xBA12…F2C8`, `0x8787…A4E2`, `0x68b3…Fc45`, `0x5458…a0C2`, `0xbdf5…407a` | read by getters |
| 0 | `operator` + `paused` packed | address (20 B) + bool (1 B) | `0x7e0e77002ddb8482707086f9e3d97c8f9cd1350f`, paused false | `operator()` and `paused()` agree |
| 1 | `minProfitBps` | uint256 | **1** | live read changed from the 10 recorded on 2026-12-21; the chain wins |
| 2 | `pending` | bytes32 | 0 | one-shot hash, zero between calls |
| 3 | `allowedPath` | mapping(bytes32 => bool) | base only read | packed swap path allowlist |
| 4 | `swapTargetAllowed` | mapping(address => bool) | base only read | router seeded true in constructor |

### 5.3 Roles and access control

| Actor | Powers | Limits |
| --- | --- | --- |
| `owner` `0xbdf5…407a` (immutable) | `liquidate`; `setOperator`; `setPaused`; `setMinProfitBps`; `setPathAllowed`; `setSwapTarget`; `rescueToken`; receive all profit | Cannot be changed; not needed in the callback |
| `operator` `0x7e0E…350f` | `liquidate` only | Cannot admin; cannot rescue; sees profit go to owner |
| Balancer V2 Vault | Call `receiveFlashLoan` | Only when `msg.sender == vault` and hash matches `pending` |
| Anyone else | No entry point | `liquidate` reverts `NotOperator`; admin functions revert `NotOwner`; `receiveFlashLoan` reverts `NotVault` |

### 5.4 State variables and events

State: `vault`, `pool`, `router`, `oracle`, `owner` (all immutable), `operator`, `paused`, `minProfitBps`, `pending`, `allowedPath`, `swapTargetAllowed`. No other state. Between calls the contract should hold no funds; fresh WETH/USDC `balanceOf(contract)` read at block 26,709,543 is **0** for both; fresh allowances from the contract to the Aave Pool, SwapRouter02 and Balancer Vault for WETH and USDC are all **0**.

Events (`docs/verification/flash-liquidator.standard-input.json` lines 134-160): `Liquidated(address indexed user, address indexed debtAsset, address indexed collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)`, `OperatorChanged(address indexed)`, `PausedChanged(bool)`, `MinProfitBpsChanged(uint256)`, `PathAllowedChanged(bytes32 indexed pathHash, bool)`, `SwapTargetAllowedChanged(address indexed target, bool)`, `Rescued(address indexed token, address indexed to, uint256)`.

### 5.5 Every function, guard and line

| Function | Kind | Line | Guard | Behaviour |
| --- | --- | ---: | --- | --- |
| `constructor(...)` | constructor | 207 | `owner_ != 0`, `operator_ != owner_`, vault/pool/router/oracle nonzero, `minProfitBps_ <= 10000` | Sets immutables, `operator`, `minProfitBps`; sets `swapTargetAllowed[router_] = true` |
| `liquidate(Params)` | external | 233 | `msg.sender == owner || msg.sender == operator` (`NotOperator`); `!paused`; `block.timestamp <= p.deadline` | Encodes `Params`, sets `pending = keccak256(data)`, calls `vault.flashLoan(this,[debtAsset],[debtToCover],data)`, then clears `pending` to 0 |
| `setOperator(address)` | external | 257 | `msg.sender == owner` | Sets operator (accepts any address, including zero) |
| `setPaused(bool)` | external | 264 | `msg.sender == owner` | Sets paused |
| `setMinProfitBps(uint256)` | external | 273 | `msg.sender == owner`; `<= 10000` (`BadBps`) | Sets floor; live value 1 |
| `setPathAllowed(bytes,bool)` | external | 283 | `msg.sender == owner` | Allowlists `keccak256(path)` |
| `setSwapTarget(address,bool)` | external | 291 | `msg.sender == owner`; target nonzero | Allowlists swap target |
| `rescueToken(address,address,uint256)` | external | 300 | `msg.sender == owner`; `to != 0` | Transfers `amount` of `token` to `to`; works while paused |
| `receiveFlashLoan(address[],uint256[],uint256[],bytes)` | external | 311 | `msg.sender == vault`; `keccak256(userData) == pending`; clears `pending`; `!paused`; arrays length 1; `amounts[0] == p.debtToCover` | Decodes `Params`, calls `_execute(p, amounts[0]+feeAmounts[0], feeAmounts[0])` |
| `_execute(Params,uint256,uint256)` | private | 332 | called only by `receiveFlashLoan` | Approves Pool for `debtToCover`; `_liquidateAndMeasure`; requires `seized != 0` (`NothingSeized`); revokes Pool allowance; `_settle`; emits `Liquidated` |
| `_settle(Params,uint256,uint256,uint256)` | private | 360 | internal checks | `unspent = debtToCover - covered`; `required = owed + _profitFloor(covered)`; `beforeSwap`; `_swapCollateral(p, seized, max(required-unspent,0))`; `available = unspent + increase(beforeSwap, balance)`; `available >= owed` (`RepayShortfall`); `available >= required` (`NotProfitable`); transfers `owed` to vault; transfers `profit` to owner |
| `_profitFloor(uint256)` | private view | 392 | `bps == 0 || covered == 0 -> 0` | `covered * minProfitBps / 10000` (rounds down) |
| `_swapCollateral(Params,uint256,uint256)` | private | 404 | `amountIn == 0 -> return`; deadline re-check; `allowedPath[keccak256(swapPath)]`; `swapTargetAllowed[router]` | Approves router for `amountIn`; calls `router.multicall(p.deadline, [exactInput(... amountOutMinimum)])`; revokes router allowance to 0 |
| `_liquidateAndMeasure(Params)` | private | 441 | none beyond Pool | Reads debt and collateral balances before; calls `pool.liquidationCall(collateral, debt, user, debtToCover, false)`; measures `covered = decrease` and `seized = increase` |
| `_decrease` / `_increase` | private pure | 452 / 457 | none | Saturating balance deltas |
| `_approve` / `_transfer` | private | 461 / 467 | `ok` and optional bool return | Low-level call wrappers; revert `ApproveFailed` / `TransferFailed` |

### 5.6 Revert paths

`NotVault` (callback caller not vault); `NotOwner` (every setter and rescue); `NotOperator` (`liquidate` caller); `Paused` (entry and callback); `ZeroAddress` (constructor and `setSwapTarget`/`rescueToken` target); `BadRoles` (constructor owner==operator); `BadBps` (`minProfitBps_ > 10000`); `DeadlineExpired` (entry and pre-swap); `NotPending` (callback hash mismatch); `BadRoute` (array length or amount mismatch); `NothingSeized` (zero collateral delta); `RepayShortfall(available, owed)`; `NotProfitable(available, required)`; `PathNotAllowed(hash)`; `SwapTargetNotAllowed(router)`; `ApproveFailed`; `TransferFailed`; plus any revert bubbled from Pool, router, Vault or token. There is no zero-`debtToCover` check on the legacy `liquidate` (F2 fixed only in the universal source). There is no gas-price cap. There is no `try/catch` retry.

### 5.7 External calls and trust assumptions

| Call | Target | Trust assumption |
| --- | --- | --- |
| `vault.flashLoan` | Balancer V2 Vault `0xBA12…F2C8` (immutable) | Correct Vault; calls back before returning; feeAmounts honest |
| `pool.liquidationCall` | Aave V3 Pool proxy `0x8787…A4E2` (immutable) | Honest Pool; caps debt rather than reverting; transfers collateral to `msg.sender`; its return values are ignored and balance deltas are trusted |
| `router.multicall` / `exactInput` | SwapRouter02 `0x68b3…Fc45` (immutable, allowlisted) | Honest router; exact input pull; `amountOutMinimum` enforced; deadline enforced by `multicall` |
| `IERC20.balanceOf/approve` | debt and collateral tokens (caller-supplied) | Standard ERC-20; fee-on-transfer/rebasing tokens are not modelled; a malicious token could reenter, but `pending` is cleared before the Pool call and the Pool is the only callback caller |
| `IERC20.transfer` | vault (owe) and owner (profit) | Standard ERC-20 |

### 5.8 Reentrancy and allowance risk

- No explicit reentrancy lock. Replay is blocked by the one-shot `pending` hash, which is cleared at `receiveFlashLoan` line 320 before any token call, and the callback is restricted to the immutable Vault. `liquidate` clears `pending` again after the Vault returns.
- Allowance hygiene: Pool approval is exactly `debtToCover`, revoked to 0 before the swap; router approval is exactly `seized`, revoked to 0 after the swap. Fresh chain reads show 0 allowance to Pool, router and Vault for WETH and USDC. No allowance is left between calls.
- A reentrant token or router cannot call `receiveFlashLoan` (only vault) and cannot call `liquidate` (not owner/operator).

### 5.9 Slippage and min-profit checks

- The only slippage bound is `amountOutMinimum = required - unspent` passed into SwapRouter02 `exactInput`; the router reverts if the swap returns less. The final balance check repeats `available >= required` (`NotProfitable`) and `available >= owed` (`RepayShortfall`).
- `required = borrowed + fee + floor`, where `floor = covered * minProfitBps / 10000`. With live `minProfitBps = 1`, the floor is 0.01% of the debt actually covered (in debt-asset units; rounding down). The live contract's NatSpec at lines 173-176 still says “basis points of the seized collateral's oracle value” while the code function `_profitFloor(covered)` uses covered debt; this stale comment is a documented mismatch (`docs/audit/contract-faults-2026-12-21.md` notes the same). The oracle is immutable but unused by `_profitFloor`.
- `allowedPath[keccak256(swapPath)]` pins tokens, fee tiers and pools; the operator chooses among allowed paths but cannot set an arbitrary target because the router is immutable and must be on `swapTargetAllowed`.
- Deadline is checked at entry and again immediately before the swap, and passed to `router.multicall`.

### 5.10 How profit reaches the owner

`_settle` computes `profit = available - owed` after `available >= owed` and the floor check, then `_transfer(debtAsset, owner, profit)` where `owner` is the immutable `0xbdf5…407a`. There is no treasury, no bribe and no other recipient in the live mainnet contract. The operator cannot receive funds. Profit is paid in the debt asset in the same transaction.

### 5.11 Findings on the live mainnet contract

| # | Finding | Severity | Proposed change (needs Chenzo approval) |
| --- | --- | --- | --- |
| M1 | Live `minProfitBps()` reads **1**, while `config/chains/ethereum.json`, `AGENTS.md` and several docs still say 10 (the live read 2026-12-21 was 10). | Doc/config drift | Update repo records to the live value 1 after a second read, or keep the config as a deploy target and label it clearly. No contract change. |
| M2 | `liquidate` has no `debtToCover == 0` check (fixed in universal source as F2, absent in live build). A zero cover wastes gas and relies on Aave to revert; with a malicious pool mock it could pay “profit” from nothing. | Low | In the next deploy use the universal source which has F2. No live change possible without a deploy. |
| M3 | Etherscan source is not verified for the live mainnet contract; verification is repository-record only. | Audit gap | Publish the stored Standard JSON source on Etherscan if Chenzo wants explorer verification (needs explorer key/approval). |
| M4 | Stale NatSpec says `minProfitBps` is of collateral oracle value while code uses covered debt. | Low (doc) | No contract change; docs corrected in repo. |
| M5 | No reentrancy lock other than the pending hash; safe today because `pending` clears before external calls and only the Vault can call back. | Info | Keep as is; universal source adds an EIP-1153 lock. |

## 6. Live Arbitrum RouteExecutor `0x31837899Aa8e17a5EF802A17e86149216545D076`

- Live at Arbitrum block 536,673,212 (2026-12-25 11:45 PST): 13,436 bytes, keccak `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a`.
- Etherscan V2 `getSourceCode` returned empty **not verified** (Arbiscan URL `https://arbiscan.io/address/0x31837899Aa8e17a5EF802A17e86149216545D076#code`). The bytecode metadata tail names solc **0.8.24**; the repo pins 0.8.26. Prior audit (`docs/audit/contract-verify-plan-2026-12-20.md`) shows the live build is 13,436 B with a 4-argument constructor while the retired repo `RouteExecutor` was 23,442 B with ten constructor arguments; byte offset 2 already differs. **No verified source exists, so every function, event, revert and storage slot beyond observed raw slots is unverified.**
- Created by the cold owner `0xbdf5…407a` in tx `0x393f3a92b97cfeeea8ae3f94897dda361eb91de6bf5d295ea4769ef42fe5ef67`, block 527,701,563 (fresh Etherscan `getcontractcreation` read).
- Live getters: `owner()` = `0xbdf5…407a`; `paused()` = false. `operator()`, `vault()`, `pool()`, `router()`, `oracle()`, `minProfitBps()`, `pending()` all revert (absent from this build).
- Raw storage: slot 0 = `0x000…bdf5cc5f73e81e5be2d495f04bac1a864372407a` (`owner`), slot 1 = 0, slot 2 = 1, slots 3-7 = 0. Without verified source the packing and meaning of slots 1 and 2 cannot be proven; they are recorded raw. The nonzero slot 2 may be a paused/flag/min-profit value; not interpreted as fact.
- Security-relevant consequence: the keeper has no way to read this contract's operator or profit floor through the ABI, and the repo's current source cannot replace or verify it. `src/chains.ts` has `flashLiquidator: zeroAddress` for Arbitrum; the live contract is not wired to the keeper send path. **Do not publish the current repo source for this address** (it would not verify).
- Roles: owner is the cold owner; the Arbitrum owner address has 23 bytes of EIP-7702 delegation (section 3.1). No transaction was sent to this contract.

## 7. Live Base v4 FlashLiquidator `0xb157626af1AFC4438222895540Fad665D97C807d`

- Live at Base block 75,186,908 / 75,187,840 (2026-12-25 11:42–11:45 PST): 7,678 bytes, keccak **`0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62`**.
- Source state: Etherscan V2 on chain 8453 **FAILED** (“Free API access is not supported for this chain”); Basescan page not read; **not verified**. The hash is not the mainnet hash (`0xd273…da47`) and not the current universal source. Prior record `data/executor-deployment.json` says the source at commit `30aec62` compiles to 7,678 B with hash `0xe2d1c0c3…be37c`, so this is an older hash-only build. No verified source means the function list is inferred from the identical size and successful getter reads, and is marked unverified.
- Creation is repo record only: block 69,192,819, tx `0xdeeb20be86804988d16790f11cd956bd6ba38d1b94cce98db5beba581ec6efd4`, sent by the cold owner (from `docs/LIQUIDATION.md`, 2026-12-13; not a fresh explorer read).
- Live getters at Base block 75,186,908: `owner()` = `0xbdf5…407a`; `operator()` = `0x7e0E…350f`; `vault()` = `0xBA12…F2C8`; `pool()` = `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`; `router()` = `0x2626664c2603336E57B271c5C0b26F421741e481`; `oracle()` = `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`; `minProfitBps()` = **10**; `paused()` = false; `pending()` = 0. The universal-contract getters (`treasury`, `coinbaseBribeBps`, `maxGasPrice`, `morpho`, etc.) all revert as expected for an older build.
- Storage: slot 0 packs `operator` + `paused` (0x7e0e…1350f, paused false); slot 1 = 10 (`minProfitBps`); slot 2 = 0 (`pending`); slot 3 and 4 mapping bases. This is the same layout as the live mainnet build (section 5.2), consistent with an older single-path build.
- Function list, guards, events, reverts, external calls, reentrancy, allowance, slippage and profit path: same shape as section 5, **with one difference in the live value**: `minProfitBps` is 10 here, so the floor is 0.10% of covered debt. Because the source is not verified, the exact build may differ from the mainnet build in unobserved ways; treat the function descriptions as unverified until source verification.
- Status: `src/chains.ts` still names this address as the Base `flashLiquidator`, but the docs call Base not live. Profit would go to the immutable owner `0xbdf5…407a`; the operator cannot receive funds.
- Proposed: verify the source or replace with the universal deploy; no contract change is possible without Chenzo's key and deploy approval. Do not claim source match.

## 8. Live Base v2 `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` (the `fl-v2` lineage) and Base history

Read at Base block 75,186,122–75,186,485 (2026-12-25 11:42–11:44 PST). All Base explorer source reads **FAILED** on the free Etherscan plan; source state is **not verified** for all four addresses.

| Contract | Address | Bytes | `owner()` | `operator()` | `minProfitBps()` | `paused()` | `pending()` | Storage slots (raw) |
| --- | --- | ---: | --- | --- | ---: | --- | ---: | --- |
| Base v2 (`fl-v2` lineage) | `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` | 7,880 | `0xbdf5…407a` | `0xB2B3…13A0` (old operator) | 10 | false | 0 | slot0 = `0xB2B3…13A0`; slot1 = 10; slot2 = 0; slots 3-7 = 0 |
| Base v3 | `0xe6d0…e2ee` | 7,638 | `0xbdf5…407a` | `0xB2B3…13A0` | 10 | false | 0 | slot0 = `0xB2B3…13A0`; slot1 = 10; slot2 = 0 |
| Base v1 | `0x1d8030e69E9f356e1c747D00C70371989D835f12` | 7,385 | `0xbdf5…407a` | `0xB2B3…13A0` | 500 | false | 0 | slot0 = `0xB2B3…13A0`; slot1 = 500; slot2 = 0 |

All four Base history contracts share the same `vault()` (`0xBA12…F2C8`), `pool()` (`0xA238Dd80…d1c5`), `router()` (`0x2626664c…e481`) and `oracle()` (`0x2Cc0Fc26…e156`). All have `owner` = cold owner. The `operator` is the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` on v1/v2/v3 and has been rotated to `0x7e0E…350f` on v4. Function-level and revert-level details are **unverified** because no source is available; storage packing of `operator` + `paused` is consistent with slot 0 reading exactly an address on v2/v3/v1 while `paused()` is false, so the v2/v3/v1 builds likely pack differently or pause is a separate slot; this is left as an unverified observation rather than a claim.

## 9. Current repository source: `contracts/FlashLiquidator.sol` (not deployed)

This is the canonical source (2,235 lines, 97,936 bytes per `docs/UNIVERSAL-CONTRACT.md`). It holds `UniversalLiquidatorBase` (abstract), `UniversalCallbacks` (delegatecall module deployed by the constructor), and `FlashLiquidator` (deployable front door). Runtime sizes from `docs/audit/m352-contract-completeness-2026-12-24.md`: `FlashLiquidator` 22,681 B (limit 24,576, margin 1,895), initcode 48,670 B (EIP-3860 limit 49,152, margin 482); `UniversalCallbacks` 24,220 B (margin 356). **No live deployment anywhere.**

### 9.1 Storage layout

Immutables (bytecode, no storage slot): `owner`, `pool`, `vault`, `router`, `oracle` in `UniversalLiquidatorBase`; `_callbacks` in `FlashLiquidator`; `_self` in `UniversalCallbacks`. Because `UniversalCallbacks` runs by `delegatecall` in the front door's context, it uses the same storage slots.

| Slot | Variable | Type | Notes |
| ---: | --- | --- | --- |
| 0 | `operator` | address | hot keeper |
| 1 | `treasury` | address | zero means profit goes to immutable `owner` |
| 2 | `coinbaseBribeBps` (offset 0) + `paused` (offset 2) | uint16 + bool | packed in one slot |
| 3 | `minProfitBps` | uint256 | constructor value; owner-set |
| 4 | `pending` | bytes32 | one-shot hash of the pending request |
| 5 | `morpho` | address | set once by `configureUniversal` |
| 6 | `poolManager` | address | set once |
| 7 | `v3Factory` | address | set once |
| 8 | `weth` | address | set once |
| 9 | `swapFee` | uint24 | default V3/V4 fee tier |
| 10 | `providerEnabled` | mapping(uint8 => bool) | chain provider ids |
| 11 | `_activeProvider` | address (internal) | caller allowed to enter the next callback |
| 12 | `allowedPath` | mapping(bytes32 => bool) | legacy packed paths |
| 13 | `swapTargetAllowed` | mapping(address => bool) | swap target allowlist |
| 14 | `allowedPool` | mapping(address => bool) | V3/Pancake pools |
| 15 | `allowedV4Pool` | mapping(bytes32 => bool) | V4 pool keys |
| 16 | `v2FeeBps` | mapping(address => uint16) | per-pair override |
| 17 | `maxLoan` | mapping(address => uint256) | per-asset cap |
| 18 | `maxGasPrice` | uint256 | tx.gasprice cap |
| 19 | `_pendingFlash` | bytes32 (internal) | V4 flash binding; stored in regular storage, written and cleared around V4 unlock |

Transient storage (EIP-1153, not storage slots): slot 0 = reentrancy lock (`_enter`/`_exit`), slot 1 = `_pendingUnlockHash`, slot 2 = pending kind (`KIND_ROUTE`/`KIND_LEGACY`/`KIND_LIQUIDATION`). Slot numbering is inferred from the assembly `tload`/`tstore` constants at lines 697-708, 824-846. No on-chain enumeration of slots was possible because no address is deployed.

### 9.2 Roles and access control (`UniversalLiquidatorBase` + `FlashLiquidator`)

| Actor | Powers | Guard location |
| --- | --- | --- |
| `owner` (immutable, constructor arg) | Every admin setter, `configureUniversal` (once), pause, treasury, bribe, caps, allowlists, provider enable/disable, `rescueToken`, `rescueETH`; also a keeper | `msg.sender != owner` in each setter; `onlyKeeper` |
| `operator` (mutable, owner-set) | `liquidate`, `liquidateRoute`, `liquidateBatch`, `execute` | `onlyKeeper` line 679 |
| Any lender callback caller | Enter the matching callback only while it is the recorded `_activeProvider`/fixed lender and the one-shot hash matches | callback guards listed in 9.5 |
| `UniversalCallbacks` module | Executes `borrow`, `_open`, `_close`, settlement, provider callbacks by `delegatecall` | Direct call reverts `NotSelf` line 977 |
| Anyone | No admin, no entry, no callback; can send ETH to `receive()` (line 1926) | `receive()` accepts; `rescueETH` owner-only |

`onlyKeeper` checks `msg.sender != owner && msg.sender != operator`. The constructor enforces `operator_ != owner_` (`BadRoles`), but `setOperator` (line 1810) accepts any address including the owner; an owner==operator state is reachable by owner action and is not refused. `setOperator` accepts zero to revoke.

### 9.3 Every state variable and constant

State variables are the table in 9.1. Constants (internal/public, no slots): provider ids 1-18 (`PROVIDER_AAVE`=1, `PROVIDER_BALANCER`=2, `PROVIDER_MORPHO`=3, `PROVIDER_UNISWAP_V3`=4, `PROVIDER_COMPOUND`=5, `PROVIDER_EULER`=6, `PROVIDER_SPARK`=7, `PROVIDER_UNISWAP_V2`=8, `PROVIDER_EQUALIZER`=9, `PROVIDER_SOLO`=10, `PROVIDER_DSS_FLASH`=11, `PROVIDER_AAVE_BATCH`=12, `PROVIDER_BALANCER_V3`=13, `PROVIDER_UNISWAP_V4`=14, `PROVIDER_PANCAKE_V2`=15, `PROVIDER_PANCAKE_V3`=16, `PROVIDER_DODO`=17, `PROVIDER_FLUID`=18), `LEG_V3`=1, `LEG_V4`=2, `MAX_LEGS`=4, `MAX_BATCH`=16, `RETRY_SCALE_NUM`=9, `RETRY_SCALE_DEN`=10, `MAX_LIQUIDATION_ATTEMPTS`=4, `DYNAMIC_FEE`=0x800000, `KIND_ROUTE`=1, `KIND_LEGACY`=2, `KIND_LIQUIDATION`=3, `V4_FLASH_TAG`=keccak256("UniversalLiquidator.v4Flash").

### 9.4 Events (lines 421-457)

`Liquidated(user indexed, debtAsset indexed, collateralAsset indexed, debtCovered, collateralSeized, flashFee, profit)`; `RouteExecuted(provider indexed, asset indexed, borrowed, flashFee, returned, profit)`; `OperatorChanged(operator indexed)`; `PausedChanged(bool)`; `MinProfitBpsChanged(uint256)`; `PathAllowedChanged(bytes32 indexed pathHash, bool)`; `SwapTargetAllowedChanged(address indexed target, bool)`; `Rescued(address indexed token, address indexed to, uint256 amount)`; `MaxLoanChanged(address indexed asset, uint256 cap)`; `MaxGasPriceChanged(uint256)`; `PendingChanged(bytes32)`; `ActiveProviderChanged(address indexed)`; `FlashPendingChanged(bytes32)`; `Configured(address morpho, address poolManager, address v3Factory, address weth, uint24 swapFee)`; `ProviderEnabledChanged(uint8 indexed provider, bool enabled)`; `TreasuryChanged(address indexed treasury)`; `CoinbaseBribeBpsChanged(uint16 bps)`; `CoinbaseBribePaid(address indexed coinbase, uint256 amount)`; `LiquidationAttempt(address indexed user, uint256 attempt, uint256 amount)`.

Note: `setAllowedPool` (line 1892) and `setAllowedV4Pool` (line 1899) and `setV2Fee` (line 1912) emit no event; `setAllowedV4Pool` and `setV2Fee` have no event declaration. Readback is only by getter.

### 9.5 Every external and internal function with guard and line

Entry points and admin (`FlashLiquidator`):

| Function | Line | Guard | Notes |
| --- | ---: | --- | --- |
| `constructor(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_)` | 654 (base), 1604 (front door) | nonzero owner/operator, operator != owner, nonzero wiring, bps <= 10000 | deploys `new UniversalCallbacks(...)`, checks `code.length != 0`; seeds `swapTargetAllowed[router] = true` |
| `configureUniversal(ChainSettings)` | 1623 | `msg.sender == owner`; one-time (all four settings zero); nonzero addresses; fee in {100,500,3000,10000}; non-empty providers; all ids 1..18 | writes morpho/poolManager/v3Factory/weth/swapFee; enables listed providers; allows PoolManager as swap target; emits `Configured` and per-id `ProviderEnabledChanged` |
| `setProviderEnabled(uint8,bool)` | 1662 | owner-only; id 1..18 | owner can re-enable/disable |
| `liquidate(Params)` | 1687 | `nonReentrant onlyKeeper`; `_requireLiquidatable`; `!paused`; deadline; `_checkGas`; `debtToCover != 0`; `maxLoan` cap | legacy Balancer V2 path; sets `pending`, kind `KIND_LEGACY`, `_activeProvider = vault`; calls `vault.flashLoan`; requires `pending` and `_activeProvider` cleared after return |
| `liquidateRoute(LiquidationRoute)` | 1718 | `nonReentrant onlyKeeper`; `_requireLiquidatable` (twice: here and in `_liquidateRoute`) | calls `_liquidateRoute` |
| `liquidateBatch(LiquidationRoute[])` | 1725 | `nonReentrant onlyKeeper`; 1..16 routes | recursive `_liquidateBatch`; atomic on any failure |
| `_liquidateRoute(LiquidationRoute)` | 1736 | `_requireLiquidatable`; `!paused`; deadline; `_checkGas`; debt nonzero; 1..4 legs; `_validateProvider`; `_validateLegs`; `_checkProviderSize`; `maxLoan` cap | sets pending/kind/active provider; calls `_borrow`; revokes puller allowance to `provider`; requires pending/active cleared |
| `execute(Route)` | 1773 | `nonReentrant onlyKeeper`; `!paused`; deadline; `_checkGas`; amount nonzero; 1..4 legs; `_validateRoute`; `_checkProviderSize`; `maxLoan` cap | borrows any enabled provider, runs legs, repays, pays profit; same post-loan binding checks |
| `setOperator` | 1810 | owner-only | accepts zero or any address (owner included) |
| `setTreasury` | 1821 | owner-only; nonzero | changes profit recipient away from immutable owner; emits `TreasuryChanged` |
| `clearTreasury` | 1829 | owner-only | resets to owner |
| `setCoinbaseBribeBps` | 1836 | owner-only; <= 2000 | WETH-profit bribe to `block.coinbase` |
| `setPaused` | 1844 | owner-only | blocks all entries and callbacks (`_open` re-checks) |
| `setMinProfitBps` | 1851 | owner-only; <= 10000 | floor in bps of covered debt |
| `setPathAllowed` | 1859 | owner-only | allowlist legacy packed path |
| `setSwapTarget` | 1868 | owner-only; nonzero | allowlist swap target |
| `setMaxLoan` | 1876 | owner-only; nonzero asset; code required | per-asset cap |
| `setMaxGasPrice` | 1885 | owner-only | zero disables all entries (`GasCapUnset`) |
| `setAllowedPool` | 1892 | owner-only; nonzero | V3 / Pancake V3 pool allowlist; no event |
| `setAllowedV4Pool` | 1899 | owner-only | V4 pool key allowlist; no event |
| `v4KeyHash(Leg)` | 1905 | view | computes `keccak256(abi.encode(PoolKey))`; fee 0 resolves to `swapFee` |
| `setV2Fee` | 1912 | owner-only; 1..1000 bps; code required | per-pair V2 fee override; no event |
| `rescueToken` | 1920 | owner-only; `nonReentrant`; nonzero token/to | works while paused |
| `rescueETH` | 1930 | owner-only; `nonReentrant`; nonzero to; `0 < amount <= balance` | works while paused; low-level call |
| `receive()` | 1926 | none | accepts ETH |
| `emitLiquidated`, `emitRouteExecuted`, `emitCoinbaseBribePaid`, `emitLiquidationAttempt`, `emitPendingChanged`, `emitActiveProviderChanged` | 1940-1989 | `msg.sender != address(this)` (`NotSelf`) | self-call event sinks so the delegatecall module can emit into the front door's event stream |
| callback delegates `executeOperation` (simple), `receiveFlashLoan`, `onMorphoFlashLoan`, `uniswapV3FlashCallback`, `pancakeV3FlashCallback`, `onBalancerV3FlashLoan`, `callFunction`, `DVMFlashLoanCall`, `DPPFlashLoanCall`, `DSPFlashLoanCall`, `onFlashLoan` (ERC-3156), `onFlashLoan` (Euler), `executeOperation` (batch), `uniswapV2Call`, `pancakeCall`, `unlockCallback` | 2027-2093 | each copies calldata and delegatecalls the immutable `_callbacks` module; every guard is in the module | memory-safe bubble-up in `_delegateCallbacks` / `_delegateWith` |
| `_validateRoute` | 2095 | internal view | provider + legs |
| `_validateProvider` | 2101 | internal view | id 1..18, enabled, address check, V3 factory/allowlist, V2 token, DODO token check |
| `_validateLegs` / `_validateLeg` | 2129 / 2138 | internal view | chain of legs from cursor to end asset; fee {0->swapFee,100,500,3000,10000}; V3 factory `getPool` and `allowedPool`; V4 no hooks, non-dynamic fee, nonzero sqrtPriceLimit, poolManager allowed, `allowedV4Pool[keyHash]` |
| `_checkProviderSize` | 2174 | internal view | reads available lending tokens; Fluid skipped; DssFlash `maxFlashLoan`; Aave/Spark/S park aToken balance; others lender token balance; refuses zero or `amount > available` |
| `_checkProviderAddress` | 2210 | internal view | fixed providers (1,2,3,12,14) compare to immutable/configured address; others require nonzero; code required |
| `_borrow` | 2227 | internal | delegatecalls module `borrow`; nonzero return reverts `BadRoute` |

`UniversalLiquidatorBase` internal helpers: `_profitRecipient` (691), `_enter`/`_exit` (697/708, transient lock), `_checkGas` (715, refuses unset or `tx.gasprice > maxGasPrice`), `_now` (721), `_decimals` (727, staticcall, <=36), `_approve` (735), `_transfer` (741), `_profitFloor` (750, `covered * minProfitBps / 10000`), `_floor` (758, max of bps floor and USD floor via oracle), `_providerOf` (769), `_pulls` (779), `_v2Fee` (785, default 30 bps Uni V2 / 25 bps Pancake V2; `fee = borrowed*bps/(10000-bps)+1`), `_v3Side` (792), `_poolKey` (801), `_v4KeyHash` (817), transient helpers (824-846), `_clearActiveProvider` (848), `_toUint256` (853), `_negateAmount` (859, refuses > 2^255-1), `_decrease`/`_increase` (867/872).

`UniversalCallbacks`: `constructor` (901), `_open` (919: hash check `keccak256(data) == pending`, clears it, checks paused, decodes by kind), `_close` (964), `borrow` (976: reference dispatch to 18 providers; direct-call guard `address(this) == _self`), `executeOperation` simple (1056: `msg.sender == pool`, initiator == this, hash, provider 1, asset/amount match), `receiveFlashLoan` (1072: `msg.sender == vault`, hash, provider 2, lengths 1, amount match), `onMorphoFlashLoan` (1088: `msg.sender == morpho`, hash, provider 3, amount), `uniswapV3FlashCallback` / `pancakeV3FlashCallback` (1099/1101 -> `_v3FlashCallback` 1105: `msg.sender == _activeProvider`, hash, provider id, fee side chosen by token0), `onBalancerV3FlashLoan` (1117: active provider, hash, provider 13, `sendTo`, settle check), `callFunction` (1131 Solo: active provider, hash, sender/account owner this, provider 10, fee 2 wei), DODO callbacks (1142-1165: active provider, hash, sender this, provider 17, amount match), `onFlashLoan(address,address,uint256,uint256,bytes)` (1167: active provider, hash, provider 5/9/11, initiator this except DssFlash, token/amount match, returns ERC-3156 hash), `onFlashLoan(bytes)` (1190 Euler: active provider, hash, provider 6), `executeOperation` batch (1200: active provider, hash, provider 7/12/18, initiator this, single asset, match), V2 callbacks (1223-1241: active provider, hash, sender this, amount, provider 8/15, fee via `_v2Fee`), `unlockCallback` (1244: `msg.sender == poolManager`, paused check, clears active provider if set, either V4 flash path with `_pendingFlash` or V4 swap-leg path with `_pendingUnlockHash`). Settlement and swap internals: `_settleRoutePlan` (1308), `_settleLiquidationPlan` (1339), `_liquidateAndMeasure` (1390), `_attemptLiquidation` (1402), `_swapPackedPath` (1425), `_runLegs`/`_runLegFrom`/`_runLeg` (1450-1481), `_swapV3` (1482), `_syncAndSettle` (1500), Solo helpers (1509-1550), `_dodoFlashLoan` (1552).

### 9.6 Every error and revert path

Errors defined at lines 359-417: `NotOwner`, `NotOperator`, `Paused`, `ZeroAddress`, `NotSelf`, `NotProfitable(available,required)`, `RepayShortfall(available,required)`, `ApproveFailed`, `TransferFailed`, `NotPending`, `BorrowerHealthy(user,healthFactor)`, `DeadlineExpired`, `BadPrice`, `BadDecimals`, `BadBps`, `BadRoles`, `PathNotAllowed(bytes32)`, `SwapTargetNotAllowed(address)`, `NothingSeized`, `BadRoute`, `Reentrancy`, `CapUnset(asset)`, `AboveTradeCap(requested,cap)`, `GasCapUnset`, `GasPriceAboveCap(gasPrice,cap)`, `EthTransferFailed`, `NothingToRescue`, `UnknownProvider(provider)`, `AssetNotOffered(asset)`, `AmountAboveProviderSize(requested,available)`, `TooManyLegs(legs)`, `BadLegs(index)`, `BadPool(pool)`, `DynamicFeeUnsupported(fee)`, `UnsupportedHook(hooks)`, `NotProvider(caller)`, `NotInitialised`, `UnsupportedProvider(provider)`, `ProviderHasNoCode(provider)`, `ProviderMismatch(provider,given)`, `BadV2Fee(bps)`, `PoolNotAllowed(pool)`, `PoolKeyNotAllowed(keyHash)`, `TargetNotAllowed(target)`, `ProviderNotEnabled(provider)`, `AlreadyConfigured`, `BadBribeBps(bps)`, `BribeFailed`, `TooManyLiquidations(count)`, `BadTreasury`.

Where each is reachable: `Reentrancy` in `_enter`; `GasCapUnset`/`GasPriceAboveCap` in `_checkGas` (every entry); `BorrowerHealthy` in `_requireLiquidatable`; `DeadlineExpired` in every entry, `_settleLiquidationPlan` and `_swapPackedPath`; `CapUnset`/`AboveTradeCap` in every entry; `PathNotAllowed`/`SwapTargetNotAllowed`/`TargetNotAllowed`/`PoolNotAllowed`/`PoolKeyNotAllowed` in `_swapPackedPath`, `_validateLeg`, `_validateProvider`; `BadLegs`/`BadPool`/`DynamicFeeUnsupported`/`UnsupportedHook`/`TooManyLegs` in leg validation and `_runLeg`; `UnknownProvider`/`ProviderNotEnabled`/`AssetNotOffered`/`AmountAboveProviderSize`/`ProviderMismatch`/`ProviderHasNoCode` in provider validation and size checks; `NotProvider`/`NotPending`/`NotSelf` in every callback and module guard; `NotProfitable` in both settlements and `execute`; `RepayShortfall` in `_settleLiquidationPlan`; `NothingSeized` after `_attemptLiquidation` (also final catch); `BadRoute` in malformed routes, array mismatches, callback observations, V4 settle, and `_borrow` nonzero return; `ApproveFailed`/`TransferFailed` in token call wrappers; `EthTransferFailed`/`NothingToRescue` in `rescueETH`; `BadBps`/`BadRoles`/`ZeroAddress`/`BadTreasury`/`BadBribeBps` in constructor/setters; `AlreadyConfigured`/`UnsupportedProvider`/`BadPrice`/`BadDecimals` in `configureUniversal`, `_floor`, `_requireLiquidatable` path, L1 fee helpers; `BribeFailed` is declared but **never used** in the current source (the bribe transfer uses `payable(block.coinbase).transfer(bribe)` and has no explicit failure error); `TooManyLiquidations` in `liquidateBatch`; `BadV2Fee` in `_v2Fee` and `setV2Fee`.

### 9.7 External calls and trust assumptions

| Call | Target | Trust assumption and guard |
| --- | --- | --- |
| `pool.getUserAccountData` (staticcall) | Aave Pool or Spark pool | Assembled manually in `_requireLiquidatable`; a failed call or short data reverts `BorrowerHealthy(user, 0)` — see finding C1 |
| `pool.liquidationCall` | Aave Pool (`_liquidateAndMeasure` / `_attemptLiquidation`) | Pool immutable; exact `debtToCover` approval then revoke; measured deltas trusted over return values; retry catches any revert |
| Aave `flashLoanSimple`, `flashLoan`; Spark `flashLoan`; Fluid `flashLoan`; Balancer V2/V3; Morpho; Uniswap V2/V3/V4; Pancake V2/V3; Euler; DODO; DssFlash; Solo `operate` | provider addresses from constructor/config/route | Provider id must be enabled; address must match fixed or be nonzero with code; provider must be allowlisted for V3/on-chain pools; callbacks authenticate msg.sender and binding |
| `router.multicall` / `exactInput` | SwapRouter02 immutable | `swapTargetAllowed[router]` checked before each V3 swap; approvals exact and revoked; `multicall(deadline, ...)` |
| PoolManager `unlock`, `swap`, `sync`, `settle`, `take` | Uniswap V4 PoolManager from `configureUniversal` | `swapTargetAllowed[poolManager]` checked; `unlockCallback` checks `msg.sender == poolManager`; pool key allowlisted; hooks must be zero; dynamic fee refused; delta sign checked; partial fill remainder returned |
| Balancer V3 `sendTo`, `settle` | active provider | provider active and hash-bound; settle must return at least amount |
| `IWethRoute.withdraw` then `payable(block.coinbase).transfer` | WETH immutable; `block.coinbase` | only when profit asset is WETH and `coinbaseBribeBps != 0`; transfer uses 2,300-gas stipend; failure reverts the whole liquidation |
| token `approve`/`transfer`/`balanceOf`/`decimals`/`staticcall` | route and configured tokens | standard ERC-20 assumed; calls checked for success and optional bool; decimals <= 36 |
| `IFlashLiquidatorEvents(address(this)).emit…` self-calls | this contract | `msg.sender == address(this)`; used by delegatecall module to emit properly |
| `delegatecall` to `_callbacks` | immutable module deployed in constructor | module has no owner/setter; its runtime is trusted; calldata copied and returndata bubbled |

### 9.8 Reentrancy and allowance risk (current source)

- All three entries and rescue functions use the EIP-1153 transient lock (`_enter` reverts `Reentrancy`). Callbacks run inside the same transaction and are not `nonReentrant` themselves, but `_open` consumes `pending` exactly once and checks pause; every callback also requires the expected caller.
- `pending` is set before every borrow and cleared by `_open`; after the borrow returns every entry verifies `pending == 0` and `_activeProvider == 0`, reverting `NotPending` otherwise (lines 1711-1712, 1762-1765, 1801-1805). This catches a provider that returns without calling back.
- Puller allowance: `_settleLiquidationPlan` / `_settleRoutePlan` approves exactly `owed = borrowed + fee` to the provider; after `_borrow` returns, the entry revokes to 0 against the local `provider` address (not the cleared `_activeProvider`), fixing F1. Non-pullers receive `_transfer(asset, provider, owed)` inside settlement instead of an allowance.
- Liquidation allowance: exact `debtToCover` to the Pool, revoked to 0 after the attempts; retries reuse the same approval until the final revoke. If all attempts revert, the whole transaction reverts, so no live allowance survives.
- Router allowance: exact `amountIn`/`seized` approved, revoked to 0 after each swap; V4 legs use transfer+settle, no allowance.
- Remaining allowance edge: if `_approve(debtAsset, pool, 0)` after liquidation were to fail (non-standard token), it reverts `ApproveFailed` and the whole transaction reverts; safe. Fee-on-transfer/rebasing tokens would break balance-delta accounting; not supported and not claimed.
- `_pendingFlash` is stored in regular storage and written twice per V4 flash (`borrow` sets it, `unlockCallback` clears it). The comment in the contract says it lives in transient slot 1, but the code uses the regular storage variable; transient slot 1 is actually `_pendingUnlockHash` for V4 legs. This is a comment/code mismatch, not a security hole: the value is still hash-checked and cleared.
- `unlockCallback` clears `_activeProvider` if nonzero whenever PoolManager calls with a V4 leg (during another provider's settlement `_activeProvider` is already cleared). If a V4 leg runs inside a V4 flash, the flash tag path returns before the leg path.

### 9.9 Slippage and min-profit checks (current source)

- Legacy path (`liquidate`): `amountOutMinimum = max(required - unspent, 0)` passed to router, `required = owed + _profitFloor(covered)`; final balance measured as `unspent + increase(beforeSwap, after)`.
- Universal liquidation (`liquidateRoute` / `liquidateBatch`): `_settleLiquidationPlan` computes `owed = borrowed + fee`, `floor = _profitFloor(covered)` (or `minProfit` from the route if larger), `required = owed + floor`; then `_runLegs(q.legs, seized, q.deadline)` with **no per-leg `amountOutMinimum`** (each V3 leg uses `amountOutMinimum: 0`; V4 legs use `sqrtPriceLimitX96` and check delta signs). After the legs it measures `available = unspent + increase(beforeSwap, balanceOf)`, then requires `available >= owed` (`RepayShortfall`) and `available >= required` (`NotProfitable`). Because the final check reverts atomically, an underpaying swap reverts, but a sandwich can still cause a failed transaction and gas loss; protection is economic, not per-leg.
- Universal execute (`execute`): `_settleRoutePlan` requires `returned >= q.minOut` and `returned >= fee + _floor(asset, borrowed, minProfitUsd)` where floor = max(bps floor, USD floor via Aave oracle); then `available = balanceOf(asset) >= borrowed + fee`. Legs again have `amountOutMinimum: 0`.
- V4 leg checks: `inDelta < 0` (owes input), `outDelta > 0` (receives output), partial fill remainder returned via `take`, output taken to contract.
- V2 flash fee: contract computes its own required fee (`_v2Fee`) and repays `borrowed + fee`; the pair then enforces its invariant. Default 30 bps Uni V2, 25 bps Pancake V2; owner override 1..1000 bps via `v2FeeBps`. If the override is below the pair's real fee, the pair's k check reverts and the transaction fails (safe).
- `_profitFloor` rounds down; `_floor` divides USD floor by oracle price with token decimals read live (`BadPrice`/`BadDecimals` on failure).
- `minProfit` on `LiquidationRoute` is an optional extra absolute floor in debt-asset units; it only raises the floor (`if > floor`).

### 9.10 How profit reaches the owner (current source)

Both settlements compute `profit = available - owed` after checking `available >= owed` and the floor, then:
1. If `coinbaseBribeBps != 0` and the profit asset equals `weth`, `bribe = profit * bps / 10000`; if nonzero, `profit -= bribe`, emits `CoinbaseBribePaid`, unwraps WETH via `withdraw(bribe)`, and sends ETH to `block.coinbase` with `transfer` (line 1370-1381 in the delegate module).
2. `_transfer(asset, _profitRecipient(), profit)` where `_profitRecipient()` returns `treasury` if nonzero, else immutable `owner` (line 691).
3. Emits `Liquidated` (liquidation) or `RouteExecuted` (route) with the post-bribe profit and fee.

This means **profit is not guaranteed to go only to the immutable owner**: the owner can set a mutable `treasury` with `setTreasury` (line 1821), and `owner` is a constructor argument that can be any address. The current contract comments and `docs/UNIVERSAL-CONTRACT.md` say “profit goes only to the immutable cold owner”; that statement is stale when `treasury` is set. No non-owner can change treasury; the finding is a documentation/trust-model mismatch, not a privilege escalation.

### 9.11 Findings on the current repo source (proposals only; no edit made)

| # | Finding | Where (line) | Severity | Proposed change (needs Chenzo approval for contract edits) |
| --- | --- | --- | --- | --- |
| C1 | A failed `getUserAccountData` staticcall (RPC/contract failure, short returndata) reverts as `BorrowerHealthy(user, 0)` — a read failure is reported as a health result. | `contracts/FlashLiquidator.sol:1674-1682` | Medium (accuracy/error semantics; no funds lost) | Add a distinct `HealthReadFailed(address user)` error or let the staticcall revert bubble; keep `BorrowerHealthy` only when health factor >= 1e18. Needs new deploy. |
| C2 | `_attemptLiquidation` catches every revert from `pool.liquidationCall` and retries 90% up to 4 times, then reverts `NothingSeized`; the real Aave reason (e.g., paused reserve, grace period, dust guard) is swallowed and up to 4 failed external calls are paid for. | `contracts/FlashLiquidator.sol:1402-1423` | Low/Medium (gas waste, masked reason) | Retry only on the close-factor/dust shapes, or bubble the last low-level revert data when retries exhaust; emit the last revert selector. Needs new deploy. |
| C3 | V3/V4 swap legs use `amountOutMinimum: 0`; only the final balance check protects profit. A sandwich causes a revert and gas loss rather than a min-out protection at the leg. | `contracts/FlashLiquidator.sol:1482-1499` (V3), `1244-1306` (V4) | Medium (MEV/gas loss, no fund theft) | Pass a per-leg minimum derived from the quote or route at least the debt asset's proportional floor, or use a private bundle (already the mainnet path). Needs new deploy. |
| C4 | `BribeFailed` error is declared but never used; the coinbase bribe uses `payable(block.coinbase).transfer(bribe)` with a 2,300-gas stipend, which can revert the whole liquidation if coinbase is a contract or burns more gas. | `contracts/FlashLiquidator.sol:415, 1375-1380` | Low (default bribe 0; owner can set) | Use `call{value: bribe}("")` with `BribeFailed` or keep `transfer` and document the 2,300-gas limit; either way emit/return failure. Needs owner decision. |
| C5 | Comment says `_pendingFlash` lives in transient slot 1; code stores it in regular storage slot 19. | `contracts/FlashLiquidator.sol:567-570` vs `1008` and `1253` | Info | Correct the comment or move to transient storage; no security change. |
| C6 | Profit can go to mutable `treasury`, contradicting “profit goes only to the immutable cold owner” in the contract NatSpec and `docs/UNIVERSAL-CONTRACT.md`. | `contracts/FlashLiquidator.sol:691-693, 1821-1834`; docs | Medium (trust-model/documentation) | Either state the treasury power in docs and treat it as an owner-controlled recipient, or remove `setTreasury` if Chenzo requires immutable owner-only profit. Needs Chenzo decision; no live contract affected (not deployed). |
| C7 | `setOperator` accepts the owner address (constructor refuses `operator == owner`). | `contracts/FlashLiquidator.sol:1810-1819` | Low/Info | Optional: refuse `operator_ == owner` in `setOperator` (`BadRoles`) for symmetry. Needs new deploy if changed. |
| C8 | `setAllowedPool` and `setAllowedV4Pool` emit no events; `setV2Fee` has no event; configuration changes are not observable in logs. | `contracts/FlashLiquidator.sol:1892-1918` | Low (auditability) | Add events (`PoolAllowedChanged`, `PoolKeyAllowedChanged`, `V2FeeChanged`). Needs new deploy. |
| C9 | `liquidateRoute` calls `_requireLiquidatable` and `_liquidateRoute` calls it again: two Pool reads per route. | `contracts/FlashLiquidator.sol:1718-1723, 1736-1737` | Info (gas) | Remove the duplicate call in `liquidateRoute` (keep it in `_liquidateRoute` for batch). Needs new deploy. |
| C10 | Universal callbacks delegate to a separately deployed `UniversalCallbacks` module; trust rests on immutable constructor deployment and EIP-170. A user must check `_callbacks` code length (constructor checks) and the module has no rescue/owner. | `contracts/FlashLiquidator.sol:896, 1604-1620, 1994-2025` | Info (design limit) | Document the module address derivation and that funds sent directly to the module cannot be rescued; no change required. |
| C11 | `liquidateBatch` is atomic and unbounded in external calls up to 16 routes; one bad route reverts the batch. Gas can exceed a block limit for 16 large routes. | `contracts/FlashLiquidator.sol:1725-1734` | Low (operability) | Document practical batch size or add a gas budget check; keeper cap is owner policy. |
| C12 | `_checkProviderSize` skips the check entirely for Fluid (provider 18) because the aggregator holds no tokens itself; a route can fail only inside the aggregator. | `contracts/FlashLiquidator.sol:2174-2180` | Info | Keep, documented in code; no change. |
| C13 | `rescueToken` allows `amount == 0` and emits `Rescued`; `setSwapTarget`/`setMaxLoan`/`setV2Fee` require code for some targets only (setSwapTarget does not require code). | `contracts/FlashLiquidator.sol:1868, 1920` | Low/Info | Optional: add zero-amount check; require code for swap targets if desired. Needs new deploy. |

## 10. Retired repo contract: `contracts/UniversalExecutor.sol` (not deployed)

Status: not deployed (per `docs/UNIVERSAL-CONTRACT.md` and `docs/audit/m352-contract-completeness-2026-12-24.md`: 18,675 B runtime, retired). It is still compiled by `package.json` `compile:contract` and has its own tests. It is a second multi-provider executor and its design differs from the canonical `FlashLiquidator`.

### 10.1 Storage layout

Immutables (bytecode, no slot): `owner`, `aavePool`, `router`, `oracle`. Mutable:

| Slot | Variable | Type |
| ---: | --- | --- |
| 0 | `operator` (20 B) + `paused` (1 B) packed | address + bool |
| 1 | `lenders` | mapping(uint8 => address) |
| 2 | `lenderFeeBps` | mapping(uint8 => uint16) |
| 3 | `v2FeeBps` | mapping(address => uint16) |
| 4 | `allowedCall` | mapping(address => mapping(bytes4 => bool)) |
| 5 | `maxLoan` | mapping(address => uint256) |
| 6 | `pending` | bytes32 |
| 7 | `_activeProvider` | address (private) |

Constants: provider ids 1-11, `MAX_LEGS` = 6.

### 10.2 Functions, guards and lines

| Function | Line | Guard | Notes |
| --- | ---: | --- | --- |
| `constructor(owner_, operator_, aavePool_, router_, oracle_, bps)` | 211 | nonzero addresses; operator != owner; bps <= 10000 | seeds `allowedCall[router][multicall] = true`; `bps` parameter is unused after validation |
| `setOperator` | 239 | onlyOwner; nonzero | |
| `setPaused` | 245 | onlyOwner | |
| `setLender(provider, lender, feeBps)` | 250 | onlyOwner; provider 1..11; provider != Solo; lender nonzero; code required; feeBps <= 10000 | stores lender and fee; `lenderFeeBps` used only for `chooseLender` ranking, not for repayment |
| `setAllowedCall(target, selector, allowed)` | 261 | onlyOwner; target nonzero | `(target, selector)` allowlist for external calls |
| `setMaxLoan(asset, cap)` | 267 | onlyOwner; asset nonzero | |
| `setV2Fee(pair, bps)` | 272 | onlyOwner; 1..1000 bps; pair code required | |
| `rescueToken(token, to, amount)` | 278 | onlyOwner; token/to nonzero | works while paused; no `rescueETH` and no `receive` |
| `chooseLender(asset, amount)` | 286 | view | returns cheapest registered lender id and fee with enough available balance; recursive scan 1..11 skipping Solo |
| `executePlan(Plan)` | 319 | onlyKeeper; `!paused`; deadline; amount nonzero; <= 6 legs; provider registered, code, not Solo; `_available >= amount`; `maxLoan` cap; `_validate` | sets `pending` and `_activeProvider`, calls provider entry point, then clears both **without checking that the callback consumed pending** |
| `executeOperation` (simple) | 388 | `_onlyActive()`; initiator == this; hash bound; provider == Aave; asset/amount match | `_settle(plan, amount, premium)`; returns true |
| `executeOperation` (batch) | 401 | active provider; initiator == this; hash; provider == Spark; single asset match | `_settle`; returns true |
| `receiveFlashLoan` | 418 | active provider; hash; provider == Balancer; lengths 1; amount match | `_settle` |
| `onMorphoFlashLoan` | 432 | active provider; hash; provider == Morpho; assets match | `_settle` with fee 0 |
| `uniswapV3FlashCallback` | 440 | active provider; hash; provider == Uni V3; fee side by token0 | `_settle` |
| `onFlashLoan` (ERC-3156) | 448 | active provider; hash; provider 5/9/11; initiator this except DssFlash; token/amount match | `_settle`; returns ERC-3156 hash |
| `onFlashLoan(bytes)` (Euler) | 464 | active provider; hash; provider == Euler | `_settle` fee 0 |
| `uniswapV2Call` | 471 | active provider; hash; provider == Uni V2; sender this; borrowed match | fee from `v2FeeBps` (must be 1..9999); `_settle` |
| `_settle` | 484 | internal | optional liquidation; legs; `current >= minOut`; `current >= fee + floor`; `_repay` |
| `_liquidate` | 493 | internal | requires collateral/user nonzero, debtToCover 0 < debtToCover <= borrowed; `_call(aavePool, liquidationCall.selector)`; approves debt; calls liquidationCall; revokes; requires collateral increase; returns collateral delta only (unspent debt not included in `current`, but `_repay` later uses full token balance) |
| `_runLegs` / `_runLegFrom` | 508 / 513 | internal | cursor starts at collateral if liquidating else asset; each leg requires tokenIn == cursor; `_call(router, multicall)`; approves exact input; `exactInput` with **`amountOutMinimum: 0`**; `multicall(deadline)`; revokes; requires output increase; final cursor must equal asset |
| `_floor` | 544 | internal view | only USD floor (`minProfitUsd`); no bps floor; oracle price and decimals read; `BadPrice`/`BadDecimals` |
| `_repay` | 552 | internal | `available = balanceOf(asset)`; `owed = borrowed + fee`; requires `available >= owed` (`NotProfitable`); emits `PlanExecuted` by self-call; puller gets exact approval, otherwise transfer; profit transferred to immutable `owner` |
| `emitPlanExecuted` | 567 | `msg.sender == address(this)` | event sink |
| `_validate` / `_validateLegs` | 580 / 598 | internal view | validates liquidation call allowlist, leg chain, fee in {100,500,3000,10000}, router multicall allowlist, requires at least one leg when not liquidating, final cursor == asset |
| `_consume` | 612 | internal | hash check, clears pending, `!paused`, decodes `Plan`; does **not** clear `_activeProvider` |
| `_onlyActive` | 619 | internal view | `msg.sender == _activeProvider` and nonzero |
| `_call` | 623 | internal view | `allowedCall[target][selector]` or `CallNotAllowed` |
| `_pulls` | 627 | internal pure | true for Aave, Spark, Compound, Equalizer, DssFlash, Morpho |
| `_side`, `_decimals`, `_approve`, `_transfer`, `_now` | 632-650 | internal | helpers |

Events: `PlanExecuted`, `LenderSet`, `CallSet`, `ActiveProviderChanged`, `OperatorChanged`, `PausedChanged`, `Rescued`.

### 10.3 Revert paths (UniversalExecutor)

All errors lines 110-134: `NotOwner`, `NotOperator`, `Paused`, `ZeroAddress`, `BadRoles`, `BadBps`, `DeadlineExpired`, `UnknownProvider`, `UnsupportedProvider`, `ProviderNotRegistered`, `NoLender`, `ProviderHasNoCode`, `BadRoute`, `BadLegs`, `CapUnset`, `AboveTradeCap`, `CallNotAllowed`, `NotProvider`, `NotPending`, `NotProfitable`, `BadPrice`, `BadDecimals`, `ApproveFailed`, `TransferFailed`, `BadV2Fee`. They are reachable from the matching guards above. The contract has no reentrancy lock error and no gas-cap error.

### 10.4 Trust, reentrancy, allowance and slippage (UniversalExecutor)

- External calls: lender entry points, Aave `liquidationCall`, router `multicall` (both gated by `allowedCall`), oracle `getAssetPrice`, token calls. `aavePool`, `router`, `oracle` are immutables; `lenders` are owner-set with code checks.
- No reentrancy lock; safety rests on one-shot `pending` (cleared in `_consume`) and `_activeProvider`. A callback from the active lender can call back only until `_consume` clears `pending`; an external caller cannot enter callbacks (`_onlyActive`). `onlyKeeper` stops a lender from calling `executePlan` during a callback unless the lender is also the keeper.
- Allowance: Pool approval exact `debtToCover`, revoked after the call; router approval exact input, revoked after each leg; puller approval `owed`, revoked after `executePlan` returns (uses `lender` local, so correct). Profit paid only to immutable `owner`; no treasury and no bribe.
- Slippage: per-leg `amountOutMinimum` is 0; `minOut` and USD floor are checked after all legs in `_settle`; no bps floor. A sandwich causes revert at `NotProfitable` and gas loss.
- Finding U1 (medium): `executePlan` clears `pending` and `_activeProvider` after the lender call without asserting the callback consumed them (unlike the canonical contract's `NotPending` checks). A registered lender that returns without calling back makes the call succeed with no settlement; no funds are moved, but the "callback ran" property is not enforced by the contract. Proposed: add the same `pending == 0 && _activeProvider == 0` checks.
- Finding U2 (medium): `_liquidate` returns only the seized-collateral amount, not the unspent borrowed principal, so `_settle`'s `current >= fee + floor` check ignores unspent borrowed; `_repay` still checks the full balance so repayment is safe, but the profit-floor check is weaker than the canonical contract's. Proposed: measure `unspent = borrowed - covered` and include it in the floor check.
- Finding U3 (low): `lenderFeeBps` is only used for ranking; the actual repayment fee comes from the callback and is not compared to the registry fee. A mis-ranked fee can make `chooseLender` pick the wrong lender. Proposed: use the callback fee in events and check/update the registered fee, or document the ranking-only role.
- Finding U4 (info): `constructor`'s `bps` argument is validated but never stored or used; dead parameter. Proposed: remove or store; needs deploy/ABI check.
- Finding U5 (info): no `rescueETH` and no `receive`, so ETH sent to the contract would revert; no stuck-ETH path exists. No change needed.
- Finding U6 (info): `_validateLegs` requires static fee tiers {100,500,3000,10000}; no V4 leg support and no pool allowlist beyond the router selector gate; the router itself is immutable and assumed honest.

## 11. Live-versus-repo mismatches and documentation drift

| Item | Live chain reads | Repo says | Verdict |
| --- | --- | --- | --- |
| Mainnet `minProfitBps` | **1** (block 26,709,513, 2026-12-25 11:39:50 PST) | `config/chains/ethereum.json` constructor value 10; `AGENTS.md` says live `minProfitBps` 10 and target 1; `docs/LIQUIDATION.md` says 10 | **Chain wins: live is 1.** Update config/docs/record after confirming with a second read. |
| Mainnet live source | 7,678 B hash `0xd273…da47`, source not verified on Etherscan, matches stored Standard JSON | Repo `contracts/FlashLiquidator.sol` is 22,681 B universal source, not deployed | Live is older build; no source match with current file; expected per docs. |
| Base v4 live source | 7,678 B hash `0x58aa…a5b62`, not verified (Base Etherscan FAILED) | `data/executor-deployment.json` says old hash-only build, does not match source at `30aec62` | Confirmed stale build; source unverified. |
| Base contract named in config | `src/chains.ts` points Base at `0xb157…807d` (live old build); docs say Base not live | Mixed: `docs/LIQUIDATION.md` calls Base not live; config still names the old address | Keep clearly labelled as old/unwired; do not claim Base live. |
| Arbitrum live contract | `0x3183…D076` 13,436 B solc 0.8.24, no operator/minProfitBps getters, source not verified; `src/chains.ts` Arbitrum `flashLiquidator` = zero address | `docs/UNIVERSAL-CONTRACT.md` lists it as old replaced at next deploy | Live contract not wired; source unavailable; no verification possible. |
| Owner address on Arbitrum | 23-byte EIP-7702 delegation to `0x63c0…e32b` | Repo treats owner as cold owner EOA | **Live fact differs on Arbitrum only**; report to Chenzo, no contract change. |
| Profit recipient | Live mainnet/Base: immutable owner only | Current universal source adds mutable `treasury`; docs still say "only immutable owner" | Current source and docs disagree; fix docs or remove treasury (needs Chenzo decision). |
| `minProfitBps` NatSpec | Live mainnet source comments say collateral oracle value; code uses covered debt | Some docs still repeat collateral wording | Code wins; comment stale. |
| Base `fl-v2` name | No deployed contract named `fl-v2`; Base v2 `0x931a…E083` is the v2 deployment | Repo `fl-v2` is a separate public repo with `dist/fl-v2.zip` | Name is ambiguous; recorded explicitly. |
| Camelot V2 router `0xc873…448d` | 14,739 bytes code on Arbitrum, 0 bytes on Ethereum/Base | Spec lists it under `docAddresses` as a known address, not a role | Not Chenzo's per task; it is a router contract on Arbitrum only. |

## 12. Proposed contract changes (not applied; require Chenzo's approval)

These are proposals only. **No contract file was edited in this task.** Every change needs Chenzo's approval and a deploy (current source is not live anywhere):

1. **C1**: separate `HealthReadFailed` from `BorrowerHealthy` in `_requireLiquidatable`; a failed staticcall must not masquerade as a health result.
2. **C2**: narrow `_attemptLiquidation`'s catch or bubble the last Aave revert reason when retries exhaust, so an operator can see why Aave refused (paused reserve, grace period, dust guard) and does not pay for 4 blind attempts.
3. **C3**: add per-leg minimum output for V3/V4 swaps derived from the route quote or the debt floor, to turn a sandwich into a clear revert with a per-leg bound rather than a final-balance revert (or keep private-bundle sends as the only path).
4. **C4**: replace `payable(block.coinbase).transfer(bribe)` with `call{value: bribe}("")` that reverts `BribeFailed`, or document the 2,300-gas limit and keep it as owner-controlled.
5. **C5**: fix the `_pendingFlash` comment or move the binding to transient slot 1.
6. **C6**: decide whether `treasury` stays; if it stays, correct every “profit goes only to immutable owner” statement in contract NatSpec and docs.
7. **C7-C9**: refuse owner-as-operator in `setOperator`, add events to the pool/fee allowlist setters, remove the duplicated `_requireLiquidatable` call in `liquidateRoute`.
8. **U1-U4** for retired `UniversalExecutor.sol`: add post-loan pending/active-provider checks, include unspent borrowed in the floor check, stop treating `lenderFeeBps` as a repayment fact, and remove or store the unused constructor `bps`; or keep the contract retired and remove it from `compile:contract` only with Chenzo's approval (docs already say it is retired).

None of these changes is made by this audit; the repo source and the live contracts are unchanged.

## 13. What this audit did not prove

- Source-level audit of the live Arbitrum `RouteExecutor` and the four Base history contracts is **not possible**: their source is unverified and the Base Etherscan read fails on the free plan. Their function lists, events, reverts and complete storage layouts are unverified; only observed byte sizes, hashes, getters and raw slots are facts above.
- The live mainnet `FlashLiquidator` source match rests on the repository's stored Standard JSON and its checker record; Etherscan itself does not show verified source for the live address. The bytecode hash was re-read fresh and matches the stored record.
- No mainnet fork or unit test was run in this audit (the sibling tasks own the code and test work); no transaction was sent and no key was used.
- The current universal source's storage slot numbers are read from declaration order (no deployed address exists to verify them on chain); transient slot numbers come from the assembly constants. A compile/disassembly check in the build task should confirm the layout.
