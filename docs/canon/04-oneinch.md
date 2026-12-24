# 1inch Business APIs canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## O01 — https://business.1inch.com/portal/documentation/apis/swap/classic-swap/introduction

- Requested URL: <https://business.1inch.com/portal/documentation/apis/swap/classic-swap/introduction>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 664078 bytes, SHA-256 `111a458b6ea560f3154b100a9cdd5ab91343ffb14c4b7ffd2840cffef2879ebd`
- Claims:
  - `O01-1` (STATED): 1inch Classic Swap API (Pathfinder v6.1) finds quotes and swap calldata; supported chains include Ethereum 1, Base 8453 and Arbitrum 42161
  - `O01-2` (NOT STATED): Higher RPS, expanded quotas or sustained performance need paid plans; no numeric limit is stated on the introduction page

## O02 — https://business.1inch.com/portal/documentation/apis/swap/classic-swap/quick-start

- Requested URL: <https://business.1inch.com/portal/documentation/apis/swap/classic-swap/quick-start>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 849406 bytes, SHA-256 `635d4f12a5225c3e935d9e71035966151e30378cb1b4f268132f86c2f7a4b826`
- Claims:
  - `O02-1` (STATED): Classic Swap quick start on Base swaps 100000 USDC base units (0.1 USDC, 6 decimals) with 1% slippage example
  - `O02-2` (STATED): Quick start uses API base URL https://api.1inch.com

## O03 — https://business.1inch.com/portal/documentation/apis/spot-price/quick-start

- Requested URL: <https://business.1inch.com/portal/documentation/apis/spot-price/quick-start>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 722492 bytes, SHA-256 `e54e6bfaa7fa80ec8b53464a47546f3a8537b5a7b8d4585826b90bc59fce80ac`
- Claims:
  - `O03-1` (STATED): Spot Price API version v1.1; sample URL https://api.1inch.com/price/v1.1/1 for all prices and /price/v1.1/{chain}/{tokens} for requested tokens

## O04 — https://business.1inch.com/portal/documentation/faq/api-troubleshooting

- Requested URL: <https://business.1inch.com/portal/documentation/faq/api-troubleshooting>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 654662 bytes, SHA-256 `b8fb388266953e295c15729f0e8cde5f6d1659d45bdb31eab32a62ad7da3a9ea`
- Claims:
  - `O04-1` (STATED): Free public API usage was reduced to 1 request per second (rps) as of August 2023; per-second 429 responses carry X-RateLimit-Retry-After
  - `O04-2` (STATED): X-SubscriptionLimit remaining and reset headers refresh within roughly 35 to 50 seconds and are approximate; absent on unlimited quota, unauthenticated responses and 429 responses from the per-second RPS limiter
  - `O04-3` (STATED): Insufficient Liquidity error notes an aggregated source should have at least 10k of a connector token liquidity

## O05 — https://business.1inch.com/portal/documentation/faq/infrastructure-fee

- Requested URL: <https://business.1inch.com/portal/documentation/faq/infrastructure-fee>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 624405 bytes, SHA-256 `fa77e7e0772b403fac48149d5a350d6b072f3391a384f4cae0e293da34354abd`
- Claims:
  - `O05-1` (STATED): Swap API infrastructure fees by plan: Dev 10 bps stable and 30 bps non-stable; Startup 7 bps and 20 bps; Pro 4 bps and 10 bps; Business 2 bps and 5 bps
  - `O05-2` (STATED): 1inch interfaces or channels may incur 0 to 5 bps for stable pairs and 0 to 30 bps for non-stable pairs

## O06 — https://business.1inch.com/portal/support/article/8703748

- Requested URL: <https://business.1inch.com/portal/support/article/8703748>
- Status: FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 61547 bytes, SHA-256 `67a967e4c661bafc0ca37b47eebf2e65c893b55ee4b12a03f0c42e16a8436318`
- Claims:
  - `O06-1` (FAILED): FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content)

## O07 — https://business.1inch.com/portal/documentation/payment-methods/subscriptions/subscriptions

- Requested URL: <https://business.1inch.com/portal/documentation/payment-methods/subscriptions/subscriptions>
- Status: FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 35563 bytes, SHA-256 `2305a517f61f81588cdefd11d6bc0e9b6c5be5b7abf3469924a6539af44d74d6`
- Claims:
  - `O07-1` (FAILED): FAILED — HTTP 200 portal shell with only the title "1inch Business Portal" (21 readable characters, no article content)

## O08 — https://business.1inch.com/pricing

- Requested URL: <https://business.1inch.com/pricing>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 380409 bytes, SHA-256 `805d7d05373f44d473a57dc3ed432ebf9cdae399f2341c5824c9d0a1bf79c4c3`
- Claims:
  - `O08-1` (STATED): Dev free plan: 100,000 calls per month, 60 requests per minute, 3 WebSocket connections, 1 application, 1 API key, 3 users
  - `O08-2` (STATED): Startup $149 per month annual or $199 monthly, 1,000,000 calls per month and 10 requests per second; Professional $299 or $399, 3,000,000 calls per month and 20 requests per second; Business $599 or $799, 7,000,000 calls per month and 40 requests per second
  - `O08-3` (STATED): x402 pay as you go starts at $0.00018 per API call in USDC on Base with a $2 minimum deposit; prices exclude infrastructure fees and the pricing page shows 0 swap infrastructure fees for x402
