# Postman API Network listing

Status: prepared, not submitted. Needs Chenzo's Postman account/team. Listing is free. Postman does not bill callers, so there is no marketplace fee and no revenue share; buyers pay through API.market or a direct key.

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/

## Facts checked live (2026-12-31)

- Network: https://www.postman.com/explore
- Create a public workspace: https://www.postman.com/workspace/create?default=public
- Publishing docs: https://learning.postman.com/docs/postman-api-network/showcase/publish/overview/
- Publisher verification (optional badge): https://learning.postman.com/docs/postman-api-network/showcase/prepare/verify-publisher-team

## Steps (stop at login or team setup)

1. Log in to Postman. Open https://www.postman.com/workspace/create?default=public and create a public workspace named `Chronos707 Aave Health Feed`.
2. In the workspace, choose **Import** and upload `sales/listings/aave-health-openapi.json`. Postman converts it to a collection with both requests.
3. Add collection variables: `baseUrl` = `https://aave-health-api.chronos707.workers.dev`, `apiKey` = leave blank (secret, not saved to the public workspace).
4. On both requests, set header `X-API-Key: {{apiKey}}`.
5. Add a collection description with the purpose line, endpoints, free tier and paid price.
6. Add a public example or documentation note: get a free key with `POST {{baseUrl}}/v1/keys/free`, then call `GET {{baseUrl}}/v1/health`.
7. Publish the workspace so it appears in Postman API Network. If Postman asks for a public team profile, add the product website `https://aave-health-api.chronos707.workers.dev/` and description.
8. Do not put a real API key in a public example, collection variable, or saved example response.

## Collection description

Purpose line:
> Live Aave V3 account health for a 97-account Ethereum mainnet watchlist. Each call returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus, read at one pinned block.

Endpoints:
- `GET /v1/health` — full feed, lowest health factor first. One call.
- `GET /v1/health/{address}` — one watched account. 404 for an address outside the watchlist, no call charged.
- `GET /v1/usage` — check daily usage (needs a valid key, costs no call).
- `POST /v1/keys/free` — get a free key, 100 calls a day, no card. Shown once.

Pricing: $29/month for up to 300,000 calls a month (10,000 a day). Free tier: 100 calls a day.

Auth: `X-API-Key: {{apiKey}}`. Errors: 400 `INVALID_ADDRESS`, 401 `MISSING_API_KEY` / `INVALID_API_KEY` / `KEY_REVOKED`, 404 `ACCOUNT_NOT_IN_WATCHLIST`, 429 `PLAN_DAILY_LIMIT`, 503 `GLOBAL_DAILY_CAP` / `UPSTREAM_READ_FAILED` / `UPSTREAM_DECODE_FAILED` / `METERING_UNAVAILABLE`.

Scope: Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Market data only, not financial advice. Health is a point-in-time read at one block and does not predict future health. The bonus is the nominal 5% watch bonus, not a per-collateral quote.

Website: https://aave-health-api.chronos707.workers.dev/
Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/
Docs: https://aave-health-api.chronos707.workers.dev/docs
