# QVeris (qveris.ai) — submission file

Read at 2026-12-30 16:56 to 17:01 PST (California time).

- Guide page given by Chenzo: https://qveris.ai/guides/free-earnings-api (read 2026-12-30 16:56 PST). It is a buyer guide about choosing an earnings API. It is not a listing page and has no submit form.
- Home: https://qveris.ai/ (read 2026-12-30 16:58 PST): a discovery and paid tool-call gateway for AI agents, with 10,000+ MCP data tools and 300 providers in the provider index (https://qveris.ai/providers, read 2026-12-30 17:00 PST).
- Type: a tool directory with a paid call gateway. Users pay per call at the rate each tool sets; free plan is 1,000 one-time trial credits, Pro is $19 for 10,000 credits (https://qveris.ai/, read 2026-12-30 16:58 PST). It is not a marketplace where a provider sets its own monthly subscription price and gets a marketplace payout.
- Submission route: **no public self-serve provider form or catalog-intake repository was found.** Pages read with no such route: https://qveris.ai/ (16:58 PST), https://qveris.ai/providers (17:00 PST), https://qveris.ai/docs (17:00 PST), https://qveris.ai/ecosystem (search result, 16:59 PST), https://www.qveris.ai/help (search result, 16:59 PST). The GitHub org github.com/QVerisAI is client tooling (MCP, CLI, SDKs), not the catalog. The only contact shown is email support@qveris.ai (reply in 1-2 business days) and a Discord community.
- Cost: no provider listing fee, call price or payout term is published on the pages read. **Unknown; outside live fact.** Ask support.
- Requirements: not published on the pages read. **Unknown; outside live fact.** Expect an API that can be called with a key, a parameter schema and a per-call price.
- Can Chenzo's API be listed? **Not through a self-serve route found here.** It needs an email to support@qveris.ai and QVeris's answer on whether and how a provider is added, what the call price is and how the provider is paid. That needs Chenzo's email and a decision on per-call pricing and terms.
- Submitted: **Gmail draft created 2026-12-30 17:17 PST** in Chenzo's Gmail (account vinnieboy707@gmail.com) to support@qveris.ai, subject `Provider listing request: Aave Health Feed API`. Draft id `r7579188951878475990`. It was not sent: sending needs Chenzo's go-ahead and his answer on per-call pricing and terms.

## Email draft (his step: send from his own email)

To: `support@qveris.ai`

Subject: `Provider listing request: Aave Health Feed API`

Body:

```
Hello,

I sell Aave Health Feed, a paid REST API for live Aave V3 account health. It
returns the exact health factor, total debt, total collateral and nominal
liquidation bonus for a 97-account Ethereum mainnet watchlist, read from the
Aave V3 Pool at one pinned block.

Endpoints:
- GET /v1/health (full watchlist feed, lowest health factor first)
- GET /v1/health/{address} (one watched account)

Auth: API key in the X-API-Key header. Free key: 100 calls a day. Paid:
$29 a month for 300,000 calls a month (sold on API.market).

Homepage and docs: https://aave-health-api.chronos707.workers.dev/
OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

Please tell me:
1. How a provider is added to the QVeris catalog.
2. What you need from us (schema, key, test endpoint, logo, description).
3. How the per-call price is set and how providers are paid.

Thank you,
Chenzo
```
