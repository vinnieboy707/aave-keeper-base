# Money-route pages not fetched or FAILED

Every URL attempted in the 87-URL fetch that did not return usable content is listed here with its reason. The plain fetch made two attempts with a 25-second timeout per URL. FAILED rows are never treated as empty and are never silently replaced; where a rendered read_url substitute was read at 2026-12-23 15:42:47 PST, it is named and its facts are marked RENDERED in [claims.md](claims.md).

## FAILED pages in the 87-URL set

| ID | Requested URL | Result | Raw body | Read at (PT) | Substitute or rendered read |
| --- | --- | --- | --- | --- | --- |
| A03 | <https://aave.com/docs/aave-v3/concepts/liquidations> | FAILED — Requested Aave V3 liquidations URL redirected to Aave V4 (https://aave.com/docs/aave-v4/positions/liquidations); wrong version served, not used as V3 | 693073 bytes, SHA-256 63aec202fdd1af074b9e866cfc2d321ded70200f1713eb0a0dcaf2ba13e86d27 | 2026-12-23 15:35:56 PST | None on this URL. V4 page read only to identify the wrong version; no V3 liquidation claim taken from it. V3 liquidation terms come from A05/A08/A06. |
| C07 | <https://data.chain.link/ethereum/mainnet/crypto-usd/eth-usd> | FAILED — HTTP 429 on both plain-fetch attempts; rendered read_url returned the generic data.chain.link landing page with no ETH/USD feed row | none | 2026-12-23 15:35:57 PST | Rendered read_url returned the generic data.chain.link landing page, no ETH/USD feed row; no feed heartbeat taken from it. C06 raw embedded data used with caveat. |
| C07B | <https://data.chain.link/feeds/ethereum/mainnet/eth-usd> | FAILED — HTTP 429 on both plain-fetch attempts | none | 2026-12-23 15:36:27 PST | None. Use C06 embedded data with caveat and C03/C04 for heartbeat definition. |
| U02 | <https://developers.uniswap.org/contracts/v3/concepts/fees> | FAILED — HTTP 404 | none | 2026-12-23 15:35:58 PST | U02B https://developers.uniswap.org/docs/get-started/concepts/fees fetched OK at 2026-12-23 15:36:25 PST. |
| U04 | <https://developers.uniswap.org/contracts/v4/concepts/fees> | FAILED — HTTP 404 | none | 2026-12-23 15:35:58 PST | U04B https://developers.uniswap.org/docs/protocols/v4/concepts/dynamic-fees and U04C https://developers.uniswap.org/docs/protocols/v4/guides/swapping/routing fetched OK at 15:36:25-15:36:26 PST. |
| O06 | <https://business.1inch.com/portal/support/article/8703748> | FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content) | 61547 bytes, SHA-256 67a967e4c661bafc0ca37b47eebf2e65c893b55ee4b12a03f0c42e16a8436318 | 2026-12-23 15:35:57 PST | None. O04 and O08 cover rate limits and plans. |
| O07 | <https://business.1inch.com/portal/documentation/payment-methods/subscriptions/subscriptions> | FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content) | 35563 bytes, SHA-256 2305a517f61f81588cdefd11d6bc0e9b6c5be5b7abf3469924a6539af44d74d6 | 2026-12-23 15:35:57 PST | None. O08 covers plan and billing figures. |
| X01 | <https://developers.cryptocompare.com/documentation> | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 bytes, SHA-256 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 | 2026-12-23 15:35:59 PST | Rendered read_url at 15:42:47 PST showed CoinDesk Data API Introduction; RENDERED claims X01-1 to X01-3 in claims.md. |
| X02 | <https://developers.cryptocompare.com/documentation/data-api/introduction> | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 bytes, SHA-256 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 | 2026-12-23 15:35:59 PST | Rendered read_url at 15:42:47 PST showed CoinDesk Data API Introduction; RENDERED claims X02-1 to X02-3. |
| X03 | <https://min-api.cryptocompare.com/documentation> | FAILED — HTTP 401 on plain fetch | none | 2026-12-23 15:35:59 PST | Rendered read_url at 15:42:47 PST showed legacy Single Symbol Price page; RENDERED claims X03-1 and X03-2. |
| X04 | <https://developers.coindesk.com/documentation/data-api/introduction> | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters) | 8454 bytes, SHA-256 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 | 2026-12-23 15:35:59 PST | Rendered read_url at 15:42:47 PST showed CoinDesk Data API Introduction; RENDERED claim X04-1. |
| X05 | <https://developers.coindesk.com/documentation/data-api/rate-limits> | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404 | 8454 bytes, SHA-256 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 | 2026-12-23 15:36:27 PST | Rendered read_url returned HTTP 404 at 15:42:47 PST; no substitute claim. |
| X06 | <https://developers.coindesk.com/documentation/data-api/quickstart> | FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404 | 8454 bytes, SHA-256 2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925 | 2026-12-23 15:36:28 PST | Rendered read_url returned HTTP 404 at 15:42:47 PST; no substitute claim. |

## Probe failures outside the 87-URL set

These URLs were probed on 2026-12-23 between 15:34:03 and 15:34:42 PST before the final list was chosen. They are not part of the 87-page count. Each failed and is recorded FAILED; no content was taken from it.

| URL | Reason |
| --- | --- |
| <https://aave.com/docs/aave-v3/guides/liquidations> | HTTP 404 |
| <https://aave.com/docs/aave-v3/guides/liquidation> | HTTP 404 |
| <https://aave.com/docs/aave-v3/overview/parameters> | HTTP 404 |
| <https://docs.chain.link/data-feeds/price-feeds/related-faq> | HTTP 404 |
| <https://developers.uniswap.org/contracts/v3/concepts/liquidity> | HTTP 404 |
| <https://docs.equalizer.fi/> | DNS failure (code 000) |
| <https://legacy-docs.dydx.exchange/> | DNS failure (code 000) |
| <https://docs.pancakeswap.finance/developers/v3> | HTTP 404 |
| <https://docs.pancakeswap.finance/developers/v3/overview> | HTTP 404 |
| <https://docs.pancakeswap.finance/developers/v2> | HTTP 404 |
| <https://docs.dodoex.io/dodo-v2/flash-loan> | HTTP 404 |
| <https://docs.instadapp.io/fluid/> | HTTP 404 |
| <https://www.alchemy.com/reference/rate-limits> | HTTP 404 |
| <https://supabase.com/guides/api/rate-limits> | HTTP 404 |
| <https://coinmarketcap.com/api/features/> | HTTP 404 |
| <https://data.cryptocompare.com/> | HTTP 403 |
| <https://www.cryptocompare.com/api/> | HTTP 429 |
| N14 | <https://docs.arbitrum.io/how-arbitrum-works/gas-and-fees> | HTTP 404; the correct page is N11 <https://docs.arbitrum.io/how-arbitrum-works/gas-fees> |

## Limits of this ingestion

- Two data.chain.link feed pages failed with HTTP 429 and the rendered read of C07 returned a generic landing page. The live heartbeat for a specific Chainlink feed is therefore not confirmed by a live feed card in this canon; C06-2 gives the embedded row values and their caveat.
- CryptoCompare Min API documentation returned HTTP 401 on plain fetch; the rendered legacy page shows the Single Symbol Price endpoint and cache, but no plan-level rate limit table. CoinDesk says Min API is deprecated since November 2023 and the Data API is supported. Whether the keeper current `CRYPTOCOMPARE_API_KEY` is a valid CoinDesk key needs Chenzo.
- No API key was used to fetch these public pages; authenticated plan pages may differ for our account.
- X05 and X06 rendered 404; no rate-limit or quickstart page content exists at those paths.
