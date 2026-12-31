# Aave Health Feed API

A paid API for live Aave V3 account health and nominal liquidation bonus on the 97-account Ethereum mainnet watchlist. Built to run on the Cloudflare Workers Free plan and the D1 Free tier, sold on API.market.

Status: **live** at https://aave-health-api.chronos707.workers.dev (deployed 2026-12-30 17:04 PST). API.market product `aave-health-feed` is **In Review** with checklist 3/3; store setup is 4/5 and payout details are the last step (only Chenzo can supply them). D1 database `aave-health-api` id `472d999d-3d86-4289-bca0-384945ae283f` is in `wrangler.jsonc`. The live build is older than the latest branch: `/capabilities`, `/apis.json`, `/pricing`, `/health` and `/admin/revenue` exist on the branch and pass local `npm run verify`, but they return HTTP 404 on the live host until the branch is redeployed and migration `0002_revenue.sql` is applied to the remote D1. No Cloudflare API token was available in the workspace on 2026-12-31, so the redeploy is the one open step (see `docs/REMAINING.md`). Remaining steps are in `docs/REMAINING.md`; the revenue tracker is in `docs/REVENUE.md`.

Live proof (2026-12-30 22:02:54 PST, block 26748350, https://mainnet.gateway.tenderly.co): `GET /v1/health` HTTP 200, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00, 0 failed; a second call returned `X-Cache: HIT`; `GET /v1/health/0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` HTTP 200 with `hasDebt: false` and `healthFactor: null`; `GET /v1/usage` HTTP 200; `GET /v1/health/0x1234` HTTP 400 `INVALID_ADDRESS`; `GET /apis.json` and `GET /capabilities` return HTTP 404 until redeploy.

## What it does

- `GET /v1/health`: live feed of every watched account with debt, lowest health factor first, read at one pinned block through Multicall3. Cached 12 seconds at the edge.
- `GET /v1/health/{address}`: live read for one watched account.
- `GET /v1/usage`: the calling key's usage and limits for the UTC day.
- `POST /v1/keys/free`: self-serve free key, 100 calls a day.
- `POST /admin/keys`, `POST /admin/keys/{id}/revoke`, `GET /admin/usage`: admin routes protected by `ADMIN_TOKEN`; used to issue a paid key after payment is confirmed.
- `GET /`, `GET /docs`, `GET /pricing`, `GET /capabilities`, `GET /openapi.json`, `GET /apis.json`, `GET /health`, `GET /healthz`: info page, API docs page, public pricing and docs page with the purpose statement, public capability page for the listing (accounts, fields, update cadence, pricing and a real live sample), OpenAPI spec, APIs.json profile with auth, pricing and sample request and response, health check.
- `GET /admin/revenue`, `POST /admin/revenue`: admin-only usage and revenue report (calls by plan, free versus paid, dollars earned starting at $0.00) and the route that records one confirmed sale. It never charges anyone or changes a plan. See `docs/REVENUE.md`.

Purpose statement shown on the home, docs, pricing and capability pages and in the listing: **live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units**. The pages also state that the current watchlist is 97 Ethereum mainnet accounts and that the December 20, 2026 Base and Arbitrum One scan found 0 qualifying accounts.

## Plans and caps

| Plan | Daily limit | How |
| --- | --- | --- |
| Free | 100 calls a day | `POST /v1/keys/free` |
| Paid | 10,000 calls a day (300,000 calls a month on API.market) | $29 a month via API.market, or admin-issued direct key after payment |
| All traffic | 100,000 metered calls a day | Hard edge cap in the Worker; refuses with 503 past the cap |

The day is a UTC calendar day. D1 metering writes one row per metered call, so 100,000 calls write at most 100,000 rows, inside the D1 free tier.

## Checks

```bash
npm install
npm run verify
```

`verify` runs `check:docs`, `typecheck`, `lint` (zero warnings), `test` (vitest, 34 tests), and `test:e2e` (local wrangler dev plus local D1 plus a local mock RPC, guard checks including `/pricing`, `/health`, `/capabilities`, `/apis.json` and `/admin/revenue`). `npm run prove:guards` breaks each of the 9 guards on purpose, confirms the check fails (red), restores it and confirms it passes (green).

Local dev with real chain reads:

```bash
npx wrangler d1 migrations apply aave-health-api --local
npx wrangler dev --var ADMIN_TOKEN:local-admin --var MARKETPLACE_KEY:local-market
```

## Layout

- `src/index.ts`: Worker entry, routing, auth, metering, caching.
- `src/aave.ts`: Multicall3 encoding and decoding, live read, feed build.
- `src/metering.ts`: atomic D1 UPSERT for per-key and global daily caps.
- `src/keys.ts`: key generation, SHA-256 hashing, key store.
- `src/config.ts`: chain constants, selectors, limits, env parsing.
- `src/pages/`: info page, API docs page and the public capability page (`capabilities.html`).
- `src/data/watchlist.json`: 97-account watchlist copied from `aave-keeper-base` main.
- `migrations/0001_init.sql`: D1 schema (`api_keys`, `usage_day`). `migrations/0002_revenue.sql`: revenue ledger (`revenue_entry`, starts empty at $0.00).
- `openapi.json`: API.market import spec. `apis.json`: APIs.json profile served at `/apis.json` for directories such as APIs.io.
- `listing/`: one file per place: `api-market.md`, `rapidapi.md`, `publicapis.md`, `apis-io.md`, `qveris.md`, `shibui.md`, `roic.md`, `public-apis-org.md`, `public-api-lists.md`, `apis-guru.md`; logo in `listing/assets/`.
- `docs/`: marketplace research, `LISTING-SITES.md` (the six links and verdicts with read times), payout route, deploy steps, remaining items, revenue tracker (`REVENUE.md`).
- `test/`, `scripts/`: unit tests, end-to-end guard checks, docs checks.

## Sources

- Aave health read: Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` on Ethereum mainnet, `getUserAccountData` via Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`.
- Watchlist: https://github.com/vinnieboy707/aave-keeper-base main, `data/liquidation-scout/watchlist.json`, fetched 2026-12-30 00:33 PST.
- Marketplace and Cloudflare facts: `docs/MARKETPLACE-RESEARCH.md` with URLs and California read times.
