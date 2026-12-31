<!-- living-doc: doc=resources edition=92725fa15a52 commit=78bf7e67 date=2026-12-31 -->
# Cited resources

Purpose: One table of every external source cited in the runbook, with its direct URL, what it supports and the read time in California time.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 92725fa15a52

## Cited resources

**What this means:** This is the single list of every outside source used in the runbook. Each row gives the direct link, what the source proves and the time it was read in California time.

Every citation in [runbook.md](runbook.md) uses the row id in the first column. A check fails when a cited source has no direct link or no California read time. Rows: 48.

| ID | Direct URL | What it supports | Read time (California) | Used for |
| --- | --- | --- | --- | --- |
| R001 | https://ai.google.dev/gemini-api/docs/rate-limits | Model fallback provider 3 | 2026-12-26 16:12 PST | rate-limiting map |
| R002 | https://arbiscan.io/ | Explorer link family for Arbitrum; no API call made to this host | 2026-12-26 16:12 PST | rate-limiting map |
| R003 | https://basescan.org/ | Links in playbooks and deploy verification only; no API call | 2026-12-26 16:12 PST | rate-limiting map |
| R004 | https://blastapi.io/ | Ethereum borrower bucket script RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R005 | https://blockmachine.io/base-rpc | Base read-only fallback RPC | 2026-12-20 PT | rate-limiting map |
| R006 | https://blockreq.com/docs/pricing/plans | Base read-only fallback RPC | 2026-12-20 PT | rate-limiting map |
| R007 | https://business.1inch.com/portal/documentation/faq/api-troubleshooting | 1inch Classic Swap quote, spot price and swap calldata reads | 2026-12-23 15:35:57 PST | rate-limiting map |
| R008 | https://chainflip.io/blog/cross-chain-arbitrage-profitable-route-pricing-guide | Chainflip keyless swap backend quote API in src/cross-chain-bridges.ts | 2026-12-28 20:56 PST | rate-limiting map |
| R009 | https://coinmarketcap.com/api/pricing/ | ETH/USD price source 1 | 2026-12-23 15:35:58 PST | rate-limiting map |
| R010 | https://console.groq.com/docs/rate-limits | Model fallback provider 2 | 2026-12-26 16:12 PST | rate-limiting map |
| R011 | https://core.telegram.org/bots/api#making-requests | Alert delivery to Telegram | 2026-12-26 14:40 PST | rate-limiting map |
| R012 | https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD | CryptoCompare (CoinDesk Data API) live test and price read (src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net) | 2026-12-23 02:23 PM PST | API map |
| R013 | https://daybreak-rpc.network/ | Base free MEV-rebate fallback RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R014 | https://developers.cloudflare.com/fundamentals/api/reference/limits/ | Cloudflare Workers, KV and AI API calls | 2026-12-26 16:12 PST | rate-limiting map |
| R015 | https://developers.cloudflare.com/web3/ethereum-gateway/ | Ethereum fallback RPC in borrower reads | 2026-12-26 16:12 PST | rate-limiting map |
| R016 | https://developers.cloudflare.com/workers/platform/limits/ | Cloudflare relay health and error routes; Cloud Brain Worker status and API routes | 2026-12-26 16:12 PST | rate-limiting map |
| R017 | https://developers.coindesk.com/documentation/data-api/introduction | ETH/USD price source 2 (CoinDesk Data API, formerly CryptoCompare) | 2026-12-26 16:12 PST | rate-limiting map |
| R018 | https://developers.jup.ag/docs/portal/rate-limits | Solana quote API V1 in src/api-clients.ts; Jupiter Solana order quote API V2 | 2026-12-26 12:42:33 PST | rate-limiting map |
| R019 | https://developers.uniswap.org/docs/trading/swapping-api/faqs | Uniswap Trading API quote and swap calldata reads | 2026-12-26 12:42:33 PST | rate-limiting map |
| R020 | https://docs.0x.org/docs/developer-resources/rate-limits.md | 0x Cross-Chain API quotes and status in src/cross-chain-bridges.ts | 2026-12-28 21:04 PST | rate-limiting map |
| R021 | https://docs.1rpc.io/using-the-web3-api/errors | Base read-only fallback RPC; Ethereum read-only fallback RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R022 | https://docs.across.to/quickstart | Across /v1/quotes in src/cross-chain-bridges.ts | 2026-12-28 20:59 PST | rate-limiting map |
| R023 | https://docs.arbitrum.io/arbitrum-essentials/reference/node-providers | Arbitrum One official public RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R024 | https://docs.base.org/get-started/connect-to-base.md | Base official read-only RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R025 | https://docs.etherscan.io/rate-limits | Etherscan V2 source, transaction and log reads for Ethereum mainnet; also the Basescan and Arbiscan API family | 2026-12-23 15:35:58 PST | rate-limiting map |
| R026 | https://docs.flashbots.net/flashbots-auction/advanced/rpc-endpoint | Mainnet bundle submission relay (write path) | 2026-12-26 16:12 PST | rate-limiting map |
| R027 | https://docs.flashbots.net/flashbots-protect/ratelimiting | Ethereum read RPC and mainnet write path (read host) | 2026-12-20 PT | rate-limiting map |
| R028 | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api | Repository, CI run and commit reads; raw.githubusercontent.com file reads | 2026-12-26 12:42:33 PST | rate-limiting map |
| R029 | https://docs.ntfy.sh/publish/ | Alert delivery to ntfy topic | 2026-12-26 16:12 PST | rate-limiting map |
| R030 | https://docs.tatum.io/docs/error-429 | Base read-only fallback RPC | 2026-12-20 PT | rate-limiting map |
| R031 | https://docs.tenderly.co/node-rpc/overview | Ethereum log and health fallback RPC; Base read and fallback RPC | 2026-12-20 PT | rate-limiting map |
| R032 | https://docs.titanbuilder.xyz/api.md | Mainnet bundle submission relay (write path) | 2026-12-26 16:12 PST | rate-limiting map |
| R033 | https://drpc.org/docs/howitworks/ratelimiting | Base contract reads, quotes and fallback RPC; Ethereum contract reads, logs and fallback RPC; Arbitrum One read RPC | 2026-12-23 15:35:58 PST | rate-limiting map |
| R034 | https://github.com/balancer/balancer-api/blob/master/README.md | Balancer V3 pool data read | 2026-12-26 16:12 PST | rate-limiting map |
| R035 | https://github.com/pollinations/pollinations/blob/master/APIDOCS.md | Keyless model fallback provider 5 | 2026-12-26 16:12 PST | rate-limiting map |
| R036 | https://meowrpc.com/ | Base read-only fallback RPC | 2026-12-26 16:12 PST | rate-limiting map |
| R037 | https://openrouter.ai/api/v1/chat/completions | OpenRouter live test and price read (cloud-brain/src/gemini.ts draftPatch fallback writer (m327)) | 2026-12-23 02:23 PM PST | API map |
| R038 | https://openrouter.ai/docs/api_reference/limits | Free model fallback writer API | 2026-12-23 15:35:58 PST | rate-limiting map |
| R039 | https://platform.openai.com/docs/guides/rate-limits | Optional model provider probe only | 2026-12-26 16:12 PST | rate-limiting map |
| R040 | https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH&convert=USD | CoinMarketCap live test and price read (src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net) | 2026-12-23 02:23 PM PST | API map |
| R041 | https://reference-data-directory.vercel.app/feeds-mainnet.json | Chainlink feed directory JSON read | 2026-12-26 16:12 PST | rate-limiting map |
| R042 | https://solana.com/rpc | Solana RPC probe and account reads; Older Solana RPC host name for the same cluster | 2026-12-26 12:42:33 PST | rate-limiting map |
| R043 | https://supabase.com/docs/guides/api | Supabase project REST reads and writes for the shared ledger | 2026-12-26 16:12 PST | rate-limiting map |
| R044 | https://supabase.com/docs/reference/api/introduction | Supabase Management API SQL and project reads | 2026-12-23 15:35:59 PST | rate-limiting map |
| R045 | https://www.alchemy.com/docs/reference/prices-api-faq | Alchemy Prices API (dead key in live test) | 2026-12-23 15:36:28 PST | rate-limiting map |
| R046 | https://www.alchemy.com/docs/reference/throughput | Ethereum and Arbitrum keyed RPC when RPC_URL or BASE_RPC_URL uses Alchemy | 2026-12-23 15:35:58 PST | rate-limiting map |
| R047 | https://www.blocktailor.com/terms | Ethereum archive read fallback RPC | 2026-12-20 PT | rate-limiting map |
| R048 | https://www.publicnode.com/llms.txt | Ethereum reads, logs and fallback RPC; Base reads, logs and fallback RPC; Arbitrum One fallback RPC; Optimism probe only; Polygon probe only; BNB Chain probe only | 2026-12-26 16:12 PST | rate-limiting map |
