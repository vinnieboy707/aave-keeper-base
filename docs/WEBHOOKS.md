# Keeper webhooks

One JSON event leaves the keeper, one short message reaches Chenzo's phone. This
page is the whole contract: the URL, the token name, the event list, the limits,
and the one-line command that proves it.

The path reports only. It cannot sign, send, approve or move money, and a test
proves it (`tests/webhook.test.ts`, `deploy/relay/keeper-webhook.test.mjs`).

## The URL

| Where | Value |
| --- | --- |
| Route | `https://honeycomb-relay.chronos707.workers.dev/keeper` |
| Method | `POST` |
| Auth | `Authorization: Bearer <RELAY_TOKEN>` in the header only; a query token is refused |
| Phone topic | ntfy topic `chenzo-keeper-7f3a91bd` (set on the relay as `NTFY_TOPIC`) |

The token is the Cloudflare Worker secret `RELAY_TOKEN`. The keeper reads the
same value from **`KEEPER_WEBHOOK_TOKEN`**, so the token value lives in the
secret store, never in this file, a commit or a log.

## The keeper side

```bash
npm test
```

The keeper needs two variables, set together or neither:

| Variable | Meaning |
| --- | --- |
| `KEEPER_WEBHOOK_URL` | The route above |
| `KEEPER_WEBHOOK_TOKEN` | The relay's `RELAY_TOKEN` value |
| `KEEPER_WEBHOOK_DEDUPE_MS` | Optional. Default `600000` (ten minutes) |
| `KEEPER_WEBHOOK_MAX_PER_HOUR` | Optional. Default `20` events from this host |

A half-configured pair throws at startup, the same way the Telegram pair does in
`src/alerts.ts`. A missing pair is not fatal: the keeper logs `webhook not
configured` for each event it would have sent.

```ts
import { createKeeperWebhook, notifyKeeper, webhookConfigFromEnv } from './webhook.js';

const hooks = createKeeperWebhook(webhookConfigFromEnv());
notifyKeeper(hooks, { kind: 'revert', subject: 'swap leg', detail: 'gas 412000 > cap' });
```

`notifyKeeper` returns at once. `send` returns a result instead of throwing, uses
a 2.5 second timeout, and writes every refusal and failure to the keeper log at
`error` or `warn`. No empty `catch` exists in this path.

## Where the keeper calls it

One call per event, all in `src/keeper.ts`, none of them awaited:

| Event | Where |
| --- | --- |
| `keeper_restart` | At startup, beside the "keeper started" alert |
| `health_read_failed` | In `collect`: an account read threw, so that read is a FAILED read |
| `revert` | In `confirm`: `receipt.status !== 'success'` |
| `gas_problem` | In `actOn`: the gas price could not be read, so the tick does not act |
| `liquidation_found` | In `actOn`: a candidate passed policy, at the same throttled point as the CANDIDATE log line |
| `optimal_range` | In the price hook alert: an account crossed into the optimal range (once per account per 12 h) |
| `balance_problem` | In `actOn`: the payout balance could not be read, so the send is refused |
| `send_refused` | In `broadcast`: the caps check refused the send before signing; and in the price hook refusal path: a hook-triggered send was refused |
| `liquidation_sent` | After `appendAudit({ event: 'sent' })`: a hash exists, so the transaction was broadcast |
| `keeper_down` | At both stop points, `--once` and the end of the loop |

`tests/keeper-webhook-wiring.test.ts` pins the count at eleven calls for ten
events, refuses an `await notifyKeeper`, and proves the call returns while the
send is still pending.

## The events

| Event | When it fires |
| --- | --- |
| `liquidation_found` | A liquidatable position crossed the line |
| `optimal_range` | A price tick put a watched account in the optimal range: health at or below 1.00, with debt, a route and net at or above the floor |
| `liquidation_sent` | A liquidation transaction was broadcast |
| `send_refused` | A guard refused the send, with its code as the subject |
| `revert` | A transaction or a simulation reverted |
| `gas_problem` | Gas above the ceiling, or gas left below the floor |
| `balance_problem` | The operator balance is below the amount plus gas |
| `health_read_failed` | A health or balance read failed; a failed read is never zero |
| `keeper_down` | The loop stopped, or the heartbeat went stale |
| `keeper_restart` | The supervisor started the keeper again |

Any other name is refused by both ends. An event that carries an action field
(`action`, `send`, `sign`, `calldata`, `tx`, `privateKey`, ...) is refused and
nothing is sent or pushed: the webhook reports, the keeper trades.

## The message

One line, 300 characters at most on the keeper and 400 at the relay:

```text
[KEEPER] REVERT: swap leg (gas 412000 > cap 350000)
```

The relay sends it unchanged with the title `aave-keeper-base: <event>`, high
priority for a send, a refusal, a revert, a gas or balance problem, a failed
health read, an optimal-range crossing and a keeper that is down.

## The limits

| Limit | Keeper | Relay |
| --- | --- | --- |
| Dedupe | One event per `kind + subject` per ten minutes | One message per `key` per hour |
| Flood | 20 events per hour, then dropped and logged once | 60 messages per hour, then `429` |
| Timeout | 2.5 seconds, then the send is abandoned | The ntfy call has the Worker's own timeout |

The relay writes its hour counter and its dedupe mark only after the phone
answered, so a failed push is not remembered as a delivered message. A failed
push answers `502` and the keeper logs it.

## The one-line curl

```bash
curl -sS -X POST https://honeycomb-relay.chronos707.workers.dev/keeper -H "authorization: Bearer $RELAY_TOKEN" -H "content-type: application/json" -d '{"event":"keeper_restart","text":"[KEEPER] test: webhook path","key":"webhook-test"}'
```

Run it on the phone with `RELAY_TOKEN` already exported in that shell, once the
route is deployed. It answers
`{"ok":true,"pushed":"sent",...}` and the phone shows
`[KEEPER] test: webhook path`. The same command without the header answers
`401 {"ok":false,"error":"bad or missing token"}`.

## What is live and what is not

Measured on 14 December 2026 against `https://honeycomb-relay.chronos707.workers.dev`:

| Probe | Answer | Meaning |
| --- | --- | --- |
| `GET /health` | `200 {"ok":true}` | The relay is up |
| `POST /note` with no token | `401 bad or missing token` | The route exists and checks the token |
| `GET /latest` with no token | `401 bad or missing token` | The route exists and checks the token |
| `POST /alert` with no token | `404 not found` | Not in the deployed build |
| `POST /heartbeat` with no token | `404 not found` | Not in the deployed build |
| `GET /stats`, `GET /candles` | `404 not found` | Not in the deployed build |
| `POST /keeper` with no token | `404 not found` | This route, not deployed |

The source in `honeycomb-mcp-server/relay-worker` has more routes than the
worker that is answering today: `/alert` (which already pushes to `NTFY_TOPIC`
with a one-hour dedupe key), `/reply`, `/heartbeat`, `/notes`, `/stats`,
`/candles`, `/ai` and `/embed` are all in the tree and none of them are live.
A deploy of that tree is therefore a change of more than this route. Chenzo
should decide whether to ship the whole tree or only the keeper route.

The relay's token was not present in the workspace where this was built, so
the authenticated POST in the proof table below was run against the route
exactly as written, served locally, not against the live worker. A live
authenticated POST needs `RELAY_TOKEN`, which is a Cloudflare Worker secret and
is not in this repo, this workspace or this page.

The `/keeper` route and its flood limit are in `deploy/relay/keeper-webhook.js`
and are **not deployed**. They need two lines in
`honeycomb-mcp-server/relay-worker/src/index.js` and one deploy:

```js
import { keeperWebhook } from "./keeper-webhook.js";
```

```js
if (path === "/keeper" && req.method === "POST") return keeperWebhook(req, env);
```

Then `npx wrangler deploy` from `relay-worker/`, with `RELAY_TOKEN` already set as
a Worker secret and `NTFY_TOPIC=chenzo-keeper-7f3a91bd` as a Worker variable. The
deploy is Chenzo's to run; the copy in this repo is the reviewed source.

Until that deploy the keeper webhook has nowhere live to go: `/keeper` and
`/alert` are both absent from the deployed worker. Pointing `KEEPER_WEBHOOK_URL`
at `/alert` after a deploy of the current tree works, but the flood limit is then
the keeper's alone. That is a fallback, not the design.

## Proof

| What | How |
| --- | --- |
| The keeper refuses an event that asks for a send | `tests/webhook.test.ts`: each of six action shapes is refused and `fetch` is never called |
| A failed send is loud and never thrown | `tests/webhook.test.ts`: HTTP 500 and a hanging relay each return a code and write an `error` line |
| The loop cannot be held | `tests/webhook.test.ts`: `notifyKeeper` returns `undefined` while the send is still pending |
| One fault rings once | `tests/webhook.test.ts` and `deploy/relay/keeper-webhook.test.mjs` |
| The phone cannot be flooded | Both: `rate_limited` at 20 on the keeper, `429` at 60 on the relay |
| The route checks the token | `deploy/relay/keeper-webhook.test.mjs`: no header, a wrong header, a query token, and a relay with no `RELAY_TOKEN` |
| The module cannot sign | `tests/webhook.test.ts`: a source scan of `src/webhook.ts` for `viem`, `signTransaction`, `sendRawTransaction`, `writeContract` |

Run them with `npm test` and `npm run test:relay`.
