<!-- living-doc: doc=api-routes edition=2a210ceed92b commit=78bf7e67 date=2026-12-31 -->
# API routes — every internal and external route with caller location

Purpose: List every internal HTTP route and every external API route with its caller file location, from the route handlers and API registry.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 2a210ceed92b

## Internal HTTP routes

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| System | Route | Method | Caller file |
| --- | --- | --- | --- |
| Cloud Brain Worker | `/mcp` | GET/POST | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/` | GET | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/status` | GET | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/api/status` | GET | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/_heartbeat` | POST | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/api/heartbeat` | GET | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/_cron` | POST | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/fix-report` | POST | `cloud-brain/src/worker.ts` |
| Cloud Brain Worker | `/_lock` | POST | `cloud-brain/src/worker.ts (Durable Object)` |
| Cloud Brain Worker | `/api/providers` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/price/oneinch` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/quote/uniswap` | GET/POST per handler | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/chain/arbitrum` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/chain/solana` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/price/coinmarketcap` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/price/cryptocompare` | GET | `cloud-brain/src/providers.ts` |
| Cloud Brain Worker | `/api/model/fallback` | GET | `cloud-brain/src/providers.ts` |
| Relay | `/keeper` | POST | `deploy/relay/keeper-webhook.js` |
| Relay | `/status` | GET | `deploy/relay/keeper-webhook.js` |
| Relay | `/errors` | GET | `deploy/relay/errors-route.js` |
| Relay | `/price` | POST | `deploy/relay/price-webhook.js` |
| Relay | `/agent` | POST | `deploy/relay/agent-webhook.js` |
| Dashboard | `/login` | GET | `scripts/serve.ts` |
| Dashboard | `/login` | POST | `scripts/serve.ts` |
| Dashboard | `/logout` | POST | `scripts/serve.ts` |
| Dashboard | `/` | GET | `scripts/serve.ts` |
| Dashboard | `/api/status` | GET | `scripts/serve.ts` |
| Dashboard | `/api/overview` | GET | `scripts/serve.ts` |
| Dashboard | `/api/journal` | GET | `scripts/serve.ts` |
| Dashboard | `/healthz` | GET | `scripts/serve.ts` |

## External API routes (`src/api-routes.ts` registry)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Id | Label | Status | Route | Endpoint | Env name | Consumer / caller |
| --- | --- | --- | --- | --- | --- | --- |
| `openrouter` | OpenRouter | working | `/api/model/fallback` | https://openrouter.ai/api/v1/chat/completions | OPENROUTER_API_KEY | cloud-brain/src/gemini.ts draftPatch fallback writer (m327) |
| `coinmarketcap` | CoinMarketCap | working | `/api/price/coinmarketcap` | https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH&convert=USD | COINMARKETCAP_API_KEY | src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net |
| `cryptocompare` | CryptoCompare (CoinDesk Data API) | working | `/api/price/cryptocompare` | https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD | CRYPTOCOMPARE_API_KEY | src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net |
| `etherscan-old-key-file` | Etherscan (old key file) | dead: dead: the Etherscan key in the old key file is invalid (live test 2026-12-23 2:23 PM PT). This layer never reads an old key file; the separate project Secrets Etherscan key is unchanged. | `none` | none | none | none |
| `bscscan` | BscScan | dead: dead: the plan does not cover the BscScan chain (live test 2026-12-23 2:23 PM PT). | `none` | none | none | none |
| `snowscan` | SnowScan | dead: dead: the plan does not cover the SnowScan chain (live test 2026-12-23 2:23 PM PT). | `none` | none | none | none |
| `google` | Google | dead: dead: refused in the live test 2026-12-23 2:23 PM PT; Google is not a working key. | `none` | none | none | none |
| `circle` | Circle | dead: dead: refused in the live test 2026-12-23 2:23 PM PT. | `none` | none | none | none |
| `alchemy` | Alchemy | dead: dead: refused in the live test 2026-12-23 2:23 PM PT. | `none` | none | none | none |
| `coingecko` | CoinGecko | dead: dead: refused in the live test 2026-12-23 2:23 PM PT. | `none` | none | none | none |
| `oneinch` | 1inch | dead: dead: refused in the live test 2026-12-23 2:23 PM PT; this layer reads no 1inch key. | `none` | none | none | none |
| `the-graph` | The Graph | dead: dead: refused in the live test 2026-12-23 2:23 PM PT. | `none` | none | none | none |
| `messari` | Messari | dead: dead: refused in the live test 2026-12-23 2:23 PM PT. | `none` | none | none | none |

## Other outbound network calls named in code

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Service | URL / target | Caller file |
| --- | --- | --- |
| ntfy phone push | `https://ntfy.sh/` + topic | `deploy/relay/keeper-webhook.js` |
| ntfy Cloud Brain alert | `NTFY_URL` default `https://ntfy.sh` + `NTFY_TOPIC` | `cloud-brain/src/alerts.ts` |
| GitHub API | `https://api.github.com` | `cloud-brain/src/github.ts` |
| Relay URL (Cloud Brain heartbeat/relay check) | `RELAY_URL` in `cloud-brain/wrangler.toml` | `cloud-brain/src/heartbeat.ts`, `cloud-brain/src/worker.ts` |
