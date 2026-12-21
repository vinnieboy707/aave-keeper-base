# 1inch Business docs ingest — 2026-12-21

[← docs map](../INDEX.md) · [claims list](1inch-claims-2026-12-21.md)

Read-only ingest of the 1inch Business docs for the keeper. No sends, no money moves, no paid calls, no key printed, no guard weakened.

Read window: 2026-12-21, 02:05-02:15 PST (America/Los_Angeles). Sources: `https://business.1inch.com/portal/llms.txt` and `https://business.1inch.com/portal/llms-full.txt`, then each page URL below. Every listed URL answered HTTP 200 on the read date.

## Pages ingested

| # | Page | URL | Fetch status | Claims |
| ---: | --- | --- | --- | ---: |
| 1 | Overview: Welcome | https://business.1inch.com/portal/documentation/overview/welcome | OK | 2 |
| 2 | Overview: Getting started | https://business.1inch.com/portal/documentation/overview/getting-started | OK | 1 |
| 3 | APIs: Authentication | https://business.1inch.com/portal/documentation/apis/authentication | OK | 3 |
| 4 | Overview: Products at a glance | https://business.1inch.com/portal/documentation/overview/products | OK | 5 |
| 5 | Overview: Supported chains | https://business.1inch.com/portal/documentation/overview/supported-chains | OK | 1 |
| 6 | Swap API overview | https://business.1inch.com/portal/documentation/apis/swap/swap | OK | 4 |
| 7 | Classic Swap introduction | https://business.1inch.com/portal/documentation/apis/swap/classic-swap/introduction | OK | 3 |
| 8 | Classic Swap quick start | https://business.1inch.com/portal/documentation/apis/swap/classic-swap/quick-start | OK | 2 |
| 9 | Intent Swap (Fusion) introduction | https://business.1inch.com/portal/documentation/apis/swap/intent-swap/introduction | OK | 4 |
| 10 | Intent Swap Ethereum quick start | https://business.1inch.com/portal/documentation/apis/swap/intent-swap/quick-start/quick-start-ethereum | OK | 1 |
| 11 | Spot Price API introduction | https://business.1inch.com/portal/documentation/apis/spot-price/introduction | OK | 4 |
| 12 | Spot Price API quick start | https://business.1inch.com/portal/documentation/apis/spot-price/quick-start | OK | 3 |
| 13 | Gas Price API introduction | https://business.1inch.com/portal/documentation/apis/gas-price/introduction | OK | 2 |
| 14 | Gas Price API quick start | https://business.1inch.com/portal/documentation/apis/gas-price/quick-start | OK | 1 |
| 15 | Orderbook API introduction | https://business.1inch.com/portal/documentation/apis/orderbook/introduction | OK | 2 |
| 16 | AI integration overview | https://business.1inch.com/portal/documentation/ai-integration/overview | OK | 2 |
| 17 | MCP server | https://business.1inch.com/portal/documentation/ai-integration/mcp-server | OK | 3 |
| 18 | Overview: Developer resources | https://business.1inch.com/portal/documentation/overview/developer-resources | OK | 1 |
| 19 | Aqua overview | https://business.1inch.com/portal/documentation/aqua/overview/overview | OK | 1 |
| 20 | FAQ: API troubleshooting | https://business.1inch.com/portal/documentation/faq/api-troubleshooting | OK | 3 |
| 21 | FAQ: Infrastructure fees | https://business.1inch.com/portal/documentation/faq/infrastructure-fee | OK | 1 |
| 22 | Payment methods: Subscriptions | https://business.1inch.com/portal/documentation/payment-methods/subscriptions/subscriptions | OK | 2 |
| 23 | Payment methods: x402 overview | https://business.1inch.com/portal/documentation/payment-methods/x402/x402 | OK | 2 |
| 24 | Payment methods: x402 agentic use | https://business.1inch.com/portal/documentation/payment-methods/x402/agentic-use | OK | 1 |
| 25 | SDKs overview | https://business.1inch.com/portal/documentation/sdks/overview | OK | 1 |
| 26 | Support: How to increase your 1inch API rate limits | https://business.1inch.com/portal/support/article/8703748 | OK | 3 |
| 27 | Support: Pricing FAQ | https://business.1inch.com/portal/support/article/12380488 | OK | 1 |
| 28 | Support: Subscriptions FAQ | https://business.1inch.com/portal/support/article/12398075 | OK | 1 |
| 29 | Support: How to customize your subscription plan | https://business.1inch.com/portal/support/article/11703585 | OK | 1 |
| 30 | Pricing page | https://business.1inch.com/pricing | OK | 3 |

Machine indexes read first: `https://business.1inch.com/portal/llms.txt` (OK, 61,908 bytes) and `https://business.1inch.com/portal/llms-full.txt` (OK, 1,180,216 bytes, 201 inlined documents).

**Totals: 30 pages ingested (all OK), 32 URLs fetched including both machine indexes, 60 claims, 0 FAILED pages.**

## FAILED pages

None. Zero pages failed to load. Every URL above returned HTTP 200 and the inlined content in `llms-full.txt` was non-empty for every page read.

## Claim list

The full claims table is [1inch-claims-2026-12-21.md](1inch-claims-2026-12-21.md). Each row has claim, value, source URL, read date in America/Los_Angeles and a label. Two response-time statements (Spot Price under 300 ms, Gas Price under 200 ms) are marked VENDOR CLAIM and were not measured here. No paid API call was made and no key value was printed.

## Chains: 1inch compared with our chains

Our chains: Ethereum mainnet 1, Base 8453, Arbitrum One 42161.

| Product | Ethereum 1 | Base 8453 | Arbitrum One 42161 | Source |
| --- | --- | --- | --- | --- |
| Swap API: Classic Swap | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/swap/swap |
| Swap API: Intent Swap (Fusion) | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/swap/swap |
| Swap API: Cross-chain Swap | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/swap/swap |
| Spot Price API | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/spot-price/introduction |
| Gas Price API | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/gas-price/introduction |
| Orderbook API | Supported | Supported | Supported | https://business.1inch.com/portal/documentation/apis/orderbook/introduction |

All three of our chains are supported by every API the keeper could use. No chain gap exists for 1, 8453 or 42161. The Swap API and Spot Price API tables also list Solana 501, BNB 56, zkSync 324, Gnosis 100, Optimism 10, Cronos 25, Polygon 137, Monad 143, Linea 59144, Sonic 146, Unichain 130, Avalanche 43114, HyperEVM 999, Arc 5042 and Robinhood Chain 4663. The Orderbook table does not list Solana.

## Rate limits and plans, exactly as written

The docs are not identical on the free tier. Both statements are recorded here without choosing one:

- Subscriptions page: Free plan, 60 per minute, 100,000 API calls per month, 25,000 Web3 RPC calls per month. Startup 10 per second, 1,000,000 API calls per month. Pro 20 per second, 3,000,000 API calls per month. Business 40 per second, 7,000,000 API calls per month.
- Support article 8703748: an account is automatically assigned the Dev plan, free of charge, with "1 Request Per Second (RPS) and a total of 100,000 monthly calls"; requests are blocked with 429 and there are no overage charges. Start-Up: 10 RPS within 1,000,000 monthly calls. Professional: 20 RPS within 3,000,000 monthly calls. Business: 40 RPS within 7,000,000 monthly calls.
- API troubleshooting FAQ: "As of August 2023, all free public API usage has been reduced to 1 requests per second (rps)."
- Pricing page: Dev Free, 100,000 calls per month, 60 req/min; Startup 1,000,000, 10 req/s, listed as $149 and $199; Professional 3,000,000, 20 req/s, listed as $299 and $399; Business 7,000,000, 40 req/s, listed as $599 and $799 (annual/monthly billing toggle). Prices exclude infrastructure fees.
- Custom and Enterprise plans exist; pricing depends on the 1,233, 6 or 12 month billing interval shown in the portal (1, 3, 6 or 12 months).

The client in `src/oneinch.ts` paces at the lowest documented free limit, **1 request per second**, by default. That is the safe choice under either free-tier wording.

Other documented limits and fees:

- x402 pay-per-call in USDC on Base: Swap $0.00024, Spot Price $0.00024, Gas Price $0.00024, Orderbook $0.00024 per call; minimum prepaid deposit $2.00; swap infrastructure fee waived during launch.
- Swap infrastructure fees by plan: Dev 10 bps stable / 30 bps non-stable; Startup 7 / 20; Pro 4 / 10; Business 2 / 5. Deducted from the destination amount of each completed request and separate from the subscription.
- 429 on per-second limit carries `X-RateLimit-Retry-After`. Authenticated responses carry `X-SubscriptionLimit-Limit`, `X-SubscriptionLimit-Remaining`, `X-SubscriptionLimit-Reset`.

## How 1inch could help the keeper

1. **Swap routing from seized collateral to the debt asset on liquidations.** Today the keeper's swap leg uses its own Uniswap V3 path table and allowlist. Classic Swap `/quote` gives a competing, aggregated DEX quote for the same pair and amount, and `/swap` builds the transaction. A read-only quote comparison can check whether our existing path is short and can feed a future route choice. The contract's allowlist and money guards stay the authority; the API never signs or sends.
2. **Price checks.** The Spot Price API gives per-chain token prices in the chain's native currency, and the Gas Price API gives `baseFee`, `maxPriorityFeePerGas` and `maxFeePerGas`. These can be an independent second read against the Aave oracle and the RPC `eth_feeHistory` shelf. The current ETH/USD source order and the measured-edge rule do not change.
3. **Intent Swap (Fusion) is a poor fit for the current keeper.** It is gasless for the user because a third-party resolver fills a signed order later. A liquidation is time-critical and must settle in the same block, so a Dutch auction that waits for a resolver does not replace the atomic flash-loan path. Orderbook limits are also not a liquidation tool.

What it needs:

- The key under the exact name `ONEINCH_API`, stored in the project secrets or `~/.config/aave-keeper/secrets.env`, never in a file or a log. The importer (`scripts/import-secrets.mjs`) accepts that exact spelling; a test fails if the spelling drifts.
- Read-only use only. The client sends `Authorization: Bearer <key>` in a header (never in the URL), never prints the key, and uses GET only.
- For a full swap leg, a later change would need contract/router work, allowance handling, slippage checks and a proven refusal path. That is out of scope for this read-only piece.

## Read-only: no fee in code

`src/oneinch.ts` is read-only and is **never used for net profit math**. No 1inch quote or price enters a liquidation profit decision or calculation. Therefore no 1inch infrastructure fee belongs in the code: there is no 1inch cost calculation to subtract it from, and a fee constant would invent a cost for a path that does not exist. If a later change uses a 1inch quote in net profit math, that change must add the plan fee as a cost (Dev 10 bps stable / 30 bps non-stable; FAQ URL above, read 2026-12-21) and test it.

## Cost and payback

- **Free tier covers read-only checks.** At 100,000 calls per month and 1 request per second, a keeper that quotes candidates a few dozen to a few hundred times a day stays inside the quota. No paid plan is needed for the read-only client added here.
- **Paid plans, if the keeper later needs more RPS or volume:** Startup listed at $149/$199, Professional at $299/$399, Business at $599/$799 (pricing page, annual/monthly toggle; prices exclude infrastructure fees). Transaction fees on top are the plan's infrastructure fee: 7/20 bps on Startup, 4/10 bps on Pro, 2/5 bps on Business for stable/non-stable pairs.
- **Payback arithmetic (illustrative, not measured):** a Startup plan at $149 per month needs $149 per month of extra net profit after gas and fees to break even. At the current dollar profit floor of $0.01 over gas per trade that is about 14,900 extra trades a month; at $50 net per trade it is 3 trades a month. The free plan's 1 RPS pace is enough for a read-only price and quote check, so paying only makes sense if measured liquidation frequency and route gains show the extra RPS or call volume is the limit. No such measurement exists today, so this piece recommends the free plan.

## Files

- Claim list: [1inch-claims-2026-12-21.md](1inch-claims-2026-12-21.md)
- Read-only client: `src/oneinch.ts`
- Read-only check command: `npm run oneinch:check -- spot --chain 8453 --tokens <address>` or `npm run oneinch:check -- quote --chain 8453 --src <address> --dst <address> --amount <integer>` (`scripts/oneinch.ts`; needs `ONEINCH_API`)
- Tests: `tests/oneinch.test.ts`
- Env name: `ONEINCH_API` in `.env.example`, `scripts/import-secrets.mjs`, [docs/ENV-NAMES-2026-12-21.md](../ENV-NAMES-2026-12-21.md), [docs/KEYS.md](../KEYS.md) and the generated `docs/NAMES.md`.
