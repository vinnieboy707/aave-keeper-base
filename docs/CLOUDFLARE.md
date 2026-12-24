# Cloudflare in this repository

This page is the map of every Cloudflare piece in the tree, the routes, the
bindings, the secret names and the exact deploy commands. Read it before a
Cloudflare change. Never put a secret value in this file, a command, a log or a
chat message.

## Files found

| File | What it does |
| --- | --- |
| `cloud-brain/wrangler.toml` | Cloud Brain Worker config: Worker name `honeycomb-cloud-brain`, entry `src/worker.ts`, `KEEPER_KV` KV binding, `BRAIN` Durable Object binding, two cron triggers `*/15 * * * *` and `7 * * * *`, and the non-secret `[vars]`. |
| `cloud-brain/src/worker.ts` | Worker entry: `/mcp`, `/`, `/status`, `/api/status`, `/api/heartbeat`, `/_heartbeat`, `/_cron`, `/fix-report`, `/_lock` and the provider routes from `src/providers.ts`; the `BrainState` Durable Object and the `scheduled()` cron handler. |
| `cloud-brain/src/providers.ts` | Read-only provider routes and pacing: `/api/providers`, `/api/price/oneinch`, `/api/quote/uniswap`, `/api/chain/arbitrum`, `/api/chain/solana`, `/api/price/coinmarketcap`, `/api/price/cryptocompare`, `/api/model/fallback`. |
| `cloud-brain/src/types.ts` | The Worker `Env` type: every Worker env and secret name, spelled as in Chenzo's document. |
| `cloud-brain/src/deploy-check.ts` | Offline deploy checks: `CLOUDFLARE_API_TOKEN` shape guard, required and optional Worker secret names, account picker, output redaction. |
| `cloud-brain/scripts/deploy.ts` | Checked deploy: uploads present secrets over stdin, runs Wrangler deploy, verifies secret names, checks `/api/status`; never prints a value. |
| `cloud-brain/scripts/deploy-check.ts` | Pre-deploy check CLI; prints missing names only. |
| `cloud-brain/src/preflight.ts`, `cloud-brain/scripts/preflight.ts` | Read-only Supabase `brain_memory` check and missing secret names. |
| `cloud-brain/src/cron.ts` | Maps the two cron expressions to tasks; unknown expressions are refused loudly. |
| `cloud-brain/src/heartbeat.ts` | KV heartbeat write/read with the 2-minute throttle and 720/day cap, stale check and hourly relay check. |
| `cloud-brain/src/send-lock.ts` | Durable Object send lock with `setAlarm()` and stale-lock release. |
| `cloud-brain/src/brain.ts`, `tools.ts`, `memory.ts`, `watch.ts`, `status.ts`, `redact.ts` | Brain status, MCP tools, Supabase memory, watch read, HTML status and secret redaction used by the Worker. |
| `cloud-brain/scripts/mutation-check.mjs` | Breaks each cloud-brain rule and requires its test to fail. |
| `cloud-brain/README.md`, `DEPLOY.md`, `VERIFY.md` | Cloud Brain route list, deploy steps and verification record. |
| `deploy/relay/keeper-webhook.js` | Reviewed reference module for the relay `/keeper` route: bearer token, event allowlist, KV dedupe, hourly flood cap and ntfy push. It reports only and cannot sign or send. |
| `deploy/relay/keeper-webhook.test.mjs` | Tests for the relay reference module. |
| `docs/WEBHOOKS.md` | Keeper webhook contract and the live relay `/keeper` probe record. |
| `docs/audit/cloudflare-10-products-plan-2026-12-20.md`, `docs/audit/cloudflare-build-first-3-2026-12-20.md` | Plan and build record for the Cloudflare products. |
| `docs/KEYS.md`, `docs/skills/CLOUD-RESOURCES.md`, `docs/standards/DEFINITIONS.md` | Secret names, free-tier resources and the live relay definition. |

The live relay Worker source is not in this repository. `docs/WEBHOOKS.md`
names it as `honeycomb-mcp-server/relay-worker/src/index.js` in a sibling tree.
The routes `/`, `/health`, `/keeper` and, from m262, `GET /errors` on
`https://honeycomb-relay.chronos707.workers.dev` are served by that live Worker;
only the `/keeper` and `/errors` reference modules and their tests are in this
tree. The Worker in this tree is Cloud Brain at
`https://honeycomb-cloud-brain.chronos707.workers.dev`.

The live relay source `vinnieboy707/honeycomb-mcp-server`
`relay-worker/src/index.js` has `GET /errors?since=<ISO timestamp>` (m262). It
checks `RELAY_TOKEN` in the Bearer header and reads `public.error_log` rows newer
than `since`, newest first, with a `public.cell_log` fallback only when
`error_log` is missing. The Worker env needs `SUPABASE_URL` and a Supabase
service key. Read time: 2026-12-21 19:03:49 PST. The live Worker answer at that
time was `404 {"ok":false,"error":"not found"}`; the route is built and
tested in that repo, not deployed yet. Deploy is blocked until Chenzo adds the
project secret `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACC_ID` when needed) and
confirms the Worker env names `SUPABASE_URL` and a Supabase service key, plus
`RELAY_TOKEN` for the live proof call. The fault record is in
[docs/ERROR-LADDERS.md](ERROR-LADDERS.md#m262-live-relay-faults-and-fixes).

## Routes in this tree

### Cloud Brain (`cloud-brain/src/worker.ts`)

| Route | Auth | What it does |
| --- | --- | --- |
| `GET /` or `GET /status` | none | HTML status page. |
| `GET /api/status` | none | JSON status summary. |
| `GET /api/heartbeat` | none | Reads `keeper:heartbeat` from `KEEPER_KV`; a missing key is `present: false`, a broken read is 502. |
| `POST /_heartbeat` | `BRAIN_TOKEN` | The only KV heartbeat write path. |
| `POST /_cron` | `BRAIN_TOKEN` | Cron tick; unknown expression is refused loudly. |
| `POST /mcp` | `BRAIN_TOKEN` | MCP JSON-RPC server. |
| `POST /fix-report` | `BRAIN_TOKEN` | Records a self-heal fix. |
| `POST /_lock` | `BRAIN_TOKEN` | Durable Object send lock: acquire, release, check. |
| `GET /api/providers` | none | Env names with `set: true/false`; never a value. Also returns `apis` and `apiTable`: every API from `src/api-routes.ts` as READY, OFF (key missing) or FAILED with its last PT read time. A present working key is probed once per call. |
| `GET /api/price/oneinch` | `ONEINCH_API` secret | Read-only 1inch Spot Price API call. Query `chain` (default 8453) and optional `tokens` (EVM addresses). Missing secret is 503 `ONEINCH_API_MISSING`. |
| `GET /api/quote/uniswap` | `UNISWAP_API_KEY` secret | Read-only Uniswap Trading API quote call. Query `tokenIn`, `tokenOut`, `amount`, `swapper`, optional `chainId`. Quote only; no transaction is built, signed or sent. Missing secret is 503 `UNISWAP_API_KEY_MISSING`. |
| `GET /api/chain/arbitrum` | `ARB_ONE_RPC` secret | Read-only `eth_chainId` call; expects chain id 42161. Missing secret is 503 `ARB_ONE_RPC_MISSING`. |
| `GET /api/chain/solana` | `SOL_RPC` secret | Read-only `getHealth` call. Missing secret is 503 `SOL_RPC_MISSING`. |
| `GET /api/price/coinmarketcap` | `COINMARKETCAP_API_KEY` secret | Read-only CoinMarketCap ETH/USD probe with the key in the `X-CMC_PRO_API_KEY` header. OFF is 503 `COINMARKETCAP_API_KEY_MISSING`; READY is 200 with `priceUsd`, `readAt` and `readAtLosAngeles`; a failed read is 502 `COINMARKETCAP_FAILED` with the reason. |
| `GET /api/price/cryptocompare` | `CRYPTOCOMPARE_API_KEY` secret | Read-only CryptoCompare probe through the CoinDesk Data API endpoint `https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD` with the key in the `x-api-key` header (canon X01-4, X02-2, X02-4). The deprecated Min API (since November 2023) is never called. OFF is 503 `CRYPTOCOMPARE_API_KEY_MISSING`; a failed read is 502 `CRYPTOCOMPARE_FAILED` with the reason. |
| `GET /api/model/fallback` | `OPENROUTER_API_KEY` secret | Read-only OpenRouter chat completion probe using the default fallback model (`OPENROUTER_DEFAULT_MODEL`). OFF is 503 `OPENROUTER_API_KEY_MISSING`; READY is 200; a failed read is 502 `OPENROUTER_FAILED`. |

Every provider route paces its outbound calls at one request per second. The
documented limits read on 2026-12-21 are: 1inch Business Free/Dev 1 request per
second, Uniswap Trading API 6 requests per second per key, and dRPC free tier 25
requests per second. One request per second is under all three. A 429 is a loud
502 with code `<PROVIDER>_RATE_LIMITED`; no retry loop is hidden. A missing
secret returns 503 and names the missing variable only. No route echoes a key,
an `Authorization` header or a full keyed URL; errors pass through
`redactText`, and keyed URLs keep only their host.

The three working API routes and the API table in `/api/providers` come from the
one shared layer `src/api-routes.ts` (the root keeper and scanners import the
same module). Each probe makes one read per call; `/api/providers` probes only
the working keys that are present. The three live-tested working keys are
`OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY`
(2026-12-23 2:23 PM PT). The ten dead or refused APIs (Etherscan old key file,
BscScan, SnowScan, Google, Circle, Alchemy, CoinGecko, 1inch, The Graph,
Messari) are always FAILED with the recorded live-test reason; their env names
are never read and they make no request. `npm run api:routes` prints the route
table and `npm run check:api-routes` fails when a dead API is READY or a key
value is printed.

### Relay reference module (`deploy/relay/keeper-webhook.js`)

| Route | Auth | What it does |
| --- | --- | --- |
| `POST /keeper` | `Authorization: Bearer <RELAY_KEEPER_TOKEN>` | Validates one report-only event, applies KV dedupe and a 60/hour flood cap, then pushes one ntfy message. |

## Bindings and triggers

| Binding or trigger | Name | Purpose |
| --- | --- | --- |
| KV namespace | `KEEPER_KV` | Key `keeper:heartbeat` with the 2-minute throttle and 720 writes/UTC-day cap. Namespace id `2974d33f0a2046e7b26d4fc2d3991939`. |
| Durable Object | `BRAIN` (`BrainState`) | Brain state and send lock, with `setAlarm()` release. SQLite class, migration tag `v1`. |
| Cron | `*/15 * * * *` | Brain tick and keeper heartbeat check. |
| Cron | `7 * * * *` | Brain tick, heartbeat check and hourly relay check. |

## Secret and env names

Names are exact, from Chenzo's secret document. `ONEINCH_API` is first.

### Worker secrets and project secrets

| Name | Scope | Used by |
| --- | --- | --- |
| `ONEINCH_API` | Worker secret | `/api/price/oneinch` |
| `UNISWAP_API_KEY` | Worker secret | `/api/quote/uniswap` |
| `NODECLOUD_STAT_API` | Worker secret (reserved) | No route yet; NodeCloud endpoint path is not in the document. |
| `NODECLOUD_KEYS_API` | Worker secret (reserved) | No route yet; NodeCloud endpoint path is not in the document. |
| `NODECORE_API` | Worker secret (reserved) | No route yet; NodeCore endpoint path is not in the document. |
| `ARB_ONE_RPC` | Worker secret (URL with key) | `/api/chain/arbitrum` |
| `ARB_ONE_WSS` | Worker secret (URL with key) | Reserved; a Worker HTTP route cannot hold a websocket read. |
| `SOL_RPC` | Worker secret (URL with key) | `/api/chain/solana` |
| `SOL_WSS` | Worker secret (URL with key) | Reserved; a Worker HTTP route cannot hold a websocket read. |
| `ETHERSCAN_API_KEY` | Worker secret (reserved) | No Cloud Brain route; contract verification is a keeper script, not a Worker route. |
| `RELAY_KEEPER_TOKEN` | Relay Worker secret | Relay `/keeper` bearer token; Cloud Brain does not bind it. |
| `RELAY_TOKEN` | Relay Worker secret | Relay core routes and `GET /errors` bearer token. |
| `RENDER_API_KEY` | Project secret | Reserved; no Render service is in this Worker. |
| `CLOUDFLARE_API_TOKEN` | Project secret | Checked deploy only; uploaded to Wrangler, not stored as a Worker secret. |
| `CLOUDFLARE_ACC_ID` | Project secret | Checked deploy account id. |
| `CLOUDFLARE_ACCESS_KEY_ID` | Project secret | Reserved for R2 S3; no R2 binding in the Worker. |
| `CLOUDFLARE_SECRET_ACCESS_KEY` | Project secret | Reserved for R2 S3; no R2 binding in the Worker. |
| `CLOUDFLARE_S3_API_ENDPOINT` | Project secret | Reserved for R2 S3; no R2 binding in the Worker. |
| `SUPABASE_URL` | Var/secret | Shared memory and read-only money status. |
| `NEXT_PUBLIC_SUPABASE_URL` | Project secret | Root keeper alias; not read by the Worker. |
| `SUPABASE_SECRET_KEY` | Worker secret alias | Accepted by shared memory. |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker secret | Shared `brain_memory` writes; required. Also accepted by relay `GET /errors` for the read-only `public.error_log` read. |
| `SUPABASE_SERVICE_KEY` | Worker secret alias | Root keeper alias; accepted by shared memory. |
| `SUPABASE_KEY` | Worker secret alias | Accepted by shared memory. |
| `SUPABASE_KEEPER_SCHEMA` | Project secret | Root keeper schema; not read by the Worker. |
| `OPENROUTER_API_KEY` | Worker secret (optional upload) | `/api/model/fallback` and the model fallback writer (tried first); live-tested working 2026-12-23 2:23 PM PT. |
| `COINMARKETCAP_API_KEY` | Worker secret (optional upload) | `/api/price/coinmarketcap`; live-tested working 2026-12-23 2:23 PM PT. |
| `CRYPTOCOMPARE_API_KEY` | Worker secret (optional upload) | `/api/price/cryptocompare` (CoinDesk Data API); live-tested working 2026-12-23 2:23 PM PT. |

Existing required Worker secrets stay as they are: `BRAIN_TOKEN`,
`GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, plus
`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`.

### APIs skipped in the Worker

- `NODECLOUD_STAT_API`, `NODECLOUD_KEYS_API` and `NODECORE_API` have no route
  because the document gives names only, not an endpoint contract. They stay in
  the env list and the deploy upload list. A route needs a real endpoint path.
- `ARB_ONE_WSS` and `SOL_WSS` have no route because the Worker routes here are
  HTTP request/response reads.
- `ETHERSCAN_API_KEY`, `RENDER_API_KEY` and the three `CLOUDFLARE_*` R2 names
  have no Cloud Brain route because the Worker does not verify contracts, call
  Render or read R2.
- The ten dead or refused APIs are not routed and never read an env key: the
  Etherscan old key file (invalid), BscScan and SnowScan (plan does not cover
  those chains), Google, Circle, Alchemy, CoinGecko, 1inch, The Graph and
  Messari. The separate project Secrets `ETHERSCAN_API_KEY` is unchanged.

## Deploy steps and commands

1. Save the names in the project secrets (Settings -> Project settings ->
   Secrets) or on the Worker. Never paste a value in chat.
2. Run the read-only preflight:

```bash
npm run brain:preflight
```

3. Run the one-line checked deploy. It refuses loudly when `CLOUDFLARE_API_TOKEN`
   is missing or malformed, when a required secret is missing, or when the watch
   source is missing.

```bash
npm run brain:deploy
```

The deploy command can run from this workspace only with Chenzo's project
secret `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACC_ID` when the token covers
more than one account). Do not ask for the key in chat. When the key is saved in
Settings -> Project settings -> Secrets, run `npm run brain:deploy`.

To set one Worker secret directly, run one line per name. Wrangler prompts for
the value without echo:

```bash
npx --yes wrangler@4 secret put ONEINCH_API --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put UNISWAP_API_KEY --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put NODECLOUD_STAT_API --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put NODECLOUD_KEYS_API --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put NODECORE_API --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put ARB_ONE_RPC --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put ARB_ONE_WSS --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put SOL_RPC --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put SOL_WSS --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put ETHERSCAN_API_KEY --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put RELAY_KEEPER_TOKEN --config cloud-brain/wrangler.toml
```

```bash
npx --yes wrangler@4 secret put RENDER_API_KEY --config cloud-brain/wrangler.toml
```

Project-only names (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`,
`CLOUDFLARE_ACCESS_KEY_ID`, `CLOUDFLARE_SECRET_ACCESS_KEY`,
`CLOUDFLARE_S3_API_ENDPOINT`, `NEXT_PUBLIC_SUPABASE_URL`,
`SUPABASE_KEEPER_SCHEMA`) are saved as project secrets, not Worker secrets.

4. Read back the live status page after deploy:

```bash
curl -sS -w '\n%{http_code}\n' https://honeycomb-cloud-brain.chronos707.workers.dev/api/status
```

5. Read the provider name list. It reports `set: true/false` by name only:

```bash
curl -sS -w '\n%{http_code}\n' https://honeycomb-cloud-brain.chronos707.workers.dev/api/providers
```
