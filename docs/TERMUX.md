# Termux setup

Short version: run every command from the project folder, never from `$HOME`.
The home folder on this phone has its own `package.json`, so `npm run` there
answers for that project and prints `Missing script: "check:secrets"`.

## The `keeper` command (phone)

Run this line once from the project folder before any `keeper` command. The
tracked phone guide is [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md)
(`docs/PHONE-COMPLETE-STEPS.md`).

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh
```

One line also installs `keeper` on PATH from either checkout and prints the
help. Paste it once:

Machine: PHONE (Termux)
```bash
(bash "$HOME/aave-keeper-base/deploy/termux/install.sh" || bash "$HOME/akb-main/deploy/termux/install.sh") && keeper help
```

The installer writes `$PREFIX/bin/keeper` (fallback `$HOME/.local/bin/keeper`), a
small shim that runs `deploy/termux/keeper-cli.sh` from this checkout. Running it
again writes the same shim, and `git pull` updates the command with the code. The
wrapper needs `node` and `node_modules/tsx` (run `pkg install -y git nodejs-lts`
and `npm ci` once in the checkout).

## Which chain the phone keeper runs and what `.env` must hold

The phone keeper runs **Ethereum mainnet (chain 1)**. `keeper start` and
`keeper live` bake `CHAIN_ID=1`, the mainnet RPC list and the mainnet contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`. The Base deployment is separate
(`deploy/termux/deploy-base.sh`); do not point the phone keeper at Base.

The phone project `.env` must not hold a Base chain with the mainnet contract.
Set the chain pair to one of these:

```text
CHAIN_ID=1
FLASH_LIQUIDATOR=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
```

or keep only `CHAIN_ID=1` and remove `FLASH_LIQUIDATOR` (on chain 1 the keeper
uses the mainnet contract from `src/chains.ts`). The RPC can stay unset to use
the built-in Ethereum mainnet list, or set `RPC_URL=https://eth.drpc.org` (more
hosts in `.env.example`). Do not set `BASE_RPC_URL` for the mainnet keeper.

If `~/.config/aave-keeper/secrets.env` sets `FLASH_LIQUIDATOR`, it must also be
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` and must not disagree with the
project `.env`. A phone `.env` holding `CHAIN_ID=8453` with the mainnet contract
is refused by `npm run check:env-canon`, `npm run ledger:open` and the keeper at
startup, and the error names the exact `FLASH_LIQUIDATOR` value to set on Base or
`CHAIN_ID=1` to switch to mainnet. Node baseline is major 24.

`npm run ledger:open` reads the chain from config and resolves the FlashLiquidator
for that chain from the table in `src/chains.ts`, so the same command opens the
books on Ethereum mainnet (chain 1) or Base (chain 8453) when the `.env` pair
matches that chain.

| Command | What it does |
| --- | --- |
| `keeper help` | The full phone guide: every keeper command and daily check (`npm run ready`, `gate:100`, `replay`, `report`, `status:mainnet`, `verify`) with one-line plain words, hints for each situation, and the safety and color rules. |
| `keeper guide` | The guided menu: a numbered list of next steps and hints. In a terminal it waits for a number and `q` quits; in a pipe it prints every step. It runs nothing on its own. |
| `keeper status` | Plain words: keeper up or down, chain and block, checked-out commit, operator now vs expected, readiness and why live mode is blocked, plus a final `Hint:` line with the next step. Read-only. |
| `keeper start` | Starts the mainnet dry run (`DRY_RUN=true`) in the background with the measured mainnet env baked in; log `logs/keeper-dry.log`. |
| `keeper stop` | Sends SIGTERM, waits for the pass to finish and the lock to release (up to 2 minutes). It does not force-kill. |
| `keeper live` | Runs the readiness check with the baked env, refuses unless there is no `FAIL` row and the line is exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)` and the operator is at or above the signer floor (default 0.005 ETH), then starts `DRY_RUN=false`; log `logs/keeper-live.log`. |
| `keeper rotate-operator` | Runs the existing `scripts/set-operator.ts` step for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; the default is a dry run that signs nothing, `--confirm` sends, `--dry-run` forces dry and `DRY_RUN=true` wins over `--confirm`. |
| `keeper allow-paths` | Runs the existing `scripts/allow-paths.ts` step; the default is a dry run that signs nothing, `--confirm` sends, `--dry-run` forces dry and `DRY_RUN=true` wins over `--confirm`. |
| `keeper save-owner-keystore` | Reads the owner key once with echo off, checks it is the baked owner, and writes an encrypted v3 keystore at `~/.config/aave-keeper/owner-keystore.json` (mode 600, folder 700). Add `--replace` to overwrite. |
| `keeper logs` | Last 30 lines of the newest existing log (`keeper logs dry` or `keeper logs live` selects one), colored and aligned for the phone with a final `Hint:` line. The log file itself stays plain. |

To check that the keeper is alive and its heartbeat is fresh, run the read-only
liveness check:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run keeper:alive
```

It prints the keeper process, the last heartbeat time, the heartbeat age and the
heartbeat detail, each with its source and California read time. If a file
cannot be read, the process is dead, the heartbeat pid does not match the lock
pid or the heartbeat is older than `120000` ms, it prints a loud `FAILED:` line
with the reason and exits non-zero. It never reports a missing read as zero or
none.

### Colors, help and hints on the phone

The terminal output is built for a small screen:

- Color by level: info cyan, success green, warn yellow, error red; the timestamp and metadata are dim.
- Readable Pacific time first (`2026-12-18 02:36:11 AM PST`), then an aligned level badge, then the message.
- `keeper status` uses aligned `label : value` fields, a section header (`== KEEPER STATUS ==` in plain mode) and a closing `Hint:` line from the current state.
- Section headers appear in a terminal for `STARTUP`, `READINESS`, `GATES`, `SENDS` and `ERRORS`.
- `keeper logs` parses the stored plain lines and shows the same PT-first layout with the same palette and hint style; it never rewrites the log file.
- `keeper help` lists every command and every situation hint: readiness fails, stale lock, keeper stopped, live blocked, already running, low operator balance, wrong operator, no log yet, and plain output without color.
- `keeper guide` opens the interactive menu in a terminal; type a number to see the exact commands, or `q` to quit. In a pipe it prints all choices and needs no input.

Color turns off cleanly when output is not a terminal (pipes, log files, CI) and when `NO_COLOR=1`, `FORCE_COLOR=0` or `TERM=dumb`. In plain mode the same layout is printed without ANSI codes. The log files keep the exact machine-readable line shape:

```text
[2026-12-18T10:36:11.000Z | 2026-12-18 02:36 AM PST] INFO  keeper starting {"mode":"DRY RUN — nothing is signed"}
```

Try the plain and styled views from the project folder:

Machine: PHONE (Termux)
```bash
NO_COLOR=1 keeper status
```

Machine: PHONE (Termux)
```bash
keeper help
```

Machine: PHONE (Termux)
```bash
keeper guide
```

`keeper start` and `keeper live` bake these values, so nothing is pasted:

```text
CHAIN_ID=1
RPC_URL=https://eth.drpc.org,https://rpc.flashbots.net
WS_RPC_URL=wss://eth.drpc.org
POLL_MS=12000
ORACLE_POLL_MS=12000
SWEEP_MS=60000
OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
ALERT_NTFY_URL=https://ntfy.sh
ALERT_NTFY_TOPIC=<your private topic>
ALERT_NTFY_TOKEN=<optional access token for a protected topic>
```

`keeper start` always sets `DRY_RUN=true`. `keeper live` is the only command that
sets `DRY_RUN=false`, and only after the readiness gate passes and the operator
balance is at or above `MIN_SIGNER_ETH` (default 0.005 ETH). `keeper status`
prints the refusal reason when the gate is blocked, for example readiness
`FAIL 39/40` with `failed: keeper funded` on 2026-12-16 when the operator held
0.000357754849609657 ETH, short 0.004642245150390343 ETH of the floor.

### Owner key on the phone

Save the owner key once with `keeper save-owner-keystore`. It reads the key with
echo off and removes Termux bracketed-paste markers and control characters, so a
pasted key arrives clean. It checks the key controls the baked owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, asks for a password of at least 8
characters twice, and writes a standard Web3 v3 encrypted JSON file under
`~/.config/aave-keeper` with owner-only permissions. The key and password are
never printed, stored in a log, or passed on a command line, and the key is never
written in plain text. The command refuses instead of overwriting an existing
file or writing through a symlink.

Later `keeper rotate-operator` and `keeper allow-paths` prefer that keystore and
ask only for its password. Set `OWNER_KEYSTORE_FILE` to use a keystore at another
path, or set `OWNER_KEYSTORE_PASSWORD` or `OWNER_KEYSTORE_PASSWORD_FILE` to skip
the password prompt. With no keystore, both steps fall back to the same hidden
key prompt. When a step cannot be done safely, it refuses and keeps only the
hidden prompt.

A sample `keeper status` run in the workspace on 2026-12-16:

```text
keeper process    : DOWN — no keeper process
commit            : a7b0ebf (working tree has changes)
chain             : 1 (ethereum mainnet) — block 26643639, read in 268 ms
contract          : 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa (owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a) — unpaused
operator now      : 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 (on chain)
operator expected : 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f (rotation target; NOT the operator yet)
start env operator: 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 (OPERATOR_ADDRESS baked into keeper start) — MATCH
operator balance  : 0.000357754849609657 ETH at 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 — BELOW the 0.005 ETH floor (short 0.004642245150390343 ETH)
readiness         : FAIL 39/40 (policy bf60b124c92f)
  failed: keeper funded — 0.000357754849609657 ETH at 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0, short 0.004642245150390343 ETH of the 0.005 ETH floor — holds 0.000357754849609657 ETH, below the 0.005 ETH floor — one full-limit send costs ~0.000766 ETH, so this balance cannot pay for a normal send
live mode         : BLOCKED — readiness is FAIL 39/40 (policy bf60b124c92f) (failed: keeper funded)
```

The sample above was recorded before the 2026-12-16 operator rotation. The
current styled run adds `== KEEPER STATUS ==` at the top, colors each value by
state and ends with a `Hint:` line; with `NO_COLOR=1` or a pipe the same text is
plain. The baked `OPERATOR_ADDRESS` is now
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
(the owner rotation tx is `0xd7aa7d01ef7e26aa02c3c3743e1a1138f58191420f513fda3865ddfc1b1dc2c5`).

## 1. Install the two packages

Machine: PHONE (Termux)
```bash
{ { [ -n "${TERMUX_VERSION:-}" ] || case "${PREFIX:-}" in *com.termux*) true ;; *) false ;; esac; } || { echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md."; false; }; } && pkg install -y git nodejs-lts && node -v
```

`node -v` must print `v20.6.0` or higher. If it does not, run
`pkg install nodejs-lts` again and open a new session.

## 2. Get the code, and note the exact folder

Machine: PHONE (Termux)
```bash
cd "$HOME"
git clone https://github.com/vinnieboy707/aave-keeper-base.git
cd aave-keeper-base
pwd
```

The folder must be:

```text
/data/data/com.termux/files/home/aave-keeper-base
```

`pwd` is the check. If it prints `/data/data/com.termux/files/home`, you are in
the wrong folder and every `npm run` will fail with a missing script.

## 3. Install the dependencies

Machine: PHONE (Termux)
```bash
npm ci
npm run
```

`npm ci` takes a few minutes. `npm run` must list `check:secrets`, `preflight`,
`report` and `status`. If those names are absent, the clone is old: run
`git pull` and `npm ci` again.

## 4. Write the secret file

Machine: PHONE (Termux)
```bash
npm run env:init
nano "$HOME/.config/aave-keeper/secrets.env"
```

Type three lines. Replace each value with the real one. Do **not** keep the
angle brackets; the shell reads `<` as a redirect and prints
`syntax error near unexpected token 'newline'`.

```text
CHAIN_ID=1
FLASH_LIQUIDATOR=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
PROFIT_FLOOR_BPS=1
RPC_URL=https://your-mainnet-rpc-endpoint
ALERT_WEBHOOK_URL=https://your-webhook-url
```

These are the phone keeper's Ethereum mainnet values. Leave `RPC_URL` unset to
use the built-in mainnet list. Do not use `BASE_RPC_URL` or the Base contract
`0x112099031934f552A4e97c25E7F1746b02e89d91` with `CHAIN_ID=8453` for the phone
keeper; that pair is refused by `npm run check:env-canon`.

Telegram instead of a webhook: use `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
Save with `Ctrl+O`, Enter, then `Ctrl+X`.

For the relay webhook, set both names in the same secret file, or neither:
`KEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper` and
`KEEPER_WEBHOOK_TOKEN`. The token value is the relay's `KEEPER_TOKEN` secret.
Never paste the token value into a document, commit, log, or chat.

To turn phone alerts on in one paste, this line asks for the relay keeper token
without echo, exports both names and restarts the keeper in live mode:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && read -rsp "Relay keeper token: " KEEPER_WEBHOOK_TOKEN && echo && export KEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper KEEPER_WEBHOOK_TOKEN && keeper stop && keeper live
```

### Shared log row (Supabase)

The shared log head row writes to `public.project_events`. It needs
`SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) and a key. The shared log
(`src/loop.ts`) reads the key in this order: `SUPABASE_SECRET_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_KEY`. The fee-ledger write and mirror
(`src/supabase.ts`) read `SUPABASE_URL` only, and the key in this order:
`SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_KEY`.
`SUPABASE_KEEPER_SCHEMA` is optional and defaults to `keeper`. A publishable
key and a JWKS URL are not read by the keeper.

This one line asks for the Supabase secret key with echo off, replaces any
existing `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `SUPABASE_SERVICE_ROLE_KEY`
lines in the phone secret file, keeps the file mode 600, and restarts the
keeper in its saved mode:

Machine: PHONE (Termux)
```bash
cd "$HOME/.config/aave-keeper" && read -rsp "Supabase secret key (hidden): " SBKEY && echo && (umask 077; { grep -vE '^(SUPABASE_URL|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY)=' secrets.env 2>/dev/null || true; echo "SUPABASE_URL=https://cgahfflzotplqsanetbb.supabase.co"; echo "SUPABASE_SECRET_KEY=$SBKEY"; echo "SUPABASE_SERVICE_ROLE_KEY=$SBKEY"; } > secrets.env.tmp) && chmod 600 secrets.env.tmp && mv secrets.env.tmp secrets.env && unset SBKEY && cd "$HOME/aave-keeper-base" && keeper stop && if [ "$(cat state/keeper-mode 2>/dev/null)" = live ]; then keeper live; else keeper start; fi
```

The live Base universal contract is `0x112099…9d91`; the old v4 `0xb157626…807d`, v3 `0xe6d017…0e2ee` and v2
`0x931aD…E083` are superseded and still unpaused. The addresses come from
`spec/keeper.spec.json`, and [docs/REFERENCE.md](REFERENCE.md) lists all of them.
Each still answers to `owner` and `operator`, which is why the keeper refuses to
start when two copies of `FLASH_LIQUIDATOR` disagree.

The old v1 address `0x1d8030e6…5f12` still works, but its floor is 500 bps of the
seized collateral and it rejects most liquidations, so do not point the keeper at
it.

Set `FLASH_LIQUIDATOR` here **only**. If the same name is also set in the project
`.env` or exported in the shell, the keeper refuses to start and prints every copy
it found, because two addresses means two contracts and only one can be called.

The file is outside the repository. It is never committed and never printed.

## 5. Update the code from a zip, and check it, in one paste

Use this when a new `aave-keeper-base-main.zip` arrives. It is one line on
purpose: a multi-line paste breaks in the Termux terminal.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && unzip -o "$HOME/storage/downloads/aave-keeper-base-main.zip" -d "$HOME/aave-keeper-base" && npm ci && npm run -s compile:contract && npm run -s preflight 2>&1 | tail -1
```

The last line it prints is the answer: `READINESS: PASS 25/25`, or
`READINESS: FAIL 22/29 (9 skipped)`. The counts move with your setup, because a
check that needs a key, a channel or a deployed contract is skipped until you have
it. Every `FAIL` line above it names one thing to fix.

## 6. Keep it running 24/7 (free, best effort)

Paste this one line. It installs the `keeper` command, the boot script, wake-lock,
the supervisor loop and PM2 save/resurrect:

Machine: PHONE (Termux)
```bash
(bash "$HOME/aave-keeper-base/deploy/termux/install-autostart.sh" || bash "$HOME/akb-main/deploy/termux/install-autostart.sh")
```

It writes `~/.termux/boot/start-keeper.sh`. On boot that script takes the wake
lock, runs `pm2 resurrect`, and falls back to starting the supervisor directly
when PM2 is absent. PM2 runs `aave-keeper-supervisor`; the supervisor loop starts
the keeper again when `state/keeper.lock` names a dead process. PM2 records the
supervisor with `pm2 save`.

Then open Android Settings, find Termux, and set the battery setting to
**Unrestricted**. Keep the charger connected. There is **no free way to
guarantee 24/7 on a phone.** The free options are this one and Oracle Cloud's
Always Free VM, which still asks for a card at signup. The cheapest real host is
a small Linux VM at about **$4–5 a month**.

For an alert when the phone itself dies, set `BRAIN_TOKEN` in the phone secret
file and deploy Cloud Brain. The keeper then posts an off-host heartbeat and
Cloud Brain alerts by ntfy within 10 minutes of the last beat; the host steps
are in [RUNBOOK.md](RUNBOOK.md#off-host-dead-man-heartbeat). The alert says the
keeper is down; it does not restart the phone.

## 7. Run the checks, from the project folder

Machine: PHONE (Termux)
```bash
npm run check:secrets
npm run preflight
npm run report
npm run status
npm run once
```

`once` is a dry pass. `DRY_RUN` defaults to true, so nothing is signed.

`keeper live` is the only live command. It runs readiness, refuses unless there is no `FAIL` row and the line is exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)` and the operator is at or above the signer floor, then starts with `DRY_RUN=false`. Do not set `DRY_RUN=false` in the secret file or start live with `npm start`.

## Deploy the Base FlashLiquidator from the phone

The operator key already in `~/.config/aave-keeper/secrets.env` signs the Base
(chain 8453) deploy; no key is copied anywhere. The matching Base chain pair is
`CHAIN_ID=8453` and `FLASH_LIQUIDATOR=0x112099031934f552A4e97c25E7F1746b02e89d91`
(kept separate from the phone keeper's Ethereum mainnet pair above). The line pulls the branch and
runs `deploy/termux/deploy-base.sh`, which refreshes
`state/deploy-gate-stage.json` from the newest real `public.completed_stages`
row, runs the deploy gate and sends only with `--confirm` and a cost at or below
`$1.00`. Gates, phone env names and the m337 Ethereum-first order are in
[audit/m351-phone-base-deploy-line-2026-12-24.md](audit/m351-phone-base-deploy-line-2026-12-24.md).

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git fetch origin freebuff/e28858df085837b27b42784e && git checkout freebuff/e28858df085837b27b42784e && git pull --ff-only origin freebuff/e28858df085837b27b42784e && bash deploy/termux/deploy-base.sh
```

## Common errors

| Message | Cause | Fix |
| --- | --- | --- |
| `Missing script: "check:secrets"` | The shell is in `$HOME` or another folder | `cd "$HOME/aave-keeper-base"` and run it again |
| `syntax error near unexpected token 'newline'` | A placeholder like `<your endpoint>` was typed as a command | Edit the secret file; type a real value, no `<` or `>` |
| `Cannot find module 'tsx'` | `npm ci` has not run in this folder | `npm ci` |
| `npm run` lists no keeper scripts | The clone is old | `git pull && npm ci` |
| `policy file not found: policy.json` | The shell is outside the project folder | `cd "$HOME/aave-keeper-base"` |

The rule that prevents all of these: run from
`/data/data/com.termux/files/home/aave-keeper-base`. Put `cd` in the same line
when you paste a command:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run report
```
