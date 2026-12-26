# Shared rate budget for every host and API

Read time: 2026-12-26 PT. Task m368. One controller, one table and one planned schedule for every API, RPC host, explorer, price feed, quote API, lender read, storage endpoint and alert channel the keeper calls.

## What the controller does

- `config/rate-budget.json` is the single host table: one row per host with name, what it is called for, limit and unit, vendor source URL and read time, allowed budget per minute, headroom percent, live state today and ordered fallback hosts. A host with no documented numeric limit is `FAILED`, has `limit: null`, `budgetPerMinute: 0` and is refused before send. Nothing is guessed.
- `src/rate-budget.ts` is the one shared controller every caller asks before it sends. It checks the documented limit, the allowed window calls with headroom, the minute budget, the daily cap and compute-unit quota before sending, spreads load across the job host list, moves to the next host before a limit is reached, and refuses when waiting is cheaper is not possible. It never prints a URL or key.
- `RateBudgetController.acquire` and `tryLease` reserve a call before it is sent; `recordSuccess`, `recordOutcome`, `recordLimitError` and `recordDown` record what happened. A 429 or limit error logs `RATE LIMIT`, halves the host rate multiplier down to 0.125, backs off (default 300 seconds) and moves to the next host. A down host is marked FAILED and skipped until the backoff ends.
- Callers wired through the controller: `RpcHostRouter` in `src/chain.ts` (keeper, scanners, repair reads), `src/rpc-pool.ts` default fetch, `src/api-clients.ts` (Etherscan V2, Jupiter, 1inch), `src/oneinch.ts` default fetch, `src/price-usd.ts` default fetch, `src/supabase.ts` default fetch, `scripts/gap-watch.ts` viem fetch, `scripts/opportunity-radar.ts` live probes, and `scripts/rate-budget.ts` CLI. Injected test fetches still bypass the budget so offline tests stay deterministic.

## The mathematics in one place

- Allowed calls in the limit window: `floor(limit * (1 - headroomPct / 100))` for a call limit, or compute units for a compute-unit limit.
- Allowed calls per minute: `floor(limit * 60 * (1 - headroomPct / 100) / windowSeconds)`; for a compute-unit limit this is divided by `callCost`.
- Bucket tokens: capacity `burst` or `budgetPerMinute` (after `margin`); refill `budgetPerMinute / 60 * rateMultiplier` per second.
- Planned calls per minute come from summing every job: `callsPerRun * 60 / cadenceMinutes` per host, and the planned schedule must stay at or below every host budget. `validateRateBudgetConfig` fails the config otherwise.
- Calls left this window and this minute are tracked per host; time until reset is the seconds to the end of the current limit window and minute. Cost per call is `callCost` in `costUnit`; a full radar scan cost before and after is in the table below.
- Total safe calls per hour across all OK-limit hosts: **141,782 calls/hour**.

## Host table in full

| Host id and host name | What it is called for | Limit and unit | Limit source URL and read time | Allowed budget per minute | Planned calls per minute | Headroom kept | Live state today | Fallback hosts in order |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `base-drpc` `base.drpc.org` | Base contract reads, quotes and fallback RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | 92 | 52.07 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | tenderly-base then blockreq-base then blockmachine-base |
| `eth-drpc` `eth.drpc.org` | Ethereum contract reads, logs and fallback RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | 92 | 52.07 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | tenderly-eth then flashbots-eth then blocktailor-eth |
| `arbitrum-drpc` `arbitrum.drpc.org` | Arbitrum One read RPC | 25 calls per second | https://drpc.org/docs/howitworks/ratelimiting (read 2026-12-23 15:35:58 PST) | 92 | 10.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | tenderly-eth |
| `tenderly-eth` `mainnet.gateway.tenderly.co` | Ethereum log and health fallback RPC | 5 calls per second (eth_call) | https://docs.tenderly.co/node-rpc/overview (read 2026-12-20) | 240 | 20.07 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | flashbots-eth then blocktailor-eth |
| `tenderly-base` `gateway.tenderly.co` | Base read and fallback RPC | 5 calls per second (eth_call) | https://docs.tenderly.co/node-rpc/overview (read 2026-12-20) | 240 | 15.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | blockreq-base then blockmachine-base |
| `flashbots-eth` `rpc.flashbots.net` | Ethereum read RPC and mainnet write path (read host) | 200 eth_call calls per 5 minutes | https://docs.flashbots.net/flashbots-protect/ratelimiting (read 2026-12-20) | 32 | 5.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | tenderly-eth then blocktailor-eth |
| `blocktailor-eth` `eth.blocktailor.com` | Ethereum archive read fallback RPC | 60 calls per minute | https://www.blocktailor.com/terms (read 2026-12-20) | 48 | 5.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | none |
| `tatum-base` `base-mainnet.gateway.tatum.io` | Base read-only fallback RPC | 5 calls per minute | https://docs.tatum.io/docs/error-429 (read 2026-12-20) | 4 | 2.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | blockmachine-base |
| `blockmachine-base` `rpc-base.blockmachine.io` | Base read-only fallback RPC | 60 request units per minute | https://blockmachine.io/base-rpc (read 2026-12-20) | 48 | 5.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | tatum-base |
| `blockreq-base` `base-rpc.blockreq.com` | Base read-only fallback RPC | 10 calls per second | https://blockreq.com/docs/pricing/plans (read 2026-12-20) | 480 | 10.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | blockmachine-base then tatum-base |
| `publicnode-eth` `ethereum-rpc.publicnode.com` | Ethereum reads, logs and fallback RPC | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-base` `base-rpc.publicnode.com` | Base reads, logs and fallback RPC | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-arbitrum-one` `arbitrum-one-rpc.publicnode.com` | Arbitrum One fallback RPC | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-arbitrum` `arbitrum-rpc.publicnode.com` | Arbitrum One fallback RPC | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-optimism` `optimism-rpc.publicnode.com` | Optimism probe only | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-polygon` `polygon-bor-rpc.publicnode.com` | Polygon probe only | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `publicnode-bsc` `bsc-rpc.publicnode.com` | BNB Chain probe only | FAILED (limit not documented; not documented) | https://www.publicnode.com/llms.txt (read 2026-12-26 12:42:33 PST) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; limit FAILED because vendor publishes no number | none |
| `solana-mainnet` `api.mainnet.solana.com` | Solana RPC probe and account reads | 40 calls per 10 seconds to one method | https://solana.com/rpc (read 2026-12-26 12:42:33 PST) | 192 | 10.07 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | solana-beta |
| `solana-beta` `api.mainnet-beta.solana.com` | Older Solana RPC host name for the same cluster | 40 calls per 10 seconds to one method | https://solana.com/rpc (read 2026-12-26 12:42:33 PST) | 192 | 5.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | solana-mainnet |
| `official-arbitrum` `arb1.arbitrum.io` | Arbitrum One official public RPC | FAILED (limit not documented; not documented) | https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers (read 2026-12-23) | 0 | 0.07 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 | none |
| `official-base` `mainnet.base.org` | Base official read-only RPC | FAILED (limit not documented; not documented) | https://docs.base.org/chain/run-a-base-node (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; returned HTTP 429 on 2026-12-23 in a separate read | none |
| `1rpc-base` `1rpc.io/base` | Base read-only fallback RPC | FAILED (limit not documented; not documented) | https://1rpc.io/base (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded FAILED HTTP 403 live probe 2026-12-23 | none |
| `1rpc-eth` `1rpc.io/eth` | Ethereum read-only fallback RPC | FAILED (limit not documented; not documented) | https://1rpc.io/eth (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded FAILED HTTP 403 live probe 2026-12-23 | none |
| `meowrpc-base` `base.meowrpc.com` | Base read-only fallback RPC | FAILED (limit not documented; not documented) | https://base.meowrpc.com (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded LIMIT ERROR HTTP 429 live probe 2026-12-23 | none |
| `daybreak-base` `base.daybreak-rpc.network` | Base free MEV-rebate fallback RPC | FAILED (limit not documented; not documented) | https://daybreak-rpc.network/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 | none |
| `blastapi-eth` `eth-mainnet.public.blastapi.io` | Ethereum borrower bucket script RPC | FAILED (limit not documented; not documented) | https://blastapi.io/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 | none |
| `cloudflare-eth` `cloudflare-eth.com` | Ethereum fallback RPC in borrower reads | FAILED (limit not documented; not documented) | https://developers.cloudflare.com/web3/ethereum-gateway/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 | none |
| `flashbots-relay` `relay.flashbots.net` | Mainnet bundle submission relay (write path) | FAILED (limit not documented; not documented) | https://docs.flashbots.net/flashbots-auction/advanced/rpc-endpoint (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; write path, no send | none |
| `titan-relay` `rpc.titanbuilder.xyz` | Mainnet bundle submission relay (write path) | FAILED (limit not documented; not documented) | https://www.titanbuilder.xyz/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23; write path, no send | none |
| `alchemy-rpc` `eth-mainnet.g.alchemy.com` | Ethereum and Arbitrum keyed RPC when RPC_URL or BASE_RPC_URL uses Alchemy | 300 compute units per second | https://www.alchemy.com/docs/reference/throughput (read 2026-12-23 15:35:58 PST) | 20 | 10.0 | 20% | FAILED live probe: HTTP 401 at 12/26/26, 12:55:12 PM | none |
| `etherscan-v2` `api.etherscan.io` | Etherscan V2 source, transaction and log reads for Ethereum mainnet; also the Basescan and Arbiscan API family | 3 calls per second | https://docs.etherscan.io/rate-limits (read 2026-12-23 15:35:58 PST) | 55 | 30.07 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | none |
| `basescan-web` `basescan.org` | Links in playbooks and deploy verification only; no API call | FAILED (limit not documented; not documented) | https://basescan.org/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded LINK ONLY | none |
| `arbiscan-web` `arbiscan.io` | Explorer link family for Arbitrum; no API call made to this host | FAILED (limit not documented; not documented) | https://arbiscan.io/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded LINK ONLY | none |
| `oneinch` `api.1inch.com` | 1inch Classic Swap quote, spot price and swap calldata reads | 1 calls per second (free public API) | https://business.1inch.com/portal/documentation/faq/api-troubleshooting (read 2026-12-23 15:35:57 PST) | 48 | 10.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OFF: ONEINCH_API key not set; live test 2026-12-23 refused the old key | none |
| `uniswap-trading` `trade-api.gateway.uniswap.org` | Uniswap Trading API quote and swap calldata reads | 6 calls per second | https://developers.uniswap.org/docs/trading/swapping-api/faqs (read 2026-12-26 12:42:33 PST) | 240 | 10.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OFF: UNISWAP_API_KEY not set in this workspace | none |
| `jupiter-v1` `lite-api.jup.ag` | Solana quote API V1 in src/api-clients.ts | 30 calls per minute (keyless) | https://developers.jup.ag/docs/portal/rate-limits (read 2026-12-26 12:42:33 PST) | 24 | 10.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OK live probe 2026-12-23; no key needed | none |
| `jupiter-v2` `api.jup.ag` | Jupiter Solana order quote API V2 | 30 calls per minute (keyless) | https://developers.jup.ag/docs/portal/rate-limits (read 2026-12-26 12:42:33 PST) | 24 | 10.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OK live probe 2026-12-23 keyless; higher tiers need a key | none |
| `coinmarketcap` `pro-api.coinmarketcap.com` | ETH/USD price source 1 | 50 requests per minute | https://coinmarketcap.com/api/pricing/ (read 2026-12-23 15:35:58 PST) | 40 | 2.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OFF: COINMARKETCAP_API_KEY not set in this workspace | coindesk |
| `coindesk` `data-api.coindesk.com` | ETH/USD price source 2 (CoinDesk Data API, formerly CryptoCompare) | FAILED (limit not documented; not documented) | https://developers.cryptocompare.com/documentation/data-api/introduction (read 2026-12-23 15:42:47 PST) | 0 | 1.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: CRYPTOCOMPARE_API_KEY not set in this workspace | none |
| `chainlink-directory` `reference-data-directory.vercel.app` | Chainlink feed directory JSON read | FAILED (limit not documented; not documented) | https://reference-data-directory.vercel.app/feeds-mainnet.json (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 | none |
| `balancer-api` `api.balancer.fi` | Balancer V3 pool data read | FAILED (limit not documented; not documented) | https://docs.balancer.fi/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded FAILED fetch failed live probe 2026-12-23 | none |
| `supabase-rest` `cgahfflzotplqsanetbb.supabase.co` | Supabase project REST reads and writes for the shared ledger | FAILED (limit not documented; not documented) | https://supabase.com/docs/guides/api (read 2026-12-23 15:35:59 PST) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: SUPABASE_URL and SUPABASE_SECRET_KEY not set in this workspace | none |
| `supabase-management` `api.supabase.com` | Supabase Management API SQL and project reads | 120 requests per minute per endpoint | https://supabase.com/docs/reference/api/introduction (read 2026-12-23 15:35:59 PST) | 96 | 5.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OFF: management token not set in this workspace | none |
| `cloudflare-api` `api.cloudflare.com` | Cloudflare Workers, KV and AI API calls | FAILED (limit not documented; not documented) | https://developers.cloudflare.com/fundamentals/api/reference/limits/ (read 2026-12-23) | 0 | 0.04 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: CLOUDFLARE_API_TOKEN not set in this workspace | none |
| `workers-relay` `honeycomb-relay.chronos707.workers.dev` | Cloudflare relay health and error routes | FAILED (limit not documented; not documented) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded REACHABLE: /keeper returned HTTP 401 live probe 2026-12-26; token not set | none |
| `workers-cloud-brain` `honeycomb-cloud-brain.chronos707.workers.dev` | Cloud Brain Worker status and API routes | FAILED (limit not documented; not documented) | https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded FAILED HTTP 404 /api/status live probe 2026-12-26 | none |
| `openrouter` `openrouter.ai` | Free model fallback writer API | 20 requests per minute | https://openrouter.ai/docs/api_reference/limits (read 2026-12-23 15:35:58 PST) | 1 | 0.02 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded OFF: OPENROUTER_API_KEY not set in this workspace | groq then gemini then cloudflare-api then pollinations |
| `groq` `api.groq.com` | Model fallback provider 2 | FAILED (limit not documented; not documented) | https://console.groq.com/docs/rate-limits (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: GROQ_API_KEY not set in this workspace | none |
| `gemini` `generativelanguage.googleapis.com` | Model fallback provider 3 | FAILED (limit not documented; not documented) | https://ai.google.dev/gemini-api/docs/rate-limits (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: GEMINI_API_KEY not set in this workspace | none |
| `openai` `api.openai.com` | Optional model provider probe only | FAILED (limit not documented; not documented) | https://platform.openai.com/docs/guides/rate-limits (read 2026-12-23) | 0 | 0.0 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: OPENAI_API_KEY not set in this workspace | none |
| `pollinations` `text.pollinations.ai` | Keyless model fallback provider 5 | FAILED (limit not documented; not documented) | https://github.com/pollinations/pollinations/blob/master/APIDOCS.md (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 keyless | none |
| `telegram` `api.telegram.org` | Alert delivery to Telegram | FAILED (limit not documented; not documented) | https://core.telegram.org/bots/api#making-requests (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OFF: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID not set in this workspace | ntfy |
| `ntfy` `ntfy.sh` | Alert delivery to ntfy topic | FAILED (limit not documented; not documented) | https://docs.ntfy.sh/publish/ (read 2026-12-23) | 0 | 0.02 | 20% | FAILED limit: no documented numeric limit, no request sent; recorded OK live probe 2026-12-23 keyless | none |
| `github-api` `api.github.com` | Repository, CI run and commit reads; raw.githubusercontent.com file reads | 5000 requests per hour (authenticated) | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api (read 2026-12-26 12:42:33 PST) | 60 | 10.0 | 20% | OK live probe HTTP 200 at 12/26/26, 12:55:12 PM | none |
| `alchemy-prices` `api.g.alchemy.com` | Alchemy Prices API (dead key in live test) | 300 requests per hour (free Prices API) | https://www.alchemy.com/docs/reference/prices-api-faq (read 2026-12-23 15:36:28 PST) | 4 | 0.0 | 20% | NOT_PROBED: no saved key for this host, no request sent; recorded FAILED dead: Alchemy key refused live test 2026-12-23 | none |

Source of live state today: the `npm run rate:budget` run written to `jobs/rate-budget/last.json` on 2026-12-26 (record generated 2026-12-26 12:55:14 PST). Hosts with missing numeric limits are never probed or called; their live state says FAILED limit and keeps the last recorded status.

## One planned schedule and fallback order

| Job id and purpose | Hosts in order and fallback order | Calls per run and cadence |
| --- | --- | --- |
| `radar-scan` One full radar live host probe run with 12 planned calls across the 11 RPC hosts and Etherscan V2 | publicnode-eth then eth-drpc then tenderly-eth then publicnode-base then base-drpc then official-arbitrum then publicnode-arbitrum-one then publicnode-optimism then publicnode-polygon then publicnode-bsc then solana-mainnet then etherscan-v2 | {'publicnode-eth': 1, 'eth-drpc': 1, 'tenderly-eth': 1, 'publicnode-base': 1, 'base-drpc': 1, 'official-arbitrum': 1, 'publicnode-arbitrum-one': 1, 'publicnode-optimism': 1, 'publicnode-polygon': 1, 'publicnode-bsc': 1, 'solana-mainnet': 1, 'etherscan-v2': 1} calls per run every 15 minutes |
| `keeper-rpc-base` Keeper Base reads over the ordered Base RPC hosts | base-drpc then tenderly-base then blockreq-base then blockmachine-base then tatum-base then daybreak-base then official-base then publicnode-base then 1rpc-base then meowrpc-base | - calls per run every - minutes |
| `keeper-rpc-mainnet` Keeper Ethereum mainnet reads and logs over the ordered mainnet RPC hosts | eth-drpc then flashbots-eth then tenderly-eth then blocktailor-eth then publicnode-eth then 1rpc-eth then cloudflare-eth then blastapi-eth | - calls per run every - minutes |
| `keeper-rpc-arbitrum` Arbitrum One reads over the ordered Arbitrum RPC hosts | arbitrum-drpc then official-arbitrum then publicnode-arbitrum-one then publicnode-arbitrum | - calls per run every - minutes |
| `keeper-rpc-solana` Solana reads over the ordered Solana RPC hosts | solana-mainnet then solana-beta | - calls per run every - minutes |
| `gap-watch` Gap monitor samples rotate across Ethereum and Base RPC hosts | eth-drpc then tenderly-eth then base-drpc then tenderly-base | - calls per run every - minutes |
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
| After | Planned 12 calls; sent 5 calls; skipped 7 calls (no documented numeric limit, refused before send: ethereum-rpc.publicnode.com, base-rpc.publicnode.com, arb1.arbitrum.io, arbitrum-one-rpc.publicnode.com, optimism-rpc.publicnode.com, polygon-bor-rpc.publicnode.com, bsc-rpc.publicnode.com). Calls by host: eth.drpc.org=1, mainnet.gateway.tenderly.co=1, base.drpc.org=1, api.mainnet.solana.com=1, api.etherscan.io=1 |

## Live view record and site telemetry

- Every run writes one record to `jobs/rate-budget/last.json`, `state/rate-budget.json` and appends one summary line to `logs/telemetry.jsonl`. The record holds generated time UTC and PT, active host, total safe calls per hour, every host with calls made, calls in window, calls left this window, calls left this minute, time to reset, headroom, rate multiplier, state, live state, fallbacks and source, plus events and the radar cost.
- Site telemetry reads this record with `readRateBudgetRecord` and shows a table titled **Live Rate Budget for Every Host and API Right Now** in the health section. Every table heading and column title is a full phrase of at least four to five words: Host Name and What It Is Called For; Host Limit, Unit, Allowed Budget and Planned Calls; Calls Made, Calls Left and Time Until Reset; Headroom Kept, Rate Cut and Current Host State; Active Host Now, Live State and Ordered Fallback Hosts. The site layout uses wide white margins (`padding: 0 5rem 4rem`, section padding `1.75rem 2.25rem`, white background in the light theme).
- Commands: `npm run rate:budget` probes the safe keyless OK-limit hosts and hosts with a saved key, writes the live record, and prints the table; `npm run rate:budget -- --no-probe` writes the record without a request; `npm run check:rate-budget` validates the table and schedule offline with exit 0 or 1.

## Tests proven red then green

Recorded 2026-12-26 20:48:34-36 UTC in `tests/rate-budget.test.ts`: each rule test was made to fail with exit 1 against a broken guard line and restored to pass with exit 0. Current run: 10 tests, 10 pass, 0 fail, exit 0.

| Rule test | Red break and exit | Green rerun and exit |
| --- | --- | --- |
| over budget refused: the call past the planned minute budget gets no lease | budget check bypassed: test fails, exit 1 (`/tmp/m368-red-over-budget.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-over-budget.log`) |
| headroom crossed refused: a host stops at the 20 percent unused line, not at the vendor limit | headroom bypassed: test fails, exit 1 (`/tmp/m368-red-headroom.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-headroom.log`) |
| fallback taken before the limit: the second call moves to host B while host A still has its margin | fallback removed: test fails, exit 1 (`/tmp/m368-red-fallback.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-fallback.log`) |
| limit error backs off and cuts the rate: host A cools, logs RATE LIMIT, and its next budget is halved | backoff and rate cut bypassed: test fails, exit 1 (`/tmp/m368-red-limit-error.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-limit-error.log`) |
| failed host skipped: a host marked down is not sent another call while host B answers | down skip bypassed: test fails, exit 1 (`/tmp/m368-red-failed-host.log`) | restored guard: test passes, exit 0 (`/tmp/m368-green-failed-host.log`) |

## What needs Chenzo (key, money, decision or live outside fact)

Every remaining item below needs Chenzo; nothing else is open in this task.

- Chenzo: working Alchemy key or leave the host disabled
- Chenzo: working 1inch key only if quotes from 1inch are wanted
- Chenzo: UNISWAP_API_KEY for Uniswap Trading API quotes
- Chenzo: optional Jupiter free key raises 0.5 to 1 request per second
- Chenzo: COINMARKETCAP_API_KEY for this price source
- Chenzo: CRYPTOCOMPARE_API_KEY and the numeric Data API limit from the vendor
- Chenzo: document the project Data API limit or accept a written budget decision; set the Supabase keys in the host environment
- Chenzo: Supabase management token for phone SQL scripts
- Chenzo: CLOUDFLARE_API_TOKEN for Worker and KV operations
- Chenzo: RELAY_KEEPER_TOKEN for the relay keeper route
- Chenzo: BRAIN_TOKEN and a deployed Cloud Brain route
- Chenzo: OPENROUTER_API_KEY or leave model fallback off
- Chenzo: GROQ_API_KEY and its documented limit if wanted
- Chenzo: GEMINI_API_KEY and its documented limit if wanted
- Chenzo: OPENAI_API_KEY if this provider is wanted
- Chenzo: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID for Telegram alerts
- Chenzo: ntfy limit if alerts must be budgeted
- Chenzo: working Alchemy key if Prices API is wanted
- A missing numeric vendor limit cannot be called under the never-hit-a-limit rule until the vendor publishes one with a source URL and read time (PublicNode, official Base/Arbitrum RPC, 1rpc, meowrpc, Daybreak, BlastAPI, Cloudflare-eth, Flashbots and Titan relays, CoinDesk Data API, Balancer API, Chainlink directory, Supabase REST, Cloudflare, Groq, Gemini, OpenAI, Pollinations, Telegram, ntfy).
- Alchemy live probe on 2026-12-26 answered HTTP 401, so the saved `ALCHEMY_API_KEY` needs to be checked or replaced by Chenzo.
- The remaining scripts that still call `fetch` directly outside the wired callers are listed in the repository review; wiring them needs each script endpoint added to the table with a documented limit, which depends on the vendor fact or Chenzo key above. The core keeper, router, pool, API clients, Supabase client, price feed, gap watch and radar now pass through the controller.
