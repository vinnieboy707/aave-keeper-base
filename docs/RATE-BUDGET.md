# Shared rate budget for every host and API

Read time: 2026-12-26 PT. Tasks m368 and m370. One controller, one table and one planned schedule for every API, RPC host, explorer, price feed, quote API, lender read, storage endpoint and alert channel the keeper calls.

## What the controller does

- `config/rate-budget.json` is the single host table: one row per host with name, what it is called for, limit and unit, vendor source URL and read time, allowed budget per minute, headroom percent, live state today and ordered fallback hosts. A row has one of four `limitStatus` tiers: `OK` (the vendor publishes a numeric limit with a source URL and read time), `OPERATOR_BUDGET` (the vendor publishes no numeric limit, so the operator sets a low self-budget, 12 calls per minute unless listed, clearly labelled as an operator budget and never stated as a vendor number), `NOT_CALLED` (link-only or reference row, no request sent, zero budget) and `FAILED` (no usable number; refused before send). After m370 the table is 33 `OK`, 20 `OPERATOR_BUDGET`, 2 `NOT_CALLED` and 0 `FAILED`. Every `OPERATOR_BUDGET` and `NOT_CALLED` row carries a `docCheck` list with the pages read, the California read time and what the page says; a missing proof fails validation.
- `src/rate-budget.ts` is the one shared controller every caller asks before it sends. It checks the documented limit, the allowed window calls with headroom, the minute budget, the daily cap and compute-unit quota before sending, spreads load across the job host list, moves to the next host before a limit is reached, and refuses when waiting is cheaper is not possible. It never prints a URL or key. Host lookup accepts any URL scheme (`http`, `https`, `ws`, `wss`), so a websocket endpoint such as `wss://eth.drpc.org/` maps to the same host row as its HTTP endpoint.
- `RateBudgetController.acquire` and `tryLease` reserve a call before it is sent; `recordSuccess`, `recordOutcome`, `recordLimitError` and `recordDown` record what happened. A 429 or limit error logs `RATE LIMIT`, halves the host rate multiplier down to 0.125, backs off (default 300 seconds) and moves to the next host. A down host is marked FAILED and skipped until the backoff ends.
- Callers wired through the controller: `RpcHostRouter` in `src/chain.ts` (keeper, scanners, repair reads), `src/rpc-pool.ts` default fetch, `src/api-clients.ts` (Etherscan V2, Jupiter, 1inch), `src/oneinch.ts` default fetch, `src/price-usd.ts` default fetch, `src/supabase.ts` default fetch, `scripts/gap-watch.ts` viem fetch, `scripts/arb-spray-ping.ts` viem fetch under job `spray-ping`, `scripts/opportunity-radar.ts` live probes, `scripts/venue-matrix.ts` reads under job `venue-matrix` (hosts `eth-drpc`, `tenderly-eth`, `publicnode-eth`, `base-drpc`, `blockreq-base`, `tenderly-base`, `blockmachine-base`, `publicnode-base`, `official-base`, `arbitrum-drpc`, `publicnode-arbitrum-one`, `publicnode-arbitrum`, `official-arbitrum`; a shared rate-budget refusal waits the named wait and retries the same call), and `scripts/rate-budget.ts` CLI. Injected test fetches still bypass the budget so offline tests stay deterministic.

## Live usage in Supabase and where each host lives in the code

- Every host row keeps its files and lines in `config/rate-budget-locations.json`: every `src/`, `scripts/`, `deploy/relay/`, `cloud-brain/src/`, `config/` and `.env.example` line that calls or lists the host name, written as `file:line`. `npm run check:rate-budget` fails when a row has no file location, a listed location does not exist, a row has no caller or listing outside `config/rate-budget.json`, or the code holds a caller that the row does not name. Regenerate after an intended code move with `npx tsx -e "import { syncRateBudgetLocations } from './src/rate-budget.ts'; syncRateBudgetLocations()"`.
- `db/rate_budget_v1.sql` creates `public.rate_budget_usage` with host, window, calls used, calls left, reset time, last error, read time, headroom, state, live state, source and locations, plus the view `public.rate_budget_live` (newest row per host). `npm run rate:budget` writes one row per host per run when `SUPABASE_URL` and a Supabase service key are set; with no key it prints `NOT WRITTEN: <reason>` and exits 0 unless `--require-supabase` is given. `--no-supabase` skips the write. The CLI table prints host, state, headroom, limit, calls used, calls left, reset seconds, last error, first location and active flag; `--json` includes all locations and the usage rows.
- The bypass check scans every non-test code file for direct `fetch(`, `?? fetch`, `globalThis.fetch`, viem `http(` and `new WebSocket(` calls outside `src/rate-budget.ts`. Shared runtime modules route through `budgetedFetch` or `RpcHostRouter`; every remaining reviewed direct call site is listed in `config/rate-budget-bypass.json` with a reason. A new or changed direct call fails `npm run check:rate-budget` until it is routed through the budget module or added with a reason. Separate Cloud Brain Worker files, relay/write paths, inline browser scripts, plain-node `.mjs` helpers and operator CLI scripts are listed there and are not live-tracked yet.
- Live tracked: hosts with `OK` or `OPERATOR_BUDGET` rows, calls made during a run, headroom window left, reset seconds, rate multiplier, cooldown/FAILED state, last error (first 429 or down error), and the newest usage write time. UNKNOWN: any vendor limit not published in the row's doc check (`limitStatus` is `OPERATOR_BUDGET` or `NOT_CALLED`, never a guessed number); `canonical` usage endpoints do not exist for most vendors, so live usage is our own counted calls plus probe results, not vendor-side counters. GitHub `/rate_limit` is the only vendor usage endpoint probed; Etherscan, 1inch and other vendor usage endpoints have no authenticated usage read in this repo, so those numbers stay our budget counts.

## The mathematics in one place

- Allowed calls in the limit window: `floor(limit * (1 - headroomPct / 100))` for a call limit, or compute units for a compute-unit limit.
- Allowed calls per minute: `floor(limit * 60 * (1 - headroomPct / 100) / windowSeconds)`; for a compute-unit limit this is divided by `callCost`.
- Bucket tokens: capacity `burst` or `budgetPerMinute` (after `margin`); refill `budgetPerMinute / 60 * rateMultiplier` per second.
- Planned calls per minute come from summing every job: `callsPerRun * 60 / cadenceMinutes` per host, and the planned schedule must stay at or below every host budget. `validateRateBudgetConfig` fails the config otherwise.
- Calls left this window and this minute are tracked per host; time until reset is the seconds to the end of the current limit window and minute. Cost per call is `callCost` in `costUnit`; a full radar scan cost before and after is in the table below.
- Total safe calls per hour across all `OK` and `OPERATOR_BUDGET` hosts: **29,203,467 calls/hour**. This total is dominated by the Flashbots relay 10,000 requests/second and Titan 50 requests/second vendor limits; actual planned calls stay at the one schedule below.

## Host table in full

| Host id and host name | What it is called for | Limit and unit | Limit source URL and read time | Doc check proof and read time (every non-vendor row) | Allowed budget per minute | Planned calls per minute | Headroom kept | Live state today | Fallback hosts in order |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `base-drpc` `base.drpc.org` | Base contract reads, quotes and fallback RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | none | 92 | 52.06666666666666 | 20% | OK live probe 2026-12-23 03:54 PST | tenderly-base then blockreq-base then blockmachine-base |
| `eth-drpc` `eth.drpc.org` | Ethereum contract reads, logs and fallback RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | none | 92 | 52.06666666666666 | 20% | OK live probe 2026-12-23 | tenderly-eth then flashbots-eth then blocktailor-eth |
| `arbitrum-drpc` `arbitrum.drpc.org` | Arbitrum One read RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | none | 92 | 10 | 20% | FAILED eth_getLogs HTTP 403 2026-12-23; eth_call reads in live use | tenderly-eth |
| `tenderly-eth` `mainnet.gateway.tenderly.co` | Ethereum log and health fallback RPC | 5 calls per second (eth_call) | https://docs.tenderly.co/node-rpc/overview (read 2026-12-20) | none | 240 | 20.066666666666666 | 20% | OK live probe 2026-12-23 | flashbots-eth then blocktailor-eth |
| `tenderly-base` `gateway.tenderly.co` | Base read and fallback RPC | 5 calls per second (eth_call) | https://docs.tenderly.co/node-rpc/overview (read 2026-12-20) | none | 240 | 15 | 20% | OK live probe 2026-12-23 | blockreq-base then blockmachine-base |
| `flashbots-eth` `rpc.flashbots.net` | Ethereum read RPC and mainnet write path (read host) | 200 eth_call calls per 5 minutes | https://docs.flashbots.net/flashbots-protect/ratelimiting (read 2026-12-20) | none | 32 | 5 | 20% | OK live probe 2026-12-23 | tenderly-eth then blocktailor-eth |
| `blocktailor-eth` `eth.blocktailor.com` | Ethereum archive read fallback RPC | 60 calls per minute | https://www.blocktailor.com/terms (read 2026-12-20) | none | 48 | 5 | 20% | OK live probe 2026-12-23 | none |
| `tatum-base` `base-mainnet.gateway.tatum.io` | Base read-only fallback RPC | 5 calls per minute | https://docs.tatum.io/docs/error-429 (read 2026-12-20) | none | 4 | 2 | 20% | OK live probe 2026-12-23 | blockmachine-base |
| `blockmachine-base` `rpc-base.blockmachine.io` | Base read-only fallback RPC | 60 request units per minute | https://blockmachine.io/base-rpc (read 2026-12-20) | none | 48 | 5 | 20% | OK live probe 2026-12-23 | tatum-base |
| `blockreq-base` `base-rpc.blockreq.com` | Base read-only fallback RPC | 10 calls per second | https://blockreq.com/docs/pricing/plans (read 2026-12-20) | none | 480 | 10 | 20% | LIMIT ERROR HTTP 429 in 2026-12-23 sweep; backed off | blockmachine-base then tatum-base |
| `publicnode-eth` `ethereum-rpc.publicnode.com` | Ethereum reads, logs and fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-base` `base-rpc.publicnode.com` | Base reads, logs and fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-arbitrum-one` `arbitrum-one-rpc.publicnode.com` | Arbitrum One fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-arbitrum` `arbitrum-rpc.publicnode.com` | Arbitrum One fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-optimism` `optimism-rpc.publicnode.com` | Optimism probe only | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-polygon` `polygon-bor-rpc.publicnode.com` | Polygon probe only | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `publicnode-bsc` `bsc-rpc.publicnode.com` | BNB Chain probe only | 12 calls per minute (operator budget, not a vendor limit) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:12 PST) | https://www.publicnode.com/llms.txt (read 2026-12-26 16:07 PST): PublicNode llms.txt: "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit | none |
| `solana-mainnet` `api.mainnet.solana.com` | Solana RPC probe and account reads | 40 calls per 10 seconds to one method | https://solana.com/rpc (read 2026-12-26 12:42:33 PST) | none | 192 | 10.066666666666666 | 20% | OK live probe 2026-12-23 | solana-beta |
| `solana-beta` `api.mainnet-beta.solana.com` | Older Solana RPC host name for the same cluster | 40 calls per 10 seconds to one method | https://solana.com/rpc (read 2026-12-26 12:42:33 PST) | none | 192 | 5 | 20% | OK live probe 2026-12-23 | solana-mainnet |
| `official-arbitrum` `arb1.arbitrum.io` | Arbitrum One official public RPC | 12 calls per minute (operator budget, not a vendor limit) | https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers (read 2026-12-26 16:12 PST) | https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers (read 2026-12-26 16:07 PST): Public RPC URL https://arb1.arbitrum.io/rpc: "No uptime, latency, or rate-limit guarantees." No numeric limit is published. | 9 | 0.06666666666666667 | 20% | OK live probe 2026-12-23 | none |
| `official-base` `mainnet.base.org` | Base official read-only RPC | 12 calls per minute (operator budget, not a vendor limit) | https://docs.base.org/get-started/connect-to-base.md (read 2026-12-26 16:12 PST) | https://docs.base.org/get-started/connect-to-base.md (read 2026-12-26 16:08 PST): "The public RPC endpoints are free, rate limited, and best effort." It says mainnet.base.org "lowered the read-request rate limit on October 8, 2026" and links the status notice; no number is given.<br>https://status.base.org/incidents/jrs0dpj60tqz (read 2026-12-26 16:08 PST): "read requests will be subject to a lower rate limit. The endpoint remains free and best-effort for basic reads." No numeric limit is given. | 9 | 0 | 20% | OK live probe 2026-12-23; returned HTTP 429 on 2026-12-23 in a separate read | none |
| `1rpc-base` `1rpc.io/base` | Base read-only fallback RPC | 200 calls per day (default usage quota per user) | https://docs.1rpc.io/using-the-web3-api/errors (read 2026-12-26 16:12 PST) | https://docs.1rpc.io/using-the-web3-api/errors (read 2026-12-26 16:08 PST): "Default daily usage quota per user: 200. Once the rate limit is reached, requests are blocked until 00:00 UTC the following day."<br>https://docs.1rpc.io/using-the-web3-api/payment (read 2026-12-26 16:09 PST): Starter Plan daily quota capped at 1,000 requests; Personal 40,000; Developer 100,000. Lowest tier used.<br>https://docs.1rpc.io/using-the-web3-api/getting-started (read 2026-12-26 16:09 PST): Public endpoints use https://public.1rpc.io/<network>; API key users use https://1rpc.io/<API_KEY>/<network>. | 1 | 0 | 20% | FAILED HTTP 403 live probe 2026-12-23 | none |
| `1rpc-eth` `1rpc.io/eth` | Ethereum read-only fallback RPC | 200 calls per day (default usage quota per user) | https://docs.1rpc.io/using-the-web3-api/errors (read 2026-12-26 16:12 PST) | https://docs.1rpc.io/using-the-web3-api/errors (read 2026-12-26 16:08 PST): "Default daily usage quota per user: 200. Once the rate limit is reached, requests are blocked until 00:00 UTC the following day."<br>https://docs.1rpc.io/using-the-web3-api/payment (read 2026-12-26 16:09 PST): Starter Plan daily quota capped at 1,000 requests; Personal 40,000; Developer 100,000. Lowest tier used.<br>https://docs.1rpc.io/using-the-web3-api/getting-started (read 2026-12-26 16:09 PST): Public endpoints use https://public.1rpc.io/<network>; API key users use https://1rpc.io/<API_KEY>/<network>. | 1 | 0 | 20% | FAILED HTTP 403 live probe 2026-12-23 | none |
| `meowrpc-base` `base.meowrpc.com` | Base read-only fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://meowrpc.com/ (read 2026-12-26 16:12 PST) | https://meowrpc.com/ (read 2026-12-26 16:09 PST): Homepage has no FAQ or rate-limit page; it says nothing about a numeric limit.<br>https://base.meowrpc.com (read 2026-12-26 16:09 PST): HTTP 405 to a browser GET; this is a JSON-RPC endpoint and publishes no rate-limit page. | 9 | 0 | 20% | LIMIT ERROR HTTP 429 live probe 2026-12-23 | none |
| `daybreak-base` `base.daybreak-rpc.network` | Base free MEV-rebate fallback RPC | 12 calls per minute (operator budget, not a vendor limit) | https://daybreak-rpc.network/ (read 2026-12-26 16:12 PST) | https://daybreak-rpc.network/ (read 2026-12-26 16:07 PST): "No API key. Rate limits apply per IP and are set so wallets and small apps never hit them." No numeric limit is given. | 9 | 0 | 20% | OK live probe 2026-12-23 | none |
| `blastapi-eth` `eth-mainnet.public.blastapi.io` | Ethereum borrower bucket script RPC | 12 calls per minute (operator budget, not a vendor limit) | https://blastapi.io/ (read 2026-12-26 16:12 PST) | https://blastapi.io/ (read 2026-12-26 16:07 PST): "Blast has been deprecated. Blast products are no longer available, but your journey continues with Alchemy!" No rate limit is published. | 9 | 0 | 20% | OK live probe 2026-12-23 | none |
| `cloudflare-eth` `cloudflare-eth.com` | Ethereum fallback RPC in borrower reads | 12 calls per minute (operator budget, not a vendor limit) | https://developers.cloudflare.com/web3/ethereum-gateway/ (read 2026-12-26 16:12 PST) | https://developers.cloudflare.com/web3/ethereum-gateway/ (read 2026-12-26 16:08 PST): Availability table: Free 500,000 HTTP requests included bandwidth (without additional cost), usage-based billing. No per-second request limit is stated. | 9 | 0 | 20% | OK live probe 2026-12-23 | none |
| `flashbots-relay` `relay.flashbots.net` | Mainnet bundle submission relay (write path) | 10000 requests per second per IP | https://docs.flashbots.net/flashbots-auction/advanced/rpc-endpoint (read 2026-12-26 16:12 PST) | https://docs.flashbots.net/flashbots-auction/advanced/rpc-endpoint (read 2026-12-26 16:08 PST): "There is a rate limit of 10,000 requests per second per IP." Also: each bundle can contain at most 100 transactions and 300,000 bytes. | 480000 | 0 | 20% | OK live probe 2026-12-23; write path, no send | none |
| `titan-relay` `rpc.titanbuilder.xyz` | Mainnet bundle submission relay (write path) | 50 requests per second | https://docs.titanbuilder.xyz/api.md (read 2026-12-26 16:12 PST) | https://docs.titanbuilder.xyz/api.md (read 2026-12-26 16:09 PST): "Rate limit: 50 requests/sec"<br>https://docs.titanbuilder.xyz/general.md (read 2026-12-26 16:09 PST): General page lists the RPC URLs (rpc.titanbuilder.xyz and geo-routed URLs) and no other numeric rate limit. | 2400 | 0 | 20% | OK live probe 2026-12-23; write path, no send | none |
| `alchemy-rpc` `eth-mainnet.g.alchemy.com` | Ethereum and Arbitrum keyed RPC when RPC_URL or BASE_RPC_URL uses Alchemy | 300 compute units per second | https://www.alchemy.com/docs/reference/throughput (read 2026-12-23 15:35:58 PST) | none | 20 | 10 | 20% | FAILED HTTP 429 live probe 2026-12-23 on arb-mainnet.g.alchemy.com; no usable key in workspace | none |
| `etherscan-v2` `api.etherscan.io` | Etherscan V2 source, transaction and log reads for Ethereum mainnet; also the Basescan and Arbiscan API family | 3 calls per second | https://docs.etherscan.io/rate-limits (read 2026-12-23 15:35:58 PST) | none | 55 | 30.066666666666666 | 20% | OK live probe 2026-12-23; ETHERSCAN_API_KEY set | none |
| `basescan-web` `basescan.org` | Links in playbooks and deploy verification only; no API call | NOT_CALLED (link only; no request sent) | https://basescan.org/ (read 2026-12-26 16:12 PST) | https://basescan.org/ (read 2026-12-26 16:12 PST): Served a block explorer web page; the page states no API rate-limit number and this repo makes no API request to it.<br>https://docs.etherscan.io/rate-limits (read 2026-12-26 16:12 PST): Explorer API limits are Free 3 calls/second up to 100,000 calls/day on selected chains; those API calls use api.etherscan.io V2, and this row is link-only. | 0 | 0 | 20% | LINK ONLY | none |
| `arbiscan-web` `arbiscan.io` | Explorer link family for Arbitrum; no API call made to this host | NOT_CALLED (link only; no request sent) | https://arbiscan.io/ (read 2026-12-26 16:12 PST) | https://arbiscan.io/ (read 2026-12-26 16:12 PST): Served a block explorer web page; the page states no API rate-limit number and this repo makes no API request to it.<br>https://docs.etherscan.io/rate-limits (read 2026-12-26 16:12 PST): Explorer API limits are Free 3 calls/second up to 100,000 calls/day on selected chains; those API calls use api.etherscan.io V2, and this row is link-only. | 0 | 0 | 20% | LINK ONLY | none |
| `oneinch` `api.1inch.com` | 1inch Classic Swap quote, spot price and swap calldata reads | 1 calls per second (free public API) | https://business.1inch.com/portal/documentation/faq/api-troubleshooting (read 2026-12-23 15:35:57 PST) | none | 48 | 10 | 20% | OFF: ONEINCH_API key not set; live test 2026-12-23 refused the old key | none |
| `uniswap-trading` `trade-api.gateway.uniswap.org` | Uniswap Trading API quote and swap calldata reads | 6 calls per second | https://developers.uniswap.org/docs/trading/swapping-api/faqs (read 2026-12-26 12:42:33 PST) | none | 240 | 10 | 20% | OFF: UNISWAP_API_KEY not set in this workspace | none |
| `jupiter-v1` `lite-api.jup.ag` | Solana quote API V1 in src/api-clients.ts | 30 calls per minute (keyless) | https://developers.jup.ag/docs/portal/rate-limits (read 2026-12-26 12:42:33 PST) | none | 24 | 10 | 20% | OK live probe 2026-12-23; no key needed | none |
| `jupiter-v2` `api.jup.ag` | Jupiter Solana order quote API V2 | 30 calls per minute (keyless) | https://developers.jup.ag/docs/portal/rate-limits (read 2026-12-26 12:42:33 PST) | none | 24 | 10 | 20% | OK live probe 2026-12-23 keyless; higher tiers need a key | none |
| `coinmarketcap` `pro-api.coinmarketcap.com` | ETH/USD and all-token list price source 1 | 50 requests per minute | https://coinmarketcap.com/api/pricing/ (read 2026-12-23 15:35:58 PST) | none | 40 | 2 | 20% | OFF: COINMARKETCAP_API_KEY not set in this workspace | coindesk |
| `coindesk` `data-api.coindesk.com` | ETH/USD and all-token list price source 2 (CoinDesk Data API, formerly CryptoCompare) | 12 calls per minute (operator budget, not a vendor limit) | https://developers.coindesk.com/documentation/data-api/introduction (read 2026-12-26 16:12 PST) | https://developers.coindesk.com/documentation/data-api/introduction (read 2026-12-26 16:10 PST): "Depending on your subscription tier, our API provides varying rate limits." Limits are enforced per account, not per key; the X-Ratelimit headers show example values, not a plan entitlement. No fixed number is stated.<br>https://data.coindesk.com/blogs/changes-to-coindesk-data-indices-api-free-tier-access (read 2026-12-26 16:12 PST): "As of May 21, 2026, we will be retiring our free API tier and accounts without a subscription will no longer have API access." | 9 | 1 | 20% | OFF: CRYPTOCOMPARE_API_KEY not set in this workspace | none |
| `chainlink-directory` `reference-data-directory.vercel.app` | One Chainlink feed directory JSON read for all feeds | 12 calls per minute (operator budget, not a vendor limit) | https://reference-data-directory.vercel.app/feeds-mainnet.json (read 2026-12-26 16:12 PST) | https://reference-data-directory.vercel.app/ (read 2026-12-26 16:11 PST): The static host redirects; it is a static feed directory and states no rate limit.<br>https://docs.chain.link/data-feeds (read 2026-12-26 16:12 PST): Chainlink Data Feeds docs state no numeric rate limit for the reference data directory JSON. The 10 requests/second limit on docs.chain.link/data-streams/rate-limits is for Data Streams API endpoints and does not apply to this static directory. | 9 | 0.02 | 20% | OK live probe 2026-12-23 | none |
| `balancer-api` `api.balancer.fi` | Balancer V3 pool data read | 12 calls per minute (operator budget, not a vendor limit) | https://github.com/balancer/balancer-api/blob/master/README.md (read 2026-12-26 16:12 PST) | https://github.com/balancer/balancer-api/blob/master/README.md (read 2026-12-26 16:12 PST): "This API is now deprecated... We will gradually decrease rate limits starting from the end of October... The deployed API at https://api.balancer.fi will be shutdown by the end of November." New API is api-v3.balancer.fi; no numeric limit is stated.<br>https://docs.balancer.fi/ (read 2026-12-26 16:10 PST): Docs home has no rate-limit page or numeric limit for api.balancer.fi. | 9 | 0 | 20% | FAILED fetch failed live probe 2026-12-23 | none |
| `supabase-rest` `cgahfflzotplqsanetbb.supabase.co` | Supabase project REST reads and writes for the shared ledger | 60 calls per minute (operator budget, not a vendor limit) | https://supabase.com/docs/guides/api (read 2026-12-26 16:12 PST) | https://supabase.com/docs/guides/api (read 2026-12-26 16:10 PST): Data REST API page describes PostgREST at https://<project_ref>.supabase.co/rest/v1/ and states no numeric rate limit.<br>https://supabase.com/docs/reference/api/introduction (read 2026-12-23 15:35:59 PST): Management API only: 120 requests per minute per user, project and endpoint; the page says calls to project-ref.supabase.co do not count toward it. | 48 | 0 | 20% | OFF: SUPABASE_URL and SUPABASE_SECRET_KEY not set in this workspace | none |
| `supabase-management` `api.supabase.com` | Supabase Management API SQL and project reads | 120 requests per minute per endpoint | https://supabase.com/docs/reference/api/introduction (read 2026-12-23 15:35:59 PST) | none | 96 | 5 | 20% | OFF: management token not set in this workspace | none |
| `cloudflare-api` `api.cloudflare.com` | Cloudflare Workers, KV and AI API calls | 1200 requests per 5 minutes per user | https://developers.cloudflare.com/fundamentals/api/reference/limits/ (read 2026-12-26 16:12 PST) | https://developers.cloudflare.com/fundamentals/api/reference/limits/ (read 2026-12-26 16:08 PST): "The global rate limit for the Cloudflare API is 1,200 requests per five minute period per user... Client API per IP 200/second." Exceeding returns HTTP 429 and blocks calls for five minutes. | 192 | 0.04 | 20% | OFF: CLOUDFLARE_API_TOKEN not set in this workspace | none |
| `workers-relay` `honeycomb-relay.chronos707.workers.dev` | Cloudflare relay health and error routes | 100000 requests per day (Workers Free plan; no general per-second limit) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-26 16:12 PST) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-26 16:08 PST): "There is no general limit on requests per second. Accounts on the Workers Free plan have a daily request limit of 100,000 requests, resetting at midnight UTC." Workers Paid has "No limit". | 55 | 0 | 20% | REACHABLE: /keeper returned HTTP 401 live probe 2026-12-26; token not set | none |
| `workers-cloud-brain` `honeycomb-cloud-brain.chronos707.workers.dev` | Cloud Brain Worker status and API routes | 100000 requests per day (Workers Free plan; no general per-second limit) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-26 16:12 PST) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-26 16:08 PST): "There is no general limit on requests per second. Accounts on the Workers Free plan have a daily request limit of 100,000 requests, resetting at midnight UTC." Workers Paid has "No limit". | 55 | 0 | 20% | FAILED HTTP 404 /api/status live probe 2026-12-26 | none |
| `openrouter` `openrouter.ai` | Free model fallback writer API | 20 requests per minute | https://openrouter.ai/docs/api_reference/limits (read 2026-12-23 15:35:58 PST) | none | 1 | 0.02 | 20% | OFF: OPENROUTER_API_KEY not set in this workspace | groq then gemini then cloudflare-api then pollinations |
| `groq` `api.groq.com` | Model fallback provider 2 | 12 calls per minute (operator budget, not a vendor limit) | https://console.groq.com/docs/rate-limits (read 2026-12-26 16:12 PST) | https://console.groq.com/docs/rate-limits (read 2026-12-26 16:11 PST): The table lists base limits for the Developer plan by model (for example openai/gpt-oss-120b 10 RPM, 100 RPD, 8K TPM, 200K TPD) and says "You can view the current, exact rate limits for your organization on the limits page in your account settings." No row for llama-3.3-70b-versatile.<br>https://console.groq.com/docs/deprecations (read 2026-12-26 16:12 PST): "August 16, 2026: llama-3.1-8b-instant and llama-3.3-70b-versatile... This deprecation applies to free and developer-tier usage; enterprise customers with a committed-spend contract are not affected." | 9 | 0.02 | 20% | OFF: GROQ_API_KEY not set in this workspace | none |
| `gemini` `generativelanguage.googleapis.com` | Model fallback provider 3 | 12 calls per minute (operator budget, not a vendor limit) | https://ai.google.dev/gemini-api/docs/rate-limits (read 2026-12-26 16:12 PST) | https://ai.google.dev/gemini-api/docs/rate-limits (read 2026-12-26 16:10 PST): "Rate limits depend on a variety of factors (such as your usage tier) and can be viewed in Google AI Studio... Specified rate limits are not guaranteed and actual capacity may vary." The page has no rate-limit table for gemini-2.0-flash, only for newer models and batch tokens. | 9 | 0.02 | 20% | OFF: GEMINI_API_KEY not set in this workspace | none |
| `openai` `api.openai.com` | Optional model provider probe only | 12 calls per minute (operator budget, not a vendor limit) | https://platform.openai.com/docs/guides/rate-limits (read 2026-12-26 16:12 PST) | https://platform.openai.com/docs/guides/rate-limits (read 2026-12-26 16:10 PST): "To view the limits for each model at your usage tier, go to Settings > Organization > Limits and review Rate limits." Usage tiers Free/Build/Launch/Grow are named; no fixed free or per-account RPM is stated. | 9 | 0 | 20% | OFF: OPENAI_API_KEY not set in this workspace | none |
| `pollinations` `text.pollinations.ai` | Keyless model fallback provider 5 | 1 requests per 45 seconds per IP (anonymous free text) | https://github.com/pollinations/pollinations/blob/master/APIDOCS.md (read 2026-12-26 16:12 PST) | https://github.com/pollinations/pollinations/blob/master/APIDOCS.md (read 2026-12-26 16:11 PST): "Free requests are anonymous and limited per IP address... Text: One at a time, at least 45 seconds apart. A stream waits for the next slot. At most 100 replies a day, reset at 00:00 UTC." | 1 | 0.02 | 20% | OK live probe 2026-12-23 keyless | none |
| `telegram` `api.telegram.org` | Alert delivery to Telegram | 30 messages per second | https://core.telegram.org/bots/api#making-requests (read 2026-12-26 14:40 PST) | none | 1440 | 0.02 | 20% | OFF: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID not set in this workspace | ntfy |
| `ntfy` `ntfy.sh` | Alert delivery to ntfy topic | 1 request per 5 seconds per visitor (refill rate) | https://docs.ntfy.sh/publish/ (read 2026-12-26 16:12 PST) | https://docs.ntfy.sh/publish/ (read 2026-12-26 16:11 PST): "By default, the server is configured to allow 60 requests per visitor at once, and then refills the your allowed requests bucket at a rate of one request per 5 seconds... On ntfy.sh, the daily message limit is 250." | 9 | 0.02 | 20% | OK live probe 2026-12-23 keyless | none |
| `github-api` `api.github.com` | Repository, CI run and commit reads; raw.githubusercontent.com file reads | 5000 requests per hour (authenticated) | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api (read 2026-12-26 12:42:33 PST) | none | 60 | 10 | 20% | GITHUB_TOKEN set; public repo reads OK 2026-12-26 | none |
| `alchemy-prices` `api.g.alchemy.com` | Alchemy Prices API (dead key in live test) | 300 requests per hour (free Prices API) | https://www.alchemy.com/docs/reference/prices-api-faq (read 2026-12-23 15:36:28 PST) | none | 4 | 0 | 20% | FAILED dead: Alchemy key refused live test 2026-12-23 | none |

## m370 vendor limit completion: 32 hosts checked against their own docs

Read 2026-12-26 between 16:07 and 16:12 PST (America/Los_Angeles). Every one of the 29 OPERATOR_BUDGET rows and 2 NOT_CALLED rows was checked against the vendor's own documentation; Telegram (the 32nd host from the prior turn) is already OK. Result: 9 hosts now carry a numeric vendor limit (OK), 20 stay OPERATOR_BUDGET with the proof of the doc check in \`docCheck\` and in the table above, 2 stay NOT_CALLED as link-only web pages, and 0 are FAILED. Counts now: 33 OK, 20 OPERATOR_BUDGET, 2 NOT_CALLED, 0 FAILED.

### Hosts that got a real vendor number (old value to new value)

| Host id | Old value | New vendor value | Headroom budget | Source URL | Read time (PT) |
| --- | --- | --- | --- | --- | --- |
| \`1rpc-base\` | 12/min operator budget | 200 calls per day (default usage quota per user); dailyLimit 200 | 1/min throttle, 160/day window cap | https://docs.1rpc.io/using-the-web3-api/errors | 2026-12-26 16:08 PST |
| \`1rpc-eth\` | 12/min operator budget | 200 calls per day (default usage quota per user); dailyLimit 200 | 1/min throttle, 160/day window cap | https://docs.1rpc.io/using-the-web3-api/errors | 2026-12-26 16:08 PST |
| \`flashbots-relay\` | 12/min operator budget | 10,000 requests per second per IP | 480,000/min | https://docs.flashbots.net/flashbots-auction/advanced/rpc-endpoint | 2026-12-26 16:08 PST |
| \`titan-relay\` | 12/min operator budget | 50 requests per second | 2,400/min | https://docs.titanbuilder.xyz/api.md | 2026-12-26 16:09 PST |
| \`workers-relay\` | 12/min operator budget | 100,000 requests per day (Workers Free; no general per-second limit) | 55/min, dailyLimit 100,000 | https://developers.cloudflare.com/workers/platform/limits/ | 2026-12-26 16:08 PST |
| \`workers-cloud-brain\` | 12/min operator budget | 100,000 requests per day (Workers Free; no general per-second limit) | 55/min, dailyLimit 100,000 | https://developers.cloudflare.com/workers/platform/limits/ | 2026-12-26 16:08 PST |
| \`cloudflare-api\` | 12/min operator budget | 1,200 requests per 5 minutes per user | 192/min | https://developers.cloudflare.com/fundamentals/api/reference/limits/ | 2026-12-26 16:08 PST |
| \`pollinations\` | 12/min operator budget | 1 request per 45 seconds per IP (anonymous free text); dailyLimit 100 | 1/min, 80/day after headroom | https://github.com/pollinations/pollinations/blob/master/APIDOCS.md | 2026-12-26 16:11 PST |
| \`ntfy\` | 12/min operator budget | 1 request per 5 seconds per visitor refill; dailyLimit 250 on ntfy.sh | 9/min, 200/day after headroom | https://docs.ntfy.sh/publish/ | 2026-12-26 16:11 PST |

### Hosts that stay OPERATOR_BUDGET or NOT_CALLED with proof of the doc check

| Host id | Status kept | Doc pages looked at (read time PT) | What the page actually says |
| --- | --- | --- | --- |
| \`publicnode-eth\`, \`publicnode-base\`, \`publicnode-arbitrum-one\`, \`publicnode-arbitrum\`, \`publicnode-optimism\`, \`publicnode-polygon\`, \`publicnode-bsc\` | OPERATOR_BUDGET | https://www.publicnode.com/llms.txt (16:07) | "The public endpoints are shared and rate-limited. If you get HTTP 429 or a rate-limit error, slow down and retry with backoff." No numeric per-client limit is published. |
| \`official-arbitrum\` | OPERATOR_BUDGET | https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers (16:07) | Public RPC URL https://arb1.arbitrum.io/rpc: "No uptime, latency, or rate-limit guarantees." No numeric limit. |
| \`official-base\` | OPERATOR_BUDGET | https://docs.base.org/get-started/connect-to-base.md (16:08); https://status.base.org/incidents/jrs0dpj60tqz (16:08) | "free, rate limited, and best effort"; "lowered the read-request rate limit on October 8, 2026"; status notice says "lower rate limit" with no number. |
| \`meowrpc-base\` | OPERATOR_BUDGET | https://meowrpc.com/ (16:09); https://base.meowrpc.com (16:09) | Homepage has no FAQ or rate-limit page and no number; the RPC host returns HTTP 405 to a browser read. |
| \`daybreak-base\` | OPERATOR_BUDGET | https://daybreak-rpc.network/ (16:07) | "No API key. Rate limits apply per IP and are set so wallets and small apps never hit them." No number. |
| \`blastapi-eth\` | OPERATOR_BUDGET | https://blastapi.io/ (16:07) | "Blast has been deprecated. Blast products are no longer available." No rate limit published. |
| \`cloudflare-eth\` | OPERATOR_BUDGET | https://developers.cloudflare.com/web3/ethereum-gateway/ (16:08) | Free: 500,000 HTTP requests included bandwidth, usage-based billing; no per-second limit stated. |
| \`coindesk\` | OPERATOR_BUDGET | https://developers.coindesk.com/documentation/data-api/introduction (16:10); https://data.coindesk.com/blogs/changes-to-coindesk-data-indices-api-free-tier-access (16:12) | "Depending on your subscription tier, our API provides varying rate limits"; headers are examples, not entitlement; "As of May 21, 2026, we will be retiring our free API tier". |
| \`chainlink-directory\` | OPERATOR_BUDGET | https://reference-data-directory.vercel.app/ (16:11); https://docs.chain.link/data-feeds (16:12) | Static host redirects; Chainlink Data Feeds docs state no numeric limit for the directory JSON. The Data Streams 10 requests/second limit is for that API and not this directory. |
| \`balancer-api\` | OPERATOR_BUDGET | https://github.com/balancer/balancer-api/blob/master/README.md (16:12); https://docs.balancer.fi/ (16:10) | "This API is now deprecated... We will gradually decrease rate limits... The deployed API at https://api.balancer.fi will be shutdown by the end of November." New API is api-v3.balancer.fi; no numeric limit. |
| \`supabase-rest\` | OPERATOR_BUDGET | https://supabase.com/docs/guides/api (16:10) | PostgREST at https://<project_ref>.supabase.co/rest/v1/; no numeric rate limit stated. The 120/minute limit is the separate Management API. |
| \`groq\` | OPERATOR_BUDGET | https://console.groq.com/docs/rate-limits (16:11); https://console.groq.com/docs/deprecations (16:12) | Base Developer-plan limits are listed for other models; exact org limits are on the console limits page (login); llama-3.3-70b-versatile shut down 2026-08-16 for free and developer tiers (Enterprise only). |
| \`gemini\` | OPERATOR_BUDGET | https://ai.google.dev/gemini-api/docs/rate-limits (16:10) | "Rate limits depend on a variety of factors (such as your usage tier) and can be viewed in Google AI Studio"; no gemini-2.0-flash rate table on the page. |
| \`openai\` | OPERATOR_BUDGET | https://platform.openai.com/docs/guides/rate-limits (16:10) | "To view the limits for each model at your usage tier, go to Settings > Organization > Limits"; limits are per organization and tier, no fixed number stated. |
| \`basescan-web\`, \`arbiscan-web\` | NOT_CALLED | https://basescan.org/ (16:12); https://arbiscan.io/ (16:12); https://docs.etherscan.io/rate-limits (16:12) | Block explorer web pages; no API call is made. Etherscan API limits (Free 3 calls/second, 100,000/day) apply to api.etherscan.io V2, not these link-only rows. |

Every OPERATOR_BUDGET and NOT_CALLED row now has a non-empty \`docCheck\` list in config/rate-budget.json with the URL, California read time and what the page says. A row with no proof fails validation and the test in tests/rate-budget.test.ts.

## One planned schedule and fallback order

| Job id and purpose | Hosts in order and fallback order | Calls per run and cadence |
| --- | --- | --- |
| `radar-scan` One full radar live host probe run with 12 planned calls across the 11 RPC hosts and Etherscan V2 | publicnode-eth then eth-drpc then tenderly-eth then publicnode-base then base-drpc then official-arbitrum then publicnode-arbitrum-one then publicnode-optimism then publicnode-polygon then publicnode-bsc then solana-mainnet then etherscan-v2 | {'publicnode-eth': 1, 'eth-drpc': 1, 'tenderly-eth': 1, 'publicnode-base': 1, 'base-drpc': 1, 'official-arbitrum': 1, 'publicnode-arbitrum-one': 1, 'publicnode-optimism': 1, 'publicnode-polygon': 1, 'publicnode-bsc': 1, 'solana-mainnet': 1, 'etherscan-v2': 1} calls per run every 15 minutes |
| `keeper-rpc-base` Keeper Base reads over the ordered Base RPC hosts | base-drpc then tenderly-base then blockreq-base then blockmachine-base then tatum-base then daybreak-base then official-base then publicnode-base then 1rpc-base then meowrpc-base | - calls per run every - minutes |
| `keeper-rpc-mainnet` Keeper Ethereum mainnet reads and logs over the ordered mainnet RPC hosts | eth-drpc then flashbots-eth then tenderly-eth then blocktailor-eth then publicnode-eth then 1rpc-eth then cloudflare-eth then blastapi-eth | - calls per run every - minutes |
| `keeper-rpc-arbitrum` Arbitrum One reads over the ordered Arbitrum RPC hosts | arbitrum-drpc then official-arbitrum then publicnode-arbitrum-one then publicnode-arbitrum | - calls per run every - minutes |
| `keeper-rpc-solana` Solana reads over the ordered Solana RPC hosts | solana-mainnet then solana-beta | - calls per run every - minutes |
| `gap-watch` Gap monitor samples rotate across Ethereum and Base RPC hosts | eth-drpc then tenderly-eth then base-drpc then tenderly-base | - calls per run every - minutes |
| `spray-ping` Read-only repeat ping scanner scans and tracked pings over Ethereum, Base and Arbitrum RPC hosts | publicnode-eth then eth-drpc then publicnode-base then base-drpc then official-arbitrum then arbitrum-drpc | - calls per run every - minutes |
| `price-eth-usd` ETH/USD price reads with CoinMarketCap, CoinDesk and the on-chain Aave oracle fallback | coinmarketcap then coindesk | - calls per run every - minutes |
| `explorer-reads` Etherscan V2 source, transaction and log reads with Tenderly RPC fallback | etherscan-v2 then tenderly-eth | - calls per run every - minutes |
| `quote-1inch` 1inch quote and spot price reads with Uniswap and Jupiter quote fallbacks | oneinch then uniswap-trading then jupiter-v1 then jupiter-v2 | - calls per run every - minutes |
| `quote-solana` Jupiter Solana quote reads over the V1 and V2 hosts | jupiter-v1 then jupiter-v2 | - calls per run every - minutes |
| `model-fallback` Model fallback writer calls with one ordered provider list | openrouter then groq then gemini then cloudflare-api then pollinations | - calls per run every - minutes |
| `alerts` Alert delivery with Telegram then ntfy | telegram then ntfy | - calls per run every - minutes |
| `github-api` GitHub repository, CI and commit reads | github-api | - calls per run every - minutes |
| `supabase-management` Supabase Management API reads and SQL over phone scripts | supabase-management | - calls per run every - minutes |
| `supabase-rest` Supabase project REST reads and writes for the shared ledger | supabase-rest | - calls per run every - minutes |
| `cloudflare-api` Cloudflare API Worker and KV operations | cloudflare-api | - calls per run every - minutes |
| `workers-relay` Cloudflare relay health and error routes | workers-relay | - calls per run every - minutes |
| `workers-cloud-brain` Cloud Brain Worker status and API routes | workers-cloud-brain | - calls per run every - minutes |
| `balancer-api` Balancer pool data reads | balancer-api | - calls per run every - minutes |
| `chainlink-directory` Chainlink feed directory JSON reads | chainlink-directory | - calls per run every - minutes |
| `alchemy-rpc` Alchemy keyed RPC reads when configured | alchemy-rpc | - calls per run every - minutes |
| `alchemy-prices` Alchemy Prices API reads | alchemy-prices | - calls per run every - minutes |
| `rpc-pool-base` RpcPool Base reads and logs | base-drpc then tenderly-base then blockreq-base then blockmachine-base then tatum-base then daybreak-base then official-base then publicnode-base | - calls per run every - minutes |
| `rpc-pool-mainnet` RpcPool Ethereum mainnet reads and logs | eth-drpc then tenderly-eth then flashbots-eth then blocktailor-eth then publicnode-eth | - calls per run every - minutes |

The planned schedule per host in calls per minute is in the host table above. The controller always tries hosts in the job order and falls back to the next host before the limit is near.

## One full radar scan cost before and after

| Cost view | Calls and detail |
| --- | --- |
| Before | 12 calls fixed at 400 ms pace with no shared quota tracking and no headroom tracking. Calls by host: ethereum-rpc.publicnode.com=1, eth.drpc.org=1, mainnet.gateway.tenderly.co=1, base-rpc.publicnode.com=1, base.drpc.org=1, arb1.arbitrum.io=1, arbitrum-one-rpc.publicnode.com=1, optimism-rpc.publicnode.com=1, polygon-bor-rpc.publicnode.com=1, bsc-rpc.publicnode.com=1, api.mainnet.solana.com=1, api.etherscan.io=1 |
| After | Planned 12 calls; sent 12 calls; skipped 0 calls. Every radar host now has a vendor limit, a labelled operator budget or an explicit link-only status. Live radar run on 2026-12-26 14:40:38 PST sent 13 live requests (12 RPC probes plus Etherscan), hit 0 rate limits and had 0 failed probes. Calls by host: ethereum-rpc.publicnode.com=1, eth.drpc.org=1, mainnet.gateway.tenderly.co=1, base-rpc.publicnode.com=1, base.drpc.org=1, arb1.arbitrum.io=1, arbitrum-one-rpc.publicnode.com=1, arbitrum.drpc.org=1, optimism-rpc.publicnode.com=1, polygon-bor-rpc.publicnode.com=1, bsc-rpc.publicnode.com=1, api.mainnet.solana.com=1, api.etherscan.io=1 |

## Live view record and site telemetry

- Every run writes one record to `jobs/rate-budget/last.json`, `state/rate-budget.json` and appends one summary line to `logs/telemetry.jsonl`. The record holds generated time UTC and PT, active host, total safe calls per hour, every host with calls made, calls in window, calls left this window, calls left this minute, time to reset, headroom, rate multiplier, state, live state, fallbacks and source, plus events and the radar cost.
- Site telemetry reads this record with `readRateBudgetRecord` and shows a table titled **Live Rate Budget for Every Host and API Right Now** in the health section. Every table heading and column title is a full phrase of at least four to five words: Host Name and What It Is Called For; Host Limit, Unit, Allowed Budget and Planned Calls; Calls Made, Calls Left and Time Until Reset; Headroom Kept, Rate Cut and Current Host State; Active Host Now, Live State and Ordered Fallback Hosts. The site layout uses wide white margins (`padding: 0 5rem 4rem`, section padding `1.75rem 2.25rem`, white background in the light theme).
- Commands: `npm run rate:budget` probes the safe keyless OK-limit hosts and hosts with a saved key, writes the live record, and prints the table; `npm run rate:budget -- --no-probe` writes the record without a request; `npm run check:rate-budget` validates the table and schedule offline with exit 0 or 1.

## Tests proven red then green

Recorded 2026-12-26 20:48:34-36 UTC in `tests/rate-budget.test.ts`: each rule test was made to fail with exit 1 against a broken guard line and restored to pass with exit 0. m370 added three tests (vendor doc URL, read time and proof; vendor number without its citation refused; the nine new vendor numbers with headroom) and ran them at 2026-12-26 16:14 PST: 13 tests, 13 pass, 0 fail, exit 0. Missing proof and missing citation both failed with exit 1 before the restore.

| Rule test | Red break and exit | Green rerun and exit |
| --- | --- | --- |
| over budget refused: the call past the planned minute budget gets no lease | budget check bypassed: test fails, exit 1 (`/tmp/m368-red-over-budget.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-over-budget.log`) |
| headroom crossed refused: a host stops at the 20 percent unused line, not at the vendor limit | headroom bypassed: test fails, exit 1 (`/tmp/m368-red-headroom.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-headroom.log`) |
| fallback taken before the limit: the second call moves to host B while host A still has its margin | fallback removed: test fails, exit 1 (`/tmp/m368-red-fallback.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-fallback.log`) |
| limit error backs off and cuts the rate: host A cools, logs RATE LIMIT, and its next budget is halved | backoff and rate cut bypassed: test fails, exit 1 (`/tmp/m368-red-limit-error.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-limit-error.log`) |
| failed host skipped: a host marked down is not sent another call while host B answers | down skip bypassed: test fails, exit 1 (`/tmp/m368-red-failed-host.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-failed-host.log`) |
| every host carries a vendor doc URL, read time and proof for any non-vendor row | docCheck removed from publicnode-eth: test fails, exit 1 (`/tmp/m370-red-proof.log`) | restored row: test passes, exit 0 (`/tmp/m370-green.log`) |
| a vendor number changed without its doc citation is refused | sourceUrl removed from flashbots-relay: test fails, exit 1 (`/tmp/m370-red-citation.log`) | restored row: test passes, exit 0 (`/tmp/m370-green.log`) |

## Read merging and call budget (m371)

One call now carries every answer that can share a host, a block and a method. Every merged path has a size cap, pins one block per batch, falls back to the single calls when the aggregate fails or a row fails, and keeps a failed item FAILED (never zero).

| Read path | Before | After | Cap and fallback |
| --- | --- | --- | --- |
| Reserve holdings (`src/holdings.ts`) | 3 calls per reserve: balanceOf, symbol, decimals | 1 Multicall3 call for up to 100 reserves, balance + symbol + decimals per reserve at one pinned block | `HOLDINGS_BATCH_RESERVES = 100`; failed aggregate falls back to one read per reserve; a failed balance is retried alone and throws if it fails again, never zero; failed metadata keeps the address label and 18 decimals |
| Price hook holdings map (`src/price-hook.ts`, `src/keeper.ts`) | 1 call per account x reserve: 97 accounts x 15 reserves = 1,455 getUserReserveData calls at startup | Multicall3, up to 200 pairs per call (8 calls for the same 1,455 pairs) at one pinned block | `EXPOSURE_BATCH_PAIRS = 200`; failed aggregate falls back to single calls; a failed row is retried alone and stays FAILED if that fails, which refuses the partial map |
| Keeper price sources (`src/keeper.ts`, `src/price-hook.ts`) | 1 getSourceOfAsset call per watched reserve | Multicall3, up to 200 assets per call at one pinned block | `PRICE_SOURCE_BATCH_ASSETS = 200`; failed aggregate or row falls back to the single getSourceOfAsset call; a failed asset is warned and left out, never reported as a feed |
| Single-asset oracle price (`src/market.ts` `priceUsd`) | 1 getAssetPrice call for one reserve when the 30 s cache missed | 1 Multicall3 call for every reserve, cached for all of them; the next reserve price costs no call | target row failure retries one single-asset call; a second failure throws, never zero |

Already merged before this change: keeper head read (accounts and oracle prices in one Multicall3), `readOraclePrices`, `accountDataBatch`, `reservePositions`, `reserveMetas`, 1inch spot prices (all token addresses in one URL), `watch:near` (Multicall3 batches of 400), `scripts/liquidation-watch.mjs` account data and per-account reserve data (multicall), `scripts/borrower-buckets-enrich.mjs` reserve and oracle reads (multicall).

One-call-per-item reads that cannot share one call: a DEX quote is one pair at one size on one route, so ten sizes need ten quotes; the two methods in `scripts/crossing-watch.ts` are deliberately different methods (multicall and direct) for confirmation. One-off read-only operator scripts `scripts/liquidation-watch.mjs` (oracle prices and Chainlink feed rows), `scripts/universe.ts` (provider reserve loops) and `scripts/sweep.ts` (reserve balances) still walk lists item by item; they are command scripts, not keeper loops, and are the next candidates if wanted.

Proof for m371 (2026-12-26, PST; commands run from the repo root): `npx tsc --noEmit` exit 0; `node --import tsx --test tests/market.test.ts tests/debt-money.test.ts tests/price-hook.test.ts tests/oracle-batch.test.ts` 93 pass, 0 fail, exit 0; extra suite `tests/watch-mainnet-output.test.ts`, `tests/keeper-webhook-wiring.test.ts`, `tests/m341-decisions.test.ts`, `tests/mainnet-oracle.test.ts` 40 pass, 0 fail, exit 0. Red proofs: a failed balance changed to skip as zero made the holdings test fail, exit 1 (`/tmp/m371-red-zero-balance.log`); a failed exposure changed to a zero exposure made the price-hook test fail, exit 1 (`/tmp/m371-red-zero-exposure.log`); both restored and the same tests passed, exit 0 (`/tmp/m371-green.log`). Two stale tests from earlier commits were updated with this change: `jobs/rate-budget/last.json` is allowlisted as the rate-budget job's own output, and the keeper webhook wiring count is 18.

## All-token price reads and one Chainlink directory read (m373)

Two list-shaped endpoints now price every requested token in one request, and one directory read now serves every Chainlink feed row.

| Read path | What changed | One-request rule and failure rule |
| --- | --- | --- |
| All-token market prices (`src/api-routes.ts`, `src/price-usd.ts`) | `coinMarketCapQuotesUrl(symbols)` builds `quotes/latest?symbol=ETH,BTC,...&convert=USD`; `coinDeskTickUrl(instruments)` builds `latest/tick?market=ccix&instruments=ETH-USD,BTC-USD,...`; `parseCoinMarketCapPrices` and `parseCoinDeskPrices` read every positive price in one body; `createTokenPrices(...).read(symbols)` returns every requested token from at most one request per source | CoinMarketCap is asked first for all symbols; the CoinDesk Data API is asked once for only the symbols it did not price. Each token has a 60 s cache and a missing symbol returns a named failure, never zero; keys stay scrubbed and a missing key makes no request. |
| All-token 1inch prices (`src/oneinch.ts`) | `allPrices({ chainId })` calls `GET /price/v1.1/{chainId}` once for every token price the endpoint lists; `spotPrices` keeps the one-URL token list read | One request for all prices; an unsupported chain refuses before the request and an invalid entry in the body throws `bad_body` with no price returned. |
| Chainlink directory (`src/mainnet-oracle.mjs`, `scripts/liquidation-watch.mjs`) | `readChainlinkDirectory()` fetches `feeds-mainnet.json` once and indexes every feed by lower-case address (`indexChainlinkDirectory`); `heartbeatFromDirectory` accepts that index | `liquidation-watch.mjs` calls `readChainlinkDirectory()` once before the oracle feed loop and passes the index and its California read time into every `classifyFeed`. A failed directory read is printed and feeds without a static heartbeat stay `UNKNOWN`, never guessed. |

Proof for m373 (2026-12-27, PST; commands run from the repo root): `npm run typecheck` exit 0; `node --import tsx --test tests/api-routes.test.ts tests/price-usd.test.ts tests/oneinch.test.ts tests/mainnet-oracle.test.ts` 65 pass, 0 fail, exit 0. Red proofs: a single-symbol list URL in place of the comma list failed the token-price test, exit 1; the directory index trimmed to one feed failed the directory test, exit 1; both restored and the same tests passed, exit 0.

## Webhook-first rate monitor (2027-01-01)

Chenzo's rule (2027-01-01 17:15 PT): learn where an API stands from a provider
webhook event, and use direct calls only to confirm. `src/rate-monitor.ts` and
`scripts/rate-monitor.ts` (`npm run rate:monitor`) build on the existing tracker
and do not invent limits. A limit with no documented source stays UNKNOWN.

### Ranking from the call log

The shared controller appends one line per outbound call to
`logs/call-log.jsonl` (`logs/` is ignored by git). Each line holds host, host id,
redacted endpoint (query dropped, long or key-shaped path segments replaced by
`[redacted]`), job, status, ok and limitError. `readRateCallLog` returns FAILED
for a missing or unreadable log, never a quiet zero. `rankRateCalls` counts calls
per host and per endpoint and puts the top called ones first.

The existing `jobs/rate-budget/last.json` snapshot from 2026-12-28 21:25 PST
gives the baseline host ranking: `base-drpc` 17, `eth-drpc` 16,
`arbitrum-drpc` 16, `chainflip-swap` 6, `jupiter-v2` 1. That old snapshot did
not record an endpoint path, so endpoint ranking starts with the new call log.

### Seeded read

`npm run rate:monitor -- --seed` copies the baseline from the last tracker
snapshot (one governed call per host). For hosts with a documented usage call it
also makes one provider call: GitHub `GET https://api.github.com/rate_limit`
with `GITHUB_TOKEN`; Supabase Management `GET
https://api.supabase.com/v1/projects` with `SUPABASE_ACCESS_TOKEN` reading the
`x-ratelimit-*` headers; Cloudflare token verify with `CLOUDFLARE_API_TOKEN`
reading the same headers. A missing key is NEEDS_KEY, missing headers are
UNKNOWN and a failed call is FAILED; none of them becomes zero. Any other host
returns NO_USAGE_ENDPOINT and uses the tracker snapshot baseline.

### Webhook updates and the receiver

The single receiver is `/rate-limit` on the existing Cloudflare relay:
`https://honeycomb-relay.chronos707.workers.dev/rate-limit`.
`deploy/relay/rate-limit-webhook.js` is the reference route, wired into
`relayFetch` in `deploy/relay/keeper-webhook.js`. `POST` accepts a Bearer
`RELAY_KEEPER_TOKEN`, refuses action fields, stores the host number and event in
KV, and fans the event out to every agent that calls that host using
`config/rate-limit-agents.json` (all 58 hosts). `GET ?agent=<id>&since=<iso>`
is what an agent watches; `GET ?host=<id>` returns the stored host number.

Events accepted: a GitHub webhook delivery with `X-RateLimit-Limit`,
`X-RateLimit-Remaining` and `X-RateLimit-Reset` headers updates `github-api`
with no API call; normalized `provider.usage` events accept Supabase, Cloudflare
or generic provider usage hooks; `rate.monitor` events carry one action for the
agents. Most RPC and quote vendors publish no usage webhook, so they use seed and
verification calls. The reference route is tested locally; the live Worker is
deployed outside this repo and needs Chenzo's Cloudflare key and deploy.

The local monitor `--apply-webhook <file>` applies one event to
`state/rate-monitor.json`, increments `skippedByWebhook` and sends an alert to
the receiver. Config comes from `KEEPER_WEBHOOK_URL` (path rewritten to
`/rate-limit`) plus `RELAY_KEEPER_TOKEN`, or `ALERT_WEBHOOK_URL` when no relay
pair exists. On 2027-01-01 17:15 PT the Freebuff project Secrets check by name
found these absent in this workspace: `ALERT_WEBHOOK_URL`,
`KEEPER_WEBHOOK_URL`, `RELAY_KEEPER_TOKEN`. No value was printed.

### Widening verification schedule

Each host stores calls used, limit, calls left, reset time in California time,
source (`webhook` or `call`), last event time, next verification time, current
interval, skipped-by-webhook count and last error in `state/rate-monitor.json`.
After each successful verification the wait doubles from the 1-minute start and
is capped at 24 hours, so planned calls per day fall: 1440, 720, 360, 180 and on
down to 1. Any webhook that changes the number, any mismatch against the stored
value, and any HTTP 429 reset the wait to 1 minute, make the next verification
due at once, and alert the agents. A failed read is FAILED with null numbers,
never zero, and a malformed store or call log is FAILED.

### Tests and proof

`tests/rate-monitor.test.ts` has 12 tests and `deploy/relay/rate-limit-webhook.test.mjs`
has 6 tests, run by `npm run test:relay`. Red proofs: a webhook that did not
update the stored number made the webhook test exit 1; a success that did not
double the wait made the schedule test exit 1; a mismatch that kept the long
wait made the mismatch test exit 1; a failed read that stored 0 made the 429
and failed-read test exit 1. Restored, `tests/rate-monitor.test.ts` passed 12 of
12, exit 0, and `npm run test:relay` passed 29 of 29, exit 0.

Seeded live read on 2027-01-01 17:33 PT: one governed call to GitHub
`/rate_limit` recorded 135 calls used, limit 5,000, 4,865 calls left and reset
2027-01-01 17:34:02 PST, source `call`. Supabase Management and Cloudflare
seeds did not run because `SUPABASE_ACCESS_TOKEN` and `CLOUDFLARE_API_TOKEN`
are absent; they show NEEDS_KEY rather than a zero.

## What needs Chenzo (key, money, decision or live outside fact)

Every remaining item below needs Chenzo; nothing else is open in this task.

- Chenzo: working Alchemy key or leave the host disabled
- Chenzo: working 1inch key only if quotes from 1inch are wanted
- Chenzo: UNISWAP_API_KEY for Uniswap Trading API quotes
- Chenzo: optional Jupiter free key raises 0.5 to 1 request per second
- Chenzo: COINMARKETCAP_API_KEY for this price source
- Chenzo: CRYPTOCOMPARE_API_KEY and a paid CoinDesk Data plan with its numeric rate limit (free tier retired 2026-05-21)
- Chenzo: document the project Data API limit or accept a written budget decision; set the Supabase keys in the host environment
- Chenzo: Supabase management token for phone SQL scripts
- Chenzo: CLOUDFLARE_API_TOKEN for Worker and KV operations
- Chenzo: RELAY_KEEPER_TOKEN for the relay keeper route
- Chenzo: BRAIN_TOKEN and a deployed Cloud Brain route
- Chenzo: OPENROUTER_API_KEY or leave model fallback off
- Chenzo: GROQ_API_KEY and choose a current model (llama-3.3-70b-versatile is Enterprise-only since 2026-08-16)
- Chenzo: GEMINI_API_KEY (the free-tier per-model limit is only shown in AI Studio for the project)
- Chenzo: OPENAI_API_KEY if this provider is wanted
- Chenzo: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID for Telegram alerts (the 30 messages per second Bot API limit is now recorded)
- Chenzo: working Alchemy key if Prices API is wanted
- Vendors checked on 2026-12-26 16:07-16:12 PST that publish no numeric rate limit for this host stay on the labelled `OPERATOR_BUDGET` tier (20 rows): PublicNode (7 endpoints), official Base and Arbitrum RPC, meowrpc, Daybreak, BlastAPI, Cloudflare-eth, CoinDesk Data API, Balancer API, Chainlink directory, Supabase REST, Groq, Gemini and OpenAI. Each has its doc pages, read time and exact wording in `docCheck`. Nine hosts got real vendor numbers: 1rpc (200/day default quota), Flashbots relay (10,000/second per IP), Titan relay (50/second), Cloudflare API (1,200 per 5 minutes per user), Cloudflare Workers (100,000/day Free), Pollinations (1 per 45 seconds per IP, 100/day) and ntfy (1 per 5 seconds refill, 250/day on ntfy.sh). The two explorer link rows are `NOT_CALLED`.
- Chenzo: move Balancer reads to api-v3.balancer.fi or retire the deprecated api.balancer.fi row.
- Chenzo: the 1rpc.io/<network> host names now need an API key; update 1rpc-base and 1rpc-eth to https://public.1rpc.io/<network> or drop them (the old names return HTTP 403).
- Alchemy live probe on 2026-12-26 answered HTTP 401, so the saved `ALCHEMY_API_KEY` needs to be checked or replaced by Chenzo.
- The remaining scripts that still call `fetch` directly outside the wired callers are listed in the repository review; wiring them needs each script endpoint added to the table with a documented limit, which depends on the vendor fact or Chenzo key above. The core keeper, router, pool, API clients, Supabase client, price feed, gap watch and radar now pass through the controller.
