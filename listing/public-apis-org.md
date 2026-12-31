# public-apis/public-apis (the original list) — submission file

Read at 2026-12-30 17:16 to 17:25 PST (California time).

- Site/repo: https://github.com/public-apis/public-apis (repo check read 2026-12-30 17:20 PST: not archived, last push 2026-12-27, default branch `master`, 4,192 open issues).
- Site mirror: https://publicapis.lol/ mirrors this README and has no separate form (https://publicapis.lol/submit, search result read 2026-12-30 17:21 PST). Once merged here, the mirror picks it up on its daily sync.
- Type: directory only. No billing, no payout.
- Submission route: pull request to `public-apis/public-apis` `master`, one row in `README.md`. `CONTRIBUTING.md` (read 2026-12-30 17:21 PST) says: the API must be free or have a free tier and must not need buying a device or service; the PR must not be a marketing attempt; alphabetical order inside the section; description 100 characters or fewer; one link per PR; PR title `Add Api-name API`; commit message like `Add Blockchain API to Cryptocurrency`; name must not end with "API" and must not include the TLD; link the API documentation; the link-check workflow runs when the PR opens.
- Cost: $0.
- Entry format (Finance table, read 2026-12-30 17:20 PST): `| API | Description | Auth | HTTPS | CORS |` with a trailing empty cell in each row (6 cells).
- Why it qualifies: there is a real free tier with no card and no device (`POST /v1/keys/free`, 100 calls a day), live docs, HTTPS, and one live URL that returns 200 (checked 2026-12-30 17:15 PST).
- Submitted: **PR #11302 opened 2026-12-30 17:23 PST** at https://github.com/public-apis/public-apis/pull/11302. State at 17:23 PST: open, mergeable state `unstable`, 0 comments (link-check status was still pending). No account sign-up, no money.

## Exact row submitted

```
| [Aave Health Feed](https://aave-health-api.chronos707.workers.dev/docs) | Live Aave V3 health factor, debt, collateral and liquidation bonus for 97 mainnet accounts | `apiKey` | Yes | Unknown | |
```

- Name: Aave Health Feed (no "API" suffix, no TLD).
- Description: 90 characters, no ending punctuation.
- Auth: `apiKey` (header `X-API-Key`).
- HTTPS: Yes. CORS: Unknown (no `Access-Control-Allow-Origin` header).
- Link: the API docs page, as `CONTRIBUTING.md` asks for the documentation link.
- Position: Finance section, immediately before `Agents Unite` (alphabetical).

## Exact PR text

Title: `Add Aave Health Feed API`

Body:

```
Adds Aave Health Feed to Finance.

- Homepage: https://aave-health-api.chronos707.workers.dev/
- Docs: https://aave-health-api.chronos707.workers.dev/docs
- OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

Live Aave V3 account health factor, total debt, total collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read from the Aave V3 Pool at one pinned block. GET /v1/health returns the full feed; GET /v1/health/{address} returns one watched account.

Free tier: POST /v1/keys/free gives a key with 100 calls a day, no card. Paid: $29 a month for 300,000 calls a month via API.market. No device or service purchase is needed to use the free tier.

Auth: `apiKey` in the X-API-Key header. HTTPS: Yes. CORS: Unknown. Description: 90 characters. Row placed alphabetically in the Finance section before Agents Unite.
```

## Submitted

- PR: https://github.com/public-apis/public-apis/pull/11302
- Opened: 2026-12-30 17:23 PST from fork `vinnieboy707/public-apis-1`, branch `add-aave-health-feed`.
- State at 2026-12-31 00:39 PST: open, mergeable `unstable`, 0 comments, 0 reviews. Two workflow runs (`Tests of validate package`, run 52878428727, and `Tests of push & pull`, run 52878428597) are `action_required`, so CI waits on maintainer approval. No new maintainer comment since 2026-12-30 22:02 PST. Bot and maintainer review are outside live facts.
