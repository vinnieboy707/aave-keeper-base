# Universal contract

One Solidity source for the keeper's on-chain work on every supported EVM chain:
`contracts/FlashLiquidator.sol`. Aave liquidation, flash loans from all eighteen
wired lender families, the swap route, and the keeper send path live in one
contract, `FlashLiquidator`. Per-chain differences are deploy and init settings,
not separate code. This page records the inventory, what merged, what stays
separate and why, the per-chain settings, and what Solana would need.

**State: source, configs, tests and docs only. The universal contract is not
deployed on any chain, no send was made, and no key was used.** The live contracts
listed in the inventory below are the older ones and stay unchanged until the owner
runs [UNIVERSAL-DEPLOY-PLAN.md](UNIVERSAL-DEPLOY-PLAN.md).

## What merged into one source

The file `contracts/FlashLiquidator.sol` (2,289 lines, 100,035 bytes) holds every
contract of the keeper:

| Contract in the file | Kind | Runtime size | What it is |
| --- | --- | --- | --- |
| `FlashLiquidator` | deployable, tier 0 | 22,591 B (limit 24,576 B, margin 1,985 B; initcode 48,674 B) | The front door: constructor, `configureUniversal`, three entry points (`liquidate`, `liquidateRoute`, `execute`), admin setters, pause, rescue, reentrancy lock, gas cap, caps. Inherits `UniversalLiquidatorBase`. |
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
while paused. The constructor `minProfitBps` setting (1 bps on Ethereum, 10 on Base and Arbitrum, owner target 1 bps) and lenient lender acceptance are unchanged.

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
| `contracts/FlashLiquidator.sol` | canonical source, one file | 100,035 bytes; `FlashLiquidator` runtime 22,591 B, `UniversalCallbacks` runtime 24,403 B | Universal liquidator, route executor and callback module. The canonical deployable contract. | **No** — not deployed on any chain. This is the source the deploy plan deploys. |
| `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (Ethereum mainnet, source in `docs/verification/flash-liquidator.standard-input.json`) | deployed contract | 7,678 B runtime | The live mainnet `FlashLiquidator` from an older 7,678-byte source (Balancer V2 path only, no caps, no gas cap, no `liquidateRoute`). | **Yes — the only live keeper contract.** Owner `0xbdf5…407a`, operator `0x7e0E…350f`, `minProfitBps` 1 (live read 2026-12-25 11:54 PST at block 26,709,586, `docs/LIQUIDATION.md`), not paused. |
| `contracts/UniversalExecutor.sol` | second compiled contract, prepared | 28,454 bytes; `UniversalExecutor` runtime 19,491 B, creation 20,202 B (EIP-170 margin 5,085 B), `forge build --sizes` 2026-12-29 01:40 UTC | The older one-call executor: `executePlan` (Aave liquidation plus up to 6 V3 legs, providers 1 to 11, Solo refused), owner lender registry, (target, selector) allowlist, per-asset caps, profit to immutable owner. Deployed by `npm run universal:deploy`, documented in [UNIVERSAL-EXECUTOR.md](UNIVERSAL-EXECUTOR.md). | **No** — not deployed on any chain. |
| `0xb157626af1AFC4438222895540Fad665D97C807d` (Base, recorded in `data/executor-deployment.json`) | deployed contract | 7,678 B runtime | An older hash-only Base v4 build, not proved to match this tree's source. | **No** — history. Base is not live. |
| `0x31837899Aa8e17a5EF802A17e86149216545D076` (Arbitrum One) | deployed contract | 13,436 B runtime | The older 4-argument Arbitrum `RouteExecutor`. No `operator()` or `minProfitBps()` getter (both reads revert). Not wired to the keeper's send path. | **Yes, deployed; replaced at the next deploy.** Owner `0xbdf5…407a`, not paused. |
| `docs/verification/flash-liquidator.standard-input.json` + `docs/verification/check-source.mjs` | stored verification input and its checker | old live source, 7,678 B compiled | The standard-json that verifies the live mainnet source; the checker reports that the on-disk source has moved on. | Reference for the live mainnet contract. |
| `docs/verification/flash-liquidator-universal.standard-input.json` + `docs/verification/check-universal-source.mjs` | stored verification input and its keyless checker for the universal build | current source, 48,674 B creation / 22,591 B runtime, seven mainnet constructor arguments ending in `minProfitBps` 1 | The Standard JSON input and checker for the next deploy. No address exists yet, so the checker is offline and prints `SOURCE INPUT READY (NOT DEPLOYED)`. | Ready; not deployed. |
| `contracts/test/CloseFactor.fork.t.sol`, `FeeReads.fork.t.sol`, `FlashLiquidator.fork.t.sol`, `FlashLiquidator.t.sol`, `LenderConformance.fork.t.sol`, `LenderConformanceMainnet.fork.t.sol`, `PairQuotes.fork.t.sol`, `Properties.fork.t.sol`, `Properties.t.sol`, `RouteExecutor.fork.t.sol`, `RouteExecutorProviders.t.sol`, `RouteExecutorProviders.fork.t.sol`, `UniversalExecutor.fork.t.sol`, `UniversalExecutor.t.sol`, `UniversalLiquidation.fork.t.sol`, `UniversalLiquidation.t.sol`, `UniversalLiquidationArbitrum.fork.t.sol` | 17 test files | test code only | Test doubles (mock vault, pool, router, V4 PoolManager) and suites for the canonical contract. `UniversalLiquidation.t.sol` is the 50-test universal suite; `UniversalLiquidation.fork.t.sol` is the mainnet fork proof; `UniversalLiquidationArbitrum.fork.t.sol` is the Arbitrum fork proof; `UniversalExecutor.t.sol` and `UniversalExecutor.fork.t.sol` cover the older one-call executor. | Never deployed. |
| `tests-audit/FlashLiquidator.audit.t.sol` | audit test suite | test code only | Adversarial suite for the quarantined parallel design below. Built only with `FOUNDRY_TEST=tests-audit`. | Never deployed. |
| `incomplete-contract-pieces/audited-parallel-design/FlashLiquidator.sol` and its `.audit.t.sol` | quarantined earlier design | not built, not imported | The first parallel liquidator design, superseded by the canonical file. | Never deployed; `check:contracts` keeps it quarantined. |
| `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi` and `.bin` | compiler output (gitignored) | ABI 141 entries; creation code 48,674 B | The artifact `src/abi.ts`, `scripts/deploy.ts` and `scripts/deploy-universal.ts` read. Other interface `.abi` files in `contracts/build` are solcjs side outputs. | Not deployed. |
| `scripts/deploy.ts` | deploy tool | script | Deploys the universal `FlashLiquidator` with the chain's seven constructor arguments (preflight by default, `--confirm` to send, gated). | Tooling. |
| `scripts/deploy-universal.ts` | prepare-only plan tool | script | Prints the constructor call, the ordered owner setup calls, verification and readiness steps. Reads no key, sends nothing, calls no RPC. | Tooling. |
| `scripts/chains-config-check.ts` + `config/chains/{ethereum,base,arbitrum}.json` | settings check and three config files | JSON configs | Per-chain settings at deploy or init, with source and read time for each value. | Settings for the next deploy. |
| `src/abi.ts`, `src/chains.ts`, `spec/keeper.spec.json` | typed ABI, chain entries, spec | TypeScript and JSON | The keeper's view of the contract: ABI (68 functions, 21 events; the repository artifact has 141 entries), chain addresses, 18 provider rows, 50 errors. | Feeds the keeper. |

## Per-chain settings

The contract is the same on every chain. The values below come from
`config/chains/`; each value there carries its source, block, RPC and read time.
The gate `npm run check:chains` checks the files offline against `src/chains.ts`
and the spec, including EIP-55 checksums, the cold owner and hot operator, the
provider evidence rows, and the cap formula.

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
| Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | same | `0x6c247b1F6182318877311737BaC0844bAa518F5e` — confirmed 2026-12-28 against the official Morpho addresses page |
| Uniswap V4 PoolManager | `0x000000000004444c5dc75cB358380D2e3dE08A90` | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` — confirmed 2026-12-28 against the official Uniswap v4 deployments page |
| Uniswap V3 factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | `0x1F98431c8aD98523631AE4a59f267346ea31F984` |
| WETH/USDC 0.05% pool (`setAllowedPool`) | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | `0xd0b53D9277642d899DF5C87A3966A349A798F224` | `0xC6962004f452bE9203591991D15f6b388e09E8D0` |
| `maxGasPriceWei` | 50,000,000,000 (50 gwei) | same | same |
| `maxLoan[WETH]` | 3,359,366,181,663,773,132,595 wei (about $5,000,000 at $1,488.376) | 3,348,593,849,993,210,660,336 wei (about $5,000,000 at $1,493.164) | 3,348,513,020,141,723,623,516 wei (about $5,000,000 at $1,493.200) |
| `maxLoan[USDC]` | 5,000,700,098,013 units (about $5,000,000 at $0.99986) | 5,000,793,976,059 units (at $0.99984) | 5,000,555,761,767 units (at $0.99989) |
| Enabled provider ids (`configureUniversal`) | 17: 1–8, 10–18 (id 9 Equalizer has no mainnet deployment) | 10: 1, 2, 3, 4, 5, 6, 8, 12, 13, 14 | 7: 1, 2, 3, 4, 12, 13, 14 (ids 3 and 14 enabled 2026-12-28 after the Arbitrum fork proofs passed on `arb1.arbitrum.io`) |

The cap values use the rule in `policy.json` (`maxDebtToCoverUsd` = 5,000,000)
and the oracle price read at the same block: `value = floor(usdCap * 10^decimals *
10^8 / oraclePrice8)`. The gate recomputes each one with BigInt.

Base notes: Spark (7), dYdX Solo (10) and Maker DssFlash (11) read 0 bytes at the
probed Ethereum addresses; ids 9 and 15 to 18 have no Base address this tree can
name. Id 12 (Aave V3 batch) uses the same Pool as id 1. All 18 evidence rows with
the probed address and code size are in `config/chains/base.json`.

Arbitrum notes: 13 (Balancer V3 Vault `0xbA1333333333a1BA1108E8412f11850A5C319bA9`,
24,538 B) is verified on chain. Morpho Blue
`0x6c247b1F6182318877311737BaC0844bAa518F5e` and the Uniswap V4 PoolManager
`0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` were confirmed on 2026-12-28
10:05 PST against official protocol docs: the Arbitrum tab of
<https://docs.morpho.org/developers/contracts/addresses> lists Morpho
`0x6c247…` (source `morpho-org/morpho-blue` v1.0.0), and
<https://developers.uniswap.org/docs/protocols/v4/deployments> (Arbitrum One
42161) and <https://developers.uniswap.org/deployments.json> (id
`v4-poolmanager-arbitrum`) list PoolManager `0x360E…`. Fresh chain reads at
block 537,512,492 on `arb1.arbitrum.io` and block 537,512,497 on
`arbitrum-one-rpc.publicnode.com` returned 15,582 B and 24,009 B. `candidateFields`
is empty, so `npm run deploy:universal -- --chain arbitrum` prints the plan
without `--accept-candidates`. Providers 3 (Morpho Blue) and 14 (Uniswap V4
PoolManager) are enabled after the Arbitrum fork proofs
`testForkMorphoBlueArbitrumZeroAndPositive` and
`testForkUniswapV4ArbitrumZeroAndPositive` passed on `arb1.arbitrum.io` on
2026-12-28. V4 swap legs still need the owner's `setAllowedV4Pool` call.

## Config file shape

Each file has: `schema` (`universal-liquidator-chain-config/1`), `chainId`, `name`,
`readAtUtc`, `block`, `rpc`, `constructor` (owner, operator, vault, pool, router,
oracle, `minProfitBps` (1 on Ethereum, 10 on Base and Arbitrum)), `configureUniversal` (morpho, poolManager, v3Factory,
weth, usdc, `swapFee` 500, `candidateFields` (empty on every chain today), `providers`, and an 18-row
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
  owner). Passed 2026-12-28 05:19 PST on `ethereum-rpc.publicnode.com`.
- `contracts/test/UniversalLiquidationArbitrum.fork.t.sol`: 3 Arbitrum One fork
  tests: the same path on the Arbitrum Balancer V2 Vault, SwapRouter02 and
  WETH/USDC 500 pool (`0xC696…8D0`), plus real Morpho Blue (provider 3) and
  Uniswap V4 PoolManager (provider 14) WETH loans settled at zero and positive
  net. Passed 2026-12-28 on `arb1.arbitrum.io`.
- `contracts/test/LenderConformanceMainnet.fork.t.sol`: 19 mainnet fork tests over
  the 18 provider ids (15 families complete real zero-profit and positive-profit
  loans; the id 5 Comet, id 9 Equalizer and id 10 Solo proofs are refusals).
  Passed 2026-12-28 05:15 PST on `ethereum-rpc.publicnode.com`.
- Base fork suites (`contracts/test/*.fork.t.sol`, excluding the mainnet and
  Arbitrum files): 43 tests passed 2026-12-28 05:20 PST on
  `base.gateway.tenderly.co` after the route fixture test was fixed (it had not
  set the per-leg `minOut` values the fixture requires; red before the fix at
  block 76,366,899, green after).
- `contracts/test/UniversalExecutor.t.sol`: 3 local tests passed;
  `UniversalExecutor.fork.t.sol`: 3 fork tests passed on mainnet, Base and
  Arbitrum 2026-12-28 05:21 PST. Its ERC-3156 callback now requires
  `initiator == address(this)` for DssFlash too, matching the canonical contract.
- `docs/verification/check-universal-source.mjs`: keyless compile check for the
  next build's Standard JSON input (compiled creation 48,674 B equals the
  artifact, runtime 22,591 B, seven mainnet constructor arguments ending in
  `minProfitBps` 1); covered by `tests/verification-universal-source.test.ts`.
- Guard red proofs: the 12 rows in [TEST-RED-PROOFS.md](TEST-RED-PROOFS.md) plus
  the 10 new red proofs and the one red-before-fix fork test recorded in the
  claim-to-test table below (2026-12-28); all 11 are also rows 494–504 of
  TEST-RED-PROOFS and ledger rows KE-494–KE-504 of [KNOWN-ERRORS.md](KNOWN-ERRORS.md).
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

## Claim-to-test table (2026-12-28)

Each claimed behaviour or guard in the two contracts, the test that proves it,
and the mutation that turns that test red. Rows marked **red 2026-12-28** were
run in this workspace on 2026-12-28 between 05:20 and 05:24 PST: the source was
mutated, the named test exited 1, the source was restored byte-identical (SHA-256
prefix checked), and the same test exited 0. Earlier rows cite the matching
entry in [TEST-RED-PROOFS.md](TEST-RED-PROOFS.md).

| Claimed behaviour or guard | Code | Proving test | Red proof |
| --- | --- | --- | --- |
| Profit goes only to the immutable owner | `_settleLiquidationPlan`, `_settleRoutePlan` | `testNoTreasurySwitchAndProfitAlwaysPaysImmutableOwner`, `testLiquidateRouteAaveLoanV3LegPaysOwner` | TEST-RED-PROOFS 21 Dec (pay `q.user` instead of `owner`) |
| Entry points are keeper-only and admin is owner-only | `onlyKeeper`, `if (msg.sender != owner)` | `testStrangerCannotLiquidate`, `testOperatorCannotAdmin`, `testConfigureIsOwnerOnlyAndOnce` | **red 2026-12-28**: `configureUniversal` once-gate removed -> `[FAIL: call was accepted]`; restored, 1 passed |
| Profit floor in bps of covered debt | `_profitFloor` | `testBpsFloorRefusesThinProfit` | TEST-RED-PROOFS 21 Dec (floor returned 0) |
| Caller absolute floor on a liquidation route | `_settleLiquidationPlan` | `testRouteMinProfitIsASecondFloor` | TEST-RED-PROOFS 21 Dec (floor override deleted) |
| Repay shortfall is refused by name | `_settleLiquidationPlan` | `testSwapBelowPrincipalRefusedWithRepayShortfall` | TEST-RED-PROOFS 21 Dec (shortfall check deleted) |
| Per-asset trade cap must be set and is enforced | `liquidateRoute`, `execute`, `liquidate` | `testCapUnsetRefused`, `testAboveTradeCapRefused` | TEST-RED-PROOFS 21 Dec (`AboveTradeCap` check deleted) |
| Gas-price cap must be set and is enforced | `_checkGas` | `testGasCapUnsetAndAboveRefused` | TEST-RED-PROOFS 21 Dec (`_checkGas` deleted from `liquidateRoute`) |
| Deadline checked at the door and before the swap | `liquidateRoute`, `_settleLiquidationPlan`, `_swapPackedPath` | `testDeadlineExpiredRefused` | TEST-RED-PROOFS 21 Dec (deadline checks removed) |
| Pause stops every entry and callback | `liquidate*`, `execute`, `_open` | `testPauseBlocksEveryEntryPoint` | TEST-RED-PROOFS 21 Dec (pause removed at door and callback) |
| Reentrancy lock on every entry | `nonReentrant` | `testReentrancyLockedDuringCallback` | TEST-RED-PROOFS 21 Dec (`nonReentrant` removed from `liquidateRoute`) |
| Unconfigured or disabled provider is refused | `_validateProvider` | `testUnconfiguredContractRefusesRoutes`, `testDisabledProviderRefused`, `testUnknownProviderRefused` | TEST-RED-PROOFS 21 Dec (provider-enabled gate deleted) |
| V4 leg key must be allowlisted | `_validateLeg` | `testV4LegRefusedWhenKeyNotAllowed` | TEST-RED-PROOFS 21 Dec (`allowedV4Pool` check disabled) |
| V4 leg with a hook is refused | `_validateLeg` | `testV4LegRefusedWithHook` | **red 2026-12-28**: hooks check disabled -> `[FAIL: refused for the wrong reason]`; restored, 1 passed |
| V3 pool must come from the v3 factory | `_validateLeg` | `testFactoryMismatchRefused` | **red 2026-12-28**: `getPool` comparison disabled -> `[FAIL: refused for the wrong reason]`; restored, 1 passed |
| V3 pool must be owner-allowlisted | `_validateLeg` | `testPoolNotAllowedRefused` | TEST-RED-PROOFS 21 Dec (`allowedV4Pool`; pool allowlist covered by `testPoolNotAllowedRefused`) |
| Provider must hold enough of the asset | `_checkProviderSize` | `testProviderSizeIsChecked` | **red 2026-12-28**: `amount > available` check disabled -> `[FAIL: wrong error]`; restored, 1 passed |
| A healthy borrower is refused before any loan | `_requireLiquidatable`, `_liquidateRoute` | `testHealthyBorrowerRejectedFirstInLiquidateRoute` | **red 2026-12-28**: `healthFactor >= 1e18` changed to `false` -> `[FAIL: refused for the wrong reason]`; restored, 1 passed |
| Per-leg `minOut` reaches the V3 router | `_swapV3` | `testV3LegMinOutIsPassedAndEnforced` | **red 2026-12-28**: `amountOutMinimum: leg.minOut` -> `0` -> `[FAIL: V3 router must see the leg minOut]`; restored, 1 passed |
| Per-leg `minOut` is enforced on a V4 leg | `unlockCallback`, `_runLeg` | `testV4LegMinOutIsEnforced` | **red 2026-12-28**: both minOut checks disabled -> `[FAIL: call was accepted]`; restored, 1 passed |
| Liquidation asks for the underlying, not the aToken | `_liquidateAndMeasure` | `testLiquidationAsksForTheUnderlyingNotTheAToken` | TEST-RED-PROOFS 21 Dec (`false` changed to `true`) |
| Atomic batch up to 16 liquidations | `liquidateBatch`, `_liquidateBatch` | `testLiquidateBatchTwoRoutesPaysOwnerTwice`, `testLiquidateBatchIsAtomicOnSecondRouteFailure`, `testLiquidateBatchRefusesEmptyAndOversize` | TEST-RED-PROOFS 24 Dec (`_liquidateRoute` call removed) |
| 90% retry up to four attempts | `_attemptLiquidation` | `testLiquidationRetriesWithNinetyPercentWhenPoolRejectsFullDebt`, `testLiquidationStopsAfterFourFailedAttempts` | TEST-RED-PROOFS 24 Dec (scale 8/10) |
| WETH Coinbase bribe, owner-only, max 2,000 bps | `setCoinbaseBribeBps`, `_settleLiquidationPlan`, `_payPendingBribe` | `testCoinbaseBribePaidFromWethLiquidationProfit`, `testCoinbaseBribeCappedAndIgnoredForNonWethProfit` | TEST-RED-PROOFS 24 Dec (asset comparison flipped); **red 2026-12-28**: cap check disabled -> `[FAIL: call was accepted]`; restored, 1 passed |
| DssFlash and all ERC-3156 lenders require `initiator == address(this)` | `onFlashLoan` (both contracts) | `ERC-3156 onFlashLoan requires initiator == address(this) ...` in `tests/flash-lender-repayment-rules.test.ts` | TEST-RED-PROOFS 27 Dec for the canonical contract; **red 2026-12-28**: UniversalExecutor DssFlash exemption restored -> `✖ ERC-3156 onFlashLoan requires ...` exit 1; restored, `pass 1` |
| Every admin setter is owner-gated and emits an event | all setters in both contracts | `every admin setter in the contracts is owner-gated and emits an event` | TEST-RED-PROOFS 26 Dec (event removed) |
| No `tx.origin` or `selfdestruct` | both contracts and `src/` | `no contract or source file uses tx.origin or selfdestruct` | TEST-RED-PROOFS 26 Dec (primitive added) |
| UniversalExecutor gates every external call by (target, selector) | `setAllowedCall`, `_call` | `testRefusesLiquidationWhenSelectorNotAllowed` | **red 2026-12-28**: `setAllowedCall` always stores `true` -> `[FAIL: selector not allowed must revert]`; restored, 1 passed |
| UniversalExecutor owns one plan per transaction and closes the loan binding | `executePlan`, `_consume` | `testLiquidationAndSwapInOneCall`, `testAutoChoiceUsesRegistry` | Unit tests plus static pin in `tests/backlog-lessons.test.ts` (`pending`/`_activeProvider` clear is asserted) |
| SwapRouter02 packed path encoding matches the shared fixture | `src/route-encode.ts`, `contracts/FlashLiquidator.sol` | `testForkFixtureMatchesPlannerEncoding`, `the fixture route re-encodes to the bytes the contract test also checks` | Fork test was red before the fix on 2026-12-28 (legs lacked the fixture `minOut` values) and green after; the fixture rows are in `fixtures/route.json` |
