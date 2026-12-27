# Arbitrage definition

[← docs map](../INDEX.md)

**Task m347 — definition of arbitrage across all chains and flash lenders.** Read-only research and documentation. No deploy, no send, no key read. Live reads were made on 2026-12-23 between 22:43:44 and 22:45:17 PST (America/Los_Angeles) at pinned blocks on `ethereum-rpc.publicnode.com`, `base-rpc.publicnode.com`, `arbitrum-rpc.publicnode.com` and `api.mainnet.solana.com`; every failed read is marked FAILED and every unconfirmed value is UNKNOWN.

Machine-readable source: `data/canon/arbitrage.json` (machine definition, terms, exclusions, live reads, venues, lenders, guard and optimal-size rule). Related docs: [docs/ARBITRAGE.md](../ARBITRAGE.md) (the existing read-only scanner doc), [docs/canon/05-flash-lenders.md](../canon/05-flash-lenders.md) (lender source canon), [docs/UNIVERSAL-CONTRACT.md](../UNIVERSAL-CONTRACT.md) (live vs universal contract), [docs/PROVIDER-AUDIT.md](../PROVIDER-AUDIT.md) (fork audit) and [docs/SOLANA.md](../SOLANA.md).

## 1. One plain definition

**Arbitrage in this system is a same-transaction round trip that buys the same asset, or a provably equivalent asset, on one venue and sells it on another, funded by a flash loan, where net USD is gross output minus input, minus the flash lender fee, minus the swap fee on each leg, minus the L2 or L1 data fee and base fee, minus any priority fee bid, and net is strictly above zero.**

Formula, with every term required:

```text
net_usd = gross_output_usd
        - input_usd
        - flash_lender_fee_usd
        - swap_fee_leg_1_usd
        - swap_fee_leg_2_usd
        - l2_l1_data_fee_usd
        - base_fee_usd
        - priority_fee_bid_usd
```

| Term id | Sign | What it measures |
| --- | --- | --- |
| `gross_output_usd` | + | USD value of what the second venue pays out, from a live sale quote or oracle with source and PT read time |
| `input_usd` | - | USD value paid to buy on the first venue, from a live buy quote or oracle with source and PT read time |
| `flash_lender_fee_usd` | - | Fee the flash lender charges on the loan, in bps or its stated formula from the cited source or live read |
| `swap_fee_leg_1_usd` | - | Pool or venue swap fee on the first leg |
| `swap_fee_leg_2_usd` | - | Pool or venue swap fee on the second leg, and on every further leg of the route |
| `l2_l1_data_fee_usd` | - | L2 data-availability fee, or L1 calldata/data fee where one is charged; zero counts only when measured as zero with a source |
| `base_fee_usd` | - | Base-fee gas cost: gas used x base fee per gas x USD price of the gas token, with source and PT read time |
| `priority_fee_bid_usd` | - | Priority fee or builder tip bid: gas used x priority fee per gas x USD price of the gas token, with source and PT read time |

**Profit rule.** Net must be above zero after all costs: `net_usd > 0`. Dust counts as profit: any positive net, however small (including 1 wei or $0.00000001), is arbitrage. There is no profit floor other than above zero after all costs. A configured execution floor (such as the contract `minProfitBps`/`minProfitUsd` or a policy line) may decline to execute a tiny net, but it does not change this definition. A failed quote, a zero or missing output, a token without a USD price, or any leg with a cost term that is not measured is UNKNOWN, never zero and never a free leg.

**Equivalent asset.** Equivalent means redeemable one-for-one for the same underlying at a cited parity (for example native and wrapped ETH), with both legs priced in USD from a live quote or oracle that carries its source and PT read time. A token with no USD price or no verified parity is not equivalent and its leg is unpriced.

## 2. What does not count

| Excluded | Rule |
| --- | --- |
| `cross_chain_moves` | Cross-chain moves do not count: a buy on one chain and a sell on another, a bridge, or any route whose legs are not inside one transaction and one flash-loan callback. |
| `overnight_inventory` | Moves that leave inventory overnight or hold a position for any time after the transaction do not count. Both legs and the repayment must close in the same transaction. |
| `liquidation_bonus` | A liquidation bonus does not count as arbitrage. A liquidation is a liquidation, even when the seized collateral is swapped through a venue; its bonus, profit and flow belong to the liquidation definition, not this one. |
| `unpriced_leg` | Any route where one leg is unpriced does not count. A failed quote, a zero or missing output, a token without a USD price, or a leg with any cost term unmeasured is UNKNOWN, never zero and never a free leg. |

## 3. Per-chain venues and what the live contract can reach today

**Bottom line:** no venue can complete a flash-loan-funded swap-then-repay arbitrage from a live contract today, because no live contract has an arbitrage entry point. The only swap leg a live contract can route today is **Ethereum mainnet Uniswap V3 through SwapRouter02** (owner-allowed swap target, V3 packed path only, inside the legacy liquidation). Every venue needs a new contract for an arbitrage entry point; on Ethereum mainnet the V3 SwapRouter02 swap leg can be reused under the owner allowlist.

### 3.1 Chain reads

| Chain | Chain id | Block / slot | Block hash / genesis | Host | Base fee at block | Read time (PST) |
| --- | --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | 1 | 26,698,522 | `0xb6f6bdc8207aa501110008335865650b8b743b8e57fb51ea163cdd3c930e8f30` | `ethereum-rpc.publicnode.com` | 0.074935366 gwei | 2026-12-23 22:43:44–22:43:56; extra calls 22:44:55 and 22:45:17 |
| Base | 8,453 | 74,521,304 | `0x211b4fa54b9775b20e3044569566efa255bcb1ffc377685f8f5764d383c09678` | `base-rpc.publicnode.com` | 0.005 gwei | 2026-12-23 22:43:56–22:44:03 |
| Arbitrum One | 42,161 | 536,207,291 | `0xebbefb42acefc13a09aba7da68511e669f28c0aea8889f0edee2a7d86a4fe8b4` | `arbitrum-rpc.publicnode.com` | 0.02014 gwei | 2026-12-23 22:44:03–22:44:10 |
| Solana mainnet-beta | genesis | slot 485,302,841 | `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` | `api.mainnet.solana.com` | not applicable | 2026-12-23 22:44:10–22:44:13 |

All EVM addresses below (and every supporting address in `data/canon/arbitrage.json`) were read with `eth_getCode` at the chain block above; fee values were read with `eth_call` at the same block at the time shown. Chain IDs and block hashes were read with `eth_blockNumber` and `eth_getBlockByNumber`. A limit error on any host causes an immediate backoff and no further calls to that host; no host returned a limit error in these reads.

### 3.2 Venue table

| Chain | Venue (version) | Router address read on chain | Reachable from the live contract today | Needs a new contract |
| --- | --- | --- | --- | --- |
| Ethereum mainnet | Uniswap V3 (V3: SwapRouter02, QuoterV2, factory, pools) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (SwapRouter02, 24,497 B) | **Swap leg only:** live FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` has `swapTargetAllowed(SwapRouter02)=true`, V3 packed path only, inside legacy `liquidate()`; no arbitrage entry point | Yes: arbitrage entry point; the V3 swap leg can be reused under the owner allowlist |
| Ethereum mainnet | Uniswap V4 (V4 PoolManager, flash accounting) | `0x000000000004444c5dc75cB358380D2e3dE08A90` (PoolManager, 24,009 B) | No: `swapTargetAllowed(PoolManager)=false` on the live contract; universal V4 leg is not deployed | Yes: universal contract only |
| Base | Uniswap V3 (V3: SwapRouter02, QuoterV2, factory, pools) | `0x2626664c2603336E57B271c5C0b26F421741e481` (SwapRouter02, 24,497 B) | No: Base has no live keeper contract; the Base v4 pin `0xb157626af1AFC4438222895540Fad665D97C807d` is history and the universal contract is not deployed | Yes: universal contract deploy on Base |
| Base | Aerodrome Slipstream (concentrated liquidity; quoter + tickSpacing 100 pool in repo) | **UNKNOWN:** repo names the Quoter `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0` (6,934 B) and pool `0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59` (45 B), both read on chain, but names no Slipstream router address | No: no live contract on Base and no router address in the repo | Yes: new contract with a confirmed Slipstream router |
| Base | Uniswap V4 (V4 PoolManager, flash accounting) | `0x498581fF718922c3f8e6A244956aF099B2652b2b` (PoolManager, 24,009 B) | No: no live contract on Base; universal not deployed | Yes: universal contract deploy on Base |
| Arbitrum One | Uniswap V3 (V3: SwapRouter02, QuoterV2, factory, pools) | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (SwapRouter02, 24,497 B) | No: old RouteExecutor `0x31837899Aa8e17a5EF802A17e86149216545D076` is deployed (13,436 B) but is not wired to the keeper send path, is the older 4-argument contract and has no arbitrage entry point; universal is not deployed | Yes: universal contract deploy on Arbitrum |
| Arbitrum One | PancakeSwap V3 (V3: QuoterV2 + WETH/USDC pool in repo) | **UNKNOWN:** repo names QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997` (8,331 B) and pool `0x7fCDC35463E3770c2fB992716Cd070B63540b947` (22,962 B), both read on chain, but names no PancakeSwap V3 router address | No: no live contract supports a PancakeSwap V3 leg | Yes: new contract with a confirmed PancakeSwap V3 router |
| Arbitrum One | Uniswap V4 (V4 PoolManager, candidate unconfirmed) | **UNKNOWN / candidate:** `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` (24,009 B candidate, not officially confirmed); the mainnet PoolManager `0x000000000004444c5dc75cB358380D2e3dE08A90` has 0 code bytes on Arbitrum | No: provider 14 is disabled on Arbitrum and no live contract supports a V4 leg | Yes: confirm PoolManager, then deploy the universal contract |
| Solana mainnet-beta | Jupiter Swap V2 (Swap API V2 `/order` aggregator) | **NONE_ONCHAIN:** Solana has no router contract and the repo names no Solana router or program address; the live quote reported router `jupiterz` and routePlan AMM key `5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E` (label JupiterZ), an AMM account, not a router | No: no Solana program, no Solana flash lender, no live contract and no send path; Aave is not deployed on Solana | Yes: new Solana program and a Solana flash lender |

### 3.3 Address evidence read on chain (all at the block in 3.1)

- **Ethereum mainnet** (`ethereum-rpc.publicnode.com`, block 26,698,522, 2026-12-23 22:43:44–22:43:56 PST): SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` 24,497 B (22:43:45); QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` 8,273 B (22:43:45); factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` 24,535 B (22:43:46); WETH/USDC 0.05% pool `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640` 22,142 B (22:43:46), fee()=500 = 5 bps (22:44:55); V4 PoolManager `0x000000000004444c5dc75cB358380D2e3dE08A90` 24,009 B (22:43:46); WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` 3,124 B (22:43:52); USDC `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` 2,186 B (22:43:52); live FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` 7,678 B (22:43:51), owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, `minProfitBps()=1`, `swapTargetAllowed(SwapRouter02)=true`, `swapTargetAllowed(V3 pool)=false`, `swapTargetAllowed(V4 PoolManager)=false` (all read 22:44:55). The `minProfitBps()` read is 1 now; `config/chains/ethereum.json` recorded 10 on 2026-12-21.
- **Base** (`base-rpc.publicnode.com`, block 74,521,304, 2026-12-23 22:43:56–22:44:03 PST): SwapRouter02 `0x2626664c2603336E57B271c5C0b26F421741e481` 24,497 B (22:43:56); QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` 8,273 B (22:43:57); factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` 24,535 B (22:43:57); WETH/USDC 0.05% pool `0xd0b53D9277642d899DF5C87A3966A349A798F224` 22,142 B (22:43:57), fee()=500 = 5 bps (22:44:03); Slipstream Quoter `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0` 6,934 B (22:43:58); Slipstream WETH/USDC pool `0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59` 45 B (22:43:58), fee()=107 = 1.07 bps (22:44:03; fee moves: 146 on 2026-12-21); V4 PoolManager `0x498581fF718922c3f8e6A244956aF099B2652b2b` 24,009 B (22:43:58); WETH `0x4200000000000000000000000000000000000006` 2,041 B; USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` 1,852 B.
- **Arbitrum One** (`arbitrum-rpc.publicnode.com`, block 536,207,291, 2026-12-23 22:44:03–22:44:10 PST): SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` 24,497 B (22:44:04); QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` 8,273 B (22:44:04); factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` 24,535 B (22:44:04); WETH/USDC 0.05% pool `0xC6962004f452bE9203591991D15f6b388e09E8D0` 22,142 B (22:44:05), fee()=500 = 5 bps (22:44:09); PancakeSwap V3 QuoterV2 `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997` 8,331 B (22:44:05); PancakeSwap V3 WETH/USDC pool `0x7fCDC35463E3770c2fB992716Cd070B63540b947` 22,962 B (22:44:05), fee()=100 = 1 bp (22:44:10); V4 candidate `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` 24,009 B (22:44:05); mainnet PoolManager address `0x000000000004444c5dc75cB358380D2e3dE08A90` 0 B probe (22:44:06); old RouteExecutor `0x31837899Aa8e17a5EF802A17e86149216545D076` 13,436 B (22:44:06); WETH `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` 2,092 B; USDC `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` 1,852 B.
- **Solana** (`api.mainnet.solana.com`, slot 485,302,841, 2026-12-23 22:44:10–22:44:13 PST): `getGenesisHash` matches `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` (22:44:11); SOL mint `So11111111111111111111111111111111111111112` exists, owner `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`, 82 data bytes, 1,947,374,479,653 lamports (22:44:11); USDC mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` exists, owner `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`, 82 data bytes, 564,700,110,632 lamports (22:44:12). Jupiter `GET https://api.jup.ag/swap/v2/order` returned HTTP 200 at 22:44:12–13 PST: 1 SOL (1,000,000,000 lamports) -> 59,588,362 USDC base units, router `jupiterz`, `feeBps` 2, `transaction` null, routePlan one leg AMM key `5g1mPDQMYUc7ic4DwaSGHkvgdykbFZsjiswR8eKfdn8E` label JupiterZ. That quote is one leg, not a net; there is no Solana flash loan.

**FAILED read:** Ethereum `DssFlash.toll()` at `0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA` block 26,698,522 (2026-12-23 22:44:55 PST) reverted with `execution reverted (0x)`. It stays FAILED; the live `flashFee(DAI, 1e18)` call returned 0 at 22:45:17 PST instead (see lender 11).

## 4. Per flash lender

The 18 provider ids wired in `contracts/FlashLiquidator.sol` (the repo's lender list). "Live chains" are the chains where `eth_getCode` returned non-zero code at the pinned block for the repo's listed address; every other chain is UNKNOWN, never assumed. "Can fund one-tx" is the lender's own mechanism: can it lend and require repayment inside one transaction/callback? The universal contract supports all 18 provider ids; the live mainnet 7,678-byte contract uses only Balancer V2 (provider 2).

| ID | Lender (entry / callback) | Live chains (others UNKNOWN) | Fee in bps or formula; source link and PT read time | Can fund one-tx swap-then-repay? |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool `flashLoanSimple` / `executeOperation` | Ethereum, Base, Arbitrum | **5 bps.** [A08-1](https://aave.com/docs/aave-v3/guides/flash-loans) (read 2026-12-23 15:35:56 PST): set to 0.05% (5 bps) at deployment, changeable by governance; read `FLASHLOAN_PREMIUM_TOTAL()` live = 5 on Ethereum (block 26,698,522, 22:44:55 PST), Base (74,521,304, 22:44:02), Arbitrum (536,207,291, 22:44:08) | **Yes:** `flashLoanSimple` calls `executeOperation` and pulls amount + fee in the same transaction (A08-3); universal provider 1; not in live mainnet contract |
| 2 | Balancer V2 Vault `flashLoan` / `receiveFlashLoan` | Ethereum, Base, Arbitrum | **0 bps.** [L01-1](https://docs-v2.balancer.fi/reference/contracts/flash-loans.html) (2026-12-23 15:35:57 PST): "currently charge 0 fees"; live collector `getFlashLoanFeePercentage()` = 0 WAD on Ethereum (22:45:17 PST), Base (22:44:02), Arbitrum (22:44:09) | **Yes:** callback in same transaction; provider 2; the only lender the live mainnet contract uses (docs/UNIVERSAL-CONTRACT.md line 80) |
| 3 | Morpho Blue `flashLoan` / `onMorphoFlashLoan` | Ethereum, Base; Arbitrum **UNKNOWN** (candidate `0x6c247b1F6182318877311737BaC0844bAa518F5e` 15,582 B, unconfirmed) | **UNKNOWN numeric fee.** [L03-2](https://docs.morpho.org/learn/concepts/flashloans/) (2026-12-23 15:35:57 PST): no fee is stated; callback carries no fee (L03-1); repo audit 2026-12-21 records 0 bps | **Yes:** `flashLoan` calls `onMorphoFlashLoan` and pulls repayment in the same transaction (L03-1); universal provider 3 |
| 4 | Uniswap V3 pool `flash` / `uniswapV3FlashCallback` | Ethereum, Base, Arbitrum | **Formula: pool fee tier = `pool.fee()/100` bps.** [U02B-1](https://developers.uniswap.org/docs/get-started/concepts/fees) (2026-12-23 15:36:25 PST): v3 standard tiers 0.05%, 0.30%, 1%; callback `fee0`/`fee1` [U01-1](https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors) (15:35:57). Live WETH/USDC 0.05% pools: fee()=500 = **5 bps** on Ethereum (22:44:55), Base (22:44:03), Arbitrum (22:44:09) | **Yes:** `pool.flash` calls callback with fee0/fee1 in same transaction (U01-1); universal provider 4 |
| 5 | Compound V3 Comet (no `flashLoan` present) | Ethereum, Base; Arbitrum UNKNOWN | **UNKNOWN / NOT A FLASH LENDER.** [L04-1](https://docs.compound.finance/) (2026-12-23 15:35:57 PST): no `flashLoan` function or numeric flash fee; provider audit 2026-12-21 marks Comet NOT A FLASH LENDER | **No:** no `flashLoan` function exists, so it cannot fund a one-transaction swap-then-repay |
| 6 | Euler V2 EVault `flashLoan` / `onFlashLoan(bytes)` | Ethereum, Base; Arbitrum UNKNOWN | **UNKNOWN numeric fee.** [L05-2](https://docs.euler.finance/build/evk/interacting-with-vaults) (2026-12-23 15:35:58 PST) and [L06-1](https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic): an EVK hook can impose a percentage fee; no number stated; repo audit records none in callback (0) | **Yes:** `flashLoan` calls `onFlashLoan` and requires the vault asset balance restored before the callback completes (L05-1); universal provider 6 |
| 7 | Spark Pool `flashLoan` / `executeOperation` | Ethereum; Base and Arbitrum **UNKNOWN** (provider 7 off; mainnet Spark address returned 0 bytes on Base at block 68,552,098 per config) | **Formula: `FLASHLOAN_PREMIUM_TOTAL()` bps.** [L08-1](https://docs.spark.finance/dev/sparklend/features/flash-loans) (2026-12-23 15:35:57 PST): governance-set bps, waived for `FLASH_BORROWER_ROLE` on multi-asset flashLoan; live Ethereum read = **0 bps** at block 26,698,522 (22:44:55 PST) | **Yes:** repayment in-transaction and `executeOperation` must return true or revert (L08-2); universal provider 7 |
| 8 | Uniswap V2 pair `swap` flash swap / `uniswapV2Call` | Ethereum, Base; Arbitrum UNKNOWN | **0.3% LP fee = 30 bps; direct repayment about 30.09 bps.** [U05-1](https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps) (2026-12-23 15:35:57 PST), [U05-2](https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps) (same read); universal default 30 bps | **Yes:** pair invariant with 0.3% LP fee in same transaction; universal provider 8 |
| 9 | Equalizer `flashLoan` / `onFlashLoan` | **No live chain confirmed** (Ethereum, Base, Arbitrum UNKNOWN) | **UNKNOWN numeric fee.** [L09-1](https://docs.equalizer.exchange/) (2026-12-23 15:35:57 PST): no numeric flash-loan fee or cap stated; repo audit records no mainnet deployment, proof test only | **No today:** no deployment on any chain; universal callback exists for a future deployment |
| 10 | dYdX Solo Margin `operate` / `callFunction` | Ethereum; Base and Arbitrum UNKNOWN | **UNKNOWN numeric fee.** [L11-1](https://docs.dydx.xyz/) (2026-12-23 15:35:57 PST): no numeric flash-loan fee or rate stated; repo audit records Solo Margin markets closing and not lendable today; proof test only | **No today:** markets closing and not lendable (L11-1) |
| 11 | Maker DssFlash `flashLoan` / `onFlashLoan` | Ethereum; Base and Arbitrum UNKNOWN | **Formula: ERC-3156 `flashFee` = `toll` in wad paid to the vow.** [L12-1](https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/) (2026-12-23 15:35:57 PST), [L18-1](https://eips.ethereum.org/EIPS/eip-3156) (15:35:58 PST). Live `flashFee(DAI, 1e18)` = **0** at block 26,698,522 (22:45:17 PST); `toll()` = **FAILED** (reverted 0x, 22:44:55 PST); `maxFlashLoan(DAI)` = 500,000,000 DAI | **Yes:** ERC-3156 `flashLoan` calls callback and requires approval of amount + fee in same transaction (L12-2, L18-1); universal provider 11 |
| 12 | Aave V3 batch `flashLoan` / `executeOperation` | Ethereum, Base, Arbitrum (same Aave Pool as id 1) | **5 bps.** Same [A08-1](https://aave.com/docs/aave-v3/guides/flash-loans) source (2026-12-23 15:35:56 PST); live `FLASHLOAN_PREMIUM_TOTAL()` = 5 on Ethereum (22:44:55), Base (22:44:02), Arbitrum (22:44:08) | **Yes:** batch `flashLoan` calls `executeOperation` with arrays and pulls repayment in same transaction (A08-3); universal provider 12 |
| 13 | Balancer V3 Vault `unlock` / `onBalancerV3FlashLoan` | Ethereum, Base, Arbitrum | **UNKNOWN numeric fee.** [L02-2](https://docs.balancer.fi/concepts/vault/flash-loans.html) (2026-12-23 15:35:57 PST): no numeric flash-loan fee stated; repo audit 2026-12-21 records no callback fee (0 bps), settled by transfer; L02-1 requires borrowed amount returned before the transaction ends | **Yes:** unlock callback with borrowed amount returned before transaction ends (L02-1); universal provider 13 |
| 14 | Uniswap V4 PoolManager `unlock` / `unlockCallback` | Ethereum, Base; Arbitrum **UNKNOWN** (candidate 24,009 B unconfirmed; mainnet address has 0 code bytes there) | **Swap leg formula: pool LP fee 0% to 100% in 0.0001% increments, dynamic** ([U04B-1](https://developers.uniswap.org/docs/protocols/v4/concepts/dynamic-fees), 2026-12-23 15:36:25 PST; U04C-1). **No separate flash-loan fee stated**; U03-1 (15:35:57 PST) requires all deltas resolve to zero before unlock returns; repo audit records 0 bps in callback. **Flash fee numeric: UNKNOWN** | **Yes:** `unlock` calls `unlockCallback` and requires zero currency deltas before unlock returns (U03-1); universal provider 14 |
| 15 | PancakeSwap V2 pair `swap` flash swap / `pancakeCall` | Ethereum; Base and Arbitrum UNKNOWN | **25 bps = 0.25% fixed trading fee.** [L13-1](https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade) (2026-12-23 15:35:58 PST): V2 fixed 0.25%; universal default 25 bps | **Yes:** flash swap `pancakeCall` in same transaction; universal provider 15 |
| 16 | PancakeSwap V3 pool `flash` / `pancakeV3FlashCallback` | Ethereum; Base UNKNOWN; Arbitrum: pool exists as quote venue (22,962 B, fee()=100 = 1 bp at 22:44:10) but provider 16 is disabled there, so **UNKNOWN as a lender** | **Formula: pool fee tier = `pool.fee()/100` bps.** [L14-1](https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3) (2026-12-23 15:35:58 PST): tiers 0.01/0.05/0.25/1.00% = 1/5/25/100 bps. Live Ethereum WETH/USDC pool fee()=500 = **5 bps** at block 26,698,522 (22:44:55 PST) | **Yes:** `pool.flash` calls callback with fee0/fee1 in same transaction; universal provider 16 |
| 17 | DODO pool `flashLoan` / `DVMFlashLoanCall` or `DPPFlashLoanCall` | Ethereum; Base and Arbitrum UNKNOWN | **Formula: preview transaction fee as flash-loan fee, no other fees** ([L15-1](https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan), 2026-12-23 15:35:58 PST); no numeric bps stated; repo audit records none (0) in callback | **Yes:** `flashLoan` calls DVM/DPP callback in same transaction; universal provider 17 |
| 18 | Fluid (Instadapp) `flashLoan` / `executeOperation` | Ethereum; Base and Arbitrum UNKNOWN | **UNKNOWN numeric fee.** [L17-1](https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html) (2026-12-23 15:35:58 PST): route is a parameter and no fee number is on the page; repo audit passes `premiums[0]` from the callback | **Yes:** `flashLoan` takes the route and calls the receiver in same transaction; universal provider 18 |

Lender address evidence read on chain (all 2026-12-23 PST; full per-chain records in `data/canon/arbitrage.json`):

- **Ethereum, block 26,698,522, `ethereum-rpc.publicnode.com`:** Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` 2,400 B (22:43:47), premium 5 bps (22:44:55); Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8` 24,512 B (22:43:47), fee 0 (22:45:17); Morpho `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` 15,623 B (22:43:47); Comet `0xA17581A9E3356d9A858b789D68B4d866e593aE94` 1,878 B (22:43:48); Euler EVault `0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2` 366 B (22:43:48); Spark Pool `0xC13e21B648A5Ee794902342038FF3aDAB66BE987` 2,400 B (22:43:48), premium 0 bps (22:44:55); Uniswap V2 pair `0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc` 11,293 B (22:43:49); Solo Margin `0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e` 16,851 B (22:43:49); DssFlash `0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA` 6,740 B (22:43:49), `flashFee(DAI,1e18)`=0 (22:45:17), `maxFlashLoan(DAI)`=500,000,000 DAI (22:45:17); Balancer V3 Vault `0xbA1333333333a1BA1108E8412f11850A5C319bA9` 24,538 B (22:43:50); PancakeSwap V2 pair `0x2E8135bE71230c6B1B4045696d41C09Db0414226` 11,296 B (22:43:50); PancakeSwap V3 pool `0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36` 22,962 B (22:43:50), fee()=500 = 5 bps (22:44:55); DODO pool `0x3058EF90929cb8180174D74C507176ccA6835D73` 45 B (22:43:51); Fluid `0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882` 2,179 B (22:43:51); V4 PoolManager `0x000000000004444c5dc75cB358380D2e3dE08A90` 24,009 B (22:43:46).
- **Base, block 74,521,304, `base-rpc.publicnode.com`:** Aave Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` 1,933 B (22:43:59), premium 5 bps (22:44:02); Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8` 24,512 B (22:43:59), fee 0 (22:44:02); Morpho 15,623 B (22:43:59); Comet `0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf` 1,878 B (22:44:00); Euler EVault `0xC64FD6138f980a5587412dAC75E04363046aE32E` 366 B (22:44:00); Uniswap V2 pair `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C` 11,293 B (22:44:00); Balancer V3 Vault 24,538 B (22:44:01); V4 PoolManager `0x498581fF718922c3f8e6A244956aF099B2652b2b` 24,009 B (22:43:58).
- **Arbitrum One, block 536,207,291, `arbitrum-rpc.publicnode.com`:** Aave Pool `0x794a61358D6845594F94dc1DB02A252b5b4814aD` 2,400 B, premium 5 bps (22:44:08); Balancer V2 Vault 24,512 B, fee 0 (22:44:09); Balancer V3 Vault 24,538 B; Uniswap V3 WETH/USDC pool `0xC6962004f452bE9203591991D15f6b388e09E8D0` 22,142 B, fee 5 bps (22:44:09); Morpho candidate 15,582 B (22:44:07); V4 candidate 24,009 B (22:44:05).

## 5. Round-trip proof rule

**The second leg must repay the flash loan and its fee inside the same callback or the whole call reverts by name.**

- **Guard in code:** `UniversalLiquidatorBase._settleRoutePlan` in `contracts/FlashLiquidator.sol` (settlement runs from `UniversalCallbacks._close` inside each provider callback, before the callback returns). It checks `if (returned < q.minOut) revert NotProfitable(returned, q.minOut);` (line 1263), `if (returned < required) revert NotProfitable(returned, required);` (line 1269), and `if (available < owed) revert NotProfitable(available, owed);` (line 1273). The liquidation route uses `_settleLiquidationPlan`, which checks `if (available < owed) revert RepayShortfall(available, owed);` (line 1312) and then the profit floor. `execute(Route)` binds the callback with `pending = keccak256(abi.encode(route))` and reverts `NotPending` if the provider returns without consuming it.
- **Why the whole call reverts:** the check and the repayment happen inside the provider's callback in the same transaction. A revert in the callback propagates through the flash lender and unwinds the loan, the legs and the repayment; no short route can settle. A shortfall is a named error (`NotProfitable(uint256 available, uint256 required)` or `RepayShortfall(uint256 available, uint256 required)`), not a bare token transfer failure.
- **Test that proves it:** `contracts/test/UniversalLiquidation.t.sol :: testSwapBelowPrincipalRefusedWithRepayShortfall` (line 683) sets the swap output below principal plus fee and asserts the revert selector is `UniversalLiquidatorBase.RepayShortfall.selector`. `contracts/test/FlashLiquidator.t.sol :: testMinOutRevertRollsBackEverything` (line 699) swaps for less than the loan needs and asserts the whole transaction reverts with no trace: pool not called, no debt moved to the pool, owner paid nothing, contract keeps nothing. `contracts/test/FlashLiquidator.t.sol :: testCappedPositionWhoseSwapCannotCoverPrincipalAndFeeRevertsWithTheNamedReason` (line 982) asserts the named `RepayShortfall(available, required)` and that the Vault stays unpaid. `contracts/test/UniversalLiquidation.t.sol :: testRouteMinProfitIsASecondFloor` (line 694) asserts `NotProfitable` when the route net is below the floor.
- **Live mainnet contract:** the live 7,678-byte mainnet contract has no arbitrage entry point (legacy `liquidate()` only, Balancer V2 path). The guard and tests above are in the repo's universal source; the live contract's settlement is the older callback shape described in docs/UNIVERSAL-CONTRACT.md line 80.

## 6. Optimal size

**Rule:** the loan amount `L` is chosen to maximise net after the flash fee and price impact from measured pool depth, over `L > 0`; there is no fixed cap.

```text
L_star = argmax over L > 0, L feasible, of
  [ gap_usd(L) - flash_lender_fee_usd(L) - sum_swap_fees_usd(L)
    - price_impact_usd(L) - l2_l1_data_fee_usd - base_fee_usd(L) - priority_fee_bid_usd(L) ]
```

- `L` must not exceed the lender's measured available liquidity for the borrowed asset.
- `L` must stay within the measured pool depth of every leg; price impact is computed from measured pool state, not assumed to be zero. The fee on each leg and the flash fee grow with `L`; measured pool depth supplies the price-impact curve.
- Policy and contract caps (`maxLoan`, `maxDebtToCoverUsd`, the auto trade cap) are safety limits, not the optimum. If the argmax is at or above a cap, the route is reported as capped, not as optimal.
### 6.1 Implementation (m348)

**Code:** `src/arb-size.ts` exports `optimiseArbSize(input)`, which implements the argmax above. Pinned tests: `tests/arb-size.test.ts` (the argmax, the decomposition, depth and fee sensitivity, caps and failures, the pool-read list and reader) and `tests/arbitrage-definition.test.ts` (this definition). `src/arbitrage.ts computeArbNet` still evaluates a caller-supplied size; it is not the optimiser.

- **Terms at one size:** the result carries the eight definition terms plus `price_impact_usd`, the section 6 term computed from measured pool state (in a live single-size quote, impact sits inside `gross_output_usd`). `net_usd` is the signed sum of all nine terms, and equals `(leg2 out - loan - flash fee) in USD - l2_l1_data_fee_usd - base_fee_usd - priority_fee_bid_usd`. `isArbitrage` is `net_usd > 0`, so dust counts as profit.
- **Pool state:** each leg is simulated with the pool's own measured state through `quoteV3` in `src/v3-math.ts`: `slot0().sqrtPriceX96`, `liquidity()`, `fee()`, `token0()`, `token1()` and `decimals()` for both tokens. Measured pool depth is the input-side virtual reserve of the active range: token0 reserve = `liquidity / sqrtPrice`, token1 reserve = `liquidity x sqrtPrice`. Leg 1's input must stay within leg 1 depth and its output within leg 2's input depth; the lender limit is the measured available liquidity for the loan asset.
- **Search:** net(L) is concave on in-range constant-product state (concave output, linear costs), so ternary search finds the peak; ties pick the smaller L. The feasible range starts at the smallest L with positive output on both legs and ends at the smallest of the measured lender limit and the two measured pool-depth limits. No fixed cap bounds the search.
- **Fees:** the flash fee is `ceil(L x feeBps / 10 000)` in raw loan units with the lender's measured bps; each leg's swap fee is the pool's measured `fee()`; `base_fee_usd` and `priority_fee_bid_usd` are the measured gas costs supplied by the caller, and `l2_l1_data_fee_usd` is the measured data fee.
- **Safety caps:** `safetyCapsUsd` (for example `maxLoan`, `maxDebtToCoverUsd`, the auto trade cap) never truncate the search. If L_star in USD is at or above the smallest cap, the result is `verdict: 'capped'` with `capUsd` set, not `optimal`.
- **Refusals:** zero active liquidity, zero lender liquidity, no feasible size, a failed read, a zero output, a missing USD price or a route that does not repay the same loan asset is `FAILED` with a reason, or a thrown validation error, never a zero net and never a free leg.

**Pool reads it needs (per leg pool, at one pinned block):**

| Read | Returns | Used for |
| --- | --- | --- |
| `slot0()` | `sqrtPriceX96` (and `tick`) | Spot price of the pair and the virtual reserve of each side; `tick` is the start of a tick-crossing check |
| `liquidity()` | uint128 in-range liquidity | Measured pool depth (virtual reserves) and the price-impact curve; zero is refused |
| `fee()` | uint24 fee in millionths | Swap fee on each leg |
| `token0()` | address | Token order to set `zeroForOne` |
| `token1()` | address | Token order to set `zeroForOne` |
| `decimals()` | uint8 | Raw-unit to USD conversion and raw-unit depth comparison; called on token0 and token1 |

`readArbPoolDepth` in `src/arb-size.ts` makes exactly these reads and returns `FAILED` on any failure, zero liquidity or missing USD price. USD token prices are not pool reads: the oracle or market supplies them with source and PT read time.

**Extra reads when a swap would cross an initialized tick:** within the active range the virtual reserve is the exact depth; across ticks the liquidity changes. To bound L to the next initialized tick or model the liquidity change, the optimiser needs `slot0().tick`, `tickSpacing()`, `tickBitmap(int16)` and `ticks(int24)`. These are listed in `ARB_POOL_DEPTH_READS_TICK_CROSSING` and read by `readArbTickBound` in `src/arb-size.ts`; the read-only `scripts/arbitrage-scan.ts` wires the optimiser at the pinned block and refuses a size that would cross the next initialized tick.

**Lender capacity read (for `lenderAvailableRaw`, by provider id):** Aave V3 Pool and batch (1, 12): `Pool.getReserveData(asset).aTokenAddress`, then `IERC20(asset).balanceOf(aToken)`. Spark Pool (7): the same reserve-data read on Spark. Maker DssFlash (11): ERC-3156 `maxFlashLoan(asset)`. Balancer V2, Euler, Balancer V3, DODO, Fluid (2, 6, 13, 17, 18) and Morpho Blue (3): `IERC20(asset).balanceOf(lenderAddress)`. Uniswap V3 and PancakeSwap V3 pools (4, 16): `IERC20(asset).balanceOf(pool)` and `pool.liquidity()`. Uniswap V2 and PancakeSwap V2 pairs (8, 15): `IERC20(asset).balanceOf(pair)` and `pair.getReserves()`. Uniswap V4 PoolManager (14): `IERC20(asset).balanceOf(PoolManager)`. Compound V3 Comet, Equalizer and dYdX Solo Margin (5, 9, 10): none, no flash lender today. The exact list is `ARB_LENDER_CAPACITY_READS` in `src/arb-size.ts`.

## 6a. Code paths that implement this definition

- `src/arb-heartbeat.ts` — the all-venue, all-pair heartbeat: canonical eight-term
  net, same-chain price comparison, profitable-route evaluation and unsigned
  `FlashLiquidator.execute(Route)` plan builder. It points at this file through
  `ARBITRAGE_DEFINITION_PATH` and lists the same eight required terms.
- `scripts/arb-heartbeat.ts` (`npm run arb:heartbeat`) — the live read-only probe.
- `src/arbitrage.ts` — the shared quote engine, route builder and send gate.
- `docs/VOCABULARY.md` rows 61-65 and `docs/GLOSSARY.md` — the terms arbitrage,
  price discrepancy, price heartbeat, venue and executable route.
- `tests/arb-heartbeat.test.ts` — the consistency tests for this definition and
  the heartbeat rules.

## 7. Pinned test and evidence rules

`tests/arbitrage-definition.test.ts` is the pinned test for this definition. It fails if:

- the definition drops any cost term (`gross_output_usd`, `input_usd`, `flash_lender_fee_usd`, `swap_fee_leg_1_usd`, `swap_fee_leg_2_usd`, `l2_l1_data_fee_usd`, `base_fee_usd`, `priority_fee_bid_usd`) from the machine file, the prose formula or the term table;
- the profit rule stops being `net_usd > 0` with dust counted and no profit floor above zero, or any of the four exclusions is dropped;
- a lender fee drifts from the cited source: the cited claim in `docs/canon/claims.md` must still exist with the cited text, URL and PT read time; a fixed bps must still match its cited percentage/bps text; a live read must still match its raw value and conversion; an UNKNOWN fee must still cite a claim that says the fee is not stated (or not a flash lender);
- a chain or venue row loses evidence: each chain row needs block/slot, block hash or genesis, host and PT read time; each venue needs name, version, router address plus its on-chain code read, or an explicit UNKNOWN/NONE_ONCHAIN reason plus supporting on-chain reads, and a reachability statement plus a new-contract statement; every EVM venue address must be a full 40-hex address with a positive code-byte read; every lender must mark each of Ethereum, Base and Arbitrum either live with code evidence or UNKNOWN with a reason;
- the round-trip guard symbols, checks or named tests disappear from `contracts/FlashLiquidator.sol` or the test files;
- the optimal-size rule loses "maximise net", flash fee, price impact, measured pool depth or "no fixed cap";
- the prose document drops a term, exclusion, chain, venue, lender, fee source URL or PT read time that the machine file pins.

Every number carries its source and PT read time; FAILED and UNKNOWN stay as such. No deploy, send or key read was done for this definition. The live reads are one point in time at the pinned block and do not prove future fees, pool depth or block state.
