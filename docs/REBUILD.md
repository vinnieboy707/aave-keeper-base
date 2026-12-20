# Rebuild from nothing

If the phone dies or gets wiped, the keeper can be rebuilt in about ten minutes.
The contract stays on Base and keeps working. You do not need to deploy it again.

## Keep one thing safe

**The secrets file: `~/.config/aave-keeper/secrets.env`.** Copy it to Google
Drive, or email it to yourself. It holds your keys. Nothing else needs saving.

Everything else can be rebuilt: the code, the settings, the daily budget, the
logs, and the list of positions. The contract is on the chain and cannot be lost.

## Put the pieces back

Run these in order on the phone. Each one is one line. The live keeper stays on
the phone. On Ubuntu use the laptop path in [START-HERE.md](START-HERE.md).

**1. Install the tools.**

Machine: PHONE (Termux)
```bash
{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; false; }; } && pkg update -y && pkg install -y git nodejs-lts termux-api
```

**2. Make the secret folder.**

Machine: PHONE (Termux)
```bash
mkdir -p "$HOME/.config/aave-keeper" && chmod 700 "$HOME/.config/aave-keeper"
```

**3. Get the code.** Use the zip you already download.

Machine: PHONE (Termux)
```bash
cd "$HOME" && unzip -o "$HOME/storage/downloads/aave-keeper-base-main.zip" -d "$HOME/aave-keeper-base"
```

No zip? Use git instead. The repo is private, so this needs your GitHub login.

Machine: PHONE (Termux)
```bash
cd "$HOME" && git clone https://github.com/vinnieboy707/aave-keeper-base.git
```

**4. Install the code's packages.** This takes a few minutes.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm ci
```

**5. Put the secrets file back.** Copy it from wherever you saved it, then lock
it down. The second command makes it readable only by you.

Machine: PHONE (Termux)
```bash
cp "$HOME/storage/downloads/secrets.env" "$HOME/.config/aave-keeper/secrets.env"
```

Machine: PHONE (Termux)
```bash
chmod 600 "$HOME/.config/aave-keeper/secrets.env"
```

No copy saved? Start a new file and fill it in with a text editor.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run -s env:init && nano "$HOME/.config/aave-keeper/secrets.env"
```

**6. Check it before it can spend anything.** This reads the chain and signs
nothing. The last line is the answer.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run -s compile:contract && npm run -s preflight 2>&1 | tail -1
```

`READINESS: PASS` means go. `READINESS: FAIL` means read the `FAIL` lines above
it. The most common one is `keeper funded`: send about 0.01 ETH on Base to the
address it prints.

**7. Start it.**

Machine: PHONE (Termux)
```bash
{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; false; }; } && pkg install -y termux-api && termux-wake-lock && cd "$HOME/aave-keeper-base" && npm run build && nohup sh -c 'while true; do node dist/index.js; sleep 10; done' > logs/keeper.out 2>&1 &
```

**8. If it will not start, ask it why.** `status` prints one line per setting it
read, the balances, the contract roles and the checkpoint, then every problem it
found, and it ends with the command to run next. It never signs and never sends.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run -s status
```

## What is gone, and what is not

| Thing | After a wipe |
| --- | --- |
| The contract on Base | Still there. It holds no money between trades |
| The owner wallet and its key | Safe, if you saved the secrets file |
| The keeper key | Safe, if you saved the secrets file |
| The logs and the audit trail | Gone. Start a new trail |
| The daily budget counter | Gone. It starts again at zero |
| The list of watched positions | Gone. It rebuilds itself in a few minutes |

Only one loss cannot be repaired: **the secrets file, if you never copied it.**
The contract's owner cannot be changed. If the owner key is lost, the contract can
never be paused or updated again. Save the file today.
