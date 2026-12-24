# Alchemy canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## G01 — https://www.alchemy.com/docs/reference/throughput

- Requested URL: <https://www.alchemy.com/docs/reference/throughput>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 181066 bytes, SHA-256 `9ea36d4b9d406cdd36a3e6ffda34af63368347432f47d58cefbbc3479fd426a6`
- Claims:
  - `G01-1` (STATED): Alchemy throughput is account-level CU/s evaluated over a 10-second rolling window with a token bucket and strict refill; Free tier 300 CU/s can consume up to 3,000 CUs over any 10-second period; exceeding gives HTTP 429 or JSON-RPC error 429

## G02 — https://www.alchemy.com/docs/reference/compute-units

- Requested URL: <https://www.alchemy.com/docs/reference/compute-units>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 131108 bytes, SHA-256 `b8fe5ed3436e8f6bcf5761e858d6c5aa1979d09d84988b4d326e4f12bc4d47be`
- Claims:
  - `G02-1` (STATED): Alchemy compute-unit example: one eth_blockNumber (10 CU), two eth_getLogs (75 CU each) and two eth_call (26 CU each) total 212 CUPS
  - `G02-2` (STATED): A 300 CU/s limit can run 30 requests per second at 10 CU each

## G03 — https://www.alchemy.com/docs/reference/compute-unit-costs

- Requested URL: <https://www.alchemy.com/docs/reference/compute-unit-costs>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 679071 bytes, SHA-256 `d496ee7aa9c99b240a78bdce1ea57cdf5e8a406eddf46ba858905feb55006453`
- Claims:
  - `G03-1` (STATED): Alchemy EVM compute-unit costs: eth_chainId 0 CU (throughput 5), eth_blockNumber 10 CU, eth_getBalance 20 CU, eth_call 26 CU, eth_getCode 20 CU, eth_getTransactionReceipt 20 CU, eth_getLogs 60 CU

## G04 — https://www.alchemy.com/docs/reference/pricing-plans

- Requested URL: <https://www.alchemy.com/docs/reference/pricing-plans>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 150870 bytes, SHA-256 `1e54cb2972beab97c4682aaec9d0ebbe9751e243c71e61d5f00f36fb1f178777`
- Claims:
  - `G04-1` (STATED): Alchemy plans: Free 30,000,000 CU/month, 300 CU/s base throughput, 5 apps; Pay as You Go $0.525 per 1M CU, 10,000 CU/s; Enterprise custom

## G05 — https://www.alchemy.com/docs

- Requested URL: <https://www.alchemy.com/docs>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 209640 bytes, SHA-256 `a8552b795917ef2f37dd79c9f190698e77b9352c864651cc129bb014231dde13`
- Claims:
  - `G05-1` (STATED): Alchemy docs home: webhooks across 80+ chains; no rate-limit number on this page

## G06 — https://www.alchemy.com/docs/reference/prices-api-faq

- Requested URL: <https://www.alchemy.com/docs/reference/prices-api-faq>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:36:28 PST (America/Los_Angeles)
- Raw response: 156493 bytes, SHA-256 `fa661f723163a055295976da9b16ec8e7eff5f1d79e94c5ed0b08c945b28e46e`
- Claims:
  - `G06-1` (STATED): Alchemy Prices API FAQ: rate limits Free 300 requests/hour; Pay As You Go 10K requests/hour; Enterprise no limits except account throughput; data from 10+ CEXes and 100+ DEXes; top 1000+ token symbols by market cap
