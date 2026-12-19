# Start here

This keeper watches Aave on the Base chain. Aave is a lending app, and Base is a
fast, cheap network. When a borrower cannot pay, the keeper can step in, pay part
of the debt, and take a small fee.

## Start it

One line. Paste it once and wait about a minute.

```bash
pkg install -y termux-api && termux-wake-lock && cd "$HOME/aave-keeper-base" && npm run build && nohup sh -c 'while true; do node dist/index.js; sleep 10; done' > logs/keeper.out 2>&1 &
```

Set Termux to **Unrestricted** in Android battery settings and keep the charger
connected. A phone cannot be trusted to stay awake on its own.

On mainnet, `keeper live` is the live route: it runs readiness first and starts with `DRY_RUN=false` only when the gate passes.

## What the alerts mean

You get these on Telegram or your webhook. Each one is one line.

| What it says | What it means | What to do |
| --- | --- | --- |
| `keeper started live` | It is running and can send real trades | Nothing |
| `keeper started in dry run` | It is running, but it only pretends to trade | Run `keeper live` when you are ready |
| `keeper alive` | Still watching. It sends this every six hours | Nothing |
| `keeper crashed: …` | It stopped by itself | Read the log, then start it again |
| `liquidation executed` | A trade worked and the fee was sent to your wallet | Nothing |
| `liquidation failed` | The trade did not go through and some gas was spent | Nothing, the first time |
| `halting after consecutive failures` | It stopped to protect the money after 3 failures | Read the log. Do not restart until you know why |
| `payout could not be verified` | It cannot prove the fee arrived | Stop, and call me |
| `gas price unreadable, opportunities skipped this tick` | The RPC is refusing. This is the public node that reads Base | Nothing. If it lasts an hour, call me |
| `kill switch engaged, keeper stopped` | It found a file named `STOP` and stopped on purpose | Delete `STOP` when you want it back |

One thing is **not** an alert today. I am telling you so you do not wait for it:

- **No opportunities.** No message is sent, because it is the normal state. A
  quiet market and a dead keeper look the same in the alert feed, so use the
  check below. `keeper alive` every six hours is your proof it is working.

A balance below the gas reserve is not silent: the keeper sends a
`balance_problem` webhook event for `operator balance` and logs `send REFUSED
(balanceShort)`. Run the check any time; it prints one line: `PASS` or
`FAIL keeper funded`.

## Stop it

```bash
pkill -f "node dist/index.js"; termux-wake-unlock
```

## Check it is alive

On mainnet, run the read-only liveness check. It shows whether the keeper
process is up, when its last heartbeat was and how old that heartbeat is, with
the source of each value. A dead process, a stale heartbeat or an unreadable
file prints `FAILED` and exits non-zero.

```bash
cd "$HOME/aave-keeper-base" && npm run keeper:alive
```

On Base, check the process and its log:

```bash
pgrep -f "node dist/index.js" && tail -n 10 "$HOME/aave-keeper-base/logs/keeper.out"
```

The first line prints a number when it is running. The lines after it are the
newest log lines.

The money check is this one. It never signs and never sends.

```bash
cd "$HOME/aave-keeper-base" && npm run -s preflight 2>&1 | tail -1
```

## When to call me

1. "It says it halted, and I do not know why."
2. "It says the payout could not be verified."
3. "The same message comes back for more than an hour."

Do not restart it to make a message go away. The message is the only warning you
get before money moves.
