# Chain configurations and contract integrations for liquidation and arbitrage — 2026-12-23

[← docs map](../INDEX.md)

Research only. No transaction was signed or sent, no key was read or printed, and no contract was deployed. Read times are America/Los_Angeles (PST). Live reads in this report were made on 2026-12-23 between 01:23 and 01:27 PST against public RPC hosts, plus the m316 Base re-measure in section 5.3 read at 08:29–08:30 PST. Values carried from repository reads keep their original read time and source.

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
| `minProfitOverGasUsd` | 0 USD (zero line) | `MIN_PROFIT_OVER_GAS_USD` | `policy.json`; `src/policy.ts:206` |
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

## 5. Consistent profit by chain

Planning and read-only measurement. No transaction was signed or sent, no key was read or printed, and no contract was deployed. Read times are America/Los_Angeles (PST). A number marked **measured** comes from a chain read or a quote with its own source row. A number marked **computed** is arithmetic on live inputs in this section, not a filled trade. Where a read failed, the row says **FAILED** and the number is not used.

**Plain words.** "Consistent profit" means the same edge pays again next week, not once. On Aave, the edge is the liquidation bonus: the liquidator repays part of a borrower's debt and receives collateral worth a little more. Aave keeps a protocol fee from that bonus. The liquidator then swaps the collateral to the debt token, pays pool fee and slippage, and pays gas. Arbitrage is the other edge: buy on one venue and sell on another in the same transaction; the measured gap must beat both pool fees, the flash fee, gas and slippage. Today the repo has measured both edges on all four chains, and no keeper has yet won a liquidation on any chain.

### 5.1 Live inputs used below

Read on 2026-12-23 between 01:51 and 01:56 PST. Block timestamps are UTC in the raw reads; the PST time shown is the same instant.

| Input | Ethereum mainnet | Base | Arbitrum One | Solana | Source and read time |
| --- | --- | --- | --- | --- | --- |
| Block or slot | 26,692,363 (block ts 01:51:35 PST) | 74,148,666 (01:51:48 PST) | 535,943,457 (01:51:48 PST) | slot 484,956,209 | `eth_blockNumber` / `eth_getBlockByNumber` on publicnode; `getSlot` on `api.mainnet.solana.com`; read 2026-12-23 01:51–01:55 PST |
| Gas price | 109,228,906 wei = 0.109228906 gwei | 6,000,000 wei = 0.006 gwei | 20,026,000 wei = 0.020026 gwei | priority fee bound, see 5.5 | `eth_gasPrice`; read 2026-12-23 01:51 PST |
| Native price | WETH $1,514.1639 | WETH $1,518.64781364 | WETH $1,518.62368565 | SOL $58.979926 | Aave oracle `getAssetPrice` (8 decimals); Jupiter scan `solUsd`; read 2026-12-23 01:51–01:55 PST |
| WETH reserve liquidation bonus | 10,500 bps = 5.00% | 10,500 bps = 5.00% | 10,500 bps = 5.00% | no Aave market | `getConfiguration(address)` on each Pool; calls read 2026-12-23 01:56 PST at the 01:51 PST block heights; Ethereum cross-check `docs/profit/nearest-accounts-net-2026-12-19.md` read 2026-12-19 11:36:25 PST |
| USDC reserve liquidation bonus | 10,450 bps = 4.50% | 10,500 bps = 5.00% | 10,500 bps = 5.00% | no Aave market | same read and method |
| Protocol fee on the bonus (WETH / USDC) | 2,000 bps = 20% / 20% | 1,000 bps = 10% / 10% | 1,000 bps = 10% / 10% | none | same packed configuration bits 152–167; read 2026-12-23 01:56 PST; Ethereum agrees with m207 read 2026-12-19 16:56:11 PST |
| eMode category 1 bonus | 10,100 bps = 1.00% (LTV 93.00%, LT 95.00%) | 10,200 bps = 1.02% (LTV 90.00%, LT 93.00%) | 10,100 bps = 1.00% (LTV 93.00%, LT 95.00%) | none | `getEModeCategoryData(1)` on each Pool; read 2026-12-23 01:56 PST |
| Other collateral bonuses | wstETH 6.00%, weETH 7.00%, cbETH 7.50% | 5.00% (224 sampled events), 6.00% (133), 7.50% (7), 8.50% (1) | not read | none | Ethereum: `docs/profit/first-liquidation-net-2026-12-19.md` read 2026-12-19 16:56:11–16:56:13 PST. Base: `docs/EDGE-MEASUREMENT.md` sample of 365 events, read 7 December 2026 |

Ethereum protocol fee on wstETH is 20% of the bonus and on weETH 10% (m207 read 2026-12-19 16:56:11 PST). The eMode bonus replaces the reserve bonus when the borrower is in eMode category 1 (m207).

### 5.2 Ethereum mainnet: edge, how often, cost, net

**Where the edge comes from.** Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`. Reserve bonus: WETH 5.00%, USDC 4.50%, wstETH 6.00%, weETH 7.00%, cbETH 7.50%; eMode category 1 bonus 1.00% (all reads in 5.1; m207 read 2026-12-19). Exit swaps use Uniswap V3 SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` and the allowlisted 0.01% wstETH/WETH and weETH/WETH pools; measured one-way swap cost was 1.044–1.074 bps for wstETH (m207 quoted round trips, read 2026-12-19 16:59:44–17:00:04 PST) and 15.657 bps for weETH at the keeper depth cap (forward quote versus pool mid, same read). Arbitrage venues: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6B21bF9697530B21e`; cbETH/WETH 0.01% `0x177622E79aCECe98C39F6E12FA78aC7Fc8a8bf62` against 0.05% `0x840DEEef2f115Cf50DA625F7368C24af6fE74410`; cbBTC/WETH 0.05% `0x66DD1ACc5da42502ddD469277aed509D1de22b69` against 0.3% `0x15aA01580ae866f9FF4DBe45E06e307941d90C7b`; WETH/USDC 0.05% `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` against its 0.3% pool found at block 26,686,435 (`docs/EYES-SIZE-SWEEP-2026-12-22.md`; `src/eyes.ts`).

**How often it appears (real data).**

| Measure | Value | Source and read time |
| --- | ---: | --- |
| LiquidationCall events, 30-day window (blocks 26,408,300–26,624,300) | 7,071 events from 3,886 borrowers | `docs/COMPETITION-MAINNET.md`; window ends 2026-12-13 14:22:47 PST, doc generation time not stated |
| Same, converted to a rate | 235.7 per day; 1,649.9 per week (computed: 7,071 / 30, × 7) | computed from the row above |
| Recent 100,000-block window (26,578,100–26,678,099) | 150 events, 83 winners | `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md`; read 2026-12-21 02:16:07 PST |
| Busy 72,001-block window (26,508,000–26,580,000) | 6,075 events, 1,812 transactions | same doc; read 2026-12-21 02:26:14 PST |
| Gap after crossing for the 20 most recent events | Events repaying at least $10: median 0 blocks, 10 of 10 won in the crossing block; 10 of 20 events repaid under $10 (dust) | `docs/COMPETITION-MAINNET.md`; window ends 2026-12-13 14:22:47 PST |
| Accounts below health 1.00 at block 26,686,222 | 71 accounts; total debt $32.4697; largest single debt $14.1219; all dust | `docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md`; read 2026-12-22 05:26:29 PST |
| 25 focus accounts, 30 days of hourly windows | 21 of 25 had at least one 1-hour fall of 0.005 or more; 15 of 25 fell that far in 70 or more of 720 hourly windows (at least 9.72% of hours, computed) | `docs/aave/CROSSING-RATE-2026-12-22.md`; read 2026-12-22 06:56:46 PST |
| Fresh 7-day log count in this session | **FAILED**: 53 of 63 one-thousand-block log calls returned HTTP 403 on `ethereum-rpc.publicnode.com`; the 10 partial chunks returned 10 logs and are not used as a count | live read 2026-12-23 02:03:03 PST |
| Arbitrage sweep, 60 rows at $100 to $50,000 | 0 rows clear; best row $100 cbETH/WETH 0.01% → 0.05%: gross gap −$0.31088655, net −$0.86421467, floor $0.15358183 | `docs/EYES-SIZE-SWEEP-2026-12-22.md`; block 26,686,435, read 2026-12-22 06:08 PST |

So liquidations happen about 236 times a day, but they cluster: the busy 72,001-block window held 6,075 events while the next 100,000 blocks held 150. The contested, paying events above $10 are won in the crossing block. What repeats for a slow keeper is not the bonus; it is the walk down to health 1.00 on the 15–21 large focus accounts, and the rival bots still win the crossing block.

**What one attempt costs (computed from live inputs in 5.1 unless marked measured).**

| Cost line | Value at a $10,000 debt slice | Basis |
| --- | ---: | --- |
| Gas | $0.1934 | 1,169,527 gas units (m100 simulation at block 26,654,592, 2026-12-17 19:37:14 PST) × 0.109228906 gwei × $1,514.1639; gas price and price read 2026-12-23 01:51 PST |
| Flash fee | $0.00 | Balancer V2 Vault, 0 bps; measured at collector `0xce88686553686DA562CE7Cea497CE749DA109f9F` at block 26,668,138, read 2026-12-19 16:56:13 PST (m207) |
| Swap fee (wstETH exit) | $1.05 | ~1.05 bps one-way (m207) on $10,000; measured fee at block 26,668,138, read 2026-12-19 16:59:44–17:00:04 PST |
| Slippage allowance | $30.00 | 30 bps of debt repaid; `SLIPPAGE_BPS` default 30, `src/config.ts:735`; policy cap 100 bps (`policy.json` `maxSlippageBps` 100) |
| Protocol fee on bonus | $100.00 at 5.00% reserve bonus, or $20.00 at 1.00% eMode | 20% of the bonus; 5.1 live read 2026-12-23 01:56 PST |
| Contract profit floor | $10.00 | 10 bps of debt repaid, live `minProfitBps` 10 read 2026-12-19 16:56:13 PST; owner target is 1 bps (`AGENTS.md`) |

**Net at a size he can fund.** For a liquidation the repay is flash-borrowed, so the only capital is gas. The live operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` holds 0.00688166998509984 ETH (`cast balance`, 2026-12-23 01:56 PST) = $10.419976 at the live price. That pays 53.87 attempts at $0.1934, or 25.19 attempts if each send uses 2,500,000 gas ($0.4135, computed).

| Size / case | Bonus | Protocol fee | Swap fee | Slippage | Gas | Net | Kind |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| $10,000 debt, 5.00% reserve bonus | $500.00 | $100.00 | $1.05 | $30.00 | $0.1934 | $368.76 | computed from live 5.1 inputs; no measured live account at this size |
| $10,000 debt, 1.00% eMode 1 | $100.00 | $20.00 | $1.05 | $30.00 | $0.1934 | $48.76 | computed; eMode 1 applies to wstETH, weETH, cbETH |
| Account A, repay $858,380.55, 50% close factor | measured at 1.00% eMode | $1,716.76 | $90.35 | $2,575.14 reserve | $54.8398 at 30 gwei | $4,091.86 | measured, m207, block 26,668,138, read 2026-12-19 17:00:04 PST |
| Account B, repay $1,389,064.44, 50% close factor | measured at 1.00% eMode | $2,778.13 | $150.04 | $4,167.19 reserve | $54.8398 at 30 gwei | $6,685.59 | measured, same read |
| Account C, keeper depth cap, repay $1,245,031.82 | measured at 1.00% eMode | $1,245.03 | $1,966.90 | $3,735.10 reserve | $54.8398 at 30 gwei | $5,393.60 | measured, same read |

At today's gas price the gas line in the three measured rows would be $0.1934 instead of $54.8398, so the same quotes would be $54.6464 higher: $4,146.51, $6,740.24 and $5,448.25 (computed; not re-quoted). At the read block the three accounts were above health 1.00, so none of these rows was a live liquidation. And the 71 accounts that were liquidatable at the 22 December read were all dust: the whole list held $32.4697 of debt, so the bonus on it cannot cover gas and costs.

**What is needed to repeat, and what breaks it.** Keeper: `src/keeper.ts` watch loop, already built, with defaults from `src/config.ts`: `HOT_HEALTH_FACTOR` 1.05, `ARM_HEALTH_FACTOR` 1.02, `ARM_TTL_MS` 1,200 ms, `ARMED_SENDS` true, `ORACLE_MOVE_BPS` 10, `POLL_MS` 100, `SWEEP_MS` 15,000, `REFRESH_MS` 600,000. Caps from `policy.json`: `maxDebtToCoverUsd` 5,000,000; `maxDailyRepayUsd` 25,000,000; `maxDailyGasUsd` 1,000; `maxGasUsd` 300; `maxGasPriceGwei` 50; `maxPriorityFeeGwei` 15; `minProfitOverGasUsd` 0 (zero line); `minBonusBps` 300; `maxSlippageBps` 100. What breaks it: (1) readiness is 35/40 because the loaded signer is not the operator (`docs/STATUS.md`); (2) the measured detect-to-broadcast path is 14.5 blocks (`docs/PROFIT-AUDIT-REAL.md`, read 7 December 2026; measured on Base, not re-measured on Ethereum) while the paying events are won in the crossing block; (3) the only liquidatable accounts at the 22 December read were dust; (4) the live contract is the old 7,678-byte source with `minProfitBps` 10, and the $10.42 gas tank is 54 attempts; (5) a gas spike raises $0.1934 toward the $0.4135 cap at 2.5M gas, and a 30 bps slippage reserve takes $30 of each $10,000.

**Single smallest step to a paying attempt.** Load the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at the hidden prompt on the phone (Termux; no dollar cost; clears the signer rows in `docs/READINESS-BLOCKERS.md`, read 2026-12-20 03:24 PST). Cost of one live attempt: $0.1934 gas. Payback: one win at the measured m207 sizes nets $4,146.51–$6,740.24 at today's gas (computed), which is 398–647 times the $10.42 tank. Plain limit: until a large account falls below 1.00, and until this keeper reaches a crossing before the rival bots, there is no paying attempt to take. The optional owner call `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm` costs about $0.00827 at 50,000 gas and the live gas price (computed) and is under the $1.00 `OWNER_GAS_CEILING_USD`, but it is not what blocks payability.

### 5.3 Base: edge, how often, cost, net

**Where the edge comes from.** Aave V3 Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`. WETH reserve bonus 5.00%, USDC reserve bonus 5.00%; protocol fee 10% of the bonus; eMode category 1 bonus 1.02% (all live reads in 5.1, 2026-12-23 01:56 PST). The measured 365-event sample read 7 December 2026 (`docs/EDGE-MEASUREMENT.md`) found collateral bonuses of 5.00% (224 events), 6.00% (133), 7.50% (7) and 8.50% (1). Exit and arbitrage venues: Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, WETH/USDC 0.05% pool `0xd0b53D9277642d899DF5C87A3966A349A798F224` (live `fee()` 500 = 5 bps, read 2026-12-23 01:56 PST), and Aerodrome Slipstream Quoter `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0`, WETH/USDC tickSpacing 100 pool `0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59` (live `fee()` 123 = 1.23 bps, read 2026-12-23 01:56 PST; the same pool read 146 = 1.46 bps on 2026-12-21 19:35 PST in `docs/ARBITRAGE.md`, so the fee moves).

**How often it appears (real data).**

| Measure | Value | Source and read time |
| --- | ---: | --- |
| LiquidationCall events over 29.6 days (blocks 54,050,000–67,079,583; 2026-11-07 01:05 to 2026-12-06 14:35 PST) | 4,413 events from 157 liquidators; $22.0M debt repaid; $1,262,522 liquidation bonus | `docs/PROFIT-AUDIT-REAL.md`; read 7 December 2026 (read date in doc; time not recorded) |
| Same, converted to a rate | 149.09 per day; 1,043.6 per week; median day 10 events; 16 of 26 active days under 20 events | same doc; rates computed from 4,413 / 29.6 and × 7 |
| Clustering | Three days (3–5 December) hold 3,779 events (85.6%) and 78.6% of the bonus | same doc |
| Concentration | Top liquidator took 44.1% of bonus (969 events); top three took 58.3% of bonus | same doc |
| Debt under $2,500 (the size a small tank can reach) | 3,429 events over 29.6 days = 115.84 per day; $106,333 bonus = $3,592.33 per day (gross, before protocol fee) | same doc debt-size buckets: 1,642 under $100, 458 at $100–500, 343 at $500–1,000, 986 at $1,000–2,500; rates computed |
| Median event | Debt $620; bonus $34.94 | same doc, read 7 December 2026 |
| Cascade window, 72 h (blocks 65,952,426–67,248,426) | 3,278 events; 3,260 in two cascade days; median winner gas $2.24, p75 $63.79; 51.2% of events won at tip ≤1.5 gwei carrying 8.0% of bonus | `docs/EDGE-MEASUREMENT.md`; read 7 December 2026 |
| Accounts near the line at block 73,060,097 (2,000-block window) | 14 unique users; 4 with debt; 0 with health ≤1.05 and debt ≥ $10,000 | `docs/audit/discovery-aave-base-arbitrum-2026-12-20.md`; read 2026-12-20 13:33:14–13:33:26 PST |
| Fresh 7-day log count in this session | **FAILED**: the live scan at 2026-12-23 01:58–02:03 PST stopped on a missing block response from `base-rpc.publicnode.com` (`NoneType`); no count is taken from it, and this is not zero | live read 2026-12-23 01:58–02:03 PST |
| Arbitrage, $500 round trip at block 73,600,709 | Uniswap V3 → Slipstream net −$2.35022737; Slipstream → Uniswap V3 net −$2.66893771; floor $0.01253509 / $0.01261132; both DOES NOT CLEAR | `docs/ARBITRAGE.md`; read 2026-12-21 19:35 PST |
| Arbitrage, eyes smoke at block time 2026-12-22 04:24 PST | 2 rows, 0 FAILED, nets −$2.43528153 and −$2.58268074, floors $0.01254806 and $0.01247358 | `docs/EYES.md` section 5; read 2026-12-22 04:24 PST |

**What one attempt costs (computed from live inputs in 5.1 unless marked measured).**

| Cost line | Value at a $500 debt slice | Value at a $10,000 debt slice | Basis |
| --- | ---: | ---: | --- |
| Gas at live calm gas price | $0.02278 | $0.02278 | 2,500,000 gas × 0.006 gwei × $1,518.64781364; gas price and price read 2026-12-23 01:51 PST |
| Gas measured on cascade days | not per-size; winner median $75.51 of gas per win; a 400,000-gas revert cost $2.36 median / $8.62 p75 | same | `docs/PROFIT-AUDIT-REAL.md` section on gas, read 7 December 2026; `docs/EDGE-MEASUREMENT.md` median winner gas $2.24, p75 $63.79 |
| Flash fee | $0.00 | $0.00 | Balancer V2, 0 bps measured on mainnet (m207 read 2026-12-19 16:56:13 PST); Base fee not re-read today |
| Swap fee (WETH/USDC 5 bps) | $0.25 | $5.00 | live pool `fee()` 500 at 2026-12-23 01:56 PST; measured round trip both legs $0.32293621 at $500 (ARBITRAGE, 2026-12-21 19:35 PST) |
| L1 data fee | not measured for a liquidation | not measured | $0.00000117 measured for a $500 round-trip quote (ARBITRAGE, 2026-12-21 19:35 PST) |
| Slippage allowance | $1.50 | $30.00 | 30 bps default (`SLIPPAGE_BPS`, `src/config.ts:735`) |
| Protocol fee on bonus | $2.50 | $50.00 | 10% of a 5.00% bonus; live 5.1 read 2026-12-23 01:56 PST |

**Net at sizes he can fund (computed from live 5.1 inputs; no live liquidatable account was measured at these sizes).**

| Case | Bonus | Protocol fee | Swap fee | Slippage | Gas | Net | Kind |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| $500 debt, 5.00% reserve bonus | $25.00 | $2.50 | $0.25 | $1.50 | $0.02278 | $20.73 | computed |
| $620 median event debt, 5.00% | $31.00 | $3.10 | $0.31 | $1.86 | $0.02278 | $25.71 | computed |
| $2,500 debt, 5.00% | $125.00 | $12.50 | $1.25 | $7.50 | $0.02278 | $103.73 | computed |
| $10,000 debt, 5.00% reserve bonus | $500.00 | $50.00 | $5.00 | $30.00 | $0.02278 | $414.98 | computed |
| $10,000 debt, 1.02% eMode 1 | $102.00 | $10.20 | $5.00 | $30.00 | $0.02278 | $56.78 | computed |
| Measured median event | $34.94 bonus paid (event data) | not split out in that table | not split out | not split out | winner gas separate | $34.94 gross | measured, `docs/PROFIT-AUDIT-REAL.md`, read 7 December 2026 |

At the calm live gas price a $10 gas tank pays 438.99 attempts at 2,500,000 gas (computed). That is not the whole story: on the measured cascade days a winning bot paid $75.51 of gas at the median and the p75 400,000-gas attempt cost $8.62, so the same $10 is 1.2 attempts at the p75 revert cost (`docs/PROFIT-AUDIT-REAL.md`, read 7 December 2026). The money appears in cascades and so does the gas cost.

**What is needed to repeat, and what breaks it.** Keeper: the same `src/keeper.ts` watch loop and thresholds as Ethereum (5.2), with `CHAIN_ID=8453` and the Base chain entry; first it needs the universal contract deployed on Base and the Base keeper path enabled (`docs/UNIVERSAL-DEPLOY-PLAN.md`). What breaks it: the market is lumpy (median day 10 events, no large near-line account in the 20 December screen); top three bots take 58.3% of bonus; the calm gas is cheap but cascade gas is not ($75.51 median winner gas; $10 = 1.2 p75 attempts); the Base deploy floor of 0.005 ETH is an unmeasured placeholder (`config/chains/base.json` notes; `docs/UNIVERSAL-DEPLOY-PLAN.md`); and no Base keeper send has happened.

**Single smallest step to a paying attempt.** Get the owner's yes, then deploy the universal contract on Base and record the real deploy receipt. Measured Base deploy on 6 December was 1,582,037 gas ≈ $0.0264 at the then gas price (`docs/PROFIT-OPTIONS.md`, read 2026-12-22); at today's live 0.006 gwei it is $0.01442 for that gas plus the L1 data fee, which is not measured for this deploy (computed). Fund the operator with about $10: 438.99 calm-gas attempts. Payback: one median event pays a $34.94 bonus ($31.45 after the 10% protocol fee ≈ computed); one $500 computed net $20.73 pays the deploy gas hundreds of times; one $2,500 event computed net $103.73. Plain limit: first win happens in a cascade against bots that pay $75.51 median gas, so the $10 tank is about 0.13 to 4.2 cascade attempts unless topped up.

**Best Base swap path re-measure at a fresh block (m316, read-only).** Fresh read on 2026-12-23 at Base block 74,265,032 (hash `0x4089bfa1ab4fb6224fbf5a16858cf4a11ba059bb45dc49715bc950ec5a097329`, block time 2026-12-23 08:29:42 PST / 16:29:42 UTC). The first host tried, `mainnet.base.org` (the second host against the m313 read on `base-rpc.publicnode.com`), FAILED with HTTP 429 Too Many Requests on the factory `getPool` read; it is reported FAILED, not zero. The read was retried once on the other host, `base-rpc.publicnode.com`, and the full read succeeded at 2026-12-23 08:29:42 PST. The same pinned block was then read on a second host, `base.drpc.org`, at 2026-12-23 08:30:11 PST and matched exactly (same block hash, liquidity, prices and quotes). Live at that block: gas price 6,000,000 wei (0.006 gwei), Aave V3 Base flash premium 5 bps, Aave oracle WETH $1,500.98451262, cbBTC $46,801.15398458, cbETH $1,721.97931074. Method matches the m313 read: `liquidity()`, `slot0()`, `fee()`, `token0()`/`token1()`, pool token balances, factory `getPool`, and Uniswap V3 QuoterV2 `quoteExactInputSingle` for a round trip that starts with $1,000 of WETH (amountIn = floor(1000 × 1e18 × 1e8 / WETH oracle raw) = 0.666229392503510240 WETH), then swaps back to WETH. Cost per $1,000 = $1,000 − round-trip output USD (pool fees plus measured price impact) + Aave flash fee 5 bps ($0.50) + gas 168,616 × 6,000,000 wei × $1,500.98451262 ($0.0015185400274796035). The earlier reading is the m313 read at Base block 74,208,168 on `base-rpc.publicnode.com`, read 2026-12-23 05:20:09 PST (`docs/CHANGELOG.md`), confirmed on `mainnet.base.org` at 05:22:40 PST.

| Path | Measure | Earlier read (block 74,208,168, 05:20:09 PST) | Fresh read (block 74,265,032, 08:29:42 PST) | Change |
| --- | --- | --- | --- | --- |
| cbBTC/WETH 0.05% | Pool | `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1` | `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1` | same pool |
| cbBTC/WETH 0.05% | `fee()` | 500 (5 bps) | 500 (5 bps) | none |
| cbBTC/WETH 0.05% | `liquidity()` | 543,152,805,878,339,797 | 295,457,018,118,208,608 | −45.60% |
| cbBTC/WETH 0.05% | Pool TVL | $23,022,013.96 | $22,948,827.84 | −0.32% |
| cbBTC/WETH 0.05% | Pool balances | 289.30745995 cbBTC + 6,164.777433058085084416 WETH | 280.53350391 cbBTC ($13,129,291.71) + 6,542.063590306879174396 WETH ($9,819,536.13) | more WETH, less cbBTC |
| cbBTC/WETH 0.05% | Oracle cbBTC price | $47,202.77396175 | $46,801.15398458 | −0.85% |
| cbBTC/WETH 0.05% | Pool mid cbBTC price (`sqrtPriceX96` 141900193107568876776181, tick −264668) | not recorded | $46,791.7627 (−2.01 bps vs oracle) | n/a |
| cbBTC/WETH 0.05% | Round-trip output on $1,000 | not recorded | 0.665557620208547271 WETH = $998.9916801892535 | n/a |
| cbBTC/WETH 0.05% | Pool fees (two legs) | not recorded | $1.0000 | n/a |
| cbBTC/WETH 0.05% | Measured price impact | not recorded | $0.0083198107464568 | n/a |
| cbBTC/WETH 0.05% | Aave flash fee (5 bps) | $0.50 | $0.50 | none |
| cbBTC/WETH 0.05% | Gas (168,616 units) | $0.00164705 (gas price 6,429,473 wei, WETH $1,519.25992792) | $0.0015185400274796035 (gas price 6,000,000 wei, WETH $1,500.98451262) | −7.80% |
| cbBTC/WETH 0.05% | **Total cost per $1,000** | m313 recorded this path as not below $1.50; exact total not printed | **$1.5098383507739364** | consistent, just above $1.50 |
| cbETH/WETH 0.01% | Pool | `0xA9DaFa443a02FBc907Cb0093276B3E6F4ef02A46` | `0xA9DaFa443a02FBc907Cb0093276B3E6F4ef02A46` | same pool |
| cbETH/WETH 0.01% | `fee()` | 100 (1 bp) | 100 (1 bp) | none |
| cbETH/WETH 0.01% | `liquidity()` | 53,991,607,711,509,767,230,278 | 36,813,565,243,681,899,040,633 | −31.82% |
| cbETH/WETH 0.01% | Pool TVL | $50,717.66 | $30,215.46 | −40.42% |
| cbETH/WETH 0.01% | Pool balances | 12.127489003514345241 cbETH ($23,081.64) + 18.190449008667810283 WETH ($27,636.02) | 13.692767194581415426 cbETH ($23,578.66) + 4.421631963133955226 WETH ($6,636.80) | less WETH, less TVL |
| cbETH/WETH 0.01% | Oracle cbETH price | not recorded in m313 | $1,721.97931074 | n/a |
| cbETH/WETH 0.01% | Pool mid cbETH price (`sqrtPriceX96` 84761595861471722134880614472, tick 1350) | not recorded | $1,717.9689 (−23.29 bps vs oracle) | n/a |
| cbETH/WETH 0.01% | Round-trip output on $1,000 | not recorded | 0.666070767696879268 WETH = $999.7619066219295 | n/a |
| cbETH/WETH 0.01% | Pool fees (two legs) | $0.20 | $0.20 | none |
| cbETH/WETH 0.01% | Measured price impact | $0.1679 | $0.0380933780705163 | −77.31% |
| cbETH/WETH 0.01% | Aave flash fee (5 bps) | $0.50 | $0.50 | none |
| cbETH/WETH 0.01% | Gas (168,616 units) | $0.00164705 (gas price 6,429,473 wei, WETH $1,519.25992792) | $0.0015185400274796035 (gas price 6,000,000 wei, WETH $1,500.98451262) | −7.80% |
| cbETH/WETH 0.01% | **Total cost per $1,000** | **$0.8703** | **$0.739611918097996** | **−$0.1307 (−15.02%)** |

At this block cbETH/WETH 0.01% is the cheaper of the two at $0.739611918097996 per $1,000; cbBTC/WETH 0.05% costs $1.5098383507739364 per $1,000, $0.7702264326759404 more, mostly because the 5 bps tier charges $1.00 of pool fees against $0.20 on the 1 bp tier. Since the earlier read, cbETH/WETH 0.01% liquidity fell 31.82% and its round-trip cost fell 15.02% as price impact dropped from $0.1679 to $0.038093; cbBTC/WETH 0.05% liquidity fell 45.60% while its TVL held within 0.32% and its cost stayed just above $1.50. WETH fell 1.20% ($1,519.25992792 to $1,500.98451262) and cbBTC fell 0.85% ($47,202.77396175 to $46,801.15398458). The m313 cheapest path, wstETH → WETH 0.01% at $0.7234, was not re-read in this task and is not compared here. Both paths remain read-only quotes; no money moved, no key was read, no transaction was sent.

### 5.4 Arbitrum One: edge, how often, cost, net

**Where the edge comes from.** Aave V3 Pool `0x794a61358D6845594F94dc1DB02A252B5b4814aD`. WETH reserve bonus 5.00%, USDC reserve bonus 5.00%, protocol fee 10% of bonus, eMode category 1 bonus 1.00% (live reads in 5.1, 2026-12-23 01:56 PST). Other Arbitrum reserve bonuses were not read. Swap and arbitrage venues: Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6B21bF9697530B21e`, WETH/USDC 0.05% pool `0xC6962004f452bE9203591991D15f6b388e09E8D0` (live `fee()` 500 = 5 bps, read 2026-12-23 01:56 PST); PancakeSwap V3 QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, WETH/USDC pool `0x7fCDC35463E3770c2fB992716Cd070B63540b947` (live `fee()` 100 = 1 bp, read 2026-12-23 01:56 PST). Eyes also quotes WETH/USDT and ARB/WETH on Uniswap V3 0.05% and 0.3% (`docs/EYES-SIZE-SWEEP-2026-12-22.md`; no recorded pair in `src/arbitrage.ts` for those two).

**How often it appears (real data).**

| Measure | Value | Source and read time |
| --- | ---: | --- |
| LiquidationCall events per week or month | **FAILED** — not measured. No free log host served Arbitrum logs in this session | live read 2026-12-23 01:51–02:02 PST: `eth_getLogs` returned HTTP 403 on `arbitrum-one-rpc.publicnode.com`, `arbitrum-rpc.publicnode.com`, `arbitrum.drpc.org`, `1rpc.io/arb`, `arbitrum.meowrpc.com`, `arb1.arbitrum.io/rpc`, `arbitrum.blockpi.network/v1/rpc/public` and `public-arb-mainnet.fastnode.io`; HTTP 429 on `arbitrum.gateway.tenderly.co`; `rpc.ankr.com/arbitrum` refused with "must authenticate"; the Aave subgraph host did not resolve and the Graph gateway returned HTTP 403. `eth_blockNumber` and `eth_call` worked on `arbitrum-one-rpc.publicnode.com` (head 535,943,457) |
| Existing repo count | none found; no Arbitrum liquidation-frequency scan in docs or data | searched repo 2026-12-23 01:50 PST |
| Live screen at block 535,174,586 (10,000-block window, about 51 minutes) | 25 unique borrowers; 17 with debt; 0 with health ≤1.05 and debt ≥ $10,000 | `docs/audit/discovery-aave-base-arbitrum-2026-12-20.md`; read 2026-12-20 13:33:35–13:33:36 PST; Etherscan V2 free refused chain 42161 at 13:33 PST |
| Aave V3 reserves | 22 reserves | live `getReservesList()` at block 535,939,048, read 2026-12-23 01:40 PST |
| Arbitrage, $100 best row of 30 Arbitrum rows | WETH/USDC Uniswap V3 0.05% → Pancake V3 0.05%: gross gap −$0.09846539; swap fees $0.06000100; flash fee $0.05000000; gas $0.00666679; slippage $0.30000000; net −$0.51513318; floor $0.01666679 | `docs/EYES-SIZE-SWEEP-2026-12-22.md`; block 535,687,040, read 2026-12-22 06:08 PST |
| Arbitrage, $500 round trip at block 535,551,733 | Uniswap V3 → Pancake V3 net −$2.85247020; Pancake V3 → Uniswap V3 net −$2.56770990; floors $0.01697940 / $0.01772900; both DOES NOT CLEAR | `docs/ARBITRAGE.md`; read 2026-12-21 19:35 PST |

**What one attempt costs (computed from live inputs in 5.1 unless marked measured).**

| Cost line | Value at a $10,000 debt slice | Basis |
| --- | ---: | --- |
| Gas at live gas price | $0.07603 | 2,500,000 gas × 0.020026 gwei × $1,518.62368565; read 2026-12-23 01:51 PST |
| Gas at the Ethereum measured 1,169,527 units | $0.03557 | same live gas price and price (computed) |
| Flash fee | $0.00 | Balancer V2 0 bps measured on mainnet (m207 read 2026-12-19 16:56:13 PST); not re-read on Arbitrum. The Aave flash premium used in the arbitrage scanner is 5 bps (`docs/ARBITRAGE.md`) |
| Swap fee | $5.00 | 5 bps Uniswap V3 WETH/USDC (live `fee()` 500, 2026-12-23 01:56 PST); Pancake V3 pool fee is 1 bp (live `fee()` 100) |
| Slippage allowance | $30.00 | 30 bps default (`SLIPPAGE_BPS`) |
| Protocol fee on bonus | $50.00 at 5.00%, or $10.00 at 1.00% eMode | 10% of bonus; live read 2026-12-23 01:56 PST |
| Arbitrum L1 fee | $0.00 in the arbitrage scanner | scanner records zero L1 fee with the reason (`docs/ARBITRAGE.md`) |

**Net at sizes he can fund (computed; no live liquidatable account measured).**

| Case | Bonus | Protocol fee | Swap fee | Slippage | Gas | Net | Kind |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| $10,000 debt, 5.00% reserve bonus | $500.00 | $50.00 | $5.00 | $30.00 | $0.07603 | $414.92 | computed |
| $10,000 debt, 1.00% eMode 1 | $100.00 | $10.00 | $5.00 | $30.00 | $0.07603 | $54.92 | computed |
| $100 arbitrage round trip, measured | measured net −$0.51513318 | included | $0.06000100 | $0.30000000 | $0.00666679 | −$0.51513318 | measured, 2026-12-22 06:08 PST |

A $10 gas tank pays 131.53 attempts at 2,500,000 gas (computed). The measured arbitrage net at the smallest sweep size ($100) is negative before any larger size: the gross gap is −$0.09846539 and the fee and slippage lines add $0.41666779.

**What is needed to repeat, and what breaks it.** Keeper: no wired Arbitrum contract today (`src/chains.ts` `flashLiquidator` is the zero placeholder; the old RouteExecutor is not on the send path), so the loop cannot start. Needs: a log-capable RPC saved under the reader name (`ARBITRUM_RPC_URL`; Chenzo's `ARB_ONE_RPC` is not read yet), a measured LiquidationCall rate, confirmed Morpho `0x6c247b1F6182318877311737BaC0844bAa518F5e` and V4 PoolManager `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` candidates, then the universal deploy. Same watch thresholds and policy caps as 5.2. What breaks it: the rate is unmeasured (FAILED), the free RPC hosts refuse logs, the arb gap is negative, and no Arbitrum win exists.

**Single smallest step to a paying attempt.** Because the rate is FAILED, the smallest step is not a send: save an Arbitrum RPC that serves logs and measure 7-day LiquidationCall events in 1,000-block chunks. Cost: the repo names no price for that RPC (not measured). Only if the count shows paying events: deploy the universal contract. At the live gas price and the Ethereum-measured 1,180,000 deploy gas, that is about $0.03589 (computed; Arbitrum has no measured deploy, its 0.005 ETH floor is a placeholder). A modelled $10,000 5.00% win at today's inputs nets $414.92, which would pay that gas cost about 11,500 times; today that payback is unproven because the frequency is FAILED.

### 5.5 Solana: edge, how often, cost, net

**Where the edge comes from.** There is no Aave market on Solana, so there is no Aave liquidation and no liquidation bonus. There is no Solana program in this repo, no flash lender and no send path. The only measured route is the read-only Jupiter Swap V2 round trip SOL → USDC → SOL, quoted keyless at `api.jup.ag`; on this run both legs routed through one leg labelled `JupiterZ`, AMM key `5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E`, with quoted `feeBps` 2 on each leg (`npm run sol:scan -- --size-sol 1 --json` with `SOL_RPC` set only for the process; no secret saved).

**How often it appears (real data).** No liquidation events exist to count. The arbitrage row was measured live on 2026-12-23 01:55:09 PST at slot 484,956,209; a second scan earlier in the same minute gave a second sample.

| Measure | Value | Source and read time |
| --- | ---: | --- |
| 1 SOL in USD | $58.979926 | `sol:scan`, read 2026-12-23 01:55:09 PST |
| Leg 1: 1 SOL → USDC | 58,979,926 USDC (6 decimals) = $58.979926 | same scan, quote read 2026-12-23 01:55:07 PST |
| Leg 2: USDC → SOL | 0.999929178 SOL = $58.97574892 | same scan |
| Gross gap | −$0.00417708 | same scan (`gapUsd`) |
| Slippage allowance (30 bps) | $0.17693978 | same scan |
| Network fee upper bound | 1,125,000 lamports = $0.06635242 (5,000 base fee + 800,000 microLamports per CU × 1,400,000 CU; 150 samples, slots 484,956,060–484,956,209) | same scan (`networkFee`, `networkFeeUsd`) |
| Net after all costs | −$0.24746928; floor $0.07635242; fall short $0.32382170; verdict DOES NOT CLEAR | same scan |
| Second same-minute sample | max recent priority fee 1,796,407 microLamports per CU gave a bound of 2,519,970 lamports = $0.14857734 and net −$0.33963575 | first `sol:scan` run, read 2026-12-23 01:55 PST |
| Earlier recorded quote (single leg) | 1 SOL → USDC `outAmount` 57,478,367, router `metis`, one leg `GoonFi V2`, read 2026-12-22 02:31:21 PST | `docs/solana/README.md`; not a round trip and not a net |

**What one attempt costs (measured 1 SOL size).** The swap fee is already inside each Jupiter `outAmount` (quoted `feeBps` 2 per leg, so about 4 bps round trip). The measured loss at 1 SOL is $0.24746928 after the $0.00417708 gap, the $0.06635242 network fee upper bound and the $0.17693978 slippage allowance. The second sample lost $0.33963575. There is no flash loan, so this capital is at risk. A larger size raises slippage and price impact; no measured size makes a negative gap positive.

**What is needed to repeat, and what breaks it.** A lending venue with liquidations or a real cross-venue spread must exist first; the repo has neither on Solana. `SOL_RPC` must be set for the scan to run in normal operation (it was not set in this workspace; the scan ran with it set for that process only). What breaks it: the round-trip gap is already negative before network fee and slippage, priority fee spikes grow the network bound, and there is no flash liquidity or program. Consistent profit on Solana today: **impossible with what is built**; nothing in the repo can make a paying attempt.

**Single smallest step.** Set `SOL_RPC` under the exact name in the project secrets or `~/.config/aave-keeper/secrets.env` (no dollar cost) so `npm run sol:scan` runs without a temporary env value. Cost of a 1 SOL attempt today: −$0.24747 measured. Payback: none exists today; any real attempt needs a chosen non-Aave lending venue and a new program, whose cost is not measured in the repo.

### 5.6 Ranking: which chain can pay steadily soonest for the least money

Plain answer first: **no chain pays consistently today.** This repo's keeper has won no liquidation on any chain, the Ethereum signer is not ready (35/40), Arbitrum has no keeper contract, Base still needs the universal contract on the send path, and Solana has no market. The ranking below is about which chain is closest to a repeating paying attempt for the smallest spend.

| Rank | Chain | Real measured frequency | One-attempt cost today | Best measured or computed net | Money to reach a first live attempt | Why this rank |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | **Base** | 4,413 liquidations in 29.6 days = 1,043.6/week; 3,429 under $2,500 paying $106,333 bonus ($3,592.33/day gross); read 7 December 2026 | $0.02278 at 2.5M gas and live 0.006 gwei; but $75.51 median winner gas and $8.62 p75 400k-gas revert on measured cascade days | $25.71 computed at median $620 debt; $103.73 at $2,500; $414.98 at $10,000 (5.00% bonus) | About $0.01–$0.03 deploy gas (measured 6 December: 1,582,037 gas ≈ $0.0264) + L1 fee, plus a gas tank (about $10 = 439 calm attempts) | Only chain with a measured small-size market, tiny calm gas, and no key blocker beyond the owner's deploy yes; one median win pays deploy gas hundreds of times |
| 2 | **Ethereum mainnet** | 7,071 in 30 days = 1,649.9/week; but busy window 6,075 events versus next 100,000 blocks 150; paying events won in the crossing block | $0.1934 at 1,169,527 gas and live 0.109228906 gwei | $368.76 computed at $10,000 non-eMode; $48.76 at eMode 1.00%; measured m207 rows $4,146.51–$6,740.24 at today's gas | $0 gas for the key step; operator already holds $10.42 = 53.87 attempts | Live contract exists and the step is free, but the edge is a 0-block race against faster bots, the only liquidatable accounts were dust, and gas is 8.5× Base per attempt ($0.1934 vs $0.02278) |
| 3 | **Arbitrum One** | **FAILED** — no free log host; no repo count; 0 qualifying accounts in the one 51-minute screen | $0.07603 at 2.5M gas and live 0.020026 gwei | $414.92 computed at $10,000 (5.00%) but frequency unproven; measured arb $100 net −$0.51513318 | Cost of a log-capable RPC not measured; deploy gas about $0.03589 computed (1.18M gas) if flow exists | Cheap gas and the same 5.00% bonus, but cannot plan a steady rate without a count; contract not wired; measured arb negative |
| 4 | **Solana** | No Aave liquidations; score 1 measured round trip negative on both samples | 1 SOL attempt loses $0.24746928 measured ($0.17694 slippage + $0.06635 fee bound − $0.00418 gap) | −$0.24746928 measured at $58.98 | No paying path; a new program and lending venue would cost unmeasured money and time | No Aave market, no program, no flash loan, no send path, measured round trip negative |

**Push Base first.** It is the only chain with a measured repeating market at a size a small gas tank can reach (3,429 events under $2,500, $106,333 gross bonus over 29.6 days), with calm gas of $0.02278 per 2,500,000-gas attempt and a measured deploy cost of about $0.0264 on 6 December. The honest risk: the money arrives in cascades (median day 10 events; 3 days held 85.6% of events), top three bots take 58.3% of bonus, and cascade gas is $75.51 median for a winner. Base can produce the first repeatable paying attempt soonest; it will not be smooth income until it wins through a cascade.

**Ethereum comes second** because the contract is live and the key step is free, but its paying events are won in the crossing block and the account set below 1.00 was dust at the 22 December read. **Arbitrum is third** because its rate is FAILED; do not spend on a deploy before a log-capable RPC measures it. **Solana is fourth** because nothing there can pay today.

### 5.7 Decisions still needed from Chenzo

1. **Base first:** say yes or no to the universal deploy on Base and to enabling the Base keeper. If yes, decide the Base gas tank: about $10 = 439 calm-gas attempts, but about $75.51 median winner gas per cascade win and $8.62 per p75 400k-gas revert.
2. **Ethereum signer and tank:** load the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at the hidden prompt on the phone (no dollar cost). Decide whether to add gas above the current $10.42 (53.87 attempts at 1.17M gas). The owner `set:min-profit-bps(1)` call is optional and costs about $0.00827 at 50,000 gas.
3. **Arbitrum:** save a log-capable Arbitrum RPC name (the reader is `ARBITRUM_RPC_URL`; the doc name is `ARB_ONE_RPC`) and confirm or reject the Morpho and V4 PoolManager candidates. Approve any Arbitrum deploy only after a 7-day LiquidationCall count exists.
4. **Solana:** set `SOL_RPC`; decide whether to pick a non-Aave Solana lending venue and fund a new program (cost not measured), or keep Solana read-only and spend nothing there.
5. **Steady target:** say what "consistent" means in dollars per week and the maximum gas tank. With that number the top gap per chain can be sized; without it, Base is the first place to spend, and Ethereum the first place to fix for free.


