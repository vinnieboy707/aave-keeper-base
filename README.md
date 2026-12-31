# Aave Health Feed API

A paid API for live Aave V3 account health and nominal liquidation bonus on the 97-account Ethereum mainnet watchlist. Built to run on the Cloudflare Workers Free plan and the D1 Free tier, sold on API.market.

Status: **live** at https://aave-health-api.chronos707.workers.dev (deployed 2026-12-30 17:04 PST). D1 database `aave-health-api` id `472d999d-3d86-4289-bca0-384945ae283f` is in `wrangler.jsonc`. Remaining steps (API.market seller login, QVeris email, redeploy for `/apis.json`) are in `docs/REMAINING.md`.

Live proof (2026-12-30 17:15:43 PST, block 26746925, https://ethereum-rpc.publicnode.com): `GET /v1/health` HTTP 200, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00. GET `/apis.json` is not live yet (HTTP 404 at 17:15 PST); the latest branch must be redeployed to serve it.

Latest local live proof through the Worker with real chain data (2026-12-30 00:47:34 PST, block 26742016, https://ethereum-rpc.publicnode.com): 97 watched, 83 with debt, 14 zero debt, 19 hot, 0 below 1.00; the next call was a cache hit and answered in 0.025 s.

## What it does

- `GET /v1/health`: live feed of every watched account with debt, lowest health factor first, read at one pinned block through Multicall3. Cached 12 seconds at the edge.
- `GET /v1/health/{address}`: live read for one watched account.
- `GET /v1/usage`: the calling key's usage and limits for the UTC day.
- `POST /v1/keys/free`: self-serve free key, 100 calls a day.
- `POST /admin/keys`, `POST /admin/keys/{id}/revoke`, `GET /admin/usage`: admin routes protected by `ADMIN_TOKEN`; used to issue a paid key after payment is confirmed.
- `GET /`, `GET /docs`, `GET /openapi.json`, `GET /apis.json`, `GET /healthz`: info page, API docs page, OpenAPI spec, APIs.json profile, health check.

## Plans and caps

| Plan | Daily limit | How |
| --- | --- | --- |
| Free | 100 calls a day | `POST /v1/keys/free` |
| Paid | 10,000 calls a day | $29 a month via API.market, or admin-issued direct key after payment |
| All traffic | 100,000 metered calls a day | Hard edge cap in the Worker; refuses with 503 past the cap |

The day is a UTC calendar day. D1 metering writes one row per metered call, so 100,000 calls write at most 100,000 rows, inside the D1 free tier.

## Checks

```bash
npm install
npm run verify
```

`verify` runs `check:docs`, `typecheck`, `lint` (zero warnings), `test` (vitest, 29 tests), and `test:e2e` (local wrangler dev plus local D1 plus a local mock RPC, 38 guard checks). `npm run prove:guards` breaks each guard on purpose, confirms the check fails (red), restores it and confirms it passes (green).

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
- `src/pages/`: info page and API docs page.
- `src/data/watchlist.json`: 97-account watchlist copied from `aave-keeper-base` main.
- `migrations/0001_init.sql`: D1 schema.
- `openapi.json`: API.market import spec. `apis.json`: APIs.json profile served at `/apis.json` for directories such as APIs.io.
- `listing/`: one file per place: `api-market.md`, `rapidapi.md`, `publicapis.md`, `apis-io.md`, `qveris.md`, `shibui.md`, `roic.md`, `public-apis-org.md`, `public-api-lists.md`, `apis-guru.md`; logo in `listing/assets/`.
- `docs/`: marketplace research, `LISTING-SITES.md` (the six links and verdicts with read times), payout route, deploy steps, remaining items.
- `test/`, `scripts/`: unit tests, end-to-end guard checks, docs checks.

## Sources

- Aave health read: Aave V3 Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` on Ethereum mainnet, `getUserAccountData` via Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`.
- Watchlist: https://github.com/vinnieboy707/aave-keeper-base main, `data/liquidation-scout/watchlist.json`, fetched 2026-12-30 00:33 PST.
- Marketplace and Cloudflare facts: `docs/MARKETPLACE-RESEARCH.md` with URLs and California read times.
