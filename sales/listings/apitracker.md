# APITracker listing

Status: prepared, not submitted. Basic listings are free and need no account or GitHub login. APITracker reviews every request for accuracy.

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/

## Facts checked live (2026-12-31)

- Submit: https://apitracker.io/submit
- Pricing/advertise: https://apitracker.io/advertise — basic listings and factual updates are free; no payment or backlink required. Paid category sponsorship is optional; do not buy it.

## Form fields

- Listing type: API
- Name: `Aave Health Feed`
- Website: `https://aave-health-api.chronos707.workers.dev/`
- Pricing and docs: `https://vinnieboy707.github.io/chronos-docs/aave-health/`
- Docs: `https://aave-health-api.chronos707.workers.dev/docs`
- OpenAPI / repo: `https://aave-health-api.chronos707.workers.dev/openapi.json`
- Description (20–2,000 characters):
> Aave Health Feed returns live Aave V3 account health for a fixed 97-account Ethereum mainnet watchlist. Each call reads one pinned block and returns health factor, total debt, total collateral, weighted liquidation threshold and the nominal 5% liquidation bonus. Endpoints: GET /v1/health (full feed, lowest health first) and GET /v1/health/{address} (one watched account). A failed read returns 503, never stale or zero numbers. Free tier: 100 calls a day via POST /v1/keys/free, no card. Paid: $29 a month for up to 300,000 calls a month (10,000 a day). Auth: X-API-Key header. Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Market data only, not financial advice.

- Maintainer evidence (optional): the product page and docs above; the OpenAPI file is public at the URL above.
- Do not add contact details unless the form asks; use Chenzo's own email if required.

## Steps

1. Open https://apitracker.io/submit.
2. Fill the fields above and submit.
3. Stop if it asks for payment or a backlink. Basic listing is free.
