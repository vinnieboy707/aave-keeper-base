# The loop — one shared log for block_recovery

block_recovery writes what it did to one shared table and reads what to do next
from another. The link is `src/loop.ts`; the operator command is `npm run loop`.
This document says what this project writes, when, and what it reads back. It
does not describe the other two projects.

## The two tables

| Table | Direction | Columns this project uses |
| --- | --- | --- |
| `public.project_events` | write | `project`, `kind`, `severity`, `subject`, `detail` |
| `public.project_instructions` | read | every column; the open rows for `block_recovery` |

`id` is a bigserial and `ts` defaults to the database clock. This client sends
neither: a row that carries its own timestamp is a claim about the clock, not a
record of it. The only project value written is `block_recovery`.

## What it writes, and when

| `kind` | Severity | When | `detail` |
| --- | --- | --- | --- |
| `heartbeat` | `info` | Once, at start | contract address, chain id, operator address, version |
| `fill` | `info` | One per confirmed liquidation | tx hash, path, amount in, amount out, gas used, profit |
| `revert` | `warn` | One per reverted transaction | tx hash, revert reason, which of the two reverts it counts toward |
| `stopped` | `fatal` | The keeper stops, or fails to start | the reason, and the error when there is one |
| `self_repair` | `warn` | One per repair action that `npm run repair -- --execute` performs | the rule code, the target, whether the action ran, and its evidence |

A reverted route is paused for 2 s by the first revert and retired by the second.
The `revert` row names which of the two it is, so the shared log can tell a pause
from a route that is gone.

There is no `gas_top_up` writer yet: this keeper has no top-up path. The kind
belongs to the table's vocabulary and the test rows use it, but nothing in the
keeper produces one. Gas burned is recorded on each `fill` and `revert` row.

## What it reads back

The read is a plain GET on `public.project_instructions` filtered to
`project=eq.block_recovery`, then a client-side filter for the open rows
(`isOpenInstruction`): a row whose `status` or `state` says open, pending or
active is open, a boolean `open`/`closed` decides it when there is one, and a row
with neither is open — an instruction nobody closed is open. The command prints
them:

```bash
npm run loop
```

Nothing acts on an instruction. A row is read and printed; changing behaviour
from the shared log is a separate decision with its own gate.

## The key, and what happens when it is absent

The URL is `SUPABASE_URL`, then `NEXT_PUBLIC_SUPABASE_URL`. The key is
`SUPABASE_SECRET_KEY`, then `SUPABASE_SERVICE_ROLE_KEY`, then `SUPABASE_KEY`.
The first name that is set wins.

The client never prints the key. An error string is scrubbed, so a proxy that
echoes the `Authorization` header cannot put the key into a log.

When the URL or the key is missing, `emit` and `read_instructions` return a named
failure (`no-url`, `no-key`, `bad-url`) and write nothing. They never throw into
the keeper: a database outage costs an event, not a liquidation. `npm run loop`
prints `NOT CONNECTED` with the reason and exits non-zero.

## Proving the writer

With the URL and key in the environment:

```bash
npm run loop -- --write
```

It writes one real heartbeat and one test row for each kind, then reads the
instructions back and prints them. Without the key it prints the reason and
writes nothing: no fake row is inserted to make a demo look green.

## The hub

The second path joins the keeper to the Chronos hub's project loop as project
`keeper`. It does not replace the table writer above and does not change the
relay webhook or the alerts: every event the keeper hands the webhook is also
queued for the hub (`withHub` in `src/hub-loop.ts`), and the webhook's own
answer is returned unchanged.

There is no shared key. The keeper signs each call with its own Ed25519 device
key, over the string `<ts>.<raw body>`, and sends `x-device-pub`, `x-chronos-ts`
and `x-chronos-sig` with no `apikey` header. The hub checks that signature, that
the ts is within 60 seconds, and that the owner approved the device; it files
every row under the device's project, whatever the row says.

| Keeper event | Hub kind | Severity |
| --- | --- | --- |
| `liquidation_found` | `liquidation_found` | `info` |
| `liquidation_sent` | `liquidation_sent` | `info` |
| `send_refused` | `send_refused` | `warn` |
| `revert` | `revert` | `warn` |
| `optimal_range` | `finding` | `info` |
| `gas_problem`, `balance_problem`, `health_read_failed`, `health_warning` | `alert`, with `keeperKind` in the payload | `warn` |
| `keeper_down` | `keeper_down` | `error` |
| `keeper_restart` | `status` | `info` |
| one pass, at most once per `HUB_HEARTBEAT_MS` | `heartbeat` | `info` |

The mode is `shadow` for a dry run and `live` only for a keeper started with
signing on. The heartbeat rides the pass that writes the self-repair heartbeat,
so it says the loop is alive, not just the process; the hub expects one every
300 seconds and the interval is capped at 240.

Before the first row goes out the keeper reads its instructions once, the one
call that writes nothing, and checks that the hub names its project `keeper`. A
device that is approved but still filed under another project sends nothing and
says so, so a keeper heartbeat can never be filed as another program's.

Rows wait in a bounded queue (500, the oldest dropped first and counted) and go
out in batches of up to 100 with a 3-second timeout. A hub that does not take
loop events yet (`400 unknown table`, or `404`) is said once in the log, and the
loop pauses for 60 minutes. A device that is not approved yet is told how the
owner approves it, and its rows are kept. Nothing on this path throws into the
keeper or holds a pass.

### Instructions

Once a minute the keeper reads its open instructions and closes each one. It
acts on two, each through the path that already existed for it:

| Action | What the keeper does | Closed |
| --- | --- | --- |
| `halt` | writes the STOP kill switch; the keeper stops before its next pass, and only the operator removes the file | `done` |
| `tune` with `{knob, value}` | checks the knob against the `TUNABLES` allowlist and its bound, as `npm run ops:apply` does, and writes the tuning file; it loads at the next restart | `done`, or `refused` with the reason |
| anything else (`restart`, `investigate`, …) | nothing | `refused`, with the reason and the two allowed actions |

A money parameter has no name in the allowlist, so no instruction can reach
one, and no instruction can sign, send or fund a transaction.
`HUB_INSTRUCTIONS=off` stops the read; events still go out.

### Switching it on

1. `HUB_INGEST_URL` and `HUB_DEVICE_KEY_FILE` in `.env` (see `.env.example`).
2. `npm run hub:enroll` makes the key once and prints the device id, its pairing
   code and the owner's line.
3. The owner runs, once, `select public.loop_device_assign('<code>', 'keeper', true);`
4. `npm run hub:check` writes one signed `mock` status row and reads the
   instructions; it prints `LIVE` only when the hub filed the row under `keeper`.
5. Restart the keeper. Its start line says `hub: on`.
