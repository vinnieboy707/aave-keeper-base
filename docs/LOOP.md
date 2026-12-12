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
