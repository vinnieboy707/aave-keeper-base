# public-api-lists/public-api-lists — submission file

Read at 2026-12-30 17:16 to 17:25 PST (California time).

- Site/repo: https://github.com/public-api-lists/public-api-lists (repo check read 2026-12-30 17:20 PST: not archived, last push 2026-09-14, default branch `master`, 584 open issues). A curated GitHub list of 730+ public APIs with a searchable site and JSON API (listing at lordofthelists.com, read 2026-12-30 17:21 PST).
- Type: directory only. No billing, no payout.
- Submission route: pull request to `master`, one row in `README.md`, Finance section. `.github/CONTRIBUTING.md` (read 2026-12-30 17:20 PST): alphabetical order per section; each column padded with one space on either side; description must not end with punctuation; 5-column format; maximum 5 new entries per PR; PRs that market paid APIs are not accepted, so the free tier must be clear. CI checks format, Auth/HTTPS/CORS values, alphabetical order, duplicates and description punctuation.
- Cost: $0.
- Entry format (Finance table, read 2026-12-30 17:20 PST): `| API | Description | Auth | HTTPS | CORS |`.
- Why it qualifies: free tier with no card (`POST /v1/keys/free`, 100 calls a day), live docs, HTTPS, live URL returns 200 (checked 2026-12-30 17:15 PST).
- Submitted: **PR #1339 opened 2026-12-30 17:24 PST** at https://github.com/public-api-lists/public-api-lists/pull/1339. State at 17:24 PST: open, mergeable state `blocked`, 0 comments (CI status was still pending). No account sign-up, no money.

## Exact row submitted

```
| [Aave Health Feed](https://aave-health-api.chronos707.workers.dev) | Live Aave V3 health factor, debt, collateral and liquidation bonus for 97 mainnet accounts | `apiKey` | Yes | Unknown |
```

- Name: Aave Health Feed.
- Description: 90 characters, no ending punctuation.
- Auth: `apiKey`. HTTPS: Yes. CORS: Unknown.
- Link: live homepage root.
- Position: Finance section, immediately before `Agent Toolbelt` (alphabetical).

## Exact PR text

Title: `Add Aave Health Feed API`

Body:

```
Adds Aave Health Feed to Finance.

- Homepage: https://aave-health-api.chronos707.workers.dev/
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

Live Aave V3 account health factor, total debt, total collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read from the Aave V3 Pool at one pinned block. GET /v1/health returns the full feed; GET /v1/health/{address} returns one watched account.

Free tier: POST /v1/keys/free gives a key with 100 calls a day, no card. Paid: $29 a month for 300,000 calls a month via API.market.

Auth: `apiKey`. HTTPS: Yes. CORS: Unknown. Description has no ending punctuation. Row is in alphabetical order in Finance, before Agent Toolbelt.
```

## Submitted

- PR: https://github.com/public-api-lists/public-api-lists/pull/1339
- Opened: 2026-12-30 17:24 PST from fork `vinnieboy707/public-api-lists`, branch `add-aave-health-feed`.
- State at 2026-12-31 00:39 PST: open, mergeable `blocked`, 0 comments, 0 reviews. Three workflow runs (`Auto Label PR`, run 52878444479, `Validate PR`, run 52878443082, `Check New Links`, run 52878441395) ended `startup_failure` (GitHub Actions did not start; not a content failure). No new maintainer comment since 2026-12-30 22:02 PST. Review is outside live facts.
