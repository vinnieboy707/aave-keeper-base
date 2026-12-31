# APIs.guru — submission file

Read at 2026-12-30 17:16 to 17:25 PST (California time).

- Site: https://apis.guru/ (read 2026-12-30 17:19 PST). "Wikipedia for Web APIs. Directory of REST API definitions." It aggregates OpenAPI (and other machine-readable) definitions from providers; it does not host them and does not bill buyers.
- Add page: https://apis.guru/add-api/ (read 2026-12-30 17:19 PST). The page is a browser form. Its script builds a GitHub issue in `APIs-guru/openapi-directory` with the title `Add "NAME" API` and a body of `**Format**`, `**Official**`, `**Url**`, `**Name**`, `**Category**`, `**Logo**` (script chunk read 2026-12-30 17:23 PST, checked against open issue #5801 body and title read 2026-12-30 17:22 PST).
- Repo: https://github.com/APIs-guru/openapi-directory (read 2026-12-30 17:19 PST: not archived, default branch `main`, last push 2026-04-20, 4,309 open issues). `CONTRIBUTING.md` (read 2026-12-30 17:19 PST): the API must be public, persistent and useful; it must have a machine-readable definition at a stable URL; the process is the web form, which files an issue.
- Type: directory of API definitions only. No billing, no payout.
- Cost: $0.
- Requirements: a stable URL to the OpenAPI definition (ours: https://aave-health-api.chronos707.workers.dev/openapi.json, HTTP 200 at 17:15 PST), API name, category (`finance` is an option in the form script), logo URL, and "Official: true" because we own the definition.
- Submitted: **issue #5802 opened 2026-12-30 17:24 PST** at https://github.com/APIs-guru/openapi-directory/issues/5802. Title `Add "Aave Health Feed" API`. Labels: none (GitHub did not apply `add API`; the issue is in the repo queue). No account sign-up, no money.

## Exact issue posted

Title: `Add "Aave Health Feed" API`

Body:

```
**Format**: openapi
**Official**: true
**Url**: https://aave-health-api.chronos707.workers.dev/openapi.json
**Name**: Aave Health Feed
**Category**: finance
**Logo**: https://raw.githubusercontent.com/vinnieboy707/aave-keeper-base/freebuff/0a8a9deeaf81969799fd60c2/listing/assets/logo.png

The definition is our official OpenAPI 3.1 file, served at the URL above and kept current with each deploy. The API returns live Aave V3 account health factor, total debt, total collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist, read from the Aave V3 Pool at one pinned block. GET /v1/health returns the full feed and GET /v1/health/{address} returns one watched account. Auth is an API key in the X-API-Key header. A free key with 100 calls a day comes from POST /v1/keys/free; the paid plan is $29 a month for 300,000 calls a month via API.market.
```

## Note

The logo link points at the chat branch. It returns HTTP 200 (checked 2026-12-30 17:23 PST). If the branch is deleted later, point the logo at a stable URL in a follow-up comment.

## Submitted

- Issue: https://github.com/APIs-guru/openapi-directory/issues/5802
- Opened: 2026-12-30 17:24 PST. State at 2026-12-31 00:39 PST: open, 0 comments, no labels, no assignees, no events. No new maintainer comment since 2026-12-30 22:02 PST. Logo URL returns HTTP 200 at 2026-12-31 00:40 PST.
- The repo has 4,309 open issues and the last push was 2026-04-20, so listing time is an outside live fact.
