# Universal contract

One Solidity source for the keeper's on-chain work on every supported EVM chain:
`contracts/FlashLiquidator.sol`. Aave liquidation, flash loans from all eighteen
wired lender families, the swap route, and the keeper send path live in one
contract, `FlashLiquidator`. Per-chain differences are deploy and init settings,
not separate code. This page records the inventory, what merged, what stays
separate and why, the per-chain settings, and what Solana would need.

**State: source, configs, tests and docs, with the 22,702-byte universal runtime
live on Base and Arbitrum only.** Live reads on 2026-12-30 03:20:37 PST show it at
Base `0x112099031934f552A4e97c25E7F1746b02e89d91` (block 77,196,308) and Arbitrum
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (block 538,034,518). Ethereum mainnet
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` is still the older 7,678-byte build
(block 26,742,780). No new deploy, signature or send was made for the current
source; the mainnet deploy and owner setup wait on
[UNIVERSAL-DEPLOY-PLAN.md](UNIVERSAL-DEPLOY-PLAN.md).

## What merged into one source

The file `contracts/FlashLiquidator.sol` (2,270 lines, 99,035 bytes) holds every
contract of the keeper:

| Contract in the file | Kind | Runtime size | What it is |
| --- | --- | --- | --- |
| `FlashLiquidator` | deployable, tier 0 | 22,702 B (limit 24,576 B, margin 1,874 B; initcode 48,886 B) | The front door: constructor, `configureUniversal`, three entry points (`liquidate`, `liquidateRoute`, `execute`), admin setters, pause, rescue, reentrancy lock, gas cap, caps. Inherits `UniversalLiquidatorBase`. |
| `UniversalLiquidatorBase` | abstract | no own runtime | Shared storage, structs, errors, events, immutables (`owner`, `pool`, `vault`, `router`, `oracle`), loan settlement (`_liquidateAndMeasure`, `_settleLiquidationPlan`, `_settleRoutePlan`), leg validation, swap helpers (`_swapPackedPath`, `_runLegs`), provider gating, pull checks. |
| `UniversalCallbacks` | deployed by the `FlashLiquidator` constructor | 24,403 B (margin 173 B; initcode 25,184 B) | Delegatecall module: the 18-way `borrow` dispatcher, the 17 provider callbacks, `_open`, `_close`, and the V4 `unlockCallback`. |
| Interfaces (`IAaveOracle`, `IAavePool`, `IBalancerV2Vault`, `IBalancerV3Vault`, `IComet`, `IDodo`, `IDssFlash`, `IEulerVault`, `IFluid`, `IMorpho`, `ISoloMargin`, `IERC20`) and `IFlashLiquidatorEvents` | interfaces only | no runtime | External call shapes for the lenders and the event sink. |

The names `RouteExecutorBase`, `RouteCallbacks` and `RouteExecutor` are retired.
The 18 lender families that used to exist only in the non-deployed
`RouteCallbacks`/`RouteExecutor` now fund `FlashLiquidator` itself:

- `liquidate(Params)` is the legacy entry point kept for the live mainnet ABI:
  Balancer V2 (id 2) funds it and SwapRouter02 swaps one owner-allowed packed V3
  path.
- `liquidateRoute(LiquidationRoute)` is the universal liquidation: any enabled
  provider id 1 to 18 funds it, Aave `liquidationCall` repays the borrower on the
  debt asset, and the seized collateral is swapped back to the debt asset through
  V3 or V4 legs (`_runLegs` in `UniversalCallbacks`).
- `execute(Route)` is the funding-and-swap route for the same 18 providers.

All three entry points are `nonReentrant`, `onlyKeeper`, refuse while `paused`,
check the deadline, the gas cap and the per-asset `maxLoan` cap before any loan,
and pay profit only to the immutable cold owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`. `rescueToken` and `rescueETH` work
while paused. The constructor `minProfitBps` setting is 1 bps on Ethereum, Base and Arbitrum (live reads 2026-12-30 5:43 PM PST at blocks 26,747,065, 77,455,269 and 538,219,903; owner target 1 bps) and lenient lender acceptance are unchanged.

## What stays separate and why

Only `UniversalCallbacks`, and for one reason: **EIP-170**. The 24,576-byte
runtime limit cannot hold the front door and the 18-family loan dispatcher in one
contract. Measured with `forge build --sizes` (optimizer on, 200 runs, solc
0.8.26): `UniversalCallbacks` is 24,403 B, leaving 173 B of margin; adding the
front door to it would exceed the limit by more than 19,000 B.

It is not a second deployable contract:

- `FlashLiquidator`'s constructor deploys `new UniversalCallbacks(...)` and checks
  its code length (`NotInitialised`). The module lives as long as the front door,
  takes no owner setup, and needs no registry.
- It is called only by `delegatecall` from `FlashLiquidator`, so it reads and
  writes the front door's storage and sees the front door's `msg.sender`. A direct
  call is refused: `if (address(this) == _self) revert NotSelf()`.
- The module is a pure function of the constructor arguments (the same seven as
  the front door), so it is identical on every chain with no per-chain settings.
- One source file, one artifact (`contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.{abi,bin}`):
  the creation bytecode includes the module's creation bytecode.

No other piece stayed separate. `RouteExecutorBase`, `RouteCallbacks` and
`RouteExecutor` were merged and deleted.

## Contract and contract-like file inventory

Reads on 2026-12-21 at 10:47:52Z to 10:48:02Z (Ethereum block 26,678,256; Base
73,298,514; Arbitrum 535,337,098). Live state is what the chain answers; the
source tree is this commit.

| Path | Kind | Size | What it does | Live? |
| --- | --- | --- | --- | --- |
| `contracts/FlashLiquidator.sol` | canonical source, one file | 99,035 bytes; `FlashLiquidator` runtime 22,702 B, `UniversalCallbacks` runtime 24,403 B | Universal liquidator, route executor and callback module. The only deployable contract. | **Yes on Base and Arbitrum; not on mainnet** — the 22,702-byte runtime is live at Base `0x112099031934f552A4e97c25E7F1746b02e89d91` and Arbitrum `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (fresh read 2026-12-30 03:20:37 PST at blocks 77,196,308 and 538,034,518). The Ethereum mainnet `0xeD36Fb8…C0Fa` is still the older 7,678-byte build. |
| `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (Ethereum mainnet, source in `docs/verification/flash-liquidator.standard-input.json`) | deployed contract | 7,678 B runtime | The live mainnet `FlashLiquidator` from an older 7,678-byte source (Balancer V2 path only, no caps, no gas cap, no `liquidateRoute`). | **Yes — the mainnet live keeper contract.** Owner `0xbdf5…407a`, operator `0x7e0E…350f`, `minProfitBps` 1, not paused; fresh read 2026-12-30 03:20:37 PST at block 26,742,780, code hash `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`. |
| `0x112099031934f552A4e97c25E7F1746b02e89d91` (Base) | deployed contract | 22,702 B runtime | The live Base universal `FlashLiquidator` from this tree's source. | **Yes — live.** Code hash `0x7fbf97feeaa78c82279b442e783d89d050fcd7b232551959a48ff65b847f725c`, owner `0xbdf5…407a`, operator `0x7e0E…350f`, `minProfitBps` 1, not paused; fresh read 2026-12-30 03:20:37 PST at block 77,196,308 on `base-rpc.publicnode.com`. The old Base `0xb157626af1AFC4438222895540Fad665D97C807d` (7,678 B) is history. |
| `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (Arbitrum One) | deployed contract | 22,702 B runtime | The live Arbitrum universal `FlashLiquidator`; same address as chain 1 with a different code hash. | **Yes — live.** Code hash `0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815`, owner `0xbdf5…407a`, operator `0x7e0E…350f`, `minProfitBps` 1, not paused; fresh read 2026-12-30 03:20:37 PST at block 538,034,518 on `arb1.arbitrum.io`. The old Arbitrum `RouteExecutor` `0x31837899Aa8e17a5EF802A17e86149216545D076` (13,436 B) is history. |
| `docs/verification/flash-liquidator.standard-input.json` + `docs/verification/check-source.mjs` | stored verification input and its checker | old live source, 7,678 B compiled | The standard-json that verifies the live mainnet source; the checker reports that the on-disk source has moved on. | Reference for the live mainnet contract. |
| `contracts/test/FlashLiquidator.t.sol`, `FlashLiquidator.fork.t.sol`, `Properties.t.sol`, `Properties.fork.t.sol`, `CloseFactor.fork.t.sol`, `FeeReads.fork.t.sol`, `PairQuotes.fork.t.sol`, `LenderConformance.fork.t.sol`, `LenderConformanceMainnet.fork.t.sol`, `RouteExecutor.fork.t.sol`, `RouteExecutorProviders.t.sol`, `RouteExecutorProviders.fork.t.sol`, `UniversalLiquidation.t.sol`, `UniversalLiquidation.fork.t.sol` | 14 test files | test code only | Test doubles (mock vault, pool, router, V4 PoolManager) and suites for the canonical contract. `UniversalLiquidation.t.sol` is the 50-test universal suite; `UniversalLiquidation.fork.t.sol` is the mainnet fork proof. | Never deployed. |
| `tests-audit/FlashLiquidator.audit.t.sol` | audit test suite | test code only | Adversarial suite for the quarantined parallel design below. Built only with `FOUNDRY_TEST=tests-audit`. | Never deployed. |
| `incomplete-contract-pieces/audited-parallel-design/FlashLiquidator.sol` and its `.audit.t.sol` | quarantined earlier design | not built, not imported | The first parallel liquidator design, superseded by the canonical file. | Never deployed; `check:contracts` keeps it quarantined. |
| `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi` and `.bin` | compiler output (gitignored) | ABI 141 entries; creation code 48,886 B | The artifact `src/abi.ts`, `scripts/deploy.ts` and `scripts/deploy-universal.ts` read. Other interface `.abi` files in `contracts/build` are solcjs side outputs. | Not deployed. |
| `scripts/deploy.ts` | deploy tool | script | Deploys the universal `FlashLiquidator` with the chain's seven constructor arguments (preflight by default, `--confirm` to send, gated). | Tooling. |
| `scripts/deploy-universal.ts` | prepare-only plan tool | script | Prints the constructor call, the ordered owner setup calls, verification and readiness steps. Reads no key, sends nothing, calls no RPC. | Tooling. |
| `scripts/chains-config-check.ts` + `config/chains/{ethereum,base,arbitrum}.json` | settings check and three config files | JSON configs | Per-chain settings at deploy or init, with source and read time for each value. | Settings for the next deploy. |
| `src/abi.ts`, `src/chains.ts`, `spec/keeper.spec.json` | typed ABI, chain entries, spec | TypeScript and JSON | The keeper's view of the contract: ABI (68 functions, 21 events; the repository artifact has 141 entries), chain addresses, 18 provider rows, 50 errors. | Feeds the keeper. |

## Per-chain settings

The contract is the same on every chain. The values below come from
`config/chains/`; each value there carries its source, block, RPC and read time.
The gate `npm run check:chains` checks the files offline against `src/chains.ts`
and the spec, including EIP-55 checksums, the cold owner and hot operator, the
provider evidence rows, and the cap formula. The live contract rows above were
freshly read on 2026-12-30 03:20:37 PST at Ethereum block 26,742,780, Base block
77,196,308 and Arbitrum block 538,034,518.

| Setting | Ethereum mainnet (1) | Base (8453) | Arbitrum One (42161) |
| --- | --- | --- | --- |
| Read at | 2026-12-21T10:47:52Z, block 26,678,256, `ethereum-rpc.publicnode.com` | 2026-12-21T10:47:58Z, block 73,298,514, `base.drpc.org` | 2026-12-21T10:48:02Z, block 535,337,098, `arb1.arbitrum.io` |
| `owner` (constructor, immutable) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | same | same |
| `operator` (constructor) | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | same | same |
| Aave V3 Pool (`pool`) | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` (69 reserves) | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` (21 reserves) |
| Balancer V2 Vault (`vault`) | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (24,512 B) | same | same |
| SwapRouter02 (`router`) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `0x2626664c2603336E57B271c5C0b26F421741e481` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| Aave oracle (`oracle`) | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7` |
| Wrapped native (`weth`) | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `0x4200000000000000000000000000000000000006` | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` |
| `swapFee` (configureUniversal) | 500 (0.05%) | 500 | 500 |
| Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | same | `0x6c247b1F6182318877311737BaC0844bAa518F5e` — **candidate, still unaccepted** pending Chenzo's decision; the live Arbitrum contract is already deployed at `0xeD36Fb8…C0Fa` |
| Uniswap V4 PoolManager | `0x000000000004444c5dc75cB358380D2e3dE08A90` | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` — **candidate, still unaccepted** pending Chenzo's decision; provider 14 stays off |
| Uniswap V3 factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | `0x1F98431c8aD98523631AE4a59f267346ea31F984` |
| WETH/USDC 0.05% pool (`setAllowedPool`) | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | `0xd0b53D9277642d899DF5C87A3966A349A798F224` | `0xC6962004f452bE9203591991D15f6b388e09E8D0` |
| `maxGasPriceWei` | 50,000,000,000 (50 gwei) | same | same |
| `maxLoan[WETH]` | 3,359,366,181,663,773,132,595 wei (about $5,000,000 at $1,488.376) | 3,348,593,849,993,210,660,336 wei (about $5,000,000 at $1,493.164) | 3,348,513,020,141,723,623,516 wei (about $5,000,000 at $1,493.200) |
| `maxLoan[USDC]` | 5,000,700,098,013 units (about $5,000,000 at $0.99986) | 5,000,793,976,059 units (at $0.99984) | 5,000,555,761,767 units (at $0.99989) |
| Enabled provider ids (`configureUniversal`) | 17: 1–8, 10–18 (id 9 Equalizer has no mainnet deployment) | 10: 1, 2, 3, 4, 5, 6, 8, 12, 13, 14 | 5: 1, 2, 4, 12, 13 (id 14 stays off until the PoolManager candidate is confirmed) |

The cap values use the rule in `policy.json` (`maxDebtToCoverUsd` = 5,000,000)
and the oracle price read at the same block: `value = floor(usdCap * 10^decimals *
10^8 / oraclePrice8)`. The gate recomputes each one with BigInt.

Base notes: Spark (7), dYdX Solo (10) and Maker DssFlash (11) read 0 bytes at the
probed Ethereum addresses; ids 9 and 15 to 18 have no Base address this tree can
name. Id 12 (Aave V3 batch) uses the same Pool as id 1. All 18 evidence rows with
the probed address and code size are in `config/chains/base.json`.

Arbitrum notes: 13 (Balancer V3 Vault `0xbA1333333333a1BA1108E8412f11850A5C319bA9`,
24,538 B) is verified on chain. The live Arbitrum universal `FlashLiquidator`
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` reads 22,702 bytes, code hash
`0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815`, `minProfitBps` 1,
operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, not paused, at block 538,034,518
(2026-12-30 03:20:37 PST); the older `RouteExecutor` `0x31837899…D076` is history. The
Morpho and V4 PoolManager candidates come from the older Arbitrum `RouteExecutor`
deployment input (`docs/audit/contract-verify-plan-2026-12-20.md:142-143`) and answer
the expected interfaces; they remain candidates, not accepted settings, pending
Chenzo's decision. `npm run deploy:universal -- --chain arbitrum` refuses until
`--accept-candidates` is passed on purpose.

## Config file shape

Each file has: `schema` (`universal-liquidator-chain-config/1`), `chainId`, `name`,
`readAtUtc`, `block`, `rpc`, `constructor` (owner, operator, vault, pool, router,
oracle, `minProfitBps` 1), `configureUniversal` (morpho, poolManager, v3Factory,
weth, usdc, `swapFee` 500, `candidateFields`, `providers`, and an 18-row
`providerEvidence` list with address, code size, read source and note),
`limits` (`maxGasPriceWei`, `maxLoan` per asset with address, decimals, oracle
price, USD cap, value and source), `swapPools`, and `notes`. Every non-zero value
has a source string.

## Contracts the docs said were needed but were not created

`docs/LIQUIDATION.md` had 48 requirements with two open items (UNI-06, COM-05) and
`criticality.json` carries the same picture. After this work `npm run
check:liquidation` prints 48 requirements (47 met, 0 open, 1 not-needed).

| Item | Verdict | What was built or the proof it is not needed |
| --- | --- | --- |
| UNI-06 — Uniswap V4 inaccessible from the liquidator | **Built** | `liquidateRoute` swaps seized collateral through V3 or V4 legs; a V4 leg runs inside the PoolManager `unlock` callback (`unlockCallback` in `UniversalCallbacks`) after the owner allowlists the pool key with `setAllowedV4Pool`. Unit proof: `testLiquidateRouteV4LegReachesPoolManager` (a liquidation with a V4 leg swaps through the mock PoolManager and pays the owner) and its refusal twin `testV4LegRefusedWhenKeyNotAllowed`. The V4 PoolManager unit test uses a mock PoolManager; no live PoolManager fork test was run for this item. The mainnet fork file proves the real Balancer V2 loan, real SwapRouter02 V3 swap and profit to the owner (`contracts/test/UniversalLiquidation.fork.t.sol`, 1 test). Red proof: removing the `allowedV4Pool` check turns `testV4LegRefusedWhenKeyNotAllowed` red, restore is green. |
| COM-05 — Comet has no `flashLoan` | **NOT NEEDED** | No contract can add this. Compound V3 Comet on Ethereum mainnet and Base expose no `flashLoan`, `flashFee` or `maxFlashLoan`; calls revert empty. A flash-loan entry point is the lender's own code; a borrower-side wrapper would have no source of funds. `testForkCompoundCometHasNoFlashLoan` (in `contracts/test/LenderConformanceMainnet.fork.t.sol`, mainnet fork, 19 passed) proves the absence on chain before any loan attempt. Id 5 stays enabled for ERC-3156 Comet-compatible lenders and is listed disabled or enabled per chain from the code read: enabled on Ethereum and Base (Comet code exists and the id 5 path completes against a mock ERC-3156 lender in the unit suite via `testCometIsRepaidByTheERC3156PullAndReturnsTheHash`). |

## Solana is not EVM

Solana cannot run this contract and is not an EVM chain: it has no EVM bytecode,
no `DELEGATECALL`, no EIP-170 contract account, and accounts are passed as an
instruction's account list rather than stored in contract storage. The keeper's
EVM chains (1, 8453, 42161) share one contract bytecode; Solana would be a second,
separate codebase.

What a Solana liquidation keeper would need as its own program:

- A program in Rust (Anchor or native Solana program), with a program id per
  cluster (mainnet-beta, devnet), a program-data account for settings, and PDAs
  for the keeper authority and any per-lender state.
- The lending venues: Aave V3 is not deployed on Solana, so there is no Aave Pool
  or `liquidationCall`. The program needs its own per-venue liquidation adapters
  for the Solana lending protocols that exist (each with its own accounts, health
  check and liquidation instruction), not the 18 EVM lender ids.
- Flash liquidity: Solana programs with their own flash-loan or atomic
  borrow-repay instructions (or a Jupiter-style atomic swap route), each with a
  callback interface that differs from ERC-3156, ERC-3156 and the 17 EVM callbacks.
- Swap: a Solana DEX router or CPI to AMM programs, with per-pool accounts and
  slippage bounds, instead of SwapRouter02 and a packed V3 path; V4's flash
  accounting has no Solana equivalent.
- Keys: an owner keypair kept cold (or a multisig) that receives profit, and a
  separate operator keypair; a cap per mint (base units) and a compute-unit price
  cap, because Solana fees are measured in compute units and prioritization fees,
  not gwei.
- Per-cluster config with the same sourced fields as `config/chains/`: venue
  ids, mints, caps, owner, operator, read block/slot.
- Tests and guards of its own: program unit tests, a validator fork test for real
  venues, and red-then-green guard proofs; the EVM Foundry suite proves nothing
  about Solana code.

None of that is built here. No Solana program, config file or test is claimed.

## Tests and gates for the universal contract

- `contracts/test/UniversalLiquidation.t.sol`: 50 unit tests covering the three
  entry points, Balancer V2 and Aave loans, V3 and V4 legs, the 10 bps floor, the
  route `minProfit` floor, caps, gas cap, deadline, pause on all three entries,
  rescue while paused, the reentrancy lock, provider gating, configure-once and
  settings validation, callback authentication, and the size margin.
- `contracts/test/UniversalLiquidation.fork.t.sol`: 1 mainnet fork test (real
  Balancer V2 flash loan, real Uniswap V3 swap via SwapRouter02, profit to the
  owner).
- `contracts/test/LenderConformanceMainnet.fork.t.sol`: 19 mainnet fork tests over
  the 18 provider ids (15 families complete real zero-profit and positive-profit
  loans; the id 5 Comet, id 9 Equalizer and id 10 Solo proofs are refusals).
- Guard red proofs: 12 mutations of the universal guards each turned their test
  red and were restored green; the rows are in
  [TEST-RED-PROOFS.md](TEST-RED-PROOFS.md).
- `scripts/chains-config-check.ts` (`npm run check:chains`): 24 tests in
  `tests/chains-config.test.ts` prove the gate passes the real files and refuses
  each bad input.
- `scripts/deploy-universal.ts` (`npm run deploy:universal`): 17 tests in
  `tests/deploy-universal.test.ts` prove the plan order and each refusal for a
  missing guard input.
- Gates: `forge build` (warnings as errors), `forge lint`, `forge test`,
  `FOUNDRY_TEST=tests-audit forge test`, the mainnet fork suites, `npm run
  check:liquidation`, `npm run check:chains`, `npm run check:spec`, `npm run
  verify`. Outcomes are recorded in `docs/CHANGELOG.md` for this change.
