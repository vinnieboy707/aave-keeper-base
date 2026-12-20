# m235 queue floor completion (2026-12-20)

[← docs map](../INDEX.md)

This task finishes m232. It read and corrected only `public.queue_rows` in
Supabase project `cgahfflzotplqsanetbb`. No money, no keys, no sends and no
schema change were made. All California times are America/Los_Angeles (PST,
UTC-8 on this date).

## 1. Live read of q31 before the write

Full row read with `select *` at 2026-12-20 09:31:11 PST
(2026-12-20 17:31:11 UTC):

- `id`: `q31`
- `state`: `queued`
- `revision`: 3
- `row_hash`: `016509c4fafa53b227501c26e46c0f37da737f9111aab79c2eea06d76b8247d1`
- `title`: `Fix: phone env stale old operator key in ~/aave-keeper-base/.env, ~/akb-main/.env, ~/akk/.env`
- `area`: `ops`
- `owner_cell`: `block recovery chat 124e55c4 + Chenzo`
- `updated_at`: `2026-12-18 09:56:40.406789+00`
- `updated_by`: `buffy`
- `read_time_utc`: `2026-12-18T09:56:06Z`
- `seconds`: null
- `started_at`: null
- `evidence`:

```text
three env files still hold old key | Batch B01 baseline: source=public.queue_rows, value=state queued, read_utc=2026-12-18T02:41:54Z | Blocker refreshed 2026-12-18: three phone env files still hold old operator key lines per the known gaps; the phone files ~/aave-keeper-base/.env, ~/akb-main/.env and ~/akk/.env are not reachable from this VM and the old key must not be printed or handled here; the fix needs Chenzo or block recovery chat 124e55c4 on the phone; value=old key lines remain in 3 phone env files per known gaps, phone signer and readiness not readable from this VM; source=AGENTS.md known gaps + public.queue_rows + onboarding artifact 01a27f98-fa24-7779-b348-248bf426f6c2 rev 3; read_utc=2026-12-18T09:56:06Z; read_pt=2026-12-18 01:56:06 PST
```

- `next_action` before:

```text
[B01] One packed line to blank or update old 0xB2B3 key lines | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
```

The state is `queued`, the open state expected for this row.

## 2. Write and live read-back

Only `next_action` and `state` were sent. State stayed `queued`. The payload
was:

```json
{"next_action":"[B01] One packed line to blank or update old 0xB2B3 key lines | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP","state":"queued"}
```

The update returned HTTP status 200 and one row. After `next_action`:

```text
[B01] One packed line to blank or update old 0xB2B3 key lines | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP
```

A fresh read-only `select` at 2026-12-20 09:34:32 PST
(2026-12-20 17:34:32 UTC) returned:

```text
read_time_utc: 2026-12-20 17:34:32.179382+00
id: q31
state: queued
revision: 3
row_hash: 016509c4fafa53b227501c26e46c0f37da737f9111aab79c2eea06d76b8247d1
next_action: [B01] One packed line to blank or update old 0xB2B3 key lines | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP
```

The read-back matches the payload. All other columns were unchanged.

## 3. check:queue-floor reads the repo environment layers

`scripts/queue-floor-check.mjs` now loads the URL and key through the same
layers as the keeper: the real environment first, then
`$XDG_CONFIG_HOME/aave-keeper/secrets.env` (default
`~/.config/aave-keeper/secrets.env`), then the project `.env`, then
`.env.example`, skipping blanks, placeholders and comments. The URL names are
`SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`. The key names are
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_KEY` and
`SUPABASE_KEY`. The `11f80be` strict fix in this file was kept.

Run on this workspace:

```text
$ npm run check:queue-floor
FAILED: missing SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL and a Supabase key (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY or SUPABASE_SERVICE_KEY or SUPABASE_KEY); set them in the environment, ~/.config/aave-keeper/secrets.env, or .env to read public.queue_rows
```

Exit code: **1**.

This workspace has no Supabase URL or key in the environment, no
`~/.config/aave-keeper/secrets.env` and no project `.env`. The live read from
the npm script therefore did not run and the check is not green here. Live
reads and the read-back used the connected read-only SQL tool. The check still
fails loudly on a missing URL or key, a refused read, invalid JSON, an empty
result or a mismatching floor.

## 4. Scan of every live queue row

The scan used a read-only `select` over all 1386 rows in `public.queue_rows`.
Rows with a number before `ETH`, `gwei` or `wei`:

- `q01-keeper-repoint` (next): pass text says `operator funded to 0.005 ETH`.
  This matches the code floor. Its action text also says
  `fund operator with 118118330014900160 wei`. That is a separate funding
  amount, not the 0.125 ETH floor phrase, so it is listed here and not changed.
- `q01e-1` (queued): pass text says `operator funded to 0.005 ETH`. This
  matches the code floor.
- `q31` (queued): before m235 the pass text said `operator funded to 0.125 ETH`.
  After the write in section 2 it says `operator funded to 0.005 ETH`.
- `m101-a04-reconcile` (done): text says `gas 0.050618203 gwei is above
  MAX_GAS_GWEI 0.05`. This is a gas number from another repo's plan row, not
  the 0.125 ETH floor phrase, so it is listed here and not changed.

Other rows with floor, fund, gas or target words near numbers name a 30 bps
edge floor in the Chronos plan rows (`m101-patch-a01`, `m101-patch-a02`,
`m101-patch-a03`, `m101-patch-a05`, `m101-patch-a06`, `m101-patch-a08`,
`m101-patch-a09`) or name no gas or funding amount (`aud-4`, `m102-watch-refresh`,
`m103-replay-first-live`, `q05a-1`, `q05a-2`, `q17-keeper-watchdog`,
`q22-debt-loop`, `q24`, `q26`, `t22`). They carry no 0.125 ETH floor text.

Counts:

- Wrong `0.125 ETH` floor rows: **1 before** (`q31`), **0 after**.
- Other gas or funding numbers listed and not changed: **2** before and **2**
  after (`q01-keeper-repoint` 118118330014900160 wei and `m101-a04-reconcile`
  0.050618203 gwei).
- Total live rows read: **1386** before and **1386** after.

## 5. Strict gate

The two strict fixes from m233 (`11f80be`) in `scripts/queue-floor-check.mjs`
were kept: the caught parse error logs with `console.error`, and `main()` has
a `.catch` handler. `npm run check:strict` exited **0** on this tree.

## 6. Checks

- `npm run check:docs`: exit 0.
- `npm run check:index`: exit 0.
- `npm run typecheck`: exit 0.
- `npm run check:strict`: exit 0.
- `npm run check:queue-floor`: exit 1 in this workspace, with the one missing
  URL and key line shown in section 3. The live read did not run here because
  no Supabase URL or key is present.
