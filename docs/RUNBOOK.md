# Locked runbook v1.0

Front door for the locked runbook, version **v1.0**, locked 2026-12-21 PT.
Sections live in `docs/runbook/` and start at [docs/runbook/README.md](runbook/README.md).

- `npm run check:runbook-lock` fails when a section, count, token, table or passed gate stops matching code or config.
- `npm run runbook:sync` mirrors the runbook to Supabase `public.shared_runbook`; a missing key is FAILED, never synced.

[← docs map](INDEX.md)

Procedures, not background. Background is in [SECURITY.md](SECURITY.md) and
[POLICY.md](POLICY.md). Every command here is read-only unless the step says it
sends a transaction.

## Roles

| Role | Key | May | Must never |
| --- | --- | --- | --- |
| Owner | Cold / multisig | Receive profit, set or revoke the operator, pause, rescue dust | Run continuously on a networked host |
| Operator | Hot keeper key | Liquidate | Hold the owner key, or be the owner address |
| Watcher | Anyone | Read the chain, verify the audit chain, raise alerts | Sign |

If `npm run preflight` reports `owner separated from keeper` as FAIL, the roles
are collapsed into one key and the security model in `SECURITY.md` does not
apply. Fix that before any live send.

## Before every session

```bash
npm run ready            # config, keys, policy, sanctions, funding, roles, audit chain
npm run audit:verify -- --require   # the trail from the last run still links and is still there
npm run balance          # signer ETH and every pool reserve it holds
```

`npm run ready` exits non-zero on the first real problem and prints which line
failed. It never signs or sends.

## Which machine

Every command names its machine: `Machine: PHONE (Termux)`,
`Machine: LAPTOP (Ubuntu Terminal)` or `Machine: BOTH (same command on either)`.
[docs/TERMINALS.md](TERMINALS.md) has the two-machine table. `npm run device:report`
prints `DEVICE: phone-termux` or `DEVICE: linux-terminal`, the host, user, shell,
terminal app, node version, repo path, git branch and short commit, which key
names are present or missing in `~/.config/aave-keeper/secrets.env` and the repo
`.env`, and `SUPABASE_URL` present or missing. It never prints a value. A
phone-only script refuses on the laptop with: `This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.`

The pickup box runs `npm run terminal:pickup` in the laptop terminal or phone
Termux. It claims one queued command for this machine from Supabase, runs it,
writes the output back, and refuses dangerous commands and private keys. The
steps, tables and safety refusals are in [docs/TERMINAL-PICKUP.md](TERMINAL-PICKUP.md).

## Import many keys from one document

`npm run secrets:import:all` reads a plain text or `.env` style document (default
`~/keys.txt`), loads every recognised name at once into
`~/.config/aave-keeper/secrets.env` and `~/.config/aave-keeper/cloudflare.env`,
keeps the existing file order, updates a name in place or appends it, and writes
both files at mode 600. Cloudflare and Render deployment names go to
`cloudflare.env`; all other recognised names go to `secrets.env`. The report
prints each key as ADDED, UPDATED, UNCHANGED or IGNORED with the reason, never a
value. A missing, empty or unrecognised document, or a value with whitespace or
an inner quote, is refused and changes nothing.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run secrets:import:all -- ~/keys.txt
```


## 1inch read-only check

`npm run oneinch:check` uses `ONEINCH_API` (exact name from the secret doc) for
one read-only GET through `src/oneinch.ts`: a Classic Swap quote or a Spot Price
read on Ethereum 1, Base 8453 or Arbitrum One 42161. It sends the key only in
the Bearer header, paces at 1 request per second (the documented free limit),
prints the JSON result, and prints `FAILED` with its named code and exits 1 on a
missing key or a failed read. It never signs and never sends.

Machine: BOTH (same command on either)
```bash
npm run oneinch:check -- spot --chain 8453 --tokens 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
```


## Records export

```bash
npm run records:export                          # logs/records-<stamp>.csv
npm run records:export -- --json                # same data on stdout
npm run records:export -- --from-block 66000000 --to-block 66300000
```

Read-only: signs nothing, sends nothing. It joins every `executed` audit line to
its `LiquidationCall` and the oracle price at that block, and writes collateral,
debt, gas and profit per liquidation with exact 8-decimal USD. Rows that cannot
be read are kept with the reason in the `note` column. Values are the protocol
oracle at that block, not an exchange statement — see [COMPLIANCE.md](COMPLIANCE.md).

## Start, stop, restart

On the phone, install the `keeper` command once before any `keeper` line
below. The tracked phone guide is [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md)
(`docs/PHONE-COMPLETE-STEPS.md`).

```bash
cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh
```

```bash
npm run once                       # one dry pass, exits
npm run dev                        # dry loop
keeper live                        # the only live route: readiness 40/40 and operator floor, then DRY_RUN=false
touch STOP                         # graceful stop: the keeper checks this file each tick
rm STOP                            # only after the incident is understood
```

One keeper per key. Two processes with the same key race each other, waste gas,
and make the audit trail ambiguous.

## Keeper webhook

Set these together, or neither. The keeper reports events to the relay route.

| Variable | Value |
| --- | --- |
| `KEEPER_WEBHOOK_URL` | `https://honeycomb-relay.chronos707.workers.dev/keeper` |
| `KEEPER_WEBHOOK_TOKEN` | The relay's `KEEPER_TOKEN` secret. Never paste the value into a document, commit, log, or chat. |

`health_warning` is pushed by the relay at high phone priority; the phone line starts with `health warning` plus the band, health and address.

## Ethereum mainnet (chain 1)

The keeper runs on Base unless `CHAIN_ID=1` is set. With it, `loadConfig` fills
every address from the Ethereum entry in `src/chains.ts`, the keeper calls that
chain's contract, and it refuses a key that is not the contract's `operator()`.
The keeper has not sent a liquidation transaction on chain 1 yet. The contract
is deployed and read-only and dry-run commands have run there.

```bash
cd ~/aave-keeper-base && CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=true npm run once
```

One pass. It reads, prints, signs nothing, and exits.

The live route on mainnet is `keeper live`. It bakes the chain 1 env, runs readiness, and starts only on `READINESS: PASS 40/40` with the operator funded.

```bash
cd ~/aave-keeper-base && keeper live
```

It sends. On the phone, `keeper help` lists every keeper command and daily check with one-line plain words, and `keeper guide` opens the interactive next-step menu and hints (readiness, stale lock, stopped keeper, live block). Both share the colors and structure of `keeper status` and `keeper logs`; color turns off in pipes, log files and CI or with `NO_COLOR=1`, and the log files stay plain and machine-readable.

To prove the keeper is alive and beating after it starts, run the read-only check:

```bash
cd "$HOME/aave-keeper-base" && npm run keeper:alive
```

It reads `state/keeper.lock` and `state/keeper-heartbeat.json` (`KEEPER_LOCK_FILE` and `KEEPER_HEARTBEAT_FILE` override the paths) and prints the keeper process, the last heartbeat time, the heartbeat age and the heartbeat detail, each with its source and California read time. The stale threshold is `120000` ms from `src/self-repair.ts` (`DEFAULT_REPAIR_CONFIG.restartAfterMs`). A missing or damaged file, a dead process, a heartbeat pid that differs from the lock pid or an age above the threshold prints a loud `FAILED:` line with the reason and exits non-zero. A missing read is never reported as zero or none. It signs nothing, sends nothing and writes nothing.

| Item | Value |
| --- | --- |
| `CHAIN_ID` | `1`; `8453` is the default |
| Contract | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, from the chain entry |
| Operator guard | The signing key must equal `operator()`, read from the contract; `OPERATOR_ADDRESS` is not trusted for it |
| Blocks | 12 seconds. `SCAN_BLOCKS`, `POLL_MS` and `REFRESH_MS` are tuned for Base's 200 ms blocks, so their mainnet counts are unmeasured |

`npm run preflight` follows the same `CHAIN_ID`: it prints `chain is ethereum
mainnet` and a `signer is the contract operator` line. The mainnet page is
[MAINNET-DEPLOY.md](MAINNET-DEPLOY.md#running-the-keeper-on-mainnet).

## Always-on (systemd)

Three units in `deploy/systemd/` keep the system running without a terminal. The
files hold no secret: every key, endpoint and limit is read from
`/etc/keeper/keeper.env`.

| Unit | Runs | Restart | Stop |
| --- | --- | --- | --- |
| `keeper.service` | the compiled keeper, the same entry point as `npm start` | `always`, 10 s | SIGTERM, 60 s to finish the tick |
| `keeper-headstart.service` | the measurement through `scripts/headstart-go.mjs` | `on-failure`, 30 s | SIGTERM pauses the chunk, saves the checkpoint and releases the lock |
| `keeper-dashboard.service` | the read-only dashboard (`scripts/serve.ts`), token-gated | `always`, 10 s | SIGTERM |

```bash
# 1. Checkout and dependencies. tsx is a devDependency and the measurement and
#    dashboard run TypeScript through it, so install devDependencies too.
sudo install -d -o keeper -g keeper -m 750 /srv/keeper /etc/keeper
sudo -u keeper git clone <repo> /srv/keeper
cd /srv/keeper && sudo -u keeper npm ci && sudo -u keeper npm run build
sudo -u keeper npm run verify

# 2. One root-owned environment file. systemd reads it, not the keeper user, so
#    600 root is enough; preflight still refuses a readable .env in the checkout.
sudo install -m 600 -o root -g root /dev/null /etc/keeper/keeper.env
sudoedit /etc/keeper/keeper.env     # BASE_RPC_URL, DRY_RUN, DASH_TOKEN, limits

# 3. Units.
sudo install -m 644 deploy/systemd/keeper.service deploy/systemd/keeper-headstart.service deploy/systemd/keeper-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now keeper.service keeper-headstart.service keeper-dashboard.service
```

Check it in this order, and keep the output with the run:

```bash
systemctl is-active keeper.service keeper-headstart.service keeper-dashboard.service
journalctl -u keeper.service -n 50 --no-pager
npm run status                       # the measurement's cursor, counters and skew
npm run audit:verify -- --require    # the chain still links and is still there
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/   # 303 to the login page
```

The keeper takes `state/keeper.lock` at start and refuses to run beside another
keeper: the daily caps live in a state file each process holds in memory, so a
second process is a second budget and a second nonce stream, not a second pair
of eyes. A normal stop (`SIGTERM`, or `--once` finishing) closes the WebSocket RPC
socket, releases the lock and exits once the current pass ends. A lock whose pid
no longer exists is taken over on the next start, so a SIGKILL never needs a file
deleted by hand. While it runs live it also alerts the
channel every six hours with the pass count, the watchlist size and the day's
repaid total — silence then means dead, not quiet. Live mode refuses to start at
all when no channel is configured, because a halt or a failed send would
otherwise be written to a journal nobody is reading.

### What a restart does to the measurement

The unit starts the wrapper, never `scripts/headstart.ts` directly, because the
window is 72 hours and a process lifetime is not. Measured on 6 Dec 2026 by
killing the wrapper and its chunk with SIGKILL at sweep 1 and starting the unit
again:

- `logs/headstart-state.json` kept `startedAt` exactly (`1796585885865`), so the
  end stayed anchored to the original start;
- the restart logged `resuming measurement: 72.0 h left of 72.0 h`, reclaimed the
  lock the dead pid left behind, and counted sweep 2 with an advanced cursor;
- `finishedAt` stayed `null` and `logs/headstart-summary.json` kept counting.

A wrapper that dies without a signal leaves a stale lock; the next chunk detects
the dead pid, says so, and removes it. A chunk that makes no progress stops the
unit instead of looping, which is why the unit is `on-failure`: exit 0 means the
window is over, and a failure means someone should read `npm run status`.

To move the measurement to another host: `systemctl stop keeper-headstart.service`
(which pauses cleanly), copy `logs/headstart-state.json` and `logs/headstart.jsonl`
to the same paths on the new host, set the same `BASE_RPC_URL`, and start the unit
there. The clock does not restart; the gap is written into the journal as a
`resume` line with its length, so the window stays checkable for holes.

These units need a host that stays up. They are not for the build sandbox: a
checkout that is archived and restored has no systemd and no running processes,
and the measurement's elapsed time lives only in the two files above.

## Always-on (phone, Termux)

Four files in `deploy/termux/` keep the phone keeper running and finish the mainnet setup without a terminal:

| File | What it does |
| --- | --- |
| `deploy/termux/install-autostart.sh` | Installs the `keeper` command, runs `install-boot.sh`, and starts `keeper-supervisor.sh` under PM2 with `pm2 save`. |
| `deploy/termux/install-boot.sh` | Writes `~/.termux/boot/start-keeper.sh` so Termux:Boot starts the supervisor on boot. |
| `deploy/termux/keeper-supervisor.sh` | Checks `state/keeper.lock` and runs `keeper live` when `state/keeper-mode` is `live`, otherwise `keeper start`, when the keeper pid is dead. |
| `deploy/termux/finish-mainnet.sh` | One-line check and finish: chain and address checks, owner balance for only the actual send plus gas with exact wei shortfall (zero when the operator already holds the target), at most 0.005 ETH funding, operator key and webhook secret write, readiness rows and `keeper live`. Read-only unless `LIVE=1`. |

```bash
(bash "$HOME/aave-keeper-base/deploy/termux/install-autostart.sh" || bash "$HOME/akb-main/deploy/termux/install-autostart.sh")
```

`npm run finish:mainnet` runs the same finisher (`scripts/finish-mainnet.ts`) without the shell wrapper and needs `RPC_URL`: run `RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=1 npm run finish:mainnet` for the read-only check or `RPC_URL=https://ethereum-rpc.publicnode.com LIVE=1 npm run finish:mainnet` to send and write. Without `RPC_URL` it prints `finish: RPC_URL is not set` and exits 1. `npm run status:mainnet` runs the read-only status command (`scripts/mainnet-status.mjs`): chain id and block, owner address and exact wei balance, operator address, wei balance and nonce, the 0.005 ETH finish target with the exact owner requirement (only the send plus gas, zero when the operator holds the target) and shortfall in wei, and the readiness pass and fail counts with each failing row name. `npm run gate:100` runs the 100/100 gate (`scripts/gate-100.mjs`): it sends nothing on chain, but it runs the full verify suite (which writes build and test artifacts) and runs `scripts/preflight.ts` (which may read a loaded signer in memory). It prints twelve local gate lines with exact values, sources and UTC read times, including readiness 40-check counts, full verify exit code with the first error line when verify fails, strict problem count, proof counts, owner and operator address match, signer env check, operator balance against 0.005 ETH, webhook env pair and the docs rollback section, then a PASS/FAIL summary and a non-zero exit if any line fails. Full verify runs the contract suite, so Foundry (`forge`) must be installed first (`curl -L https://foundry.paradigm.xyz | bash && foundryup`). [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md) has the one-line status, gate, dry-run and live commands.

`npm run status:page` rebuilds `docs/STATUS.md` from repository files with `scripts/status.mjs`; it reads no environment variable, secret file or network, and prints no key or token. The page leads with `## Do this first`, which holds the live finish command from `docs/PHONE-COMPLETE-STEPS.md` on one line with no heredoc or backslash continuation. `npm run check:status` compares `docs/STATUS.md` with what the script writes and exits 1 when they differ; it runs inside `npm run verify`.

`npm run hub:enroll` makes this host's hub device key once and prints the device id, pairing code and owner `loop_device_assign` line. `npm run hub:check` writes one signed mock status row and reads the hub instructions back. Both need `HUB_INGEST_URL` and `HUB_DEVICE_KEY_FILE`; [LOOP.md](LOOP.md#switching-it-on) has the steps.

One line installs the boot script and supervisor. [TERMUX.md](TERMUX.md#6-keep-it-running-247-free-best-effort) has the phone steps and the battery setting.

The phone command has these subcommands. [TERMUX.md](TERMUX.md) has the full steps.

| Command | What it does |
| --- | --- |
| `keeper status` | Shows the process, chain, operator and readiness state without signing. |
| `keeper start` | Starts the mainnet dry run in the background with the baked env. |
| `keeper stop` | Stops the keeper after its current pass and waits for the lock to clear. |
| `keeper live` | Runs the readiness 40/40 and operator floor gate, then starts live mode. |
| `keeper rotate-operator` | Runs the owner operator rotation step; `--dry-run` signs nothing. |
| `keeper allow-paths` | Runs the owner path allowlist step; `--dry-run` signs nothing. |
| `keeper save-owner-keystore` | Saves the owner key into an encrypted keystore; `--replace` overwrites. |
| `keeper logs` | Shows the last 30 lines of the keeper log. |

The first self-repair action is in `src/keeper-repair.ts`. `restartKeeperWhenDown` does nothing when the keeper is alive (`keeper_alive`) and runs `keeper start` when it is down. A failed start returns `keeper start failed`; it is never reported as a restart.

## Cloud Brain checks

### Off-host dead-man heartbeat

The keeper posts `{at, state}` to `POST <BRAIN_URL>/_heartbeat` through
`src/brain-heartbeat.ts` on every pass, at most once per `BRAIN_HEARTBEAT_MS`
(default 120000 ms). `BRAIN_TOKEN` is the Worker's bearer secret; `BRAIN_URL`
defaults to the deployed Worker and never carries a token. The heartbeat is off
when `BRAIN_TOKEN` is unset, so a missing token cannot stop the keeper. Cloud
Brain's `*/5 * * * *` cron checks the KV beat and alerts by ntfy when it is
older than 300000 ms: after the last beat, the alert arrives within 10 minutes
(5 minutes stale plus the next 5-minute tick). The `*/15 * * * *` and
`7 * * * *` schedules still run the brain tick and relay check. Deploy the
Worker with `npm run brain:deploy` before the new schedule is live. Proof:
`GET https://honeycomb-cloud-brain.chronos707.workers.dev/api/heartbeat` shows
the beat age; stop the keeper and an ntfy alert lands within the window.

The Cloud Brain Worker lives in `cloud-brain/` and is not part of the keeper
build. Run its checks from the repository root:

```bash
npm run brain:verify
```

`npm run brain:verify` runs `npm run brain:typecheck`, `npm run brain:test` and
`npm run brain:mutation`. The read-only preflight is `npm run brain:preflight`:
`cloud-brain/scripts/preflight.ts` checks that Supabase table `public.brain_memory`
exists and lists every missing secret name. It makes one read-only GET, writes
nothing and prints names only. The deploy script is `npm run brain:deploy`; it
runs `cloud-brain/scripts/deploy-check.ts` first and refuses loudly when a
required name or the watch source is unset, or when `CLOUDFLARE_API_TOKEN` fails the
offline shape guard `cloudflare-api-token-shape`.
[cloud-brain/README.md](../cloud-brain/README.md) has the Worker secrets and the
deploy blockers. [cloud-brain/DEPLOY.md](../cloud-brain/DEPLOY.md) has the
exact button order and links. [cloud-brain/VERIFY.md](../cloud-brain/VERIFY.md)
has the m166 shield and m164 preflight proofs. The Cloud Brain audit records are
[docs/audit/cloud-brain-guards-2026-12-19.md](audit/cloud-brain-guards-2026-12-19.md),
[docs/audit/cloud-brain-guards-recheck-2026-12-19.md](audit/cloud-brain-guards-recheck-2026-12-19.md)
(m162 re-check and m166 fix record) and
[docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md).


Scripts added after this runbook was locked, all listed in `package.json`: `npm run buckets:enrich`, `npm run buckets:quotes`, `npm run buckets:scan`, `npm run buckets:score`, `npm run check:chains`, `npm run check:dive`, `npm run check:site`, `npm run docs:site`, `npm run crossing:eta`, `npm run crossing:watch`, `npm run dive:board`, `npm run focus:reliquidation`, `npm run health:sweep`, `npm run history:indicators`, `npm run history:scan`, `npm run lint:eslint`, `npm run oneinch:check`, `npm run price:shock`, `npm run radar:scan`, `npm run secrets:import:all`, `npm run site:build`, `npm run site:check`, `npm run site:serve`, `npm run universal:deploy`, `npm run watch:dive`, `npm run watch:near`, `npm run watch:near:alerts` and `npm run winning:scan`.

## First-send rehearsal (local mainnet fork)

The first-send rehearsal (`npm run rehearse:first-send`, `scripts/rehearse-first-send.ts`)
runs one simulated liquidation on a local anvil fork of Ethereum mainnet against
the live FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`. It sends
nothing on mainnet. It assumes the phone signer is present and refuses loudly
when any of the 40 readiness checks fails. With `MAINNET_FORK_RPC_URL` unset it
prints `FORK_RPC_UNSET` and exits 1, never a pass. It prints the gas cost, the
bonus, the zero-line profit floor (net above zero) and the net after gas.

Run it on the phone after Step 1 of [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md),
with the operator key loaded and readiness `PASS 40/40`; it refuses loudly
otherwise. Foundry (`anvil`) must be installed first because the script starts
a local `anvil` fork of mainnet: run `curl -L https://foundry.paradigm.xyz | bash`
and then `foundryup`.

```bash
MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run rehearse:first-send
```

[verification/first-send-rehearsal.md](verification/first-send-rehearsal.md) has
the current result and the fork test plan.

## Deploy (first time)

The deployment is signed on this host by the keeper key. The owner is a
constructor argument and is a cold wallet on a phone, so the key that signs the
deploy holds the operator role and never the owner role. There is no owner key on
this host to protect, because there is no owner key here at all.

```bash
# 1. Build and prove
npm run check:all                   # verify:strict followed by the AGENTS.md conformance check
npm run verify                     # includes the contract suite
npm run check:stats                # stored figures and test counts stay at or above their source
npm run audit:connections          # read-only chain read of every contract connection; writes data/contract-connections-<date>.json; exit 1 on a failed read
FORK_RPC_URL=https://base-rpc.publicnode.com npm run test:fork

# 2. Name the three addresses. OWNER_ADDRESS is the phone wallet's address — a
#    string, never a private key in this environment. OPERATOR_ADDRESS is the
#    keeper. DEPLOYER_ADDRESS is the funded wallet the deploy key resolves to.
OWNER_ADDRESS=<cold owner address>      # the phone wallet
OPERATOR_ADDRESS=<hot keeper address>   # KEYSTORE_FILE / PRIVATE_KEY on this host
DEPLOYER_ADDRESS=<funded deployer>      # the address the deploy key resolves to

# 3. Deploy process gate: five agents, verify exit 0, real-state proof, completed_stages row, rollback line (sends nothing)
npm run deploy:gate

# 4. Preflight and inspect (sends nothing)
npm run deploy:contract

# 5. Deploy, signed by the keeper key; --confirm runs npm run deploy:gate again first
npm run deploy:contract -- --confirm

# 6. Record and verify
#    put FLASH_LIQUIDATOR=<address> in .env / Secrets, then:
npm run keys:check
npm run verify:contract
```

The deploy refuses to build a transaction when `OWNER_ADDRESS` or
`OPERATOR_ADDRESS` is unset, when the two name the same address, or when keeper key
material on this host is named as the owner. After mining it reads `owner()` and
`operator()` back and throws unless they are exactly `OWNER_ADDRESS` and
`OPERATOR_ADDRESS`. It also refuses to report success if the contract is paused, if
the wiring getters do not match the constructor arguments, or if the profit floor is
not the one it shipped.

The deploy key is the keeper key, so it ends up as the operator: it can liquidate
and cannot pause, rescue, set the operator or change the floor. Confirm all of that
on chain before funding anything — [RUNBOOK-OPS.md](RUNBOOK-OPS.md) section 0 has
the rules and the one-line check.

## Deploy process gate

`npm run deploy:gate` is the one deploy gate. It starts five agents on every run and prints one PASS or FAIL line per agent with value, source and read time in UTC and California time:

| Agent | Role | Required to pass |
| --- | --- | --- |
| `124e55c4` | `verify` | `npm run verify` exits 0 |
| `e1d2386b` | `real-state-proof` | read-only RPC answer on `CHAIN_ID` with block, source, value and fresh UTC plus PT read time |
| `bd229a74` | `completed-stage` | a fresh `public.completed_stages` row in `DEPLOY_GATE_STAGE_JSON` or `state/deploy-gate-stage.json`, verified by id in `public.completed_stages` with `completed_at` no more than 30 minutes old |
| `c0b40c0e` | `rollback-line` | an exact rollback command in backticks in `docs/ROLLBACK.md` for `scripts/deploy.ts` and `.github/workflows/deploy.yml` |
| `76c1c65c` | `deploy-process` | the workflow and `scripts/deploy.ts --confirm` both call `npm run deploy:gate` |

The gate refuses with a non-zero exit when any part is missing, stale or failed. It reads no chain or deploy key, signs nothing, sends no transaction and changes no chain state. It makes one read-only PostgREST GET to `public.completed_stages` with `SUPABASE_URL` and a Supabase key from the environment, `~/.config/aave-keeper/secrets.env` or `.env`; a missing key, failed read, row id that does not exist, or a `completed_at` older than 30 minutes fails closed. `scripts/deploy.ts --confirm` runs the same gate before it reads the deploy key, so a local deploy and the CI workflow use one process. Write the latest completed stage row JSON to `state/deploy-gate-stage.json` (SQL: `SELECT row_to_json(s) FROM public.completed_stages s WHERE id = <id>;`), or set `DEPLOY_GATE_STAGE_JSON`, before running the gate. If the file is missing, the gate prints that exact step and never falls back to an empty or guessed row.

## Deploy from CI (GitHub Actions) — not available yet

**This route cannot deploy today.** No run in this repository has ever executed a
step: the job is created, no runner takes it, and the run fails in a few seconds
with zero steps ([CI.md](CI.md)). A manual dispatch of this workflow goes the same
way. Use the local route above until a runner picks up a job; the configuration
below is what this route needs once one does.

`.github/workflows/deploy.yml` runs the same gate and the same script, from a
checkout of the commit you dispatch, so a deployment does not depend on one
machine or on an open chat session. Its default chain is `1` and its default RPC
is `https://ethereum-rpc.publicnode.com`, the same mainnet path as the phone
`keeper` commands; `tests/keeper-command.test.ts` fails if the two disagree.

Configure once, in the repository:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `DEPLOY_KEY` | the funded deployer key; a deploy-only key here keeps even the keeper key out of the signature |
| Secret | `RPC_URL` (optional) | an RPC for the chain being deployed; defaults to `https://ethereum-rpc.publicnode.com`, the first host of the phone mainnet path |
| Secret | `SUPABASE_URL` | the Supabase project URL for the read-only `public.completed_stages` proof check |
| Secret | `SUPABASE_SERVICE_KEY` | a Supabase key for the read-only `public.completed_stages` proof check |
| Variable | `DEPLOYER_ADDRESS` | the funded address the deploy key must resolve to |
| Variable | `OWNER_ADDRESS` | the cold owner address, passed to the constructor |
| Variable | `OPERATOR_ADDRESS` | the hot keeper address, passed to the constructor |
| Variable | `CHAIN_ID` (optional) | `1` (default, Ethereum mainnet) or `8453` for Base |
| Variable | `DEPLOY_GATE_STAGE_JSON` (optional) | the completed_stages row JSON for the deploy gate; if unset the gate fails loudly |
| Environment | `ethereum-mainnet` | add required reviewers to gate the signature |

The job stops before installing anything if `DEPLOY_KEY`, `DEPLOYER_ADDRESS`,
`OWNER_ADDRESS` or `OPERATOR_ADDRESS` is missing, or if owner and operator are the
same address; the script's own checks then run unchanged: the signer must be
`DEPLOYER_ADDRESS`, the chain must answer as `CHAIN_ID`, both roles must be set
and different, and the signer's balance must cover the buffered deploy cost and
the chain's gas floor.

Run it from **Actions → deploy → Run workflow**:

- `confirm: dry-run` (the default) runs `npm run deploy:gate` (which runs `npm run verify` as its first agent), then the deploy dry run, and prints the deployer, gas, cost and requirement. Nothing is signed.
- `confirm: deploy` does exactly the same, then sends with `-- --confirm` and
  writes the new address to the run summary.

This route lets a deploy-only key stand at the signature instead of the keeper
key: `DEPLOY_KEY` stays in the repository's secrets, and the owner key never exists
anywhere but the phone. It must still never be added to the keeper's environment. The workflow takes `DEPLOY_KEY` only; a keystore file is not
injected into Actions, so a keystore deploy is the local route above. Record the address the run prints as `FLASH_LIQUIDATOR`, then run
`npm run verify:contract` and `npm run ready`.

`npm run debt-loop` checks one confirmed liquidation's six links — borrower health, oracle price, liquidation call, swap path, owner credit and gas spent — from `state/debt-loop.json` (or a path argument). It prints value, source, UTC and Pacific time per link, alerts on any break and exits 1; it reads no key and sends nothing. See [DEBT-LOOP.md](DEBT-LOOP.md).

## Pause and unpause (owner only)

```bash
cast send $FLASH_LIQUIDATOR "setPaused(bool)" true  --rpc-url $RPC_URL --private-key <owner key>
cast send $FLASH_LIQUIDATOR "setPaused(bool)" false --rpc-url $RPC_URL --private-key <owner key>
```

Pause stops the owner and the operator alike. `npm run keys:check` and
`preflight` both fail while paused, so an unrecorded pause cannot be forgotten.

## Rotate the keeper key (no redeploy)

```bash
# 1. New hot key in .env / Secrets (mode 600)
# 2. Owner authorises it
cast send $FLASH_LIQUIDATOR "setOperator(address)" <new keeper address> --rpc-url $RPC_URL --private-key <owner key>
# 3. Prove it
npm run keys:check            # signer must be owner or operator, unpaused
npm run preflight
```

The owner address is immutable. Rotating the **owner** means deploying a new
contract; plan that as a migration, not a key rotation.

## Rescue tokens (owner only)

```bash
CHAIN_ID=1 npm run rescue:tokens -- --dry-run
CHAIN_ID=1 npm run rescue:tokens -- --confirm
```

The script reads every Aave reserve balance and sends each non-zero balance to
the cold owner only. Any other `--to` recipient is refused. It reads only owner
keys and never an operator key. See [RESCUE.md](RESCUE.md) for the refusals, the
native ETH gap and the future contract plan.

## Lower the contract profit floor (owner only)

Chenzo, 2026-12-17 22:29 PT asked for a gas-plus-one-cent floor; m321 (Chenzo,
2026-12-23) removed the profit floor above zero. The keeper side is
`policy.minProfitOverGasUsd = 0` (a positive value is refused at policy load);
net after gas and swap cost must be above zero. The contract side is owner-only,
and the zero-line rule stands:

```bash
CHAIN_ID=1 npm run set:min-profit-bps -- --confirm
```

The script calls `setMinProfitBps(1)`, the lowest non-zero value; 0 is refused
because it disables the contract's positive-profit check. It refuses any sender
that is not the cold owner, requires chain 1, checks the contract address and
checksum, prints the plan and gas cost before sending, and reads `minProfitBps()`
back as 1 after the receipt. Without `--confirm` it is a dry run and sends
nothing. No owner transaction has been sent yet.

## Move gas from the operator to the owner (mainnet only)

A one-time transfer of exactly `0.0008` ETH on chain 1 from the keeper operator
wallet `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` to the cold owner wallet
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, to pay for the mainnet owner setup
calls:

```bash
CHAIN_ID=1 npm run send:mainnet-gas
CHAIN_ID=1 npm run send:mainnet-gas -- --confirm
```

The key comes only from `OPERATER_OF_KEEPER_PRIVATE_KEY` in the environment or
`$HOME/.config/aave-keeper/secrets.env`; it is never printed, and no RPC URL is
printed. The script requires chain 1 on the config and on the RPC, refuses any
recipient but the owner address, any value but `0.0008` ETH, a total cost above
`0.001` ETH, and an operator balance below the total. Without `--confirm` or
with `DRY_RUN=true` it reads and prints the nonce, chain, gas price, value,
estimated fee and the operator and owner balances before and after, and sends
nothing. The phone source file is mode 600 and holds the operator key.

## Top up the signer

The floor is `MIN_SIGNER_ETH` (default `0.005`). One full-limit send measured
`0.000766` ETH at head 66 million, so the floor is roughly six sends plus deploy.
Below the floor the keeper refuses to start rather than stranding itself after
one send.

## Incident response

| Symptom | First action | Then | Evidence to keep |
| --- | --- | --- | --- |
| `audit:verify` reports BROKEN | Stop the keeper (`touch STOP`) | Copy the whole `logs/` directory off-host before anything else | The file, its digest, the reported line number |
| `audit:verify -- --require` reports MISSING | Treat it as deleted evidence, not a fresh start | Find the file and its backups before the keeper writes again; never let an empty chain stand in for a lost one | The path, where it should have been, and who or what touched the directory |
| Preflight `policy state not halted` | Read `state/policy-state.json` | Fix the cause the halt names, then clear `halted` deliberately | The halt reason and the audit lines that led to it |
| `review:idle` reports `audit_silent` | Check the keeper process and its journal, not the loop | Restart deliberately and read the `start` line it writes | The gap between the last audit line and now |
| `STOP` file present unexpectedly | Treat as an incident, not a hiccup | Find who created it and when | Shell history, file mtime |
| Contract paused and nobody paused it | Owner: pause is already safe | Rotate the operator key, then unpause deliberately | The `PausedChanged` transaction |
| Lost-race storm (many loss lines) | Nothing: losses are not faults | Check the tip and gas ceiling against the observed range | Audit lines; do not raise limits without a measurement |
| Payout unverified | The keeper treats this as a fault and counts it | Check the `Liquidated` event and the owner balance delta yourself | The transaction hash and both balances |
| Suspected key compromise | Owner: `setPaused(true)` | `setOperator(0)`, sweep what you can, rotate the key, then unpause | All transactions, timestamps, and the audit chain |
| RPC failing or lying | Failover endpoint is automatic | Run `npm run keys:check` for latency and chain id per endpoint | Endpoint list and measured latency |

## Change control

| Change | Minimum before it lands |
| --- | --- |
| Anything in Tier 0 (custody) | `npm run verify`, `npm run test:fork` with a real RPC, a preflight run, and a second pair of eyes |
| `policy.json` | Record the new digest from `npm run preflight`; review the diff as a money change |
| A new Tier 1 module | A test that imports it, or `check:criticality` fails |
| A new script | A `package.json` entry, or `check:layout` fails |
| A new document | A link from `README.md` or `docs/INDEX.md`, or `check:layout` fails |
| Dependencies | Lockfile entry with an integrity hash; `check:security` enforces it |

## Never

- Delete the audit log to make `audit:verify` pass. Seal a broken chain whole and anchor its digest: `npm run audit:repair` (or `npm run audit:seal` for a legacy pre-chain file).
- Paste a key into chat, a commit, a command line, or a document.
- Run the keeper as the owner key on a networked host.
- Raise a limit because a trade was missed. Measure first, then change the policy.

## Records mirror (Postgres)

The keeper writes `logs/audit.jsonl` and never opens a database. The mirror is a
second copy for filing and for the day the host is gone, and it is written only
after the local chain verifies, so a copy can never be more trustworthy than the
original.

1. Set `DATABASE_URL` (Supabase → Project Settings → Database → Connection
   string → URI) in Settings → Project settings → Secrets, plus
   `DATABASE_SSL=verify`.
2. `npm run db:migrate` prints the target and applies nothing.
   `npm run db:migrate -- --confirm` applies `db/schema.sql` in one transaction.
   It is idempotent and creates only the `keeper` schema.
3. `npm run db:check` verifies the chain and prints how many lines the mirror is
   missing; it writes nothing.
4. `npm run db:sync` mirrors them in one transaction. `-- --archive` also stores
   a byte-exact copy of the file, one row per digest, for off-host retention.
5. Run `db:check` on a schedule. A gap that keeps growing is an alert, not a
   quiet backlog.

Refusals are the point: a broken chain, a local file the mirror has never seen,
or a seq already mirrored under a different hash all exit non-zero and write
nothing. Reconcile by hand; never delete the mirror to make the check pass.

## Monitor and adjust

The keeper never reads Postgres. Monitoring reads the mirror, writes findings, and
proposes; only a human command can change a knob.

1. `npm run db:sync` (or `db:check` for a read-only pass) keeps the mirror current.
   Each sync also appends a row to `keeper.policy_snapshots`, so a failure streak
   or a shrinking gas budget is visible before it halts the keeper.
2. `npm run ops:monitor` stores deterministic findings: `sync_missing`,
   `sync_stale`, `audit_silent`, `keeper_halted`, `failure_streak`, `gas_budget`,
   `payout_unverified`, `no_execution`, `skip_dominance`, `table_unmonitored`.
   The last one fires when the schema gains a table this monitor does not cover,
   so "every table is watched" is enforced, not remembered. One open row per
   code+subject; re-reporting refreshes it. Resolving one is deliberate —
   a resolved finding is never reopened silently.
3. `npm run ops:monitor -- --ai` additionally asks the configured model
   (`AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`) for adjustment proposals. It answers
   with a JSON list; anything that is not JSON, names an unknown knob, exceeds a
   bound, or has no rationale is refused whole and nothing is stored.
4. `npm run ops:apply -- --id N` prints the change and writes nothing.
   `npm run ops:apply -- --id N --confirm` re-checks the bound, merges into
   `state/tuning.json` (mode 600, atomic rename), marks the row applied, and
   appends a `tuning` line to the audit chain.
5. Restart the keeper. The start line and its audit record name every knob in
   force; `defaults` means the file was absent.

Only the five knobs in `src/tuning.ts` exist: poll interval, sweep interval, hot
tier health factor, hot tier size and arm TTL. A money parameter has no name in
that file, so no row, file or model answer can reach `policy.json`. Changing a
limit is a policy change: edit `policy.json`, run `npm run verify`, and re-read the
digest in the next start line.

## Idle review loop

The keeper writes to `logs/`; nobody is reading them at 03:00. `npm run review:idle`
is the reviewer that runs unattended. It is a shell loop on the host, not an agent:
it spawns no agent and calls no model, and it prints to stdout so whoever starts
it owns the record.

Each pass (default 300 s) runs `npm run audit:verify -- --require`,
`npm run check:loops`, `npm run timeline -- --check` and `npm run telemetry`.
A gate that passes prints one line; `telemetry` streams its board, because the
board is the reason the pass is worth reading; a failing gate prints its whole
output and stops neither the pass nor the loop, so one bad minute cannot blind
the next. A `STOP` file is reported as a finding, not silently passed over.
`--require` does the same for a vanished audit log: an absent file verifies
vacuously, and on a host that should have a trail its absence is a finding.
When the chain does verify, its newest line must also be recent: a pass whose
last audit line is more than 12 hours old reports `audit_silent`, the same
threshold `npm run ops:monitor` uses, because an intact chain proves what was
written, not that the keeper is still writing. A log with no line at all is a
finding too: there is no recorded run, and `--require` fails it as EMPTY.
`--once` runs a single pass and exits non-zero if any gate failed, which is the
form a timer or CI should use.
`npm run test:review` drives the script with a stub `npm` on `PATH` and pins its
arguments, the gate set and its exit codes, including SIGTERM during a pass.

| Need | Command |
| --- | --- |
| Review continuously in a terminal | `npm run review:idle` |
| One pass, exit status only | `npm run review:idle -- --once` |
| Keep a file while reviewing by hand | `npm run review:idle -- --once \| tee -a logs/review.log` |
| Host without systemd (cron) | `*/5 * * * * cd /srv/keeper && npm run review:idle -- --once >> logs/review.log 2>&1` |

### systemd timer (the unattended form)

`deploy/systemd/keeper-review.timer` starts `keeper-review.service` five minutes
after each pass finishes (`OnUnitInactiveSec`, measured from deactivation, not
from the start), so a slow pass delays the next one instead of shortening the
gap or stacking a second copy behind it. The service runs one pass; output goes
to journald. A pass still running at `TimeoutStartSec=300` is killed with
SIGTERM and the loop exits 143 rather than 0: a timed-out pass is a finding, not
a clean one.

```bash
sudo install -m 644 deploy/systemd/keeper-review.service deploy/systemd/keeper-review.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now keeper-review.timer
systemctl list-timers keeper-review.timer
journalctl -u keeper-review.service -n 50 --no-pager
```

Three values are host-specific: `User=`, `WorkingDirectory=` and the `PATH` in
`Environment=` (a keeper whose npm comes from nvm, volta or `/opt` must add that
bin directory, or `ExecStart` fails with 203/EXEC). `Documentation=` carries the
same `/srv/keeper` path. The sandbox is deliberately mild
(`ProtectSystem=full`, `PrivateTmp`, `NoNewPrivileges`) because npm and tsx write
their own caches; a stricter mount namespace failed to start when the cache
directories it needed did not exist yet.

What it cannot do: restart the keeper, send an alert, or judge a decision. It
reports what the gates already know, so a finding that needs a human still needs
one — the loop only guarantees it is written down where the next session looks.

## Fleet limits check

`npm run check:fleet` runs the read-only fleet-limits check (`scripts/fleet-check.mjs`). It reads `FLEET_STATE_FILE` (default `state/fleet-state.json`) and prints one PASS/FAIL line per limit with the exact count, source and UTC read time. A missing state file is a fresh state and passes with zero counts; an unreadable or malformed state file prints FAILED and exits non-zero. It sends nothing, reads no key and writes no file.

`npm run check:queue-floor` runs the read-only queue pass-text check (`scripts/queue-floor-check.mjs`). It reads every row in `public.queue_rows` over PostgREST GET. The project URL comes from `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL` and the service key from `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_KEY` or `SUPABASE_KEY`. It reads them from the same layers as the keeper: the real environment, then `~/.config/aave-keeper/secrets.env`, then the project `.env`. It extracts every pass-text ETH gas or funding floor and compares it with `FINISH_TARGET_WEI` (`5000000000000000n`, 0.005 ETH) from `src/finish-plan.mjs`. A missing URL or key, a refused read, a malformed response or an empty result prints one FAILED line and exits 1. It never writes, sends or prints a key value.

| Limit | Cap |
| --- | --- |
| Agents | 5 |
| Messages per rolling hour | 40 total |
| Messages per agent per rolling hour | 8 |
| Sends per rolling minute | 1, in rotation `124e55c4`, `e1d2386b`, `bd229a74`, `c0b40c0e`, `76c1c65c` |
| Chats running | 5 |
| Immediate queue | 2 agents, while at least 3 stay on the main queue |

## Base venue measurement and path timing

`npm run measure:base-venues` runs the read-only Base venue measurement: Aave V3 reserves with liquidation bonus and price, Uniswap V3 pools on every `SWAP_PATHS` hop over a three-sample block window, and one QuoterV2 quote per pool; it writes `data/base-venues.json` and signs nothing. `npm run time:chain-paths -- 3` runs the chain-path build three times against the configured RPC and prints per-run milliseconds, the median, block, path, dropped and failure counts; it also signs nothing.

## Tiered agent boards

`npm run agent:board` is the one writer for `data/agent-boards.json`, the linked Tier 1, Tier 2 and Tier 3 boards. It reads open items (`open --tier 1`), posts `accepted` on start, posts `needs_help` with the exact question, escalates to Tier 2, records the Tier 2 reviewer's written decision, and lets the main VP act after approval or close a Tier 2 refusal. `npm run check:agent-boards` fails when a tier link is missing, a tier has no overseer, or a lower tier can skip an approval. See [AGENT-BOARDS.md](AGENT-BOARDS.md).

## Agent fleet queues and webhooks

`config/agent-fleet.json` lists the eight worker agents (scout, heartbeat, solomon, executor, keeper, relay, accountant, watchdog), their jobs, commands, docs and tests; six queues (`work`, `opportunities`, `alerts`, `errors`, `decisions`, `heartbeat`) all open to every agent; one append-only log; and the report-only agent webhook map. `npm run agent:fleet -- post --from <agent> --to all|<agents> --queue <queue> --kind <kind> --body "<text>"` writes a message and prints its webhook envelope; `npm run agent:fleet -- ack --message-id <id> --agent <agent> --feedback "<text>"` closes that agent's copy only with written feedback; `npm run agent:fleet -- pending` and `npm run check:agent-fleet` fail loudly on a stale open message (15 minutes) or broken wiring. `npm run agent:fleet -- agents` lists every agent and job. See [AGENT-FLEET.md](AGENT-FLEET.md).

`npm run arb:heartbeat -- --watch-blocks` staggers per-chain block polls and opens one all-chain price sweep on any new block; each sweep appends to `state/block-heartbeat/sweeps.jsonl`, reports compute time against the chain budget and prints all prices, comparisons, unsigned plans and multihop candidates. It never signs or sends; `--send` and `--watch-blocks` together is refused. See [docs/research/block-heartbeat-2026-12-27.md](research/block-heartbeat-2026-12-27.md).

## Error log, Solomon and ladders

`public.error_log` (fallback `public.cell_log`) is the one error table for every project; `src/error-log.mjs` is its only writer and reader. `npm run solomon -- --since <ISO timestamp>` reads new error rows, writes a fix lesson to `public.shared_lessons`, fills `public.known_issues.solomon_feedback_ref` and posts to the agent boards (`needs_help`, or `needs_approval` for a critical or money/decision error). `npm run check:error-ladders` fails when an error row is dropped, a closed error has no lesson, a ladder rung is skipped, or a source writes errors only to its own error file. The relay route `GET /errors?since=<ISO timestamp>` reads new errors from outside. The four ladders are defined once in `src/ladders.mjs`. See [ERROR-LADDERS.md](ERROR-LADDERS.md).

## Stats gate

`npm run check:stats` reads `data/stats.json` and fails when a stored figure loses its `n`, `window`, `source` or `bound`, when a figure value differs from the file its source pointer names, when any stored test count or test file count differs from the tree count, or when the stored contract address loses its chain read or stops matching its record (`data/executor-deployment.json` for the Base v4 pin in `src/config.ts`, `data/mainnet-deployment.json` for the mainnet pin in `src/chains.ts`; an address on another chain must match a `flashLiquidator:` entry in `src/chains.ts`). The unit count is the true registered test count: the gate starts a child Node process with the repository's tsx loader (`node_modules`, after `npm ci`), registers the unit test files with `node:test` stubbed so test bodies never run and tests registered in loops are counted, and requires that count and the unit file count to equal the stored baseline. The stored unit count equals the pass count of a real `npm test` run (2,518 tests in 219 files, real run 2026-12-23 07:49:07-07:51:08 PST / 15:49:07-15:51:08Z: 2,518 pass, 0 fail, 0 cancelled, 0 skipped, exit 0). A disagreement fails loudly with both the real count and the declared count in the error. Brain, relay, contracts and audit counts are checked against their `test(` and `it(` declarations and Solidity test functions. A deleted test, an untracked new test or a lowered stored count fails. `npm run audit:connections` runs the read-only chain audit of every contract connection on Ethereum mainnet and writes `data/contract-connections-<date>.json` (209 reads at block 26,691,911, read 2026-12-23 00:31:31 PST); it exits 1 on a failed read or unexpected selector. The connection guards live in `tests/contract-connections.test.ts` and the open-fault guards in `tests/audit-open-faults.test.ts`. Every new figure or test count is added to `data/stats.json`; a stored count is never lowered. The figures include the m264 arbitrage live quote nets from `data/arbitrage-quotes-2026-12-21.json`. The fourth rule, provenance, reads `data/address-provenance.json`: it validates the chain read metadata (chain id, named block, block hash, UTC and California read times, RPC host and method) and every address record `[chain_id, kind, code_bytes, what]`, checks every `known_non_wallet` mark has a reason, and scans every file under `docs/` and `data/` plus `README.md` and `AGENTS.md` for an address with no chain read. A new address with no chain read fails with exit 1 and names the address and file. The fifth rule, criticality, reads `criticality.json` and fails loudly when its `data/stats.json` entry is missing or when `declares.unit_tests` or `declares.unit_files` differs from `data/stats.json`; the failure names both numbers. It writes nothing, needs no network and no environment variable, and runs inside `npm run verify`. A drop, a drift between `data/stats.json` and `criticality.json`, or a stale count is a failure, not a new baseline.
## API route table

`npm run api:routes` prints every API in `src/api-routes.ts` as READY, OFF (key missing) or FAILED with its last PT read time, and never prints a key value. `npm run check:api-routes` runs offline and fails when a dead API is READY or any key value is printed. The working keys are `OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY`. CryptoCompare uses the CoinDesk Data API endpoint from docs/canon/11-cryptocompare.md, never the deprecated Min API. The Cloud Brain has matching routes `/api/price/coinmarketcap`, `/api/price/cryptocompare` and `/api/model/fallback`; the ten dead APIs stay FAILED and their keys are never read.

## AI resource env status

`npm run ai:status` reads `config/ai-resources.json`, lists every env name the config names, and prints `SET` or `MISSING` with the config entries that name it; it never prints a value. `npm run ai:status -- --json` prints the same report as JSON, and `npm run ai:status -- --config <file>` reads another config file. The model provider and API route registries stay in `src/model-fallback.ts` and `src/api-routes.ts`; the config points at each source file and does not repeat its ids or env names. Read-only: no sign, no send, no file write and no network.

## Money capabilities

`npm run money:capabilities` is the read-only m335 status: it prints the five integrated capabilities in expected payout order (liquidation target scoring, oracle stale and deviation flags, working price feeds, replay and arbitrage routing, alerting), the canonical watch summary and oracle flags, the price API status, the OPEN register for work that needs money, a key or a contract change, and the money alerts. `npm run money:capabilities -- --json` prints the same report as JSON. `npm run money:capabilities -- --send-alerts` sends the alerts through `src/alerts.ts` only when one alert channel is configured (`ALERT_WEBHOOK_URL`, `TELEGRAM_BOT_TOKEN` with `TELEGRAM_CHAT_ID`, or `ALERT_NTFY_URL` with `ALERT_NTFY_TOPIC`). It reads keys only through the shared loaders, never prints a key value, signs nothing, sends no transaction and writes no file. A watch output without `oracleFeeds` is printed as `NOT READ`, never as OK.

## Free model fallback router

`npm run model:status` prints the five free model providers in the fixed order OpenRouter, Groq, Google Gemini, Cloudflare Workers AI and Pollinations Classic API (`POLLINATIONS`, KEYLESS), each as READY, OFF (key missing), FAILED or KEYLESS with its last PT read time, and never prints a key value. `npm run check:model-fallback` runs offline and fails when a provider error is swallowed, a missing key is reported READY, the fallback order drifts, a 429 or 5xx is not backed off once, a provider is retried, an OpenRouter model is not `:free` or `openrouter/free`, or the keyless Pollinations provider (model `openai-fast`, tools allowed, small text tasks only, never code edits or money decisions) is marked wrong or its HTTP 404 is not logged loudly. Exact env names: `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_API_TOKEN` and the Cloudflare account id name that the model client reads (both Cloudflare names are listed in [docs/KEYS.md](KEYS.md)). Every failure logs provider, model, status and PT time; none is recorded as empty.

## Host latency sweep

`npm run latency:hosts` runs the read-only m345 sweep: every RPC host and API provider the repo lists or calls, a chain check then 10 timed calls per host paced under the host limit, TTFB and RTT median and p95, OK or FAILED with reason and fix, PT read time. It prints no key, sends no transaction and publishes no alert, and writes `state/latency.json` plus the committed copy `data/host-latency-2026-12-23.json`. The ranked table, chosen read order per chain and cost notes are in [docs/research/latency-2026-12-23.md](research/latency-2026-12-23.md); `tests/latency-rank.test.ts` fails if the fastest healthy host is not first, if failover is skipped, or if an all-host failure is reported as success or zero.

## Venue and lender matrix

`npm run discover:venues` runs the read-only m346 venue and flash-lender matrix: at one pinned block per EVM chain (and one Solana slot) it reads contract code and live fees or caps for all 18 flash-lender families, reads router, factory and pool code for every venue on Ethereum, Base, Arbitrum One and Solana, builds the venue x lender reachability grid, and quotes two venues per top pair at 1 WETH (1 SOL on Solana) and $10,000. It uses the fastest healthy host per chain from m345, paces every host, backs off on the first limit answer, prints no key, signs and sends nothing, and writes `data/discovery/venue-lender-matrix-2026-12-23.json`. The three tables per chain, the measured gaps with gross gap bps, both venue fees, lender fee, network fee, priority fee, net bps and dollars, and the FAILED rows with reason and fix are in [docs/research/venue-lender-matrix-2026-12-23.md](research/venue-lender-matrix-2026-12-23.md); `tests/venue-lender-matrix.test.ts` fails if a chain, lender or venue loses its evidence or if a fee drifts from its cited source.

## Strict standard (m339)

`npm run verify:strict` is the one strict command: it runs `npm run lint`, `npm run typecheck`, `npm run check:env-canon`, `npm run check:known-errors`, `npm run check:profit-track`, `npm test`, `npm run verify`, `npm run check:stats`, `npm run check:docs` and `npm run check:strict-standard`, in that order, and stops on the first regression. `data/env-canon.json` is the env canon: every name is required or optional, a missing or empty required name stops the boot with its name, and `npm run check:env-canon` fails on an unknown env name read. `docs/KNOWN-ERRORS.md` is the known-error ledger: one row per past fault with its fix commit and guarding test; `npm run check:known-errors` fails on an orphan row or a new fault with no ledger row. `npm run check:profit-track` fails when an attempt row or profit row is incomplete or a failed attempt has no audit line. `npm run profit:report` prints attempts, wins, losses, net and break-even since consolidation. `npm run check:strict-standard` fails when the standard, the root `AGENTS.md` or the `verify:strict` order drifts. The long form is [docs/STRICT-STANDARD.md](STRICT-STANDARD.md).

## npm script names

The docs gate requires every `package.json` script name to appear in this runbook:

`activate`, `ai:status`, `allow:paths`, `analyze:live`, `api:routes`, `bid`, `check:agent-rules`, `check:api-routes`, `check:caps`,
`check:config`, `check:constants`, `check:contract-address`, `check:contracts`, `check:model-fallback`,
`check:commands`, `check:controls`, `check:docs`, `check:error-ladders`, `check:fleet`, `check:index`, `check:liquidation`, `check:matrix`, `check:rule-tests`, `check:secrets`, `check:status`,
`check:env-canon`, `check:known-errors`, `check:profit-track`, `check:strict-standard`, `check:complete`, `profit:report`, `verify:strict`,
`check:spec`, `check:stats`, `check:strict`, `check:workflows`, `competition:mainnet`, `compile:contract`, `check:vocabulary`, `check:definitions`,
`controls:sync`, `criticality:sync`, `device:report`, `discover:venues`, `docs:gen`, `env:init`, `executor`, `feed`,
`fork:mainnet`, `guide`, `headstart:go`, `integrity:sync`, `keeper:alive`, `keeper:command`, `layout:sync`,
`dashboard:build`, `dashboard:refresh`, `test:command-deck`, `test:power48`, `purposes`, `check:purposes`, `check:agents-rules`,
`latency:hosts`, `ledger:open`, `ledger:verify`, `lint`, `liquidations:backfill`, `liquidations:oracle`, `make:trade`, `measure:base-venues`, `model:status`, `money:capabilities`, `policy:check`, `pools`, `pretest`,
`reconcile`, `replay`, `repair`, `rescue:tokens`, `rpc:check`, `sanctions:refresh`, `scout:mainnet`, `scout:base`, `scout:arbitrum`, `deploy:gate`, `deploy:stage`, `deploy:contract`,
`secrets:import`, `send:mainnet-gas`, `set:min-profit-bps`, `set:operator`, `solomon`, `status:page`, `supabase:check`, `supabase:sync`, `terminal:pickup`, `test:audit`,
`test:balance`, `test:contract`, `test:empty`, `test:mutation`, `test:red`, `test:relay`,
`time:chain-paths`, `typecheck`, `universe`, `verify:chains`, `watch`, `watch:mainnet`, `watch:base`, `watch:arbitrum`.

## Per-chain opportunity scout targets

Every opportunity scanner reads `config/scout-targets.json`, one entry per chain
(Ethereum mainnet 1, Base 8453, Arbitrum One 42161, Solana genesis
`5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`). It holds the Aave V3 Pool, data
provider and oracle, tokens, Uniswap and Balancer venues, fee tiers, RPC hosts,
Borrow log window and API source, each with chain, block, source and California
read time; unconfirmed places are FAILED-READ and never used. Full addresses,
evidence and open gaps are in [docs/SCOUT-TARGETS.md](SCOUT-TARGETS.md).

- `npm run scout:mainnet`, `npm run scout:base` and `npm run scout:arbitrum` are
  the read-only Aave V3 Borrow-event and health scans for each chain; `--chain`
  is passed by the Base and Arbitrum scripts. A Solana `--chain solana` is refused
  because Solana has no Aave V3 Pool.
- `npm run watch:mainnet`, `npm run watch:base` and `npm run watch:arbitrum` check
  each chain's own fixed watchlist (`watchlist.json`, `watchlist-base.json`,
  `watchlist-arbitrum.json`) against its own pool. Base and Arbitrum write
  `jobs/watch-base/last.json` and `jobs/watch-arbitrum/last.json`; only the
  mainnet watch writes the canonical `jobs/watch-mainnet/last.json`.
- `npm run liquidations:oracle -- --loop` is the always-on oracle over the same
  three watchlists: predictions in `keeper.liquidation_predictions`, drops in
  `keeper.liquidation_drops`, durable scorecard in
  `keeper.liquidation_scorecard`, and the accuracy report. See
  [docs/LIQUIDATION-ORACLE.md](LIQUIDATION-ORACLE.md).
- `npm run universe`, `npm run pools` and `npm run paths` stay Base-only and read
  the Base registry entry; `npm run sol:scan` reads the Solana registry entry for
  the SOL/USDC mints, Jupiter URL and genesis hash.

## Universal executor deploy and verify

`contracts/UniversalExecutor.sol` is prepared for all three chains. These
commands are preflight or verify only until an owner approves a deploy. No key
value is printed.

```bash
CHAIN_ID=1 npm run universal:deploy
CHAIN_ID=1 npm run universal:deploy -- --confirm
CHAIN_ID=1 npm run verify:universal -- --address <deployed address>
```

The universal `FlashLiquidator` deploy plan is a separate prepare-only command,
`npm run deploy:universal`; see [UNIVERSAL-DEPLOY-PLAN.md](UNIVERSAL-DEPLOY-PLAN.md).

See [UNIVERSAL-EXECUTOR.md](UNIVERSAL-EXECUTOR.md) for the contract behaviour,
owner setup and test proof.

## Posture and swallowed errors

- `npm run check:posture` runs every gate, records the peak score in `state/posture.json` and exits 1 on any drop.
- `npm run check:swallowed-errors` fails on an empty catch or silent fallback with no action and no `strict:` reason; it runs inside `npm run verify`.
- `npm run check:proof-register` fails on a proof-register row with no source, a dead link, a stale quote or a DERIVED row with a quote; it runs inside `npm run verify`.
- `npm run check:matrix` is the lender and chain coverage matrix drift check: it fails the build (and `npm run lint` and `npm run verify`) when a referenced provider id, enabled chain provider id, code anchor, test, policy value, source host, PT read time, `docs/LIQUIDATION.md` provider row or the generated markdown table disagrees with `data/lender-chain-matrix.json`.
- `npm run check:flash-charts` checks the 18 flash-lender chart rows in `data/flash-lender-charts.json` and the generated page `docs/FLASH-LENDER-CHARTS.md`; `-- --write` regenerates the page. It fails when a provider id, lender-doc URL, California read time, canon claim, UNKNOWN fee refusal, combine rule or chart page drifts.
- `npm run continuous:runner` is the always-on runner CLI: it reads the opportunity queue, two fresh quote files, a dry-run file and a wallet file, defaults to DRY_RUN with no sender, applies the revert taxonomy and stops with a report to Chenzo when the wallet is dead; `--once` runs one cycle and `--poll-ms` sets the wait between cycles. See [REVERT-TAXONOMY.md](REVERT-TAXONOMY.md).
- `npm run dive:board` is the read-only mainnet Aave V3 dive board: it reads every account in `data/liquidation-scout/watchlist.json` at one head block and writes `jobs/dive-board/latest.json` and `jobs/dive-board/latest.md` with each collateral's trigger price at health 1.00, live Uniswap V3 market mid, Aave oracle price, gaps, sources, block and PT read time; zero-debt accounts are listed with a reason, a failed read prints FAILED and exits 1 without overwriting the last clean output. `npm run watch:dive` runs the board every minute and appends marks (`first_fall`, `gap_step`, `gap_closed`) to `state/dive-board/marks.jsonl` and stdout only, no webhook or phone push. `npm run check:dive` is the offline gate wired into `npm run lint` and `npm run verify`; formulas and sources are in `docs/research/liquidation-lifecycle-2026-12-25.md` section 7.
- `npm run check:complete` enforces Chenzo's completeness rule: a done claim in `AGENTS.md`/the handoff kit block, `OPEN-WORK.json`, a new handoff done entry, `docs/CHANGELOG.md` or a completion audit report fails while it lists an open item that needs no Chenzo key, money, signature or decision and no live fact outside reach; the gate matcher runs canaries. It runs inside `npm run verify` and `npm run verify:strict`.
- `npm run check:runbook-lock` fails when a locked runbook section, count, token or passed gate drifts; it runs inside `npm run verify`.
- `npm run check:doc-scripts` fails when a doc names a script that `package.json` does not define; it runs inside `npm run verify`.

## Scheduled jobs

- `npm run job:accountability` runs the accountability pass.
- `npm run job:profit-report` writes a profit report on every 100 sent trades.
- Install `deploy/systemd/aave-keeper-jobs.timer`; see `docs/SCHEDULING.md`.

## Live start and owner lines

- `npm run live:start` stops the old keeper, starts LIVE on mainnet RPC and runs `npm run keeper:alive`; dry run with `-- --dry-run`.
- `npm run owner:universal` plans or sends `setLender`, `setAllowedCall` and `setMaxLoan`; see `docs/PHONE-LINES.md`.

## Mainnet live tonight phone lines

- `npm run phone:sql` applies the four SQL files to Supabase project cgahfflzotplqsanetbb and stops with FAILED when `SUPABASE_ACCESS_TOKEN` is missing.
- `npm run phone:jobs` syncs the runbook and runs accountability and profit-report once; a missing URL or key stops with FAILED.
- `npm run phone:live` checks secrets by name, prints the operator ETH balance, refuses loudly below 0.005 ETH, stops any old keeper, starts LIVE and proves `keeper:alive`.
- See `docs/PHONE-LINES.md` for the three one-line phone commands. `deploy/termux/finish-mainnet.sh` stops pm2 and raw old keepers before LIVE via `npm run stop:old-keeper`.
- `npm run check:runbook-sources` fails when any table row in `docs/runbook/phone-lines-2026-12-21.md` has no source or no California read time.
- `npm run arb:scan` quotes two venues for the same pair and prints the gap, swap fees on both legs, flash fee, gas, L1 fee, slippage, net, the zero-line profit floor (net above zero) and the source and California read time of every number; read-only, no key, no send (add `-- --send` only to see the refusal). See [ARBITRAGE.md](ARBITRAGE.md).
- `npm run arb:spray` runs the small flash-loan spray (default $100, burst up to 100, fresh quote every attempt, position check from measured latency and round windows, stop at the signing gate); on a hit it keeps hitting the same opportunity back to back and prints a `streak:` line with hits in a row, total paid across the streak and where the streak ended (gap closed, cap reached or the second revert); `DRY_RUN=true` by default, live needs `--confirm` and `DRY_RUN=false`, exact fire line and measured answer in [ARBITRAGE.md](ARBITRAGE.md). Every attempt logs its result, profit and gas to stdout and `state/arb-spray/attempts.jsonl`. `npm run spray:fork` proves the real CLI on a local anvil fork with a real Aave flash loan; it needs `MAINNET_FORK_RPC_URL` and sends nothing to mainnet.
- `npm run spray:measure` is the read-only small flash-loan measurement summary: collect raw `arb:scan --json` samples with `--sample-dir DIR` or run the read-only scanner with `--live --samples 3 --sizes 100,1000`, write `--out data/arb-spray-measurement-2026-12-27.json`, and print n, the California and UTC window, blocks, RPC hosts, every cost line, best net and the gross gap needed to clear; a FAILED route is never zero. No signer, no send, no `--confirm`.
- `npm run spray:ping -- --chain ethereum --size-usd 100` is the read-only repeat ping tracker: every RPC read asks the shared host rate budget first (`budgetedFetch` under job `spray-ping`), the first rate-limit error during the initial scan and during tracked pings prints FAILED, backs off `REPEAT_PING_RATE_LIMIT_BACKOFF_MS` (300,000 ms) once and retries once, and when the scanner finds a route above the measured break-even gap it records one tracked opportunity with its id and fields, pings the same chain/route/size on the named steady interval (`REPEAT_PING_INTERVAL_MS`, 60 seconds), writes `data/arb-spray-pings.json`, prints one California-time line per ping, and stops when net closes below break-even; a failed read is FAILED, never zero; no signer, no send, no `--confirm`. See [ARBITRAGE.md](ARBITRAGE.md).
- `npm run matrix:venues` is the read-only same-asset venue matrix scan across Ethereum, Base and Arbitrum: Aave V3 oracle prices, Uniswap V3 and PancakeSwap V3 fee tiers, Aerodrome Slipstream, Camelot V3, SushiSwap V2, and on-chain exact-in quotes for $100, $1,000 and $10,000 both ways, with pool fees, price impact, gas, Across bridge cost and time, 30 bps slippage and net per pair; writes `data/venue-matrix-2026-12-28.json` and prints the top 20 per size. It never signs or sends and refuses `--send`, `--confirm` and `--live`; see [VENUE-MATRIX.md](VENUE-MATRIX.md).
- `npm run spray:ready -- --chain ethereum --contract 0x<address>` reads the target contract fresh at one pinned block and checks code, owner/operator, profit floor, gas cap, loan cap, pause, Aave provider, both allowed pools and router/factory/WETH/pool/oracle wiring; missing code or a failed canonical view is `FAILED stale address ...` and exit 1. It prints READY only when every check passes; no key, no signer, no send. See [ARBITRAGE.md](ARBITRAGE.md).
- `npm run sol:scan` is the read-only Solana SOL/USDC scan: it requires `SOL_RPC` (exact name; missing refuses loudly), reads a keyless Jupiter Swap V2 quote and Solana RPC context, prints the route legs, quoted fees, the network fee upper bound, net, the zero-line profit floor (net above zero) and `CLEARS` or `DOES NOT CLEAR`; it never signs, never sends and never prints the `SOL_RPC` value. See [SOLANA.md](SOLANA.md).
- `npm run eyes:scan` is the read-only cross-chain eyes scan: one block per EVM chain and one Solana slot, every recorded venue on Ethereum mainnet, Base, Arbitrum and Solana, one ranked table of route, size probed, raw gap, swap fees, flash fee, gas, L1 fee, slippage allowance, net and `CLEARS` or `DOES NOT CLEAR` against the shared zero-line profit floor (net above zero); a failed leg read prints `FAILED` and never a zero; add `-- --chain base`, `--size-usd`, `--size-sol`, `--slippage-bps` or `--json`; it reuses the shared EVM quote engine and the Solana quote code, spreads hosts, paces calls, never signs and never sends. A live Solana row needs `SOL_RPC`; without it the Solana row is `FAILED` and the exit code is 1. See [EYES.md](EYES.md).
- `npm run arb:heartbeat` is the read-only arbitrage heartbeat: probes every configured venue and pair on Ethereum, Base, Arbitrum and Solana, returns every price with source and Pacific read time, compares every same-chain pair, evaluates every route with the eight required cost terms in [definitions/arbitrage.md](definitions/arbitrage.md), and prepares unsigned `FlashLiquidator.execute(Route)` calldata for profitable executable routes; a failed price is `FAILED`, never zero; `--send`/`--live` needs `DRY_RUN=false` and `--confirm` and this build holds no live signer. See [ARBITRAGE.md](ARBITRAGE.md).
- `npm run gap:watch` is the read-only gap monitor for Ethereum mainnet and Base: it samples the eyes rows on a fixed interval (default 60 seconds), rotates hosts with at least 60 seconds between samples on one host and a 5-minute backoff on the first 429 or rate-limit error, appends every sample row to `jobs/gap-watch/samples.jsonl`, writes `jobs/gap-watch/last.json` with best net per chain and whether any row clears, prints a `GAP CLEARS` line and exits 0 on a clear, and writes a failed read as `FAILED` with host and reason, never zero; it never signs and never sends. See [GAP-WATCH.md](GAP-WATCH.md).
- `npm run dash` opens the universal terminal dashboard on PHONE (Termux) and LAPTOP (Ubuntu): same screen (California time, machine, keeper state, branch and last commit, cached wallet line, clickable links), plain-word menu for keeper status/start/stop, scan now, watchers, logs, wallets, reports, keeper site, Chronos, scan submenu, file browser with confirmed writes, shared folder with secret refusal, and remote helpers over Tailscale SSH. `--install-shell` adds an offline-safe `dash` command and startup screen to `~/.bashrc`; setup, the two machine-labelled one-line installers and settings are in [DASHBOARD.md](DASHBOARD.md).
- The send proof record (`src/send-proof.ts`, `docs/SEND-PROOF.md`) is the read-only writer and validator for what every send must append to `state/send-proofs.jsonl`: chain, route, tx hash, gas paid, flash fee paid, swap fees paid, before and after token balances read at the block before and after, and net in USD; a refused or reverted send writes the same record with the real reason and net below zero. It is not wired into any signing code.
- `watch:near:alerts` posts the near-line crossing alerts; the executor receiver is still the next piece, so the alert is report-only. See [WATCH-NEAR.md](WATCH-NEAR.md).

- `npm run price:ping` prints each chain's real block time, host budget with 20% extra headroom and planned calls per minute, and `--live` makes one Aave `getAssetsPrices` call carrying all assets per chain and writes `state/price-ping/book.json` for the executor double tap. Never one call per asset, never over the Base or Arbitrum budget.
- `npm run executor:double-tap` reads the opportunity queue head, re-reads fresh all prices with `--live`, compares two reads, requires net above zero after all fees, dry-runs the exact call at the fresh block and submits only when `DRY_RUN=false` and a sender is configured; receipt must prove flash repayment and profit to the owner. This build has no live sender.

## Daily, weekly and monthly operations

- `npm run daily:audit` (midnight PT) writes `reports/audit-YYYY-MM-DD.md`.
- `npm run daily:profit-scan` (3 a.m. PT) writes `reports/profit-scan-YYYY-MM-DD.md`.
- `npm run daily:ops` (4 a.m. PT) writes `reports/daily-ops-YYYY-MM-DD.md`.
- `npm run daily:reconcile` (6 a.m. PT) writes `reports/reconcile-YYYY-MM-DD.md`.
- `npm run weekly:zip` (Monday 00:05 PT) writes `reports/weekly/<year>-week-<NN>.zip` and `.md`.
- `npm run weekly:scan` (Monday 1 a.m. PT) writes `reports/weekly-scan-YYYY-MM-DD.md`.
- `npm run monthly:audit` (1st 2 a.m. PT) writes `reports/monthly-audit-YYYY-MM.md`.
- All seven are read-only, write one report, prove it exists and exit 1 on failure. See [DAILY-OPS.md](DAILY-OPS.md).

- `npm run rate:budget` probes the safe hosts through the shared rate-budget controller, writes `jobs/rate-budget/last.json`, `state/rate-budget.json` and a `logs/telemetry.jsonl` line, and prints the live host table; `npm run check:rate-budget` validates the host table and planned schedule offline. See [RATE-BUDGET.md](RATE-BUDGET.md).
- `npm run rate:monitor` ranks the call log by host and endpoint, loads or seeds the per-host monitor store (`state/rate-monitor.json`), applies `--apply-webhook <file>` events with zero provider calls, verifies a host with `--verify <hostId>`, and shows the widening verification schedule (1 minute doubling to 24 hours) and skipped-by-webhook count. See [RATE-BUDGET.md](RATE-BUDGET.md).
- `npm run ops:self-maintain -- --run` runs the self-maintain maintenance checks, writes a heartbeat, the daily report and the status page; `npm run ops:self-maintain -- --watchdog` runs the restart watchdog; `npm run check:self-maintain` validates job homes, scripts, docs and status headings offline; `npm run daily:report` writes the 8 AM PT report and status page; `npm run backup:run` writes a local backup copy and manifest; `npm run restore:drill` tests a scratch restore; `npm run quarterly:audit` writes the quarterly audit; `npm run yearly:close` writes the yearly close. See [OPS-SELF-MAINTAIN.md](OPS-SELF-MAINTAIN.md).
- `npm run payout:report` reads the payout ledger at `state/payout-ledger.jsonl` and prints each row: asset, fee, tx hash, owner wallet balance before and after, and the profit the balance reads proved arrived. A failed read is `FAILED` and profit is `NOT COUNTED`, never zero. Read-only; a missing ledger prints zero rows. See [PAYOUT-REPORT.md](PAYOUT-REPORT.md).
- `npm run integrations:status` prints every connected integration with its status and exact env names marked PRESENT or ABSENT. It never prints a value, signs or writes. See [INTEGRATIONS.md](INTEGRATIONS.md).
`check:active-listening`, `check:webhook-routing`, `check:cited`, `check:canon`, `check:vocabulary`, `check:definitions`, `check:process-order`, `check:money-plan`. `npm run check:definitions` verifies [WORKFLOWS.md](WORKFLOWS.md) and [definitions-registry.json](definitions-registry.json): every workflow, `db/*.sql` schema and `.github/workflows` file has a doc section, a guarding test and every SQL table, view and function is named in [SCHEMAS.md](SCHEMAS.md); it fails when one is missing. `npm run check:canon` verifies every `policy.json` key and covered code value has a matching row in [canon/policies.md](canon/policies.md) with a claim in [canon/claims.md](canon/claims.md); see [canon/00-index.md](canon/00-index.md). `npm run check:vocabulary` verifies every term in [canon/vocabulary-2026-12-23.md](canon/vocabulary-2026-12-23.md): it fails when a used term has no definition, when a definition never occurs, or when an occurrence line is out of date after a file change; it prints the term count and each orphan. `npm run check:process-order` fails when a step is scheduled before the step it depends on (npm chains, deploy workflow and script, the 40 readiness rows, keeper startup, SQL order, four chain configs, runtime import cycles); see [audit/process-order-2026-12-23.md](audit/process-order-2026-12-23.md). `npm run check:money-plan` fails when any blocker in [plan/money-plan-2026-12-23.md](plan/money-plan-2026-12-23.md) has no resolving source or no PT read time.

## Lender-pair scan

- `npm run system:one` runs the read-only System 1 pass: live Aave oracle prices on Ethereum, Base and Arbitrum, Chainlink ETH/USD, live QuoterV2 venue quotes, all-combination pair/venue/lender/direction scout, per-lender executor requirements and alerts; it never signs or sends. See [RADAR.md](RADAR.md).
- `npm run scout:radar` runs the read-only scout radar live pass: validates every venue, flash lender (18 ids), explorer/API doc row and chain, prints the all-combination plan for Ethereum, Base, Arbitrum and Solana in both directions, takes fresh QuoterV2 and Jupiter quotes, runs the cross-chain section (12 directed routes across Chainflip, 0x Cross-Chain API and Across with the breakeven formula, 1.5x shot gate and inventory-vs-bridge comparison), and reports only positive net candidates with the send gate closed and `sends:false`. Cross-chain keys `ZEROEX_API_KEY` and `ACROSS_API_KEY` are NEEDS_KEY when absent; see [docs/research/cross-chain-arbitrage-2026-12-29.md](research/cross-chain-arbitrage-2026-12-29.md).
`npm run scan:lenders` runs the read-only lender and pair scan for Ethereum, Base and Arbitrum and rewrites `data/lender-pair-rules-2026-12-28.json`; see [docs/LENDER-PAIR-RULES.md](LENDER-PAIR-RULES.md). No key, send or contract change is used.

- `npm run check:conformance` reads AGENTS.md and fails listing each broken rule ID.
