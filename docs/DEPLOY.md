# Deploy the Worker and publish the listing

Status: the Worker is **live** at https://aave-health-api.chronos707.workers.dev. It was deployed on 2026-12-30 17:04 PST from Chenzo's signed-in Cloudflare account (browser deploy). D1 database `aave-health-api` id `472d999d-3d86-4289-bca0-384945ae283f` is in `wrangler.jsonc`; the migration is applied remote; `ADMIN_TOKEN` and `MARKETPLACE_KEY` are set as Worker secrets. Live proof at 2026-12-30 22:02:54 PST: `GET /v1/health` HTTP 200, block 26748350, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00. API.market product `aave-health-feed` is In Review (checklist 3/3); store setup is 4/5 and payout details are the last store step. This branch adds `/capabilities`, a full `/apis.json`, `/pricing`, `/health` and `/admin/revenue`, plus migration `0002_revenue.sql` (table `revenue_entry`, starts empty at $0.00). These return 404 on the live host until this branch is redeployed: apply `npx wrangler d1 migrations apply aave-health-api --remote`, then `npx wrangler deploy`. Steps 1 and 2 below are kept for a rebuild or a custom domain.

## What is already built and checked

- Worker source in `src/`, strict TypeScript, lint clean, 34 unit tests pass, end-to-end guard checks pass against local wrangler dev and local D1 (`npm run verify`), including `/pricing`, `/health`, `/capabilities`, the full `/apis.json` profile and `/admin/revenue`.
- D1 schema in `migrations/0001_init.sql` (`api_keys`, `usage_day`) and `migrations/0002_revenue.sql` (`revenue_entry`).
- OpenAPI file `openapi.json` for API.market import.
- Listing content `listing/api-market.md`; payout steps `docs/PAYOUT.md`; research `docs/MARKETPLACE-RESEARCH.md`.
- A real live read through the local Worker at block 26741955, 2026-12-30 00:35:00 PST: 97 watchlist accounts, 83 with debt, 14 with zero debt, 19 hot, 0 below 1.00.

## Step 1: Give the agent Cloudflare access (recommended)

In Freebuff, open **Settings -> Project settings -> Secrets** and save two project secrets. Do not paste them into chat or into a file.

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with **Workers Scripts: Edit** and **D1: Edit** on the account that owns `honeycomb-relay.chronos707.workers.dev`.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account id.

Then ask the agent to deploy. The agent will create the D1 database, write its id into `wrangler.jsonc`, apply the migration, generate `ADMIN_TOKEN` and `MARKETPLACE_KEY`, set them as Worker secrets, deploy, and run one live call to prove the public URL. The agent will show the URL and the real response, not print either secret.

## Step 2: Or deploy yourself from your device

Run these one at a time in a terminal at the project root. Each is one line. If you use `wrangler login`, that opens a browser on your device; the browser login is yours to complete.

1. `npx wrangler login`
2. `npx wrangler d1 create aave-health-api`
3. Copy the `database_id` from the output into `wrangler.jsonc`, replacing `00000000-0000-0000-0000-000000000000`.
4. `npx wrangler d1 migrations apply aave-health-api --remote`
5. `npx wrangler secret put ADMIN_TOKEN` (type a long random value when prompted; this protects `/admin/*`)
6. `npx wrangler secret put MARKETPLACE_KEY` (type a long random value when prompted; the same value goes into API.market backend auth in Step 4)
7. `npx wrangler deploy`
8. `curl https://aave-health-api.chronos707.workers.dev/healthz`

If the Worker name or the `chronos707` subdomain is taken, the deploy output shows the real URL. Use that URL in `openapi.json` (`servers[0].url`) and in the API.market API Source base URL.

## Step 3: One live call after deploy

1. Get a free key: `curl -X POST https://aave-health-api.chronos707.workers.dev/v1/keys/free`
2. Read the feed: `curl -H "X-API-Key: THE_KEY_FROM_STEP_1" https://aave-health-api.chronos707.workers.dev/v1/health`
3. Check usage: `curl -H "X-API-Key: THE_KEY_FROM_STEP_1" https://aave-health-api.chronos707.workers.dev/v1/usage`
4. Open `https://aave-health-api.chronos707.workers.dev/` and `https://aave-health-api.chronos707.workers.dev/docs` in a browser.

Expected: HTTP 200, `schema` `aave-health-feed/v1`, a fresh block number, `readAtCalifornia` in PST, and `usage.callsToday` equal to 1. A failed read must return HTTP 503 with no numbers.

## Step 4: API.market Seller Console (Chenzo's login)

Links and read times are in `docs/MARKETPLACE-RESEARCH.md`. Do these in order.

1. Go to https://api.market/seller and log in, then create your organization in the Seller Console (https://docs.api.market/seller-docs/api-seller-console.md).
2. **Manage APIs -> OpenAPI Specs**: import `openapi.json`. Set Base URL to `https://aave-health-api.chronos707.workers.dev`. Authentication: choose **API Key**, Header Name `X-API-Key`, API Key Value = the `MARKETPLACE_KEY` Worker secret. Click **Create API Source**.
3. **Create Product** from the source. Product slug: `aave-health-feed`. Paste Title, Subtitle, Long description and Categories from `listing/api-market.md`.
4. **Manage Pricing Plans -> Add Pricing Plans**:
   - Free trial: plan name `Free trial`, billing unit Default or Per call, units `700`, Access Public.
   - Monthly subscription: plan name `Pro`, monthly price `$29`, included units `300,000`, when units run out **Stop the calls**, Access Public, rate limit `10` per second.
5. Optional self-test plan: Free trial, 100 units, Access Private, then **Manage Private Access** and invite yourself (https://docs.api.market/seller-docs/testing-your-apis-and-products.md). Test `GET /v1/health` in the API Playground.
6. **Sales -> Payout Settings**: choose bank transfer or PayPal and save (https://docs.api.market/seller-docs/adding-payout-details.md). Payouts are monthly, 30 days after the earning period ends, $50 minimum.
7. **Settings -> Store Settings**: choose store name and slug (each max 16 characters) (https://docs.api.market/seller-docs/adding-store-details.md).
8. **Send for Review**. Review usually takes 1 to 3 business days (https://docs.api.market/seller-docs/submitting-for-review.md).

## Step 5: After the first paid sale

- API.market issues the buyer's key after payment and proxies calls to the Worker with `X-API-Key: MARKETPLACE_KEY`. No manual step is needed for marketplace buyers.
- If you sell a paid key directly (outside API.market), issue it only after payment is confirmed:

`curl -X POST https://aave-health-api.chronos707.workers.dev/admin/keys -H "X-Admin-Token: YOUR_ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"plan":"paid","note":"paid by PayPal on 2026-12-31"}'`

The response shows the key once. It is limited to 10,000 calls a day at the edge. Revoke it with `curl -X POST https://aave-health-api.chronos707.workers.dev/admin/keys/KEY_ID/revoke -H "X-Admin-Token: YOUR_ADMIN_TOKEN"`.

- See usage for the day: `curl -H "X-Admin-Token: YOUR_ADMIN_TOKEN" "https://aave-health-api.chronos707.workers.dev/admin/usage?day=2026-12-31"`.

## Step 6: Submit to the directories after the Worker is live

Read `docs/LISTING-SITES.md` first. The six links Chenzo sent, the verdict for each, and the read times are there. In order:

1. **API.market** (marketplace, needs his login): follow Step 4. Upload `listing/assets/logo.png` (512x512) in store appearance. Content is in `listing/api-market.md`.
2. **APIs.io** (directory, free): open the GitHub issue from `listing/apis-io.md` (no email needed), or use the form at https://apis.io/add (his email). The Worker serves `/apis.json` and `/openapi.json` for the pipeline to read.
3. **publicapis.dev** (directory, free): needs the Worker on a custom domain, because the repo rejects shared subdomains such as `*.workers.dev` (https://github.com/marcelscruz/public-apis/blob/main/CONTRIBUTING.md, read 2026-12-30 16:59 PST). Then open the PR from `listing/publicapis.md`.
4. **QVeris** (directory with paid call gateway): no self-serve form found. Send the email draft in `listing/qveris.md` from his own email.
5. **Shibui Finance** and **ROIC AI**: data vendors, cannot list us. See `listing/shibui.md` and `listing/roic.md`.

The Worker also serves `GET /apis.json`, the machine-readable APIs.json profile (name, description, endpoint, auth, pricing, sample request and sample response), next to `/openapi.json` and the public capability page `GET /capabilities`. If the deployed hostname or a custom domain differs from `https://aave-health-api.chronos707.workers.dev`, update `openapi.json`, `apis.json`, the API Source base URL and the examples before submitting.

## Operational facts

- Day boundary: UTC midnight for Worker, D1 and KV limits (Cloudflare docs, read 2026-12-30 00:22 PST).
- Cache: 12 seconds per feed or account response; a cache hit still counts as one metered call.
- Cost: Workers Free plan (100,000 requests a day) and D1 Free tier (100,000 rows written a day). One metered call writes one D1 row. Past the 100,000 metered call cap the Worker returns HTTP 503 before any work, so no paid usage can start.
- Logs: Workers Logs and traces are enabled in `wrangler.jsonc`; each request writes one structured JSON log line with method, path, status, cache result and remaining quota. Key values are never logged.
