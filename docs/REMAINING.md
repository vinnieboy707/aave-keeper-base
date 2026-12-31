# Remaining items

Everything in the code, docs, listing content and verification is done. The items below are open. Each one needs only Chenzo's key, login, money, signature, decision, or an outside live fact. None can be finished by the agent alone.

## Public URL blocker (first)

The Worker is not deployed. `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are not in the workspace secrets (checked 2026-12-30 17:02 PST: only `GITHUB_TOKEN` is present). The planned host `https://aave-health-api.chronos707.workers.dev/healthz` returned HTTP 404 at 2026-12-30 17:02 PST. Every directory below needs a live URL, so nothing was submitted yet.

## Ordered list

1. **Save two Cloudflare secrets in Freebuff.** In Settings -> Project settings -> Secrets, save `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit, D1: Edit) and `CLOUDFLARE_ACCOUNT_ID`. Needs Chenzo's key. Do not paste them into chat or a file.
2. **Create the D1 database, set Worker secrets and deploy.** Needs item 1. The agent runs these in order:
   - `npx wrangler d1 create aave-health-api`
   - put the printed `database_id` into `wrangler.jsonc`, replacing `00000000-0000-0000-0000-000000000000`
   - `npx wrangler d1 migrations apply aave-health-api --remote`
   - generate two long random values and set them, never shown in chat: `npx wrangler secret put ADMIN_TOKEN` and `npx wrangler secret put MARKETPLACE_KEY`
   - `npx wrangler deploy`
3. **Prove the public endpoint with one live call.** Needs item 2. `curl -X POST https://aave-health-api.chronos707.workers.dev/v1/keys/free`, then `curl -H "X-API-Key: THE_KEY" https://aave-health-api.chronos707.workers.dev/v1/health`. Also open `/`, `/docs`, `/openapi.json` and `/apis.json`. The local proof at block 26741955 is done; the public URL is not up yet.
4. **Decide on a custom domain for publicapis.dev.** Needs Chenzo's decision and, if he owns no domain, money. `CONTRIBUTING.md` of marcelscruz/public-apis rejects shared subdomains such as `*.workers.dev` (read 2026-12-30 16:59 PST). To list there, the Worker must answer on a custom domain (Cloudflare Workers custom domain on a zone in his Cloudflare account). If he skips publicapis.dev, no domain is needed.
5. **Open the publicapis.dev pull request.** Needs items 2, 3 and 4. Copy the exact Finance row, PR title and PR body from `listing/publicapis.md` into a PR to https://github.com/marcelscruz/public-apis `main`. No PR was opened because the URL is dead and `*.workers.dev` is rejected. The bot checks URL reachability when the PR opens.
6. **Submit to APIs.io.** Needs item 3, and his email for the form or no email for the GitHub issue route. Copy the form answers or the issue body from `listing/apis-io.md`; either https://apis.io/add or https://github.com/api-search/inbox/issues/new?template=add-api.yml. Free; a person reviews it; timing unknown (outside live fact).
7. **Email QVeris.** Needs Chenzo's email and a decision on per-call pricing and any terms. No self-serve provider form was found. Send the draft in `listing/qveris.md` to support@qveris.ai. Whether QVeris accepts the tool, what it charges per call and how it pays providers are outside live facts.
8. **Create the API.market seller account and organization.** Needs Chenzo's login at https://api.market/seller. No sign-up was made on his behalf.
9. **Import `openapi.json`, create the product and upload the logo.** Needs his login in the Seller Console: Manage APIs -> OpenAPI Specs -> import, Base URL = deployed Worker URL, backend auth API Key header `X-API-Key` value = `MARKETPLACE_KEY` secret. Then create product slug `aave-health-feed`, paste `listing/api-market.md`, and upload `listing/assets/logo.png` under store appearance (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST).
10. **Create the two pricing plans and submit for review.** Needs his login: Free trial 700 units (7 days), Pro $29/month 300,000 units with stop-on-empty, then Send for Review. Review takes 1 to 3 business days (https://docs.api.market/seller-docs/submitting-for-review.md, read 2026-12-30 17:01 PST). Whether API.market accepts the listing is an outside live fact.
11. **Add payout details.** Needs his login and financial details: Sales -> Payout Settings, bank transfer or PayPal, $50 minimum, paid monthly 30 days after the earning period ends (https://docs.api.market/seller-docs/adding-payout-details.md, read 2026-12-30 00:18 PST). Steps are in `docs/PAYOUT.md`.
12. **Choose the store name and slug.** Needs his decision. Limits: each at most 16 characters (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST). The listing example uses `YOUR_STORE_SLUG` until this is chosen.
13. **Decide how the free tier is presented on API.market.** Needs his decision. API.market has a 7-day free trial and monthly subscriptions, not a permanent daily free plan (https://docs.api.market/seller-docs/what-is-a-pricing-plan.md, read 2026-12-30 00:17 PST). The listing uses a 7-day, 700-call API.market free trial and an ongoing free key from the Worker (`POST /v1/keys/free`, 100 calls a day).
14. **Decide the per-buyer daily cap for marketplace buyers.** Needs his decision. API.market checks and meters buyer keys and enforces the monthly plan quota and per-subscriber rate limit. It does not forward buyer identity to the backend by default, so the Worker cannot apply a 10,000-call daily cap per marketplace buyer; it enforces the 100,000-call global daily cap for all marketplace traffic. Options: accept the monthly quota (300,000 calls a month) or also issue direct paid keys with the 10,000-call daily edge cap after payment.
15. **Check the deployed hostname.** Outside live fact after deploy: if the Worker URL is not `https://aave-health-api.chronos707.workers.dev`, update `openapi.json` `servers[0].url`, `apis.json` URLs, the API Source base URL, and the examples in `src/pages/home.html`, `src/pages/docs.html`, `listing/api-market.md`, `listing/publicapis.md`, `listing/apis-io.md` and `listing/qveris.md`, then redeploy. Make the same update if a custom domain is added.
16. **First paid sale and first payout.** Outside live facts: a buyer subscribes, API.market collects payment, the balance reaches $50, the 30-day period ends and the monthly payout runs. No money moved in this work.

## Sites that cannot list us

- Shibui Finance (https://shibui.finance/guide-financial-data-api, read 2026-12-30 16:56 PST): a data vendor and its own US-equity buyer guide. No submission route. See `listing/shibui.md`.
- ROIC AI (https://www.roic.ai/api, read 2026-12-30 16:56 PST): a data vendor selling its own 45-endpoint API. No submission route. See `listing/roic.md`.
- QVeris: no self-serve provider form found; email only (item 7). See `listing/qveris.md`.

## Findings for the record

- Supabase ref `cgahfflzotplqsanetbb` (checked 2026-12-30 00:30 PST) exposes schemas `public`, `storage`, `graphql_public` and `keeper`. The `keeper` tables (`executions`, `audit_archives`, `policy_snapshots`, `v_candidates`, `audit_lines`, `findings`, `v_skips`, `v_sends`, `adjustments`, `ingest_cursor`) all have 0 rows. No Aave health table exists in the public schema. The live feed therefore reads the chain directly through Multicall3, using the watchlist from `aave-keeper-base`. No Supabase writes were made.
- Watchlist count: 97 accounts at block 26645822 (copied 2026-12-30 00:33 PST), 95 at the 2026-12-20 Base and Arbitrum scan, 97 after the part 4 mainnet addition (docs/audit/discovery-aave-base-arbitrum-2026-12-20.md). Base: 0 qualifying accounts. Arbitrum One: 0 qualifying accounts.
- Local live proof (2026-12-30 00:35:00 PST, block 26741955, https://ethereum-rpc.publicnode.com): 97 watched, 83 with debt, 14 zero debt, 19 hot, 0 below 1.00.
- Planned host not live (checked 2026-12-30 17:02 PST): `curl https://aave-health-api.chronos707.workers.dev/healthz` returned HTTP 404.
