# The price hook

[← docs map](INDEX.md)

The keeper watches for liquidations on a timer and on new heads. The price hook
adds the moment a price moves: when an oracle price tick puts a watched account
into the optimal liquidation range, the keeper alerts Chenzo once and triggers
its own existing send path without waiting for the next poll.

It is not a second sender. `src/price-hook.ts` holds no key and calls no wallet.
The hook calls the keeper's `actOn`, so every guard that protects a normal send
protects a hook send too.

## What "optimal range" means

The condition is one sentence, printed the same way in the log and in the alert:

```text
optimal range: health 0.9850, debt $500000.00, net $120.00, floor $5.00 (10 bps)
```

It holds only when all four are true:

| Part | Rule |
| --- | --- |
| Health | `getUserAccountData` health factor is above 0 and at or below `1.00` |
| Debt | the account has debt (`debtUsd > 0`) |
| Route | the keeper's own quote found an allowed swap path and a size |
| Net | the quoted net after gas, fees, slippage and the flash fee clears the keeper's profit floor (gas cost + `policy.minProfitOverGasUsd`, and the contract's `minProfitBps` is applied inside the quote) |

A position with no allowed route, or a quote below the floor, is logged as
`price hook: <user> not in the optimal range — <reason>` and does not fire.

## Where it hooks in

| Step | Code |
| --- | --- |
| Watchlist | `data/liquidation-scout/watchlist.json` (chain 1, read only) |
| Holdings map | `getUserReserveData` over the watchlist accounts and reserves; a failed read refuses the map, never reads as "no holding" |
| Price feed | WebSocket `eth_subscribe` logs on each reserve's price source (`AaveOracle.getSourceOfAsset`) when the RPC gives a socket, plus an HTTP `getAssetPrice` Multicall poll that runs from the first second |
| Health read | `reader.accountData(user)` for the accounts that depend on the moved reserve only |
| Quote | `reader.assess(user, account, true)` with the on-chain path allowlist, sizing and floor |
| Alert | `notify` (ntfy / webhook channel) and `notifyKeeper` with event kind `optimal_range` |
| Hot list | `hot.push({ source: 'price' })` and `poke.wake()` |
| Send path | `sendFromHook` re-checks chain and `operator()`, then calls `actOn([opp], true)` |

The existing hot scan and timer path are unchanged. If the hook cannot arm, the
keeper logs `price hook off: <reason>` and keeps running on the timer path. A
failed price read is logged as FAILED and never becomes a zero price.

## The alert and the 12 h repeat guard

- Log event: `price hook: optimal range: health X, debt $Y, net $Z, floor $F (B bps) — <user> (<transport>) at block N`
- Phone alert line: `optimal range: health X, debt $Y, net $Z, floor $F (B bps)`
- Webhook event kind: `optimal_range` (relay label `[KEEPER] optimal range`)

The alert channel is the existing one: the host's private ntfy topic via
`ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` and the optional `ALERT_NTFY_TOKEN` (set on
each host, never in the repository), and the relay webhook via
`KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN`. No new channel and no secret in
the tree.

An account is alerted at most once per 12 hours. The guard is kept in memory and
in `state/price-hook-alerts.json`, written through a temporary file, so a restart
inside the window does not ring the same account again. A repeat inside the
window is held back and logged loudly:

```text
price hook: alert HELD BACK for <user> — alerted N minute(s) ago, inside the 12 h repeat guard (M minute(s) left); optimal range: ...
```

It is also written to the audit chain as `price-hook-held`. The hold covers the
hook's alert and its automatic trigger; the keeper's hot scan and timer path
still see the account and can still act on it.

## The send guards

When the hook fires, `sendFromHook` does this before anything is signed:

1. Refuses while swaps are paused (`swap-pause`).
2. Re-reads the RPC chain id; a missing or different chain is a `chain` refusal.
3. Re-reads `operator()` on the contract; a signer that is not the operator, or
   an unreadable operator with a key loaded, is an `operator` refusal.
4. Calls `actOn`, which runs the same policy gate, gas read, fee bid, caps,
   simulation, nonce, payout check and path allowlist as every other send.

The policy gate's `maxHealthFactor` is `1.00`, so the whole band the hook calls
optimal (health at or below `1.00`) can reach the send path. A health factor
above `1.00` is still refused with `maxHealthFactor`, and every other guard is
unchanged.

Every refusal is logged at `error`, sent to the alert channel
(`optimal range send refused (<rule>): <reason>`), posted to the relay webhook
as `send_refused` and written to the audit chain as `price-hook-refused`.
Nothing is sent and no transaction is signed on a refusal.

## A dead socket falls back to polling

The HTTP poll starts before the socket and never depends on it. A socket close
or error logs one line per minute:

```text
price hook: the price socket closed; falling back to HTTP polling every N ms — the keeper timer path and hot scan keep running
```

The socket reconnects with backoff (1 s, 2 s, 4 s, up to 60 s) while the poll
keeps reading.

## Tests

`tests/price-hook.test.ts` proves the guards: health above 1.00 and net below the
floor do not fire; a crossing below 1.00 fires once and a re-cross inside 12 h is
suppressed and logged; the wrong chain and wrong operator refuse and never send;
a failed simulation refuses and never sends; a dead socket falls back to polling
with a loud log; a failed price read is FAILED and never zero. The guards are
also mutation-checked in `scripts/mutation-check.mjs`.
