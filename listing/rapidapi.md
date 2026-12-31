# RapidAPI Listing Content (secondary, not submitted)

RapidAPI is the second choice. Its marketplace fee is 25% and payouts are PayPal only (https://docs.rapidapi.com/docs/payouts-and-finance.md, read 2026-12-30 00:21 PST). Do not submit this unless API.market rejects the listing or Chenzo chooses RapidAPI. Submitting needs his login, so it is not done here.

## API name

Aave Health Feed

## Short description

Live Aave V3 health factor, debt, collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist.

## Long description

Aave Health Feed returns live health numbers for a fixed 97-account Ethereum mainnet watchlist. Every response is read from the Aave V3 Pool at one pinned block through Multicall3. Each account carries its exact health factor with 18 decimals, total debt and collateral in US dollars with 8 decimals, liquidation threshold in basis points, nominal liquidation bonus in basis points and US dollars, and `belowOne` and `hot` flags.

Endpoints:

- `GET /v1/health` returns the full watchlist feed, lowest health factor first, plus your usage for the day.
- `GET /v1/health/{address}` returns one watched account. An address outside the watchlist returns 404 and costs no call.

Example request through RapidAPI (replace `YOUR_RAPIDAPI_KEY` and use the endpoint URL RapidAPI shows on the listing):

```bash
curl "https://aave-health-feed.p.rapidapi.com/v1/health" \
  -H "x-rapidapi-key: YOUR_RAPIDAPI_KEY" \
  -H "x-rapidapi-host: aave-health-feed.p.rapidapi.com"
```

The response shape is the same JSON as on API.market: `{ "data": { "schema": "aave-health-feed/v1", "block", "readAt", "counts", "accounts": [...], "zeroDebtAddresses": [...] }, "usage": {...} }`. The full example response and every field are in `listing/api-market.md` and on the API docs page.

Data source: Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` on Ethereum mainnet through Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`. Failed reads return 503 and never zero or stale numbers. Successful reads are cached for 12 seconds.

Limits: market data only, not financial advice. Nominal 5% bonus used by the keeper watch, not a per-collateral quote. Ethereum mainnet only.

## Categories

- Finance
- Data

## Plans

| Plan | Price | Quota | Notes |
| --- | --- | --- | --- |
| BASIC (Free) | $0 | 3,000 requests a month | Hard limit, no overage. About 100 calls a day. |
| PRO | $29 a month | 300,000 requests a month | Hard limit, no overage. About 10,000 calls a day. |

RapidAPI quotas are monthly and support hard limits (https://docs.rapidapi.com/docs/hub-listing-monetize-tab.md, read 2026-12-30 00:21 PST). The Worker still enforces its own daily caps and the 100,000-call daily global cap.
