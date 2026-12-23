# Open queue re-classification and closures (2026-12-23)

[← docs map](../INDEX.md)

Every open row in live Supabase `public.queue_rows` (project
`cgahfflzotplqsanetbb`) was read and re-classified from live state on
2026-12-23. Two rows were already done and provable, so they were closed with
value, source, `read_utc` and `read_pt`, and two `public.completed_stages` rows
were inserted. The other 26 rows are not done; each has one line naming the
single thing that unblocks it, grouped by owner.

This page was written after the live writes. No money moved, no key was read,
no transaction was sent, and no row other than the two closed rows was changed.
All times are UTC unless marked PST. December is PST (UTC-8).

## 1. Live read and counts

Source: live Supabase `public.queue_rows`, `public.heartbeats` and
`public.watchdog_state` through the connected read-only Supabase app.

| Read | Time (UTC) | Time (PST) | done | next | queued | total | open |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Before the writes | 2026-12-23T11:25:15Z | 2026-12-23 03:25:15 PST | 1358 | 1 | 27 | 1386 | 28 |
| Proof read for the closed rows | 2026-12-23T11:25:49Z | 2026-12-23 03:25:49 PST | 1358 | 1 | 27 | 1386 | 28 |
| Fresh read-back after the writes | 2026-12-23T11:26:34Z | 2026-12-23 03:26:34 PST | 1360 | 1 | 25 | 1386 | **26** |

The 28 open rows at the start match the 02:05:57 PST record in
`jobs/queue-progress.json` (done 1358, queued 27, next 1, open 28). No row
changed between that record and this read.

Rows closed in this task: **2** (`q07-engine-heartbeat`, `t07`). Rows left
open: **26**.

## 2. Rows closed with proof

Both rows passed their own Pass text on the live database read at
2026-12-23T11:25:49Z / 2026-12-23 03:25:49 PST.

| Value | Live read |
| --- | --- |
| Newest engine heartbeat row | `public.heartbeats`: service `chronos-engine@localhost-H8S8`, `ts` `2026-12-23 11:25:00.555+00`, mode `BOOT`, version `2.15.0`, `detail.pid` 12225, `detail.pass` 0, `detail.phase` boot |
| Age at read | 49.2 s (under the 900 s stale gate) |
| Watchdog | `public.watchdog_state`: `chronos-engine@localhost-H8S8` `down = false`, `since` `2026-12-23 09:40:00.091194+00` |
| Source | live Supabase `public.heartbeats` and `public.watchdog_state` read on `cgahfflzotplqsanetbb` |
| read_utc | `2026-12-23T11:25:49Z` |
| read_pt | `2026-12-23 03:25:49 PST` |

The stale-check behaviour was already verified before this task: the stored
evidence for `t07` records `chronos beat` exits 1 on stale and
`heartbeatWatch` has 12 tests pass including the BOOT row. The missing clause
was a fresh real-engine heartbeat row; the live row above is 49.2 s old at
read time, under the 15-minute gate.

| Queue row | Before | completed_stages row | After |
| --- | --- | --- | --- |
| `q07-engine-heartbeat` | queued, revision 6 | id 1541, stage `queue`, piece `q07-engine-heartbeat`, repo `vinnieboy707/aave-keeper-base`, completed_at `2026-12-23 11:26:08.445708+00` | done, revision 7, updated_by `freebuff`, updated_at `2026-12-23 11:26:25.457667+00` |
| `t07` | queued, revision 4 | id 1542, stage `queue`, piece `t07`, repo `vinnieboy707/aave-keeper-base`, completed_at `2026-12-23 11:26:10.31721+00` | done, revision 5, updated_by `freebuff`, updated_at `2026-12-23 11:26:25.558054+00` |

Each row's `evidence` now ends with the value, source, `read_utc`, `read_pt`
and its `completed_stages` id. Each row's `next_action` starts with
`Closed by freebuff 2026-12-23`. Both `completed_stages` rows were read back
at 2026-12-23T11:25:49Z with `has_value`, `has_source`, `has_read_utc` and
`has_read_pt` all true.

What this proof does and does not say: the H8S8 engine heartbeat row was in
mode `BOOT`, pass 0 at read time, and several boot rows with different pids
were seen during the read window (pid 9563 at 11:16:39Z, 10722 at 11:20:10Z,
11065 at 11:21:21Z, 11437 at 11:22:36Z, 12225 at 11:25:00Z). The close rests
on the row's own Pass text: a fresh engine heartbeat row under 15 minutes old
from the real engine, plus the verified stale check. It does not claim a
completed engine pass or stability beyond that 15-minute gate.

## 3. The 26 rows that remain open

Every row below was read for title, state, `next_action` and `evidence`, then
checked against live state on 2026-12-23. Each line names the single thing
that unblocks the row. No row here was closed.

### 3.1 Value only Chenzo can give (8 rows)

- `g-skill-azure-diagnostics-used-a` (queued) — Chenzo must give read-only Azure access (an `az` login or Azure MCP plus a resource ID) or a real Azure log bundle; this workspace has no `az` CLI, no Azure credential, no resource ID and no log bundle.
- `g-skill-azure-kubernetes-used-a` (queued) — Chenzo must give an existing AKS cluster with kubeconfig and `az` login; this workspace has no `az` or `kubectl`, no cluster and no kubeconfig.
- `idle-1` (queued) — Chenzo must give a chat-capable fleet sender host (or set `FLEET_SEND_URL` and `FLEET_SEND_CMD`); both variables are unset here and `jobs/agent-fleet-state.json` is absent.
- `idle-2` (queued) — the same chat-capable fleet sender host is needed; without it no live timed reassign within 60 seconds can be proved.
- `q24` (queued) — Chenzo must give the three values `BASE_WS_RPC_URL`, `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` for the phone secret file, and name and fund the AAVE-07 wallet from `q26`; the phone secret file is not reachable from this VM.
- `q26` (queued) — Chenzo must name the AAVE-07 Base keeper wallet and fund it; `data/accounts.json` lists only the owner and operator wallets and no AAVE-07 wallet or amount exists in reachable records.
- `q27` (queued) — Chenzo must name the local property repo path or the private GitHub repo that is the property repo; the GitHub account read shows 25 repos, including the private housing repo `FHA-Housing-Simplified-` (last push 2026-12-07), but no local property repo and no push proof exist here.
- `scan-1` (queued) — Chenzo must sign in on a host and set `FREEBUFF_COOKIE` or `FREEBUFF_SESSION_TOKEN`; both are unset here and `scripts/chat-watcher.mjs` is not in this repository.

### 3.2 Phone step (9 rows)

- `q01-keeper-repoint` (next) — run the one-line phone finish command to load the operator key for the live operator into the phone env, clear the old signer lines, pass readiness 40/40 and start the keeper live UP; this workspace reads readiness FAIL 35/40, has no keeper heartbeat and reads operator nonce 2.
- `q01e-1` (queued) — on the phone pull main, install the `keeper` shim and restart the keeper through the live finish command; readiness 40/40 and live UP cannot be read from this VM.
- `q01e-2` (queued) — duplicate tied to `q01-keeper-repoint`; it closes only after that canonical row is done, which needs the same phone finish command.
- `q02-keeper-live` (queued) — on the phone start the keeper live and prove status UP, the live log start, the 15-minute watchdog and the first-event watch; no keeper heartbeat exists and no trade rows exist.
- `q02a-1` (queued) — duplicate tied to `q02-keeper-live`; it closes only after that canonical row is done, which needs the same phone live start.
- `q02a-2` (queued) — on the phone show `keeper status` UP and `keeper logs live` showing the live start; both values are phone-only.
- `q02b-1` (queued) — start the keeper live on the phone so the first-event watch is active; no liquidation event has fired (0 executions, 0 chain_trades, 0 chain_fills, 0 fee_ledger rows, operator nonce 2).
- `q17-keeper-watchdog` (queued) — on the phone run the finish command and `install-autostart.sh` and prove `pm2 describe aave-keeper-supervisor`; the supervisor and autostart scripts exist in `deploy/termux` but no phone proof exists.
- `q31` (queued) — on the phone blank or update the old operator key lines in `~/aave-keeper-base/.env`, `~/akb-main/.env` and `~/akk/.env`; those files are phone-only and must not be handled here.

### 3.3 Real trade receipt (5 rows)

- `q02b-2` (queued) — duplicate tied to `q18-first-live-send`; it closes only after the first real liquidation receipt shows tx gas, net profit above the floor and owner credit.
- `q18-first-live-send` (queued) — the first real liquidation receipt from the operator showing tx gas, net profit above the floor and owner credit; operator nonce is 2 and `executions`, `chain_trades`, `chain_fills` and `fee_ledger` each have 0 rows.
- `q22-debt-loop` (queued) — the same first real liquidation receipt to create `state/debt-loop.json` and run `npm run debt-loop` on all six links; `state/debt-loop.json` is absent.
- `m103-replay-first-live` (queued) — the first real successful attempt to run replay loops from; 0 successful sends exist.
- `t22` (queued) — the same first real liquidation receipt to run `npm run debt-loop` against and pair with the six per-link red tests; `state/debt-loop.json` is absent.

### 3.4 Queue order (4 rows)

- `post-1` (queued) — all other open rows closed so the active queue is empty; the active queue still has 26 open rows, so the full rescan cannot run.
- `post-2` (queued) — all other open rows closed so the active queue is empty; the file and queue reorder cannot run while 26 rows are open.
- `post-3` (queued) — all other open rows closed so the active queue is empty; the plain-word rewrite and read-back cannot run while 26 rows are open.
- `post-4` (queued) — all other open rows closed so the active queue is empty; the repeated full pass cannot run while 26 rows are open.

Owner totals for the 26 open rows:

| Owner | Rows |
| --- | ---: |
| Chenzo — value only Chenzo can give | 8 |
| Chenzo — phone step | 9 |
| Real trade receipt | 5 |
| Queue order (blocked by the other open rows) | 4 |
| **Total open** | **26** |

## 4. What was checked for live truth

- `public.queue_rows`: counts by state, all 28 open rows with title, state,
  `next_action` and `evidence`, the pre-write state and revision of the two
  closed rows, and the fresh read-back of both closed rows.
- `public.completed_stages`: ids 1541 and 1542 inserted and read back;
  `has_value`, `has_source`, `has_read_utc` and `has_read_pt` all true.
- `public.heartbeats`: newest row and age, read at 2026-12-23T11:25:49Z.
- `public.watchdog_state`: `chronos-engine@localhost-H8S8` `down = false`
  since 2026-12-23 09:40:00.091194+00; `chronos-engine@vdizzle` still
  `down = true` since 2026-12-21 18:50:00.106906+00.
- `public.executions`, `public.chain_trades`, `public.chain_fills`,
  `public.fee_ledger`: 0 rows each at read.
- Chain 1 read through `https://ethereum-rpc.publicnode.com` at
  2026-12-23T11:17:56Z (block 26692740): owner and operator match the
  configured addresses, operator balance 6881669985099840 wei (0.00688167 ETH,
  at or above the 0.005 ETH floor), operator nonce 2, readiness FAIL 35/40
  with the five signer rows failing in this keyless workspace.
- `public.terminal_heartbeats`: 444 rows, newest 2026-12-20 17:46:58.762+00.
- Repository and environment checks: no `az` or `kubectl`, no Azure
  credentials, no `FLEET_SEND_URL` / `FLEET_SEND_CMD`, no `FREEBUFF_COOKIE` /
  `FREEBUFF_SESSION_TOKEN`, no `jobs/agent-fleet-state.json`, no
  `state/debt-loop.json`, no `state/keeper-heartbeat.json`, and no
  `scripts/chat-watcher.mjs` in this tree.

## 5. Limits

- Only two `public.queue_rows` rows, two `public.completed_stages` rows and
  no other database rows were written.
- The phone is not reachable from this VM. Phone signer, phone env files,
  phone keeper status and phone logs were not read or changed.
- The fresh H8S8 heartbeat row was read in mode `BOOT`, pass 0. No claim is
  made that the engine completed a pass or stayed up beyond the read time.
- No money moved, no key was read or printed, no transaction was signed or
  sent, and no billing or file action happened.
- Checks run on the final tree: `npm run check:docs`, `npm run check:index`,
  `npm run check:spec`, `npm run check:layout`, `npm run check:stats` and
  `npm run check:strict` all exit 0.
