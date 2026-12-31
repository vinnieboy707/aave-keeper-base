# RapidAPI Hub listing

Status: prepared, not submitted. Needs Chenzo's RapidAPI login. Listing is free; RapidAPI keeps a flat 25% of payments made through the Hub (since 15 Nov 2025) and pays providers by PayPal only, at the end of the month after the charge.

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/

## Facts checked live (2026-12-31)

- Provider dashboard: https://rapidapi.com/provider (Studio: https://rapidapi.com/studio)
- Add API docs: https://docs.rapidapi.com/docs/add-api-getting-started
- Monetize docs: https://docs.rapidapi.com/docs/hub-listing-monetize-tab
- Payout/fee docs: https://docs.rapidapi.com/docs/payouts-and-finance
- Personal APIs go public with a switch. A team API needs an org admin.

## Steps (stop at any login, email verification, or PayPal/billing field)

1. Sign up or log in at https://rapidapi.com/provider and verify the email.
2. Pick **Personal** in the top-right dropdown, then click **Add API Project**.
3. Name: `Aave Health Feed`. Description: use the short description below. Category: `Finance` (or `Data` if Finance is not shown). Team: Personal. Import: OpenAPI, upload `sales/listings/aave-health-openapi.json`.
4. Confirm the two endpoints imported: `GET /v1/health` and `GET /v1/health/{address}`.
5. **Hub Listing > General**: paste the long description, set Product Website to `https://aave-health-api.chronos707.workers.dev/`, set Terms to `https://aave-health-api.chronos707.workers.dev/docs`. Upload a square PNG/JPEG logo (max 500x500) if one exists; otherwise RapidAPI assigns a random image.
6. **Hub Listing > Definitions / Security**: confirm the base URL is `https://aave-health-api.chronos707.workers.dev` and the security header is `X-API-Key`.
7. **Gateway check**: RapidAPI sends `X-RapidAPI-Key`. The Worker does not accept that header today. Either add a Worker change to accept the RapidAPI gateway, or configure a fixed `X-API-Key` header in the endpoint definition. Test one call in the RapidAPI console and confirm HTTP 200 before going public.
8. **Hub Listing > Monetize > Public Plans**: keep BASIC free and add PRO. Values below.
9. Tick the rights-to-publish box, set Visibility to Public, save, then open the public page logged out and make one test call.

## Short description (search tile)

Live Aave V3 account health for 97 Ethereum mainnet borrowers: health factor, debt, collateral and nominal liquidation bonus, read at one pinned block.

## Long description

Aave Health Feed returns live Aave V3 account health for a fixed 97-account Ethereum mainnet watchlist. Accounts had at least $100,000 of debt and a health factor at or below 1.10 at the last scout run.

Every call reads the Aave V3 Pool through Multicall3 at one pinned block and returns exact values:
- health factor (18 decimals)
- total debt and total collateral in USD (8 decimals)
- weighted liquidation threshold in basis points
- nominal liquidation bonus (5%) and bonus in USD
- belowOne and hot flags
- the pinned block, read time in UTC and in California time

Endpoints:
- `GET /v1/health` — every watched account that has debt, lowest health factor first. Costs one call.
- `GET /v1/health/{address}` — one watched account. Addresses outside the watchlist return 404 and cost no call.

A failed chain read returns HTTP 503 and no numbers. The API never returns zero, a default or an old value as fresh. Successful reads are cached at the edge for 12 seconds, about one block.

Free plan: 100 calls a day. Get a key with `POST /v1/keys/free` (no card) and send it in `X-API-Key`.

Paid plan: $29 a month for up to 300,000 calls a month (10,000 calls a day).

Limits: 100 calls a day per free key, 10,000 a day per paid key, 100,000 metered calls a day across all traffic. Limits reset at 00:00 UTC.

Scope: Ethereum mainnet only. Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. This is market data, not financial advice. Health is a point-in-time read at one block and does not predict future health. The bonus is the nominal 5% watch bonus, not a per-collateral quote.

Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/
Docs: https://aave-health-api.chronos707.workers.dev/docs

## Plans

| Plan | Price | Requests per month | Notes |
|---|---|---|---|
| BASIC | $0 | 3,000 | Free tier, about 100 calls a day. Hard limit. |
| PRO | $29/month | 300,000 | Paid tier, about 10,000 calls a day. Hard limit. |
| ULTRA | leave off | — | Do not enable until the Worker can serve a higher daily limit. |
| MEGA | leave off | — | Do not enable until the Worker can serve a higher daily limit. |

Set overage to off (hard limit) so RapidAPI blocks calls past the plan quota. The Worker also enforces the daily limits.

## After Chenzo's yes

- Check the public page: `https://rapidapi.com/<user>/api/aave-health-feed`
- Make one call through the RapidAPI proxy and confirm 200, then one call with a bad key and confirm 401.
