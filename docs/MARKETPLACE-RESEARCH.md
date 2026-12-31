# Marketplace research and decision

Read on 2026-12-30 between 00:14 and 00:39 PST (California time). Every number below names its source. These are current pages fetched in this session, not numbers from memory.

## Decision

**Use API.market.** It is faster to go live (free to list, most providers live the same day, review 1 to 3 business days), its fee is lower (up to 20%, so Chenzo keeps 80%), and payouts go to bank transfer or PayPal with a $50 minimum. RapidAPI charges 25% and pays only through PayPal, reduced by the PayPal processing fee, in the following month.

API.market is prepared in full in `listing/api-market.md` and `openapi.json`. RapidAPI content is prepared in `listing/rapidapi.md` at no cost and no account work.

## API.market facts

| Fact | Value | Source | Read time (PST) |
| --- | --- | --- | --- |
| Platform fee | Up to 20%; seller keeps 80%; renegotiable after $2,500 MRR | https://api.market/seller | 2026-12-30 00:19 |
| Listing fee | Free to list, no upfront or monthly platform fee | https://api.market/seller and https://api.market/faq | 2026-12-30 00:19 |
| Who handles keys and billing | API.market handles authentication (customers generate and manage their own API keys), billing, rate limits and routing; payments and payouts run through Stripe | https://docs.api.market/seller-docs/api-seller-console.md | 2026-12-30 00:16 |
| Backend auth | Seller configures the auth API.market uses to call the backend: None, API Key header, Bearer, Basic or Query Param. Buyer authenticates with API.market using the buyer's own key | https://docs.api.market/seller-docs/importing-an-api-source.md | 2026-12-30 00:16 |
| Plan types | Free trial ($0, 7 days, up to a unit count, once per customer), Monthly subscription (price + included units; stop calls or charge overage), Pay as you go | https://docs.api.market/seller-docs/what-is-a-pricing-plan.md | 2026-12-30 00:17 |
| Per-subscriber rate limit | Whole number 1 to 1,000 requests per second; default 10 when left empty | https://docs.api.market/seller-docs/what-is-a-pricing-plan.md | 2026-12-30 00:17 |
| Metering | Per call by default; API.market counts units and stops calls when included units run out | https://docs.api.market/seller-docs/what-is-a-pricing-plan.md | 2026-12-30 00:17 |
| Review | Title, subtitle (under 160 characters), description with examples and cURLs, categories, at least one plan, then Send for Review. Review usually takes 1 to 3 business days | https://docs.api.market/seller-docs/submitting-for-review.md | 2026-12-30 00:18 |
| Payout methods | Bank transfer (account number, routing number, SWIFT/BIC, purpose code) or PayPal (email) | https://docs.api.market/seller-docs/adding-payout-details.md | 2026-12-30 00:18 |
| Payout schedule | Processed monthly, 30 days after the earning period ends; minimum payout $50 USD; under $50 rolls over | https://docs.api.market/seller-docs/adding-payout-details.md | 2026-12-30 00:18 |
| Payout fee | The payout page states no payout fee for bank transfer or PayPal. The Terms say provider financial terms are in a separate agreement or the provider dashboard | https://docs.api.market/seller-docs/adding-payout-details.md and https://api.market/terms_of_service | 2026-12-30 00:19 |
| Buyer call URL pattern | `https://prod.api.market/api/v1/{workspace-slug}/{product-slug}/{endpoint-path}` with header `x-api-market-key` | https://docs.api.market/seller-docs/testing-your-apis-and-products.md | 2026-12-30 00:23 |
| Store name and slug | Settings -> Store Settings; store name max 16 characters; slug max 16 characters | https://docs.api.market/seller-docs/adding-store-details.md | 2026-12-30 00:18 |

## RapidAPI facts

| Fact | Value | Source | Read time (PST) |
| --- | --- | --- | --- |
| Marketplace fee | Flat 25% on all payments through the API Hub, in force since November 15, 2025. Does not cover PayPal payout fees | https://docs.rapidapi.com/docs/payouts-and-finance.md | 2026-12-30 00:21 |
| Payout method | PayPal only | https://docs.rapidapi.com/docs/payouts-and-finance.md | 2026-12-30 00:21 |
| Payout timing | Charges for a month are consolidated and paid at the end of the following month, reduced by the marketplace fee and PayPal processing fee | https://docs.rapidapi.com/docs/payouts-and-finance.md | 2026-12-30 00:21 |
| Plan quotas | Monthly quota; hard limit stops calls, soft limit charges overage | https://docs.rapidapi.com/docs/hub-listing-monetize-tab.md | 2026-12-30 00:21 |

## Money per sale

- API.market at $29 a month: $29 x 80% = **$23.20** before any payout fee. Fee "up to 20%" from https://api.market/seller, read 2026-12-30 00:19 PST.
- RapidAPI at $29 a month: $29 x 75% = $21.75, then PayPal processing fee. Fee 25% from https://docs.rapidapi.com/docs/payouts-and-finance.md, read 2026-12-30 00:21 PST.

## Cloudflare limits that shape the design

Read 2026-12-30 between 00:20 and 00:22 PST.

| Limit | Value | Source |
| --- | --- | --- |
| Workers Free requests | 100,000 a day, reset at midnight UTC; Error 1027 past the limit | https://developers.cloudflare.com/workers/platform/limits/ |
| Workers Free CPU | 10 ms per request | https://developers.cloudflare.com/workers/platform/limits/ |
| Workers Free subrequests | 50 per request | https://developers.cloudflare.com/workers/platform/limits/ |
| KV Free | 100,000 reads a day, 1,000 writes a day, 1 GB | https://developers.cloudflare.com/kv/platform/limits/ |
| D1 Free | 5 million rows read a day, 100,000 rows written a day, 5 GB total, 10 databases; resets 00:00 UTC; queries fail past the limit | https://developers.cloudflare.com/d1/platform/pricing/ |

KV is not used for metering: 1,000 writes a day is far below the 100,000-call cap. D1 is used: one atomic UPSERT per metered call writes one row (the UTC day row holds the global count and a JSON object of per-key counts), so a full 100,000-call day writes at most 100,000 rows, inside the D1 free tier. No paid feature is used.

## Plan mapping

The decided plans: free 100 calls a day, then $29 a month for 10,000 calls a day.

- API.market free trial: $0, 7 days, 700 calls (100 a day for 7 days), one per customer.
- API.market Pro: $29 a month, 300,000 calls a month (10,000 a day for a 30-day month), hard stop when used up, no overage.
- Ongoing free tier: `POST /v1/keys/free` on the Worker issues a direct free key capped at 100 calls a day at the edge. API.market's plan types do not include a permanent daily free tier, so this endpoint provides it at no cost.
- Per-buyer daily limits: direct free keys stop at 100 a day and direct paid keys stop at 10,000 a day at the edge. API.market buyer keys are checked and metered by API.market, which enforces the monthly quota and the per-subscriber rate limit. API.market does not forward buyer identity to the backend by default, so the Worker does not know which marketplace buyer made a call; it enforces the 100,000-call global daily cap for all marketplace traffic. See `docs/REMAINING.md`.
