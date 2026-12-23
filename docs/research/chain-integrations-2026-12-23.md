# Chain configurations and contract integrations for liquidation and arbitrage — 2026-12-23

[← docs map](../INDEX.md)

Research only. No transaction was signed or sent, no key was read or printed, and no contract was deployed. Read times are America/Los_Angeles (PST). Live reads in this report were made on 2026-12-23 between 01:23 and 01:27 PST against public RPC hosts. Values carried from repository reads keep their original read time and source.

## 1. Live state read today

| Chain | Chain id | Live block or slot | Host | Read time (PST) | Result |
| --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | 1 | block 26,692,180 | `ethereum-rpc.publicnode.com` | 2026-12-23 01:24:29–01:26:40 | OK |
| Base | 8453 | block 74,137,595 | `base-rpc.publicnode.com` | 2026-12-23 01:24:29–01:26:40 | OK |
| Arbitrum One | 42161 | block 535,935,702 | `arbitrum-rpc.publicnode.com` | 2026-12-23 01:24:54–01:26:40 | OK on publicnode; `arb1.arbitrum.io/rpc` FAILED with HTTP 403 at 01:24:29 and 01:24:54 PST |
| Solana mainnet-beta | genesis `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` | slot 484,947,721 | `api.mainnet.solana.com` | 2026-12-23 01:24:29 | OK; genesis hash matches `config/solana/chain.json` |

Second-method checks made in the same window:

- Each Aave oracle `ADDRESSES_PROVIDER()` read (selector `0x0542975c`) returned the provider named below. On that provider, `getPool()` and `getPriceOracle()` matched the configured Pool and oracle on all three EVM chains (2026-12-23 01:24:54 PST).
- Live `getAssetPrice(USDC)` at the same block: Ethereum `99982067`, Base `99979329`, Arbitrum `99983465` (8 decimals). Each agrees with the USDC price band check in `src/chains.ts` and the 2026-12-21 config reads in `config/chains/` (2026-12-23 01:24:54 PST).
- `eth_getCode` returned non-zero code for every "verified live" address in this report (2026-12-23 01:26:40 PST, byte lengths listed in the tables). The only failed reads were `arb1.arbitrum.io/rpc` (HTTP 403) and the Aave deployed-contracts page (HTTP 404, recorded in `config/solana/chain.json`, read 2026-12-22 02:30 PST).

## 2. Shared keeper configuration and policy

The keeper reads `policy.json` (digest enforced by tests) and overlays limits from env names. Source: `policy.json`, `src/policy.ts` lines 194–215, `src/config.ts` lines 700–800.

| Config key / rule | Value | Env override | Source |
| --- | --- | --- | --- |
| `maxDebtToCoverUsd` | 5,000,000 USD | `MAX_DEBT_TO_COVER_USD` | `policy.json`; `src/policy.ts:202` |
| `maxDailyRepayUsd` | 25,000,000 USD | `MAX_DAILY_REPAY_USD` | `policy.json`; `src/policy.ts:203` |
| `maxDailyGasUsd` | 1,000 USD | `MAX_DAILY_GAS_USD` | `policy.json`; `src/policy.ts:204` |
| `minProfitOverGasUsd` | 0.01 USD | `MIN_PROFIT_OVER_GAS_USD` | `policy.json`; `src/policy.ts:206` |
| `maxGasPriceGwei` / `maxPriorityFeeGwei` | 50 / 15 gwei | none (file only) | `policy.json` |
| `maxSlippageBps` / `slippageBps` default | 100 bps cap / 30 bps default | `SLIPPAGE_BPS` | `policy.json`; `src/config.ts:735` |
| `minBonusBps` / `maxGasUsd` | 300 bps / 300 USD | none (file only) | `policy.json` |
| `gasLimit` | 2,500,000 gas default | `GAS_LIMIT` | `src/config.ts:750` |
| `dryRun` | `true` by default | `DRY_RUN` | `src/config.ts:706` |
| `priorityFeeGwei` | 0.3 gwei default | `PRIORITY_FEE_GWEI` | `src/config.ts:761` |
| `minSignerEthWei` | 0.005 ETH default | `MIN_SIGNER_ETH` | `src/config.ts:707` |
| `profitFloorBps` | adopts on-chain `minProfitBps` when unset | `PROFIT_FLOOR_BPS` | `src/config.ts:665` |
| `chainId` | Base 8453 when unset; ETH path runs with `CHAIN_ID=1` | `CHAIN_ID` | `src/config.ts:648`; `AGENTS.md` |

Shared keeper env names read by `src/config.ts` (exact spelling): `CHAIN_ID`, `DRY_RUN`, `MIN_SIGNER_ETH`, `OPERATER_OF_KEEPER_PRIVATE_KEY` (primary) and `PRIVATE_KEY` (fallback), `KEYSTORE_FILE`, `KEYSTORE_PASSWORD_FILE`, `KEYSTORE_PASSWORD`, `FLASH_LIQUIDATOR`, `POOL_ADDRESS`, `DATA_PROVIDER`, `ORACLE`, `OPERATOR_ADDRESS`, `OWNER_WALLET` (primary) and `OWNER_ADDRESS` (fallback), `DEPLOYER_ADDRESS`, `SWAP_ROUTER`, `SWAP_FACTORY`, `SWAP_FEE_TIERS`, `WEETH_DEEPER_POOL`, `WETH`, `SCAN_BLOCKS`, `REFRESH_MS`, `POLL_MS`, `SWEEP_MS`, `ORACLE_POLL_MS`, `ORACLE_MOVE_BPS`, `SANCTIONS_FILE`, `HOT_HEALTH_FACTOR`, `HOT_MAX`, `DECISION_LOG_REPEAT_MS`, `ARM_HEALTH_FACTOR`, `ARM_TTL_MS`, `ARMED_SENDS`, `CLOSE_FACTOR_BPS`, `SLIPPAGE_BPS`, `PROFIT_FLOOR_BPS`, `AUTO_MAX_TRADE_USD`, `DEPTH_SHARE_BPS`, `GAS_LIMIT`, `BUNDLE_SEND`, `BUNDLE_MAX_BID_WEI`, `BUNDLE_PROFIT_SHARE_BPS`, `BUNDLE_GAS_BOUND`, `PRIORITY_FEE_GWEI`, `MAX_BORROWERS`, `CONCURRENCY`, `DEBUG`, `TUNING_FILE`, `POLICY_FILE`, `POLICY_STATE_FILE`, `AUDIT_LOG`, `KILL_SWITCH_FILE`, `TRIGGER_SOCKET`, `TRIGGER_MULTICALL`, `TRIGGER_ORACLE`, `TRIGGER_RIVAL`.

Shared config keys in `Config` (`src/config.ts` lines 17–128): `chainId`, `rpcUrls`, `rpcSource`, `wsRpcUrl`, `wsRpcUrls`, `wsSource`, `poolAddress`, `dataProvider`, `oracle`, `flashLiquidator`, `flashLiquidatorSource`, `profitFloorBps`, `profitFloorFromEnv`, `autoMaxTradeUsd`, `depthShareBps`, `operatorAddress`, `ownerAddress`, `deployerAddress`, `swapRouter`, `swapFactory`, `swapFeeTiers`, `weethDeeperPool`, `weth`, `scanBlocks`, `refreshMs`, `pollMs`, `sweepMs`, `oraclePaceMs`, `oracleMoveBps`, `sanctionsFile`, `hotHealthFactor`, `armHealthFactor`, `armTtlMs`, `armedSends`, `hotMax`, `decisionLogRepeatMs`, `dryRun`, `triggers`, `privateKey`, `keystoreFile`, `minSignerEthWei`, `closeFactorBps`, `slippageBps`, `gasLimit`, `bundleSend`, `bundleMaxBidWei`, `bundleProfitShareBps`, `bundleGasBound`, `priorityFeeGwei`, `maxBorrowers`, `concurrency`, `tuning`, `debug`.

Off-path env names read by scripts: `KEEPER_WEBHOOK_URL`, `RELAY_KEEPER_TOKEN` (primary) / `KEEPER_WEBHOOK_TOKEN` (fallback), `ALERT_WEBHOOK_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`, `SWEEP_TO`, `SWEEP_KEEP_ETH`, `OWNER_GAS_CEILING_USD`, `ONEINCH_API`, `UNISWAP_API_KEY`, `ETHERSCAN_API_KEY`, `VERIFY_API_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`, `BRAIN_TOKEN`, `DRPC_API_KEY` (documented, not read in the paths searched). Source: `.env.example`, `docs/ENV-NAMES-2026-12-21.md`, `src/webhook.ts:136-150`, `src/alerts.ts:99-112`, `src/allow-paths.ts:29`, `scripts/oneinch.ts:23`.

Env presence check at 2026-12-23 01:23 PST (variable names only, no value read or printed):

| Name | Set in this workspace | Notes |
| --- | --- | --- |
| `PRIVATE_KEY` | yes | legacy fallback; value not read, so not proven to be the operator key for `0x7e0E…350f` |
| `RPC_URL` | yes | value not printed; one earlier eyes run found it was an Arbitrum host (`docs/EYES.md` section 6) |
| `BASE_RPC_URL` | yes | value not printed; `docs/ARBITRAGE.md` F8 records a `wss:` value in this workspace once |
| `BASE_WSS_URL`, `ARBITRUM_WSS_URL`, `DRPC_ARB_WSS_URL` | yes | code reads `BASE_WS_RPC_URL` or `WS_RPC_URL`, not these three names; not used by `src/config.ts` |
| `ETHERSCAN_API_KEY` | yes | off-chain verification only |
| `NODECLOUD_STAT_API`, `NODECLOUD_KEYS_API`, `NODECORE_API_KEY`, `RDPC_ID` | yes | not read on a keeper send path; `docs/ENV-NAMES-2026-12-21.md` names `NODECORE_API`, not `NODECORE_API_KEY` |
| `OPERATER_OF_KEEPER_PRIVATE_KEY`, `CHAIN_ID`, `FLASH_LIQUIDATOR`, `OWNER_WALLET`, `OWNER_PRIVATE_KEY`, `OPERATOR_ADDRESS`, `SOL_RPC`, `SOL_WSS`, `ARB_ONE_RPC`, `ARB_ONE_WSS`, `ARBITRUM_RPC_URL`, `ETHEREUM_RPC_URL`, `ONEINCH_API`, `WS_RPC_URL` | no | required names for a live run or scan |

Secret layers: `src/secrets.ts` reads process environment, then `~/.config/aave-keeper/secrets.env`, then project `.env`, then `.env.example` defaults. On this host the user secrets directory is absent and there is no `.env` (checked 2026-12-23 01:23 PST).

## 3. Chain-by-chain findings

The four sections below use the same order: own contract, Aave and oracle addresses, swap and arbitrage venues, flash loan lenders, configuration, what is wired and tested, arbitrage state, and blocking gaps with the smallest next step.

**Status labels used in the tables:** "verified live" = code and configuration read on chain, including this report's 2026-12-23 01:26:40 PST `eth_getCode` batch; "planned" = source/config exists but no deployment; "missing" = no address or contract exists in the repo or chain; "candidate" = address read from a deployment input but not confirmed in an official address book.

### 3.1 Ethereum mainnet (chain 1)

**Own contract.** The only live keeper contract on any chain is `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (verified live: 7,678 code bytes at block 26,692,180, 2026-12-23 01:26:40 PST; `src/chains.ts` lines 172–174). It is the older 7,678-byte source with only the Balancer V2 path, no `liquidateRoute`, no caps and no gas cap (`docs/UNIVERSAL-CONTRACT.md` inventory; owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, `minProfitBps` 10, not paused; `config/chains/ethereum.json` read 2026-12-21 02:47:52 PST). The universal `contracts/FlashLiquidator.sol` is **planned, not deployed** on any chain (`docs/UNIVERSAL-CONTRACT.md`).

**Aave and system addresses** (all verified live on 2026-12-23 01:26:40 PST unless shown; provider links confirmed by live `ADDRESSES_PROVIDER()` read at 01:24:54 PST):

| Role | Address | Status and evidence |
| --- | --- | --- |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | verified live, 2,400 B; `getReservesList()` 70 reserves at block 26,692,262 (live 2026-12-23 01:40 PST); `config/chains/ethereum.json` is pinned at block 26,678,256 |
| Aave PoolAddressesProvider | `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` | verified live, 9,846 B; `getPool()` and `getPriceOracle()` match (01:24:54 PST; `docs/MAINNET-DEPLOY.md`) |
| AaveProtocolDataProvider (`DATA_PROVIDER`) | `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` | verified live, 7,435 B (`src/chains.ts`; read 2026-12-16) |
| AaveOracle | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | verified live, 3,405 B; USDC `getAssetPrice` 99,982,067 (01:24:54 PST) |
| Uniswap V3 SwapRouter02 (`router`) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | verified live, 24,497 B; `WETH9()` matches (`src/chains.ts`; code 01:26 PST) |
| Uniswap V3 factory (`SWAP_FACTORY`) | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | verified live, 24,535 B |
| Uniswap V3 QuoterV2 (arbitrage/eyes) | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` | verified live, 8,273 B (`src/eyes.ts`; code 01:26 PST) |
| Route pool WETH/USDC 0.05% | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | verified live, 22,142 B |
| WETH / USDC | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` / `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | verified live (`config/chains/ethereum.json`) |
| Eyes arbitrage pools | cbBTC/WETH 0.05% `0x66DD1ACc5da42502ddD469277aed509D1de22b69`, 0.3% `0x15aA01580ae866f9FF4DBe45E06e307941d90C7b`; cbBTC/USDC 0.05% `0x54E58c986818903d2d86dAfE03f5F5E6C2cA6710`, 0.3% `0x4548280AC92507C9092a511C7396Cbea78FA9E49`; cbETH/WETH 0.01% `0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62`, 0.05% `0x840DEEef2f115Cf50DA625F7368C24af6fE74410` | verified live, 22,142 B each (code 01:26 PST); source `src/eyes.ts` built from `data/ethereum-venue-fees-2026-12-21.json` read 2026-12-21 11:21:53 PST |

Six single-venue rows (WETH/USDC, EURC/USDC, AAVE/WETH, tBTC/cbBTC, wstETH/WETH and weETH/WETH) are SKIPPED as `needs two venues`; their addresses are in `src/eyes.ts` `ETHEREUM_SINGLE_VENUES` (`docs/EYES.md` section 7). The cbBTC/WETH 1% pool `0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8` has zero liquidity and its quote reverts (`config/chains/ethereum.json` notes; `docs/EYES.md` section 6).

**Flash loan lenders** (`config/chains/ethereum.json` provider ids 1–8, 10–18 enabled; id 9 Equalizer disabled with no mainnet deployment; all code sizes confirmed live 2026-12-23 01:26:40 PST):

| Id | Family | Address | Status |
| ---: | --- | --- | --- |
| 1, 12 | Aave V3 `flashLoanSimple`, batch `flashLoan` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | verified live |
| 2 | Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | verified live, 24,512 B |
| 3 | Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | verified live, 15,623 B |
| 4 | Uniswap V3 pool (WETH/USDC 0.05%) | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | verified live |
| 5 | Compound V3 Comet | `0xA17581A9E3356d9A858b789D68B4d866e593aE94` | verified live, 1,878 B; no `flashLoan` function (COM-05, proof test) |
| 6 | Euler V2 EVault eWETH-38 | `0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2` | verified live, 366 B |
| 7 | Spark pool | `0xC13e21B648A5Ee794902342038FF3aDAB66BE987` | verified live, 2,400 B |
| 8 | Uniswap V2 WETH/USDC pair | `0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc` | verified live, 11,293 B |
| 10 | dYdX Solo Margin | `0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e` | verified live, 16,851 B; proof-only (markets closing) |
| 11 | Maker DssFlash | `0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA` | verified live, 6,740 B |
| 13 | Balancer V3 Vault | `0xbA1333333333a1BA1108E8412f11850A5C319bA9` | verified live, 24,538 B |
| 14 | Uniswap V4 PoolManager | `0x000000000004444c5dc75cB358380D2e3dE08A90` | verified live, 24,009 B |
| 15 | PancakeSwap V2 WETH/USDC pair | `0x2E8135bE71230c6B1B4045696d41C09Db0414226` | verified live, 11,296 B |
| 16 | PancakeSwap V3 WETH/USDC pool | `0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36` | verified live, 22,962 B |
| 17 | DODO DAI/USDT pool | `0x3058EF90929cb8180174D74C507176ccA6835D73` | verified live, 45 B |
| 18 | Fluid (Instadapp) | `0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882` | verified live, 2,179 B |
| 9 | Equalizer | none | missing; disabled in config |

**Configuration.** Chain select `CHAIN_ID=1`; `RPC_URL`/`RPC_URLS` (first wins) or default Tenderly, dRPC, Flashbots, publicnode, Blocktailor; `WS_RPC_URL` or derived wss twin; `BASE_RPC_URL` and `BASE_WS_RPC_URL` are not read on chain 1 (`src/config.ts:274-330`). `FLASH_LIQUIDATOR` defaults to the chain entry on chain 1. Address overrides: `POOL_ADDRESS`, `DATA_PROVIDER`, `ORACLE`, `SWAP_ROUTER`, `SWAP_FACTORY`, `WETH`, `SWAP_FEE_TIERS`, `WEETH_DEEPER_POOL`. All shared env names in section 2 apply. Set status: `RPC_URL` and `PRIVATE_KEY` are set in this workspace; `CHAIN_ID`, `FLASH_LIQUIDATOR`, `OPERATER_OF_KEEPER_PRIVATE_KEY`, `OWNER_WALLET`, `OPERATOR_ADDRESS`, `KEYSTORE_FILE` are not set. On-chain owner setup for the universal contract (planned) is in `docs/UNIVERSAL-DEPLOY-PLAN.md`: `configureUniversal` providers 1–8, 10–18, `setMaxGasPrice(50000000000)`, `setMaxLoan(WETH, 3359366181663773132595)`, `setMaxLoan(USDC, 5000700098013)`, `setAllowedPool(0x88e6…5640)`, 16 `setPathAllowed` rows.

**Wired and tested.** Chain entry and `verifyChainEntry` guards (`src/chains.ts`); `config/chains/ethereum.json` under `check:chains`; unit and fork suites including `UniversalLiquidation.fork.t.sol` (1 mainnet fork test) and `LenderConformanceMainnet.fork.t.sol` (19 tests, 15 families complete real loans); dry-run keeper passes on chain 1. Readiness is **FAIL 35/40** because the phone signer key is the old operator `0xB2B3…13A0`, not `0x7e0E…350f` (`docs/STATUS.md`; `docs/READINESS-BLOCKERS.md` read 2026-12-20 03:24 PST; `docs/audit/mainnet-readiness-2026-12-21.md` 2026-12-21 09:57 UTC). No live send has happened; the profit ledger is empty (`docs/STATUS.md`). Webhook pair is not set.

**Arbitrage state.** Read-only. `ARB_PAIRS` in `src/arbitrage.ts` contains Base and Arbitrum only; Ethereum is covered by `src/eyes.ts` (`npm run eyes:scan`). Live eyes run at block 26,686,435 read 2026-12-22 06:08 PST: all 60 size-sweep rows DOES NOT CLEAR; best row `$100` cbETH/WETH Uniswap V3 0.01% → 0.05%, net `-0.86421467` USD against floor `0.15358183` USD (`docs/EYES-SIZE-SWEEP-2026-12-22.md`). Second eyes run at block 26,686,272 read 2026-12-22 05:35 PST: best net `-4.32805359` USD, 2 cbBTC/WETH 1% rows FAILED with revert reason (`docs/EYES.md` section 7). No on-chain arbitrage executor is wired anywhere (`ARB_READ_ONLY_MESSAGE`, `src/arbitrage.ts`).

**Gaps that block earning on Ethereum mainnet.**
1. **Keeper signer key is wrong/missing: readiness 35/40, so no live liquidation.** Source: `docs/STATUS.md`, `docs/READINESS-BLOCKERS.md`. Smallest next step: Chenzo loads the key for operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at the hidden prompt on the phone with the one-line finish command (PHONE, Termux); the operator already holds 0.00688166998509984 ETH against the 0.005 ETH floor (read 2026-12-20 03:24 PST).
2. **Live contract is the old 7,678-byte source** (Balancer V2 path only, no `liquidateRoute`, no caps). The universal contract is planned, not deployed (`docs/UNIVERSAL-CONTRACT.md`). Smallest next step: rebuild the m247 artifact and follow `docs/UNIVERSAL-DEPLOY-PLAN.md` after the owner's go-ahead.
3. **Owner target `minProfitBps=1` not sent; live value is 10.** Source: `config/chains/ethereum.json`; `AGENTS.md` m122 rule. Smallest next step: owner runs `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm` (cold owner key required).
4. **No arbitrage executor and no real cross-venue edge.** Every measured eyes row is below the floor. Smallest next step: keep arbitrage read-only until a quote clears the floor; add a second scored venue for the six single-venue tokens first (`src/eyes.ts` `ETHEREUM_SINGLE_VENUES`).

### 3.2 Base (chain 8453)

**Own contract.** The v4 contract `0xb157626af1AFC4438222895540Fad665D97C807d` is deployed and has code (verified live: 7,678 B at block 74,137,595, 2026-12-23 01:26:40 PST) but is **history, not the live keeper path**. `data/executor-deployment.json` records that its code hash does not match the current source; `docs/UNIVERSAL-CONTRACT.md` marks it "No — history. Base is not live"; no Base send has happened (`config/chains/base.json` notes). `src/chains.ts` line 137 still names it as the chain entry `flashLiquidator`. The universal `FlashLiquidator` is **planned, not deployed** on Base (`docs/UNIVERSAL-DEPLOY-PLAN.md`).

**Aave and system addresses** (all verified live on 2026-12-23 01:26:40 PST unless shown; provider links confirmed at 01:24:54 PST):

| Role | Address | Status and evidence |
| --- | --- | --- |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | verified live, 1,933 B; `getReservesList()` 16 reserves at block 74,142,493 (live 2026-12-23 01:40 PST); `config/chains/base.json` is pinned at block 73,298,514, 2026-12-21 02:47:58 PST |
| Aave PoolAddressesProvider | `0xe20fcbdbffc4dd138ce8b2e6fbb6cb49777ad64d` | verified live, 6,922 B; read from oracle `ADDRESSES_PROVIDER()` at 01:24:54 PST; `getPool()` and `getPriceOracle()` match |
| AaveProtocolDataProvider (`DATA_PROVIDER`) | `0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac` | verified live, 10,272 B (`src/chains.ts` line 126) |
| AaveOracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | verified live, 2,766 B; USDC `getAssetPrice` 99,979,329 (01:24:54 PST) |
| Uniswap V3 SwapRouter02 (`router`) | `0x2626664c2603336E57B271c5C0b26F421741e481` | verified live, 24,497 B; `WETH9()` matches (`src/chains.ts` line 129) |
| Uniswap V3 factory (`SWAP_FACTORY`) | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | verified live, 24,535 B |
| Uniswap V3 QuoterV2 | `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` | verified live, 8,273 B (`src/arbitrage.ts` `ARB_PAIRS`; `data/base-venues.json` read 2026-12-18 02:06:36 PST) |
| Uniswap V3 WETH/USDC 0.05% pool | `0xd0b53D9277642d899DF5C87A3966A349A798F224` | verified live, 22,142 B |
| Aerodrome Slipstream Quoter | `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0` | verified live, 6,934 B (`src/arbitrage.ts`; `docs/audit/m231-base-weth-usdc-roundtrip-2026-12-20.md` read 2026-12-20 08:48:23 PST) |
| Aerodrome Slipstream WETH/USDC tickSpacing 100 pool | `0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59` | verified live, 45 B proxy; pool `fee()` 138 = 1.38 bps (`src/arbitrage.ts`) |
| WETH / USDC | `0x4200000000000000000000000000000000000006` / `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | verified live (`src/chains.ts` lines 138–139) |

**Flash loan lenders** (`config/chains/base.json` enabled ids 1, 2, 3, 4, 5, 6, 8, 12, 13, 14 = 10; all code sizes confirmed live 2026-12-23 01:26:40 PST):

| Id | Family | Address | Status |
| ---: | --- | --- | --- |
| 1, 12 | Aave V3 `flashLoanSimple`, batch `flashLoan` | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | verified live |
| 2 | Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | verified live, 24,512 B |
| 3 | Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | verified live, 15,623 B |
| 4 | Uniswap V3 WETH/USDC 0.05% pool | `0xd0b53D9277642d899DF5C87A3966A349A798F224` | verified live |
| 5 | Compound V3 Comet | `0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf` | verified live, 1,878 B; no `flashLoan` (COM-05) |
| 6 | Euler V2 EVault eWETH-38 | `0xC64FD6138f980a5587412dAC75E04363046aE32E` | verified live, 366 B |
| 8 | Uniswap V2 WETH/USDC pair | `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C` | verified live, 11,293 B |
| 13 | Balancer V3 Vault | `0xbA1333333333a1BA1108E8412f11850A5C319bA9` | verified live, 24,538 B |
| 14 | Uniswap V4 PoolManager | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | verified live, 24,009 B |
| 7, 10, 11 | Spark, dYdX Solo, Maker DssFlash | none | missing on Base; probed mainnet addresses returned 0 code bytes at block 68,552,098 (`config/chains/base.json`) |
| 9, 15–18 | Equalizer, PancakeSwap V2/V3, DODO, Fluid | none | missing; no Base address in repo |

**Configuration.** Chain select `CHAIN_ID=8453` (the default when `CHAIN_ID` is unset); `BASE_RPC_URL` (first) then `RPC_URL` then `RPC_URLS`; `BASE_WS_RPC_URL` (first) then `WS_RPC_URL`; default Base RPC list in `src/config.ts:153-156`; `FLASH_LIQUIDATOR` is read only when set on Base. All shared env names in section 2 apply. Set status: `BASE_RPC_URL` and `BASE_WSS_URL` are set in this workspace, but code does not read `BASE_WSS_URL` (it reads `BASE_WS_RPC_URL` or `WS_RPC_URL`); `ARBITRUM_WSS_URL` and `DRPC_ARB_WSS_URL` are also not read. The arbitrage scanner reads `BASE_RPC_URL` and accepts only `http(s)`, otherwise falls back to `https://base-rpc.publicnode.com` (`scripts/arbitrage-scan.ts:83`; `docs/ARBITRAGE.md` F8). Universal setup values (`docs/UNIVERSAL-DEPLOY-PLAN.md`): providers 1–8, 10–18 minus ids 7, 10, 11, 15–18 = 10 ids; `setMaxLoan(WETH, 3348593849993210660336)`, `setMaxLoan(USDC, 5000793976059)`, `setAllowedPool(0xd0b5…F224)`.

**Wired and tested.** `config/chains/base.json` under `check:chains`; unit and fork tests (`RouteExecutorProviders.fork.t.sol`, `UniversalLiquidation.t.sol`); arbitrage scanner and eyes scanner quote Base live; keeper `verifyChainEntry` covers the chain entry. Base is not the active path and no Base keeper send has happened. Readiness and live-start gate are wired to chain 1 only (`src/phone-command.ts:21` bakes `CHAIN_ID: '1'`).

**Arbitrage state.** Read-only. Venues: Uniswap V3 WETH/USDC 0.05% and Aerodrome Slipstream WETH/USDC tickSpacing 100 (`src/arbitrage.ts` `ARB_PAIRS`). Measured quotes: at block 73,600,709 read 2026-12-21 07:35 PM PST, Uniswap → Slipstream net `-2.35022737` USD and Slipstream → Uniswap net `-2.66893771` USD, both DOES NOT CLEAR, 0 failed quotes (`docs/ARBITRAGE.md` section 3; `data/arbitrage-quotes-2026-12-21.json`). Eyes smoke run at 2026-12-22 04:24 PST: 2 rows, 0 FAILED, nets `-2.43528153` and `-2.58268074` USD (`docs/EYES.md` section 5). No on-chain arbitrage executor is wired.

**Gaps that block earning on Base.**
1. **No live keeper contract and no Base deployment of the universal contract.** Smallest next step: run the offline plan `npm run deploy:universal -- --chain base`, then deploy through `npm run deploy:contract` after the owner's go-ahead; record the address in `src/chains.ts` (replacing the v4 history pin).
2. **No measured Base deploy gas floor.** `src/chains.ts` uses the 0.005 ETH chain-1 floor copied over (`config/chains/base.json` notes). Smallest next step: read a Base deploy receipt gas and L1 fee, record with the California read time, then get owner approval.
3. **Arbitrage quotes are negative before slippage.** Smallest next step: keep read-only; no code change makes a negative gross gap positive.

### 3.3 Arbitrum One (chain 42161)

**Own contract.** The deployed Arbitrum contract is the older 4-argument `RouteExecutor` at `0x31837899Aa8e17a5EF802A17e86149216545D076` (verified live: 13,436 code bytes at block 535,935,702, 2026-12-23 01:26:40 PST; it has no `operator()` or `minProfitBps()` getter; `docs/UNIVERSAL-CONTRACT.md` inventory; owner `0xbdf5…407a`). It is **not wired to the keeper's send path**; `src/chains.ts` line 196 holds the **zero placeholder** for `flashLiquidator`, and `deployEntryRefusal` refuses until a real deployment is recorded. The universal `FlashLiquidator` is **planned, not deployed**; its plan refuses until the two candidate addresses below are confirmed or `--accept-candidates` is passed on purpose (`docs/UNIVERSAL-DEPLOY-PLAN.md`).

**Aave and system addresses** (all verified live on 2026-12-23 01:26:40 PST unless shown; provider links confirmed at 01:24:54 PST via `arbitrum-rpc.publicnode.com`):

| Role | Address | Status and evidence |
| --- | --- | --- |
| Aave V3 Pool | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` | verified live, 2,400 B; `getReservesList()` 22 reserves at block 535,939,048 (live 2026-12-23 01:40 PST); `config/chains/arbitrum.json` is pinned at block 535,337,098, 2026-12-21 02:48:02 PST |
| Aave PoolAddressesProvider | `0xa97684ead0e402dc232d5a977953df7ecbab3cdb` | verified live, 9,846 B; oracle `ADDRESSES_PROVIDER()` read 01:24:54 PST; `getPool()` and `getPriceOracle()` match |
| AaveProtocolDataProvider (`DATA_PROVIDER`) | `0x243Aa95cAC2a25651eda86e80bEe66114413c43b` | verified live, 7,435 B (`src/chains.ts` line 188) |
| AaveOracle | `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7` | verified live, 3,405 B; USDC `getAssetPrice` 99,983,465 (01:24:54 PST) |
| Uniswap V3 SwapRouter02 (`router`) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | verified live, 24,497 B; `WETH9()` matches (`src/chains.ts` line 191) |
| Uniswap V3 factory (`SWAP_FACTORY`) | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | verified live, 24,535 B |
| Uniswap V3 QuoterV2 (arbitrage/eyes) | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` | verified live, 8,273 B (`src/arbitrage.ts` `ARB_PAIRS`; `chronos-console/venues.json` read 2026-12-22) |
| Uniswap V3 WETH/USDC 0.05% pool | `0xC6962004f452bE9203591991D15f6b388e09E8D0` | verified live, 22,142 B |
| PancakeSwap V3 QuoterV2 | `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997` | verified live, 8,331 B (`src/arbitrage.ts`; `chronos-console/venues.json` read 2026-12-22) |
| PancakeSwap V3 WETH/USDC 0.05% pool | `0x7fCDC35463E3770c2fB992716Cd070B63540b947` | verified live, 22,962 B; live `fee()` 100 = 1 bp (`src/arbitrage.ts`; `data/arbitrum-venue-fees-2026-12-21.json` read 2026-12-21 11:21:54 PST) |
| WETH / USDC | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` / `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | verified live (`src/chains.ts` lines 203, 205) |
| Morpho Blue (candidate) | `0x6c247b1F6182318877311737BaC0844bAa518F5e` | verified live code, 15,582 B, but **candidate** from the live RouteExecutor constructor input; confirm before deploy (`config/chains/arbitrum.json` notes) |
| Uniswap V4 PoolManager (candidate) | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` | verified live code, 24,009 B, but **candidate**; provider id 14 stays disabled until confirmed (`config/chains/arbitrum.json` notes) |

**Flash loan lenders** (`config/chains/arbitrum.json` enabled ids 1, 2, 4, 12, 13 = 5; all confirmed live 2026-12-23 01:26:40 PST):

| Id | Family | Address | Status |
| ---: | --- | --- | --- |
| 1, 12 | Aave V3 `flashLoanSimple`, batch `flashLoan` | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` | verified live |
| 2 | Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | verified live, 24,512 B |
| 4 | Uniswap V3 WETH/USDC 0.05% pool | `0xC6962004f452bE9203591991D15f6b388e09E8D0` | verified live |
| 13 | Balancer V3 Vault | `0xbA1333333333a1BA1108E8412f11850A5C319bA9` | verified live, 24,538 B |
| 14 | Uniswap V4 PoolManager | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` | candidate; disabled in provider list until confirmed |
| 3, 5–11, 15–18 | Morpho, Compound, Euler, Spark, Uniswap V2, Equalizer, dYdX, Maker, Pancake V2/V3, DODO, Fluid | none enabled | missing in the Arbitrum provider list; no candidate address in repo |

**Configuration.** Chain select `CHAIN_ID=42161` (`src/chains.ts` has the entry; `AGENTS.md` still says `CHAIN_ID` accepts only 1 or 8453 — the code's `chainEntry(42161)` resolves). Keeper RPC names: `RPC_URL`/`RPC_URLS`, `WS_RPC_URL` (default `https://arb1.arbitrum.io/rpc`, `src/chains.ts:209`). Arbitrage scanner: `ARBITRUM_RPC_URL`, fallback `https://arb1.arbitrum.io/rpc` (`scripts/arbitrage-scan.ts:84`). Eyes scanner: `ARBITRUM_RPC_URL` (`scripts/eyes-scan.ts:71`). **Gap in names:** `docs/ENV-NAMES-2026-12-21.md` names Chenzo's Arbitrum secrets `ARB_ONE_RPC` and `ARB_ONE_WSS`, and states `aave-keeper-base` has no Arbitrum reader; no script in this tree reads `ARB_ONE_RPC` or `ARB_ONE_WSS`. The workspace has `ARBITRUM_WSS_URL` and `DRPC_ARB_WSS_URL` set (neither is read), `RPC_URL` set (value not printed; one eyes run found it was an Arbitrum Alchemy host, `docs/EYES.md` section 6), while `ARBITRUM_RPC_URL`, `ARB_ONE_RPC`, `ARB_ONE_WSS`, `CHAIN_ID`, `FLASH_LIQUIDATOR` are not set. Live read: `arb1.arbitrum.io/rpc` FAILED with HTTP 403 at 2026-12-23 01:24:29 and 01:24:54 PST; `arbitrum-rpc.publicnode.com` answered chain id 42161 and block 535,935,702. Universal setup values (`docs/UNIVERSAL-DEPLOY-PLAN.md`): providers 1, 2, 4, 12, 13; `setMaxLoan(WETH, 3348513020141723623516)`, `setMaxLoan(USDC, 5000555761767)`, `setAllowedPool(0xC696…E8D0)`.

**Wired and tested.** `config/chains/arbitrum.json` under `check:chains`; unit and fork tests (`RouteExecutor.fork.t.sol`); arbitrage and eyes scanners quote Arbitrum live; keeper has a chain entry but no live contract (`flashLiquidator` zero placeholder). No keeper send has happened. `src/chains.ts` Arbitrum deploy floor is an explicit 0.005 ETH placeholder, not a measurement (`config/chains/arbitrum.json` notes).

**Arbitrage state.** Read-only. Venues: Uniswap V3 WETH/USDC 0.05% and PancakeSwap V3 WETH/USDC 0.05% (`src/arbitrage.ts` `ARB_PAIRS`). Measured quotes: block 535,551,733 read 2026-12-21 07:35 PM PST, Uniswap → Pancake net `-2.85247020` USD and Pancake → Uniswap net `-2.56770990` USD, both DOES NOT CLEAR, 0 failed quotes (`docs/ARBITRAGE.md` section 3). Eyes size sweep at block 535,687,040 read 2026-12-22 06:08 PST: 30 Arbitrum rows (WETH/USDC, WETH/USDT, ARB/WETH), all DOES NOT CLEAR, best `$100` WETH/USDC net `-0.51513318` USD against floor `0.01666679` USD (`docs/EYES-SIZE-SWEEP-2026-12-22.md`). No on-chain arbitrage executor is wired.

**Gaps that block earning on Arbitrum.**
1. **No keeper contract deployed on Arbitrum** (`src/chains.ts` zero placeholder; only the old 4-argument RouteExecutor exists at `0x3183…D076`). Smallest next step: confirm Morpho `0x6c247b1F6182318877311737BaC0844bAa518F5e` and V4 PoolManager `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` against official address books, then run `npm run deploy:universal -- --chain arbitrum` and deploy after owner approval; record the new address in `src/chains.ts`.
2. **Default RPC host refused live reads today** (`arb1.arbitrum.io/rpc` HTTP 403). Smallest next step: point `ARBITRUM_RPC_URL` (or add `ARB_ONE_RPC`) at a working host such as `arbitrum-rpc.publicnode.com` and add `ARB_ONE_RPC`/`ARB_ONE_WSS` to the readers.
3. **No measured Arbitrum deploy floor.** Smallest next step: read a deploy receipt gas plus L1 data fee, record with the California read time, then owner approval.
4. **Arbitrage is negative before costs.** Keep read-only; no code change fixes a negative gross gap.

### 3.4 Solana (mainnet-beta)

**Own contract.** **None — missing.** Solana is non-EVM: it has no numeric chain id (the genesis hash is the chain-id style identifier), no Aave Pool, and no Solana program exists in this repo (`docs/SOLANA.md`; `docs/UNIVERSAL-CONTRACT.md` "Solana is not EVM"). A liquidation keeper on Solana would need its own Rust/Anchor program with a program id, PDAs, venue adapters, flash liquidity and swap CPI; none of that is built (`docs/UNIVERSAL-CONTRACT.md`).

**Aave and oracle addresses.** **Missing / not deployed.** The official Aave deployment list names Ethereum, Polygon, Avalanche, Arbitrum, Optimism, Base, BNB Chain, Scroll, Metis, Gnosis, ZKsync Era, Linea, Sonic, Celo, Soneium, Plasma, Fantom and Harmony; Solana is not listed. The Aave App post (3 December 2026) describes USDC/USDT deposits from Solana into Aave App balances, not a lending market on Solana. No Solana Aave Pool, oracle, data provider or PoolAddressesProvider exists and none was invented. Source: `config/solana/chain.json` `sources`; `docs/solana/README.md`; read 2026-12-22 02:30–02:33 PST. The Aave deployed-contracts page returned HTTP 404 at 2026-12-22 02:30 PST (recorded as NOT READ).

**Swap and arbitrage venue.** Keyless Jupiter Swap V2 quote endpoint `https://api.jup.ag/swap/v2/order` on host `api.jup.ag` (official Jupiter docs read 2026-12-22 02:30 PST), pace 0.5 requests per second (2,000 ms between calls). Mints used: wrapped SOL `So11111111111111111111111111111111111111112` and USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (`src/solana.ts`; `docs/solana/README.md`). Live keyless quote recorded 2026-12-22 02:31:21 PST: 1 SOL → USDC returned `outAmount` 57,478,367, router `metis`, `feeBps` 2, one route leg labeled `GoonFi V2`, `transaction` null (`docs/solana/README.md`). This is one snapshot, not a fill or an edge.

**Flash loan lenders.** **Missing.** No Solana flash-loan or atomic borrow-repay integration exists in the repo; the Solana scan treats flash fee as "not applicable" (`src/eyes.ts` `eyesRowFromSolana`).

**Configuration.** Exact RPC env name `SOL_RPC` (no `SOL_RPC_URL` fallback); the scanner refuses loudly when missing (`src/solana.ts` `solanaRpcConfig`). Config file `config/solana/chain.json` (schema `non-evm-chain-config/1`): cluster `mainnet-beta`, genesis hash `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`, native SOL 9 decimals, `lamportsPerSol` 1000000000, default RPC `https://api.mainnet.solana.com` (docs read 2026-12-22 02:30 PST). `docs/ENV-NAMES-2026-12-21.md` also lists `SOL_WSS`; no reader for `SOL_WSS` was found in `src/` or `scripts/`. Scan arguments: `--size-sol` (default 1), `--slippage-bps` (default 30), `--json`; `--send` and `--live` are refused (`scripts/solana-scan.ts`). Set status: `SOL_RPC` is **not set** in this workspace; `SOL_WSS` is not set.

**Wired and tested.** Chain entry `SOLANA_CHAIN`/`NON_EVM_CHAINS` in `src/chains.ts`; module `src/solana.ts`; scanner `scripts/solana-scan.ts` (`npm run sol:scan`); rule tests `tests/solana.test.ts` (11 tests); eyes row via `eyesRowFromSolana` in `src/eyes.ts`. Rule set: network fee upper bound = 5,000 lamports base fee + max recent prioritization fee × 1,400,000 CU / 1,000,000; net = USD gap − network fee − slippage; shared floor net ≥ network fee + $0.01; no signing or send code, no wallet (`docs/SOLANA.md`). Live read 2026-12-23 01:24:29 PST: `getGenesisHash` matches the configured hash and `getSlot` returned 484,947,721. Eyes Solana run at 2026-12-22 05:17 PST: 1 row FAILED with `FAILED: solana missing_rpc: SOL_RPC is not set; ...`, exit 1 (`docs/EYES.md` section 6).

**Arbitrage state.** Read-only. One SOL/USDC round trip through Jupiter (SOL → USDC, then USDC → SOL with the exact leg 1 output). No Solana flash-loan path. No complete net has been measured in this report because `SOL_RPC` is not set, so the scan FAILED and no number is shown. The 2026-12-22 eyes run also FAILED for the same reason. No Solana executor or send path exists.

**Gaps that block earning on Solana.**
1. **No lending market and no liquidation venue: Aave is not deployed on Solana and no Solana program exists.** Smallest next step: choose a Solana lending venue with a real on-chain program and build a separate read-only position and liquidation-math module, then a quote and simulation path, before any send path; this needs a venue decision and a program audit (`docs/SOLANA.md` section 5).
2. **`SOL_RPC` is not set, so even the read-only scan cannot run live.** Smallest next step: Chenzo sets `SOL_RPC` (exact name) to a Solana mainnet HTTP RPC URL in the project secrets or `~/.config/aave-keeper/secrets.env`, then runs `npm run sol:scan`.
3. **No flash liquidity or swap execution integration.** Smallest next step: same venue choice as gap 1; Jupiter keyless quotes need no key.

## 4. Summary: top gap per chain and what Chenzo needs to provide

| Chain | Own contract | Liquidation readiness | Arbitrage readiness | Top gap | Smallest next step |
| --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | live `0xeD36…C0Fa` (old 7,678-byte source); universal planned | ready code, no live send; readiness 35/40 | read-only eyes; all rows below floor | operator key not loaded / wrong key -> no live send | Chenzo loads operator key for `0x7e0E…350f` on the phone (Termux) |
| Base | v4 `0xb157…807d` is history; universal planned | not live; no Base send | read-only; Uniswap V3 + Slipstream, negative nets | no live keeper contract on Base | confirm plan, then deploy universal after owner go-ahead and record address |
| Arbitrum One | old RouteExecutor `0x3183…D076`; `flashLiquidator` zero placeholder; universal planned | no keeper contract; deploy refuses | read-only; Uniswap V3 + Pancake V3, negative nets | no keeper contract deployed on Arbitrum | confirm Morpho and PoolManager candidates, then plan/deploy universal |
| Solana | none (non-EVM); no program | no Aave market, no program, `SOL_RPC` unset | read-only Jupiter quote only; scan FAILED without `SOL_RPC` | no Solana lending venue or program to liquidate on | set `SOL_RPC`, then choose a lending venue and build a read-only position module |

**Needed from Chenzo (no secret in chat or files):**
- Load the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on the phone at the hidden prompt (clears 4 phone rows and the 1 CHENZO row in `docs/READINESS-BLOCKERS.md`; operator balance 0.00688166998509984 ETH read 2026-12-20 03:24 PST is above the 0.005 ETH floor).
- Save `SOL_RPC` under the exact name in the project secrets or `~/.config/aave-keeper/secrets.env` for the Solana read-only scan; quotes need no Jupiter key.
- Give a yes/no on the Arbitrum Morpho and V4 PoolManager candidate addresses before any Arbitrum deploy, and owner approval for the universal deploy on Base and Arbitrum.
- Owner key action for `minProfitBps` 1 on Ethereum mainnet (`CHAIN_ID=1 npm run set:min-profit-bps -- --confirm`); the cold owner key never goes on the keeper host.
- If Arbitrum scans should use a keyed host, save `ARB_ONE_RPC` / `ARB_ONE_WSS`; note that the current scripts read `ARBITRUM_RPC_URL`, so a reader change is the first step to use those names.

