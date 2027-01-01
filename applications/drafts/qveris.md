# QVeris provider listing request — refined draft

Original: Gmail draft r7579188951878475990 (to support@qveris.ai, created 2026-12-30 20:17 PST). SENT on 2026-12-31 at 15:47:13 PST from vinnieboy707@gmail.com (Gmail message 1a2ce80203d8df86). Exact final text is in applications/sent-log.md.
Send from: vinnieboy707@gmail.com. Only after Chenzo's yes on this exact text.

Audit of the original (3/5): clear and factual. Gaps: no category, no proposed per-call price, no question about the "Claim / correct" route or private/org listing, and no mention of redistribution, caching and AI-invocation rights, which QVeris checks before listing. Facts confirmed: QVeris has no public provider signup form; support@qveris.ai is the only published integration address (1–2 business day reply).

## To
support@qveris.ai

## Subject
Provider listing request: Aave Health Feed API (paid REST API)

## Body (exact final text)
Hello,

I want to list Aave Health Feed, a paid REST API for live Aave V3 account health, in the QVeris catalog.

What it is:
- GET /v1/health returns the full watchlist (97 Ethereum mainnet accounts with at least $100k debt), lowest health factor first.
- GET /v1/health/{address} returns one watched account.
- Each call reads the Aave V3 Pool at one pinned block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus. A failed read returns 503, never a stale or zero number.
- Auth: API key in the X-API-Key header. Free key: 100 calls a day. Paid: $29 a month for up to 300,000 calls a month (sold on API.market).

Homepage and docs: https://aave-health-api.chronos707.workers.dev/
OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

Please tell me:
1. How a new provider is added to the QVeris catalog. I did not find a provider signup page. Is there an intake form, or is the "Claim / correct" link on provider pages the right route? We are also open to a private or org-level listing.
2. What you need from us: OpenAPI spec, API key or test credential, test endpoint, logo, short and long description, category.
3. The commercial terms: who sets the per-call price and in what units, the provider revenue share, payout schedule and minimum, currency, and KYC or tax requirements.
4. Data licensing: what QVeris requires for redistribution, caching and AI-agent invocation rights, so we can confirm what we can grant.

I can provide a test key and a sample call on request.

Thank you,
Chenzo (Vincent Hernandez)

## Before send — Chenzo must confirm
1. Approve this exact text.
2. The API.market paid listing is live (the draft says so; the sales README says paid is sold on API.market).
3. A test key is ready to share.
4. Whether a public listing is acceptable or private/org only.
5. Proposed per-call price in QVeris credits, or ask them to set it.
