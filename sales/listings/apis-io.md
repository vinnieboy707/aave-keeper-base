# APIs.io listing

Status: prepared, not submitted. Listing is free and there is no subscription. APIs.io says a person reads every submission. No account is needed to submit; the form asks for a company name and email, so Chenzo must submit it.

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/

## Facts checked live (2026-12-31)

- Pricing: https://apis.io/pricing — "Searching the catalog is free. So is listing your API. There is no subscription."
- Submit form: https://apis.io/add/
- Support/alternative: https://apis.io/support (info@apis.io or an api-search/inbox GitHub issue)
- Listing is a provider profile plus an APIs.json file. Optional paid services exist ($49 do the work, $99 re-profile) — do not buy them.

## Steps

1. Open https://apis.io/add/.
2. Company: `Chronos707`. Website: `https://aave-health-api.chronos707.workers.dev/`.
3. APIs.json URL or upload: host `sales/listings/apis-json.json` at a public URL (for example `https://aave-health-api.chronos707.workers.dev/apis.json` if Chenzo adds it to the Worker, or a GitHub raw URL from a public repo), or paste the JSON into the form if allowed.
4. Docs URL: `https://aave-health-api.chronos707.workers.dev/docs`
5. OpenAPI URL: `https://aave-health-api.chronos707.workers.dev/openapi.json`
6. Submit and wait for human review.

## Submit with the `apis-json.json` in this folder

The file has:
- name: Chronos707
- description: paid Aave V3 health data API for a 97-account Ethereum mainnet watchlist
- API entry: Aave Health Feed, with humanURL (docs), baseURL and an OpenAPI property
- common properties: pricing, terms, status, support (docs page only; no guessed contact)

## Copy for the form

Short description:
> Live Aave V3 account health, debt, collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read at one pinned block.

Long description:
> Aave Health Feed returns exact Aave V3 account health at one pinned Ethereum block. There is a free tier (100 calls a day, no card) and a paid plan at $29 a month for up to 300,000 calls a month. Failed reads return 503 and never return stale or zero numbers. Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Market data only, not financial advice.

Links to give:
- Product: https://aave-health-api.chronos707.workers.dev/
- Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json
- Free key: `POST https://aave-health-api.chronos707.workers.dev/v1/keys/free` (no card, 100 calls a day)
