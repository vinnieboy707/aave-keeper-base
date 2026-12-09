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
`report` and `status`. If those names are absent, the clone is old:
`git log --oneline -1` must show `d54c748` or newer, else run `git pull` and
`npm ci` again.

## 4. Write the secret file

```bash
npm run env:init
nano "$HOME/.config/aave-keeper/secrets.env"
```

Type three lines. Replace each value with the real one. Do **not** keep the
angle brackets; the shell reads `<` as a redirect and prints
`syntax error near unexpected token 'newline'`.

```text
FLASH_LIQUIDATOR=0x1d8030e69e9f356e1c747d00c70371989d835f12
BASE_RPC_URL=https://your-drpc-endpoint
ALERT_WEBHOOK_URL=https://your-webhook-url
```

Telegram instead of a webhook: use `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
Save with `Ctrl+O`, Enter, then `Ctrl+X`.

The file is outside the repository. It is never committed and never printed.

## 5. Run the checks, from the project folder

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
