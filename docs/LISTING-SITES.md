# Listing sites: the six links Chenzo sent

Read live on 2026-12-30 between 16:56 and 17:17 PST (California time). Every fact below names its source URL and read time. The Worker is live at https://aave-health-api.chronos707.workers.dev (deployed 2026-12-30 17:04 PST; verified 17:15 PST: `GET /v1/health` HTTP 200, block 26746925). `/apis.json` is not live yet (HTTP 404 at 17:15 PST) because the deployed build predates that route.

| # | Link Chenzo sent | Read at (PST) | What it is | Can list us? | Route | Cost | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | https://qveris.ai/guides/free-earnings-api | 16:56 | Buyer guide on the QVeris site (QVeris is a tool directory and paid call gateway) | Not self-serve; email only | Email support@qveris.ai; no public provider form found | Not published; unknown | Gmail draft created 17:17 PST; not sent |
| 2 | https://shibui.finance/guide-financial-data-api | 16:56 | Shibui Finance's own buyer guide for its US-equity MCP data product | No | None | n/a | Nothing to submit: data vendor, not a directory |
| 3 | https://api.market/ | 16:56 | API marketplace | Yes | Seller Console at https://api.market/seller | Free to list; keep 80% | Ready to paste; needs Chenzo's login |
| 4 | https://apis.io/apis/revenue-io/revenue-io-api/ | 16:56 | APIs.io provider profile page (API Evangelist API search catalog) | Yes | Form https://apis.io/add (email) or GitHub issue in api-search/inbox | Free | Issue #143 opened 17:17 PST |
| 5 | https://www.roic.ai/api | 16:56 | ROIC AI's own financial data API product | No | None found | n/a | Nothing to submit: data vendor, not a directory |
| 6 | https://publicapis.dev/ | 16:56 | Directory of 1,750+ public APIs, Finance category | Yes | Pull request to github.com/marcelscruz/public-apis | Free | PR #2844 opened 17:17 PST |

## Submitted (both via the connected GitHub account vinnieboy707, no money)

- **publicapis.dev:** PR https://github.com/marcelscruz/public-apis/pull/2844, opened 2026-12-30 17:17 PST. State at 17:17 PST: open, mergeable, 0 comments. It edits `README.md` only: one Finance row above Abstract VAT Validation. Title `Add Aave Health Feed API`; commit `Add Aave Health Feed API to Finance`. Exact row and body are in `listing/publicapis.md`.
- **APIs.io:** issue https://github.com/api-search/inbox/issues/143, opened 2026-12-30 17:17 PST. Title `[add] Aave Health Feed`. Labels: none (GitHub did not apply `request:add`; the label exists in the repo). Body is in `listing/apis-io.md`. It lists `/openapi.json`, `/docs` and `/healthz`; add `/apis.json` as a comment after the latest branch is deployed.
- **QVeris:** Gmail draft created 2026-12-30 17:17 PST in Chenzo's Gmail to support@qveris.ai, draft id `r7579188951878475999`. Not sent: needs Chenzo to send it and to answer per-call pricing and terms.
- **API.market:** not submitted. Needs Chenzo's login; content is ready in `listing/api-market.md`, OpenAPI in `openapi.json`, logo in `listing/assets/logo.png`.
- **Shibui Finance** and **ROIC AI:** data vendors; cannot list us. See `listing/shibui.md` and `listing/roic.md`.

## Extra no-login directories found on the second pass (read 2026-12-30 17:16 to 17:25 PST)

| Place | Link read | What it is | Route and cost | Status |
| --- | --- | --- | --- | --- |
| public-apis/public-apis | https://github.com/public-apis/public-apis | The original curated list of free APIs on GitHub (Finance section, about 143 rows) | Pull request to `master`, free. Needs a free tier, docs, HTTPS; description 100 characters or fewer; PR title `Add Api-name API` | PR #11302 opened 17:23 PST at https://github.com/public-apis/public-apis/pull/11302 |
| public-api-lists/public-api-lists | https://github.com/public-api-lists/public-api-lists | Curated GitHub list of 730+ public APIs with a search site and JSON API | Pull request to `master`, free. 5-column Finance table, alphabetical, no ending punctuation, CI checks format | PR #1339 opened 17:24 PST at https://github.com/public-api-lists/public-api-lists/pull/1339 |
| APIs.guru | https://apis.guru/add-api/ | Directory of OpenAPI definitions ("Wikipedia for Web APIs"). It reads a stable definition URL, does not host, does not bill | Web form that files a GitHub issue in APIs-guru/openapi-directory with Format, Official, Url, Name, Category, Logo, free | Issue #5802 opened 17:24 PST at https://github.com/APIs-guru/openapi-directory/issues/5802 |
| publicapis.lol | https://publicapis.lol/submit (search result) | Mirror of public-apis/public-apis with daily sync | No separate form; a merged public-apis PR appears after the next sync | Nothing to submit |

Details, exact rows and PR text are in `listing/public-apis-org.md`, `listing/public-api-lists.md` and `listing/apis-guru.md`.

## Note on the publicapis.dev custom-domain rule

`CONTRIBUTING.md` (read 2026-12-30 16:59 PST) says a custom domain is required and shared subdomains such as `pages.dev` and similar are not accepted. The live `README.md` at read time 2026-12-30 17:16 PST lists many entries on `vercel.app`, `netlify.app` and `herokuapp.com`, so the rule is not enforced strictly. PR #2844 uses `https://aave-health-api.chronos707.workers.dev`. A maintainer may still ask for a custom domain.

## Key source facts and read times

- API.market: free to list, keep 80%, fee up to 20% (https://api.market/seller, read 2026-12-30 16:56 PST). Review 1 to 3 business days, needs title, subtitle under 160 characters, description with examples and cURLs, categories, at least one plan (https://docs.api.market/seller-docs/submitting-for-review.md, read 2026-12-30 17:01 PST). OpenAPI import with base URL and backend auth (https://docs.api.market/seller-docs/importing-an-api-source.md, read 2026-12-30 17:01 PST). Store logo and name/slug up to 16 characters (https://docs.api.market/seller-docs/adding-store-details.md, read 2026-12-30 17:01 PST).
- APIs.io: free; form at https://apis.io/add needs name, email, website or APIs.json URL, docs URL; every submission read by hand; one real company per submission (read 2026-12-30 17:00 PST). GitHub issue template `add-api.yml` asks for the URL and machine-readable artifacts (read 2026-12-30 17:00 PST). Listing, correcting and rescoring are free (https://apis.io/support, read 2026-12-30 17:00 PST).
- publicapis.dev: repo https://github.com/marcelscruz/public-apis, `CONTRIBUTING.md` (read 2026-12-30 16:59 PST): paid and free APIs welcome, self-serve, publicly reachable now, custom domain required (shared subdomains such as `pages.dev` and similar are rejected), https link with no query string, description under 160 characters, one link per PR, PR title `Add Api-name API`, Finance section in `README.md` (the `db/` folder is auto-generated and must not be edited).
- QVeris: home and provider index (https://qveris.ai/ and https://qveris.ai/providers, read 2026-12-30 16:58 and 17:00 PST): 10,000+ MCP data tools, 300 providers, free 1,000 trial credits, Pro $19 for 10,000 credits. Support email support@qveris.ai (https://www.qveris.ai/help, search result read 2026-12-30 16:59 PST). No submit-a-provider form was found on the home, providers, docs, ecosystem or help pages read.
- Shibui Finance: free MCP server for US equities, 64 years of data, no REST endpoint (https://shibui.finance/guide-financial-data-api, read 2026-12-30 16:56 PST). Built by Christian Richter, contact chris@shibui.finance (https://shibui.finance/about, read 2026-12-30 16:59 PST).
- ROIC AI: 45 endpoints, 13 groups, free tier 5 requests a minute, Individual $24 a month billed annually (https://www.roic.ai/api and https://www.roic.ai/pricing, read 2026-12-30 16:56 and 16:59 PST).
