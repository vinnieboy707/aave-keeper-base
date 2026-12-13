# Termux setup

Short version: run every command from the project folder, never from `$HOME`.
The home folder on this phone has its own `package.json`, so `npm run` there
answers for that project and prints `Missing script: "check:secrets"`.

## 1. Install the two packages

```bash
pkg install -y git nodejs-lts
node -v
```

`node -v` must print `v20.6.0` or higher. If it does not, run
`pkg install nodejs-lts` again and open a new session.

## 2. Get the code, and note the exact folder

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

```bash
npm ci
npm run
```

`npm ci` takes a few minutes. `npm run` must list `check:secrets`, `preflight`,
`report` and `status`. If those names are absent, the clone is old: run
`git pull` and `npm ci` again.

## 4. Write the secret file

```bash
npm run env:init
nano "$HOME/.config/aave-keeper/secrets.env"
```

Type three lines. Replace each value with the real one. Do **not** keep the
angle brackets; the shell reads `<` as a redirect and prints
`syntax error near unexpected token 'newline'`.

```text
FLASH_LIQUIDATOR=0xb157626af1AFC4438222895540Fad665D97C807d
PROFIT_FLOOR_BPS=10
BASE_RPC_URL=https://your-drpc-endpoint
ALERT_WEBHOOK_URL=https://your-webhook-url
```

Telegram instead of a webhook: use `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
Save with `Ctrl+O`, Enter, then `Ctrl+X`.

`0xb157626…807d` is v4, the live contract; v3 `0xe6d017…0e2ee` and v2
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

```bash
cd "$HOME/aave-keeper-base" && unzip -o "$HOME/storage/downloads/aave-keeper-base-main.zip" -d "$HOME/aave-keeper-base" && npm ci && npm run -s compile:contract && npm run -s preflight 2>&1 | tail -1
```

The last line it prints is the answer: `READINESS: PASS 25/25`, or
`READINESS: FAIL 22/29 (9 skipped)`. The counts move with your setup, because a
check that needs a key, a channel or a deployed contract is skipped until you have
it. Every `FAIL` line above it names one thing to fix.

## 6. Keep it running 24/7 (free, best effort)

A phone kills a background process when the screen sleeps, when Android reclaims
memory, and when the battery saver starts. Three steps make it survivable:

```bash
pkg install -y termux-api && termux-wake-lock && cd "$HOME/aave-keeper-base" && npm run build && nohup sh -c 'while true; do node dist/index.js; sleep 10; done' > logs/keeper.out 2>&1 &
```

Then open Android Settings, find Termux, and set the battery setting to
**Unrestricted**. Keep the charger connected. The loop restarts the keeper after
a crash; it cannot restart it after a reboot, so run the line again after one.

There is **no free way to guarantee 24/7 on a phone.** The free options are this
one and Oracle Cloud's Always Free VM, which still asks for a card at signup. The
cheapest real host is a small Linux VM at about **$4–5 a month**.

## 7. Run the checks, from the project folder

```bash
npm run check:secrets
npm run preflight
npm run report
npm run status
npm run once
```

`once` is a dry pass. `DRY_RUN` defaults to true, so nothing is signed.

For a live run, set `DRY_RUN=false` in the secret file, then:

```bash
npm run build
npm start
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

```bash
cd "$HOME/aave-keeper-base" && npm run report
```
