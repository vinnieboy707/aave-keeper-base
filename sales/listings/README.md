# Aave Health Feed: marketplace listing pack

Status on 2026-12-31 (California time): the marketplace listings below are prepared, not submitted. Every marketplace below needs Chenzo's login or identity. No fee was paid and no billing details were entered. The free public directory PRs already opened are tracked in `../pages-submitted.md`.

Product page: https://aave-health-api.chronos707.workers.dev/
Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/
Docs: https://aave-health-api.chronos707.workers.dev/docs
OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json (local copy: `aave-health-openapi.json`)
Existing listing: https://api.market/store/chronos707 (org APIStoreID `cmyavkdjh01d2vu12rjn3zejl`, In Review, revenue $0.00)
Python note: live check on 2026-12-31 returned 201 from `POST /v1/keys/free` and 200 from `GET /v1/health` (schema `aave-health-feed/v1`, watchlist 97, 85 accounts with debt, free plan, daily limit 100).

## Shared copy

Purpose line:
> Live Aave V3 account health for a 97-account Ethereum mainnet watchlist. Each call returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus, read at one pinned block.

What the feed is, in plain words:
- 97 borrower accounts on Ethereum mainnet (at least $100k debt and health factor at or below 1.10 at the last scout run).
- `GET /v1/health` returns every watched account with debt, lowest health first.
- `GET /v1/health/{address}` returns one watched account.
- Fields: `healthFactor` (18 decimals), `totalDebtUsd`, `totalCollateralUsd` (8 decimals), `liquidationThresholdBps`, `liquidationBonusBps`, `bonusUsd`, `belowOne`, `hot`, `block`, `readAt`, `readAtCalifornia`.
- Failed reads return 503. The feed never returns zero, a default or an old value as fresh.
- Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. The feed is Ethereum mainnet only.
- Market data only, not financial advice. Health is a point-in-time read at one block and does not predict future health. The bonus is the nominal 5% watch bonus, not a per-collateral quote.

Pricing and free tier for every listing:
- Free: 100 calls a day, no card. `POST /v1/keys/free` returns a key once.
- Paid: $29/month for up to 300,000 calls a month (10,000 calls a day).
- All traffic cap: 100,000 metered calls a day across the whole Worker.
- Limits reset at 00:00 UTC (16:00 PST in winter).

## Gateway warning (read before publishing)

The Worker accepts its own key in `X-API-Key` (or `Authorization: Bearer`). API.market has its own gateway path. RapidAPI, Zyla and Postman send their own gateway headers. Before a new marketplace listing can take paid traffic, Chenzo must do one of these:

1. Make the Worker accept that marketplace's gateway key/header, or
2. Configure the marketplace endpoint to send a direct Worker key in `X-API-Key` (and keep that key secret).

Do not publish a paid plan on a new marketplace until one test call through that marketplace returns 200. This is a small Worker change for the gateway header; it was not made in this task.

## Marketplace status

| Marketplace | Listing fee | Seller fee on sales | Needs from Chenzo | Status |
|---|---|---|---|---|
| RapidAPI Hub | Free | 25% of payments; payouts by PayPal only | Login, email verify, PayPal for payouts | Ready to submit; gateway check needed |
| Zyla API Hub | Free | 20% (seller keeps 80%) | Login, email verify, tax/payout setup before payout | Ready, but needs 3 paid tiers with rising quotas (Worker change) |
| APIs.io | Free | None for listing | Name, email, domain/APIs.json | Ready to submit |
| Postman API Network | Free | None (no billing) | Postman account/team | Ready to publish public workspace |
| APITracker | Free | None for basic listing | None (identity/editorial review) | Ready to submit |
| API.market | Free | Up to 20% | Already done | In Review |
| APIs.guru | Free | None | GitHub account | Optional; low activity, not prepared as primary |
| public-apis | Free | None | GitHub account | Not suitable: the list is for free APIs and rejects promo for paid products |

## Files

- `rapidapi.md` — copy, plans and steps
- `zyla.md` — copy, plans and steps
- `apis-io.md` — copy and steps; `apis-json.json` is the profile file
- `postman.md` — workspace and collection steps
- `apitracker.md` — form fields
- `aave-health-openapi.json` — OpenAPI 3.1 file for import
