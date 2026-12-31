# APIs.io — submission file

Read at 2026-12-30 16:56 to 17:02 PST (California time).

- Site guide example given by Chenzo: https://apis.io/apis/revenue-io/revenue-io-api/ (read 2026-12-30 16:56 PST). That page is a provider profile that lists machine-readable artifacts (documentation, plans, rate limits, APIs.json). It is not a submission form.
- Home: https://apis.io/ (read 2026-12-30 16:58 PST): API Evangelist's API search catalog, 63,900+ providers and 280,000+ APIs at read time.
- Type: directory / search catalog only. No buyer billing and no payout.
- Submission routes (read 2026-12-30 17:00 PST):
  1. Form at https://apis.io/add: fields are API or company name (required), your email (required, for the reply), website or APIs.json URL, API documentation URL, and notes. A person reads every submission and lists one real company per submission. Needs Chenzo's email.
  2. GitHub issue in the APIs.io Inbox with the `Add an API` template: https://github.com/api-search/inbox/issues/new?template=add-api.yml. Fields: API or documentation URL (required) and machine-readable artifacts (OpenAPI, AsyncAPI, llms.txt, apis.json, MCP endpoint). No email field. Cited at https://apis.io/support (read 2026-12-30 17:00 PST).
  3. Email to info@apis.io (https://apis.io/support, read 2026-12-30 17:00 PST).
- Cost: $0. "Listing, correcting, and rescoring are free" (https://apis.io/support, read 2026-12-30 17:00 PST).
- Requirements: a publicly reachable website, APIs.json or docs URL that the pipeline can read. Publishing an OpenAPI, `llms.txt`, MCP manifest or agent card helps. A person builds an APIs.json profile under github.com/api-evangelist and it flows into the catalog on the next build (https://apis.io/about, https://apis.io/support, read 2026-12-30 17:00 PST). Publishing our own `apis.json` on our domain is recommended and is prepared: `apis.json` in the repo is served at `/apis.json` once the Worker is deployed.
- Can Chenzo's API be listed? **Yes, after the Worker is deployed.** At 2026-12-30 17:02 PST the planned host returned HTTP 404, so there is nothing to discover yet.
- Submitted: **GitHub issue #143 opened 2026-12-30 17:17 PST** at https://github.com/api-search/inbox/issues/143. Title `[add] Aave Health Feed`. The label `request:add` was not applied by GitHub (labels list at 17:17 PST shows `request:add` exists, but the new issue has no labels). The `/apis.json` route is not live yet (HTTP 404 at 17:15 PST), so the issue lists the OpenAPI, docs and status URLs only. Add a comment with `https://aave-health-api.chronos707.workers.dev/apis.json` after the latest branch is deployed.

## GitLab/GitHub issue posted (issue #143)

URL: https://github.com/api-search/inbox/issues/143

Title: `[add] Aave Health Feed`

Body:

```
### API or documentation URL

https://aave-health-api.chronos707.workers.dev/

### Machine-readable artifacts

- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- Status: https://aave-health-api.chronos707.workers.dev/healthz

Live Aave V3 account health factor, total debt, total collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read from the Aave V3 Pool at one pinned block. Endpoints: GET /v1/health and GET /v1/health/{address}. Auth: API key in the X-API-Key header. Free key: POST /v1/keys/free (100 calls a day). Paid: $29 a month for 300,000 calls a month via API.market. Live proof 2026-12-30 17:15:43 PST, block 26746925: HTTP 200, 97 watched, 81 with debt, 18 hot.
```

## Form answers (https://apis.io/add) — not submitted, needs Chenzo's email

- API or company name: `Aave Health Feed`
- Your email: (Chenzo's own email)
- Website or APIs.json URL: `https://aave-health-api.chronos707.workers.dev/` (or the custom domain if one is set)
- API documentation URL: `https://aave-health-api.chronos707.workers.dev/docs`
- Anything else we should know: `OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json. APIs.json: https://aave-health-api.chronos707.workers.dev/apis.json. Live Aave V3 account health factor, debt, collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read at one pinned block. GET /v1/health and GET /v1/health/{address}. API key in X-API-Key. Free key: POST /v1/keys/free (100 calls a day). Paid: $29 a month for 300,000 calls a month via API.market.`

## GitHub issue (https://github.com/api-search/inbox/issues/new?template=add-api.yml)

Title:

```
[add] Aave Health Feed
```

API or documentation URL:

```
https://aave-health-api.chronos707.workers.dev/
```

Machine-readable artifacts:

```
- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json
- APIs.json: https://aave-health-api.chronos707.workers.dev/apis.json
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- Status: https://aave-health-api.chronos707.workers.dev/healthz

Live Aave V3 account health factor, debt, collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist. Free key (100 calls a day) and $29/month plan (300,000 calls a month via API.market).
```

## Submitted

- GitHub issue: https://github.com/api-search/inbox/issues/143 (opened 2026-12-30 17:17 PST; open, 0 comments, no labels, no events at 2026-12-31 00:39 PST; unchanged since 2026-12-30 22:02 PST). The capability page and `/apis.json` are on this branch and still return HTTP 404 on the live host (checked 2026-12-31 00:40 PST); comment both URLs on the issue after redeploy.
- Form: not submitted. It needs Chenzo's email and is optional once the issue is filed.
- Review, listing and timing are outside live facts.
