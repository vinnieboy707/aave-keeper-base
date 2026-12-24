# OpenRouter canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## R01 — https://openrouter.ai/docs/api_reference/limits

- Requested URL: <https://openrouter.ai/docs/api_reference/limits>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 576304 bytes, SHA-256 `33628342604f12f31fcb4412ecf9b2d00dc3e395bc8cb01adcd3d484de672b09`
- Claims:
  - `R01-1` (STATED): OpenRouter free model variants (ID ending :free): 20 requests per minute; 50 requests per day when less than 10 credits purchased all time; 1,000 requests per day when at least 10 credits purchased
  - `R01-2` (STATED): Rate limits return 429; X-RateLimit-Reset gives reset time in milliseconds since Unix epoch; 1 credit = $1 USD; free_model_daily_requests reports UTC-day used, limit and remaining

## R02 — https://openrouter.ai/docs/api-reference/overview

- Requested URL: <https://openrouter.ai/docs/api-reference/overview>
- Final URL after redirect: <https://openrouter.ai/docs/api_reference/overview>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 743381 bytes, SHA-256 `64e355cfe6d4e26ccf872dab2e4ff062c8bb2b1a2a67ebc2e5582c8de0e2cdc4`
- Claims:
  - `R02-1` (STATED): OpenRouter API reference: Responses API POST /api/v1/responses and Chat Completions API POST /api/v1/chat/completions; no rate-limit numbers on this page

## R03 — https://openrouter.ai/docs/faq

- Requested URL: <https://openrouter.ai/docs/faq>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 420234 bytes, SHA-256 `5bc11aae6e007d2ed9ec5d83cf4dc8ac9ec384662fb720ec26863a5a762af88d`
- Claims:
  - `R03-1` (STATED): OpenRouter FAQ: free models have low rate limits of 50 requests per day total; with at least 10 credits purchased, free models allow 1,000 requests per day; :free is a free model variant with its own rate limits

## R04 — https://openrouter.ai/pricing

- Requested URL: <https://openrouter.ai/pricing>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 303069 bytes, SHA-256 `076f13e5c692425fc216b0b404441b27c151459600c27143c49d6d6755216af8`
- Claims:
  - `R04-1` (STATED): OpenRouter pricing: credit purchase platform fee Standard 5.5% and Business 8%; Free rate limits 50 requests/day; paid model variants have no platform-level request cap
  - `R04-2` (STATED): BYOK: provider bills inference directly; Standard and Business include $25,000 per month of list-price inference with no OpenRouter fee, then 5%; failed or fallback attempts are not billed; Free has 25+ free models and Standard/Business 800+ models
