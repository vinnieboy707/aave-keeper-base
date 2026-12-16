# The keeper's four head triggers

[← docs map](INDEX.md)

The keeper used to look at the chain on a timer. On Ethereum mainnet a block is
12 seconds, so a timer is up to 12 seconds late. These four triggers make it look
when something happens. They decide **what to look at and when**. None of them
signs or sends: the existing send path is still the only sender.

Each trigger has its own switch. Off means the old polling path runs, not that
the keeper stops.

| Trigger | Switch | Default |
| --- | --- | --- |
| Socket head | `TRIGGER_SOCKET` | `true` |
| Multicall read | `TRIGGER_MULTICALL` | `true` |
| Oracle `AnswerUpdated` | `TRIGGER_ORACLE` | `true` |
| Rival `LiquidationCall` | `TRIGGER_RIVAL` | `true` |

## 1. Socket head

The keeper subscribes to `newHeads` over the websocket of its own RPC endpoint.
The baked phone env on chain 1 uses `wss://eth.drpc.org`; when no `WS_RPC_URL`
is set, the first HTTP endpoint's wss twin is derived. The HTTP endpoint is still
there: the keeper's own reads use it, and the socket only decides when to look.

The arrival time of every head is recorded (`seenAt`, milliseconds since the
epoch) so the read can be timed against it. A socket that closes or errors is
not fatal: the runner reconnects after 1 s, 2 s, 4 s, and so on, up to 60
seconds. The dRPC key is not used: it is rejected today.

## 2. Multicall read in the head block

On every head, one `eth_call` to Multicall3 `0xcA11…CA11` reads
`getUserAccountData` for every
watched account, with `aggregate3` and the head block number as the block tag.
It is one call, never a loop of single calls.

A failed multicall is reported as `FAILED` with its error and the head is
skipped. It is never recorded as zero accounts, and zero hot accounts is a
different report.

Per head the keeper logs the block, how many accounts it read, how many are hot,
and how long the read took in milliseconds. The milliseconds are taken from the
clock around the call, not estimated.

## 3. Oracle `AnswerUpdated`

The keeper subscribes to logs from the Aave oracle
`0x54586bE62E3c3580375aE3723C145253060Ca0C2`. When an asset's price source
updates, the log says which asset moved, and only the accounts that hold that
asset are re-read. The log says who to ask about; the multicall says who
crossed.

One honest limit: on chain 1 the oracle's sources are aggregators, and the
oracle emits `AssetSourceUpdated` when an asset is wired to a source. The runner
reads that log to name the asset, then re-reads its holders. A price log that
cannot be tied to an asset is ignored rather than guessed.

## 4. Rival `LiquidationCall`

The keeper subscribes to logs from the pool
`0x87870Bca3FfD6335C3F4ce8392D69350B4fA4E2`. When a rival wins an account, the
keeper:

- marks the account taken at that block;
- drops it from the hot list, so the next head does not read it;
- logs the rival's address, the transaction hash, its gas price and the profit
  it took at the pool's bonus rate (`seized × bonusBps / (10000 + bonusBps)`).

Every one of these is also written to `logs/missed-opportunities.jsonl`, one
JSON line each. That file is the missed-opportunity record the dashboard reads.
A gas price that could not be read is written as `null`, never as zero.

## What one head costs

| Work | RPC calls |
| --- | --- |
| New head over the socket | 0 HTTP calls (one socket frame) |
| Account data for every watched account and every reserve price | **1** `eth_call` to Multicall3 |
| Oracle log that names an asset | 0 (it arrives on the socket) |
| Rival log | 1 `eth_getTransactionByHash` for its gas price |

So a head costs **one** call, plus one per rival take. The subscriptions cost
nothing per head. The keeper's own send path and its reserve reads are unchanged
and are not counted here.

## What happens when one fails

| Failure | What the keeper does |
| --- | --- |
| Socket cannot open, closes or errors | Logs it, reconnects with backoff, HTTP reads carry on |
| Multicall fails | Reports `FAILED` with the error, skips the head, never reads it as zero |
| Log read fails | Report `FAILED` for that subscription; the socket reconnects |
| Oracle log names no asset | Ignored; the next head still reads every hot account |
| Rival transaction read fails | The record keeps `gasPriceGwei: null`, never `0` |
| Any trigger switched off | That path is off and the polling path runs |

## What is not built yet

The trigger reports are logged and written, and the account a rival takes is
removed from the shared hot list. Feeding a crossing into the keeper's own hot
list is the next step: today the keeper's hot pass still reads on its own
schedule, with the trigger reports as the measurement of how far behind that
schedule is.

## The hot list the triggers write

There is one hot list, `HotList` in `src/hot-list.ts`. The sweep, the head read
and the oracle read all write to it, and the keeper's fast pass reads it. An
entry carries the block it was read at and the millisecond this host saw it.

- A crossing (health at or below `ARM_HEALTH_FACTOR`) is pushed with the head
  block, and the keeper is woken at once. Its next pass reads that account at
  that block, not at the next timer tick.
- An oracle move re-reads the watched accounts at the log's block and pushes the
  crossings, so a price move is a hot entry in the block it happened.
- A rival `LiquidationCall` at block N removes the account and blocks any push at
  block N or earlier: the pool already paid that debt.
- A trigger entry is usable for `ARM_TTL_MS`; a sweep entry for one `SWEEP_MS`.
  An entry past its window is not used and is pruned.
- A failed socket, multicall or log read is logged FAILED and the keeper keeps
  its own timer schedule. It is never a hot list of zero that looks loaded.
- Nothing in `src/triggers.ts` or `src/hot-list.ts` sends. The keeper's own send
  path is the only sender, and a test reads both files and fails on a send.

`USDbC → WETH, 0.05%` is a Base path only: USDbC is not a reserve on chain 1.

## When the socket flaps

A socket that opens and closes every second used to restart the backoff at 1 s on
every open, so it reconnected about 60 times a minute. The delay now grows while
the connection keeps dropping (1 s, 2 s, 4 s … to 60 s) and resets only when a
subscription delivers a head or a log. The line names the host, so a wrong
endpoint is visible at once. An endpoint whose scheme is not `ws://` or `wss://`
is refused before a socket is built, with the scheme named: an `https` URL is an
HTTP endpoint, and `new WebSocket` turns it into an error event, not a
subscription. `TRIGGER_SOCKET=false` also turns the socket off, and the poller
keeps its own schedule.
