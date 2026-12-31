# Listing sites: the six links Chenzo sent

Read live on 2026-12-30 between 16:56 and 17:02 PST (California time). Every fact below names its source URL and read time. The public Worker URL is not up, so no listing was submitted yet. The planned host `https://aave-health-api.chronos707.workers.dev/healthz` returned HTTP 404 at 2026-12-30 17:02 PST.

| # | Link Chenzo sent | Read at (PST) | What it is | Can list us? | Route | Cost | Needs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | https://qveris.ai/guides/free-earnings-api | 16:56 | Buyer guide on the QVeris site (QVeris is a tool directory and paid call gateway) | Not self-serve; email only | Email support@qveris.ai; no public provider form found | Not published; unknown | Chenzo's email, pricing decision, QVeris answer |
| 2 | https://shibui.finance/guide-financial-data-api | 16:56 | Shibui Finance's own buyer guide for its US-equity MCP data product | No | None | n/a | n/a: a data vendor, not a directory |
| 3 | https://api.market/ | 16:56 | API marketplace | Yes | Seller Console at https://api.market/seller | Free to list; keep 80% | Chenzo's login; live Worker URL; review |
| 4 | https://apis.io/apis/revenue-io/revenue-io-api/ | 16:56 | APIs.io provider profile page (API Evangelist API search catalog) | Yes | Form https://apis.io/add (email) or GitHub issue in api-search/inbox | Free | Live URL; email or GitHub issue |
| 5 | https://www.roic.ai/api | 16:56 | ROIC AI's own financial data API product | No | None found | n/a | n/a: a data vendor, not a directory |
| 6 | https://publicapis.dev/ | 16:56 | Directory of 1,750+ public APIs, Finance category | Yes, with conditions | Pull request to github.com/marcelscruz/public-apis | Free | Live URL on a custom domain (not `*.workers.dev`) |

## What was done for each

- **API.market** (marketplace): listing content, short and long description, plans, free tier terms and example response are in `listing/api-market.md`. OpenAPI file is `openapi.json`. Logo is `listing/assets/logo.png` and `listing/assets/logo.svg`. Not submitted: needs Chenzo's login and the live Worker URL.
- **APIs.io** (directory): form answers and GitHub issue body are in `listing/apis-io.md`. Added a root `apis.json` profile (APIs.json spec) served at `/apis.json` once the Worker is deployed. Not submitted: the site is not live yet; the form also needs Chenzo's email. The issue route needs no email.
- **publicapis.dev** (directory): exact Finance row, PR title, PR body and steps are in `listing/publicapis.md`. Not submitted: the site is not live yet, and the repo rejects shared subdomains such as `*.workers.dev`, so a custom domain is also needed.
- **QVeris** (directory plus paid call gateway): no provider submission form was found on the pages read. An email draft for support@qveris.ai is in `listing/qveris.md`. Not sent: needs Chenzo's email and a pricing decision.
- **Shibui Finance** (data vendor): cannot list us. Its page is its own buyer guide and comparison table for its US-equity MCP server. Details in `listing/shibui.md`. Nothing to submit.
- **ROIC AI** (data vendor): cannot list us. It sells its own 45-endpoint equity and forex data API. Details in `listing/roic.md`. Nothing to submit.

## Key source facts and read times

- API.market: free to list, keep 80%, fee up to 20% (https://api.market/seller, read 2026-12-30 16:56 PST). Review 1 to 3 business days, needs title, subtitle under 160 characters, description with examples and cURLs, categories, at least one plan (https://docs.api.market/seller-docs/submitting-for-review.md, read 2026-12-30 17:01 PST). OpenAPI import with base URL and backend auth (https://docs.api.market/seller-docs/importing-an-api-source.md, read 2026-12-30 17:01 PST). Store logo and name/slug up to 16 characters (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST).
- APIs.io: free; form at https://apis.io/add needs name, email, website or APIs.json URL, docs URL; every submission read by hand; one real company per submission (read 2026-12-30 17:00 PST). GitHub issue template `add-api.yml` asks for the URL and machine-readable artifacts (read 2026-12-30 17:00 PST). Listing, correcting and rescoring are free (https://apis.io/support, read 2026-12-30 17:00 PST).
- publicapis.dev: repo https://github.com/marcelscruz/public-apis, `CONTRIBUTING.md` (read 2026-12-30 16:59 PST): paid and free APIs welcome, self-serve, publicly reachable now, custom domain required (shared subdomains such as `pages.dev` and similar are rejected), https link with no query string, description under 160 characters, one link per PR, PR title `Add Api-name API`, Finance section in `README.md` (the `db/` folder is auto-generated and must not be edited).
- QVeris: home and provider index (https://qveris.ai/ and https://qveris.ai/providers, read 2026-12-30 16:58 and 17:00 PST): 10,000+ MCP data tools, 300 providers, free 1,000 trial credits, Pro $19 for 10,000 credits. Support email support@qveris.ai (https://www.qveris.ai/help, search result read 2026-12-30 16:59 PST). No submit-a-provider form was found on the home, providers, docs, ecosystem or help pages read.
- Shibui Finance: free MCP server for US equities, 64 years of data, no REST endpoint (https://shibui.finance/guide-financial-data-api, read 2026-12-30 16:56 PST). Built by Christian Richter, contact chris@shibui.finance (https://shibui.finance/about, read 2026-12-30 16:59 PST).
- ROIC AI: 45 endpoints, 13 groups, free tier 5 requests a minute, Individual $24 a month billed annually (https://www.roic.ai/api and https://www.roic.ai/pricing, read 2026-12-30 16:56 and 16:59 PST).
