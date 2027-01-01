# Data API Catalog and Workspace

One configured catalog and working workspace of data APIs Chenzo can assess for resale or marketing: people search and skip tracing, property and deed records, public records (court, liens, judgments, voter, business registration, UCC, permits), vehicle, places and government open data.

**Rule:** property work uses free public records first. Paid APIs are used only for deed history on vetted leads. Nothing here buys a plan, spends money or signs up for a service.

## Run

```bash
npm start          # workspace page on http://0.0.0.0:3006
npm run smoke      # one real read per live provider, saved to data/smoke-results.json
npm run check      # catalog gate (undocumented limit, missing caller, missing fields, leaked secret)
npm run prove      # proves the gate goes red then green with exit codes
node scripts/build-catalog.js   # rebuild catalog/providers.json from catalog/parts/*.json
npm run help:build # rebuild catalog/california-help.json from catalog/help-parts/*.json
npm run help:check # validate California help programs, official URLs, statuses and read times
```

No dependencies. Node 20+ (uses built-in `fetch`).

## Layout

| Path | Purpose |
| --- | --- |
| `catalog/providers.json` | Merged catalog: 73 providers with category, returns, price, free tier, rate limit + source URL, terms URL, resale verdict, key name, key speed + source URL + read time for key-missing resale-allowed providers, cost per call, caller location and read time (California time). |
| `catalog/parts/*.json` | Source rows by category. Edit here, then run `node scripts/build-catalog.js`. |
| `catalog/california-help.json` | California help directory: 62 programs in 7 categories with status, benefit, eligibility, application step, official URL and read time. |
| `catalog/help-parts/*.json` | Source rows for the help directory by category. Edit here, then run `npm run help:build`. |
| `lib/client.js` | Shared client module: key lookup by name, HTTP helper with timeout, read time in UTC and Pacific time, caller wrapper, structured error codes. |
| `callers/people.js`, `property.js`, `public-records.js`, `vehicle-gov.js`, `accounts.js` | Caller location for every provider. Live callers make a real read. Blocked or missing-key callers return a clear code and reason. |
| `scripts/smoke-test.js` | One real read per `live` provider. Saves result with read time. |
| `scripts/check-catalog.js` | Gate that fails on an undocumented rate limit, a missing key time, a missing caller location, missing price/terms/read time, or a leaked key value. |
| `scripts/prove-checks.js` | Runs the gate against bad copies of the catalog and the real catalog. |
| `scripts/build-help.js`, `scripts/check-help.js` | Build and validate the California help directory from `catalog/help-parts/*.json`. |
| `server.js`, `public/` | Workspace pages and API: catalog table at `/`, California help directory at `/help`, filters, one-click tests, saved results. |
| `data/smoke-results.json` | Last smoke run (UTC and Pacific read times). |
| `data/ui-results.json` | Last one-click test results from the page. |

## Status values

- `live` — usable now and the data may be resold (or it is your own account key).
- `key_missing` — resale allowed, key name known, key not set in this workspace.
- `blocked_by_terms` — provider terms forbid resale or redistribution. Do not market it.
- `needs_contract` — resale or use is possible only under a separate written contract or resale addendum.
- `needs_review` — resale terms are unknown or unclear. Get legal review first.
- `unavailable` — allowed, but not reachable from this host (for example HTTP 403).

## California help directory

Open `/help` for 62 official programs across housing and down payment aid, cars, cash and loans, utility bills, phones and internet, food and health, and family and student aid. The page has search and filters. It does not take applications or collect personal data. Always confirm eligibility, funding and deadlines on the official page.

## Keys

Keys live in the environment, never in this repo. `.env.example` lists names only. Missing keys (names only): see `GET /api/catalog` -> `missing_keys` or the workspace page.

Key names held now: `ETHERSCAN_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_PRIVATE`.
