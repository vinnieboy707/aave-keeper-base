# Phone complete steps

[← docs map](INDEX.md)

The tracked phone guide is `docs/PHONE-COMPLETE-STEPS.md` (this file); no
scratch copy is needed.

## Prerequisite — install the `keeper` command

Run this line once from the project folder before any `keeper` command below.
It installs the `keeper` command on PATH and changes nothing on chain.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh
```

The four steps to finish the mainnet keeper on the Android phone in Termux. Run
one line at a time, from the project folder. Each line starts with `cd` so a
wrong shell folder cannot break it. Never paste a key or token into chat, a file
in this tree, or a command line.

The readiness row `keeper funded`, the `keeper live` gate and the finish
command use one number: `0.005` ETH, the default `MIN_SIGNER_ETH` floor
(`signerFloorWei` in `src/phone-command.ts`). `FINISH_TARGET_WEI` in
`src/finish-plan.mjs` is `5000000000000000` wei (`0.005` ETH), and
`FINISH_MAX_SEND_WEI` equals it. The operator balance `0.00688166998509984` ETH
is above that target, so loading the operator key in Step 1 clears all five
failing readiness rows to `PASS 40/40`, the owner needs `0` wei, and the finish
command sends no funding transaction. When the operator is below the target,
the owner must hold only the amount that will actually be sent plus `21,000`
gas times the gas price; never the full target if the operator already holds
part of it.

Open [phone-finish.html](phone-finish.html) for the same four steps as an offline
page with status boxes, expandable help and copy buttons.

## One-line finish command

`deploy/termux/finish-mainnet.sh` runs the checks and all four steps in one
paste. Without `LIVE=1` it stays in dry mode: it asks for no key, writes no
secret file and sends no transaction. `DRY_RUN=1` forces dry mode even when
both are set.

Check first (no key prompt, no secret file write, no send; the dry keeper
writes only its own lock, heartbeat, state and log files while it runs):

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
```

### What you should see today

Real keyless dry run on 2026-12-19 at 16:47:35 to 16:47:39 PST from
`https://ethereum-rpc.publicnode.com` (chain 1). No key, password or token was
set. The operator already holds `6881669985099840` wei, above the
`5000000000000000` wei (`0.005` ETH) target, so the owner needs `0` wei. The
strict readiness gate stops the run because five signer rows fail, prints the
refusal line, exits `1`, and starts no keeper. It sends and writes nothing.

Excerpt of that dry run (the omitted rows are 35 PASS rows and the readiness
summary; the two exit lines and refusal line are shown):

```text
finish: mode DRY RUN (no key prompt, no secret file write, no transaction send)
finish: chain 1 (Ethereum mainnet) — OK
finish: contract 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa — 7678 bytes of code — OK
finish: owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a — OK
finish: operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — OK
finish: owner balance 182879385719561 wei (0.000182879385719561 ETH) at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
finish: operator balance 6881669985099840 wei (0.00688166998509984 ETH) at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
finish: owner needs 0 wei = 0 wei send + 0 wei gas (operator already holds 6881669985099840 wei, at or above the 5000000000000000 wei target; nothing will be sent)
finish: funding plan: send 0 wei from owner to operator (at most 5000000000000000 wei)
finish: owner balance check — OK
finish: step 1 — operator key: hidden prompt; require address 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; write PRIVATE_KEY to /data/data/com.termux/files/home/.config/aave-keeper/secrets.env at mode 600; remove KEYSTORE_FILE, KEYSTORE_PASSWORD and KEYSTORE_PASSWORD_FILE.
finish: step 2 — funding: send 0 wei from owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a to operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f (target 0.005 ETH; at most 0.005 ETH).
finish: step 3 — webhook: hidden token prompt; write KEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper and KEEPER_WEBHOOK_TOKEN to /data/data/com.termux/files/home/.config/aave-keeper/secrets.env at mode 600. The value is never printed.
finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper start in DRY RUN, keeper:alive and the finish report.
finish: DRY_RUN=1 — no key prompt, no secret file write, no transaction send; the dry keeper writes only its own lock, heartbeat, state and log files.
[... 35 PASS preflight rows and summary omitted here ...]
FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
FAIL  keeper funded                               cannot check without a signer
FAIL  signer is the contract operator             no signer
FAIL  keeper authorised                           no signer
FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
[... remaining PASS preflight rows and summary omitted here ...]
READINESS: FAIL 35/40 (policy a9214d25a13e)
finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) (failed: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). The keeper was not started.
```

When the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` is loaded
in Step 1, the same dry command passes the strict readiness gate, starts a
keeper in DRY RUN, runs `npm run keeper:alive`, stops that dry keeper and prints
the finish report. The six clear step lines, in order, are:

```text
finish: readiness gate — OK: READINESS: PASS 40/40 (policy a9214d25a13e)
finish: keeper start plan — start the keeper in DRY RUN (DRY_RUN=true) with the baked mainnet env; no live mode and no signing.
finish: keeper start — OK: DRY RUN (DRY_RUN=true), pid <number>.
finish: keeper liveness — ALIVE: pid <number>, heartbeat age <number> ms, mode DRY RUN.
finish: dry keeper stop — OK: dry keeper stopped and lock released.
finish: report — DRY RUN complete: readiness READINESS: PASS 40/40 (policy a9214d25a13e), keeper started in DRY RUN (pid <number>), liveness ALIVE (heartbeat age <number> ms), dry keeper stopped; no key was read, no secret file was written, no transaction was sent.
```

The exact off-chain proof output, with the test heartbeat age, is in
[m206 phone finish dry run proof](audit/m206-phone-finish-dry-run-proof-2026-12-19.md).

When the operator is below the target and the owner cannot pay the amount plus
gas, the same command exits `1` before any prompt, write or send and prints the
exact STOP line:

`finish: STOP — owner balance is short by <shortfall> wei: holds <owner> wei, needs <required> wei (<send> wei send + <gas> wei gas). Fund 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a first. Nothing was sent and nothing was written.`

Finish the four steps (sends at most 0.005 ETH from the owner to the operator).
The single copy-paste line is below. It is one line, has no backslash and no
line break, and ends with the liveness check. Current main tip beside this
line: `163c64a96c08a6c5fba7ac48ceeef16ac3e4516d`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

On a rerun the finisher reads `~/.config/aave-keeper/secrets.env` before it
prompts. It reuses a saved value only when that value is valid: a saved
`PRIVATE_KEY` that controls the operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, a saved `KEEPER_WEBHOOK_TOKEN`
with no whitespace, and a saved `KEEPER_WEBHOOK_URL` that is a valid http or
https URL. It skips both hidden prompts and prints one line for each reused
value, never the value:

```text
finish: using saved operator key for 0x7e0E...350f
finish: using saved relay token
finish: using saved relay webhook URL
```

A saved value that is not valid is reported as not valid and replaced with a
prompt, with one clear line naming the value and the reason:
`finish: saved operator key is missing; replacing it with a prompt.` or
`finish: saved operator key is not valid: it is not a private key; replacing it with a prompt.`,
and the same form for the relay token and a non-empty invalid webhook URL:
`finish: saved relay webhook URL is not valid: it is not a valid http or https URL; replacing it with a prompt.`
A wrong saved key also names the wrong address: `finish: saved operator key is not
valid: it controls <address>, not the operator <operator>; replacing it with a
prompt.` A missing saved webhook URL prints `finish: saved relay webhook URL is
missing; replacing it with the fixed relay webhook URL.` and uses the fixed
relay URL, so a first run still asks only for the operator key and relay token.
The operator address check, mode 600 write and no-secret-printing rule stay in
force. To force both prompts again (for example after rotating a key or
token), use this one-line reset command:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && RESET_KEYS=1 LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

The same reset works with the shell flag `deploy/termux/finish-mainnet.sh --reset-keys` (with the live env values in front). The reset command prints
`finish: RESET_KEYS is set; prompting for the operator key and relay token again.`
and `finish: RESET_KEYS is set; replacing the webhook URL with the fixed relay webhook URL.`
and then prompts for both.

`DEPLOY_KEY` must not remain set when readiness runs. The finisher never edits
`~/.bashrc` or `~/.profile`. If the parent process environment sets
`DEPLOY_KEY`, the finisher refuses before any prompt, write or send and names
that source: `finish: DEPLOY_KEY is still set in the process environment
(source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile.
Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again.
Nothing was sent and nothing was written.` When the keys are saved and
`DEPLOY_KEY` sits in a keeper env file (the repo `.env`,
`~/.config/aave-keeper/secrets.env`, or `~/.config/aave-keeper/.env`), the
finisher moves each active `DEPLOY_KEY=...` or `export DEPLOY_KEY=...` line to
`<file>.deploy-key.bak` at mode 600, strips it from the live file, prints one
line naming the source file and backup, never prints the value, and continues.
The backup files are never deleted and stay at mode 600; they match
`*.deploy-key.bak` in `.gitignore`.

What it checks and refuses:

- Before any prompt, write or send it checks chain id 1, contract code at
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, owner
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, the `0.005` ETH target, and the
  owner balance. When the operator already holds the target the owner needs `0`
  wei and no funding transaction is sent. When the operator is below the target,
  the owner needs only the send plus `21,000` gas times the RPC gas price in
  wei. A short owner balance stops on the exact `finish: STOP —` line with the
  shortfall in wei before any prompt, write or send.
- Dry mode asks for no key, writes no secret file and sends no transaction. It
  runs the strict readiness gate, prints `finish: keeper start plan`, starts the
  keeper in DRY RUN, runs `npm run keeper:alive` and requires `result : ALIVE`
  with a real heartbeat age at or below `120000` ms, stops the dry keeper, and
  prints the finish report. A readiness refusal, start failure, liveness
  failure or stop failure exits non-zero with a loud line and no report.
- Live mode first reads `~/.config/aave-keeper/secrets.env`. When the saved
  `PRIVATE_KEY` controls the operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  the saved `KEEPER_WEBHOOK_TOKEN` has no whitespace and the saved
  `KEEPER_WEBHOOK_URL` is a valid http or https URL, it skips both hidden
  prompts and prints `finish: using saved operator key for 0x7e0E...350f`,
  `finish: using saved relay token` and `finish: using saved relay webhook URL`.
  A saved value that is not valid is reported as not valid and replaced with a
  prompt; a missing key or token is prompted and a missing webhook URL uses the
  fixed relay URL with a message. `RESET_KEYS=1` or `--reset-keys` forces both
  prompts again. It then
  asks for the owner key (the saved owner keystore password, or the hidden
  owner key when no keystore exists) with echo off, only when a funding send is
  needed and all before it moves money. It sends only the shortfall from the
  owner to the operator to reach `0.005` ETH, at most `0.005` ETH; when the
  operator already holds `0.005` ETH it asks for no owner key and sends
  nothing.
- It then writes `PRIVATE_KEY` (removing old keeper keystore names) and the
  `KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN` pair to
  `~/.config/aave-keeper/secrets.env` at mode 600. It never prints or logs a
  key, password or token, and puts none on a command line.
- When the keys are saved, it moves any active `DEPLOY_KEY=...` or
  `export DEPLOY_KEY=...` line in the repo `.env`,
  `~/.config/aave-keeper/secrets.env` or `~/.config/aave-keeper/.env` to
  `<file>.deploy-key.bak` at mode 600, strips it from the live file and
  continues; the backup is never deleted and stays mode 600. A `DEPLOY_KEY` in
  the parent process environment refuses with the exact source named as the
  parent shell; `~/.bashrc` and `~/.profile` are not touched.
- It runs the readiness check, prints every row, and refuses to start on any
  `FAIL` row anywhere in the output, even when the readiness line says PASS
  40/40. The readiness line must be exactly
  `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after it.
  It refuses a `READINESS: FAIL 35/40` line, a `FAIL` row beside a PASS line,
  trailing text after the line, a missing policy suffix, a missing readiness
  line, empty output, a wrong count or a skipped check. On a refusal it prints
  `finish: readiness check refused: ... The keeper was not started.`, exits
  non-zero and starts no keeper process. On a pass it runs `keeper live` and
  verifies `keeper status` shows `UP — pid <number>` and
  `READY — readiness PASS 40/40 and the operator is funded`, and the live log
  shows keeper starting in `"mode":"LIVE"`. It then runs `npm run keeper:alive`
  and requires `result : ALIVE` with a real heartbeat age, then prints the finish
  report. The one-line live command above also ends with `npm run keeper:alive`
  so the liveness check is the last thing Chenzo runs.
- Any failed check exits non-zero with a plain message and no further action.

## Read-only status command

The status command reads only. It signs nothing, sends nothing and writes no
file. Every value line names the source URL and the UTC time it was read. It
exits 0 when every read succeeds, even when the owner is short or readiness has
FAIL rows. Any failed read prints `FAILED — <reason>` and exits 1, never zero.
The shortfall uses the same shared funding helper as the finish command.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet
```

The readiness line runs the same read-only `scripts/preflight.ts` check as
`keeper status`. It prints the pass count, the fail count and each failing row
name. Both this command and `npm run gate:100` run preflight with the baked
mainnet env (`mainnetPreflightEnv`): chain 1, roles, dry run and the phone alert
channel, so `alert configuration` passes as it does under `keeper status`.

### Status sample today

Read-only status run on 2026-12-18 at 23:08:45–23:08:47 UTC, source
`https://ethereum-rpc.publicnode.com`, chain 1, block 26,660,425. No signer key
was loaded, so the five failing rows are the signer rows. The operator already
holds the `0.005` ETH target, so the owner needs `0` wei and the shortfall is
`0` wei. It sent nothing, wrote nothing and exited 0 because every read
succeeded. If a key for another address is loaded (for example the old operator
`0xB2B3…13A0`), `roles configured` replaces `owner separated from keeper` in
the five failing rows.

```text
mainnet status: read-only — signs nothing, sends nothing, writes nothing. Every value line names its source URL and UTC read time.
chain id             : 1 (Ethereum mainnet) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
block                : 26660425 — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
owner                : 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
owner balance        : 182879385719561 wei (0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
operator             : 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
operator balance     : 6881669985099840 wei (0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
operator nonce       : 2 — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
owner funding target : 0 wei = 0 wei send + 0 wei gas (operator holds 6881669985099840 wei, at or above the 5000000000000000 wei target (0.005 ETH); no funding transaction is sent) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
owner shortfall      : 0 wei (owner holds 182879385719561 wei; needs 0 wei) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 23:08:45 UTC
readiness            : FAIL 35/40 — pass 35, fail 5 — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper — source https://ethereum-rpc.publicnode.com via scripts/preflight.ts — read 2026-12-18 23:08:47 UTC
```

## 100/100 gate command

The gate command sends nothing on chain. It prints twelve gate lines as PASS or
FAIL with the exact value, source and UTC read time, then a summary count. It
exits non-zero if any line fails. A missing optional env value prints
`NOT LOADED` and is not a failure. The gate runs the full verify suite, which
writes build and test artifacts, and it runs `scripts/preflight.ts`, which may
read a loaded signer in memory. When full verify fails, the `full verify` line
prints the exit code and the first error line from its output. Full verify runs
the contract suite, so Foundry (`forge`) must be installed first: run
`curl -L https://foundry.paradigm.xyz | bash` and then `foundryup`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run gate:100
```

The lines cover chain id, contract code, owner address, operator address,
signer check, operator balance against 0.005 ETH, readiness 40-check count with
each failing row named, full verify exit code, strict problems count, proof
header against proof rows, webhook env pair and the docs rollback section. Its
readiness line uses the same baked mainnet preflight env as `status:mainnet`, so
the alert channel passes there too.

The four manual steps below are the same work one step at a time.

## Step 1 — Load the operator key for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f

The command reads the key with echo off, refuses any address other than the
on-chain operator, removes `KEYSTORE_FILE` and its password names from
`~/.config/aave-keeper/secrets.env`, and writes `PRIVATE_KEY` to that file at
mode 600. On later runs the one-line finish command reuses this saved key and
skips the prompt; `RESET_KEYS=1` or `--reset-keys` forces the prompt again. If
`keeper status` reports two signing sources, comment out the old
`KEYSTORE_FILE` line in `$HOME/aave-keeper-base/.env` and run the command again.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs'; import { dirname } from 'node:path'; import { privateKeyFromEnv } from './src/config.ts'; import { privateKeyToAccount } from 'viem/accounts'; import { readHiddenLine } from './src/hidden-input.ts'; import { userSecretsPath } from './src/secrets.ts'; const raw = await readHiddenLine('Operator private key (hidden; paste or type, then Enter): '); const pk = privateKeyFromEnv(raw, 'PRIVATE_KEY'); if (pk === undefined) throw new Error('no key was typed; nothing was saved'); const a = privateKeyToAccount(pk).address; const target = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'; if (a.toLowerCase() === target.toLowerCase()) { const f = userSecretsPath(); mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); let s = existsSync(f) ? readFileSync(f, 'utf8') : ''; const drop = ['PRIVATE_KEY=', 'KEYSTORE_FILE=', 'KEYSTORE_PASSWORD=', 'KEYSTORE_PASSWORD_FILE=']; s = s.split('\n').filter((l) => drop.every((p) => l.startsWith(p) === false)).join('\n'); s = s.trimEnd() + '\nPRIVATE_KEY=' + pk + '\n'; writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600); console.log('saved PRIVATE_KEY for ' + a + ' to ' + f + ' (mode 600)'); } else { throw new Error('that key controls ' + a + ', not the operator ' + target + '; nothing was saved'); }"
```

Proof: run the status line below. The readiness `keeper funded` row uses the
`MIN_SIGNER_ETH` floor (`0.005` ETH by default). The operator balance
`0.00688166998509984` ETH (`6881669985099840` wei) is above that floor, so
loading this key clears all five failing rows (`signer key`, `keeper funded`,
`signer is the contract operator`, `keeper authorised`, `owner separated from
keeper`) and the readiness line must show `PASS 40/40`. The missing webhook
stays a warning, not one of the 40 rows. If the balance is below 0.005 ETH,
only `keeper funded` may remain failed. The rows `signer key`, `roles
configured`, `signer is the contract operator`, `keeper authorised` and
`owner separated from keeper` must pass.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && keeper status
```

## Step 2 — Fund the operator to 0.005 ETH from owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a

The command reads the operator balance and sends only the shortfall from the
owner to the operator to reach the `0.005` ETH target
(`5000000000000000` wei), at most `5000000000000000` wei. When the operator
already holds the target it prints that balance, sends nothing and asks for no
owner key. When a send is needed, it uses the saved owner keystore at
`~/.config/aave-keeper/owner-keystore.json` and asks for its password, or asks
for the owner key with echo off when no keystore exists. It refuses a wrong
owner key and refuses when the owner cannot pay the amount being sent plus
`21000` gas times the gas price. This `0.005` ETH target is the same number as
the readiness `keeper funded` and `keeper live` `MIN_SIGNER_ETH` floor.

At 2026-12-18 23:08:45 UTC the owner held `182879385719561` wei
(`0.000182879385719561` ETH) and the operator held `6881669985099840` wei
(`0.00688166998509984` ETH), which is above the `5000000000000000` wei target.
The send is `0` wei and the owner needs `0` wei, so no funding transaction is
sent and no ETH needs to be sent to the owner address
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { readFileSync, existsSync } from 'node:fs'; import { createPublicClient, createWalletClient, formatEther, getAddress, http, parseEther } from 'viem'; import { mainnet } from 'viem/chains'; import { privateKeyToAccount } from 'viem/accounts'; import { privateKeyFromEnv } from './src/config.ts'; import { readHiddenLine } from './src/hidden-input.ts'; import { decryptKeystore } from './src/signer.ts'; import { ownerKeystorePath } from './src/phone-command.ts'; const owner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a'; const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'; const rpc = 'https://ethereum-rpc.publicnode.com'; const client = createPublicClient({ chain: mainnet, transport: http(rpc) }); const target = parseEther('0.005'); const before = await client.getBalance({ address: getAddress(operator) }); if (before >= target) { console.log('operator already holds ' + formatEther(before) + ' ETH at ' + operator + ' (target 0.005 ETH); nothing was sent'); } else { const amount = target - before; const file = ownerKeystorePath(); let key; if (existsSync(file)) { const password = (await readHiddenLine('Owner keystore password (hidden): ')).trim(); if (password === '') throw new Error('no password was typed; nothing was sent'); const k = decryptKeystore(readFileSync(file, 'utf8'), password); if (k.address.toLowerCase() === owner.toLowerCase()) key = k.privateKey; else throw new Error('that keystore controls ' + k.address + ', not the owner ' + owner + '; nothing was sent'); } else { const raw = await readHiddenLine('Owner private key (hidden; paste or type, then Enter): '); const pk = privateKeyFromEnv(raw, 'OWNER_KEY'); if (pk === undefined) throw new Error('no owner key was typed; nothing was sent'); const a = privateKeyToAccount(pk).address; if (a.toLowerCase() === owner.toLowerCase()) key = pk; else throw new Error('that key controls ' + a + ', not the owner ' + owner + '; nothing was sent'); } const ownerBefore = await client.getBalance({ address: getAddress(owner) }); const gasPrice = await client.getGasPrice(); const fee = gasPrice * 21000n; if (ownerBefore < amount + fee) throw new Error('owner ' + owner + ' holds ' + formatEther(ownerBefore) + ' ETH, short for ' + formatEther(amount) + ' ETH plus about ' + formatEther(fee) + ' ETH gas; nothing was sent'); const wallet = createWalletClient({ account: privateKeyToAccount(key), chain: mainnet, transport: http(rpc) }); const hash = await wallet.sendTransaction({ to: getAddress(operator), value: amount }); console.log('sent ' + formatEther(amount) + ' ETH from owner to operator; tx ' + hash); const receipt = await client.waitForTransactionReceipt({ hash }); if (receipt.status === 'success') { console.log('confirmed in block ' + receipt.blockNumber + '; operator balance now ' + formatEther(await client.getBalance({ address: getAddress(operator) })) + ' ETH'); } else { throw new Error('transaction ' + hash + ' reverted'); } }"
```

Proof: run the status line below. The operator balance line must show
`0.005` ETH or more at `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; today it
shows `6881669985099840` wei (`0.00688166998509984` ETH), so no transfer is
needed. With Step 1 done the readiness line must show `PASS 40/40`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && keeper status
```

## Step 3 — Set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN

The command asks for the relay keeper token with echo off and writes both names
to `~/.config/aave-keeper/secrets.env` at mode 600, with
`KEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper`. It
never prints the token. On later runs the one-line finish command reuses the
saved token and skips the prompt; `RESET_KEYS=1` or `--reset-keys` forces the
prompt again.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs'; import { dirname } from 'node:path'; import { readHiddenLine } from './src/hidden-input.ts'; import { userSecretsPath } from './src/secrets.ts'; const t = (await readHiddenLine('Relay keeper token (hidden; paste or type, then Enter): ')).trim(); if (t === '') throw new Error('no token was typed; nothing was saved'); const f = userSecretsPath(); mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); let s = existsSync(f) ? readFileSync(f, 'utf8') : ''; const drop = ['KEEPER_WEBHOOK_URL=', 'KEEPER_WEBHOOK_TOKEN=']; s = s.split('\n').filter((l) => drop.every((p) => l.startsWith(p) === false)).join('\n'); s = s.trimEnd() + '\nKEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper\nKEEPER_WEBHOOK_TOKEN=' + t + '\n'; writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600); console.log('saved KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to ' + f + ' (value not printed, mode 600)');"
```

Proof: run `keeper status`. The line `warning: keeper webhook` must be gone
from below the readiness line.

## Step 4 — Start the keeper in live mode

`keeper live` runs the same strict readiness gate. It refuses to start on any
`FAIL` row anywhere in the output and unless the readiness line is exactly
`READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after it, with
no skip, and the operator holds at least the `0.005` ETH `MIN_SIGNER_ETH`
floor. That is the same `0.005` ETH finish target. On success it starts the
keeper with `DRY_RUN=false`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && keeper live
```

Proof: `keeper status` must show `UP — pid <number>` on the `keeper process`
line and `READY — readiness PASS 40/40 and the operator is funded` on the
`live mode` line. The log from `keeper logs live` must contain `keeper starting`
with `"mode":"LIVE"`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && keeper logs live
```

## Check the keeper is alive after it starts

After `keeper live` starts the keeper, run this one line in Termux. It is
read-only: it signs nothing, sends nothing and writes nothing.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run keeper:alive
```

It reads the keeper lock file (`state/keeper.lock`) and the heartbeat file
(`state/keeper-heartbeat.json`) and shows the keeper process (`UP` with its
pid), the last heartbeat time, the heartbeat age, and the heartbeat detail.
Every value names its source file and California read time. The heartbeat is
stale when its age is above `120000` ms, the threshold in
`src/self-repair.ts` (`DEFAULT_REPAIR_CONFIG.restartAfterMs`). If the process
is dead, a file is missing or unreadable, the heartbeat file is corrupt, the
pids do not match, or the heartbeat is stale, it prints a loud `FAILED:` line
with the reason and exits 1. It never reports a missing read as zero or none.
Audit: [m205 keeper alive audit](audit/m205-keeper-alive-audit-2026-12-19.md).

## Fresh readiness snapshot

Read-only run on 2026-12-18 at 02:17:40–02:17:41 UTC, source
`https://ethereum-rpc.publicnode.com`, chain 1, block 26,654,194. No signer key
was loaded. No key was used to sign and nothing was sent.

`READINESS: FAIL 35/40 (policy a0ec54052d81)`

| Failing check | Detail |
| --- | --- |
| `signer key` | no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY |
| `keeper funded` | cannot check without a signer |
| `signer is the contract operator` | no signer |
| `keeper authorised` | no signer |
| `owner separated from keeper` | owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none |

Warning: `keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone`.

Other reads at the same block: contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`
with 7,678 bytes and `operator()` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`;
operator balance `6881669985099840` wei (`0.00688166998509984` ETH), above the
`0.005` ETH finish target and floor; owner balance `182879385719561` wei
(`0.000182879385719561` ETH); `keeper status` reports the missing webhook as a
warning only.

After Step 1 loads the key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, all
five rows pass and `keeper status` shows `PASS 40/40`; the webhook warning stays
until Step 3.
