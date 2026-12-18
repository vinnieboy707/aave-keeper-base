# m126 queue proof: g-fn- (29 queued) and g-rpc- (36 queued)

Read times use UTC and Pacific time. On 2026-12-18, PST = UTC-8.

## Result

- Slice started: 65 queued rows (`g-fn-`: 29, `g-rpc-`: 36).
- Marked `done`: 56 (`g-fn-`: 25, `g-rpc-`: 31).
- Left `queued` with exact blocker: 9 (`g-fn-`: 4, `g-rpc-`: 5).
- `completed_stages` rows added: 56 (`stage='queue'`, `repo='vinnieboy707/aave-keeper-base'`, one per newly done piece).
- Full id family after write (`g-fn-` + `g-rpc-`): 92 rows = 83 `done` (27 done before this pass) + 9 `queued`.
- No write or read failure happened during the final writes. Two early `SUPABASE_GET_PROJECT_LOGS` calls failed with Backend error; the retry with both ISO window bounds succeeded and returned the log rows cited below.

## Writes and read-back (fresh read at 2026-12-18T07:33:47Z / 2026-12-17 23:33:47 PST)

- Every one of the 65 changed rows: `revision = 3`, `updated_by='buffy'`, `updated_at = now()` at write (07:31:55Z to 07:33:31Z / 23:31:55 to 23:33:31 PST), and `row_hash = sha256(id|title|owner_cell|state|next_action|evidence|area|revision)`.
- SQL read-back: `total_slice=92`, `done=83`, `queued=9`, `rev3_buffy=65`, `hash_ok=65` (all 65 changed rows match the hash formula).
- `completed_stages` for slice: `stage_rows=56`, `distinct_pieces=56`, `first_at=2026-12-18T07:31:55.285639Z`, `last_at=2026-12-18T07:33:31.817156Z`.
- Consistency read-back: newly done rows without a completed_stages row = 0; completed_stages rows whose queue row is not done = 0.
- Fresh read-back of the 9 queued rows confirmed `state='queued'`, `revision=3`, `updated_by='buffy'`, and blocker text in evidence.

## RPC proofs (`g-rpc-`, 36 rows)

### Alive: 12 done
Source: direct JSON-RPC POST probe (`eth_chainId`, `eth_blockNumber`, `eth_getLogs`) saved in `/tmp/audit-q/rpc-probe.json`, started 2026-12-18T07:16:21.193Z, finished 07:16:22.244Z (read_utc=2026-12-18T07:16:21Z / read_pt=2026-12-17 23:16:21 PST); second method = official `rpc-health.mjs` rerun report at 2026-12-18T07:17:03.561Z (2026-12-17 23:17:03 PST), saved at `/tmp/audit-q/rpchealth/jobs/rpc-health/latest.json`. Value for each = `chainId` correct and `eth_blockNumber` answer:

| id | URL | chainId | block | head ms | second method |
|---|---|---:|---:|---:|---|
| base-blockmachine | https://rpc-base.blockmachine.io | 8453 | 71939032 | 274 | LOGS_OK logMs 114 |
| base-blockreq | https://base-rpc.blockreq.com/v1/rpc/public | 8453 | 71939031 | 135 | LOGS_OK logMs 149 |
| base-daybreak | https://base.daybreak-rpc.network | 8453 | 71939031 | 210 | LOGS_OK logMs 226 |
| base-drpc | https://base.drpc.org | 8453 | 71939030 | 50 | LOGS_OK logMs 53 |
| base-publicnode | https://base-rpc.publicnode.com | 8453 | 71939031 | 149 | LOGS_OK logMs 119 |
| base-tatum | https://base-mainnet.gateway.tatum.io | 8453 | 71939030 | 13 | LOGS_OK logMs 129 |
| base-tenderly | https://gateway.tenderly.co/public/base | 8453 | 71939031 | 169 | LOGS_OK logMs 94 |
| eth-drpc | https://eth.drpc.org | 1 | 26655679 | 43 | LOGS_OK logMs 108 |
| eth-flashbots | https://rpc.flashbots.net | 1 | 26655679 | 279 | LOGS_OK logMs 246 |
| eth-publicnode | https://ethereum-rpc.publicnode.com | 1 | 26655679 | 107 | LOGS_OK logMs 192 |
| eth-tenderly | https://mainnet.gateway.tenderly.co | 1 | 26655679 | 140 | LOGS_OK logMs 159; alt gateway.tenderly.co/public/mainnet LOGS_OK logMs 154 |
| eth-blocktailor | https://eth.blocktailor.com | 1 | 26655679 | 139 | official run returned READS_ONLY with -32602; fresh retry 2026-12-18T07:25:38Z (23:25:38 PST) chainId 1 block 26655725 HTTP 200 |

Alt URLs also probed and alive: `https://base.gateway.tenderly.co` (8453, block 71939031) and `https://gateway.tenderly.co/public/mainnet` (1, block 26655679).

### Log-capable: 12 done
Source: same direct probe, `eth_getLogs` over the Aave Pool for a 100-block range, plus official rpc-health rerun. Base Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`; Ethereum Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`.

| id | direct value | official rpc-health |
|---|---|---|
| base-blockmachine | 2 logs, 143 ms, block 71939032 | LOGS_OK, logMs 114, logs 8 |
| base-blockreq | 2 logs, 82 ms, block 71939031 | LOGS_OK, logMs 149, logs 8 |
| base-daybreak | 2 logs, 192 ms, block 71939031 | LOGS_OK, logMs 226, logs 8 |
| base-drpc | 2 logs, 55 ms, block 71939030 | LOGS_OK, logMs 53, logs 8 |
| base-publicnode | 2 logs, 87 ms, block 71939031 | LOGS_OK, logMs 119, logs 8 |
| base-tatum | 2 logs, 25 ms, block 71939030 | LOGS_OK, logMs 129, logs 8 |
| base-tenderly | 2 logs, 84 ms, block 71939031; alt base.gateway.tenderly.co 2 logs, 89 ms | LOGS_OK, logMs 94, logs 8 |
| eth-drpc | 102 logs, 177 ms, block 26655679 | LOGS_OK, logMs 108 |
| eth-flashbots | 102 logs, 246 ms, block 26655679 | LOGS_OK, logMs 246 |
| eth-publicnode | 102 logs, 306 ms, block 26655679 | LOGS_OK, logMs 192 |
| eth-tenderly | 102 logs, 87 ms, block 26655679; alt gateway.tenderly.co/public/mainnet 102 logs, 90 ms | mainnet LOGS_OK logMs 159; alt LOGS_OK logMs 154 |
| eth-blocktailor | 102 logs, 276 ms, block 26655679; retry 07:25:38Z HTTP 200, 101 logs over blocks 26655625-26655725 | one failed sample at 07:17:03.561Z: READS_ONLY with `{"code":-32602,"message":"block range extends beyond current head block"}`; disclosed in evidence |

### Speed order in config: 7 done, 5 queued
Done rows verified against `aave-keeper-base` at commit `d6e4a869a78902505592c4d09d43df9a59c6aec3`: `src/config.ts` Base default (`DEFAULTS.rpcUrl`) and `src/chains.ts` mainnet `rpcUrl`, with the 14 Dec 2026 measured sweep latencies pinned in `tests/rpc-endpoints.test.ts`. Test command run at 2026-12-18T07:23:44Z (2026-12-17 23:23:44 PST): `node --import tsx --test tests/rpc-endpoints.test.ts` -> 7 tests pass, 0 fail.

| id | value |
|---|---|
| base-drpc-order-a | position 1 of 4, 133 ms |
| base-tatum-order-a | position 2 of 4, 145 ms |
| base-tenderly-order-a | position 3 of 4 (gateway.tenderly.co/public/base), 177 ms |
| base-publicnode-order-a | position 4 of 4, 187 ms |
| eth-drpc-order-a | position 1 of 3, 217 ms |
| eth-flashbots-order-a | position 2 of 3, 226 ms |
| eth-publicnode-order-a | position 3 of 3, 254 ms |

Left queued (order not proven): `g-rpc-base-blockmachine-order-a`, `g-rpc-base-blockreq-order-a`, `g-rpc-base-daybreak-order-a`, `g-rpc-eth-blocktailor-order-a`, `g-rpc-eth-tenderly-order-a`. Blocker: those hosts are absent from the keeper RPC config (`src/config.ts` has 4 Base hosts; `src/chains.ts` has 3 mainnet hosts). The only file that lists them is `buffy-workspace/scripts/rpc-health.mjs` (`sha d7f2a6d`), whose literal `ENDPOINTS` array is not in speed order (for example Base positions: drpc 1, tenderly 2, blockreq 3, tatum 4, publicnode 5, daybreak 8, blockmachine 11; Eth blocktailor 10, mainnet tenderly 6, alt tenderly 8), compared with official rpc-health 07:17:03Z ranks. Config/ENDPOINTS read at 2026-12-18T07:27:43Z / 2026-12-17 23:27:43 PST.

## Edge function proofs (`g-fn-`, 29 rows)

Deployed bodies read with `SUPABASE_GET_FUNCTION_BODY` (four bodies re-read at 2026-12-18T07:23:41-43Z / 2026-12-17 23:23:41 PST); active list read with `SUPABASE_LIST_FUNCTIONS`. All seven functions are ACTIVE and `verify_jwt=false`: alerts v5, decisions v5, ingest v5, insights v5, relay-agent v4, release v4, vault v7.

### Body read and tables named: decisions, ingest, release, vault done (8 rows)
- `g-fn-decisions-body-a` / `-tables-a`: purpose = return owner decisions (`op=list` reads `approvals` where status approved/denied and `applied_at` null; `op=ack` updates `approvals.applied_at` and `applied_result` by ref); auth = Ed25519 approved-device signature over `${ts}.${body}`, 60 s window, `devices.status='approved'`; errors loud JSON 405/413/401/403/400/422. Live check: `approvals` rows = 0.
- `g-fn-ingest-body-a` / `-tables-a`: purpose = approved-device signed engine-to-cloud sync; auth same Ed25519 approved-device gate; reads `devices`; writes allowlisted 13 tables: opportunities, shadow_runs, executions, mode_events, balances_verified, heartbeats, agent_events, approvals, payouts, reports, route_stats, chain_trades, pool_moves; approvals insert pending only; errors loud JSON 405/413/401/403/400/422.
- `g-fn-release-body-a` / `-tables-a`: purpose = private releases for approved devices; GET `?f=go.sh|device.cjs` from storage bucket `releases`; POST `enroll` plus signed ops `status`, `latest`, `executor_offer`, `executors`, `download`, `publish`; publish needs `can_publish`, sha256 match, newer version; tables `devices`, `releases`, storage bucket `releases`; live check bucket `releases` exists = 1, `releases` rows = 57; errors loud JSON 400/401/403/404/405/409/413/422/429.
- `g-fn-vault-body-a` / `-tables-a`: purpose = approved device saves only `resend_api_key` or `alert_email` via RPC `chronos_set_secret` into `vault.secrets`, value never logged or returned; reads `devices`; live check `pg_proc chronos_set_secret` = 1, `vault.secrets` rows = 0; errors loud JSON 400/401/403/422.

Read time for these rows: read_utc=2026-12-18T07:23:41Z / read_pt=2026-12-17 23:23:41 PST, except `g-fn-vault-tables-a` uses read_utc=2026-12-18T07:25:56Z / read_pt=2026-12-17 23:25:56 PST. Source = `SUPABASE_GET_FUNCTION_BODY` + `SUPABASE_LIST_FUNCTIONS` + live SQL catalog.

### Errors loud: 7 done
Fresh unsigned POST probe at 2026-12-18T07:17:07-11Z (2026-12-17 23:17:07-11 PST), saved in `/tmp/audit-q/fn-probe.txt`; second method = `function_edge_logs` rows in `SUPABASE_GET_PROJECT_LOGS`. Deployed bodies return JSON errors, not silent failures.

| id | probe response | edge log timestamp (UTC) |
|---|---|---|
| g-fn-alerts-errors-a | HTTP 401 `stale or missing device signature` at 07:17:07Z | 2026-12-18T07:17:07.604Z |
| g-fn-insights-errors-a | HTTP 401 `stale or missing device signature` at 07:17:08Z | 2026-12-18T07:17:08.381Z |
| g-fn-decisions-errors-a | HTTP 401 `stale or missing device signature` at 07:17:08Z | 2026-12-18T07:17:09.227Z |
| g-fn-ingest-errors-a | HTTP 401 `stale or missing device signature` at 07:17:09Z | 2026-12-18T07:17:09.824Z |
| g-fn-relay-agent-errors-a | HTTP 401 `bad or missing token` at 07:17:10Z | 2026-12-18T07:17:10.251Z |
| g-fn-release-errors-a | HTTP 401 `stale or missing signature` at 07:17:10Z | 2026-12-18T07:17:10.892Z |
| g-fn-vault-errors-a | HTTP 401 `stale or missing device signature` at 07:17:11Z | 2026-12-18T07:17:11.877Z |

### Logs show real invocations: 7 done
Source: `SUPABASE_GET_PROJECT_LOGS` with window 2026-12-18T06:30:00Z to 07:30:00Z, read at 2026-12-18T07:27Z / 2026-12-17 23:27:00 PST. Each function has `function_edge_logs` POST 401 and `function_logs` booted entry:

| id | POST 401 edge log (UTC) | booted log (UTC) |
|---|---|---|
| g-fn-alerts-logs-a | 07:17:07.604Z | 07:17:07.544Z (523 ms) |
| g-fn-insights-logs-a | 07:17:08.381Z | 07:17:08.331Z (598 ms) |
| g-fn-decisions-logs-a | 07:17:09.227Z | 07:17:09.020Z (276 ms) |
| g-fn-ingest-logs-a | 07:17:09.824Z | 07:17:09.772Z (420 ms) |
| g-fn-relay-agent-logs-a | 07:17:10.251Z | 07:17:10.242Z (30 ms) |
| g-fn-release-logs-a | 07:17:10.892Z | 07:17:10.821Z (430 ms) |
| g-fn-vault-logs-a | 07:17:11.877Z | 07:17:11.825Z (574 ms) |

### Signed call from approved device: alerts, ingest, release done; decisions, insights, relay-agent, vault queued
The only approved device is `bc297b7a-e566-4aa8-b488-c62c91e92e0d` (name `lnpj38kz6s`, status approved, `can_publish=true`, `last_seen=2026-12-03T02:00:53.313Z`).

- `g-fn-alerts-signed-a` (done): 44 `reports` rows after alerts v5 deploy `2026-11-30T13:17:25.318Z` carry `body->>'device' = bc297b7a-e566-4aa8-b488-c62c91e92e0d`; newest report `2026-12-07T09:47:19.737Z`. Source = live SQL `public.reports` + `public.devices` + alerts v5 body; read_utc=2026-12-18T07:23:41Z / read_pt=2026-12-17 23:23:41 PST.
- `g-fn-release-signed-a` (done): 32 `releases` rows with `published_by = bc297b7a-...` after release v4 deploy `2026-11-30T12:57:01.669Z`; newest `2026-12-02T01:31:09.267Z`. Source = live SQL `public.releases` + `public.devices` + release v4 body; read_utc=2026-12-18T07:23:41Z / read_pt=2026-12-17 23:23:41 PST.
- `g-fn-ingest-signed-a` (done): 1 `heartbeats` row after ingest v5 deploy `2026-11-30T13:17:26.525Z`: service `chronos-engine@localhost-H8S8`, ts `2026-12-13T16:23:23.913Z`, mode `BOOT`, version `2.9.92`, detail `{"pid":8042,"boot":true,"pass":0,"phase":"boot","lastBlock":null}`. Attribution = ingest is the signed approved-device writer for `heartbeats`; no device column exists on `heartbeats`, so proof is by auth gate (only approved device is bc297b7a) and code path (`lib/beat.cjs` -> `lib/sync.cjs`). Source = live SQL `public.heartbeats` + `public.devices` + ingest v5 body + chronos-console code; read_utc=2026-12-18T07:25:56Z / read_pt=2026-12-17 23:25:56 PST. Note the caveat in evidence.
- `g-fn-decisions-signed-a` (queued): blocker = `approvals` has 0 rows; retained logs show only the unsigned 401 POST; approved device private key is not available and key use is forbidden, so no signed call can be made.
- `g-fn-insights-signed-a` (queued): blocker = read-only function writes no table so no DB trace; retained logs show only the unsigned 401 POST; no approved-device key available and key use is forbidden.
- `g-fn-relay-agent-signed-a` (queued): blocker = relay-agent verifies shared bearer `RELAY_TOKEN`, not an approved-device Ed25519 signature; no authenticated call trace; token is not available and key use is forbidden.
- `g-fn-vault-signed-a` (queued): blocker = `vault.secrets` 0 rows and `secret_audit` has no vault write; retained logs show only the unsigned 401 POST; no approved-device key available and key use is forbidden.

Queued signed rows evidence read time: read_utc=2026-12-18T07:27:00Z / read_pt=2026-12-17 23:27:00 PST. These 4 rows were updated (`revision=3`, `updated_by='buffy'`, evidence with value/source/read time/blocker) but kept `state='queued'` and received no `completed_stages` row.

## Exact queued ids (9)

1. `g-fn-decisions-signed-a`
2. `g-fn-insights-signed-a`
3. `g-fn-relay-agent-signed-a`
4. `g-fn-vault-signed-a`
5. `g-rpc-base-blockmachine-order-a`
6. `g-rpc-base-blockreq-order-a`
7. `g-rpc-base-daybreak-order-a`
8. `g-rpc-eth-blocktailor-order-a`
9. `g-rpc-eth-tenderly-order-a`

## What Chenzo must provide

1. For the 4 signed-call rows: a signed POST from the approved device `bc297b7a-e566-4aa8-b488-c62c91e92e0d` that leaves a verifiable trace (for decisions: `op=list` cannot leave a DB trace, so a signed `op=ack` on a test approval or a retained log line is needed; for insights: a retained edge log line of a signed 200; for vault: a signed call with a named secret already present or a retained 200 log line; for relay-agent: the function uses `RELAY_TOKEN` not device signature, so either confirm token-based proof is acceptable or change the proof line).
2. For the 5 order rows: either add these hosts to the keeper RPC config in measured fastest-first order and re-run `tests/rpc-endpoints.test.ts`, or confirm that the `rpc-health.mjs` probe list is the intended config and that "speed order in config" is not required for hosts outside the keeper config.
