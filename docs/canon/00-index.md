# Money-route documentation canon

Canonical record for task m332: the current official documentation of every protocol and API on the keeper money route, ingested on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles), with rendered read_url substitutes read at 15:42:47 PST. Each page records its exact URL, read time in PT and SHA-256 of the raw response body; raw vendor HTML is not committed. A page that did not return usable content is marked FAILED with the reason and is never left empty.

**Page count: 102 URLs attempted, 88 OK, 14 FAILED** (87 m332 pages, 4 m354 Solana research pages, and 11 m355 gas, fee and live-read pages N05 to N15).

How to use this canon: read the group file for the protocol or API; the consolidated [claims.md](claims.md) holds every hard-number claim with its page, URL and PT read time; [policies.md](policies.md) maps every `policy.json` key and covered code value to a canon entry and is enforced by `npm run check:canon`; [not-fetched.md](not-fetched.md) lists every failed page with its reason and any substitute. The cross-chain and flash-lender arbitrage definition built on this canon is [docs/definitions/arbitrage.md](../definitions/arbitrage.md) with machine data `data/canon/arbitrage.json`.

Related record for m337: [flash-lenders-2026-12-23.md](flash-lenders-2026-12-23.md) re-reads the flash-lender repayment rules (fee, pull or transfer, callback name and signature, receiver rule, chains, cap) on 2026-12-24 and maps them to `contracts/FlashLiquidator.sol`; it is a separate record and does not change the m332 page count above.

Related record for m340: [vocabulary-2026-12-23.md](vocabulary-2026-12-23.md) is the vocabulary canon: every term with its exact definition, source and every occurrence line across all tracked text files, enforced by `npm run check:vocabulary`; it is a separate record and does not change the m332 page count above.

Related record for m354: the four Solana arbitrage research pages read 2026-12-25 07:43:23 PST are registered as N01 to N04 in this index for the claims gate; the analysis is [docs/research/solana-arbitrage-2026-12-24.md](../research/solana-arbitrage-2026-12-24.md). They add 4 OK pages beside the m332 87 pages.

Related record for m355: the gas and flash-lender fee research read 2026-12-25 11:40 to 11:44 PST is registered as N05 to N15; the analysis is [docs/research/gas-and-flash-lender-fees-2026-12-25.md](../research/gas-and-flash-lender-fees-2026-12-25.md) and the lifecycle map is [docs/research/liquidation-lifecycle-2026-12-25.md](../research/liquidation-lifecycle-2026-12-25.md). N05 to N13 are OK, N14 is FAILED (HTTP 404, correct URL N11), and N15 is the live EVM RPC read record. The combined count is 102 URLs attempted, 88 OK, 14 FAILED.

## Canon files

| File | Covers | Pages (OK / FAILED) |
| --- | --- | --- |
| [01-aave-v3.md](01-aave-v3.md) | Aave V3 | 10 (9 / 1) |
| [02-chainlink.md](02-chainlink.md) | Chainlink | 8 (6 / 2) |
| [03-uniswap.md](03-uniswap.md) | Uniswap | 8 (6 / 2) |
| [04-oneinch.md](04-oneinch.md) | 1inch | 8 (6 / 2) |
| [05-flash-lenders.md](05-flash-lenders.md) | Flash lenders | 18 (18 / 0) |
| [06-etherscan.md](06-etherscan.md) | Etherscan V2 | 5 (5 / 0) |
| [07-drpc.md](07-drpc.md) | dRPC | 4 (4 / 0) |
| [08-alchemy.md](08-alchemy.md) | Alchemy | 6 (6 / 0) |
| [09-openrouter.md](09-openrouter.md) | OpenRouter | 4 (4 / 0) |
| [10-coinmarketcap.md](10-coinmarketcap.md) | CoinMarketCap | 4 (4 / 0) |
| [11-cryptocompare.md](11-cryptocompare.md) | CryptoCompare / CoinDesk | 6 (0 / 6) |
| [12-supabase.md](12-supabase.md) | Supabase | 6 (6 / 0) |
| [docs/research/solana-arbitrage-2026-12-24.md](../research/solana-arbitrage-2026-12-24.md) | Solana arbitrage research (m354 related record) | 4 (4 / 0) |
| [claims.md](claims.md) | Every claim with value, status, page, URL and PT read time | all |
| [policies.md](policies.md) | policy.json keys and code values mapped to canon entries | enforced by check:canon |
| [not-fetched.md](not-fetched.md) | Every FAILED page, reason, substitute and probe failures | failed |

## Summary by protocol and API

| Group | Total | OK | FAILED | Notes |
| --- | --- | --- | --- | --- |
| Aave V3 | 10 | 9 | 1 | A03 V3 liquidations redirected to V4; other 9 pages OK. Close factor 50%, full-debt HF <= 0.95 or side < 2,000 base units, flash fee 0.05%. |
| Chainlink | 8 | 6 | 2 | C07 and C07B data.chain.link returned 429; addresses page C06 supplies embedded heartbeat data and docs pages C01-C05 are OK. |
| Uniswap | 8 | 6 | 2 | U02 and U04 old paths 404; substitutes U02B, U04B, U04C fetched OK. v3 tiers 0.05/0.30/1%, v4 0% to 100% in 0.0001% steps, dynamic flag 0x800000. |
| 1inch | 8 | 6 | 2 | O06 and O07 portal shells empty; O01-O05 and O08 OK. Free 1 rps; infrastructure fees by plan. |
| Flash lenders | 18 | 18 | 0 | All 18 family documentation pages fetched OK. Fee models in claims. |
| Etherscan V2 | 5 | 5 | 0 | All 5 pages OK. Free 3 calls/s and 100,000/day; Base 8453 paid tier only in table. |
| dRPC | 4 | 4 | 0 | All 4 pages OK. Free 25 RPS, 50M CU per 30 days. |
| Alchemy | 6 | 6 | 0 | All 6 pages OK. Free 300 CU/s, 30M CU/month; Prices API 300 requests/hour. |
| OpenRouter | 4 | 4 | 0 | All 4 pages OK. Free :free model 20/min, 50/day under 10 credits, 1,000/day at 10+ credits; 5.5% Standard platform fee. |
| CoinMarketCap | 4 | 4 | 0 | All 4 pages OK. Basic free 15,000 credits/month and 50 requests/min. |
| CryptoCompare / CoinDesk | 6 | 0 | 6 | All 6 plain fetches failed: X01/X02/X04/X05/X06 empty 200 shells and X03 401. Rendered read_url read X01/X02/X03/X04 OK; X05/X06 rendered 404. |
| Supabase | 6 | 6 | 0 | All 6 pages OK. Management API 120 requests/min; Auth per-IP limits; Data API via PostgREST. |
| Solana arbitrage research (m354) | 4 | 4 | 0 | N01 Solana core docs, N02 Medium, N03 Bybit Wiki, N04 Extropy Academy; all read 2026-12-25 07:43:23 PST; see [docs/research/solana-arbitrage-2026-12-24.md](../research/solana-arbitrage-2026-12-24.md). |
| Gas, fee and live-read research (m355) | 11 | 10 | 1 | N05 to N09 EIPs, N10 ethereum.org gas, N11 Arbitrum gas-fees, N12 Base network fees, N13 Flashbots Protect, N14 Failed 404, N15 live EVM RPC reads 2026-12-25 11:40 to 11:54 PST; see [docs/research/gas-and-flash-lender-fees-2026-12-25.md](../research/gas-and-flash-lender-fees-2026-12-25.md). |

## All fetched URLs

| ID | Group | Requested URL | Final URL | Read at (PT) | HTTP / result | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/llms.txt> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 18997 | b7045308a0dc51ec35016468e4bda214cbc3f70b17eec57649a31cd6a1a6e7fe |
| A02 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/overview> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 284125 | fed34a2a86812a4dcbb04088a1d1c943de64cfeea4aa3d5cecebad67273a8d58 |
| A03 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/concepts/liquidations> | <https://aave.com/docs/aave-v4/positions/liquidations> | 2026-12-23 15:35:56 PST | FAILED — Requested Aave V3 liquidations URL redirected to Aave V4 (https://aave.com/docs/aave-v4/positions/liquidations); wrong version served, not used as V3 | 693073 | 63aec202fdd1af074b9e866cfc2d321ded70200f1713eb0a0dcaf2ba13e86d27 |
| A04 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/markets/advanced> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 685204 | 2cd45ebeabcb325bf8e4d13450192db3ab5d6f388a529fe0dad6fbfe16982be2 |
| A05 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/smart-contracts/pool> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 844636 | 406c8f1a93ec8dd4070e12943a33d70cc70ec89529c136cd75ad8c01407979da |
| A06 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/smart-contracts/pool-configurator> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 493206 | d770ed0b2ddd267b2f13e1cbbbe244ac2b320fb97f7b46490e84722d26c8c93d |
| A07 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/concepts/reserve> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 245463 | 4d0a70cb0202ddcb3e18b5e3cceb3cdae5f7feabe5bedba2a1c7495c22ec588e |
| A08 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/guides/flash-loans> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 288913 | fa3cc9d015e3d646d755051fb7a5b8a76359645bf5f951b4833a4e34085ae8fb |
| A09 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/aave-v3/smart-contracts/oracles> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 321070 | 4d881aa671b3a47fe3aaa2b9f4dfd86ecbe2cd1d045739d4eafa1b9ca9f72d81 |
| A10 | [Aave V3](01-aave-v3.md) | <https://aave.com/docs/resources/parameters> | <https://aave.com/docs/reference/parameters> | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 468356 | e1fe4eda0bc9c1423125e0c92da2e68b1b5e0b02646e9a236e93e7ad802a2cc2 |
| C01 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/data-feeds> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 346182 | 0e6458534f4b73c58ff15b15cce0c3e701ee7930d10437caca027c2faa45afdf |
| C02 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/data-feeds/price-feeds> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 344918 | 0d925bb441a310a10514d7af6e83dc9fdd699bc3905d0c5b8e8ae29054759c99 |
| C03 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/data-feeds/historical-data> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 390253 | a53122cb8c9ac8e903f32904970ea47ce697e3b182934927ea1ce2da67ba0d1d |
| C04 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/architecture-overview/architecture-decentralized-model?parent=dataFeeds> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 571769 | c225762b5dbbfce0e49fb86ae39532f36fc98fbb27a820caee1bbc3b7f8ebb3f |
| C05 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/data-feeds/api-reference> | same | 2026-12-23 15:35:56 PST | OK (HTTP 200) | 403286 | 2ac0f3a371d57a040157d96ee9076aafffc9e654a1ecf9e7bcc1a5de0a5c14bd |
| C06 | [Chainlink](02-chainlink.md) | <https://docs.chain.link/data-feeds/price-feeds/addresses> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 17955542 | 936e08cba0f7921fedd51624bad20872013217712229b4409e5b09394fae26ef |
| C07 | [Chainlink](02-chainlink.md) | <https://data.chain.link/ethereum/mainnet/crypto-usd/eth-usd> | same | 2026-12-23 15:35:57 PST | FAILED — HTTP 429 on both plain-fetch attempts; rendered read_url returned the generic data.chain.link landing page with no ETH/USD feed row | 0 | not captured |
| C07B | [Chainlink](02-chainlink.md) | <https://data.chain.link/feeds/ethereum/mainnet/eth-usd> | same | 2026-12-23 15:36:27 PST | FAILED — HTTP 429 on both plain-fetch attempts | 0 | not captured |
| U01 | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/contracts/v3/guides/flash-integrations/inheritance-constructors> | <https://developers.uniswap.org/docs/protocols/v3/guides/flash-swaps/getting-started> | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 345533 | 0ea896c9c3cd65cba70192e8b2fcbf41323e9e19ad1693d2dd369b581b15d2b0 |
| U02 | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/contracts/v3/concepts/fees> | same | 2026-12-23 15:35:58 PST | FAILED — HTTP 404 | 0 | not captured |
| U02B | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/docs/get-started/concepts/fees> | same | 2026-12-23 15:36:25 PST | OK (HTTP 200) | 318048 | 49caf6dc5f18b165fc9b2e4efbe01db2010a02b5180bcf724b5476cd2e94edb3 |
| U03 | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/contracts/v4/concepts/flash-accounting> | <https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting> | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 332722 | fc18b8bf3a420ec7632d2417f4b9f71adecaf2acbb92b232cd72243948721e1f |
| U04 | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/contracts/v4/concepts/fees> | same | 2026-12-23 15:35:58 PST | FAILED — HTTP 404 | 0 | not captured |
| U04B | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/docs/protocols/v4/concepts/dynamic-fees> | same | 2026-12-23 15:36:25 PST | OK (HTTP 200) | 324780 | 25bb25254dba30edb0afb8f4a024393d7123e97752497dd784c7dac0dda42b1d |
| U04C | [Uniswap](03-uniswap.md) | <https://developers.uniswap.org/docs/protocols/v4/guides/swapping/routing> | same | 2026-12-23 15:36:26 PST | OK (HTTP 200) | 422857 | 4cc87c90812c54dd69255c474b11bab977f544817bf10df4e2f4138b1bf1aaa1 |
| U05 | [Uniswap](03-uniswap.md) | <https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps> | <https://developers.uniswap.org/docs/protocols/v2/guides/flash-swaps> | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 344541 | a6c9f4e2ba8194b261c52c91c92972b5d3fd1a6482a9faa82bb59182e23c29a8 |
| O01 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/apis/swap/classic-swap/introduction> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 664078 | 111a458b6ea560f3154b100a9cdd5ab91343ffb14c4b7ffd2840cffef2879ebd |
| O02 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/apis/swap/classic-swap/quick-start> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 849406 | 635d4f12a5225c3e935d9e71035966151e30378cb1b4f268132f86c2f7a4b826 |
| O03 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/apis/spot-price/quick-start> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 722492 | e54e6bfaa7fa80ec8b53464a47546f3a8537b5a7b8d4585826b90bc59fce80ac |
| O04 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/faq/api-troubleshooting> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 654662 | b8fb388266953e295c15729f0e8cde5f6d1659d45bdb31eab32a62ad7da3a9ea |
| O05 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/faq/infrastructure-fee> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 624405 | fa77e7e0772b403fac48149d5a350d6b072f3391a384f4cae0e293da34354abd |
| O06 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/support/article/8703748> | same | 2026-12-23 15:35:57 PST | FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content) | 61547 | 67a967e4c661bafc0ca37b47eebf2e65c893b55ee4b12a03f0c42e16a8436318 |
| O07 | [1inch](04-oneinch.md) | <https://business.1inch.com/portal/documentation/payment-methods/subscriptions/subscriptions> | same | 2026-12-23 15:35:57 PST | FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content) | 35563 | 2305a517f61f81588cdefd11d6bc0e9b6c5be5b7abf3469924a6539af44d74d6 |
| O08 | [1inch](04-oneinch.md) | <https://business.1inch.com/pricing> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 380409 | 805d7d05373f44d473a57dc3ed432ebf9cdae399f2341c5824c9d0a1bf79c4c3 |
| L01 | [Flash lenders](05-flash-lenders.md) | <https://docs-v2.balancer.fi/reference/contracts/flash-loans.html> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 77966 | 619c28f2a065e67e5efa1867a9f6bce662ae85993ec89b1d0cfef44aa7efcd32 |
| L02 | [Flash lenders](05-flash-lenders.md) | <https://docs.balancer.fi/concepts/vault/flash-loans.html> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 68059 | c2bf949e8d633798e362d53d69708a833618535d69301a99762646d49737712f |
| L03 | [Flash lenders](05-flash-lenders.md) | <https://docs.morpho.org/learn/concepts/flashloans/> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 5785 | 009d32a6c4b244c0e00861fa53c3454bad25baa896e43828940e5cb49f5a67dc |
| L04 | [Flash lenders](05-flash-lenders.md) | <https://docs.compound.finance/> | <https://docs.compound.xyz/> | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 286846 | bbfb1cd6261d585ab80ae6d8675dd380ace05d1a168eeb54533d3f116bb4a983 |
| L05 | [Flash lenders](05-flash-lenders.md) | <https://docs.euler.finance/build/evk/interacting-with-vaults> | <https://docs.euler.finance/build/evk/interacting-with-vaults/> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 102625 | 310f0016ea31bf509af1fc14903f78bab37fa57e9af09bcf8cb0627acf599e11 |
| L06 | [Flash lenders](05-flash-lenders.md) | <https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic> | <https://docs.euler.finance/curate/vaults/evk/hooks-custom-logic/> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 47552 | 32e1249f1d81784158e0a46800e4af5486e1ccf8a68f2aefdd8e671dc736dccf |
| L07 | [Flash lenders](05-flash-lenders.md) | <https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 771386 | b1e4446420b9d4dd25405581569c9323da83856bd2d8122fd28298d411045c01 |
| L08 | [Flash lenders](05-flash-lenders.md) | <https://docs.spark.finance/dev/sparklend/features/flash-loans> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 61462 | dabaef2171d728cb91d0edd956a542a715193de87723ebf32514d9d6938c03de |
| L09 | [Flash lenders](05-flash-lenders.md) | <https://docs.equalizer.exchange/> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 16240 | 3f7258a61d1e29ee8f728faa71e21a4e1166ecd3471121305dec34f105a5cd54 |
| L10 | [Flash lenders](05-flash-lenders.md) | <https://docs.equalizer.exchange/Equity/overview> | <https://docs.equalizer.exchange/Equity/overview/> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 16643 | a1a38b1b091e68911baa5973389b5113e5d584581c7a114815c0821e1935f887 |
| L11 | [Flash lenders](05-flash-lenders.md) | <https://docs.dydx.xyz/> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 31008 | fb5db5097a27f74fd9488e061f045c6a3a4c8a2e86f0ace69b6259bc54bb9f39 |
| L12 | [Flash lenders](05-flash-lenders.md) | <https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/> | same | 2026-12-23 15:35:57 PST | OK (HTTP 200) | 75127 | fbb9a5ea8eb97c678753037c2ad401400741f85a5afd6f8fb305ae02006da4cf |
| L13 | [Flash lenders](05-flash-lenders.md) | <https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade> | <https://docs.pancake.xyz/trade/pancake-exchange/trade> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 108915 | a9c3d1fd7c3a0d795c77d9918e3b593d6c363472ab16d784cc4e7cbb30f448d9 |
| L14 | [Flash lenders](05-flash-lenders.md) | <https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3> | <https://docs.pancake.xyz/trading-tools/building-trading-agents-on-pancake-v3> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 188573 | ac93f448bd9976e8d50786f8d19a775a65f1ad3174524d0342921f6100bbc09e |
| L15 | [Flash lenders](05-flash-lenders.md) | <https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 82796 | e760e95b8e905251a7146e66848416b6f02c2dccc18f4cc35d7bd941e7f1e491 |
| L16 | [Flash lenders](05-flash-lenders.md) | <https://docs.fluid.instadapp.io/> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 782598 | b0638a633270d454f8d96ca80362516e7eb3b516c02e1b2aa8022fee5cc26649 |
| L17 | [Flash lenders](05-flash-lenders.md) | <https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 777307 | f05e7eabea47f98981c5eb224b1da204783f5ccef327ab04e2304190b7912dcb |
| L18 | [Flash lenders](05-flash-lenders.md) | <https://eips.ethereum.org/EIPS/eip-3156> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 46874 | b7ad0c8d44326679bc6e2dfb73d1885dfdd758e5eb0eca9427f6389e86c0afce |
| E01 | [Etherscan V2](06-etherscan.md) | <https://docs.etherscan.io/llms.txt> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 26232 | f3b132429764203f2c6b0adb79f53c1a90d6ce4bfbe2a31ddffd1a3ec35ee568 |
| E02 | [Etherscan V2](06-etherscan.md) | <https://docs.etherscan.io/etherscan-v2> | <https://docs.etherscan.io/introduction> | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 125089 | 922235a1304f1df7dadd716ff9c69ea2c2c53a73433d46177bbb98308524523a |
| E03 | [Etherscan V2](06-etherscan.md) | <https://docs.etherscan.io/endpoint-overview> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 209461 | acce1cf4a13f5aa8e5221b8e517bd4dad88a5e61df915b42c63f39006c1823f2 |
| E04 | [Etherscan V2](06-etherscan.md) | <https://docs.etherscan.io/supported-chains> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 144500 | 2f7cc90ef8ef82f6a5a227df4e02ae45bc34230f6175349164a64c0dc4329558 |
| E05 | [Etherscan V2](06-etherscan.md) | <https://docs.etherscan.io/rate-limits> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 116994 | 513d0ca0f72d1a61bb7058c8cac391d9be0eb145a04164c371cb6917814b7889 |
| D01 | [dRPC](07-drpc.md) | <https://drpc.org/docs/gettingstarted/firstrequest> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 65248 | f5c269454cb5c57f36a8a340fc7bcd7161ce9c1af940d7aeb4a84789a5ee20d6 |
| D02 | [dRPC](07-drpc.md) | <https://drpc.org/docs/howitworks/ratelimiting> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 48384 | 3af72fb6bd8ce2f5809d9d679cbc56b1bdbca2101555ed5e497b5a43eeb340b7 |
| D03 | [dRPC](07-drpc.md) | <https://drpc.org/docs/pricing/plans> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 67658 | 3cadb24ad1ba6b6c0c7bb2149a92dc8050880e2f023d7160015cabbace5dc240 |
| D04 | [dRPC](07-drpc.md) | <https://drpc.org/docs/howitworks/archive-nodes> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 52866 | 5d6807e35ebba86ceddfc9543a2f51210c93b457a44e428208c544e46a92c9b1 |
| G01 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs/reference/throughput> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 181066 | 9ea36d4b9d406cdd36a3e6ffda34af63368347432f47d58cefbbc3479fd426a6 |
| G02 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs/reference/compute-units> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 131108 | b8fe5ed3436e8f6bcf5761e858d6c5aa1979d09d84988b4d326e4f12bc4d47be |
| G03 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs/reference/compute-unit-costs> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 679071 | d496ee7aa9c99b240a78bdce1ea57cdf5e8a406eddf46ba858905feb55006453 |
| G04 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs/reference/pricing-plans> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 150870 | 1e54cb2972beab97c4682aaec9d0ebbe9751e243c71e61d5f00f36fb1f178777 |
| G05 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 209640 | a8552b795917ef2f37dd79c9f190698e77b9352c864651cc129bb014231dde13 |
| G06 | [Alchemy](08-alchemy.md) | <https://www.alchemy.com/docs/reference/prices-api-faq> | same | 2026-12-23 15:36:28 PST | OK (HTTP 200) | 156493 | fa661f723163a055295976da9b16ec8e7eff5f1d79e94c5ed0b08c945b28e46e |
| R01 | [OpenRouter](09-openrouter.md) | <https://openrouter.ai/docs/api_reference/limits> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 576304 | 33628342604f12f31fcb4412ecf9b2d00dc3e395bc8cb01adcd3d484de672b09 |
| R02 | [OpenRouter](09-openrouter.md) | <https://openrouter.ai/docs/api-reference/overview> | <https://openrouter.ai/docs/api_reference/overview> | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 743381 | 64e355cfe6d4e26ccf872dab2e4ff062c8bb2b1a2a67ebc2e5582c8de0e2cdc4 |
| R03 | [OpenRouter](09-openrouter.md) | <https://openrouter.ai/docs/faq> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 420234 | 5bc11aae6e007d2ed9ec5d83cf4dc8ac9ec384662fb720ec26863a5a762af88d |
| R04 | [OpenRouter](09-openrouter.md) | <https://openrouter.ai/pricing> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 303069 | 076f13e5c692425fc216b0b404441b27c151459600c27143c49d6d6755216af8 |
| M01 | [CoinMarketCap](10-coinmarketcap.md) | <https://coinmarketcap.com/api/documentation/guides/authentication> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 55142 | f44749a50bede9cd4859d6679d740e32bc316028668afd94e0b7e711ef2be84e |
| M02 | [CoinMarketCap](10-coinmarketcap.md) | <https://coinmarketcap.com/api/documentation/guides/errors-and-rate-limits> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 58431 | ba69ffe93197341fad969cf0fddd151f94f512b489c5dc1cef0daa637eb9a534 |
| M03 | [CoinMarketCap](10-coinmarketcap.md) | <https://coinmarketcap.com/api/pricing/> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 808392 | d7434127498305ba74fcf43a9dc3297aba0ad0d813e3f4c270fd385d38bf2208 |
| M04 | [CoinMarketCap](10-coinmarketcap.md) | <https://coinmarketcap.com/api/faq/> | same | 2026-12-23 15:35:58 PST | OK (HTTP 200) | 184164 | 5af47535d5700f483c6434251cb98b0bbe32374cebbdea49ff0bf386e49a7bf7 |
| X01 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://developers.cryptocompare.com/documentation> | <https://developers.coindesk.com/documentation> | 2026-12-23 15:35:59 PST | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 | 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 |
| X02 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://developers.cryptocompare.com/documentation/data-api/introduction> | <https://developers.coindesk.com/documentation/data-api/introduction> | 2026-12-23 15:35:59 PST | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 | 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 |
| X03 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://min-api.cryptocompare.com/documentation> | same | 2026-12-23 15:35:59 PST | FAILED — HTTP 401 on plain fetch | 0 | not captured |
| X04 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://developers.coindesk.com/documentation/data-api/introduction> | same | 2026-12-23 15:35:59 PST | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 | 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 |
| X05 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://developers.coindesk.com/documentation/data-api/rate-limits> | same | 2026-12-23 15:36:27 PST | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404 | 8454 | 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 |
| X06 | [CryptoCompare / CoinDesk](11-cryptocompare.md) | <https://developers.coindesk.com/documentation/data-api/quickstart> | same | 2026-12-23 15:36:28 PST | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404 | 8454 | 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 |
| S01 | [Supabase](12-supabase.md) | <https://supabase.com/docs/reference/api/introduction> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 345673 | af37a281081d762dce1e70c6e0a0518f04411b4eb1e1e7a3ee3c334ba82b0b5a |
| S02 | [Supabase](12-supabase.md) | <https://supabase.com/docs/guides/api/api-keys> | <https://supabase.com/docs/guides/getting-started/api-keys> | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 391461 | dd7403df619f76887036447ef946f5673e5fb2526ad3e9940d700547b414003e |
| S03 | [Supabase](12-supabase.md) | <https://supabase.com/pricing> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 411312 | 7620977d629d8de13aa591dbf268989bf19d5b17f1b448a717d40ba43e99f272 |
| S04 | [Supabase](12-supabase.md) | <https://supabase.com/docs/guides/api> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 143945 | f319a61443adf5698a76a2cd0bd79d7316fe8ceb86b84a3b002d2896460d1e91 |
| S05 | [Supabase](12-supabase.md) | <https://supabase.com/docs/guides/auth/rate-limits> | same | 2026-12-23 15:35:59 PST | OK (HTTP 200) | 192840 | e84b77cf2415efcd34eba71093f4358216793b074059d8017ac4744d434bc6c9 |
| S06 | [Supabase](12-supabase.md) | <https://supabase.com/docs/guides/api/rest> | <https://supabase.com/docs/guides/api> | 2026-12-23 15:36:28 PST | OK (HTTP 200) | 143945 | f319a61443adf5698a76a2cd0bd79d7316fe8ceb86b84a3b002d2896460d1e91 |
| N01 | [m354 research](../research/solana-arbitrage-2026-12-24.md) | <https://solana.com/developers/docs/core> | same | 2026-12-25 07:43:23 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N02 | [m354 research](../research/solana-arbitrage-2026-12-24.md) | <https://yavorovych.medium.com/how-ai-agents-capture-arbitrage-on-solana-and-why-humans-stopped-trying-58eb367801e4> | same | 2026-12-25 07:43:23 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N03 | [m354 research](../research/solana-arbitrage-2026-12-24.md) | <https://www.bybit.com/en/wiki/article/solana-arbitrage-strategies-bots-2025/> | same | 2026-12-25 07:43:23 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N04 | [m354 research](../research/solana-arbitrage-2026-12-24.md) | <https://academy.extropy.io/pages/articles/mev-crosschain-analysis-2025.html> | same | 2026-12-25 07:43:23 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N05 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://eips.ethereum.org/EIPS/eip-1559> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N06 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://eips.ethereum.org/EIPS/eip-2929> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N07 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://eips.ethereum.org/EIPS/eip-3529> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N08 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://eips.ethereum.org/EIPS/eip-4844> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N09 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://eips.ethereum.org/EIPS/eip-2028> | same | 2026-12-25 11:44 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N10 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://ethereum.org/en/developers/docs/gas/> | same | 2026-12-25 11:42 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N11 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://docs.arbitrum.io/how-arbitrum-works/gas-fees> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N12 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://docs.base.org/base-chain/network-information/network-fees.md> | same | 2026-12-25 11:44 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N13 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://docs.flashbots.net/flashbots-protect/settings-guide> | same | 2026-12-25 11:43 PST | OK (read_url) | not captured (read_url) | not captured (read_url) |
| N14 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://docs.arbitrum.io/how-arbitrum-works/gas-and-fees> | same | 2026-12-25 11:43 PST | FAILED — HTTP 404; the correct URL is N11 | not captured (read_url) | not captured (read_url) |
| N15 | [m355 gas research](../research/gas-and-flash-lender-fees-2026-12-25.md) | <https://ethereum-rpc.publicnode.com> | same | 2026-12-25 11:40 to 11:54 PST | OK (live eth_call, eth_gasPrice, eth_feeHistory, eth_getBalance) | not captured (RPC) | not captured (RPC) |

## Reading notes

- The plain fetch was a Node fetch script with two attempts, 25-second timeout, eight workers, and text extraction from the raw HTML or JSON. The 5 HTTP failures were attempted twice before being marked FAILED.
- Rendered reads used the read_url tool at 15:42:47 PST. They are recorded only as RENDERED claims; the plain-fetch result remains FAILED as required.
- Chainlink C06 is a 17,955,542-byte addresses page. Its embedded Next.js data contains 4,702 heartbeat values and 113 ETH / USD entries; the live filter page C07 failed with HTTP 429, so the exact live heartbeat for our specific feed must be read from the feed contract or data.chain.link before use. See C06-2 and not-fetched.md.
- A03 is excluded from Aave V3 evidence because the V3 liquidations URL redirected to Aave V4. The V4 page contains the sentence "Only liquidate when the liquidation bonus exceeds gas costs"; it is recorded as rejected V4 text, not V3 canon.
- No 0x addresses are recorded in these files: check:stats requires a chain read for every address in docs; addresses can be read from the linked pages and existing provenance records. The raw pages were kept out of git under /tmp/m332-pages during the run.
