# Run the phone live finish and liveness check

[← docs map](INDEX.md)

Read-only instructions for Chenzo for PHONE (Termux) on vdizzle. The page
gives one paste line, the exact strings to expect, and the next step for each
failure. No phone run was made for this page. The strings come from
[READINESS-BLOCKERS.md](READINESS-BLOCKERS.md) and the source files named
below. No key is printed, put on a command line, or written in a repo file.

## The one line for PHONE (Termux)

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive && echo "VERDICT: PASS - finish and keeper:alive both exited 0" || echo "VERDICT: FAIL - read the last FAILED or finish line above and follow docs/RUN-PHONE-LIVE.md"
```

Paste the line exactly as shown. It has no line break and no heredoc. It moves
to the repo, pulls, runs the finish script with `LIVE=1` and the publicnode RPC
URL, runs `npm run keeper:alive`, then prints the verdict. It never prints the
operator key. The key is typed at the hidden prompt.

The first run may ask for the operator key, then for the relay keeper token.
Both prompts use echo off. On a later run it reuses valid saved values from
`~/.config/aave-keeper/secrets.env` and skips those prompts. The command has a
5 minute limit. If it has not finished in 5 minutes, press Ctrl+C and read the
output.

## Values to supply and defaults already correct

### Values he must supply

| Value | How he supplies it | File and line |
| --- | --- | --- |
| `LIVE=1` | Prefix on the command. Without it the finish script stays in dry mode. | `src/phone-finish.ts:104-107` (`LIVE` read at line 106); `deploy/termux/finish-mainnet.sh:12` |
| `RPC_URL=https://ethereum-rpc.publicnode.com` | Prefix on the command. One https URL, no comma. | `src/phone-finish.ts:193-205`; `scripts/finish-mainnet.ts:44` |
| Operator private key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | Type at the hidden prompt `Operator private key (hidden; paste or type, then Enter): ` when no valid saved key exists. Stored as `PRIVATE_KEY` in the phone secret file at mode 600. | Prompt `src/phone-finish.ts:582`; address check `src/phone-finish.ts:596-600`; file path `src/secrets.ts:48-66`; mode 600 write `scripts/finish-mainnet.ts:63-91`; saved line `src/phone-finish.ts:695-700` |
| Relay keeper token | Type at the hidden prompt `Relay keeper token (hidden; paste or type, then Enter): ` only when no valid saved token exists. | `src/phone-finish.ts:632`; stored as `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` at `src/phone-finish.ts:703-710` |
| `RESET_KEYS=1` (optional) | Put it before `LIVE=1` only to force fresh hidden prompts. The script flag is `--reset-keys`. | `src/phone-finish.ts:111-112`; `deploy/termux/finish-mainnet.sh:20-26` |

He does not supply the owner key today. The recorded operator balance in
[READINESS-BLOCKERS.md](READINESS-BLOCKERS.md) is `0.00688166998509984` ETH,
above the `0.005` ETH target. The finish script asks for the owner key only
when a funding send is needed, at `src/phone-finish.ts:659-660`. The target and
maximum send are `0.005` ETH (`5000000000000000` wei) at
`src/finish-plan.mjs:20-24`.

### Defaults already correct

| Setting | Value | File and line |
| --- | --- | --- |
| Chain | `CHAIN_ID=1` | `src/phone-command.ts:21`; `src/finish-plan.mjs:8` |
| Keeper and readiness RPC list | `RPC_URL=https://ethereum-rpc.publicnode.com,https://rpc.flashbots.net` | `src/phone-command.ts:22` |
| Head socket | `WS_RPC_URL=wss://eth.drpc.org` | `src/phone-command.ts:23` |
| Poll times | `POLL_MS=12000`, `ORACLE_POLL_MS=12000`, `SWEEP_MS=60000` | `src/phone-command.ts:24-26` |
| Owner address | `OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `src/phone-command.ts:27`; `src/finish-plan.mjs:10` |
| Operator address | `OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `src/phone-command.ts:28`; `src/finish-plan.mjs:11` |
| Alert channel | `ALERT_NTFY_URL=https://ntfy.sh`, `ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd` | `src/phone-command.ts:29-30`; `src/finish-plan.mjs:13-14` |
| Live mode switch | `DRY_RUN=false` for the live keeper | `src/phone-command.ts:127-132`; `src/phone-finish.ts:106` |
| Relay webhook URL | `https://honeycomb-relay.chronos707.workers.dev/keeper` | `src/phone-finish.ts:48` |
| Signer floor and target | `MIN_SIGNER_ETH=0.005`, target `5000000000000000` wei, max send `5000000000000000` wei | `src/config.ts:733`; `src/finish-plan.mjs:20-24` |
| Phone secret file | `~/.config/aave-keeper/secrets.env` (`/data/data/com.termux/files/home/.config/aave-keeper/secrets.env` on Termux), folder mode 700, file mode 600 | `src/secrets.ts:48-66`; `scripts/finish-mainnet.ts:63-91` |
| Liveness stale threshold | `120000` ms | `src/self-repair.ts:100`; `scripts/keeper-alive.ts:25` |

The `RPC_URL` on the command line is used by the finish checks in
`scripts/finish-mainnet.ts:44`. Readiness and the live keeper use the baked
list at `src/phone-command.ts:22`.

## Exact PASS strings

These five rows are quoted word for word from
[READINESS-BLOCKERS.md](READINESS-BLOCKERS.md) lines 82 to 86. The terminal pads
spaces so columns line up. The words and values are these.

```text
PASS  signer key  loaded from PRIVATE_KEY, address 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  keeper funded  0.00688166998509984 ETH on ethereum (floor 0.005 ETH)
PASS  signer is the contract operator  operator() = 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, the signing key
PASS  keeper authorised  signer is the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  owner separated from keeper  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
```

These four lines are quoted word for word from
[READINESS-BLOCKERS.md](READINESS-BLOCKERS.md) lines 116 to 118. `<number>` is
the runtime value.

```text
readiness         : PASS 40/40 (policy a9214d25a13e)
live mode         : READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)
keeper process    : UP — pid <number>
result            : ALIVE — keeper process pid <number> is up and the heartbeat is fresh (age <number> ms at or below threshold 120000 ms)
```

These lines from the finish script confirm the same result. They are from
`src/phone-finish.ts:730-766` and the verdict at the end of the command.

```text
finish: readiness gate — OK: READINESS: PASS 40/40 (policy a9214d25a13e)
finish: keeper liveness — ALIVE: pid <number>, heartbeat age <number> ms, mode LIVE.
finish: report — LIVE complete: readiness READINESS: PASS 40/40 (policy a9214d25a13e), keeper UP (pid <number>), liveness ALIVE (heartbeat age <number> ms), log shows mode LIVE; all four steps are complete.
VERDICT: PASS - finish and keeper:alive both exited 0
```

## Exact FAIL lines and next step

### Key refusal and readiness failure

| Exact line to look for | What to do next |
| --- | --- |
| `finish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.` | The key was not in the right shape. Copy the operator private key again. Remove spaces and line breaks. It must be 64 hex characters, with or without the `0x` prefix. Paste the line again and type the key again. Nothing was stored or sent. |
| `finish: no operator key was typed. Nothing was sent and nothing was written.` | The prompt got an empty line. Paste the line again, paste the operator key, then press Enter. Nothing was stored or sent. |
| `finish: that key controls <address>, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Nothing was sent and nothing was written.` | That key is for another address. Use the key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, never the owner key or the old operator key. Nothing was stored or sent. Paste the line again with the right key. |
| `finish: stopped: no terminal for a hidden prompt: run this command in the phone terminal, not a pipe or a file` | The command needs a real terminal for the hidden prompt. Run it directly in Termux, not through a pipe, a file or a non-terminal tool. |
| `finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.` | A shell has `DEPLOY_KEY` exported. In that Termux shell run `unset DEPLOY_KEY`, then paste the one line again. Nothing was stored or sent. |
| `finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) (failed: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). The keeper was not started.` | The signer key did not load. Fix the key refusal above, then paste the line again. If a different row fails, fix that row first. The keeper was not started. |
| `finish: STOP — owner balance is short by <number> wei: holds <number> wei, needs <number> wei (<number> wei send + <number> wei gas). Fund 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a first. Nothing was sent and nothing was written.` | The operator fell below the `0.005` ETH floor and the owner cannot cover the shortfall. Stop and record the full line. Fund the owner or operator first, then paste the line again. Nothing was stored or sent. |

If the key was not loaded, these five rows from
[READINESS-BLOCKERS.md](READINESS-BLOCKERS.md) lines 82 to 86 come back:

```text
FAIL  signer key  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
FAIL  keeper funded  cannot check without a signer
FAIL  signer is the contract operator  no signer
FAIL  keeper authorised  no signer
FAIL  owner separated from keeper  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
```

Next: the key was not accepted. Fix the key refusal above, or paste the line
again and type the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
The keeper was not started.

### Keeper live and liveness failure

| Exact line to look for | What to do next |
| --- | --- |
| `keeper: keeper is already running (pid <number>); run keeper stop before keeper live` | Another keeper is running. On PHONE (Termux) run `cd "$HOME/aave-keeper-base" && keeper stop`. Wait for it to stop, then paste the one line again. The saved operator key is reused. |
| `keeper: live refused: <reason>. Nothing was started and nothing was signed.` | Read `<reason>`. Fix readiness or the operator balance, then paste the line again. Nothing was started or signed. |
| `finish: keeper live exited with status <number>.` | Read the `keeper:` line directly above and use its next step. If no line is above it, run `cd "$HOME/aave-keeper-base" && keeper status` on PHONE and read the blocked reason. |
| `finish: keeper live check failed: keeper status does not show UP — pid <number>.` | The keeper did not show as running. On PHONE run `cd "$HOME/aave-keeper-base" && keeper status`. If it is down, run `keeper stop` only if a stale lock exists, then paste the one line again. If it is up, do not start a second copy: stop it first with `keeper stop`. |
| `finish: keeper live check failed: keeper status does not show READY — readiness PASS 40/40 and the operator is funded.` | Run `cd "$HOME/aave-keeper-base" && keeper status` on PHONE. Fix the readiness or balance line it shows. Stop any running keeper with `keeper stop`, then paste the one line again. |
| `finish: keeper live check failed: the live log does not show keeper starting with "mode":"LIVE".` | Run `cd "$HOME/aave-keeper-base" && keeper logs live` on PHONE. If the live log does not show the live start, run `keeper stop`, then paste the one line again. |
| `finish: keeper liveness check failed: <reason>.` | Run `keeper status` and `npm run keeper:alive` on PHONE. Read the `FAILED:` line. If a keeper is still running, run `keeper stop` before you paste the one line again, because `keeper live` refuses an existing keeper. |
| `result            : FAILED — the keeper is not confirmed alive and beating` | Read the `FAILED:` lines above this line and use the matching row below. Run `keeper status` and `keeper logs live` on PHONE. |
| `FAILED: keeper process state is UNKNOWN — state/keeper.lock cannot be read: file is missing` | No usable lock file. The keeper is not confirmed running. Run `keeper status` on PHONE. If it is down, paste the one line to start it. If the reason says `could not be read`, read the error text and fix that file permission or path first. |
| `FAILED: keeper process is dead — pid <number> from state/keeper.lock is not alive (signal 0)` | The keeper process stopped. Run `cd "$HOME/aave-keeper-base" && keeper logs live` on PHONE, then paste the one line to start it again. |
| `FAILED: heartbeat is UNKNOWN — state/keeper-heartbeat.json cannot be read: file is missing` | The heartbeat file is missing or unreadable. Wait 5 seconds and run `cd "$HOME/aave-keeper-base" && npm run keeper:alive` on PHONE. If it still fails, run `keeper logs live`, then `keeper stop`, then paste the one line again. If the reason says `could not be read`, read the error text and fix that file path or permission first. |
| `FAILED: heartbeat pid <number> from state/keeper-heartbeat.json does not match keeper lock pid <number> from state/keeper.lock` | The heartbeat is from another process. Run `cd "$HOME/aave-keeper-base" && keeper stop` on PHONE, then paste the one line again. |
| `FAILED: heartbeat is stale — age <number> ms is above threshold 120000 ms` | The keeper is not beating within 2 minutes. Check that the phone is awake and online. Run `keeper logs live`, then `keeper stop`, then paste the one line again. |
| `VERDICT: FAIL - read the last FAILED or finish line above and follow docs/RUN-PHONE-LIVE.md` | Find the last line that starts with `FAILED:`, `finish:`, `keeper:` or `READINESS: FAIL` above the verdict. Use the matching row in this page. If the output stops at `git pull` or the network, check the phone connection and paste the line again. |

The matching `keeper process    : FAILED — ...` and
`last heartbeat    : FAILED — ...` lines also mean failure. Use the `FAILED:`
reason line above them to choose the next step.

### Phone, dependency and RPC failure

| Exact line to look for | What to do next |
| --- | --- |
| `This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.` | Run the line on PHONE in Termux. It refuses on the laptop or a cloud workspace. |
| `finish: node is not on PATH. Run: pkg install -y nodejs-lts` | On PHONE (Termux) run `pkg install -y nodejs-lts`, open a new Termux session, then paste the one line again. |
| `finish: dependencies are missing in /data/data/com.termux/files/home/aave-keeper-base. Run: cd "/data/data/com.termux/files/home/aave-keeper-base" && npm ci` | Run `cd "$HOME/aave-keeper-base" && npm ci` in Termux. Wait for it to finish, then paste the one line again. |
| `finish: RPC_URL is not set. Set RPC_URL=https://ethereum-rpc.publicnode.com and run again. Nothing was done.` | Paste the exact one line from this page. Do not remove the `RPC_URL=` part. |
| `finish: RPC_URL must be one URL for this command, not a comma-separated list. Nothing was done.` | Use the exact one URL from the line: `RPC_URL=https://ethereum-rpc.publicnode.com`. |
| `finish: RPC_URL must be an https URL (a local http URL is accepted only for tests). Nothing was done.` | Use the exact https URL from the line: `RPC_URL=https://ethereum-rpc.publicnode.com`. |

## If the phone says the key file already exists

The finish command has no "already exists" refusal for the operator key file.
An existing regular `~/.config/aave-keeper/secrets.env` is normal. On a rerun the
finish script reads it first (`src/phone-finish.ts:544`). If the saved
`PRIVATE_KEY` controls the operator it prints:

```text
finish: using saved operator key for 0x7e0E...350f
```

Then it skips the key prompt. It rewrites the file at mode 600
(`src/phone-finish.ts:695-700`, `scripts/finish-mainnet.ts:63-91`). Do nothing
for this message. The saved key is reused.

To force a fresh hidden prompt, put `RESET_KEYS=1` before `LIVE=1` on the same
line:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && RESET_KEYS=1 LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive && echo "VERDICT: PASS - finish and keeper:alive both exited 0" || echo "VERDICT: FAIL - read the last FAILED or finish line above and follow docs/RUN-PHONE-LIVE.md"
```

The only "already exists" message in this repository is for the owner keystore,
not the operator key:

`keeper: owner keystore already exists at /data/data/com.termux/files/home/.config/aave-keeper/owner-keystore.json; delete it or run keeper save-owner-keystore --replace. Nothing was saved.`

That message comes from `keeper save-owner-keystore`
(`scripts/keeper-command.ts:580`, `src/phone-command.ts:210`). The finish
command does not call it. While the operator holds at least `0.005` ETH, the
finish command asks for no owner key (`src/phone-finish.ts:659-660`). Do nothing
for this command. Do not delete the owner keystore for this command. Only if you
separately want to replace it, run `cd "$HOME/aave-keeper-base" && keeper save-owner-keystore --replace`
on PHONE (Termux).

If the finish script refuses the secret path, it is a symlink or not a regular
file. The exact lines are `... is a symlink; refusing to overwrite it. Nothing was written.`
or `... is not a regular file; refusing to overwrite it. Nothing was written.`
from `scripts/finish-mainnet.ts:80-102`. Check the path with `ls -l`. Make
`~/.config/aave-keeper/secrets.env` a regular file owned by you, keep a backup
of any old target, then paste the one line again. Never write through a symlink.

If `keeper status` reports two signing sources, the finish script removes
`KEYSTORE_FILE`, `KEYSTORE_PASSWORD` and `KEYSTORE_PASSWORD_FILE` from the repo
`.env` before readiness (`scripts/finish-mainnet.ts:201-213`). If the message
still appears, comment out the old `KEYSTORE_FILE` line in
`$HOME/aave-keeper-base/.env` and run the line again
(`docs/PHONE-COMPLETE-STEPS.md:316-318`).

## If the key is refused

The finish script refuses a key before it writes or sends anything. Match the
exact line from the table above.

- Shape refusal: `finish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.` Copy the operator key again. Remove spaces and line breaks. Paste the line and type the key again.
- Empty prompt: `finish: no operator key was typed. Nothing was sent and nothing was written.` Paste the line again and type the key, then press Enter.
- Wrong address: `finish: that key controls <address>, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Nothing was sent and nothing was written.` Use the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Nothing was stored or sent.
- Saved key not valid: `finish: saved operator key is not valid: it controls <address>, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; replacing it with a prompt.` This is not a stop. Type the correct operator key at the prompt that follows. `RESET_KEYS=1` forces the prompt if needed.
- No terminal: `finish: stopped: no terminal for a hidden prompt: run this command in the phone terminal, not a pipe or a file`. Run the line directly in Termux.
- `DEPLOY_KEY` in the shell: `finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.` Run `unset DEPLOY_KEY` in the same Termux shell, then paste the one line again.

## Blocker check

Nothing in the script blocks this command today: the Termux guard at `deploy/termux/finish-mainnet.sh:15-18` passes on the phone, `LIVE=1` is read at `src/phone-finish.ts:106`, and the supplied `RPC_URL` passes `finishEnvRefusal` at `src/phone-finish.ts:193-205`; the only conditional refusals are an already-running keeper at `scripts/keeper-command.ts:476` (run `keeper stop` first) and the dependency guard at `deploy/termux/finish-mainnet.sh:35` (run `npm ci` if `node_modules/tsx` is missing).

## RPC host check

`docs/TERMUX.md:99` now matches `src/phone-command.ts:22` exactly:
`RPC_URL=https://ethereum-rpc.publicnode.com,https://rpc.flashbots.net`. No
other doc line disagrees with the code on RPC hosts.
