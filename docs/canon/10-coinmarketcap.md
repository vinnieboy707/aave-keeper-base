# CoinMarketCap canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## M01 — https://coinmarketcap.com/api/documentation/guides/authentication

- Requested URL: <https://coinmarketcap.com/api/documentation/guides/authentication>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 55142 bytes, SHA-256 `f44749a50bede9cd4859d6679d740e32bc316028668afd94e0b7e711ef2be84e`
- Claims:
  - `M01-1` (STATED): CoinMarketCap Pro API base is https://pro-api.coinmarketcap.com; every request needs an API key; preferred header X-CMC_PRO_API_KEY and query parameter CMC_PRO_API_KEY is allowed
  - `M01-2` (STATED): Call credits increment 1:1 for successful HTTP 200 data calls; account management, usage stats and error responses are excluded; list endpoints add 1 credit per 100 data points above the 100 data point default; /map endpoints always count 1 credit

## M02 — https://coinmarketcap.com/api/documentation/guides/errors-and-rate-limits

- Requested URL: <https://coinmarketcap.com/api/documentation/guides/errors-and-rate-limits>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 58431 bytes, SHA-256 `ba69ffe93197341fad969cf0fddd151f94f512b489c5dc1cef0daa637eb9a534`
- Claims:
  - `M02-1` (STATED): CoinMarketCap throttling counts HTTP calls per minute with your API key; limit scales with usage tier, resets every 60 seconds and exceeding returns HTTP 429
  - `M02-2` (STATED): CoinMarketCap error codes: 429/1008 minute rate limit reached, 429/1009 daily limit, 429/1010 monthly limit; 403 means plan does not include endpoint; 400 bad request; 500 internal server error

## M03 — https://coinmarketcap.com/api/pricing/

- Requested URL: <https://coinmarketcap.com/api/pricing/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 808392 bytes, SHA-256 `d7434127498305ba74fcf43a9dc3297aba0ad0d813e3f4c270fd385d38bf2208`
- Claims:
  - `M03-1` (STATED): CoinMarketCap plans: Basic Free 15,000 monthly credits, 50 requests/minute, 5-second update; Builder $29/month 150,000 credits and 300 requests/minute; Startup $79/month 450,000 credits and 600 requests/minute; Growth $299/month 2,000,000 credits and 750 requests/minute; Professional $699/month 5,000,000 credits and 1,200 requests/minute; Enterprise 30,000,000 credits and 1,600+ requests/minute
  - `M03-2` (STATED): Overage price per credit: Builder $0.0009; Startup $0.0008; Growth $0.0007; Professional $0.0006; Basic has no overage

## M04 — https://coinmarketcap.com/api/faq/

- Requested URL: <https://coinmarketcap.com/api/faq/>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 184164 bytes, SHA-256 `5af47535d5700f483c6434251cb98b0bbe32374cebbdea49ff0bf386e49a7bf7`
- Claims:
  - `M04-1` (STATED): CoinMarketCap FAQ: typically 1 call credit per 100 data points returned unless endpoint docs say otherwise; usage is tracked by data points returned; paid card plans keep working past monthly credits with overage billing; free options have a hard cap
