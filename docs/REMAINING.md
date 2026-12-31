# Remaining items

The Worker is live. publicapis.dev PR #2844 and APIs.io issue #143 are open. The QVeris email is drafted. Everything else below needs only Chenzo's key, login, money, signature, decision, or an outside live fact.

## Live facts

- Worker live at https://aave-health-api.chronos707.workers.dev since 2026-12-30 17:04 PST (deployed from Chenzo's signed-in Cloudflare account). Live proof at 2026-12-30 17:15:43 PST: `GET /v1/health` HTTP 200, block 26746925, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00, 0 failed.
- D1 database `aave-health-api` id `472d999d-3d86-4289-bca0-384945ae283f` is filled in `wrangler.jsonc` on this branch.
- `/apis.json` returns HTTP 404 on the live host (checked 2026-12-30 17:15 PST). The deployed build predates the `/apis.json` route; the latest branch must be redeployed to serve it.

## Ordered list

1. **Redeploy the latest branch so `/apis.json` is live.** Needs Cloudflare access (Buffy's signed-in browser deploy, or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in Freebuff Settings -> Project settings -> Secrets). Run `npx wrangler deploy` from this branch, then check `curl https://aave-health-api.chronos707.workers.dev/apis.json` returns 200. This is not a new secret: the Worker is already deployed on that account.
2. **Comment the `/apis.json` URL on APIs.io issue #143.** After item 1, add a comment to https://github.com/api-search/inbox/issues/143 with `https://aave-health-api.chronos707.workers.dev/apis.json`. The agent can do this with the connected GitHub account once item 1 is done. Review and listing are outside live facts.
3. **Send the QVeris email.** Needs Chenzo's go-ahead and a decision on per-call pricing and terms. A Gmail draft is ready in his Gmail to support@qveris.ai (draft id `r7579188951878475990`, created 2026-12-30 17:17 PST); text is also in `listing/qveris.md`. Whether QVeris accepts the tool, its call price and its payout terms are outside live facts.
4. **Create the API.market seller account and organization.** Needs Chenzo's login at https://api.market/seller. No sign-up was made on his behalf.
5. **Import `openapi.json`, create the product and upload the logo.** Needs his login in the Seller Console: Manage APIs -> OpenAPI Specs -> import, Base URL = `https://aave-health-api.chronos707.workers.dev`, backend auth API Key header `X-API-Key`, value = the `MARKETPLACE_KEY` Worker secret (held by Buffy/Cloudflare; get it from the Worker secrets, do not paste it here). Then create product slug `aave-health-feed`, paste `listing/api-market.md`, and upload `listing/assets/logo.png` under store appearance (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST).
6. **Create the two pricing plans and submit for review.** Needs his login: Free trial 700 units (7 days), Pro $29/month 300,000 units with stop-on-empty, then Send for Review. Review takes 1 to 3 business days (https://docs.api.market/seller-docs/submitting-for-review.md, read 2026-12-30 17:01 PST). Whether API.market accepts the listing is an outside live fact.
7. **Add payout details.** Needs his login and financial details: Sales -> Payout Settings, bank transfer or PayPal, $50 minimum, paid monthly 30 days after the earning period ends (https://docs.api.market/seller-docs/adding-payout-details.md, read 2026-12-30 00:18 PST). Steps are in `docs/PAYOUT.md`.
8. **Choose the store name and slug.** Needs his decision. Limits: each at most 16 characters (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST). The listing example uses `YOUR_STORE_SLUG` until this is chosen.
9. **Decide how the free tier is presented on API.market.** Needs his decision. API.market has a 7-day free trial and monthly subscriptions, not a permanent daily free plan (https://docs.api.market/seller-docs/what-is-a-pricing-plan.md, read 2026-12-30 00:17 PST). The listing uses a 7-day, 700-call API.market free trial and an ongoing free key from the Worker (`POST /v1/keys/free`, 100 calls a day).
10. **Decide the per-buyer daily cap for marketplace buyers.** Needs his decision. API.market checks and meters buyer keys and enforces the monthly plan quota and per-subscriber rate limit. It does not forward buyer identity to the backend by default, so the Worker cannot apply a 10,000-call daily cap per marketplace buyer; it enforces the 100,000-call global daily cap for all marketplace traffic. Options: accept the monthly quota (300,000 calls a month) or also issue direct paid keys with the 10,000-call daily edge cap after payment.
11. **Watch publicapis.dev PR #2844.** Opened 2026-12-30 17:17 PST, state open and mergeable at that time. Bot and maintainer review are outside live facts. If a maintainer asks for a custom domain, that needs Chenzo's decision and, if he owns no domain, money; then point the domain at the Worker, update `openapi.json` and `apis.json`, push a commit to the PR branch, and redeploy.
12. **Watch APIs.io issue #143.** Opened 2026-12-30 17:17 PST, no labels. The label `request:add` exists in the repo but was not applied. Review and listing are outside live facts.
13. **Check the deployed hostname after any change.** Outside live fact: if a custom domain is added or the host changes, update `openapi.json` `servers[0].url`, `apis.json` URLs, the API Source base URL, and the examples in `src/pages/home.html`, `src/pages/docs.html`, `listing/api-market.md`, `listing/publicapis.md`, `listing/apis-io.md` and `listing/qveris.md`, then redeploy.
14. **First paid sale and first payout.** Outside live facts: a buyer subscribes, API.market collects payment, the balance reaches $50, the 30-day period ends and the monthly payout runs. No money moved in this work.

## Sites that cannot list us

- Shibui Finance (https://shibui.finance/guide-financial-data-api, read 2026-12-30 16:56 PST): a data vendor and its own US-equity buyer guide. No submission route. See `listing/shibui.md`.
- ROIC AI (https://www.roic.ai/api, read 2026-12-30 16:56 PST): a data vendor selling its own 45-endpoint API. No submission route. See `listing/roic.md`.
- QVeris: no self-serve provider form found; email only (item 3). See `listing/qveris.md`.

## Findings for the record

- Supabase ref `cgahfflzotplqsanetbb` (checked 2026-12-30 00:30 PST) exposes schemas `public`, `storage`, `graphql_public` and `keeper`. The `keeper` tables (`executions`, `audit_archives`, `policy_snapshots`, `v_candidates`, `audit_lines`, `findings`, `v_skips`, `v_sends`, `adjustments`, `ingest_cursor`) all have 0 rows. No Aave health table exists in the public schema. The live feed therefore reads the chain directly through Multicall3, using the watchlist from `aave-keeper-base`. No Supabase writes were made.
- Watchlist count: 97 accounts at block 26645822 (copied 2026-12-30 00:33 PST), 95 at the 2026-12-20 Base and Arbitrum scan, 97 after the part 4 mainnet addition (docs/audit/discovery-aave-base-arbitrum-2026-12-20.md). Base: 0 qualifying accounts. Arbitrum One: 0 qualifying accounts.
- Local live proof (2026-12-30 00:35:00 PST, block 26741955, https://ethereum-rpc.publicnode.com): 97 watched, 83 with debt, 14 zero debt, 19 hot, 0 below 1.00.
- Live proof (2026-12-30 17:15:43 PST, block 26746925, https://ethereum-rpc.publicnode.com): HTTP 200, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00, 0 failed. `/healthz`, `/` and `/docs` return 200. `/apis.json` returns 404 on the deployed build.
