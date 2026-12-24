# CryptoCompare and CoinDesk Data API canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## X01 — https://developers.cryptocompare.com/documentation

- Requested URL: <https://developers.cryptocompare.com/documentation>
- Final URL after redirect: <https://developers.coindesk.com/documentation>
- Status: FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 8454 bytes, SHA-256 `2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925`
- Rendered read note: read_url at 2026-12-23 15:42:47 PST returned readable content; those facts are marked RENDERED and do not change the plain-fetch FAILED status.
- Claims:
  - `X01-1` (FAILED): FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
  - `X01-2` (RENDERED): Rendered CoinDesk Data API introduction: rate limiting is per API call, not credits; limits apply at account level across all API keys; a free API key might suffice for dev and staging because most endpoints are on the free tier
  - `X01-3` (RENDERED): Rendered headers example: X-Ratelimit-Limit entries show 100,000,000/month, 38/s burst 600, 2,241/min burst 30,000, 134,409/hour burst 1,000,000, 3,225,807/day burst 9,000,000; these are example response values, not a plan entitlement
  - `X01-4` (RENDERED): Rendered CoinDesk Data API base is https://data-api.coindesk.com; Min API is deprecated as of November 2023 with no new updates; deprecated endpoints switch to api_key-only access six months after their deprecation date

## X02 — https://developers.cryptocompare.com/documentation/data-api/introduction

- Requested URL: <https://developers.cryptocompare.com/documentation/data-api/introduction>
- Final URL after redirect: <https://developers.coindesk.com/documentation/data-api/introduction>
- Status: FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 8454 bytes, SHA-256 `2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925`
- Rendered read note: read_url at 2026-12-23 15:42:47 PST returned readable content; those facts are marked RENDERED and do not change the plain-fetch FAILED status.
- Claims:
  - `X02-1` (FAILED): FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
  - `X02-2` (RENDERED): Rendered Data API introduction: base URL https://data-api.coindesk.com; Data API is the supported platform and Min API is deprecated with no new updates since November 2023
  - `X02-3` (RENDERED): Rendered Data API introduction: rate limits count each API call uniformly, not credits, and apply at account level across all API keys; X-Ratelimit-Limit, Remaining, Remaining-All, Reset and Reset-All headers report windows; HTTP 429 on excess
  - `X02-4` (RENDERED): Rendered authentication: API key as query parameter api_key, Authorization Bearer or Apikey header, or x-api-key header

## X03 — https://min-api.cryptocompare.com/documentation

- Requested URL: <https://min-api.cryptocompare.com/documentation>
- Status: FAILED — HTTP 401 on plain fetch
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 0 bytes, SHA-256 `not captured`
- Rendered read note: read_url at 2026-12-23 15:42:47 PST returned readable content; those facts are marked RENDERED and do not change the plain-fetch FAILED status.
- Claims:
  - `X03-1` (FAILED): FAILED — HTTP 401 on plain fetch
  - `X03-2` (RENDERED): Rendered legacy Single Symbol Price page: GET https://min-api.cryptocompare.com/data/price?fsym=BTC&tsyms=USD,JPY,EUR; cache 10 seconds; fsym and tsyms required; response conversion uses BTC if direct pair missing
  - `X03-3` (RENDERED): Rendered page shows API key as parameter with Free Key option; accounts and authentication migrated to CoinDesk

## X04 — https://developers.coindesk.com/documentation/data-api/introduction

- Requested URL: <https://developers.coindesk.com/documentation/data-api/introduction>
- Status: FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 8454 bytes, SHA-256 `2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925`
- Rendered read note: read_url at 2026-12-23 15:42:47 PST returned readable content; those facts are marked RENDERED and do not change the plain-fetch FAILED status.
- Claims:
  - `X04-1` (FAILED): FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters)
  - `X04-2` (RENDERED): Rendered Data API introduction: most endpoints available on free tier and a free API key might suffice for dev and staging; account-level rate limits shared by all keys; X-RateLimit headers and 429 errors

## X05 — https://developers.coindesk.com/documentation/data-api/rate-limits

- Requested URL: <https://developers.coindesk.com/documentation/data-api/rate-limits>
- Status: FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404
- Read at: 2026-12-23 15:36:27 PST (America/Los_Angeles)
- Raw response: 8454 bytes, SHA-256 `2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925`
- Claims:
  - `X05-1` (FAILED): FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404

## X06 — https://developers.coindesk.com/documentation/data-api/quickstart

- Requested URL: <https://developers.coindesk.com/documentation/data-api/quickstart>
- Status: FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404
- Read at: 2026-12-23 15:36:28 PST (America/Los_Angeles)
- Raw response: 8454 bytes, SHA-256 `2f095e0f1e0ab76154a19be1b44cbf53d255c15abc9c9cbcfce0d559eb4c4925`
- Claims:
  - `X06-1` (FAILED): FAILED — HTTP 200 empty app shell (8,454 bytes, 0 readable text characters); rendered read_url returned HTTP 404
