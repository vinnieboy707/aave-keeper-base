# Contract audit 2026-12-20: contracts and on-chain state

[← docs map](../INDEX.md)

Read-only audit for Chenzo (part 1 of 2). No transaction was signed or sent, no
key or secret was read or printed, no money moved, and no live Supabase write
was made. All times are America/Los_Angeles (PST, UTC-8 on this date). Chain
reads used PublicNode JSON-RPC endpoints for Ethereum (chain 1), Base (8453) and
Arbitrum One (42161). Explorer checks read the Etherscan and Arbiscan address
pages directly. A failed read is named FAILED with its error.

Repository state at read time: `main` at commit `e863b78`. `contracts/AGENTS.md`
says only `contracts/FlashLiquidator.sol` is deployable; `contracts/test/` is
reference only and must never be built or deployed.

## 1. Solidity contracts under contracts/

| File | Contract(s) | What it does |
| --- | --- | --- |
| `contracts/FlashLiquidator.sol` | `FlashLiquidator` (line 87) | Liquidates an unhealthy Aave V3 position through a Balancer V2 flash loan: approves the Pool, calls `liquidationCall`, swaps seized collateral on Uniswap V3 with an owner-set profit floor and allowed paths, repays the Vault and sends profit to the immutable owner. |
| `contracts/FlashLiquidator.sol` | `RouteExecutor` (line 688) | Multi-provider, multi-leg route executor: borrows from one of 11 flash-loan families (Aave, Balancer, Morpho, Uniswap V3, Compound, Euler, Spark, Uniswap V2, Equalizer, Solo refused, DssFlash), swaps through up to four Uniswap V3/V4 legs, repays the quoted fee and pays the remainder to the owner. |
| `contracts/test/CloseFactor.fork.t.sol` | `CloseFactorForkTest` plus `CollateralCF`, `CapPoolCF`, `FixedRouterCF` | Base fork test of the close-factor cap branch in `_settle`: the Pool stub pulls half the requested repay, the real Balancer Vault lends and demands repayment, and the router stub returns a chosen amount. |
| `contracts/test/FeeReads.fork.t.sol` | `FeeReadsForkTest` | Base fork test of the two live fee reads: the Balancer Vault fee collector percentage and the Base GasPriceOracle L1 fee for a representative payload. |
| `contracts/test/FlashLiquidator.fork.t.sol` | `FlashLiquidatorForkTest` plus `FlashProbe` | Base fork test of the live wiring and roles, and a real WETH Balancer flash-loan round trip through `FlashProbe`. |
| `contracts/test/FlashLiquidator.t.sol` | `FlashLiquidatorTest` plus `MockToken`, `MockOracle`, `MockVault`, `MockPool`, `MockRouter`, `Actor`, `Deployer` | Offline unit tests for `FlashLiquidator`: vault-only callback, owner/operator roles, pause, rescue, repayment and fee, minimum profit, rollback on thin margin. |
| `contracts/test/LenderConformance.fork.t.sol` | `LenderConformanceForkTest` plus `LenderOwner`, `LenderToken`, `LenderMockVault`, `LenderMockPool`, `LenderMockRouter` | Base fork conformance suite: one lender rule per test for `FlashLiquidator` and `RouteExecutor`, with local mocks for the lender side. |
| `contracts/test/PairQuotes.fork.t.sol` | `PairQuotesForkTest` | Base fork test that quotes six Base exit pools on QuoterV2 at liquidation size and fails when the quote pays less than the Aave liquidation bonus. |
| `contracts/test/Properties.fork.t.sol` | `PropertiesForkTest` plus `ForkOwner` | Base fork test of the five `RouteExecutor` properties against real providers: provider called, fee quoted in the callback, route stops at the measured-profit check. |
| `contracts/test/Properties.t.sol` | `PropertiesTest`, `V4PartialFillTest` plus many mocks (`MockTokenProperties`, `MockOracleProperties`, `LenderProperties`, `MockTokenFill`, `MockPoolManagerFill`, `MockV3FactoryFill`, `MockRouterFill`, `LenderFill`) | Offline and fork property tests for `RouteExecutor`: callback caller auth, pause during a loan, one-shot route hash, profit floor, repayment and V4 partial fills. |
| `contracts/test/RouteExecutor.fork.t.sol` | `RouteExecutorForkTest` plus `V4Seeder`, `Stranger` | Base fork test of `RouteExecutor` route execution against live venues. |
| `contracts/test/RouteExecutorProviders.fork.t.sol` | `RouteExecutorProvidersForkTest` plus `ForkOwner` | Base fork test that the flash-provider addresses named in the audit hold code on Base and that the size check reads a real balance. |
| `contracts/test/RouteExecutorProviders.t.sol` | `RouteExecutorProvidersTest` plus 11 provider mocks (`MockLender`, `MockMorpho`, `MockV3Pool`, `MockV3Factory`, `MockRouter`, `BubblingLender`, `MockPoolManager`, `MockAavePool`, `MockEulerVault`, `MockComet`, `MockToken`, `ContractOwner`, `MockOracle`) | Offline tests for the 11 flash-loan provider families through one entry point: unknown and Solo ids refused, no-code provider refused, immutable provider mismatch, callback auth and replay, size check, V2 fee, allowlists and Morpho repayment. |

## 2. On-chain liveness and deployer check

Chain reads were taken at 2026-12-20 13:18:22 PST. Source blocks:
Ethereum `26674229`, Base `73055635`, Arbitrum One `535171696`.

| Contract | Chain | Address | Bytecode read (`eth_getCode` at latest) | Live |
| --- | --- | --- | --- | --- |
| `FlashLiquidator` | Ethereum mainnet (1) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | non-empty bytecode returned (starts `0x608060405234801561000f575f80fd5b506004361061011c...`) | YES |
| `FlashLiquidator` | Base (8453) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `0x` | NO |
| `FlashLiquidator` | Arbitrum One (42161) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `0x` | NO |
| `RouteExecutor` | Arbitrum One (42161) | `0x31837899Aa8e17a5EF802A17e86149216545D076` | non-empty bytecode returned (starts `0x608080604052600436101561001357600080fd5b6000803560e01c...`) | YES |
| `RouteExecutor` | Base (8453) | `0x31837899Aa8e17a5EF802A17e86149216545D076` | `0x` | NO |

Deployer check for the same deployer address `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
(the Ethereum mainnet `FlashLiquidator` creator, per the Etherscan address page
and `docs/MAINNET-DEPLOY.md`), read at the same time:

| Chain | `eth_getCode` of deployer | `eth_getTransactionCount` (latest) |
| --- | --- | --- |
| Ethereum (1) | `0x` | `0x2` (2) |
| Base (8453) | `0x` | `0x1` (1) |
| Arbitrum One (42161) | `0x` | `0x0` (0) |

The Arbitrum `RouteExecutor` creator is `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`
(the cold owner), per the Arbiscan address page, not the deployer address above.
The Ethereum `FlashLiquidator` page also names creator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

## 3. Explorer source verification

| Contract | Chain | Explorer answer | Source verified |
| --- | --- | --- | --- |
| `FlashLiquidator` | Ethereum mainnet (1) | Etherscan page shows bytecode only, a "Verify and Publish" prompt, and no contract source code or contract name. API read failed: `Missing/Invalid API Key` (no key set). Sourcify v2 read returned `match: null`. | NO |
| `RouteExecutor` | Arbitrum One (42161) | Arbiscan page shows a "Verify and Publish" prompt and no contract source code or contract name. Sourcify v2 read returned `match: null`. | NO |

No live contract is verified on its explorer. The deployed bytecode cannot be
compared with `contracts/FlashLiquidator.sol` until each source is verified.

## 4. Audit table

| Contract | Chain | Address | Live | Source verified | Gap | Change needed |
| --- | --- | --- | --- | --- | --- | --- |
| `FlashLiquidator` | Ethereum mainnet (1) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | YES | NO | Source is not verified on Etherscan, so deployed bytecode cannot be compared with the repo source. | Verify the source on Etherscan and compare the verified source and bytecode with `contracts/FlashLiquidator.sol` before any reliance on the audit. No contract code change in this task. |
| `FlashLiquidator` | Base (8453) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | NO | NO (no code) | No bytecode at this address on Base. | None on Base; keep the chain address check in the keeper so a wrong-chain target is refused. |
| `FlashLiquidator` | Arbitrum One (42161) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | NO | NO (no code) | No bytecode at this address on Arbitrum One. | None on Arbitrum One; do not point an Arbitrum route at this address. |
| `RouteExecutor` | Arbitrum One (42161) | `0x31837899Aa8e17a5EF802A17e86149216545D076` | YES | NO | Source is not verified on Arbiscan, so deployed bytecode cannot be compared with the repo source. | Verify the source on Arbiscan and compare the verified source and bytecode with `RouteExecutor` in `contracts/FlashLiquidator.sol`. No contract code change in this task. |
| `RouteExecutor` | Base (8453) | `0x31837899Aa8e17a5EF802A17e86149216545D076` | NO | NO (no code) | No bytecode at this address on Base. | None on Base; do not point a Base route at this address. |

## 5. Failed and limited reads

- Etherscan API `getsourcecode` without a key: FAILED, `status 0`, `NOTOK`,
  `Missing/Invalid API Key`. The verification answer was read from the public
  Etherscan and Arbiscan address pages instead, and confirmed by Sourcify v2
  (`match: null` for both contracts).
- Blockscout API endpoints: FAILED with HTTP 403 (Cloudflare challenge). Not
  used for any answer.
- Arbiscan first web read: FAILED (`Web fetch is temporarily unavailable`).
  Retried and read the address page successfully.

## 6. Scope

This document covers part 1 only: contract list, liveness, deployer check and
source verification status. Part 2 covers flash-lender repayment requirements,
price sources, the executor path and pairs.
