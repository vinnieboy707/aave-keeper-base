<!-- living-doc: doc=endpoints edition=dd8dabd66fd1 commit=78bf7e67 date=2026-12-31 -->
# Endpoints — HTTP routes, methods, auth and response shapes

Purpose: List every HTTP route in the Cloud Brain Worker, relay and dashboard with its method, auth and response shape.

Edition: commit 78bf7e67 | date 2026-12-31 | edition dd8dabd66fd1

Response shapes are read from the handler source. All JSON errors in the Cloud Brain and relay carry a named error code; the Worker refuses unknown paths with HTTP 404 `NOT_FOUND`.

## Cloud Brain Worker routes (`cloud-brain/src/worker.ts`)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Route | Method | Auth | Caller |
| --- | --- | --- | --- |
| `/mcp` | GET/POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` |
| `/` | GET | none | `cloud-brain/src/worker.ts` |
| `/status` | GET | none | `cloud-brain/src/worker.ts` |
| `/api/status` | GET | none | `cloud-brain/src/worker.ts` |
| `/_heartbeat` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` |
| `/api/heartbeat` | GET | none | `cloud-brain/src/worker.ts` |
| `/_cron` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` |
| `/fix-report` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` |
| `/_lock` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts (Durable Object)` |

Response shapes: `/` and `/status` return HTML status page; `/api/status` returns JSON summary; `/mcp` handles MCP JSON-RPC `initialize`, `ping`, `tools/list`, `tools/call`; `/_heartbeat` writes {ok, ...}; `/api/heartbeat` returns heartbeat JSON or HTTP 502; `/_cron` returns CronRunResult; `/fix-report` returns record_fix result; `/_lock` handles send-lock acquire/release/check.

## Cloud Brain provider routes (`cloud-brain/src/providers.ts`)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Route | Method | Auth | Caller |
| --- | --- | --- | --- |
| `/api/providers` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/price/oneinch` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/quote/uniswap` | GET/POST per handler | none | `cloud-brain/src/providers.ts` |
| `/api/chain/arbitrum` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/chain/solana` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/price/coinmarketcap` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/price/cryptocompare` | GET | none | `cloud-brain/src/providers.ts` |
| `/api/model/fallback` | GET | none | `cloud-brain/src/providers.ts` |

## Relay routes (`deploy/relay/`)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Route | Method | Auth | Caller | In relayFetch dispatch |
| --- | --- | --- | --- | --- |
| `/keeper` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/keeper-webhook.js` | yes |
| `/status` | GET | none | `deploy/relay/keeper-webhook.js` | yes |
| `/errors` | GET | Bearer RELAY_TOKEN | `deploy/relay/errors-route.js` | yes |
| `/price` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/price-webhook.js` | yes |
| `/agent` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/agent-webhook.js` | no |

Response shapes: `/keeper` returns {ok, deduped, pushed, event, text, ts, count, limit} or {ok:false, error} with 400/401/405/429/502/503; `/status` returns {ok, service, route, readOnly, routes}; `/errors` returns rows from `public.error_log` (fallback `public.cell_log`) or {ok:false, error}; `/price` returns {ok, route, event} or refusal; `/agent` returns accepted recipients or refusal, report-only.

## Dashboard routes (`scripts/serve.ts`)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Route | Method | Auth | Caller |
| --- | --- | --- | --- |
| `/login` | GET | none or login form | `scripts/serve.ts` |
| `/login` | POST | none or login form | `scripts/serve.ts` |
| `/logout` | POST | session cookie after /login | `scripts/serve.ts` |
| `/` | GET | session cookie after /login | `scripts/serve.ts` |
| `/api/status` | GET | session cookie after /login | `scripts/serve.ts` |
| `/api/overview` | GET | session cookie after /login | `scripts/serve.ts` |
| `/api/journal` | GET | session cookie after /login | `scripts/serve.ts` |
| `/healthz` | GET | none or login form | `scripts/serve.ts` |

Dashboard responses: HTML pages for `/`, `/login`; `/api/status`, `/api/overview`, `/api/journal` return JSON; `/healthz` returns a health JSON. No write route exists except session login/logout.
