# m377 link re-peel and protocol corrections

Read during the m377 research pass, 2026-12-26 23:20–23:26 PST. All 19 links Chenzo posted are listed; unreadable links are marked. Only the Aave, Uniswap, flash-lender, chain and custody facts below change code or custody decisions.

## 19 posted links

| Link | Status | Point taken or rejection reason |
| --- | --- | --- |
| https://crazyninjaodds.com/site/tools/arbitrage.aspx | Readable | Sportsbook odds. Rejected. |
| https://arbitragecalc.com/ | Readable | Sports-betting calculator. Rejected. |
| https://kiacovingtonpike.com/105145/21Z076T/arbitrage__the-authoritative-guide__on-how_works-why_it_works_and_how_it-can_work__for_you.pdf | **NOT READABLE — HTTP 404** | No lesson taken. |
| https://www.irs.gov/pub/irs-tege/02%20Phase%20II%20Lesson%2002%20-%20%20Advanced%20Topics%20in%20Arbitrage.pdf | Readable | Municipal-bond tax arbitrage. Rejected. |
| https://www2.american-usa.com/paper/uSX8WLYGIXBV/an_arbitrage-guide-to-financial-markets | Readable | Mismatched/SEO-spam content. Rejected as non-credible. |
| https://apex-docs.readthedocs.io/en/latest/ARBITRAGE_GUIDE | Readable | CEX bot design. Rejected for on-chain liquidation. |
| https://www.cto.mil/wp-content/uploads/2025/05/API-Tech-Guidance-MVCR-2-2025_0516-Cleared.pdf | Readable | DoD API guidance. Out of scope. |
| https://www.ibm.com/think/topics/smart-contracts | Readable | Generic explainer. Not a technical basis. |
| https://www.isda.org/a/D7wgE/Building-Smart-Contracts.pdf | Readable | Derivatives design pattern only. Rejected as liquidation source. |
| https://hyperledger-fabric.readthedocs.io/en/latest/smartcontract/smartcontract.html | Readable | Permissioned Fabric model. Do not port to Ethereum. |
| https://docs.openzeppelin.com/contracts/5.x/learn/developing-smart-contracts | Readable | Build hygiene only: published packages, access control, testing. |
| https://medium.com/@joyyanyuan/unlocking-the-future-a-comprehensive-guide-to-advanced-smart-contract-features-in-blockchain-1d61b80df616 | Readable | Generic guide. Rejected. |
| https://www.coursera.org/learn/advanced-smart-contract-development | **NOT READABLE — course listing/subscription** | No technical lesson taken. |
| https://awg.kglmeridian.com/downloadpdf/view/journals/arwg/28/1/article-p49.pdf | **NOT READABLE — HTTP 403** | No lesson taken. |
| https://www.ancilar.com/services/blockchain-and-web3/layer1-and-layer2/smart-contract-development | Readable | Service marketing. Rejected as evidence. |
| https://aave.com/docs/aave-v3/smart-contracts | Readable | Authoritative Aave starting point; see corrections below. |
| https://www.computer.org/csdl/journal/ts/2025/10/11121619/2965TdCMd9u | Abstract/partial HTML | Full paper not verified; not relied on. |
| https://docs.chain.link/getting-started/conceptual-overview | Readable | Oracle freshness warning only; Aave oracle remains the collateral price. |
| https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html | Readable | Revert atomicity, events, access control, no `selfdestruct`. |

## Concrete protocol corrections

- **Aave close factor and dust.** Read `getUserAccountData()`; 50% close applies only above HF 0.95 when both sides are at least $2,000; otherwise 100% of the reserve debt is allowed. A partial close must leave at least $1,000 of both debt and collateral. Source: https://aave.com/faq and https://aave.com/docs/aave-v3/smart-contracts/pool (read 2026-12-26 23:20–23:26 PST). The m375 dust and close-factor code already encodes this.
- **Aave V3.7 protocol fee and rounding.** The fee is taken from the bonus, not total collateral: total collateral seized = debt times bonus; pre-bonus base = seized minus seized divided by bonus; fee = base times `liquidationProtocolFee` from reserve configuration bits 152–167; the liquidator receives seized minus fee. V3.7 floors the collateral cap and pre-bonus base and ceils the fee. Source: https://raw.githubusercontent.com/aave-dao/aave-v3-origin/v3.7.0/docs/3.7/liquidation-rounding.md (read 2026-12-26 23:20–23:26 PST). The off-chain net-bonus formula matches the economics; exact integer rounding and final token profit must use integer math before any live send.
- **Aave V3.7 removals.** `PriceOracleSentinel`, sequencer-oracle fields, isolation mode and siloed borrowing are removed. Verify the live Pool revision before adding any adapter. Source: https://github.com/aave-dao/aave-v3-origin/blob/v3.7.0/docs/3.7/Aave-v3.7-changelog.md (read 2026-12-26 23:20–23:26 PST). The m375 code already has zero sentinel references.
- **Uniswap V3 quoting and routing.** `QuoterV2` is not a view function and must be called off-chain or via `staticCall`, never as an on-chain execution step. Set a nonzero `amountOutMinimum`, a real deadline and a profit check; do not assume a fee tier or liquidity without reading `pool.fee()`, `pool.liquidity()` and `slot0()`. Sources: https://github.com/Uniswap/v3-periphery/blob/main/contracts/interfaces/IQuoterV2.sol and https://docs.uniswap.org/docs/protocols/v3/guides/swapping/single-hop-swapping (read 2026-12-26 23:20–23:26 PST).
- **Flash lenders are per-lender adapters.** ERC-3156 is not a universal lender ABI. Balancer V2 is currently zero fee and needs sorted token arrays. Morpho Blue uses `onMorphoFlashLoan`, zero fee and pulls back the principal. Spark reads `FLASHLOAN_PREMIUM_TOTAL()` live and waives only under `FLASH_BORROWER_ROLE` on multi-asset. Euler V2 requires restoring vault balance and may have a fee hook. Sources: https://eips.ethereum.org/EIPS/eip-3156, https://docs-v2.balancer.fi/reference/contracts/flash-loans.html, https://docs.morpho.org/learn/concepts/flashloans, https://docs.spark.fi/dev/sparklend/features/flash-loans and https://docs.euler.finance/build/evk/interacting-with-vaults (read 2026-12-26 23:20–23:26 PST).
- **Chain ordering.** Ethereum mainnet uses 12-second blocks and builder/PBS ordering; Base uses 200 ms blocks, a single sequencer and priority-fee ordering; Arbitrum uses priority-gas-auction ordering and soft finality. Sources: https://ethereum.org/developers/docs/blocks, https://ethereum.org/developers/docs/mev, https://docs.base.org/specifications/transactions/transaction-ordering and https://docs.arbitrum.io/how-arbitrum-works/deep-dives/finality (read 2026-12-26 23:20–23:26 PST).
- **Custody and wallets.** MetaMask account access grants signing; never use it for the keeper key. Coinbase withdrawals cannot be recovered on the wrong network and transfer protection can add 6–48 hours. Robinhood Crypto is custodial with omnibus wallets and is not a keeper signer. Sources: https://docs.metamask.io/wallet/how-to/access-accounts, https://help.coinbase.com/en/coinbase/trading-and-funding/sending-or-receiving-cryptocurrency/assets-on-multiple-networks and https://robinhood.com/us/en/crypto-customer-agreement (read 2026-12-26 23:20–23:26 PST).

## Not verified

- Spark's current live premium: the docs defer it to `FLASHLOAN_PREMIUM_TOTAL()`; read it on chain at send time.
- Live Pool revision, reserve protocol fees, pool liquidity and fee tiers: read them at the target block; do not trust a stored constant.
- Full IEEE paper text: abstract only; no rule was taken from it.
