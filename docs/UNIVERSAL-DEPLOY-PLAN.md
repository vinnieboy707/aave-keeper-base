# Universal deploy plan

The deploy and owner setup plan for the universal `contracts/FlashLiquidator.sol`
on Ethereum mainnet (chain 1), Base (8453) and Arbitrum One (42161). **This is a
plan only. Nothing was deployed, signed or sent for it; the live contracts named
in [UNIVERSAL-CONTRACT.md](UNIVERSAL-CONTRACT.md) stay as they are until the owner
runs these steps.** The deploy is held by Chenzo's 2026-12-28 order to complete
the contract work first: do not send any deploy until the contract work is
complete and the owner gives the go.

**Names (m247 check):** this plan uses only real names: the contract is
`FlashLiquidator` (no `UniversalExecutor`); the provider switch is
`setProviderEnabled(uint8 providerId, bool enabled)` (no `setLender`;
`configureUniversal` enables the listed ids once at setup); the call allow-lists
are `setSwapTarget` and `setAllowedPool` (no `setAllowedCall`).

Run the offline plan first; it prints every value below from
`config/chains/<chain>.json`, the compiler artifact and the spec, and refuses when
a guard input is missing:

- `npm run deploy:universal` — Ethereum mainnet (chain 1).
- `npm run deploy:universal -- --chain base` — Base.
- `npm run deploy:universal -- --chain arbitrum` — Arbitrum One. The Morpho
  Blue and V4 PoolManager addresses were confirmed against official docs on
  2026-12-28, so no candidate refusal applies.

The plan tool signs nothing, sends nothing, calls no RPC, and reads no key.

## Guard inputs checked before any plan prints

1. `config/chains/<chain>.json` exists and passes `npm run check:chains`: EIP-55
   addresses, cold owner and hot operator, pool/vault/router/oracle/WETH/USDC/V3
   factory equal `src/chains.ts` for that chain, provider ids 1 to 18 unique with
   code evidence, caps positive and equal to the oracle formula, swap fee 500.
2. The artifact `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.{abi,bin}`
   exists, has the 7-input constructor `(owner_, operator_, vault_, pool_, router_,
   oracle_, minProfitBps_)`, the admin functions the plan names, and non-empty
   bytecode (48,674 B creation code).
3. Any field named in `configureUniversal.candidateFields` is refused unless
   `--accept-candidates` is passed. No chain has a candidate field today;
   Arbitrum `morpho` and `poolManager` were confirmed on 2026-12-28.
4. `spec/keeper.spec.json` has the built swap paths.
5. The seven constructor arguments encode against the artifact ABI.

The deploy transaction itself is sent by `scripts/deploy.ts` (`npm run
deploy:contract`, preflight only; `--confirm` sends, behind `npm run deploy:gate`),
which applies its own six guards including the signing wallet's gas floor. No
deploy was run for this plan.

## Step 0 — deploy

### Step 0a — rebuild for the m247 fixes before deploying

The m247 fault audit (`docs/audit/contract-faults-2026-12-21.md`) fixed four
faults in `contracts/FlashLiquidator.sol`. All four change the bytecode; none
changes the constructor arguments or the ABI. No live contract has this
bytecode. Before any deploy below, rebuild the artifact with
`npm run compile:contract` and use the new sizes:

- F1: `liquidateRoute` and `execute` revoke the puller allowance against the
  provider itself, not the cleared `_activeProvider` slot.
- F2: `liquidate` refuses a zero `debtToCover` with `BadRoute`.
- F3: `_floor` reads the oracle and decimals only when `minProfitUsd` is above 0.
- F4: the Solo loan deposits and approves `amount + 2` wei for par rounding.

Creation code is now 48,674 B after the 2026-12-29 zero-first approval and post-bribe floor rules; initcode with the seven constructor arguments is 48,898 B (EIP-3860 limit 49,152 B, 254 B margin); `UniversalCallbacks`, deployed by the constructor, is 25,184 B creation / 24,403 B runtime (EIP-170 margin 173 B). The deployed mainnet
`FlashLiquidator` and the old Arbitrum `RouteExecutor` stay untouched; the fixes ship only with this deploy. **A new deploy is required for them.**

The verification material for this build is in
[docs/verification/ETHERSCAN.md](verification/ETHERSCAN.md) (section "Universal build for the next deploy"):
the Standard JSON input
`docs/verification/flash-liquidator-universal.standard-input.json` (source
byte-for-byte, solc 0.8.26, optimizer 200, cancun), the seven constructor
arguments with `minProfitBps` 1 on Ethereum, and the keyless checker
`node docs/verification/check-universal-source.mjs` (run after
`npm run compile:contract`). It proves the compiled creation code equals the
48,674-byte artifact before any deploy.

The same contract bytecode is valid on every EVM chain. The constructor takes
seven arguments; `owner` is immutable and is the cold owner, so there is no
ownership transfer step and the deployer owns nothing. The constructor also
deploys `UniversalCallbacks` (same file) and seeds `swapTargetAllowed[router] =
true`.

| Constructor argument | Ethereum mainnet (1) | Base (8453) | Arbitrum One (42161) |
| --- | --- | --- | --- |
| `owner_` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | same | same |
| `operator_` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | same | same |
| `vault_` (Balancer V2) | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | same | same |
| `pool_` (Aave V3) | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` |
| `router_` (SwapRouter02) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `0x2626664c2603336E57B271c5C0b26F421741e481` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| `oracle_` (Aave oracle) | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7` |
| `minProfitBps_` | 1 (live read at block 26,709,586, 2026-12-25; config value 1 bps) | 10 (Base v4 live read at block 73,298,514, 2026-12-21; owner target 1 bps) | 10 copied from chain 1/spec, **UNREAD** until the universal deploy (the live RouteExecutor has no getter; owner target 1 bps) |

Encoded initcode: 48,898 bytes (48,674 B creation code plus the ABI-encoded
seven constructor arguments; EIP-3860 limit 49,152 B, 254 B margin). Before sending: re-run the chain reads for the
config and confirm the block, addresses and caps are current; a setting read on
2026-12-21 is not a promise about the deploy block.

## Deploy attempt 2026-12-27 — stopped before send (no transaction)

- **Fresh reads (2026-12-27 05:07:13 AM PST / 13:07:13Z).** Ethereum mainnet block 26,721,856 on `https://ethereum-rpc.publicnode.com` and block 26,721,857 on `https://mainnet.gateway.tenderly.co`. Operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` balance **6,881,669,985,099,840 wei = 0.00688166998509984 ETH** on both hosts; nonce 2; gas price 57,501,878 wei; base fee 57,501,376 wei (publicnode) / 51,647,807 wei (tenderly). Aave oracle WETH/USD 159,013,222,714 (8 decimals, **$1,590.13222714**) on both hosts.
- **Cost.** Deploy data 48,898 bytes (48,674 B creation code + seven ABI arguments; EIP-3860 limit 49,152 B, 254 B margin). The earlier estimate was measured on the previous 49,110-byte build: `eth_estimateGas` from the operator was **10,503,750 gas** on both hosts; take a fresh estimate at deploy. At 53,983,232 wei/gas the expected cost is **0.00056702637312 ETH = $0.9016**; at the send cap `maxFeePerGas` 59,000,000 wei and gas limit 10,600,000 the maximum is **0.0006254 ETH = $0.9945**, below the $1.00 ceiling. The operator balance covers it.
- **Blocker — wrong signing key.** `.env.local` holds `PRIVATE_KEY` for the **old operator** `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, balance **58,809,377,658,657 wei = 0.000058809377658657 ETH** (nonce 10) on both hosts, below the deploy cost. `DEPLOY_KEY` and `DEPLOYER_ADDRESS` are unset. No key for operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` is present, so the operator wallet cannot sign. No transaction was built, signed or sent; **no new contract address and no tx hash exist**. No wallet was funded.
- **Deploy gate.** `npm run deploy:gate` also cannot pass in this workspace: `SUPABASE_URL` and the Supabase key are unset and `state/deploy-gate-stage.json` does not exist, so the `public.completed_stages` row cannot be verified. This gate was not bypassed.
- **To finish.** Put the operator `0x7e0E…350f` private key in `.env.local` as `DEPLOY_KEY` (or fund a deployer named by `DEPLOYER_ADDRESS` with at least 0.0006254 ETH), set `SUPABASE_URL` and a Supabase key plus the completed-stage row so the gate passes, then run `CHAIN_ID=1 DEPLOY_MAX_USD=1 npm run deploy:contract -- --confirm`. Current source and artifact are unchanged since these reads.

## Step 1 — owner setup calls, in order

Every call is from the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`
and is owner-only. Until `configureUniversal` runs, `execute` and
`liquidateRoute` revert `ProviderNotEnabled(provider)`; until the caps are set,
`liquidateRoute` and `execute` revert `CapUnset(asset)` and every entry reverts
`GasCapUnset` while `maxGasPrice` is zero. `liquidate` (legacy) does not depend on
`configureUniversal` but does need the gas cap and `maxLoan[debtAsset]`.

| Order | Call | Arguments |
| --- | --- | --- |
| 1 | `configureUniversal(ChainSettings)` — once; a second call reverts `AlreadyConfigured` | `morpho`, `poolManager`, `v3Factory`, `weth`, `swapFee` 500, `providers` per chain (table below). Also seeds `swapTargetAllowed[poolManager] = true`. |
| 1a | `setProviderEnabled(uint8 providerId, bool enabled)` — optional; only to change one provider after setup | No call today: `configureUniversal` already enables the listed ids. Owner-only; to add or remove one provider later, pass that id from the chain list and `true` or `false`. |
| 2 | `setMaxGasPrice(uint256)` | `50000000000` (50 gwei) on every chain. |
| 3 | `setMaxLoan(address asset, uint256 cap)` — one call per asset | WETH and USDC values below; add any other asset the keeper may cover. |
| 4 | `setSwapTarget(address target, bool allowed)` — confirm | `setSwapTarget(router, true)` (already true from the constructor) and `setSwapTarget(poolManager, true)` (already true from `configureUniversal`). Both must read back true. |
| 5 | `setAllowedPool(address pool, bool allowed)` | The WETH/USDC 0.05% pool per chain (below), plus any other V3 pool a leg or loan will use. |
| 6 | `setAllowedV4Pool(bytes32 keyHash, bool allowed)` | None today: no V4 pool key is in the config, so V4 legs stay refused with `PoolKeyNotAllowed(keyHash)`. Add a key with the hash `v4KeyHash(leg)` returns for that leg, confirmed on chain. |
| 7 | `setPathAllowed(bytes path, bool allowed)` — the 16 built paths | List below. On Base the spec bytes are used as they are; on chain 1 the same labels resolve to chain-1 token addresses from the Aave reserve list and the V3 factory (`CHAIN_ID=1 npm run allow:paths -- --dry-run` reads, verifies and prices them; the owner then sends). The 17th recorded label, `weETH → WETH, 0.05%`, is recorded `allowed: false` on v4 and is not in the 16; leave it off unless the owner decides otherwise. |
| 8 | `setOperator(address)` — confirm | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (already the constructor value; must read back). |
| — | ownership to the cold owner | No call: `owner` is immutable and is the cold owner from the constructor. There is no `transferOwnership`. |

### Values per chain

| Setting | Ethereum mainnet (1) | Base (8453) | Arbitrum One (42161) |
| --- | --- | --- | --- |
| `configureUniversal.morpho` | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | `0x6c247b1F6182318877311737BaC0844bAa518F5e` (confirmed 2026-12-28) |
| `configureUniversal.poolManager` | `0x000000000004444c5dc75cB358380D2e3dE08A90` | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` (confirmed 2026-12-28) |
| `configureUniversal.v3Factory` | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | `0x1F98431c8aD98523631AE4a59f267346ea31F984` |
| `configureUniversal.weth` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `0x4200000000000000000000000000000000000006` | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` |
| `configureUniversal.swapFee` | 500 | 500 | 500 |
| `configureUniversal.providers` | 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18 (17 ids; 9 absent) | 1, 2, 3, 4, 5, 6, 8, 12, 13, 14 (10 ids) | 1, 2, 3, 4, 12, 13, 14 (7 ids; 3 and 14 enabled 2026-12-28 after the Arbitrum fork proofs) |
| `setMaxLoan(WETH, cap)` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`, `3359366181663773132595` | `0x4200000000000000000000000000000000000006`, `3348593849993210660336` | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`, `3348513020141723623516` |
| `setMaxLoan(USDC, cap)` | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`, `5000700098013` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, `5000793976059` | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`, `5000555761767` |
| `setAllowedPool` | `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` (WETH/USDC 0.05%) and `0x8ad599c3A0ff1De082011EFDDc58f1908eb6e6D8` (WETH/USDC 0.30%) | `0xd0b53D9277642d899DF5C87A3966A349A798F224` (WETH/USDC 0.05%) and `0x6c561B446416E1A00E8E93E221854d6eA4171372` (WETH/USDC 0.30%) | `0xC6962004f452bE9203591991D15f6b388e09E8D0` (WETH/USDC 0.05%) and `0xc473e2aEE3441BF9240Be85eb122aBB059A3B57c` (WETH/USDC 0.30%); Uniswap pool values on this row are example address values from the deploy plan, not our address |

Arbitrum venue confirmations (2026-12-28 10:05 PST): Morpho
`0x6c247b1F6182318877311737BaC0844bAa518F5e` from
<https://docs.morpho.org/developers/contracts/addresses> (Arbitrum tab);
PoolManager `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` from
<https://developers.uniswap.org/docs/protocols/v4/deployments> and
<https://developers.uniswap.org/deployments.json> (`v4-poolmanager-arbitrum`).
Chain reads at block 537,512,492 (`arb1.arbitrum.io`) and block 537,512,497
(`arbitrum-one-rpc.publicnode.com`) returned 15,582 B and 24,009 B.

Caps: USD cap 5,000,000 from `policy.json` at the oracle price read at the
config block (`value = floor(usdCap * 10^decimals * 10^8 / oraclePrice8)`). The
read time, block and source of every value are in `config/chains/<chain>.json`.

### The 16 built paths (`setPathAllowed`)

These are the 16 `allowed: true` rows of `spec/keeper.spec.json` `swapPaths`; the
label is the chain-neutral shape, the hash is the v4 record's `keccak256(path)` on
Base:

| # | Path label | keccak256 (Base bytes) |
| --- | --- | --- |
| 1 | WETH → USDC, 0.05% | `0x6a8ef389f23d2aced2c20a694ef03b44f647041e5a8f063816a72f35c4ac0c4c` |
| 2 | USDC → WETH, 0.05% | `0x9038365004cf431a1e77cd9c36a62fb2d056fa3d0c19b94a047c082cc3b21d4d` |
| 3 | cbETH → WETH, 0.01% | `0xe421e1f564e67583b2ae6baa2bb9c3d95c02d81ceebaf88003f40c1c828420b5` |
| 4 | cbETH → WETH, 0.05% | `0x719ae1f582e344f37f3bc3d36ca7390e5d4ba43ee7e8c20741f87d4dac3a26c8` |
| 5 | USDbC → WETH, 0.05% | `0x9d22cd4d37f19a7f688a16a24db25b44e872236de074f470e987fddaf1ca8f02` |
| 6 | wstETH → WETH, 0.01% | `0xf184291e835b993c3ea75f30e4492584a0a56cd4ba93f34b8e55ce7aea7e9d40` |
| 7 | weETH → WETH, 0.01% | `0x4d572479588f352d933ade147839ec372925a789caf9f98244422a5c2aa543c8` |
| 8 | cbBTC → WETH, 0.05% | `0xb08067bb0623bc8adc47590cf8c52ae3b73a522fdd64c1bccd53e012eff15dc9` |
| 9 | cbBTC → WETH, 0.3% | `0xfd390cd15ceb89ea7328fa8959afd6168297df1762913fb908566ecdb5223270` |
| 10 | cbBTC → WETH, 1% | `0x3af653323fba4ea3417bccded7c04eddf2cc2594b73c19463db92b219b091e92` |
| 11 | cbBTC → USDC, 0.05% | `0x6b3ef0a19baaa87bd17512d4db1863ee90a249a389a99a2de4e8d9a143d82b36` |
| 12 | cbBTC → USDC, 0.3% | `0xe446a273ba45ccf679dcc3273b199006699ee2dfd4735018c30b98218aea9f44` |
| 13 | EURC → USDC, 0.05% | `0x13fc78c7b5f5bdb5bdb0162b92847c27f29818f92b138ea976c034d43abe0c79` |
| 14 | AAVE → WETH, 0.3% | `0x6cb76a9cf6fcbd9a2314ab994beb518798ed4e395640431c9fd126cd4d531f5b` |
| 15 | tBTC → cbBTC 0.01% → USDC 0.05% | `0xe4129447d63feae881d6f4e95b909a33ce6582f9f3799bba4db6bd108df5101d` |
| 16 | tBTC → cbBTC 0.01% → WETH 0.05% | `0xb115d7f87836897322d2f2c57b9859c2223f152a321e5d7a4bccd32e1a024613` |

Recorded but not allowed on v4 and not in the 16: `weETH → WETH, 0.05%`
(`0x36c38ebdebea725763ce10aae9c5090dfa381311a0af19d502eec7e6b8d1702a`).

## Step 2 — verify the source on the explorer

Publish the source for the chain's explorer (Etherscan V2): solc 0.8.26, optimizer
enabled, 200 runs, file `contracts/FlashLiquidator.sol` (it contains both
`FlashLiquidator` and the constructor-deployed `UniversalCallbacks`), with the
ABI-encoded constructor arguments for that chain. The new-build Standard JSON
input, the seven mainnet constructor arguments, the compiler settings and the
exact Etherscan V2 curl and `forge verify-contract --chain 1` commands are in
[docs/verification/ETHERSCAN.md](verification/ETHERSCAN.md) (section
"Universal build for the next deploy"). Before submitting, run the keyless check `npm run compile:contract && node
docs/verification/check-universal-source.mjs` and confirm `SOURCE INPUT READY
(NOT DEPLOYED)`. Read the deployed code back and compare its keccak256 with the
compiled artifact before recording the address. `npm run verify:contract --
--address 0x...` exists but targets the Base explorer form and ETHERSCAN_API_KEY;
it is not changed here.

## Step 3 — record the address and re-run readiness

1. Put the deployed address in `src/chains.ts` for that chain (`flashLiquidator`),
   update `spec/keeper.spec.json` deployments and the docs that name the live
   address, then run `npm run docs:gen`.
2. Read back from the chain: `owner()` is the cold owner, `operator()` is the hot
   keeper,    `minProfitBps()` is the constructor value from the chain config (Ethereum 1,
   Base 10, Arbitrum 10 is copied and unread before deploy; owner target 1 bps),
   `paused()` is false, every `maxLoan[asset]` and
   `maxGasPrice()` is the set value, `allowedPool`, `allowedV4Pool`,
   `allowedPath` and `swapTargetAllowed` read true for each value above, and
   `configureUniversal` cannot run again (`AlreadyConfigured`).
3. Re-run readiness: `npm run ready` (compile, `check:config`, `keys:check`,
   `preflight`). A chain with no live `flashLiquidator` entry (Arbitrum today, Base
   after the record moves) reads as a placeholder until step 1 is done.

## What this plan does not do

No deploy, no key read, no signature, no send, no money move, no guard weakened.
`docs/UNIVERSAL-CONTRACT.md` has the inventory, the merged scope, the reason
`UniversalCallbacks` stays a separate deployed contract, and the Solana note.
