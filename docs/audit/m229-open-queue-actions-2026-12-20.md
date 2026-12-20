# m229 open queue action list for Chenzo (2026-12-20)

[← docs map](../INDEX.md)

Read-only action list for Chenzo. This page was built from the live Supabase
project `cgahfflzotplqsanetbb`, table `public.queue_rows`, using read-only
queries only. No row was changed. No transaction was signed or sent. No key or
secret was read or printed. No money code, policy, cap or state file was
changed. All California times are America/Los_Angeles (PST, UTC-8 on this
date).

## Read time and true state counts

Read at 2026-12-20 08:26:04 PST (2026-12-20 16:26:04 UTC). Source:
`public.queue_rows`, live project `cgahfflzotplqsanetbb`. The query returned
all three state values that exist now.

| State | Count |
| --- | ---: |
| `done` | 1349 |
| `next` | 1 |
| `queued` | 36 |
| **Total** | **1386** |

Open rows are `next` plus `queued`: **37**. The read returned 37 open rows and
the full list is classified below. The read did not fail and the list is not
empty.

Bucket counts:

| Bucket | Count |
| --- | ---: |
| (a) Chenzo types something on his phone | 9 |
| (b) Chenzo does something on a website | 16 |
| (c) Agent can still do it | 12 |
| (d) Already done but not marked | 0 |
| **Total** | **37** |

No row is in bucket (d). Rows that look done but cannot be marked are named at
the end of section 3. Their pass text still needs a live result or a live queue
write, so they stay open.

## 1. His phone (bucket a, 9 rows)

Every row here needs one paste in PHONE (Termux) on vdizzle. The commands are
one line each. They have no heredoc and no line continuation. No command prints
a key, token or password. The finish script asks for the operator private key
at the hidden prompt `Operator private key (hidden; paste or type, then Enter):
` and for the relay keeper token at the hidden prompt `Relay keeper token
(hidden; paste or type, then Enter): ` when no valid saved value exists. The
rules for those prompts and refusals are in
[RUN-PHONE-LIVE.md](../RUN-PHONE-LIVE.md).

| Row ID | State | One plain sentence: what it needs |
| --- | --- | --- |
| `q01-keeper-repoint` | `next` | It needs the phone finish command to load the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, pass 40/40 and start the keeper live; the stored 0.125 ETH pass text is stale because the code floor is now 0.005 ETH. |
| `q01e-1` | `queued` | It needs the phone to pull main, install the `keeper` shim and restart the keeper through the live finish command; its stored 0.125 ETH pass text is stale because the code floor is now 0.005 ETH. |
| `q02-keeper-live` | `queued` | It needs the keeper started live with the 15-minute watchdog installed and the live log showing the start. |
| `q02a-2` | `queued` | It needs `keeper status` to show UP and `keeper logs live` to show the live start after the finish command runs. |
| `q17-keeper-watchdog` | `queued` | It needs the phone finish command followed by the autostart installer and a `pm2 describe` check for `aave-keeper-supervisor`. |
| `q31` | `queued` | It needs the old operator signer lines commented out in `~/aave-keeper-base/.env`, `~/akb-main/.env` and `~/akk/.env` without printing any key. |
| `q24` | `queued` | It needs `BASE_WS_RPC_URL`, `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` saved in the phone secret file at hidden prompts; its pass text also names the AAVE-07 Base wallet in `q26`, so it cannot close until `q26` is decided. |
| `q07-engine-heartbeat` | `queued` | It needs the Chronos phone engine started so it writes a fresh heartbeat row, then the stale check run. |
| `t07` | `queued` | It needs the same fresh Chronos engine heartbeat and the `beat --stale-min 15` check after the engine starts. |

### Phone command A: keeper live finish, liveness, autostart and old key cleanup

This one line finishes `q01-keeper-repoint`, `q01e-1`, `q02-keeper-live`,
`q02a-2`, `q17-keeper-watchdog` and `q31`. It backs up each phone env file to
mode 600 `.bak-m229` and disables old signer lines before printing only a
count. It then pulls main, installs the `keeper` shim, runs the live finish
command, shows `keeper status` and `keeper logs live`, runs `keeper:alive`,
installs the autostart watchdog and checks the PM2 supervisor. The hidden
prompts ask for the operator key and the relay token. No value is printed.

Machine: PHONE (Termux)
```bash
cd "$HOME" && for f in "$HOME/aave-keeper-base/.env" "$HOME/akb-main/.env" "$HOME/akk/.env"; do if [ -f "$f" ]; then cp -p "$f" "$f.bak-m229" && sed -i -E 's/^[[:space:]]*(export[[:space:]]+)?(PRIVATE_KEY|KEYSTORE_FILE|KEYSTORE_PASSWORD|KEYSTORE_PASSWORD_FILE|OPERATOR_KEY)=.*/# disabled by m229: old signer line/' "$f" && chmod 600 "$f" "$f.bak-m229" && echo "$f: $(grep -cE '^[[:space:]]*(export[[:space:]]+)?(PRIVATE_KEY|KEYSTORE_FILE|KEYSTORE_PASSWORD|KEYSTORE_PASSWORD_FILE|OPERATOR_KEY)=' "$f" || true) active signer line(s)"; else echo "$f: not found"; fi; done && cd "$HOME/aave-keeper-base" && git pull --ff-only && bash deploy/termux/install.sh && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && keeper status && keeper logs live && npm run keeper:alive && bash deploy/termux/install-autostart.sh && pm2 describe aave-keeper-supervisor && echo "VERDICT: PASS - old key lines disabled, finish, liveness, autostart and pm2 describe exited 0" || echo "VERDICT: FAIL - read the last FAILED or finish line above and follow docs/RUN-PHONE-LIVE.md"
```

Expected pass lines are the ones in [RUN-PHONE-LIVE.md](../RUN-PHONE-LIVE.md):
`finish: readiness gate — OK: READINESS: PASS 40/40 (policy a9214d25a13e)`,
`keeper process    : UP — pid <number>`,
`result            : ALIVE — keeper process pid <number> is up and the heartbeat is fresh (age <number> ms at or below threshold 120000 ms)`,
and the verdict line at the end.

The rows `q01-keeper-repoint` and `q01e-1` still hold the old pass text
`operator funded to 0.125 ETH`. The code floor and target are `0.005` ETH
(`src/config.ts:733`, `src/finish-plan.mjs:20-24`), so an agent with a queue
write must correct that pass text before marking those two rows done. The same
applies to the driver line in `q01` and `q01e-1`.

### Phone command B: add the three optional env names for q24

This line asks for `BASE_WS_RPC_URL`, `COINMARKETCAP_API_KEY` and
`CRYPTOCOMPARE_API_KEY` with echo off and writes them to the phone secret file
at mode 600. It uses the same hidden input reader as the existing phone
prompts. Leave a value blank to omit that line. No value is printed. It does
not clear the AAVE-07 Base wallet clause in `q24`; that is `q26`.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs'; import { userSecretsPath } from './src/secrets.ts'; import { readHiddenLine } from './src/hidden-input.ts'; const ws = (await readHiddenLine('BASE_WS_RPC_URL (hidden; wss://...): ')).trim(); const cmc = (await readHiddenLine('COINMARKETCAP_API_KEY (hidden; blank to leave empty): ')).trim(); const cc = (await readHiddenLine('CRYPTOCOMPARE_API_KEY (hidden; blank to leave empty): ')).trim(); if (ws.startsWith('wss://') === false) throw new Error('BASE_WS_RPC_URL must start with wss://; nothing was saved'); const f = userSecretsPath(); let s = existsSync(f) ? readFileSync(f, 'utf8') : ''; const drop = ['BASE_WS_RPC_URL=', 'COINMARKETCAP_API_KEY=', 'CRYPTOCOMPARE_API_KEY=']; s = s.split('\n').filter((l) => drop.every((p) => l.startsWith(p) === false)).join('\n'); s = s.trimEnd() + '\nBASE_WS_RPC_URL=' + ws + (cmc === '' ? '' : '\nCOINMARKETCAP_API_KEY=' + cmc) + (cc === '' ? '' : '\nCRYPTOCOMPARE_API_KEY=' + cc) + '\n'; writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600); console.log('saved BASE_WS_RPC_URL and any API keys typed to ' + f + ' (values not printed, mode 600)');"
```

The two market API keys are optional price sources. The keeper uses the Aave
oracle when they are absent. The mainnet path uses the baked
`WS_RPC_URL=wss://eth.drpc.org`; `BASE_WS_RPC_URL` is the Base alias the row
asks for.

### Phone command C: Chronos engine heartbeat for q07 and t07

The queue evidence gives this exact phone line for both rows. It starts the
phone engine in `chronos-console` and then runs the stale check.

Machine: PHONE (Termux)
```bash
cd "$HOME/chronos-console/ingest/chronos-console" && node bin/chronos.cjs phone && node bin/chronos.cjs beat --stale-min 15
```

If `chronos.cjs phone` stays in the foreground, let it keep running and run the
`beat --stale-min 15` part in a second Termux session from the same folder.

## 2. His websites (bucket b, 16 rows)

Every row here needs Chenzo on a website or account page. No phone paste line
can finish these rows for him because they need his login, his decision or his
money.

| Row ID | State | One plain sentence: what it needs |
| --- | --- | --- |
| `g-skill-azure-diagnostics-used-a` | `queued` | It needs read-only Azure access, an Azure MCP connection or a real Azure log bundle so the diagnostics skill can be used on a real task; today there is no `az` CLI, no Azure credential, no resource ID and no log bundle. |
| `g-skill-azure-kubernetes-used-a` | `queued` | It needs an existing AKS cluster with kubeconfig and `az` login so the Kubernetes skill can be used on a real task; today there is no cluster, no `az` and no `kubectl`. |
| `g-tbl-chain_trade_intents-writer-a` | `queued` | It needs Chenzo to name the owner or writer for `public.chain_trade_intents` and approve a `COMMENT ON TABLE` change, because no code writer exists and the table comment is NULL. |
| `g-tbl-chain_trade_intents-writer-b` | `queued` | It needs the same owner or writer name and `COMMENT ON TABLE` approval for `public.chain_trade_intents` as the `-a` row. |
| `g-tbl-council_superseded-writer-a` | `queued` | It needs Chenzo to name the owner or writer for `public.council_superseded` and approve a `COMMENT ON TABLE` change, because only ad hoc SQL and no code writer exists and the table comment is NULL. |
| `g-tbl-council_superseded-writer-b` | `queued` | It needs the same owner or writer name and `COMMENT ON TABLE` approval for `public.council_superseded` as the `-a` row. |
| `g-tbl-milestone_rotate_2026_12_12-writer-a` | `queued` | It needs Chenzo to name the owner or writer for `public.milestone_rotate_2026_12_12` and approve a `COMMENT ON TABLE` change, because it is a one-time dated snapshot with no code writer and the table comment is NULL. |
| `g-tbl-milestone_rotate_2026_12_12-writer-b` | `queued` | It needs the same owner or writer name and `COMMENT ON TABLE` approval for `public.milestone_rotate_2026_12_12` as the `-a` row. |
| `idle-1` | `queued` | It needs Chenzo to run the fleet sender on a host with chat access, or set `FLEET_SEND_URL` and `FLEET_SEND_CMD`, so the next queued brief reaches idle agents and `jobs/agent-fleet-state.json` refreshes. |
| `idle-2` | `queued` | It needs the same chat-capable fleet sender so the next task is reassigned within 60 seconds after a finish or failure and one retry on failure is proved. |
| `q26` | `queued` | It needs Chenzo to name the AAVE-07 Base keeper wallet and fund it, because no wallet address or amount exists in the reachable records and this is his money. |
| `q27` | `queued` | It needs Chenzo to give the local property repo path or the GitHub org and private repo name so a remote can be set, because no property repo exists in the reachable account. |
| `q28` | `queued` | It needs Chenzo to decide keep or cancel the RentCast paid property API, and to give a monthly cap if he keeps it; reply `keep rentcast` or `cancel rentcast`. |
| `q29` | `queued` | It needs Chenzo to decide keep or delete the 587 MB phone backup `restore_stage/nov17_tar`; reply `keep backup` or `delete backup`, or back it up to Google Drive first. |
| `q30` | `queued` | It needs Chenzo to decide keep or cancel dRPC Pro at $49 per month ($588 per year); reply `keep drpc` or `cancel drpc`, knowing payback is $0 today because `fee_ledger` has 0 rows and the free fallback hosts are named. |
| `scan-1` | `queued` | It needs a signed-in Freebuff session credential (`FREEBUFF_COOKIE` or `FREEBUFF_SESSION_TOKEN`) on a host that can reach the live chat route, then `node scripts/chat-watcher.mjs --once --json`; no hidden prompt exists in this repo for that secret, so sign in on the host and do not paste the secret into chat or the queue. |

For the six `g-tbl-*` rows, Chenzo's answer names the writer and approves the
change. After that answer, an agent still needs a live Supabase write to run
`COMMENT ON TABLE` and insert the `completed_stages` row. This page did not make
that write.

For `q29`, the backup path is not recorded in this repository. The row only
needs his answer now, and any Google Drive backup is a website action.

## 3. Agent-doable (bucket c, 12 rows)

Every row here can be queued for an agent after the phone work above. None of
these rows is marked here. Closing any of them needs a live write to
`public.queue_rows`, which this task does not do. The live write is named in
each line so the queue owner knows it is needed.

| Row ID | State | One line for the agent: what to do next |
| --- | --- | --- |
| `q01e-2` | `queued` | After `q01-keeper-repoint` has live PASS 40/40 and UP proof, copy that proof into `q01e-2` and mark it done; needs a live Supabase queue write. |
| `q02a-1` | `queued` | After `q02-keeper-live` has UP, live log and watchdog proof, copy that proof into `q02a-1` and mark it done; needs a live Supabase queue write. |
| `q02b-2` | `queued` | After `q18-first-live-send` has a real receipt, copy that proof into `q02b-2` and mark it done; needs a live Supabase queue write. |
| `q02b-1` | `queued` | After the keeper is live and autostart is installed, check `keeper status`, the live log and the watchdog for an active first-event watch, record that proof, and then watch for the first real liquidation event; needs a live Supabase queue write. |
| `q18-first-live-send` | `queued` | After the keeper is live, watch for the first `liquidate` transaction from the operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, then record the receipt tx gas, net profit above the floor and owner credit; needs a live Supabase queue write. |
| `q22-debt-loop` | `queued` | After the first live receipt, run `npm run debt-loop` on the receipt data and record all six link results; the code side is already at commit `f6245d4`; needs a live Supabase queue write. |
| `t22` | `queued` | After the first live receipt, pair the existing six per-link red-proof tests at `f6245d4` with a live `npm run debt-loop` run and record the result; needs a live Supabase queue write. |
| `m103-replay-first-live` | `queued` | After the first successful live attempt, run the continuous replay loop with a fresh quote on every loop until the floor, the cap or two reverts stop it, and record each loop quote, cost and net USD; needs a live Supabase queue write. |
| `post-1` | `queued` | After all other open rows close, rescan the whole codebase and every list and record what the rescan finds; needs a live Supabase queue write. |
| `post-2` | `queued` | After the active queue is empty, reorder the files and the queue in the cleanest order and read the order back; needs a live Supabase queue write. |
| `post-3` | `queued` | After the active queue is empty, rewrite the list in plain words and read it back; needs a live Supabase queue write. |
| `post-4` | `queued` | After the passes above, repeat the full pass until a pass finds nothing to fix; needs a live Supabase queue write. |

### Rows that look done but cannot be marked (bucket d, 0 rows)

No open row is fully done. These rows look partly or nearly done, but their own
pass text is not met, so none is marked:

- `q22-debt-loop` and `t22`: the code and six per-link red tests are done at
  `f6245d4`, but the pass text needs the first real liquidation receipt and a
  live `debt-loop` run. The receipt does not exist yet.
- `idle-1` and `idle-2`: the fleet watcher is built and loopback-proven in
  `buffy-workspace` commit `c5339a4`, but the live reassign has not run and
  `jobs/agent-fleet-state.json` is stale. The pass text needs fresh live state.
- `scan-1`: the chat watcher is built and loopback-proven at `ee02b9d`, but the
  live read returns HTTP 401 without a Freebuff session credential. The pass
  text needs a live read.
- `q01-keeper-repoint` and `q01e-1`: an earlier phone output reported
  `READINESS: PASS 40/40`, but the keeper crashed at 2026-12-18 10:38:12 UTC,
  the current readiness read is `FAIL 35/40` without the new operator key, and
  the stored pass text still says 0.125 ETH instead of the code floor 0.005 ETH.
  They stay open until the phone command passes and the stale pass text is
  corrected.
- `post-1` to `post-4`: each pass text says the active queue must be empty
  first. The queue still has 37 open rows, so they stay queued.
- `q01e-2`, `q02a-1` and `q02b-2`: each is a duplicate tied to a canonical row
  that is not done. They stay queued until the canonical row has proof.

## Checks and limits

- The live read was read-only. No `INSERT`, `UPDATE`, `DELETE`, `COMMENT ON`
  or other write was sent to Supabase.
- The phone commands were not run for this page. No phone output was captured.
  The command lines are built from the tracked scripts, prompts and docs named
  in this page.
- No key, token or password value appears in this page or in any command line.
  The phone commands use hidden prompts or count-only output.
- `q01` and `q01e-1` need an agent with live queue write access to correct their
  stored 0.125 ETH pass text to the 0.005 ETH code floor, and all rows in
  section 3 need a live queue write to close. This page does not write them.
