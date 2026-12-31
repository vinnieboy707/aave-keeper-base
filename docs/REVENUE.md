# Usage and revenue tracker

This is the tracker for the Aave Health Feed API. It shows metered calls, free versus paid calls, and dollars earned. It starts at **$0.00 earned** because no sale has been confirmed yet. No number here is estimated or invented.

## Where to read it live

- `GET /admin/revenue` with the `X-Admin-Token` header returns the report as JSON for one UTC day or a range: `?day=YYYY-MM-DD` or `?from=YYYY-MM-DD&to=YYYY-MM-DD` (up to 366 days; default is today UTC).
- `POST /admin/revenue` records one confirmed sale: `{"day":"YYYY-MM-DD","source":"api.market","amountUsd":"29.00","note":"first Pro sale"}`. `source` is `api.market` or `direct`. The route only writes the ledger; it does not charge anyone or change any plan.
- `GET /admin/usage` shows the per-key call counts for one day.
- Local: `npx wrangler dev --var ADMIN_TOKEN:local-admin --var MARKETPLACE_KEY:local-market`, then `curl -H "X-Admin-Token: local-admin" http://127.0.0.1:8787/admin/revenue`.

The report classifies each metered call by its key's plan: `freeCalls` for free keys, `paidCalls` for admin-issued paid keys, `marketplaceCalls` for the API.market gateway key, and `otherCalls` for any key that is no longer in the key table. Revenue is read only from the `revenue_entry` table. The ledger starts empty, so the report shows `0.00` until a sale is recorded.

## Current tracked numbers

Read at 2026-12-31 (UTC day 2026-12-31, before the new build is deployed). No buyer has paid and no money has moved.

| Day (UTC) | Calls | Free calls | Paid calls | Marketplace calls | Dollars earned |
| --- | --- | --- | --- | --- | --- |
| Not yet read from the live D1 | 0 | 0 | 0 | 0 | $0.00 |

After the deploy, read the live report with the admin token and replace the row above with the real numbers. Do not fill it from guesses.

## How money arrives

1. API.market lists the product `aave-health-feed` at https://api.market/store/chronos707 with a Free trial (700 calls in 7 days) and a Pro plan ($29 a month for 300,000 units).
2. A buyer subscribes on API.market. API.market collects the $29 and keeps up to 20% (seller keeps 80%, about $23 per sale).
3. API.market pays sellers monthly, 30 days after the earning period ends, with a $50 minimum payout. Payout details must be added by Chenzo in the API.market Seller Console.
4. After a sale is confirmed paid, record it with `POST /admin/revenue` so the report shows the dollars earned.

No money changed hands in this work. API.market's review result, the first sale and the first payout are outside facts until they happen.
