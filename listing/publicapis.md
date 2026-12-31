# publicapis.dev — submission file

Read at 2026-12-30 16:56 to 17:02 PST (California time).

- Site: https://publicapis.dev/ (read 2026-12-30 16:56 PST). A collaborative directory of 1,750+ public APIs with a Finance category. The site is the front end for the GitHub repo https://github.com/marcelscruz/public-apis (read 2026-12-30 16:58 PST).
- Type: directory only. It is not a marketplace: there is no buyer billing, no key gateway and no payout.
- Submission route: a pull request to https://github.com/marcelscruz/public-apis. The repo `CONTRIBUTING.md` (read 2026-12-30 16:59 PST) says the `db/` folder is auto-generated and must not be edited; changes go in `README.md`. The PR targets `main`, adds one link per PR, and the PR title must follow the format `Add Api-name API` (for example `Add Blockchain API`).
- Cost: $0. No listing fee is stated.
- Requirements (from `CONTRIBUTING.md`, read 2026-12-30 16:59 PST):
  - Free or paid APIs are both accepted. "Public" means anyone can sign up and call it.
  - Self-serve: no waitlist, closed beta, partner approval or "contact sales" gate.
  - Publicly reachable right now, with proper documentation. The bot checks that the URL is reachable when the PR opens.
  - Main product only. No internal tools or features of a larger product.
  - Custom domain required: APIs on shared subdomains (`vercel.app`, `netlify.app`, `herokuapp.com`, `github.io`, `pages.dev` and similar) are not accepted.
  - Clean URL: `https://`, no query string. Link the API homepage, not a deep docs page.
  - Description under 160 characters. Name must not end with "API" and must not include the TLD.
  - Alphabetical order inside the section. `Auth` must be one of `OAuth`, `apiKey`, `X-Mashape-Key`, `No`, `User-Agent`. `CORS` must be one of `Yes`, `No`, `Unknown`.
  - One link per PR; squash commits; commit message like `Add Aave Health Feed API to Finance`.
- Can Chenzo's API be listed? **Yes, after two conditions are met:** (1) the Worker is deployed and publicly reachable, and (2) it is served on a custom domain, not on `*.workers.dev`. At 2026-12-30 17:02 PST the planned host `https://aave-health-api.chronos707.workers.dev/healthz` returned HTTP 404 and no Cloudflare credential is in the workspace.
- Submitted: **nothing yet.** No PR was opened. A PR now would fail the automated reachability check (dead URL) and the custom-domain rule. The row below is ready to paste after deploy and after a custom domain is set.

## Exact entry (Finance section, alphabetically before Abstract VAT Validation)

```
| [Aave Health Feed](https://YOUR-CUSTOM-DOMAIN) | Live Aave V3 health factor, debt, collateral and nominal liquidation bonus for 97 mainnet accounts | `apiKey` | Unknown |
```

- Name: Aave Health Feed (does not end with "API", no TLD).
- Description: 98 characters (limit 160).
- Auth: `apiKey` (direct keys use the `X-API-Key` header; the API.market gateway uses `x-api-market-key`).
- CORS: `Unknown` (the Worker sends no `Access-Control-Allow-Origin` header).
- Link: replace `https://YOUR-CUSTOM-DOMAIN` with the live homepage root. Do not use `*.workers.dev`.

## Exact PR text

Title:

```
Add Aave Health Feed API
```

Body:

```
Adds Aave Health Feed to Finance.

- Homepage: https://YOUR-CUSTOM-DOMAIN
- Docs: https://YOUR-CUSTOM-DOMAIN/docs
- OpenAPI: https://YOUR-CUSTOM-DOMAIN/openapi.json
- APIs.json: https://YOUR-CUSTOM-DOMAIN/apis.json

Live Aave V3 account health factor, total debt, total collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist. Each call reads the Aave V3 Pool at one pinned block through Multicall3 and returns exact fixed-point values, lowest health factor first.

- Auth: API key in the X-API-Key header. Free key: POST /v1/keys/free (100 calls a day). Paid: $29 a month for 300,000 calls a month via API.market.
- Self-serve, documented, and live at the homepage above.
```

## Steps after deploy and custom domain (needs Chenzo's Cloudflare key and a domain)

1. Open the live homepage and docs in a browser. Confirm HTTP 200 and confirm `/openapi.json` and `/apis.json` return JSON.
2. Fork `marcelscruz/public-apis` on GitHub.
3. Edit `README.md`: in the `### Finance` table, add the exact row above directly before the `Abstract VAT Validation` row, with the real custom-domain URL.
4. Commit with the message `Add Aave Health Feed API to Finance`, squash to one commit, and open a pull request to `main` with the title and body above.
5. Answer any bot or maintainer comment. The bot checks the URL when the PR opens.

## Submitted

Nothing. Blocked by the public URL (item 1 in `docs/REMAINING.md`) and by the custom-domain requirement (item 4).
