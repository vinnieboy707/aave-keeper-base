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

This document part 1 covers the contract list, liveness, deployer check and
source verification status. Part 2 below covers flash-lender repayment
requirements, price sources, the executor path and pairs.

## 7. Flash lenders and repayment (part 2)

Read at 2026-12-20 13:30 to 13:40 PST from the source in
`contracts/FlashLiquidator.sol` and the official lender documents linked below.
The live contracts are unverified (part 1), so this is a source-level audit: it
proves what this tree does, not what the deployed bytecode does.

`FlashLiquidator` (the liquidation contract) borrows only from the Balancer V2
Vault: `liquidate` calls `vault.flashLoan` (line 248) and the Vault calls
`receiveFlashLoan` (line 311). `RouteExecutor` borrows through provider ids 1 to
11 (constants at lines 741 to 751). Its entry point is `execute` (line 906) and
its single settlement function is `_settle` (line 1120). For a pulling lender it
approves exactly `owed` (line 1141) and revokes it after the loan returns (line
967). For a balance-checking lender it transfers `owed` inside the callback (line
1143). Profit goes to `owner` at line 1146; `FlashLiquidator` does the same at
lines 382 and 385.

| Lender | Contract support | Callback present | Repayment method in code | Meets official requirement | Code line or gap |
| --- | --- | --- | --- | --- | --- |
| Balancer V2 Vault | Yes: `FlashLiquidator` line 248; `RouteExecutor` id 2 line 926 | Yes: `receiveFlashLoan(address[],uint256[],uint256[],bytes)` line 311 and line 986 | Transfer `owed` inside callback; Vault checks its own balance; fee is `feeAmounts[0]` | Yes | Lines 360-385, 1120-1146; short repayment reverts `RepayShortfall` or `NotProfitable` |
| Balancer V3 Vault | No | No V3 callback; `unlockCallback` line 1076 is the V4 PoolManager swap callback only | V3 uses `unlock` then `settle` and `sendTo` inside `unlockCallback`; absent | No | No V3 Vault immutable (lines 772-778) and no V3 branch in `execute` (lines 924-961). Official docs: https://docs.balancer.fi/concepts/vault/flash-loans.html |
| Aave V3 Pool | Yes: `RouteExecutor` id 1 line 924; not `FlashLiquidator` | Yes: `executeOperation(address,uint256,uint256,address,bytes)` line 974 | Approve `owed` line 1141; Pool pulls after the callback; approval set to 0 line 967; returns true line 983 | Yes | Lines 974-983, 1120-1146; fee is callback `premium`; short falls to `NotProfitable` line 1138. Official docs: https://aave.com/docs/aave-v3/guides/flash-loans |
| Morpho Blue | Yes: `RouteExecutor` id 3 line 932 | Yes: `onMorphoFlashLoan(uint256,bytes)` line 999 | Approve `owed` line 1141; Morpho pulls `assets` with `transferFrom` after callback; zero fee | Yes | `_pulls` includes Morpho line 1284; allowance revoked line 967. Official docs: https://docs.morpho.org/learn/concepts/flashloans |
| Uniswap V3 pool | Yes: `RouteExecutor` id 4 line 934 | Yes: `uniswapV3FlashCallback(uint256,uint256,bytes)` line 1006 | Transfer `owed` line 1143 inside callback; pool checks its balance plus fee | Yes | Pool checked against `factory()` and `allowedPool` lines 1199-1210; fee is `fee0` or `fee1`. Official docs: https://docs.uniswap.org/contracts/v3/guides/flash-integrations/callback-functions |
| Uniswap V4 PoolManager flash | No provider id | `unlockCallback` line 1076 exists for V4 swap legs only; takes a `Leg` and swaps, no flash-loan branch | V4 has no flash function; free flash is `unlock`, `take`, then `settle` until deltas are zero; not implemented as a lender | No | Provider ids end at 11 (lines 741-751). Official docs: https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting |
| Compound V3 Comet | Yes: `RouteExecutor` id 5 line 940 | Yes: `onFlashLoan(address,address,uint256,uint256,bytes)` line 1017 | ERC-3156 pull: approve `owed` line 1141, revoked line 967; returns magic hash line 1035 | Yes in code; live pull unread | Provider audit R1 says the deployed pull path is unproven; Base Comet lends USDbC, not USDC. Source: https://eips.ethereum.org/EIPS/eip-3156 |
| Euler V2 EVault | Yes: `RouteExecutor` id 6 line 937 | Yes: `onFlashLoan(bytes)` line 1039 | Transfer `owed` line 1143 inside callback; vault balance restored before return; zero fee unless hooked | Yes | Hooked or unreadable vault refused lines 1299-1312. Official docs: https://docs.euler.finance/build/evk/interacting-with-vaults |
| Spark pool | Yes: `RouteExecutor` id 7 line 943 | Yes: `executeOperation(address[],uint256[],uint256[],address,bytes)` line 1047 | Approve `owed` line 1141, pull after callback, revoked line 967; fee is `premiums[0]` | Yes in code; no Base address | `_pulls` includes Spark line 1283; official address absent on Base per provider audit |
| Uniswap V2 pair | Yes: `RouteExecutor` id 8 line 953 | Yes: `uniswapV2Call(address,uint256,uint256,bytes)` line 1066 | Transfer `owed` line 1143 inside callback; pair checks its `k`; fee is owner-set `v2FeeBps` with +1 wei rounding | Yes | Fee formula lines 1330-1335; short reverts `NotProfitable` |
| Equalizer | Yes: `RouteExecutor` id 9 line 940 | Yes: shares `onFlashLoan(address,address,uint256,uint256,bytes)` line 1017 | Approval pull `owed` line 1141, revoked line 967 | Code yes; live unproven | No Equalizer address in the tree; provider audit R1 marks pull unproven |
| Maker/Sky DssFlash | Yes: `RouteExecutor` id 11 line 956 | Yes: shares `onFlashLoan(address,address,uint256,uint256,bytes)` line 1017; `initiator` is not checked for DssFlash line 1029 | ERC-3156 transferFrom pull: approve `owed` line 1141, revoked line 967; returns magic hash line 1035; fee is zero | Yes in code; DAI only | DssFlash pulls `amount` after callback and charges zero fee (source https://github.com/sky-ecosystem/dss-flash/blob/master/src/flash.sol; docs https://docs.makerdao.com/smart-contract-modules/flash-mint-module). No DAI market on Base |
| dYdX Solo Margin | No | No callback in this contract | Refused before any call with `UnsupportedProvider(10)` line 1197 | No, refused on purpose | Route tuple has no market or account id; no Solo deployment on Base |

Zero-fee lenders named by official docs: Morpho Blue (supported), Balancer V3 (fee-free by
design, not supported), Maker DssFlash (zero fee, supported in code, DAI only),
Euler V2 (zero fee without a hook, supported), and Uniswap V4 `take` flash
accounting (free flash loan, not supported as a lender). Uniswap V3 and V2 charge
their pool fee; Aave charges the live premium.

## 8. Price sources and external references (part 2)

Contract reads now:

- `FlashLiquidator`: the `oracle` immutable is stored at line 165 and set at line
  227, but no `getAssetPrice` call exists in the contract. `_profitFloor` (line
  392) is `covered * minProfitBps / 10_000`, with no price input. The Aave Pool's
  own oracle settles the liquidation bonus inside `liquidationCall` (line 444).
- `RouteExecutor`: `_floor` reads `oracle.getAssetPrice(route.asset)` at line
  1397, and `_decimals` (line 1429) reads token decimals. `_checkProviderSize`
  reads `aavePool.getReserveData` line 1252, the aToken balance line 1254, and
  provider balances lines 1256-1260. `_validateRoute` reads Uniswap V3
  `factory.getPool` line 1228, V3 pool `token0`/`token1`/`factory` lines
  1200-1208, and V2 pair `token0`/`token1` lines 1214-1215. External references
  on `RouteExecutor`: `aavePool`, `balancerVault`, `morpho`, `poolManager`,
  `v3Factory`, `router`, `oracle` (lines 772-778), plus owner maps `allowedPool`,
  `allowedV4Pool`, `allowedTarget`, `v2FeeBps`, `maxLoan` (lines 788-819).

Off-chain keeper reads (with file and line):

| Source | What it proves | File and line |
| --- | --- | --- |
| Aave Oracle `getAssetPrice` | Every reserve price in USD, 8 decimals | `src/oracle-feed.ts:121`, `src/oracle-batch.ts:114` and `:156`, `src/market.ts:826` |
| Multicall3 | Batched account and oracle reads at one block | `src/market.ts:756`, `src/oracle-batch.ts:112` |
| Aave Pool `getUserAccountData` | Position health factor, collateral and debt | `src/market.ts:652` and `:752` |
| Aave data provider `getReserveConfigurationData` | LTV, liquidation threshold, bonus, frozen state | `src/market.ts:944`, `:989`, `:1015` |
| Uniswap V3 factory `getPool`, pool `liquidity` and balances | Swap route exists and exit depth | `src/flash.ts:458`, `src/market.ts:1177`, `src/chain-paths.ts:229` |
| Aave oracle as ETH/USD fallback | Gas priced in USD when market sources have no key | `src/price-usd.ts:34` (`coinmarketcap`, `cryptocompare`, `aave-oracle`), URLs at `:106-107`, fallback at `:266` |
| Balancer Vault fee collector | Live flash fee in bps | `src/flash-fee.ts:87` |
| Base GasPriceOracle predeploy | L1 data fee on Base | `src/l1-fee.ts:40` and `:112` |
| Chain entries | Addresses per chain: oracle, pool, data provider, Vault, router, factory | `src/chains.ts:134-144` (Base), `:157-168` (Ethereum), `:188-208` (Arbitrum) |
| QuoterV2 (Base only, in venue probe data) | Exit quote at a fixed block | `data/base-venues.json` (`uniswap_v3_quoter_v2` `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`) |

Needed per chain and missing:

| Chain | Present | Missing |
| --- | --- | --- |
| Ethereum mainnet (1) | Aave Pool, Aave oracle `0x54586bE6...Ca0C2`, data provider, Balancer V2 Vault, SwapRouter02, V3 factory, WETH, USDC in `src/chains.ts` | No deployed source verification (part 1); no QuoterV2 address in the chain entry; no direct Chainlink feed read or feed-staleness check; ETH/USD market sources need API keys and otherwise fall back to Aave oracle; no allowed swap path has been proved true on chain (docs/ALLOW-PATHS-MAINNET.md read 16 false) |
| Base (8453) | Aave Pool, Aave oracle `0x2Cc0Fc26...e156`, data provider, Balancer Vault, SwapRouter02, V3 factory, QuoterV2 in venue data, GasPriceOracle | No mainnet-standard direct Chainlink feed read; Base Comet lends USDbC, not native USDC; no Spark, Equalizer or DssFlash address |
| Arbitrum One (42161) | Aave Pool, Aave oracle `0xb56c2F0B...C7C7`, data provider, Balancer Vault, SwapRouter02, V3 factory, WETH, USDC in `src/chains.ts` | No `FlashLiquidator` deployed (`flashLiquidator` is `zeroAddress`); no QuoterV2; no keeper path; RouteExecutor source unverified (part 1) |

Explorer and reference sources used to prove values: etherscan.io address pages,
arbiscan.io address page, Sourcify API v2 contract lookup, PublicNode JSON-RPC
reads, official Aave, Balancer, Morpho, Euler, Uniswap, ERC-3156 and Maker/Sky
documents, and the existing repo records cited above.

## 9. Executor path and owner payout (part 2)

Trigger to owner payout, from the code:

1. The keeper sees an unhealthy account and builds a `liquidate` call with
   `src/execute.ts` and the policy and sizing modules. The operator key signs it.
2. `FlashLiquidator.liquidate` (line 233) checks owner or operator, pause and
   deadline, stores `pending = keccak256(data)`, and calls the Balancer V2 Vault.
3. The Vault calls `receiveFlashLoan` (line 311). It checks the Vault, the hash,
   the pause, one token/amount/fee and the amount. `_execute` (line 333) approves
   the Aave Pool, calls `liquidationCall` (line 444), measures covered debt and
   seized collateral, and revokes the Pool allowance.
4. `_settle` (line 360) swaps the seized collateral through SwapRouter02, checks
   `available >= owed` and `available >= owed + floor`, transfers `owed` to the
   Vault (line 382), and transfers `profit` to owner
   `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (line 385). The contract holds no
   profit between transactions.
5. For the multi-provider path, `RouteExecutor.execute` (line 906) calls the
   chosen lender; the callback runs `_settle` (line 1120), repays the lender,
   and transfers `profit` to the same owner (line 1146).

The owner calls `rescueToken(address token, address to, uint256 amount)` for
erc-20 dust: `FlashLiquidator` line 300 and `RouteExecutor` line 895. It is
owner-only and sends only an ERC-20 balance the contract already holds. There is
no `withdraw`, `sweep`, or native ETH rescue function in either contract. Gap:
profit needs no sweep, but native ETH sent by mistake cannot be recovered, and a
token rescue must be sent directly by the cold owner.

Executor wallet `0xf98C2648D480Dfbe80F79c97Ac2ce476C20B6362`: not referenced in this
repository (text search returned no match). Chain reads at 2026-12-20 13:32 PST:
Ethereum mainnet code `0x`, nonce 0, balance 0 wei; Base code `0x`, nonce 2;
Arbitrum One code `0x`, nonce 2. It is not the owner (`0xbdf5...407a`) and not the
recorded operator (`0x7e0E...350f`); before any use the owner must decide its role
and record it. No key was read or printed.

## 10. Pairs and routes (part 2)

`FlashLiquidator` hardcodes no token or pair. The owner allowlists each packed
V3 path with `setPathAllowed(bytes,bool)` (line 283, map at line 184). The operator
supplies `swapPath` and `deadline` in `Params` (line 192). `_swapCollateral`
(line 404) requires `allowedPath[keccak256(p.swapPath)]` line 415 and
`swapTargetAllowed[router]` line 416, then calls `SwapRouter02.exactInput` inside
`multicall(deadline)` line 429. Router is immutable and seeded allowed; fee tiers
are carried in the packed path; V4 cannot be used here (UNI-06).

`RouteExecutor` also hardcodes no token list. A route needs 1 to 4 legs (constant
`MAX_LEGS = 4` line 759), starts and ends in the borrowed asset (line 1244), and
each leg is `LEG_V3 = 1` or `LEG_V4 = 2` (lines 753-754). V3 legs allow only fee
tiers 100, 500, 3000 and 10000 (line 1226), must match `v3Factory.getPool` line
1228 and `allowedPool` line 1229. V4 legs require `hooks == address(0)` line
1232, reject the dynamic fee sentinel line 1233, require a non-zero price limit,
and must match `allowedV4Pool[keccak256(PoolKey)]` line 1235. Swap targets are
SwapRouter02 and the V4 PoolManager, each owner-allowlisted.

Routes in `spec/keeper.spec.json` (`swapPaths`, 17 rows, 16 allowed, 1 not
allowed): WETH to USDC 0.05%; USDC to WETH 0.05%; cbETH to WETH 0.01% and 0.05%;
USDbC to WETH 0.05% (Base only); wstETH to WETH 0.01%; weETH to WETH 0.01% and
0.05% (the 0.05% row is not allowed); cbBTC to WETH 0.05%, 0.3% and 1%; cbBTC to
USDC 0.05% and 0.3%; EURC to USDC 0.05%; AAVE to WETH 0.3%; tBTC to cbBTC 0.01%
to USDC 0.05%; tBTC to cbBTC 0.01% to WETH 0.05%. Count: 17 routes, 12 distinct
collateral-to-debt pairs, 16 allowed routes; the 17th (weETH to WETH 0.05%) is
pending owner allowance. On Ethereum mainnet the USDbC row is dropped and the
keeper read 16 `allowedPath` answers as false (docs/ALLOW-PATHS-MAINNET.md), so
no mainnet liquidation path is proved allowed yet.

Pairs the watchlist needs but lacks: `data/liquidation-scout/watchlist.json` has
97 mainnet accounts after the two discovery accounts were added on 2026-12-20
(see `docs/audit/discovery-aave-mainnet-2026-12-20.md` section 6) and stores only
address, health factor, total debt, total
collateral, threshold and block; it has no collateral or debt asset field, so
the exact pairs cannot be named from that file. The mainnet route scan in
`docs/audit/m223-route-scan-2026-12-20.md` names WETH/USDC, cbBTC/WETH, WETH/cbBTC
and cbBTC/USDC among its scanned venues; cbZEC has no Aave oracle price. Assets
with no usable swap route in the current tree: ezETH, wrsETH and LBTC (no V3 or
V4 exit at the measured depth), and tBTC is refused because no ticket is
measured. GHO and syrupUSDC are dead reserves. The missing work is to read the
97 watchlist positions' reserve lists, group their collateral-to-debt pairs,
and add an allowed route for each pair that is not already in the 16.

## 11. Forge build and test (part 2)

Foundry was not installed in the workspace at 13:29 PST. It was installed at
13:29 PST with the official installer into `~/.foundry/bin` (forge 1.11.0). No
contract or test file was changed.

| Command | Exit code | Result |
| --- | --- | --- |
| `forge build --root .` | 0 | Build succeeded with lint warnings only |
| `forge test --root .` | 0 | 12 suites, 66 tests passed, 0 failed, 29 skipped (95 total); the 29 skipped are the fork suites, skipped because `FORK_RPC_URL` is not set |

## 12. Ranked gap list by money impact (part 2)

| Rank | Gap | Money impact | Evidence and fix |
| --- | --- | --- | --- |
| 1 | Both live contracts have unverified source (part 1) | Highest: the audited source cannot be proved to be the live bytecode | Etherscan and Arbiscan show `Verify and Publish`; Sourcify `match: null`. Verify source, then compare bytecode before any send |
| 2 | Mainnet `allowedPath` is false for all 16 read paths | Blocks every mainnet liquidation at `PathNotAllowed` | `docs/ALLOW-PATHS-MAINNET.md`; owner must allow each path on chain. No send made |
| 3 | `FlashLiquidator` can borrow only Balancer V2 | Limits lender choice and capacity; a Vault shortfall refuses the trade | `liquidate` line 248 and `receiveFlashLoan` line 311; no Aave, Morpho, Euler, Uniswap, Spark, Comet, Balancer V3 or V4 flash branch in the liquidator |
| 4 | Mainnet pairs not allowed, and watchlist has no pair fields | Unknown number of watchlist positions have no allowed exit, so they cannot be liquidated | `watchlist.json` has 97 rows with totals only; owner needs a live reserve-list scan and allowed paths for each pair |
| 5 | Uniswap V4 swaps unavailable in `FlashLiquidator` (UNI-06) | Loses V4-only exits such as tBTC/USDC and cbZEC; those positions are skipped | `_swapCollateral` line 404 is V3-only; `RouteExecutor` has V4 legs but cannot liquidate |
| 6 | Live repayment path unproven for Compound, Equalizer and DssFlash; no Base address for Spark, Equalizer or DssFlash | Routes to those families can revert at repayment after the loan is live (gas only, no principal loss) | Provider audit R1; DssFlash is DAI-only; Base Comet lends USDbC |
| 7 | Price-source gaps per chain: no direct Chainlink feed checks, no QuoterV2 in chain entries, Arbitrum has no deployed liquidator | Keeper can miss a stale feed, a bad quote or a chain with no contract; Arbitrum liquidation is impossible today | `src/chains.ts` Arbitrum `flashLiquidator` is `zeroAddress`; ETH/USD needs API keys or falls back to Aave oracle |
| 8 | Executor wallet `0xf98C...6362` is not recorded in the repo | Payments or operator authority to an unrecorded wallet could be misrouted | No code or nonce 0 on mainnet; nonce 2 on Base and Arbitrum; owner must name its role |
| 9 | No native ETH rescue or sweep function | Dust ETH sent by mistake is stuck; profit itself needs no sweep | `rescueToken` lines 300 and 895 are ERC-20 only |
| 10 | `RouteExecutor` runtime is close to the EIP-170 limit (23,442 B of 24,576 B per provider audit R2) | A larger contract cannot deploy; no direct loss today | Keep optimizer at 200 runs; add no twelfth provider without a library |
