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
| Status | Live in the relay (Worker version `79c87355`) |
| Auth | The keeper sends the token only as `Authorization: Bearer <token>`. The relay rejects a missing or wrong token with `401` |
| Relay token env | `RELAY_KEEPER_TOKEN` in the live Worker and `RELAY_KEEPER_TOKEN` in the reference module (`deploy/relay/keeper-webhook.js:104`); `RELAY_KEEPER_TOKEN` is the keeper's primary env name and old `KEEPER_WEBHOOK_TOKEN` is a fallback only |
| Live probe | 2026-12-17 05:56:39 UTC: GET and POST without a token answered `401 {"ok":false,"error":"bad or missing token"}` |
| Phone topic | ntfy topic `chenzo-keeper-7f3a91bd` (set on the relay as `NTFY_TOPIC`) |

The keeper reads `KEEPER_WEBHOOK_URL` and the token in `src/webhook.ts` and sends
the token only as `Authorization: Bearer <token>`. One name is the single truth:
`RELAY_KEEPER_TOKEN`. It is the keeper's primary env name, the Cloudflare Worker
secret in the live relay and the env name in the reference module
`deploy/relay/keeper-webhook.js:104`. The old keeper name `KEEPER_WEBHOOK_TOKEN`
still works as a fallback, and `tests/env-names.test.ts` proves the fallback.
The token value lives in the secret store, never in this file, a commit or a log.

## The keeper side

```bash
npm test
```

The phone keeper reads these settings:

| Variable | Value |
| --- | --- |
| `KEEPER_WEBHOOK_URL` | `https://honeycomb-relay.chronos707.workers.dev/keeper` |
| `RELAY_KEEPER_TOKEN` | The relay's `RELAY_KEEPER_TOKEN` secret value (Chenzo's exact secret name). The keeper sends it as `Authorization: Bearer <token>`. The old name `KEEPER_WEBHOOK_TOKEN` is accepted as a fallback |
| `KEEPER_WEBHOOK_DEDUPE_MS` | Optional. Default `600000` (ten minutes) |
| `KEEPER_WEBHOOK_MAX_PER_HOUR` | Optional. Default `20` events from this host |

Set `KEEPER_WEBHOOK_URL` and `RELAY_KEEPER_TOKEN` (or the old fallback `KEEPER_WEBHOOK_TOKEN`) together or neither.

A half-configured pair throws at startup, the same way the Telegram pair does in
`src/alerts.ts`. A missing pair is not fatal: the keeper logs `webhook not
configured` for each event it would have sent.

A missing `KEEPER_WEBHOOK_URL` or `RELAY_KEEPER_TOKEN` logs a loud warning at
startup and in preflight, saying alerts will not reach the phone. It does not
block a send.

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
| `gas_problem` | In `actOn`: the gas price could not be read, so the tick does not act. In `bidFor`: no ETH price could be read, so the send is refused as `eth_usd_unavailable` |
| `liquidation_found` | In `actOn`: a candidate passed policy, at the same throttled point as the CANDIDATE log line |
| `optimal_range` | In the price hook alert: an account crossed into the optimal range (once per account per 12 h) |
| `health_warning` | In `screen`, the price hook account read, and the priority head fast path (`onHealth` in `src/triggers.ts` wired through `src/index.ts`): every watchlist account has a webhook entry; when health exactly equals `1.05`, `1.02` or `1.00` at the collateral token's decimals (once per account per threshold until health leaves it) |
| `balance_problem` | In `actOn`: the payout balance or the contract owner the payout is checked against could not be read, so the send is refused. In `bidFor`: the operator balance could not be read, or it leaves no gas headroom above the reserve (`balanceShort`), so the send is refused |
| `send_refused` | In `broadcast`: the caps check refused the send before signing; and in the price hook refusal path: a hook-triggered send was refused |
| `liquidation_sent` | After `appendAudit({ event: 'sent' })`: a hash exists, so the transaction was broadcast |
| `keeper_down` | At both stop points, `--once` and the end of the loop |

`tests/keeper-webhook-wiring.test.ts` pins the count at sixteen calls for eleven
events, refuses an `await notifyKeeper`, proves the call returns while the
send is still pending, and guards a loud outcome for every failure path.

## The events

| Event | When it fires |
| --- | --- |
| `liquidation_found` | A liquidatable position crossed the line |
| `optimal_range` | A price tick put a watched account in the optimal range: health at or below 1.00, with debt, a route and net at or above the floor |
| `health_warning` | Every watchlist account has a webhook entry. Health is computed in bigint base-currency units and compared with thresholds scaled to the collateral token's decimals, read from the token's `decimals()`; the trigger fires only when health exactly equals `1.05`, `1.02` or `1.00` at those decimals, once per account per threshold, and leaving the exact value resets it. It prints the health value with the collateral token's decimals (all of them, up to 18), the exact threshold, debt USD, collateral token and decimals, debt asset, block number and America/Los_Angeles time; no value is rounded or shortened |
| `liquidation_sent` | A liquidation transaction was broadcast |
| `send_refused` | A guard refused the send, with its code as the subject |
| `revert` | A transaction or a simulation reverted |
| `gas_problem` | Gas above the ceiling, or gas left below the floor |
| `balance_problem` | The operator balance is below the amount plus gas |
| `health_read_failed` | A health or balance read failed; a failed read is never zero |
| `keeper_down` | The loop stopped, or the heartbeat went stale |
| `keeper_restart` | The supervisor started the keeper again |

`health_warning` reports only and never blocks a send. It is pushed by the relay at high phone priority; the phone line starts with `health warning`, the account, the exact threshold, health printed with the collateral token's decimals (all of them, up to 18), and the exact fields are carried at the top level of the JSON body: account, chain id, health decimal and raw scaled integer, collateral token and decimals, debt USD and debt asset, threshold, block number and America/Los_Angeles time.

Any other name is refused by both ends. An event that carries an action field
(`action`, `send`, `sign`, `calldata`, `tx`, `privateKey`, ...) is refused and
nothing is sent or pushed: the webhook reports, the keeper trades.

## The message

One line, 300 characters at most on the keeper and 400 at the relay:

```text
[KEEPER] REVERT: swap leg (gas 412000 > cap 350000)
```

The relay sends it unchanged with the title `aave-keeper-base: <event>`, high
priority for `liquidation_sent`, `send_refused`, `revert`, `gas_problem`,
`balance_problem`, `health_read_failed`, `health_warning`, `optimal_range` and
`keeper_down`.

## The limits

| Limit | Keeper | Relay |
| --- | --- | --- |
| Dedupe | One event per `kind + subject` per ten minutes | One message per `key` per hour |
| Flood | 20 events per hour, then dropped and logged once | 60 messages per hour, then `429` |
| Timeout | 2.5 seconds, then the send is abandoned | The ntfy call has the Worker's own timeout |

The relay writes its hour counter and its dedupe mark only after the phone
answered, so a failed push is not remembered as a delivered message. A failed
push answers `502` and the keeper logs it.

## Push, not poll

A poll asks "did anything change?" on a clock and pays for every tick. A push
says what changed. The lane is `src/triggers.ts`; the five events, their accounts
and the blind rule are `src/push-lane.ts`.

| Rule | What it means |
| --- | --- |
| One connection | `newHeads`, the oracle's logs and one `logs` subscription filtered to the five Pool events share one socket. Never one socket per account |
| Five events | `Borrow`, `Repay`, `Withdraw`, `LiquidationCall`, `Supply` on the pool. One topic filter, five topics |
| Whose position moved | `onBehalfOf` for `Borrow` and `Supply`; `user` for `Repay`, `Withdraw` and `LiquidationCall` |
| Any other log | Refused by name and logged (`pool log refused (not_a_pool_event: ...)`), never decoded as a liquidation |
| Reconnect | 1 s, 2 s, 4 s, up to 60 s. A dropped socket is one line a minute, not one per attempt |
| Heartbeat | One `eth_blockNumber` on the same socket every 15 s, so silence is evidence and not a guess |
| Blind | No frame for 45 s: the keeper logs `watch BLIND`, writes an `event: "blind"` audit row (at most once per 30 s) and marks the pass and the sweep `watch: FAILED` |
| Backpressure | A head that arrives while a read is in flight is folded into the newest one; the count is reported, so no backlog builds |
| Floor | 2 s while the lane is live, the configured `POLL_MS` while it is not. A dead socket costs latency, not coverage |

The falling edge is the point: a dead socket and a market with nothing to take
must never produce the same line. `watchStatus` builds both lines and
`tests/push-lane.test.ts` fails if a blind pass can be read as a quiet one.

### Every loop, and what drives it

`POLL_MS` 100, `ORACLE_POLL_MS` 100, `SWEEP_MS` 15,000, `REFRESH_MS` 600,000,
`HOT_MAX` 64, Base block time 200 ms (5 heads a second).

| Loop | Trigger before | Calls per hour before | Trigger after | Calls per hour after | Why |
| --- | --- | --- | --- | --- | --- |
| Watchlist re-read | 100 ms timer | 36,000 passes × up to 64 account reads = up to 2,304,000 | Pushed head, crossing or pool event; one Multicall3 covers every hot account | 18,000 head reads at most, and 1 call for N accounts; 1,800 floor passes | One call for N accounts instead of one call per account per tick |
| Oracle price read | 100 ms timer | 36,000 | Once per pushed head, **inside the head's own Multicall3** (15 `getAssetPrice` rows after the account rows) | 0 extra requests | A block is one call, not two: the prices ride the read the head already needs |
| Full sweep | 15 s timer | 240 × N borrower reads | **Kept**, 15 s timer | 240 × N | Full coverage. 10 of 13 Base price sources emit no event (`src/oracle-feed.ts`), so a price can put an untracked account under 1.0 with no pool event and no head crossing |
| Borrower index | 600 s timer | 6 × (1 + 1) = 12 | **Kept** | 12 | A historical `eth_getLogs` backfill; a push only sees new blocks |
| Tip shelf | 6 s timer | 600 × 20 block bodies = 12,000 | **Kept**, 6 s timer; block number from the socket | 12,000 block bodies, 0 `eth_blockNumber` | It needs 20 landed blocks with their transactions. A head push carries one block, so a push cannot replace it |
| Outstanding-bid aging | 2 s `eth_blockNumber` | 1,800 | The pushed head | 0 | The socket already delivered the number |
| Heartbeat file | 5 s | 720 local writes, 0 RPC | **Kept** | 720 local writes | Not RPC |
| "keeper alive" alert | 6 h | 1 API POST | **Kept** | 1 API POST | The liveness proof itself |
| `npm run watch` | 5 s poll floor beside the socket | 720 × 3 = 2,160 | **Kept** | 2,160, one-shot tool | It exists to measure the socket's worth, so its poll is the control |
| `npm run feed` | `watchContractEvent` over HTTP every 2 s per pool | up to 10,800 | **Kept**, one-shot tool | up to 10,800 | A measurement tool, not the keeper path; converting it is a separate change |
| `npm run headstart` | 1 s event poll | 3,600 + sweep | **Kept**, one-shot tool | 3,600 + sweep | A measurement run; its floor is part of the result |
| Relay `/keeper` | Request-driven | 0 idle | **Kept** | 0 idle | No timer exists |
| Phone start script | `while true; do node dist/index.js; sleep 10; done` | 0 chain calls | **Kept** | 0 chain calls | It restarts a process; it polls nothing |

### Measured

Sixty-second windows on Base mainnet (chain id 8453), publicnode for both HTTP
and `wss`, `DRY_RUN=true`, `POLL_MS=100`, `ORACLE_POLL_MS=100`, sweeps and index
refreshes off so the window measures the fast path only. Counted by wrapping
`fetch` and the socket's `send` in an uncommitted harness. A call is one JSON-RPC
request; a subscription counts once; a head frame counts zero.

Both runs of each pair used the same window, the same chain and the same index
window; only the transport differs.

| Run | Window | Calls (n) | Calls per hour | Multicall3 (n) | Heads (n) | Head to price read |
| --- | --- | --- | --- | --- | --- | --- |
| Timer path, `SCAN_BLOCKS=2000` | 60.51 s | 711 | 42,303 | 498 | 0 (no socket) | not measured, timer path |
| Push lane, prices in the head call, `SCAN_BLOCKS=2000` | 60.56 s | **518** | **30,792** | 307 | 298 | n=298, median 1 ms, p95 11 ms, max 292 ms |
| Timer path, `SCAN_BLOCKS=20000`, `MAX_BORROWERS=200` | 60.47 s | 798 | 47,505 | 585 | 0 | not measured, timer path |
| Push lane, prices in the head call, `SCAN_BLOCKS=20000`, `MAX_BORROWERS=200` | 60.48 s | **550** | **32,736** | 339 | 297 | n=297, median 1 ms, p95 73 ms, max 534 ms |

What the numbers say:

- **The total falls by 27% and 31%.** 711 to 518 calls (`-27.1%`) and 798 to 550
  (`-31.1%`); per hour, 42,303 to 30,792 and 47,505 to 32,736.
- **One block is one call.** Multicall3 requests fall 585 to 339 (`-42%`): 339
  calls for 297 heads, and those calls carry the 15 prices **and** every hot
  account. The price read adds no request of its own.
- **This is what made the lane pay.** Before the prices moved into the head call,
  the same two runs measured 843 to 848 calls (`+0.6%`): the price timer halved
  and the separate head read spent the saving. Merging them is the change.
- **What is left is the shelf.** The 20-block tip shelf is 200 of the 550 calls
  (`36%`) because it needs landed transactions from 20 blocks. `eth_feeHistory`
  returns base fees and tip percentiles in one call and is the next candidate; it
  changes a bid decision, so it is not in this change.
- **Latency is kept.** From a head frame to the price read: median 1 ms, p95
  11 ms in the first pair and 73 ms in the second, n=298 and n=297, at about
  17,700 heads an hour.
- **The per-account term is still code-derived, not measured.** Both windows had
  almost no account under 1.2 health factor, so the timer path's per-account reads
  were near zero here. At 64 hot accounts and 10 ticks a second the timer path
  asks for up to 2,304,000 reads an hour; the lane asks for 18,000, one per head
  for all 64.

Live evidence, same day: a 45 s window at 17,579 heads an hour decoded `Borrow` at
block 70,172,938, `Repay` and `Withdraw` at 70,172,858, and `Supply` at 70,172,868
and 70,172,938, with **0 refusals**, and pushed each account into the hot list.
The first two drafts of the `Supply` signature were refused by the chain itself
(five topics expected, four received; then three expected, four received), which
is how `src/push-lane.ts` came to index `reserve`, `user` and `onBehalfOf` and
leave `referralCode` in the data.

Reproduce it with `npm test` for the rules; the harness is a throwaway and is not
in the tree.

## The one-line curl

```bash
curl -sS -X POST https://honeycomb-relay.chronos707.workers.dev/keeper -H "authorization: Bearer $RELAY_KEEPER_TOKEN" -H "content-type: application/json" -d '{"event":"keeper_restart","text":"[KEEPER] test: webhook path","key":"webhook-test"}'
```

Run it on the phone with `RELAY_KEEPER_TOKEN` set to the relay's
`RELAY_KEEPER_TOKEN` secret value. The route is live in Worker version `79c87355`. A
valid event with the token answers `{"ok":true,"pushed":"sent",...}` when
`NTFY_TOPIC` is set, and the phone shows `[KEEPER] test: webhook path`. The same
command without the header answers
`401 {"ok":false,"error":"bad or missing token"}`.

## What is live

`POST /keeper` is live in the relay, Worker version `79c87355`, at
`https://honeycomb-relay.chronos707.workers.dev/keeper`.

| Check | Result |
| --- | --- |
| `POST /keeper` with no token | `401 {"ok":false,"error":"bad or missing token"}` |
| `POST /keeper` with the `RELAY_KEEPER_TOKEN` value | Passes the token check and validates the event |

The live Worker source is `honeycomb-mcp-server/relay-worker/src/index.js`
outside this repository. It guards `POST /keeper` with the relay secret. The
single correct name for that secret is `RELAY_KEEPER_TOKEN`. The phone keeper
sends `RELAY_KEEPER_TOKEN` (or the old fallback `KEEPER_WEBHOOK_TOKEN`), set to
the same value, only as `Authorization: Bearer`. Chenzo must set the Cloudflare
Worker secret `RELAY_KEEPER_TOKEN` and the project secret `RELAY_KEEPER_TOKEN`.

The reference module in `deploy/relay/keeper-webhook.js` and its test remain the
reviewed source for the event rules, dedupe key, flood limit and phone push.

## Proof

| What | How |
| --- | --- |
| The keeper refuses an event that asks for a send | `tests/webhook.test.ts`: each of six action shapes is refused and `fetch` is never called |
| A failed send is loud and never thrown | `tests/webhook.test.ts`: HTTP 500 and a hanging relay each return a code and write an `error` line |
| The loop cannot be held | `tests/webhook.test.ts`: `notifyKeeper` returns `undefined` while the send is still pending |
| One fault rings once | `tests/webhook.test.ts` and `deploy/relay/keeper-webhook.test.mjs` |
| The phone cannot be flooded | Both: `rate_limited` at 20 on the keeper, `429` at 60 on the relay |
| The route checks the token | `deploy/relay/keeper-webhook.test.mjs`: right, wrong and missing bearer token, and a query token refused; `src/webhook.ts` sends `Authorization: Bearer` only |
| The module cannot sign | `tests/webhook.test.ts`: a source scan of `src/webhook.ts` for `viem`, `signTransaction`, `sendRawTransaction`, `writeContract` |

Run them with `npm test` and `npm run test:relay`.

| What | How |
| --- | --- |
| The five pool events, and whose account each names | `tests/push-lane.test.ts`: fixtures for all five, with the caller set to a different address than the debtor |
| A log the lane does not name is refused, not decoded | `tests/push-lane.test.ts`: an unknown topic answers `not_a_pool_event` and the runner logs it once |
| One socket, one topic filter | `tests/push-lane.test.ts`: three subscriptions on one socket, the pool filter carries all five topics |
| A dead socket cannot look like a quiet market | `tests/push-lane.test.ts`: `watchStatus` marks a blind pass `FAILED`, and the keeper source is scanned for the guard before the quiet line |
| The heartbeat makes silence evidence | `tests/push-lane.test.ts`: 60 s of silence turns the lane `blind`, closes the socket and logs `push BLIND` |
| Backpressure folds heads, not queues them | `tests/push-lane.test.ts`: two heads during one read give two reads and `coalesced: 2` |
| The lane cannot sign | `tests/push-lane.test.ts`: a source scan of `src/push-lane.ts` and `src/webhook.ts` |
| One block costs one call | `tests/head-prices.test.ts`: two accounts and 15 prices make one `aggregate3`, an empty watchlist still reads prices, and a failed or zero price row is dropped, never stored as zero |
| The price watch takes a reading, not a new read | `tests/head-prices.test.ts`: `observe` moves the price with no RPC call, and the keeper uses the head prices with a read only as the fallback |
