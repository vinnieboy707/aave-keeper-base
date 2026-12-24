# Honeycomb Cloud Brain

Always-on Cloudflare Worker MCP server with Durable Object state and one shared
Supabase memory table. It is a sibling Worker to `honeycomb-relay`; the relay
is not touched.

## What it does

| Piece | Where |
| --- | --- |
| MCP core at `/mcp` with bearer auth and loud refusals | `src/auth.ts`, `src/mcp.ts`, `src/tools.ts` |
| Rate-limit fallback writer (OpenRouter first when its key is set, then Gemini) | `src/gemini.ts` |
| Self-healing fixer (reproduce red, patch, prove green, commit branch) | `src/self-heal.ts`, `scripts/self-heal.ts`, `.github/workflows/self-heal.yml` |
| Foresight engine (predict health 1.00 crossing time, score it) | `src/foresight.ts` |
| Shadow profit ledger (bonus minus gas minus flip, missed profit) | `src/shadow.ts` |
| Shared memory `brain_memory`, de-duplicated; money tables read-only | `src/memory.ts`, `schema/brain_memory.sql` |
| Cron Triggers: `*/5 * * * *` heartbeat check only (dead-man alert within 10 minutes), `*/15 * * * *` brain tick + heartbeat check, `7 * * * *` adds the hourly relay check; ntfy alerts on failure | `wrangler.toml`, `src/cron.ts`, `src/heartbeat.ts`, `src/worker.ts` |
| Keeper heartbeat in KV (`KEEPER_KV`, key `keeper:heartbeat`): one write path, one read path, 2-minute throttle, 720 writes/day cap | `src/heartbeat.ts`, `src/worker.ts` |
| Send lock in the `BrainState` Durable Object: `setAlarm(expiresAt)`, `alarm()` releases a stale lock, lost lock is loud | `src/send-lock.ts`, `src/worker.ts` |
| Live status page | `GET /` or `GET /status` (`src/status.ts`) |

## API

- `POST /mcp` with `Authorization: Bearer <BRAIN_TOKEN>`: JSON-RPC 2.0 MCP
  (`initialize`, `tools/list`, `tools/call`).
- `GET /` and `GET /status`: public HTML status page.
- `GET /api/status`: JSON status summary.
- `POST /fix-report` (bearer `BRAIN_TOKEN`): record a self-heal fix.
- `POST /_cron` (bearer `BRAIN_TOKEN`): cron tick. Missing secret gives 503
  `BRAIN_TOKEN_MISSING`; missing or wrong bearer gives 401. Reads the cron
  expression from `X-Cron-Expression` or the JSON body `{ cron }`; an unknown
  expression is refused loudly and runs only the safe heartbeat check.
- `POST /_heartbeat` (bearer `BRAIN_TOKEN`): the only KV write path. Body
  `{ at, state }`. Writes `keeper:heartbeat` as `{ at, state, writtenAt }`
  with the state redacted. Skipped with reason `throttled` when less than
  120,000 ms after the last successful write and `daily-cap` at 720 writes per
  UTC day; a skipped write makes no KV put. KV errors are failed loudly (502),
  a missing binding gives 503.
- `GET /api/heartbeat`: the KV read path for `keeper:heartbeat`; a missing key
  is `present: false`, a broken read is failed loudly (502).
- `POST /_lock` (bearer `BRAIN_TOKEN`, routed to the `BrainState` Durable
  Object): body `{ action: acquire | release | check, owner, ttlMs? }`. One
  live lock at a time; a held lock is 409 `SEND_LOCK_HELD`, a lost or expired
  lock is 409 `SEND_LOCK_LOST`. Every acquire calls `setAlarm(expiresAt)`; the
  alarm releases a stale lock or reschedules if fired early.
- Cron triggers `*/5 * * * *`, `*/15 * * * *` and `7 * * * *` call the Durable Object `_cron`
  handler with `BRAIN_TOKEN`.
- Sources and upstream error text are redacted before storage, return, ntfy or
  status output; source fields keep the host only.

## Worker secrets and env names (set in Cloudflare, never in files or chat)

Names are exact from Chenzo's secret document. `ONEINCH_API` is first.

| Name | Scope | Purpose |
| --- | --- | --- |
| `ONEINCH_API` | Worker secret | 1inch Business Spot Price route `/api/price/oneinch`; missing gives 503 `ONEINCH_API_MISSING`. |
| `UNISWAP_API_KEY` | Worker secret | Uniswap Trading API quote route `/api/quote/uniswap`; missing gives 503 `UNISWAP_API_KEY_MISSING`. |
| `NODECLOUD_STAT_API` | Worker secret (reserved) | Listed and uploaded; no route until the NodeCloud endpoint contract is in the document. |
| `NODECLOUD_KEYS_API` | Worker secret (reserved) | Listed and uploaded; no route until the NodeCloud endpoint contract is in the document. |
| `NODECORE_API` | Worker secret (reserved) | Listed and uploaded; no route until the NodeCore endpoint contract is in the document. |
| `ARB_ONE_RPC` | Worker secret (keyed dRPC URL) | Arbitrum One `eth_chainId` route `/api/chain/arbitrum`; missing gives 503 `ARB_ONE_RPC_MISSING`. |
| `ARB_ONE_WSS` | Worker secret (keyed dRPC URL) | Listed; websocket reads are not Worker HTTP routes. |
| `SOL_RPC` | Worker secret (keyed dRPC URL) | Solana `getHealth` route `/api/chain/solana`; missing gives 503 `SOL_RPC_MISSING`. |
| `SOL_WSS` | Worker secret (keyed dRPC URL) | Listed; websocket reads are not Worker HTTP routes. |
| `ETHERSCAN_API_KEY` | Worker secret (reserved) | Listed and uploaded; verification stays in the keeper scripts. |
| `CLOUDFLARE_API_TOKEN` | Project secret | Checked deploy token; offline shape guard `cloudflare-api-token-shape`. |
| `CLOUDFLARE_ACC_ID` | Project secret | Cloudflare account id for the checked deploy. |
| `CLOUDFLARE_ACCESS_KEY_ID` | Project secret (reserved) | R2 S3 access key id; no R2 binding in the Worker. |
| `CLOUDFLARE_SECRET_ACCESS_KEY` | Project secret (reserved) | R2 S3 secret access key; no R2 binding in the Worker. |
| `CLOUDFLARE_S3_API_ENDPOINT` | Project secret (reserved) | R2 S3 endpoint; no R2 binding in the Worker. |
| `RELAY_KEEPER_TOKEN` | Relay Worker secret | Bearer token for the relay `/keeper` route; Cloud Brain does not bind it. |
| `RENDER_API_KEY` | Project secret (reserved) | No Render service in this Worker. |
| `SUPABASE_URL` | Var/secret | Supabase project URL for shared memory and money status. |
| `NEXT_PUBLIC_SUPABASE_URL` | Project secret | Root keeper alias; not read by the Worker. |
| `SUPABASE_SECRET_KEY` | Worker secret alias | Accepted by shared memory. |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker secret | Shared `brain_memory` writes and read-only money status. Required. |
| `SUPABASE_SERVICE_KEY` | Worker secret alias | Accepted by shared memory. |
| `SUPABASE_KEY` | Worker secret alias | Accepted by shared memory. |
| `SUPABASE_KEEPER_SCHEMA` | Project secret | Root keeper schema; not read by the Worker. |
| `BRAIN_TOKEN` | Worker secret | Bearer token for `/mcp`, `/fix-report`, `/_cron`, `/_heartbeat` and `/_lock`. Required; missing gives 503 `BRAIN_TOKEN_MISSING`. |
| `GEMINI_API_KEY` | Worker secret | Fallback fix writer (second provider after OpenRouter). Missing both keys gives 503 `GEMINI_API_KEY_MISSING`. |
| `GITHUB_TOKEN` | Worker secret | Repo reads, workflow dispatch. Missing gives 503 `GITHUB_TOKEN_MISSING`. |
| `OPENROUTER_API_KEY` | Worker secret | Fallback fix writer (tried first when set) and route `/api/model/fallback`; live-tested working 2026-12-23 2:23 PM PT. Optional upload. |
| `COINMARKETCAP_API_KEY` | Worker secret | CoinMarketCap ETH/USD route `/api/price/coinmarketcap`; live-tested working 2026-12-23 2:23 PM PT. Optional upload. |
| `CRYPTOCOMPARE_API_KEY` | Worker secret | CryptoCompare (CoinDesk Data API) ETH/USD route `/api/price/cryptocompare`; live-tested working 2026-12-23 2:23 PM PT. Optional upload. |

Vars in `wrangler.toml`: `GITHUB_REPO`, `SUPABASE_URL`, `NTFY_TOPIC`
(`chenzo-keeper-7f3a91bd`), `NTFY_URL`, `RELAY_URL` (the hourly relay check
uses `${RELAY_URL}/keeper` with no token and expects HTTP 401). Watch source: set `WATCH_SOURCE_URL`
(the 95-account watch JSON) or `WATCH_ACCOUNTS` (addresses read from Aave V3
mainnet via `ETH_RPC_URL`). With neither set, every tick reports FAILED, never
zero accounts.

## Shared memory

Run `cloud-brain/schema/brain_memory.sql` once in Supabase project
`cgahfflzotplqsanetbb` (SQL editor). Only `brain_memory` is writable in code.
Writes to `chain_trade_intents`, `fee_ledger`, `council_proposals` and
`queue_rows` throw `MONEY_TABLE_WRITE_REFUSED`.

## Deploy blockers (all must be set before deploy)

1. `CLOUDFLARE_API_TOKEN` saved in the block recovery project secrets
   (Settings -> Project settings -> Secrets). The checked deploy refuses
   loudly when it is missing or fails the offline `cloudflare-api-token-shape`
   guard.
2. Worker secrets: `GEMINI_API_KEY`, `BRAIN_TOKEN`, `GITHUB_TOKEN`,
   `SUPABASE_SERVICE_ROLE_KEY`. Each must be in the project secrets (the
   deploy uploads it over stdin) or already on the Worker.
   `OPENROUTER_API_KEY` is optional.
3. `cloud-brain/schema/brain_memory.sql` run once in Supabase project
   `cgahfflzotplqsanetbb`.
4. Watch source: set `WATCH_SOURCE_URL` (the 95-account watch JSON) or
   `WATCH_ACCOUNTS` (addresses read from Aave V3 mainnet via `ETH_RPC_URL`,
   default `https://ethereum-rpc.publicnode.com`). With neither set, every
   tick reports FAILED, never zero accounts. The checked deploy refuses
   loudly when it is missing.

The exact click order and links are in [`DEPLOY.md`](DEPLOY.md).

## Preflight (read-only)

```bash
npm run brain:preflight
```

`cloud-brain/scripts/preflight.ts` makes one read-only GET to Supabase table
`public.brain_memory` to check that it exists, and lists every missing secret
name. It prints names only, never values, and writes nothing. A missing table is
reported as `MISSING`; a failed read is reported as `FAILED`, never as missing
or empty. The preflight and shield proofs are in [VERIFY.md](VERIFY.md); the
audit records are [docs/audit/cloud-brain-guards-2026-12-19.md](../docs/audit/cloud-brain-guards-2026-12-19.md),
[docs/audit/cloud-brain-guards-recheck-2026-12-19.md](../docs/audit/cloud-brain-guards-recheck-2026-12-19.md)
and [docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](../docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md).

## Read-only provider routes

`GET /api/providers` lists every env name above with `set: true/false` and no
value, and adds `apis` plus `apiTable`: every API in the one shared route layer
(`src/api-routes.ts`) as READY, OFF (key missing) or FAILED with its last PT
read time. `GET /api/price/oneinch`, `GET /api/quote/uniswap`,
`GET /api/chain/arbitrum` and `GET /api/chain/solana` make one read-only paced
call each (1 request per second, under the documented 1inch, Uniswap and dRPC
limits). A missing secret is a loud 503 that names the missing env variable
only. No route echoes a key, an Authorization header or a full keyed URL. See
[docs/CLOUDFLARE.md](../docs/CLOUDFLARE.md) for the full map.

The three live-tested working API keys (2026-12-23 2:23 PM PT) have one probe
route each, all from `src/api-routes.ts` and all GET only:

- `GET /api/price/coinmarketcap`: CoinMarketCap ETH/USD with the key in the
  `X-CMC_PRO_API_KEY` header. OFF gives 503 `COINMARKETCAP_API_KEY_MISSING`;
  READY gives 200 with `priceUsd`, `readAt` and `readAtLosAngeles`; a failed
  read gives 502 `COINMARKETCAP_FAILED` with the reason.
- `GET /api/price/cryptocompare`: CryptoCompare through the CoinDesk Data API
  endpoint `https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD`
  with the key in the `x-api-key` header (canon X01-4, X02-2, X02-4). The old
  Min API is deprecated since November 2023 and is never called. OFF gives 503
  `CRYPTOCOMPARE_API_KEY_MISSING`; a failed read gives 502
  `CRYPTOCOMPARE_FAILED` with the reason and the canon note.
- `GET /api/model/fallback`: OpenRouter chat completion probe with the default
  fallback model. OFF gives 503 `OPENROUTER_API_KEY_MISSING`; READY gives 200;
  a failed read gives 502 `OPENROUTER_FAILED`.

The ten dead or refused APIs (the old key-file Etherscan key, BscScan,
SnowScan, Google, Circle, Alchemy, CoinGecko, 1inch, The Graph and Messari) are
always FAILED with the recorded live-test reason and their env names are never
read. `npm run api:routes` prints the route table in this workspace;
`npm run check:api-routes` fails when a dead API is READY or any key value is
printed.

## Checks

```bash
npm run brain:verify     # typecheck + 142 tests + mutation check (34 rules)
npx --yes wrangler@4 deploy --dry-run --config cloud-brain/wrangler.toml --outdir .dry-run
```

`brain:mutation` breaks each rule in `src/` and requires its test to fail.
The latest output is recorded in [`VERIFY.md`](VERIFY.md).

## Deploy

```bash
npm run brain:deploy
```

`npm run brain:deploy` first runs `cloud-brain/scripts/deploy-check.ts`. The
check refuses loudly with exit 1 and one `REFUSED: <NAME> is not set.` line for
each unset name among `CLOUDFLARE_API_TOKEN`, `GEMINI_API_KEY`, `BRAIN_TOKEN`,
`GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and the watch source
(`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`). It also checks the offline shape of
`CLOUDFLARE_API_TOKEN` with guard `cloudflare-api-token-shape`: 40 alphanumeric
characters, or `cfut_` or `cfat_` followed by 40 alphanumeric characters and
8 hex characters. Any other token is refused before any network call and the
value is never printed. It makes no network call and prints names only, never
values. Run `npm run brain:preflight` first to check the Supabase table and list
every missing name.

The checked deploy then refuses loudly when `CLOUDFLARE_API_TOKEN` is missing or
malformed or when a required Worker secret (`BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`,
`SUPABASE_SERVICE_ROLE_KEY`) or watch source is missing both in the project
environment and on the Worker. It uploads secrets from the environment over
stdin, deploys, checks the Worker secret names and watch source again and
checks `/api/status`. It never prints a key: all output is scrubbed before it is
shown.

The exact button order and links are in [`DEPLOY.md`](DEPLOY.md).

The Gemini key must be added by Chenzo as a Worker secret or as a project
secret before the deploy can pass its secret check.
