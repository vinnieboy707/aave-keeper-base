# Contract connections audit and open-fault guards (m308, 2026-12-23)

[← docs map](../INDEX.md)

Task m308: read every contract line by line, read every connection on chain,
guard every connection with a test, and guard every still-open audit fault with
a test that fails if the fault returns. **No transaction was sent and no deploy
was run.**

## 1. Base and chain read

- Branch `freebuff/e28858df085837b27b42784e`; base head after fetch and pull:
  base `1a87839`, rebased on remote head `6880a04`; the m308 commits on top of it (audit, guards and report; five-rule stats gate alignment; real full-suite counts; final count sync) are listed in `git log`, the m308 handoff log and `OPEN-WORK.json`.
- Chain read script: `scripts/contract-connections-read.mjs` (read-only, paced,
  pinned block, exit 1 on a failed read or unexpected selector).
- Evidence: `data/contract-connections-2026-12-23.json`.
- Chain: Ethereum mainnet, chain id 1.
- Block: **26,691,911**, hash `0x99b519bccc3d59232efb72fc152f795a29fd89252cba853cd250783201176d3b`,
  block time `2026-12-23T08:30:23.000Z`.
- Read time: **2026-12-23 00:31:31 PST** (`2026-12-23T08:31:31.950Z`). Every one
  of the 209 read entries carries its own `readAtUtc` and `readAtPt` fields with
  this value.
- RPC host: `ethereum-rpc.publicnode.com`. Fallback host `rpc.flashbots.net` was
  configured in the script but not used (all 209 read sources are
  `ethereum-rpc.publicnode.com`).
- Counts: **209 reads, 211 RPC calls** (two calls set the pinned block and check
  the chain id), **0 backoffs, 0 failed reads, 0 unexpected selectors**.
- The script is in `package.json` as `audit:connections`. `data/mainnet-deployment.json`
  records the live contract's code hash and block; `data/address-provenance.json`
  holds a chain read for all 23 addresses returned by view answers that were not
  already in the table (31,765 addresses now).

## 2. What the chain says about the live contract

| Item | Value | Source (read at 2026-12-23 00:31:31 PST) |
| --- | --- | --- |
| Live FlashLiquidator | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `eth_getCode` and `src/chains.ts` chain 1 entry |
| Code | 7,678 bytes, hash `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | `eth_getCode`, block 26,691,911 |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (cold owner, no code) | `owner()` call; owner wallet `eth_getCode` = 0 bytes |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (hot keeper, no code) | `operator()` call; operator wallet `eth_getCode` = 0 bytes |
| `paused()` | `false` | `paused()` |
| `minProfitBps()` | `10` | `minProfitBps()` |
| `pool()` / `vault()` / `router()` / `oracle()` | match the config addresses below | getters |
| `swapTargetAllowed(router)` | `true` | `swapTargetAllowed(0x68b3…Fc45)` |
| `maxLoan(WETH)` and `maxLoan(USDC)` | reverted (expected: the 7,678-byte legacy build has no getter) | selector `0x…` absent; recorded as reverted, not zero |
| `execute(Route)` selector `0x56781bb7` | absent (expected: fixed F1-F4 source only) | bytecode selector scan |
| legacy `liquidate((address,address,address,uint256,bytes,uint256))` selector `0xd8aafea4` | present | bytecode selector scan |
| Allowance to Aave Pool: WETH, USDC | `0`, `0` | `allowance(contract, Pool)` |
| Allowance to SwapRouter02: WETH, USDC | `0`, `0` | `allowance(contract, router)` |

The compiled F1–F4 source `contracts/FlashLiquidator.sol` is **not deployed**:
creation 45,367 B (solcjs and forge), runtime 20,081 bytes after the m344
health-factor pre-check, runtime hash
`0x4e2aeaa834a3a11e94d50b76a4843576f060a385a6604f10f0fe0a0ec49401ca`, ABI 60
functions. It differs from the live 7,678-byte code (`sameBytecodeAsLive: false`,
`deployedAddress: null`). Live address and code hash are pinned again in
`data/mainnet-deployment.json`.

## 3. Connection table (address, value, source, read time)

All rows read at **2026-12-23 00:31:31 PST**, block 26,691,911, from
`ethereum-rpc.publicnode.com`; the full value, role, call signature and per-read
read time for each is in `data/contract-connections-2026-12-23.json`.

| Connection | Address | Read result | Source |
| --- | --- | --- | --- |
| Cold owner | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0 code bytes (EOA); `owner()` and config agree | `eth_getCode`, `owner()` |
| Operator | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0 code bytes (EOA); `operator()` and config agree | `eth_getCode`, `operator()` |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | 2,400 bytes; 69 reserves; WETH and USDC listed; premium 5 bps | `eth_getCode`, `getReservesList()`, `FLASHLOAN_PREMIUM_TOTAL()` |
| PoolAddressesProvider | `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` | 9,846 bytes; `getPool` = Pool, `getPriceOracle` = oracle, `getPoolDataProvider` = data provider, owner `0x5300…192A` (1,808 bytes) | `eth_getCode`, getters |
| Price oracle | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | 3,405 bytes; `ADDRESSES_PROVIDER` = provider; unit `100000000`; WETH `152456422584`, USDC `99982067` | `eth_getCode`, `getAssetPrice` |
| Data provider | `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` | 7,435 bytes; WETH aToken `0x4d5F…14E8` (2,400 B), variable debt `0xeA51…0fFE`; config `[18,8100,8400,10500,1500,true,true,false,true,false]` | `eth_getCode`, `getReserveTokensAddresses`, config |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | 24,512 bytes; fee collector `0xce88…9f9F`; WETH balance `1232308559827474128019` | `eth_getCode`, `getProtocolFeesCollector()`, `balanceOf` |
| SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | 24,497 bytes; WETH9 = WETH; V3 factory `0x1F98…F984`; V2 factory `0x5C69…aA6f` | `eth_getCode`, getters |
| Uniswap V3 factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | 24,535 bytes; fee 500 spacing 10; WETH/USDC 500 pool `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | `eth_getCode`, `feeAmountTickSpacing(500)`, `getPool` |
| WETH | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 3,124 bytes; symbol WETH; decimals 18 | `eth_getCode`, `symbol()`, `decimals()` |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | 2,186 bytes; symbol USDC; decimals 6 | `eth_getCode`, `symbol()`, `decimals()` |
| DAI | `0x6B175474E89094C44Da98b954EedeAC495271d0F` | 7,904 bytes; symbol DAI; decimals 18 | `eth_getCode`, `symbol()`, `decimals()` |

## 4. Provider connections (18 ids, 17 enabled on chain 1)

All read at **2026-12-23 00:31:31 PST**, block 26,691,911. Id 9 (Equalizer) is
disabled and wired to no address.

| Id | Family | Address | Code bytes | Extra read / result |
| ---: | --- | --- | ---: | --- |
| 1 | Aave V3 `flashLoanSimple` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | 2,400 | Pool (above) |
| 2 | Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | 24,512 | Vault (above) |
| 3 | Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | 15,623 | `owner()` `0xcBa28b38103307Ec8dA98377ffF9816C164f9AFa` (171 B code) |
| 4 | Uniswap V3 pool | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` | 22,142 | token0 USDC, token1 WETH, fee 500, liquidity `1408980554972705260` |
| 5 | Compound V3 Comet | `0xA17581A9E3356d9A858b789D68B4d866e593aE94` | 1,878 | base token WETH; `flashFee` selector `0xd9d98ce4` absent (expected) |
| 6 | Euler V2 EVault | `0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2` | 366 | asset WETH; total assets `478274955657846976746`; `hook()` reverted (expected) |
| 7 | Spark pool | `0xC13e21B648A5Ee794902342038FF3aDAB66BE987` | 2,400 | provider `0x02C3…93eE` (9,846 B); WETH reserve present |
| 8 | Uniswap V2 pair | `0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc` | 11,293 | token0 USDC, token1 WETH; reserves positive; factory `0x5C69…aA6f` |
| 9 | Equalizer | disabled (`null`) | — | no mainnet address in the repo; nothing probed |
| 10 | dYdX Solo Margin | `0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e` | 16,851 | 4 markets; market 0 WETH; closing `true` |
| 11 | Maker DssFlash | `0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA` | 6,740 | `maxFlashLoan(DAI)` `500000000000000000000000000`; vat `0x35D1…492B` (13,493 B) |
| 12 | Aave V3 batch `flashLoan` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | 2,400 | Pool (above) |
| 13 | Balancer V3 Vault | `0xbA1333333333a1BA1108E8412f11850A5C319bA9` | 24,538 | fee controller `0x212F884252792ebaaA811FB0678444b21c7C2879` (11,611 B) |
| 14 | Uniswap V4 PoolManager | `0x000000000004444c5dc75cB358380D2e3dE08A90` | 24,009 | `owner()` `0x1a9C8182C09F50C8318d769245beA52c32BE35BC` (6,856 B) |
| 15 | PancakeSwap V2 pair | `0x2E8135bE71230c6B1B4045696d41C09Db0414226` | 11,296 | token0 USDC, token1 WETH; reserves positive |
| 16 | PancakeSwap V3 pool | `0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36` | 22,962 | token0 USDC, token1 WETH, fee 500; factory `0x0BFb…1865` (5,151 B) |
| 17 | DODO pool | `0x3058EF90929cb8180174D74C507176ccA6835D73` | 45 | base DAI, quote USDT (`0xdAC1…1ec7`) |
| 18 | Fluid (Instadapp) | `0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882` | 2,179 | `InstaFeeBPS()` 5; route 9 fee 5 |

## 5. External calls in `contracts/FlashLiquidator.sol`

Every call target has a selector read in the evidence. Selector presence was
checked on chain for non-proxy targets; proxy families (Aave Pool, Spark, Euler,
DODO, Fluid) are verified by getters and by the mainnet fork conformance tests.
The selector tests recompute each selector from its signature and pin the known
4-byte value, and pin the exact call text in the source.

| Call | Target | Selector | Where (source line) |
| --- | --- | --- | --- |
| `liquidationCall(address,address,address,uint256,bool)` | Aave Pool | `0x00a718a9` | `_liquidateAndMeasure`, line 1340 |
| `flashLoanSimple(address,address,uint256,bytes,uint16)` | Aave Pool (id 1) | `0x42b0b77c` | `_borrow`, line 934 |
| `flashLoan(address,address[],uint256[],uint256[],address,bytes,uint16)` | Aave Pool (id 12) | `0xab9c4b5d` | `_borrow`, line 941 |
| `flashLoan(address,address[],uint256[],bytes)` | Balancer V2 Vault | `0x5c38449e` | `_borrow`, line 974 |
| `flashLoan((address,uint256),(address,uint256),address,bytes)` | Fluid aggregator | — | `_borrow`, line 968 |
| `flashLoan(address,uint256,bytes)` | Morpho | `0xe0232b42` | `_borrow`, line 976 |
| `flashLoan(uint256,bytes)` | Euler EVault | — | `_borrow`, line 982 |
| `flashLoan(address,address,uint256,bytes)` | Compound Comet | — | `_borrow`, line 985 |
| `flashLoan(address,address,uint256,bytes)` | Spark | — | `_borrow`, line 993 |
| `flashLoan(address,address,uint256,bytes)` | DssFlash | `0x5cffe9de` | `_borrow`, line 1000 |
| `flashLoan(uint256,uint256,address,bytes)` | DODO | — | `_borrow` |
| `flash(address,uint256,uint256,bytes)` | Uniswap V3 / Pancake V3 pool | `0x490e6cbc` | V3 flash callback path |
| `swap(uint256,uint256,address,bytes)` | Uniswap V2 / Pancake V2 pair | `0x022c0d9f` | V2 swap callback |
| `operate(...)` | dYdX Solo Margin | `0xa67a6a45` | `_soloAction`, line 1441 |
| `unlock(bytes)` | Uniswap V4 PoolManager / Balancer V3 Vault | `0x48c89491` | V4/V3 lock callbacks |
| `swap(PoolKey,SwapParams,bytes)` | Uniswap V4 PoolManager | `0xf3cd914c` | V4 swap callback |
| `exactInput((bytes,address,uint256,uint256))` | SwapRouter02 | `0xb858183f` | packed path, line 1359 |
| `multicall(uint256,bytes[])` | SwapRouter02 | `0x5ae401dc` | packed path, line 1369; leg path line 1408+ |
| `settle(address,uint256)` | Balancer V3 Vault | — | line 1078 |
| `getAssetPrice(address)` | Aave oracle | — | `_floor`, line 716 |
| `getReserveData(address)` / `balanceOf` / `decimals` | Pool, Spark, aToken, ERC20 | — | `_checkProviderSize`, line 2014+ |
| `emitRouteExecuted` / `emitLiquidated` | `address(this)` only | — | self-call event sinks, guarded by `msg.sender == address(this)` |

`contracts/UniversalExecutor.sol` is retired and not in any deploy path, but is
still compiled and tested. Its 22 forge lint warnings were fixed in place without
suppression: added `ActiveProviderChanged`, zero checks in its constructor and
`setOperator`, moved events before external calls, made `chooseLender`,
`_runLegs`/`_runLegFrom` and `_validate`/`_validateLegs` recursive, replaced
`block.timestamp` with a `_now()` helper, checked the ERC-3156 `flashLoan` bool
and the `multicall` result length, and emitted on clear. Behaviour is unchanged
and its forge suites pass.

## 6. Approvals and the F1-F4 fixed source

- Aave liquidation (`_liquidateAndMeasure`, lines 1337-1344): approve the debt
  asset to the Pool for `debtToCover`, call `liquidationCall`, then revoke to 0.
- Packed V3 path (lines 1357-1370): approve collateral to the router for
  `amountIn`, call `multicall(deadline, [exactInput])`, revoke to 0.
- Route legs (lines 1408-1421): approve `leg.tokenIn` to the router for
  `amountIn`, run the swap, revoke to 0.
- Settlement (`_settleRoutePlan` and `_settleLiquidationPlan`, lines 1277-1278
  and 1317-1318): pullers get `_approve(asset, provider, owed)`; all other
  families get `_transfer(asset, provider, owed)`. Pullers are ids 1, 3, 5, 7, 9,
  10, 11, 12 (Aave, Morpho, Compound, Spark, Equalizer, Solo, DssFlash, Aave
  batch). Euler id 6 and the other transfer families are not pullers.
- F1: the entry functions revoke the puller allowance against `provider`, not the
  cleared `_activeProvider` slot (lines 1654 and 1689).
- F2: `liquidate` refuses `debtToCover == 0` with `BadRoute` (line 1600).
- F3: `_floor` returns the bps floor without reading the oracle when
  `minProfitUsd == 0` (line 713).
- F4: the Solo path deposits and approves `amount + 2` wei (line 1441) and closes
  with fee 2 (line 1092).
- Live allowances to Pool and router read 0 for WETH and USDC (section 2).

## 7. New tests and red/green proofs

`tests/contract-connections.test.ts` (23 tests, one per connection or family):
chain id, pinning/read-time/no-failure, live contract and code hash, Aave Pool
and provider, oracle and data provider, Balancer V2 Vault, SwapRouter02 and V3
pool, tokens, all 18 provider ids, Morpho/V4/Balancer V3, the other nine
families, zero live allowances, selector/signature pins, approval wiring,
provider id and puller tables, F1-F4 source pins and bytecode gap.

`tests/audit-open-faults.test.ts` (16 tests): the five open rows of
`UNGUARDED-FAULTS-2026-12-22.md`, the two closed rows, the global missing-audit-
path guard, and one guard per open row of `AUDIT-RESOLUTION.md` (M-1, M-2, M-3,
L-3, I-1, I-2, I-3, I-4, P-A, P-D, F2, F3, F4, F5, F6, F7, V2-GAP), plus the
audit-doc coverage row test.

Red then green proof: each guard was broken on purpose, the focused test ran and
failed, the file was restored from a saved copy, the sha256 was checked equal,
and the same command ran and passed. Logs are in `/tmp/m308-red-*.log` and
`/tmp/m308-green-*.log` (not tracked).

| Guard | Break applied (file) | Red command / exit | Red first assertion | Green exit | sha256 equal |
| --- | --- | --- | --- | --- | --- |
| 1 | chain id | config chainId 1 -> 8453 (`config/chains/ethereum.json`) | `node --import tsx --test --test-name-pattern='contract connection: chain id is 1' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | config/chains/ethereum.json chain id must be 1 | 0 (1 passed) | yes |
| 2 | reads pinned | evidence failedReads [] -> ["broken"] (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: every read is pinned' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | the evidence lists failed reads | 0 (1 passed) | yes |
| 3 | live address owner | config owner -> operator 0x7e0E7700... (`config/chains/ethereum.json`) | `node --import tsx --test --test-name-pattern='contract connection: live FlashLiquidator address' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | config constructor owner must be the cold owner | 0 (1 passed) | yes |
| 4 | Aave pool | evidence pool-premium 5 -> 9 (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: Aave V3 Pool and PoolAddressesProvider' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Pool.FLASHLOAN_PREMIUM_TOTAL() must be 5 bps | 0 (1 passed) | yes |
| 5 | oracle price | evidence oracle-weth-price -> 0 (failed read as zero) (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: Aave oracle and data provider' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | WETH oracle price out of sane range: 0 | 0 (1 passed) | yes |
| 6 | Balancer V2 Vault | evidence vault-weth-balance -> 0 (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: Balancer V2 Vault' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Vault must hold WETH for flash loans | 0 (1 passed) | yes |
| 7 | router WETH9 | evidence router-weth9 WETH -> USDC (wrong address) (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: SwapRouter02, Uniswap V3 factory' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | SwapRouter02.WETH9() must be WETH | 0 (1 passed) | yes |
| 8 | token decimals | evidence usdc-decimals 6 -> 18 (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: tokens WETH, USDC and DAI' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Expected values to be strictly equal: | 0 (1 passed) | yes |
| 9 | providers 18 | config providers: drop id 18 (`config/chains/ethereum.json`) | `node --import tsx --test --test-name-pattern='contract connection: all 18 provider ids' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | config providers must be the 17 enabled ids (9 disabled) | 0 (1 passed) | yes |
| 10 | Morpho/V4 owner | evidence morpho-owner -> zero address (wrong address) (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: Morpho, Uniswap V4 PoolManager' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Morpho owner changed | 0 (1 passed) | yes |
| 11 | DssFlash max loan | evidence dss-max-flash-dai -> 0 (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: Compound, Euler, Spark' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | DssFlash maxFlashLoan(DAI) must be positive | 0 (1 passed) | yes |
| 12 | live allowance zero | evidence allowance-live-pool-weth 0 -> 1 (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='contract connection: live contract holds no allowance' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | allowance-live-pool-weth must be zero: a leftover live approval would be an open risk | 0 (1 passed) | yes |
| 13 | call signature | source: Euler flashLoan(amount,data) -> flashLoan(amount,data,0) (wrong signature) (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='contract connection: every external call selector' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Euler flashLoan use: contract source must contain the exact call: IEulerVaultRoute(providerAddress).flashLoan(amount, data); | 0 (1 passed) | yes |
| 14 | missing approval/revoke | source: delete Pool debt allowance revoke (missing revoke) (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='contract connection: approvals are set before calls' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | Aave liquidation approval pair: end marker not found: _approve(debtAsset, address(pool), 0); | 0 (1 passed) | yes |
| 15 | puller set | source: add PROVIDER_EULER to _pulls (wrong puller wiring) (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='contract connection: provider ids and puller set' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | puller set changed: Comet, Equalizer, DssFlash, Aave, Aave batch, Morpho, Solo and Spark pull; Euler and the transfer families do not | 0 (1 passed) | yes |
| 16 | F1-F4 pin | source: F1 revoke provider -> _activeProvider (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='contract connection: F1-F4 fixes are in the source' tests/contract-connections.test.ts` / 1 (1 failed, 0 passed) | F1: liquidateRoute must revoke against the provider | 0 (1 passed) | yes |
| 17 | supabase gap | append: `docs/audit/edge-function-drift-2026-12-19.md` (`docs/supabase-gap-2026-12-20.md`) | `node --import tsx --test --test-name-pattern='audit open fault: supabase gap names' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | supabase gap must not name a local audit path that does not exist in this tree | 0 (1 passed) | yes |
| 18 | missing audit path | append: See `docs/audit/does-not-exist-m308.md`. (`docs/RUNBOOK.md`) | `node --import tsx --test --test-name-pattern='audit open fault: every docs/audit path' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | instruction docs name missing audit files: docs/RUNBOOK.md: docs/audit/does-not-exist-m308.md | 0 (1 passed) | yes |
| 19 | mainnet record hash | mainnet-deployment codeHash last nibble 7 -> 8 (`data/mainnet-deployment.json`) | `node --import tsx --test --test-name-pattern='audit open fault: check:stats carries a live mainnet' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | mainnet record code hash must equal the chain read | 0 (1 passed) | yes |
| 20 | m254 superseded | m254: remove Superseded banner (`docs/audit/m254-check-stats-gate-2026-12-22.md`) | `node --import tsx --test --test-name-pattern='audit open fault: the m254 check:stats record' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | m254 must open with the superseded banner | 0 (1 passed) | yes |
| 21 | S11 note | S11 note: remove "not a second-method proof" (`docs/research/maker-sky-liquidations-2026-12-19.md`) | `node --import tsx --test --test-name-pattern='audit open fault: maker-sky S11 read' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | the note must say the times are not a second-method proof | 0 (1 passed) | yes |
| 22 | constructor labels | plan: constructor label owner_ -> owner (`docs/UNIVERSAL-DEPLOY-PLAN.md`) | `node --import tsx --test --test-name-pattern='audit open fault: deploy plan constructor labels' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | plan constructor labels must equal the ABI constructor input names | 0 (1 passed) | yes |
| 23 | closed rows | UNGUARDED: m298 CLOSED -> OPEN (`docs/audit/UNGUARDED-FAULTS-2026-12-22.md`) | `node --import tsx --test --test-name-pattern='audit open fault: closed rows in UNGUARDED' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | m298 row must stay marked closed | 0 (1 passed) | yes |
| 24 | M-1/M-3 floor | min-profit-bps: target 1 -> 0 bps (`src/min-profit-bps.ts`) | `node --import tsx --test --test-name-pattern='audit open item M-1 and M-3' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | owner target must stay 1 bps, not 0 | 0 (1 passed) | yes |
| 25 | M-2 cap check | source: delete liquidate CapUnset check (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item M-2: on-chain' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | all three entry points must refuse an unset cap | 0 (1 passed) | yes |
| 26 | L-3 shortfall alert | payout: drop debtCovered from SHORTFALL_CHECKS (`src/payout.ts`) | `node --import tsx --test --test-name-pattern='audit open item L-3: a settlement' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | shortfall checks must stay classified as alerts | 0 (1 passed) | yes |
| 27 | I-1 vault immutable | source: vault immutable -> mutable (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item I-1: the vault' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | vault must be immutable | 0 (1 passed) | yes |
| 28 | I-2 rescue paused | source: rescueToken now pause-gated (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item I-2: rescue' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | rescueToken must stay usable while paused (owner-only, deliberate) | 0 (1 passed) | yes |
| 29 | I-3 zero floor refusal | keeper: remove zero-floor refusal text (`src/keeper.ts`) | `node --import tsx --test --test-name-pattern='audit open item I-3: the floor' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | the keeper must refuse to run live on a zero floor | 0 (1 passed) | yes |
| 30 | I-4 deadline | prepared: deadline 120 -> 600 s (`src/prepared.ts`) | `node --import tsx --test --test-name-pattern='audit open item I-4: the swap' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | deadline constant must stay 120 seconds | 0 (1 passed) | yes |
| 31 | P-A forge suite | test-contract.sh: delete adversarial forge run (`scripts/test-contract.sh`) | `node --import tsx --test --test-name-pattern='audit open item P-A: both forge' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | adversarial forge suite must run | 0 (1 passed) | yes |
| 32 | P-D daily cap | caps: disable maxDailyRepayUsd check (`src/caps.ts`) | `node --import tsx --test --test-name-pattern='audit open item P-D: the per-day' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | daily repayment cap check must exist | 0 (1 passed) | yes |
| 33 | F2 maxLoan absent live | evidence live-max-loan-weth reverted true -> false (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='audit open item F2: maxLoan' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | live legacy build has no maxLoan getter | 0 (1 passed) | yes |
| 34 | F3 provider size | source: Aave/Spark size balance aToken -> pool (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item F3: provider size' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | Aave size must use the aToken balance, not the Pool balance | 0 (1 passed) | yes |
| 35 | F4 Euler callback gate | source: Euler callback drops msg.sender gate (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item F4: Euler' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | Euler callback must be provider-gated | 0 (1 passed) | yes |
| 36 | F5/F6 floor max | source: floor max -> min (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item F5 and F6' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | the USD floor must only raise the required profit | 0 (1 passed) | yes |
| 37 | F7 V2 defaults | source: V2 defaults 25/30 -> 30/25 (`contracts/FlashLiquidator.sol`) | `node --import tsx --test --test-name-pattern='audit open item F7: the V2 fee' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | defaults must be 30 bps (Uniswap V2) and 25 bps (Pancake V2) | 0 (1 passed) | yes |
| 38 | V2-GAP live differs | evidence fixedVersion.sameBytecodeAsLive false -> true (`data/contract-connections-2026-12-23.json`) | `node --import tsx --test --test-name-pattern='audit open item V2-GAP: the live' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | live bytecode must not equal the fixed source | 0 (1 passed) | yes |
| 39 | audit docs coverage | report: drop CLOSURE-2026-12-21.md status row name (`docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`) | `node --import tsx --test --test-name-pattern='audit docs: every audit record has a status' tests/audit-open-faults.test.ts` / 1 (1 failed, 0 passed) | the m308 report has no status row for: CLOSURE-2026-12-21.md | 0 (1 passed) | yes |

## 8. Full suite results

Command outputs are the real runs; logs are in `/tmp/m308-*.log`.

| Check | Command | Exit | Result |
| --- | --- | ---: | --- |
| forge build | `forge build` | 0 | Compiler run successful: Solidity 0.8.26, 18 files compiled, zero warnings (`/tmp/m308-forge-build5.log`) |
| forge test (product) | `forge test` | 0 | 17 suites: **115 passed, 0 failed, 34 skipped (149 total)** (`/tmp/m308-forge-test5.log`) |
| forge test (audit) | `FOUNDRY_TEST=tests-audit forge test` | 0 | 18 suites: **133 passed, 0 failed, 34 skipped (167 total)** (`/tmp/m308-forge-audit5.log`) |
| Mainnet lender fork | `FORK_RPC_URL=https://ethereum-rpc.publicnode.com forge test --match-contract LenderConformanceMainnetForkTest` | 0 | **19 passed, 0 failed, 0 skipped** in 9.58 s; real mainnet loans per lender (`/tmp/m308-fork-lenders.log`) |
| Mainnet fork rehearsal | `MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run fork:mainnet` | 0 | `rehearsal PASSED` at fork block 26,692,048: live 7,678-byte contract reads owner/operator/paused/minProfitBps 10 as recorded; 97 watchlist accounts read, 0 below 1.00, 0 FAILED; real liquidation net 6.903966992974337005 WETH ($10,525.54); all three send-gate refusals held. One historical `eth_getLogs` read of `PathAllowedChanged` is recorded **FAILED** (archive 403 from the public RPC); the path reads below it decided. (`/tmp/m308-fork-mainnet.log`) |
| Lint | `npm run lint` | 0 | `lint:eslint` (0 warnings), `typecheck` (all three tsconfigs), `check:config`, `check:strict`, `check:docs` (107 documents) |
| Stats gate | `npm run check:stats` | 0 | **5 rules, 0 failed**: 12 figures; unit 2485==2485 declared, 216==216 files; brain 127==127, relay 15==15, contracts 181==181, audit 18==18; 2 address records; provenance 31,765 addresses in 142 files; criticality declares 2485 tests, 216 files |
| npm test | `npm test` | 0 | **2485 tests, 307 suites, 2485 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo**, duration 145.2 s (`/tmp/m308-npm-test.log`, code and tests identical to the final tree; after the doc-only `6880a04` rebase the docs, spec and stats checks passed again) |
| npm run verify | `npm run verify` | 0 | Full chain exit 0: lint PASS; typecheck PASS; `npm test` inside verify **2485 tests, 307 suites, 2485 pass, 0 fail, 0 skipped**; forge product **115 passed, 0 failed, 34 skipped (149 total, 17 suites)**; forge audit **133 passed, 0 failed, 34 skipped (167 total, 18 suites)**; `stats OK: 5 rules, 0 failed`; docs 107, spec, criticality 620 entries, layout, strict (274 src+scripts, 218 test files), chains 3 chains all pass (`/tmp/m308-verify.log`) |

Mainnet fork: `FORK_RPC_URL=https://ethereum-rpc.publicnode.com` for the forge
fork suites and `MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run test:fork`
for the keeper fork test. A failed read is reported as FAILED in this report; it
is never written as zero.

## 9. Audit doc coverage

Every file in `docs/audit/` and the seven top-level audit docs in `docs/` was
scanned on 2026-12-23 for `Open`, `NOT FIXED`, `Unfixed` and `Accepted` rows.
The only live carriers of open items are `docs/audit/UNGUARDED-FAULTS-2026-12-22.md`
section 3 (5 rows, now fixed/guarded) and `docs/AUDIT-RESOLUTION.md` (16 open
rows, each guarded in `tests/audit-open-faults.test.ts`). The test
`audit docs: every audit record has a status row in the m308 report` fails if a
new audit doc is added without a row in this table.

| Audit doc | Status under m308 |
| --- | --- |
| `docs/audit/aave-history-scan-2026-12-23.md` | Full-history Borrow-log scan record: 209 chunks, 100% coverage, 955,442 Borrow logs, 91,750 borrowers, 8 second-host retries, 0 failed chunks; red/green guards for failed-zero and resume skip/repeat; scanned for open rows (none); no code change needed |
| `docs/audit/below-1-health-sweep-2026-12-25.md` | Below-1.00 health sweep record: 367 health chunks over 91,750 borrowers at pinned block 26706312, 1,206 accounts strictly below 1.00 with debt (1,138 never liquidated, 68 liquidated before), 209 LiquidationCall chunks, 0 failed chunks; red/green guards for failed-zero and resume skip/repeat; scanned for open rows (none); no code change needed |
| `docs/audit/CLOSURE-2026-12-21.md` | Closure record; open items tracked in AUDIT-RESOLUTION and guarded here |
| `docs/audit/CODEBASE-INVENTORY-2026-12-21.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` | 5 open rows fixed/guarded in this task; 2 closed rows stay guarded (section 3 test) |
| `docs/audit/clean-clone-verify-2026-12-21.md` | Clean-clone check record; no open row; verify re-run in this task |
| `docs/audit/cloud-brain-guards-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/cloud-brain-guards-recheck-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/cloudflare-10-products-plan-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/cloudflare-build-first-3-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/contract-audit-2026-12-20.md` | M-1..M-3, L-3, I-1..I-4 guarded in tests/audit-open-faults.test.ts |
| `docs/audit/contract-faults-2026-12-21.md` | F1-F4 fixed-source pins; open F2/F3/F4/F7/V2-GAP guards; new deploy not run |
| `docs/audit/contract-verify-plan-2026-12-20.md` | Forge and fork checks run in this task; counts in section 8 |
| `docs/audit/crossing-eta-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/discovery-aave-base-arbitrum-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/discovery-aave-full-mainnet-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/discovery-aave-mainnet-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/floor-and-fee-fixes-2026-12-21.md` | Fee and floor fixes pinned by F5/F6/F7 guards and forge suites |
| `docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md` | Numbers pinned by F7 fee guard and selector/source tests |
| `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/lender-expansion-audit-2026-12-21.md` | 18-id provider table and per-family connection guards; 17 enabled, id 9 disabled |
| `docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m165-deploy-check-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m167-maker-sky-research-verify-2026-12-19.md` | S11 read-time note added and guarded |
| `docs/audit/m168-m161-m164-claim-audit-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m171-cloud-brain-secret-leak-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m172-agents-md-number-drift-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m174-watch-mainnet-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m176-swap-fee-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m181-guard-commit-claims-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m183-clean-clone-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m187-unproven-claims-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m188-nearest-net-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m191-m186-fix-and-m181-settlement-2026-12-19.md` | History; its missing fixture path is excluded from the global missing-path guard |
| `docs/audit/m192-claims-for-chenzo-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m195-deeper-pool-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m198-phone-finish-claims-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m200-baseline-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m203-readiness-gate-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m205-keeper-alive-audit-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m206-phone-finish-dry-run-proof-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m208-saved-finish-keys-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m209-persistent-keys-verify-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m220-finish-script-key-safety-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m222-preflight-quote-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m223-route-scan-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m224-hidden-prompt-proof-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m226-fee-ledger-write-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m227-base-weth-usdc-double-read-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m228-disk-cleanup-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m229-open-queue-actions-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m230-cross-check-m226-m228-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m231-base-weth-usdc-roundtrip-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m232-queue-floor-text-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m233-attempt-ledger-wiring-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m234-base-cbbtc-usdc-roundtrip-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m235-queue-floor-completion-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m236-check-spec-fix-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m237-m223-m234-reconcile-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m238-live-keeper-diag-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m240-proactive-rpc-failover-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/m254-check-stats-gate-2026-12-22.md` | Superseded banner added (5 rules incl. criticality, provenance, 31,765 addresses, true unit count 2,485 in 216 files); guarded |
| `docs/audit/m258-check-stats-audit-2026-12-22.md` | Mainnet code-hash record added; address rule checks Base pin and chain-1 flashLiquidator pin |
| `docs/audit/m265-address-list-2026-12-22.md` | Provenance extended to 31,765 addresses (23 new chain-read entries) |
| `docs/audit/m308-decision-rows-q28-q29-q30-2026-12-23.md` | Dated record of the three closed queue decision rows; scanned for open rows (none); no code change needed |
| `docs/audit/m309-table-writer-comments-2026-12-23.md` | Dated record of the live Supabase table-writer comments and six closed queue rows; scanned for open rows (none); no code change needed |
| `docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md` | Failed-attempt audit for the cbBTC/WETH 1% zero-liquidity pool: pool entry kept and marked blocked with reason and PT read time; live guard added in src/pool-liquidity.ts, src/arbitrage.ts, src/chain-paths.ts and src/flash.ts; red/green proofs in docs/TEST-RED-PROOFS.md |
| `docs/audit/mainnet-readiness-2026-12-21.md` | Live mainnet connections re-read at block 26,691,911 and matched; no deploy |
| `docs/audit/open-queue-2026-12-23.md` | Dated record of the live open-queue re-classification, the two closed heartbeat rows and completed_stages 1541-1542; scanned for open rows (none); no code change needed |
| `docs/audit/open-queue-chenzo-lines-2026-12-23.md` | Dated record of the live 26-row open queue read, the 0 rows closed with proof, 7 exact single-line Chenzo commands, 8 BLOCKED rows and live state proof; no code change needed |
| `docs/audit/process-order-2026-12-23.md` | m336 whole-repo process order audit: real run order found for the deploy path, 40 readiness checks and 100/100 ladder, npm scripts and CI, keeper startup, SQL files, module imports and all four chains end to end; three readiness failure branches fixed to keep the 40 row names; new `check:process-order` guard proven red then green; OPEN items for Chenzo listed; no contract, key, money-path or deploy-gate edit |
| `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` | m325 reference and route audit: 312 runtime source files and 237 test files listed, all relative imports resolve, stale `instruments/next-env.d.ts` deleted, stale Arbitrum config and ERROR-LADDERS citations corrected, relay `GET /errors` registered in `relayFetch`, 7-test guard proven red then green, per-chain status (Ethereum PASSED; Base, Arbitrum, Solana FAILED with reasons); no open row in AUDIT-RESOLUTION |
| `docs/audit/m334-api-routes-2026-12-24.md` | m334 API route layer for the three live-tested working keys: one shared `src/api-routes.ts` registry and scrub, READY/OFF/FAILED with PT read time, CoinDesk Data API endpoint per canon, CoinMarketCap and CryptoCompare into price math, OpenRouter first in the model fallback; red then green check and no key value printed; scanned for open rows (none) |
| `docs/audit/m335-integrated-money-capabilities-2026-12-24.md` | m335 read-only integrated money capabilities: liquidation target scoring from m330 section 12, oracle stale and deviation flags with sourced directory heartbeats, working price feed gate, replay and arbitrage routing, alerting with a 300 s repeat gate, read-only `npm run money:capabilities` CLI, eight OPEN items with exact step and cost, seven red then green proofs; scanned for open rows (none) |
| `docs/audit/m339-strict-standard-2026-12-24.md` | m339 strict standard end to end: env canon at boot with 9 required names and unknown-name read check, known-error ledger of 294 rows with orphan and uncovered-fault checks, profit tracking row and failed-attempt audit rule, read-only report command, one `verify:strict` command, eight red then green proofs; scanned for open rows (none) |
| `docs/audit/m327-model-fallback-2026-12-24.md` | m327 free model fallback router: one `src/model-fallback.ts` client over OpenAI-compatible endpoints in fixed order OpenRouter -> Groq -> Gemini -> Cloudflare -> keyless Pollinations, exact env names, OFF on missing key, 429/5xx backoff once with no retry loop, loud failure logs with provider, model, status and PT time, Pollinations KEYLESS and small-text-only, status table, offline check, three red then green proofs and real status; scanned for open rows (none) |
| `docs/audit/m341-chenzo-yes-2026-12-24.md` | m341 Chenzo yes on the three m330 decisions: prepared unbroadcast chain 1 owner tx `setPathAllowed` for the weETH/WETH 0.05% pool (path bytes, hash, calldata, no send), depth-capped slice sizing policy (WETH 4000, weETH 2000, default 1000000 units), same-block bundle required above $1,000 net with fail-closed refusal when off or unarmed, rules kept (no profit floor, highest bonus, confirm and DRY_RUN, no key printed), three red then green proofs; scanned for open rows (none) |
| `docs/audit/m342-banking-frontend-2026-12-24.md` | m342 banking-style read-only dashboard: read-only `/api/overview` from local records with fail-closed errors, four-view banking UI with Activity search/filters/detail sheet, theme, mobile bottom bar, account sheet, error banner; browser end-to-end checks on real data and a scratch fixture; fixed same-origin login CSRF by changing `Referrer-Policy` to `same-origin` and adding optional `DASH_PUBLIC_ORIGIN`; 14 new tests; scanned for open rows (none) |
| `docs/audit/m350-base-deploy-2026-12-24.md` | m350 Base deploy attempt: NOT SENT (no transaction, no contract, no cost paid); fresh Base balance, gas price, gas estimate and dollar cost with PT read time and source; builds and dry run guard 2 refusal; blocked by the m337 Ethereum-first order, missing deploy-gate stage proof/Supabase secret and missing deployer key; deploy script DRY_RUN and fresh balance guard with red then green proofs; scanned for open rows (none) |
| `docs/audit/m351-phone-base-deploy-line-2026-12-24.md` | m351 phone one-line Base deploy: `deploy/termux/deploy-base.sh` wrapper with `--confirm`, stage row refresh and `DEPLOY_MAX_USD=1.00`, `scripts/deploy-stage.ts` read-only stage row proof, `scripts/deploy.ts` USD cost and address output, phone path guard proven red then green; NOT SENT, nothing run on the phone, no key printed; scanned for open rows (none) |
| `docs/audit/m352-contract-completeness-2026-12-24.md` | m352 contract completeness across Ethereum, Base, Arbitrum, Solana and the universal deployer: atomic batch, Aave retry, owner treasury and WETH Coinbase bribe added to source with red-then-green tests; Arbitrum and Solana prepare-only config, interfaces and proof tests; no deploy, no send, no key printed; deploy and venue address items stay OPEN for Chenzo |
| `docs/audit/m355-test-doubles-2026-12-24.md` | m355 test doubles, reviewed degradations and fatal handlers: resolved 37 counted test doubles to 0 with typed real-client seam `tests/helpers/chain-double.ts`; resolved reviewed degradations 282 to 97 (185 removed, 97 kept with written reasons); tightened strict-check marker counting, stray/duplicate marker rejection and `error:` field matching, and fatal listener/audit/exit checks; real child-process fatal handler proofs; red then green guard proofs; scanned for open rows (none) |
| `docs/audit/phone-steps-audit-2026-12-19.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/price-shock-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/refusal-guards-2026-12-21.md` | Faults fixed in refusal-guards-fixes-2026-12-21; existing refusal tests guard them; no open row |
| `docs/audit/refusal-guards-fixes-2026-12-21.md` | Fixes and guards recorded; no open row in AUDIT-RESOLUTION |
| `docs/audit/targets-below-1-2026-12-20.md` | Dated record; scanned for open rows (none); no code change needed |
| `docs/audit/universal-deploy-plan-vs-source-2026-12-21.md` | Constructor labels corrected to ABI names and guarded; plan matches source |
| `docs/audit/untested-diff-2026-12-21.md` | P-A guarded: test:contract and verify run both forge suites; untested diffs reviewed against new tests |
| `docs/AUDIT-2026-12-06.md` | Early audit record; findings closed by the canonical audit/resolution pages |
| `docs/AUDIT-CANONICAL-537f581.md` | M-1..M-3, L-3, I-1..I-4 open rows guarded in tests/audit-open-faults.test.ts |
| `docs/AUDIT-CLAIMS.md` | 78 findings; AUDIT-RESOLUTION records none open; no guard change |
| `docs/AUDIT-FIVE-PROPERTIES.md` | P-A, P-D, F2..F7, V2-GAP guarded; F5/F6 stay accepted; forge suites now run |
| `docs/AUDIT-RESOLUTION.md` | Each of 16 open rows has a guard test; statuses are pinned and unchanged |
| `docs/PROFIT-AUDIT-REAL.md` | Record only; scanned for open rows (none) |
| `docs/PROVIDER-AUDIT.md` | Provider families pinned by puller table and connection guards; F4 guard keeps Euler transfer-only |

## 10. Still open and deploy

Still open after this task (all owner decisions or deploy actions, none a
missing test):

- M-1/M-3: owner floor decision. Live floor is 10 bps; the owner target is
  1 bps. The tests pin both; no owner call is sent here.
- L-3: owner must choose the backstop after the first shortfall (alert-only or
  halt).
- I-1, I-2, I-3, I-4: owner info items; code and docs state is pinned.
- P-D: the per-day cap is enforced in `src/caps.ts` only; owner must add a day
  view or accept the keeper-only cap.
- F2, F3, F4, F7, V2-GAP, P-A deploy record: the F1-F4 source is fixed, compiled
  and tested (and forge suites now run under `test:contract`/`verify`), but it is
  **not deployed**. P-A stays open on the resolution page until this forge run is
  recorded there by the owner.
- Deploy is **not** run in this turn.

Deploy prerequisites that are not in the repo: a funded deployer key saved as
`DEPLOY_KEY` in `~/.config/aave-keeper/secrets.env`, and a fresh completed_stages
row in `state/deploy-gate-stage.json`. After the deploy, the owner setup calls
in `docs/UNIVERSAL-DEPLOY-PLAN.md` Step 1 (`configureUniversal`,
`setMaxGasPrice(50000000000)`, `setMaxLoan`, `setSwapTarget`, `setAllowedPool`,
`setPathAllowed`, `setOperator`) are sent by the cold owner.

PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && npm ci && set -a && . "$HOME/.config/aave-keeper/secrets.env" && set +a && npm run compile:contract && CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOYER_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f npm run deploy:contract -- --confirm
```

- `docs/audit/m326-findings.md` — m326 findings and applied changes; status: applied (gate added)

- `docs/audit/m353-complete-audit-2026-12-24.md` — m353 completion check and whole-codebase completeness audit; status: applied (check:complete added, gaps closed, remaining items Chenzo-gated)

- `docs/audit/m355-contract-deep-audit-2026-12-25.md` — m355 deep contract audit of repo source and live deployments; status: applied as records and proposals only (no contract change; findings C1-C13 and U1-U6 need Chenzo approval and a new deploy)

- `docs/audit/signal-to-money-components-2026-12-26.md` — m367 read-only signal-to-money component audit; status: record only (no contract change, no send; open components stay gated on Chenzo or live facts)

- `docs/audit/fleet-audit-2026-12-30-first-live-liquidation.md` — fleet read-only audit of what blocks the first paying live liquidation; status: record only (no contract change, no send; gaps stay gated on Chenzo or live facts)
