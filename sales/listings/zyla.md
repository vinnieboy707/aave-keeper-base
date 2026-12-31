# Zyla API Hub listing

Status: prepared, not submitted. Needs Chenzo's Zyla login and email verification. Listing is free. Zyla keeps 20% of subscription revenue and pays the provider 80% (tiered by uptime; processing and refunds are deducted first, and a 2% payout-gateway fee applies).

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/ (do not put URLs in the Zyla listing text; use this page for buyers outside Zyla).

## Facts checked live (2026-12-31)

- Register: https://zylalabs.com/register?type=dev (free; email verification; GitHub sign-in also offered)
- Publishing docs: https://zylalabs.com/docs/publishing
- Quality rules: https://zylalabs.com/docs/quality-rules
- Earnings/rev share: https://zylalabs.com/docs/earn

## Requirements that affect this API

- At least one endpoint with a real example response.
- At least three active paid monthly plans, each with more calls than the cheaper plan.
- Rate limit per minute must be between 60 and 240.
- No email addresses, websites, phone numbers, social profiles or outside contact details anywhere in the listing (name, descriptions, endpoints, FAQs, examples).
- OpenAI/OpenAPI import is supported: upload `sales/listings/aave-health-openapi.json`.

## Plans proposal (needs Chenzo's decision and a Worker change)

The current paid direct key is capped at 10,000 calls a day (300,000 a month). Zyla requires three paid plans with rising call quotas. The plans below cannot be delivered without a Worker change (higher daily limits per key or multiple keys per plan). Choose one path before publishing:

- Path A: raise paid daily limits in the Worker, then use the three plans below.
- Path B: keep the 10,000/day cap and do not publish Zyla (the three-plan rule cannot be met with one key).
- Path C: sell one key per plan with a higher daily limit only after Chenzo approves the limit change.

| Plan | Price | Requests per month | Rate limit | Notes |
|---|---|---|---|---|
| Basic | $29/month | 300,000 | 60/minute | 10,000 calls a day |
| Pro | $59/month | 600,000 | 120/minute | Needs 20,000 calls a day in the Worker |
| Premium | $99/month | 1,200,000 | 240/minute | Needs 40,000 calls a day in the Worker |

Do not enable the Pro and Premium plans until the Worker enforces those limits. The all-traffic cap is 100,000 metered calls a day, so these plans eat most of it; check the cap before selling them.

## Name and short description (English, at least 50 characters)

Name: `Aave Health Feed API`

Short description:
> Live Aave V3 account health for a 97-account Ethereum mainnet watchlist, with health factor, debt, collateral and nominal liquidation bonus read at one pinned block.

## Long description

Aave Health Feed returns live Aave V3 account health for a fixed 97-account Ethereum mainnet watchlist. Accounts had at least $100,000 of debt and a health factor at or below 1.10 at the last scout run.

Each call reads the Aave V3 Pool through Multicall3 at one pinned block and returns exact values: health factor with 18 decimals, total debt and total collateral in USD with 8 decimals, weighted liquidation threshold in basis points, nominal 5% liquidation bonus and bonus in USD, belowOne and hot flags, the pinned block, and read time in UTC and California time.

Endpoints:
- `GET /v1/health` returns every watched account that has debt, lowest health factor first.
- `GET /v1/health/{address}` returns one watched account. An address outside the watchlist returns 404 and costs no call.

A failed chain read returns HTTP 503 and no numbers. The API never returns zero, a default or an old value as fresh. Successful reads are cached for 12 seconds, about one block.

Free plan: 100 calls a day through `POST /v1/keys/free`, no card. Paid plans start at $29 a month. Limits reset at 00:00 UTC.

The feed covers Ethereum mainnet only. Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. This is market data, not financial advice. Health is a point-in-time read at one block and does not predict future health. The bonus is the nominal 5% watch bonus, not a per-collateral quote.

## Example response (shortened, real shape)

```json
{
  "data": {
    "schema": "aave-health-feed/v1",
    "block": "Pinned block number",
    "readAt": "UTC timestamp",
    "readAtCalifornia": "California timestamp",
    "counts": { "watchlistSize": 97, "withDebt": 85, "zeroDebt": 12, "belowOne": 0, "hot": 0 },
    "accounts": [
      {
        "address": "0x...",
        "healthFactor": "1.000000000000000000",
        "healthFactorRaw": "1000000000000000000",
        "totalDebtUsd": "0.00000000",
        "totalCollateralUsd": "0.00000000",
        "liquidationThresholdBps": 9500,
        "liquidationBonusBps": 10500,
        "bonusUsd": "0.0000000000",
        "belowOne": false,
        "hot": false
      }
    ]
  }
}
```

Use real values from a live call in the final listing; the zeros above are placeholders and must be replaced before submitting.

## Steps (stop at login, verification or payout/tax fields)

1. Register at https://zylalabs.com/register?type=dev and verify the email.
2. In the provider dashboard, choose **Add new API**, import `sales/listings/aave-health-openapi.json`.
3. Paste the name and descriptions. Do not add URLs, emails or contact details.
4. Add the endpoints and a real example response from `GET /v1/health`.
5. Configure the plans after Chenzo picks Path A, B or C.
6. Confirm the gateway sends `X-API-Key` with a direct Worker key, or add Worker support for Zyla's key header. Test one call and confirm HTTP 200.
7. Submit for review. Tax and payout details are only needed before a payout; do not enter them without Chenzo.
