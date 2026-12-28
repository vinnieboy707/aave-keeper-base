# Lender rules, pair list and rule-filtered scan

Read-only scan of Ethereum mainnet, Base and Arbitrum One for every flash-lender provider id the contract wires and every pair already measured for the venue matrix and allowed swap paths. Generated at **2026-12-27 20:49:51 PST** by `npx tsx scripts/lender-pair-scan.ts` (npm script `npm run scan:lenders`). The generated data is `data/lender-pair-rules-2026-12-28.json`.

Nothing in this scan signs, sends, reads a key or changes a contract: it uses `eth_call` and `eth_blockNumber` at the latest block per chain. Every lender row, instance, token capacity and pair row in the JSON carries its own source string and California read time. A failed read is `FAILED` with its reason and is never shown as zero; a rejected lender row carries a reason.

## Sources

| Source | What it gives | Read time (PT) |
| --- | --- | --- |
| `npx tsx scripts/lender-pair-scan.ts` (this run) | live `eth_blockNumber`, `eth_call` fee and token-balance reads, oracle prices | 2026-12-27 20:49:51 PST |
| Ethereum mainnet (1) head | block 26726528, host `ethereum-rpc.publicnode.com` | 2026-12-27 20:46:52 PST |
| Base (8453) head | block 76214410, host `base.drpc.org` | 2026-12-27 20:47:37 PST |
| Arbitrum One (42161) head | block 537342895, host `arb1.arbitrum.io` | 2026-12-27 20:49:34 PST |
| `data/lender-chain-matrix.json` | 18 provider document rules, doc URLs and prior fee reads | 2026-12-25 21:01 PST |
| `data/flash-lender-charts.json` | callback shape per provider id | 2026-12-25 21:01 PST |
| `data/venue-matrix-2026-12-28.json` | 173 venue rows with pool fee and source | 2026-12-28 file, row read times in JSON |
| `data/ethereum-venue-fees-2026-12-21.json`, `data/arbitrum-venue-fees-2026-12-21.json` | allowed-path Uniswap V3 pools, block and liquidity | 2026-12-21 (read_pt in each file) |
| `data/base-venues.json` | Base Uniswap V3 allowed-path pools | read_pt in file |
| `contracts/FlashLiquidator.sol`, `config/chains/*.json` | provider ids 1 to 18, chain enabled ids and evidence addresses | repo files |

## The 18 provider ids and their rules

A provider enters a chain ranking only when all of these hold: the contract wires its id, the chain config enables it, its document rule supports the chain, the fee is known or measured, and a live read shows at least the $10000 scan notional of a pair asset (or the exact notional of the debt asset in the per-pair scan). Every other row is rejected with a named reason.

| id | Provider | Status | Chains in docs | Fee formula (doc) | Callback in contract | Contract path | Doc source and read time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool (flashLoanSimple) | supported | ethereum, base, arbitrum | 5 bps = 0.05% at deployment; governance can change it. Live FLASHLOAN_PREMIUM_TOTAL 5 on mainnet, Base and Arbitrum at 2026-12-25 11:40 PST (N15-2). | `executeOperation(address,uint256,uint256,address,bytes)` | contracts/FlashLiquidator.sol — executeOperation | [doc](https://aave.com/docs/aave-v3/guides/flash-loans) read 2026-12-24 05:06:47 PST |
| 2 | Balancer V2 Vault | supported | ethereum, base, arbitrum | 0 bps (doc quote above, L01-1). Live collector getFlashLoanFeePercentage 0 on mainnet, Base and Arbitrum at 2026-12-25 11:40 PST (N15-3). | `receiveFlashLoan(address[],uint256[],uint256[],bytes)` | contracts/FlashLiquidator.sol — receiveFlashLoan | [doc](https://docs-v2.balancer.fi/reference/contracts/flash-loans.html) read 2026-12-24 05:06:43 PST |
| 3 | Morpho Blue | supported | ethereum, base | 0 bps: Morpho docs state "`flashFee` is zero." (https://docs.morpho.org/developers/contracts/blue, read 2026-12-25 21:01 PST). Morpho Blue code is present at address-see-JSON on Ethereum (15,623 B, block 26,712,302) and Base (15,623 B, block 75,354,381), read 2026-12-25 21:00:51 PST. Contract repays exactly assets and approves exactly that, then revokes. | `onMorphoFlashLoan(uint256,bytes)` | contracts/FlashLiquidator.sol — onMorphoFlashLoan | [doc](https://docs.morpho.org/learn/concepts/flashloans/) read 2026-12-24 05:06:44 PST |
| 4 | Uniswap V3 pool | supported | ethereum, base, arbitrum | NOT STATED as bps on the flash page; the pool passes fee0/fee1 from its own fee tier. Live WETH/USDC 0.05% pool fee() = 500 = 5 bps at 2026-12-25 11:40 PST (N15-3). | `uniswapV3FlashCallback(uint256,uint256,bytes)` | contracts/FlashLiquidator.sol — uniswapV3FlashCallback | [doc](https://developers.uniswap.org/docs/protocols/v3/guides/flash-swaps/getting-started) read 2026-12-24 05:06:48 PST |
| 5 | Compound V3 Comet | not_a_lender — Compound V3 Comet docs show no flashLoan function; not a flash lender | ethereum, base | NOT A FLASH LENDER (L04-1); no fee exists to price. | `onFlashLoan(address,address,uint256,uint256,bytes) wired for ERC-3156 lenders only` | contracts/FlashLiquidator.sol — onFlashLoan | [doc](https://docs.compound.xyz/) read 2026-12-24 05:06:45 PST |
| 6 | Euler V2 EVault | supported | ethereum, base | 0 bps built-in; hook-dependent: Euler whitepaper says "Normally the `flashLoan` function takes no fee. However, a hook can enforce a certain percentage of the flash loan is paid as a fee prior to allowing the loan to proceed." (https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md, read 2026-12-25 21:01 PST). No global fee getter exists. EVault implementation code is present on Ethereum address-see-JSON (23,147 B, block 26,712,302) and Base address-see-JSON (23,147 B, block 75,354,572); Ethereum sample vault address-see-JSON hookConfig() = (0x0, 0), no hook fee, read 2026-12-25 21:00:51 PST. A nonzero hook fee makes the vault reject repayment atomically. | `onFlashLoan(bytes)` | contracts/FlashLiquidator.sol — onFlashLoan | [doc](https://docs.euler.finance/build/evk/interacting-with-vaults/) read 2026-12-24 05:06:46 PST |
| 7 | Spark Pool | supported | ethereum | Governance-set bps via updateFlashloanPremiumTotal; waived for FLASH_BORROWER_ROLE on multi-asset flashLoan, never on flashLoanSimple. Live FLASHLOAN_PREMIUM_TOTAL 0 on mainnet at 2026-12-25 11:40 PST (N15-3). | `executeOperation(address[],uint256[],uint256[],address,bytes)` | contracts/FlashLiquidator.sol — executeOperation | [doc](https://docs.spark.finance/dev/sparklend/features/flash-loans) read 2026-12-24 05:06:47 PST |
| 8 | Uniswap V2 pair | supported | ethereum, base | 30 bps LP fee (about 30.09 bps direct repayment); contract _v2Fee default bps = 30 with owner override setV2Fee (1 to 1000 bps). Cited U05-1/U05-2, read 2026-12-23 15:35:57 PST. | `uniswapV2Call(address,uint256,uint256,bytes)` | contracts/FlashLiquidator.sol — _v2Fee | [doc](https://developers.uniswap.org/docs/protocols/v2/guides/flash-swaps) read 2026-12-24 05:06:49 PST |
| 9 | Equalizer | supported | none | NOT STATED; no flash-loan fee or cap in the docs (L09-1). No verified deployment on any chain. | `onFlashLoan(address,address,uint256,uint256,bytes) wired for ERC-3156 lenders only` | contracts/FlashLiquidator.sol — onFlashLoan | [doc](https://docs.equalizer.exchange/) read 2026-12-24 05:06:51 PST |
| 10 | dYdX Solo Margin | refused — contracts/FlashLiquidator.sol reverts UnsupportedProvider(10); Solo markets are closing and not lendable | ethereum | NOT STATED (L11-1); markets are closing and not lendable. Contract adds 2 wei of rounding headroom, which is not a vendor fee. | `callFunction(address,Info,bytes)` | contracts/FlashLiquidator.sol — callFunction | [doc](https://docs.dydx.xyz/) read 2026-12-24 05:06:52 PST |
| 11 | Maker / Sky DssFlash | supported | ethereum | ERC-3156 flashFee(token, amount) = toll in wad; live flashFee(DAI, 1e18) = 0 wei at 2026-12-25 11:40 PST (N15-3). toll() call FAILED (execution reverted on eth_call), so the general toll value is UNKNOWN, not zero. maxFlashLoan(DAI) = 500,000,000 DAI. | `onFlashLoan(address,address,uint256,uint256,bytes)` | contracts/FlashLiquidator.sol — onFlashLoan | [doc](https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/) read 2026-12-24 05:06:51 PST |
| 12 | Aave V3 Pool (batch flashLoan) | supported | ethereum, base, arbitrum | 5 bps on all three pools at 2026-12-25 11:40 PST; FLASHLOAN_PREMIUM_TO_PROTOCOL() = 10000 bps (100% protocol share) on mainnet and Base today (N15-2). The doc's zero protocol share is the initialization value, not today's value. | `executeOperation(address[],uint256[],uint256[],address,bytes)` | contracts/FlashLiquidator.sol — executeOperation | [doc](https://aave.com/docs/aave-v3/guides/flash-loans) read 2026-12-24 05:06:47 PST |
| 13 | Balancer V3 Vault | supported | ethereum, base, arbitrum | 0 bps: Balancer docs state "Another potential source of Protocol Fees is from interest on Flash Loans. They are currently disabled to encourage developers to build on Balancer." (https://docs.balancer.fi/concepts/governance/protocol-fees.html, read 2026-12-25 21:01 PST). Vault address-see-JSON code is present on Ethereum (24,538 B, block 26,712,302), Base (24,538 B, block 75,354,381) and Arbitrum (24,538 B, block 536,780,135), read 2026-12-25 21:00:51 PST; the Vault and ProtocolFeeController ABI have no flash loan fee getter (fee-free by design). Contract passes fee 0 and settles amount. | `onBalancerV3FlashLoan(bytes)` | contracts/FlashLiquidator.sol — onBalancerV3FlashLoan | [doc](https://docs.balancer.fi/concepts/vault/flash-loans.html) read 2026-12-24 05:06:44 PST |
| 14 | Uniswap V4 PoolManager | supported | ethereum, base | 0 bps: Uniswap v4 flash accounting resolves every delta to zero with no loan fee; the OpenZeppelin Uniswap v4 Core Audit states "One consequence of the flash accounting mechanism is free flash loans." (https://github.com/Uniswap/v4-core/blob/main/docs/security/audits/OpenZeppelin_audit_core.pdf, read 2026-12-25 21:01 PST). PoolManager code is present on Ethereum address-see-JSON (24,009 B, block 26,712,302) and Base address-see-JSON (24,009 B, block 75,354,381), read 2026-12-25 21:00:51 PST. Swap-leg LP fee is dynamic per pool 0% to 100% in 0.0001% steps (U04B-1, read 2026-12-23 15:36:25 PST); contract passes fee 0 on the loan. | `unlockCallback(bytes)` | contracts/FlashLiquidator.sol — unlockCallback | [doc](https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting) read 2026-12-24 05:06:50 PST |
| 15 | PancakeSwap V2 pair | supported | ethereum | 25 bps fixed (0.17% LP, 0.0225% treasury, 0.0575% CAKE buyback), L14-1. Contract _v2Fee default 25 bps; owner can override setV2Fee. | `pancakeCall(address,uint256,uint256,bytes)` | contracts/FlashLiquidator.sol — pancakeCall | [doc](https://docs.pancake.xyz/trade/pancake-exchange/trade) read 2026-12-24 05:06:52 PST |
| 16 | PancakeSwap V3 pool | supported | ethereum | Fee tiers 100/500/2500/10000. Live WETH/USDC 0.05% pool fee() = 500 = 5 bps at 2026-12-25 11:40 PST (N15-3). | `pancakeV3FlashCallback(uint256,uint256,bytes)` | contracts/FlashLiquidator.sol — pancakeV3FlashCallback | [doc](https://docs.pancake.xyz/trading-tools/building-trading-agents-on-pancake-v3) read 2026-12-24 05:06:53 PST |
| 17 | DODO pool | supported | ethereum | Variable preview transaction fee, no fixed bps: DODO docs state "It will use the preview transaction fee as the flashloan fee, and no other fees will be charged in other situations." (https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan, read 2026-12-25 21:01 PST). DODO pool address-see-JSON is a 45-byte proxy at Ethereum block 26,712,302 to implementation address-see-JSON (18,094 B), read 2026-12-25 21:00:51 PST; the preview fee depends on pool state, so no fixed number is recorded. Contract passes fee 0 and repays the borrowed base or quote amount; a nonzero preview fee makes the pool's own loss check revert. | `DVMFlashLoanCall / DPPFlashLoanCall / DSPFlashLoanCall` | contracts/FlashLiquidator.sol — _dodoFlashLoan | [doc](https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan) read 2026-12-24 05:06:54 PST |
| 18 | Fluid / Instadapp | supported | ethereum | 5 bps for route 9: live Ethereum calls at block 26,712,302 read InstaFeeBPS() = 5 and calculateFeeBPS(9, address-see-JSON) = 5 on aggregator address-see-JSON (ethereum-rpc.publicnode.com, read 2026-12-25 21:00:51 PST). The Etherscan verified implementation address-see-JSON shows route 9 reads Aave V3 FLASHLOAN_PREMIUM_TOTAL and applies InstaFeeBPS as the floor for non-whitelisted accounts (source read 2026-12-25 21:01 PST); Instadapp docs state the flash loan plus fee must be returned (https://docs.instadapp.io/flashloan/contracts, read 2026-12-25 21:01 PST). Contract takes premiums[0] from the callback and transfers owed to the aggregator (_pulls false); route is fixed to 9. | `executeOperation(address[],uint256[],uint256[],address,bytes)` | contracts/FlashLiquidator.sol — executeOperation | [doc](https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html) read 2026-12-24 05:06:55 PST |

## Live lender count per chain

### Ethereum mainnet (1)

Read at block 26726528 on `ethereum-rpc.publicnode.com`, 2026-12-27 20:46:52 PST. Enabled provider ids in `config/chains/ethereum.json`: 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18. Eligible live lenders: **13**; rejected rows with reasons: 5. Source: `data/lender-pair-rules-2026-12-28.json` chains.ethereum.lenderRows.

| id | Lender | Live fee (bps) | Instances read | Eligible |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool (flashLoanSimple) | 5 | 1 | yes |
| 2 | Balancer V2 Vault | 0 | 1 | yes |
| 3 | Morpho Blue | 0 | 1 | yes |
| 4 | Uniswap V3 pool | 1, 5, 30, 100 | 34 | yes |
| 6 | Euler V2 EVault | 0 | 1 | yes |
| 7 | Spark Pool | 0 | 1 | yes |
| 8 | Uniswap V2 pair | 30 | 10 | yes |
| 11 | Maker / Sky DssFlash | 0 | 1 | yes |
| 12 | Aave V3 Pool (batch flashLoan) | 5 | 1 | yes |
| 13 | Balancer V3 Vault | 0 | 1 | yes |
| 14 | Uniswap V4 PoolManager | 0 | 1 | yes |
| 15 | PancakeSwap V2 pair | 25 | 1 | yes |
| 16 | PancakeSwap V3 pool | 1, 5, 25, 100 | 9 | yes |

Rejected rows (not silently dropped):

| id | Lender | Reason |
| --- | --- | --- |
| 5 | Compound V3 Comet | Compound V3 Comet docs show no flashLoan function; not a flash lender |
| 9 | Equalizer | provider 9 is not enabled in config/chains/ethereum.json |
| 10 | dYdX Solo Margin | contracts/FlashLiquidator.sol reverts UnsupportedProvider(10); Solo markets are closing and not lendable |
| 17 | DODO pool | DODO pool fee is not known or measured on ethereum |
| 18 | Fluid / Instadapp | Fluid / Instadapp holds less than the $10000 notional of every pair asset on ethereum |

### Base (8453)

Read at block 76214410 on `base.drpc.org`, 2026-12-27 20:47:37 PST. Enabled provider ids in `config/chains/base.json`: 1, 2, 3, 4, 5, 6, 8, 12, 13, 14. Eligible live lenders: **8**; rejected rows with reasons: 10. Source: `data/lender-pair-rules-2026-12-28.json` chains.base.lenderRows.

| id | Lender | Live fee (bps) | Instances read | Eligible |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool (flashLoanSimple) | 5 | 1 | yes |
| 2 | Balancer V2 Vault | 0 | 1 | yes |
| 3 | Morpho Blue | 0 | 1 | yes |
| 4 | Uniswap V3 pool | 1, 5, 30, 100 | 23 | yes |
| 6 | Euler V2 EVault | 0 | 1 | yes |
| 8 | Uniswap V2 pair | 30 | 6 | yes |
| 12 | Aave V3 Pool (batch flashLoan) | 5 | 1 | yes |
| 14 | Uniswap V4 PoolManager | 0 | 1 | yes |

Rejected rows (not silently dropped):

| id | Lender | Reason |
| --- | --- | --- |
| 5 | Compound V3 Comet | Compound V3 Comet docs show no flashLoan function; not a flash lender |
| 7 | Spark Pool | provider 7 is not enabled in config/chains/base.json |
| 9 | Equalizer | provider 9 is not enabled in config/chains/base.json |
| 10 | dYdX Solo Margin | contracts/FlashLiquidator.sol reverts UnsupportedProvider(10); Solo markets are closing and not lendable |
| 11 | Maker / Sky DssFlash | provider 11 is not enabled in config/chains/base.json |
| 13 | Balancer V3 Vault | Balancer V3 Vault holds less than the $10000 notional of every pair asset on base |
| 15 | PancakeSwap V2 pair | provider 15 is not enabled in config/chains/base.json |
| 16 | PancakeSwap V3 pool | provider 16 is not enabled in config/chains/base.json |
| 17 | DODO pool | provider 17 is not enabled in config/chains/base.json |
| 18 | Fluid / Instadapp | provider 18 is not enabled in config/chains/base.json |

### Arbitrum One (42161)

Read at block 537342895 on `arb1.arbitrum.io`, 2026-12-27 20:49:34 PST. Enabled provider ids in `config/chains/arbitrum.json`: 1, 2, 4, 12, 13. Eligible live lenders: **5**; rejected rows with reasons: 13. Source: `data/lender-pair-rules-2026-12-28.json` chains.arbitrum.lenderRows.

| id | Lender | Live fee (bps) | Instances read | Eligible |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool (flashLoanSimple) | 5 | 1 | yes |
| 2 | Balancer V2 Vault | 0 | 1 | yes |
| 4 | Uniswap V3 pool | 1, 5, 30, 100 | 23 | yes |
| 12 | Aave V3 Pool (batch flashLoan) | 5 | 1 | yes |
| 13 | Balancer V3 Vault | 0 | 1 | yes |

Rejected rows (not silently dropped):

| id | Lender | Reason |
| --- | --- | --- |
| 3 | Morpho Blue | provider 3 is not enabled in config/chains/arbitrum.json |
| 5 | Compound V3 Comet | Compound V3 Comet docs show no flashLoan function; not a flash lender |
| 6 | Euler V2 EVault | provider 6 is not enabled in config/chains/arbitrum.json |
| 7 | Spark Pool | provider 7 is not enabled in config/chains/arbitrum.json |
| 8 | Uniswap V2 pair | provider 8 is not enabled in config/chains/arbitrum.json |
| 9 | Equalizer | provider 9 is not enabled in config/chains/arbitrum.json |
| 10 | dYdX Solo Margin | contracts/FlashLiquidator.sol reverts UnsupportedProvider(10); Solo markets are closing and not lendable |
| 11 | Maker / Sky DssFlash | provider 11 is not enabled in config/chains/arbitrum.json |
| 14 | Uniswap V4 PoolManager | provider 14 is not enabled in config/chains/arbitrum.json |
| 15 | PancakeSwap V2 pair | provider 15 is not enabled in config/chains/arbitrum.json |
| 16 | PancakeSwap V3 pool | provider 16 is not enabled in config/chains/arbitrum.json |
| 17 | DODO pool | provider 17 is not enabled in config/chains/arbitrum.json |
| 18 | Fluid / Instadapp | provider 18 is not enabled in config/chains/arbitrum.json |

## Pair counts per chain

Pair rows come from the venue matrix live reads plus the allowed-path pool files, deduped by chain and pool address. Each row stores chain, venue, pair, token addresses, pool, fee, liquidity where measured, source and California read time.

| Chain | Pairs | Venues | Lenders with at least one candidate |
| --- | --- | --- | --- |
| Ethereum mainnet (1) | 47 | 10 | 13 |
| Base (8453) | 41 | 14 | 8 |
| Arbitrum One (42161) | 36 | 10 | 5 |
| **Total** | **124** | — | — |

Pairs by venue and chain:

| Chain | Venue | Pairs |
| --- | --- | --- |
| ethereum | Uniswap V3 0.3% | 9 |
| ethereum | Uniswap V3 allowed path | 10 |
| ethereum | PancakeSwap V3 0.05% | 3 |
| ethereum | Uniswap V3 0.05% | 6 |
| ethereum | PancakeSwap V3 0.01% | 3 |
| ethereum | SushiSwap V2 0.3% | 4 |
| ethereum | Uniswap V3 0.01% | 4 |
| ethereum | Uniswap V3 1% | 5 |
| ethereum | PancakeSwap V3 0.25% | 2 |
| ethereum | PancakeSwap V3 1% | 1 |
| base | Aerodrome Slipstream tickSpacing 1 | 3 |
| base | PancakeSwap V3 0.05% | 4 |
| base | Uniswap V3 0.3% | 4 |
| base | Uniswap V3 1% | 3 |
| base | Uniswap V3 allowed path | 11 |
| base | Aerodrome Slipstream tickSpacing 2000 | 2 |
| base | Aerodrome Slipstream tickSpacing 100 | 2 |
| base | PancakeSwap V3 0.25% | 2 |
| base | PancakeSwap V3 0.01% | 2 |
| base | Uniswap V3 0.01% | 2 |
| base | Uniswap V3 0.05% | 3 |
| base | Aerodrome Slipstream tickSpacing 200 | 1 |
| base | Aerodrome Slipstream tickSpacing 50 | 1 |
| base | PancakeSwap V3 1% | 1 |
| arbitrum | PancakeSwap V3 0.05% | 3 |
| arbitrum | SushiSwap V2 0.3% | 4 |
| arbitrum | Uniswap V3 0.3% | 7 |
| arbitrum | Uniswap V3 0.05% | 6 |
| arbitrum | Uniswap V3 allowed path | 3 |
| arbitrum | PancakeSwap V3 0.01% | 3 |
| arbitrum | Uniswap V3 0.01% | 4 |
| arbitrum | Uniswap V3 1% | 3 |
| arbitrum | PancakeSwap V3 0.25% | 2 |
| arbitrum | PancakeSwap V3 1% | 1 |

Pair directions eligible and rejected per lender across all three chains (one pair = one direction; 248 pair-directions in total):

| id | Lender | Eligible pair-directions | Rejected pair-directions |
| --- | --- | --- | --- |
| 1 | Aave V3 Pool (flashLoanSimple) | 248 | 0 |
| 2 | Balancer V2 Vault | 159 | 89 |
| 3 | Morpho Blue | 165 | 83 |
| 4 | Uniswap V3 pool | 244 | 4 |
| 5 | Compound V3 Comet | 0 | 248 |
| 6 | Euler V2 EVault | 39 | 209 |
| 7 | Spark Pool | 85 | 163 |
| 8 | Uniswap V2 pair | 108 | 140 |
| 9 | Equalizer | 0 | 248 |
| 10 | dYdX Solo Margin | 0 | 248 |
| 11 | Maker / Sky DssFlash | 6 | 242 |
| 12 | Aave V3 Pool (batch flashLoan) | 248 | 0 |
| 13 | Balancer V3 Vault | 27 | 221 |
| 14 | Uniswap V4 PoolManager | 169 | 79 |
| 15 | PancakeSwap V2 pair | 55 | 193 |
| 16 | PancakeSwap V3 pool | 61 | 187 |
| 17 | DODO pool | 0 | 248 |
| 18 | Fluid / Instadapp | 0 | 248 |

## Rule-filtered scan

Every pair is scanned in both directions against every lender row on its chain: **248** pair-directions, **248** pair-direction rows evaluated, **1614** lender candidates eligible, **2850** lender rows rejected with a reason. A combination that fails a rule (refused provider, non-lender, not enabled on the chain, unknown fee, unsupported asset, hooked Euler vault with unknown fee, live capacity below the notional) is dropped from the candidates and recorded in that direction's `rejected` list. Candidates are ranked by fee, then live capacity, then name. `netBps = -(lender fee + venue fee)` and `netUsd = -(fee bps / 10,000) * notional`; at the $10000 scan notional a negative net is the cost of funding the swap, not profit.

### Worked example: ethereum WETH/USDC (Uniswap V3 0.05%, pool `address-see-JSON`, venue fee 5 bps)

Source: `data/lender-pair-rules-2026-12-28.json` scan.workedExample; pair read 2026-12-27 17:57:07 PST; notional $10000.

Direction `WETH->USDC` (debt asset WETH):

| Rank | id | Lender | Lender fee (bps) | Venue fee (bps) | Net (bps) | Net USD | Live capacity USD |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 7 | Spark Pool | 0 | 5 | -5 | -5 | 226198386.315 |
| 2 | 3 | Morpho Blue | 0 | 5 | -5 | -5 | 36888131.8216 |
| 3 | 2 | Balancer V2 Vault | 0 | 5 | -5 | -5 | 1896228.4721 |
| 4 | 14 | Uniswap V4 PoolManager | 0 | 5 | -5 | -5 | 861385.5619 |
| 5 | 6 | Euler V2 EVault | 0 | 5 | -5 | -5 | 174477.1547 |
| 6 | 13 | Balancer V3 Vault | 0 | 5 | -5 | -5 | 20424.5 |
| 7 | 4 | Uniswap V3 pool | 1 | 5 | -6 | -5.999999999999999 | 2608229.443 |
| 8 | 16 | PancakeSwap V3 pool | 1 | 5 | -6 | -5.999999999999999 | 84510.9159 |
| 9 | 12 | Aave V3 Pool (batch flashLoan) | 5 | 5 | -10 | -10 | 583698459.8711 |
| 10 | 1 | Aave V3 Pool (flashLoanSimple) | 5 | 5 | -10 | -10 | 583698459.8711 |
| 11 | 15 | PancakeSwap V2 pair | 25 | 5 | -30 | -30 | 117815.6243 |
| 12 | 8 | Uniswap V2 pair | 30 | 5 | -35 | -35 | 8102109.1161 |

Rejected in this direction (with reason): 5:Compound V3 Comet (not-a-flash-lender); 9:Equalizer (not-supported-on-chain); 10:dYdX Solo Margin (refused-by-contract); 11:Maker / Sky DssFlash (asset-not-held); 17:DODO pool (rule-rejected); 18:Fluid / Instadapp (rule-rejected).

Direction `USDC->WETH` (debt asset USDC):

| Rank | id | Lender | Lender fee (bps) | Venue fee (bps) | Net (bps) | Net USD | Live capacity USD |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 | Morpho Blue | 0 | 5 | -5 | -5 | 86820028.8616 |
| 2 | 14 | Uniswap V4 PoolManager | 0 | 5 | -5 | -5 | 31412844.1105 |
| 3 | 7 | Spark Pool | 0 | 5 | -5 | -5 | 448082.8773 |
| 4 | 2 | Balancer V2 Vault | 0 | 5 | -5 | -5 | 245310.0923 |
| 5 | 4 | Uniswap V3 pool | 1 | 5 | -6 | -5.999999999999999 | 9079313.7961 |
| 6 | 16 | PancakeSwap V3 pool | 1 | 5 | -6 | -5.999999999999999 | 8419848.9663 |
| 7 | 12 | Aave V3 Pool (batch flashLoan) | 5 | 5 | -10 | -10 | 386169229.3061 |
| 8 | 1 | Aave V3 Pool (flashLoanSimple) | 5 | 5 | -10 | -10 | 386169229.3061 |
| 9 | 15 | PancakeSwap V2 pair | 25 | 5 | -30 | -30 | 117682.3115 |
| 10 | 8 | Uniswap V2 pair | 30 | 5 | -35 | -35 | 8097464.9612 |

Rejected in this direction (with reason): 5:Compound V3 Comet (not-a-flash-lender); 6:Euler V2 EVault (asset-not-held); 9:Equalizer (not-supported-on-chain); 10:dYdX Solo Margin (refused-by-contract); 11:Maker / Sky DssFlash (asset-not-held); 13:Balancer V3 Vault (insufficient-liquidity); 17:DODO pool (rule-rejected); 18:Fluid / Instadapp (rule-rejected).

## Keeper ranking wiring and proof

`src/loan-source.ts` `liveLoanSources({ chain })` returns every wired supportable lender with a known fee for Ethereum (14), Base (9) and Arbitrum (5), and never includes Compound V3 (id 5, not a lender), Equalizer (id 9, no deployment/enabled nowhere), dYdX Solo (id 10, refused by contract) or DODO (id 17, fee unknown). At runtime `src/market.ts` calls `lenderChainFor(cfg.chainId)` so each chain ranks only its own lender set (Ethereum reads mainnet lender addresses, never the Base default), and then reads each lender's own live capacity of the debt asset: Aave-style pools through `getReserveData` and the aToken balance, every other lender through `balanceOf` on its own address. An unreadable or short balance refuses that lender with a warning and never becomes unlimited. Before a flash signature the pre-send guard compares `keccak256(getCode())` with the recorded deployment hash for the configured FlashLiquidator and refuses `contract-code` on a mismatch. `src/lender-rules.ts` holds the rules, ranking and both-direction scan; `scripts/lender-pair-scan.ts` writes the JSON. Tests: `tests/lender-rules.test.ts`, `tests/loan-source.test.ts`, `tests/market.test.ts`.

Red/green proof, run 2026-12-27 PT with `node --import tsx --test --test-name-pattern=... tests/lender-rules.test.ts`:

| Guard broken in a temporary mutation | Red exit | Green exit after restore |
| --- | --- | --- |
| unknown fee ranked (fee-unknown check removed) | 1 | 0 |
| dYdX Solo not rejected as refused (refused check removed) | 1 | 0 |
| enabled wired provider missing from chain lender rows | 1 | 0 |

The mutations were applied in memory to `src/lender-rules.ts`, the test was run, the file was restored, and the test was run again. The green run is the source now in the repository.

## Remaining items

- **Done in runtime:** `src/market.ts` now uses the configured chain's lender addresses and reads each lender's own live balance of the debt asset (Aave-style pools through their aToken, every other lender through its own contract or pool address) for the runtime ranking. An underfunded or unreadable lender is refused and the ranking moves to the next funded lender; `tests/market.test.ts` proves a 0 bps lender holding only 1,000 USDC is rejected when Aave holds 60M and that a chain 1 reader reads the mainnet Aave pool, never the Base pool. `tests/loan-source.test.ts` pins the three chain lender sets.
- **Chenzo decision / live fact:** DODO (id 17) has no fixed fee published; it stays rejected until a measured fee exists.
- **Chenzo decision:** Fluid (id 18) and Balancer V3 on Base hold less than the $10000 scan notional; a smaller trade size could rank them.
- **Chenzo key/money/signature:** none needed for this read-only scan; any move of these lenders into a live send needs the owner key and funds as before.

