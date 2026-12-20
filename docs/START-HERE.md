# Start here

This keeper watches Aave on the Base chain. Aave is a lending app, and Base is a
fast, cheap network. When a borrower cannot pay, the keeper can step in, pay part
of the debt, and take a small fee.

## Start it

This line is for the phone only. The live keeper stays on the phone.

Machine: PHONE (Termux)
```bash
{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; false; }; } && pkg install -y termux-api && termux-wake-lock && cd "$HOME/aave-keeper-base" && npm run build && nohup sh -c 'while true; do node dist/index.js; sleep 10; done' > logs/keeper.out 2>&1 &
```

One line. Paste it once and wait about a minute.

Set Termux to **Unrestricted** in Android battery settings and keep the charger
connected. A phone cannot be trusted to stay awake on its own.

On mainnet, `keeper live` is the live route: it runs readiness first and starts with `DRY_RUN=false` only when the gate passes.

## Laptop path (Ubuntu Terminal)

The live keeper stays on the phone. The laptop only reads and checks. It sends
no transaction and holds no key. On Ubuntu use `apt` and the repo's npm scripts;
never `pkg`. The app is GNOME Terminal on 24.04 and Ptyxis on 25.10 and later.
Paste is `Ctrl+Shift+V` or right-click then Paste, not `Ctrl+V`.

Machine: LAPTOP (Ubuntu Terminal)
```bash
sudo apt update && sudo apt install -y git nodejs npm
```

Machine: LAPTOP (Ubuntu Terminal)
```bash
cd "$HOME" && git clone https://github.com/vinnieboy707/aave-keeper-base.git
```

Machine: LAPTOP (Ubuntu Terminal)
```bash
cd "$HOME/aave-keeper-base" && npm ci && npm run build
```

Machine: LAPTOP (Ubuntu Terminal)
```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet
```

That last line reads the chain and signs nothing. A failed read prints `FAILED`
and exits non-zero. If `node -v` is older than the `>=20.6` in `package.json`,
use the nvm fix line in [FREEBUFF-CLI.md](FREEBUFF-CLI.md). See
[TERMINALS.md](TERMINALS.md) for the two machines and `npm run device:report`
for which one you are in.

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

Machine: PHONE (Termux)
```bash
{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; false; }; } && { pkill -f "node dist/index.js"; termux-wake-unlock; }
```

## Check it is alive

On mainnet, run the read-only liveness check. It shows whether the keeper
process is up, when its last heartbeat was and how old that heartbeat is, with
the source of each value. A dead process, a stale heartbeat or an unreadable
file prints `FAILED` and exits non-zero.

Machine: BOTH (same command on either)
```bash
cd "$HOME/aave-keeper-base" && npm run keeper:alive
```

On Base, check the process and its log:

Machine: BOTH (same command on either)
```bash
pgrep -f "node dist/index.js" && tail -n 10 "$HOME/aave-keeper-base/logs/keeper.out"
```

The first line prints a number when it is running. The lines after it are the
newest log lines.

The money check is this one. It never signs and never sends.

Machine: BOTH (same command on either)
```bash
cd "$HOME/aave-keeper-base" && npm run -s preflight 2>&1 | tail -1
```

## When to call me

1. "It says it halted, and I do not know why."
2. "It says the payout could not be verified."
3. "The same message comes back for more than an hour."

Do not restart it to make a message go away. The message is the only warning you
get before money moves.
