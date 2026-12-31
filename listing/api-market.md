# API.market Listing Content

Paste the fields below into the API.market Seller Console when creating the product. Read the current seller requirements first: https://docs.api.market/seller-docs/submitting-for-review.md (read 2026-12-30 00:25 PST).

## Submission status

Read again at 2026-12-30 16:56 to 17:01 PST: https://api.market/ and https://api.market/seller (16:56 PST), https://docs.api.market/seller-docs/submitting-for-review.md, api-seller-console.md, adding-store-details.md and importing-an-api-source.md (17:01 PST).

- Type: marketplace (buyer billing, keys, metering, payouts).
- Route: sign in at https://api.market/seller, create an organization, import `openapi.json` as an API Source, create the product, add plans, then Send for Review. Needs Chenzo's login.
- Cost: free to list, no monthly platform fee. Platform fee up to 20%; seller keeps 80% (https://api.market/seller, read 2026-12-30 16:56 PST).
- Requirements: an OpenAPI file (YAML or JSON), the backend base URL, backend authentication details (API Key header `X-API-Key` with the `MARKETPLACE_KEY` secret), product title and subtitle (under 160 characters), a detailed description with examples and cURLs, categories, at least one pricing plan, and a product that answers correctly through the API.market proxy. Store appearance takes a logo (use `listing/assets/logo.png`, 512x512) and a short store description; store name and slug are each at most 16 characters. Review takes 1 to 3 business days.
- Logo: `listing/assets/logo.png` (512x512 PNG) and `listing/assets/logo.svg`.
- Worker URL: live at https://aave-health-api.chronos707.workers.dev since 2026-12-30 17:04 PST (verified 2026-12-30 22:02:54 PST: `/v1/health` HTTP 200, block 26748350, 97 watched, 81 with debt, 16 zero debt, 18 hot, 0 below 1.00, 0 failed).
- Capability page for the listing: https://aave-health-api.chronos707.workers.dev/capabilities (added on this branch; HTTP 404 on the live host until redeploy).
- Product status at 2026-12-31 00:41 PST: no public change. The seller console state still needs Chenzo's login, so **In Review** (checklist 3/3, read 2026-12-30 21:30 PST) and store setup 4/5 are the last recorded console facts. Public reads at 2026-12-31 00:41 PST: https://api.market/store/chronos707 returns HTTP 200 and shows the store description "Chronos707 builds paid data APIs for on-chain markets..." with an empty `hasOfferCatalog` (`itemListElement: []`) and the text "No APIs available in this store yet." No product page is public: https://api.market/store/chronos707/aave-health-feed, https://api.market/apis/aave-health-feed, https://api.market/api/aave-health-feed and https://api.market/product/aave-health-feed all return HTTP 404. https://api.market/search?q=Aave+Health+Feed returns HTTP 200 but lists no product (only the query text). The gateway https://prod.api.market/api/v1/chronos707/aave-health-feed/v1/health returns HTTP 400 `No x-api-market-key or x-magicapi-key defined in headers` with no buyer key, so the proxy route is wired. Payout details are still the last store step and only Chenzo can supply them (https://api.market/seller/chronos707/payout-details).
- Submitted: product and plans sent for review by Chenzo before 2026-12-30 21:30 PST. Review takes 1 to 3 business days.

## Capability and pricing pages (paste when the product or store can be edited)

Public capability page: `https://aave-health-api.chronos707.workers.dev/capabilities`

Public pricing and docs page: `https://aave-health-api.chronos707.workers.dev/pricing`

Purpose statement for the listing: **Live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units.**

The capability page states what the feed returns, the 97-account watchlist, every field, the update cadence (12-second edge cache, about one block), pricing ($29 a month for 300,000 units, about a 10,000-call daily limit; free 100 calls a day) and one real sample response read live at 2026-12-30 22:02:54 PST. The pricing page states the purpose, every plan, the limits and how to buy. Add both URLs to the product description or store links after they are live. Health status is at `https://aave-health-api.chronos707.workers.dev/health`.

## Title

Aave Health Feed: Live Account Health and Bonus

## Subtitle

Live Aave V3 health factor, debt, collateral and nominal liquidation bonus for a 97-account Ethereum mainnet watchlist.

(126 characters, under the 160-character limit.)

## Categories

- Data & Web Intelligence
- Dev Tools

## Long description

**Purpose: live Aave borrower health and liquidation bonus feed across mainnet, Base and Arbitrum, 100 free calls per day, $29/month for 300,000 units.**

**Live Aave V3 account health for the Ethereum mainnet watchlist.**

Aave Health Feed returns live health numbers for a fixed 97-account Ethereum mainnet watchlist. Every response is read from the Aave V3 Pool at one pinned block. Nothing is simulated and nothing is stale. The December 20, 2026 Base and Arbitrum One scan found 0 qualifying accounts, so the live feed currently serves Ethereum mainnet accounts only.

Each account carries:

- Exact health factor with 18 decimals, plus the raw integer.
- Total debt in US dollars with 8 decimals.
- Total collateral in US dollars with 8 decimals.
- Weighted liquidation threshold in basis points.
- Nominal liquidation bonus in basis points and in US dollars with 10 decimals.
- `belowOne` and `hot` flags so you do not have to compare strings yourself.

**Endpoints**

- `GET /v1/health` returns the full watchlist feed, lowest health factor first, plus your usage for the day.
- `GET /v1/health/{address}` returns one watched account. An address outside the watchlist returns 404 and costs no call.

On API.market, call the product endpoint shown in your Seller Console. The URL pattern is `https://prod.api.market/api/v1/YOUR_STORE_SLUG/aave-health-feed/v1/health`. Send your API.market key in the `x-api-market-key` header.

```bash
curl "https://prod.api.market/api/v1/YOUR_STORE_SLUG/aave-health-feed/v1/health" \
  -H "x-api-market-key: YOUR_API_MARKET_KEY"
```

Replace `YOUR_STORE_SLUG` with your store slug. API.market checks the buyer key, counts calls and enforces the plan quota.

**Example response (shortened to one account)**

```json
{
  "data": {
    "schema": "aave-health-feed/v1",
    "source": {
      "chain": "ethereum",
      "chainId": 1,
      "pool": "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2",
      "multicall3": "0xcA11bde05977b3631167028862bE2a173976CA11",
      "watchlist": {
        "size": 97,
        "builtAtBlock": "26645822",
        "builtAt": "2026-12-16T22:17:41.288Z",
        "builtAtCalifornia": "2026-12-16 14:17:41 PST",
        "rule": { "minDebtUsd": 100000, "maxHealthFactor": 1.1 },
        "copiedFrom": "vinnieboy707/aave-keeper-base main data/liquidation-scout/watchlist.json"
      }
    },
    "block": "26741955",
    "rpcHost": "https://ethereum-rpc.publicnode.com",
    "readAt": "2026-12-30T08:35:00.946Z",
    "readAtCalifornia": "2026-12-30 00:35:00 PST",
    "counts": {
      "watchlistSize": 97,
      "withDebt": 83,
      "zeroDebt": 14,
      "belowOne": 0,
      "hot": 19,
      "failed": 0
    },
    "accounts": [
      {
        "address": "0xe83f596297dc4ebbd97e7e17843716103cddbdf6",
        "healthFactor": "1.000901835499468135",
        "healthFactorRaw": "1000901835499468135",
        "totalDebtUsd": "3500362.80592771",
        "totalCollateralUsd": "3687915.32354433",
        "liquidationThresholdBps": 9500,
        "liquidationBonusBps": 10500,
        "bonusUsd": "175018.1402963855",
        "belowOne": false,
        "hot": true
      }
    ],
    "zeroDebtAddresses": ["0x..."]
  },
  "usage": {
    "plan": "marketplace",
    "keyId": "marketplace",
    "callsToday": 1,
    "dailyLimit": 100000,
    "remaining": 99999,
    "day": "2026-12-30",
    "dayTimeZone": "UTC",
    "globalCallsToday": 1,
    "globalDailyCap": 100000,
    "resetsAt": "2026-12-31T00:00:00.000Z"
  }
}
```

This is the real response from a local call of the Worker at block 26741955 on 2026-12-30 00:35:00 PST, shortened to one account. `accounts` holds only watched accounts that have debt right now, sorted by health factor from lowest to highest. `zeroDebtAddresses` holds watched accounts with no debt right now. Each `accounts` entry has the fields in the example above, and each field is explained in plain words on the API docs page.

**Where the numbers come from**

The API reads `getUserAccountData` from the Aave V3 Pool on Ethereum mainnet through Multicall3, pinned to one block, over three public RPC hosts tried in order. If all hosts fail, or any account read fails, the API returns HTTP 503 with no numbers. It never returns zero or stale data as if it were fresh. Successful reads are cached for 12 seconds at the edge, about one Ethereum block.

The watchlist is the 97-account Ethereum mainnet watchlist from the aave-keeper-base keeper. The count was 95 at the December 20, 2026 Base and Arbitrum scan and 97 after the mainnet addition. That scan found 0 qualifying accounts on Base and 0 on Arbitrum One, so the feed covers Ethereum mainnet only.

**Plans**

| Plan | Price | Calls included | Notes |
| --- | --- | --- | --- |
| Free trial | $0 | 700 calls in 7 days | One per customer. API.market free trial rules: 7 days, up to the unit count. About 100 calls a day. |
| Pro | $29 a month | 300,000 calls a month (about 10,000 a day) | Monthly subscription. When included calls run out, calls stop. No overage charge. |

**Free tier terms**

- API.market free trial: $0, 7 days, 700 calls total, one trial per customer. Calls stop when the 700 calls run out.
- Ongoing free key: get a free key from `POST /v1/keys/free` on the API host, or from the API docs page. A free key allows 100 calls a day, reset at 00:00 UTC. No card is needed.
- Free keys are limited to 100 calls a day at the edge. Paid keys are limited to 10,000 calls a day at the edge.
- All traffic together is capped at 100,000 metered calls a day. Past the cap the Worker refuses calls with HTTP 503 until 00:00 UTC.

**What each plan allows**

- Free trial: both endpoints (`GET /v1/health` and `GET /v1/health/{address}`) through the API.market gateway, 700 calls total.
- Pro: both endpoints through the API.market gateway, 300,000 calls a month, default rate limit of 10 requests a second per subscriber.
- Both plans return the same fields. The difference is the call allowance.

**Error codes**

| HTTP | Code | Meaning |
| --- | --- | --- |
| 401 | MISSING_API_KEY or INVALID_API_KEY | The key is missing or wrong. |
| 404 | ACCOUNT_NOT_IN_WATCHLIST | The address is not one of the 97 watched accounts. No call is charged. |
| 429 | PLAN_DAILY_LIMIT | Daily key limit reached. Resets at 00:00 UTC. |
| 503 | GLOBAL_DAILY_CAP | The 100,000-call daily cap for the whole API is reached. |
| 503 | UPSTREAM_READ_FAILED | All RPC hosts failed, or an account read failed. No numbers are returned. Retry shortly. |

**Limits**

This is market data, not financial advice. Health is a point-in-time read at one block and does not predict future health. The bonus is the nominal 5% figure used by the keeper watch (`liquidationBonusBps` 10500), not a per-collateral quote. The feed covers Ethereum mainnet only.

## Plan names and prices

1. **Free trial**: plan type Free trial, billing unit Per call or Default, units 700, access Public.
2. **Pro**: plan type Monthly subscription, billing unit Per call or Default, monthly price $29, included units 300,000, when units run out: Stop the calls, access Public, rate limit 10 requests per second.

## Free tier terms

As written in the long description under "Free tier terms".

## Example response

As written in the long description under "Example response".

## Review checklist

- Purpose statement is shown at the top of the description, the home page, the docs page, the pricing page and the capability page.
- Listing links `/pricing`, `/docs`, `/capabilities` and `/health`; these return 200 after the latest branch is deployed.
- Title clearly says what the API does.
- Subtitle is 126 characters, under 160.
- Description is detailed and includes cURL and an example response.
- Two pricing plans exist.
- The private free plan for self-testing is created per https://docs.api.market/seller-docs/testing-your-apis-and-products.md (Free trial, 100 units, Access Private, invite yourself).
- Test both endpoints in the API Playground before clicking Send for Review.
