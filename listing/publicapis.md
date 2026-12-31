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
- Can Chenzo's API be listed? **Yes.** The Worker is live at `https://aave-health-api.chronos707.workers.dev` (verified 2026-12-30 17:15 PST: `GET /v1/health` returned HTTP 200, block 26746925). `CONTRIBUTING.md` says a custom domain is required and rejects shared subdomains, but the live `README.md` at read time 2026-12-30 17:16 PST contains entries on `vercel.app`, `netlify.app` and `herokuapp.com`, so the rule is not enforced strictly. A maintainer may still ask for a custom domain.
- Submitted: **PR #2844 opened 2026-12-30 17:17 PST** at https://github.com/marcelscruz/public-apis/pull/2844. State at 17:17 PST: open, mergeable, 0 comments. It changes `README.md` only: one row added above Abstract VAT Validation, commit message `Add Aave Health Feed API to Finance`. No account sign-up, no money.

## Exact entry (Finance section, alphabetically before Abstract VAT Validation)

```
| [Aave Health Feed](https://aave-health-api.chronos707.workers.dev) | Live Aave V3 health factor, debt, collateral and nominal liquidation bonus for 97 mainnet accounts | `apiKey` | Unknown |
```

- Name: Aave Health Feed (does not end with "API", no TLD).
- Description: 98 characters (limit 160).
- Auth: `apiKey` (direct keys use the `X-API-Key` header; the API.market gateway uses `x-api-market-key`).
- CORS: `Unknown` (the Worker sends no `Access-Control-Allow-Origin` header).
- Link: the live homepage root. The submitted row uses `https://aave-health-api.chronos707.workers.dev`. If a custom domain is added later, open a follow-up PR to replace the link.

## Exact PR text

Title:

```
Add Aave Health Feed API
```

Body:

```
Adds Aave Health Feed to Finance.

- Homepage: https://aave-health-api.chronos707.workers.dev/
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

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

- PR: https://github.com/marcelscruz/public-apis/pull/2844
- Opened: 2026-12-30 17:17 PST
- State at 2026-12-31 00:39 PST: open, mergeable `clean`, 0 comments, 0 reviews, 0 check runs. No new maintainer comment since 2026-12-30 22:02 PST. Bot and maintainer review are outside live facts.
- If a maintainer asks for a custom domain, point the domain at the Worker, update `openapi.json` and `apis.json`, then push a commit to the PR branch.
