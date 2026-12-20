# m232 queue floor text fix (2026-12-20)

[← docs map](../INDEX.md)

Read and corrected only `public.queue_rows` in Supabase project
`cgahfflzotplqsanetbb`. No money, no keys, no sends, no schema change. All
California times are America/Los_Angeles (PST, UTC-8 on this date).

## 1. Live read before the write

All columns were read with `select *` at 2026-12-20 09:01:52 PST
(2026-12-20 17:01:52 UTC). Returned columns: `area`, `evidence`, `id`,
`next_action`, `owner_cell`, `read_time_utc`, `revision`, `row_hash`,
`seconds`, `started_at`, `state`, `title`, `updated_at`, `updated_by`.

A fresh read before the write at 2026-12-20 09:07:17 PST
(2026-12-20 17:07:17 UTC) returned the same states and pass text.

### `q01-keeper-repoint`

- State: `next` (expected open state)
- Title: Keeper readiness PASS 40/40 and live ready
- Revision: 5
- Row hash: `2fcbe5ad597820072e629f7d50178bcd4358ff9cc20105c557a9b690ead857ea`
- Before `next_action`:

```text
[B01] Finish phone signer/docs fix (m78); fund operator with 118118330014900160 wei; set OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; restart keeper; prove PASS 40/40 and live UP; do not send money or messages as Chenzo | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
```

### `q01e-1`

- State: `queued` (expected open state)
- Title: Keeper: restart on phone with new env
- Revision: 4
- Row hash: `d87c7d5e1e9ef3e6902d3e4c2f54424958996ee0a6daf3f8eff7a385e5b9c242`
- Before `next_action`:

```text
[B01] Pull main, install shim, restart keeper | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
```

The `evidence` column, `area`, `owner_cell`, `revision`, `row_hash`,
`updated_at`, `updated_by` and the other columns were read in full and were not
changed by this task.

## 2. The real floor in the code

`src/profit-floor.ts` does not hold the 0.005 ETH floor. Its line 17 is the
USD net margin over gas:

```text
src/profit-floor.ts:17
export const DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0.01;
```

The 0.005 ETH gas and signer floor is one shared value in
`src/finish-plan.mjs`:

```text
src/finish-plan.mjs:20
export const MIN_SIGNER_ETH_DEFAULT = '0.005';
src/finish-plan.mjs:21
export const FINISH_TARGET_ETH = MIN_SIGNER_ETH_DEFAULT;
src/finish-plan.mjs:22
export const FINISH_TARGET_WEI = 5_000_000_000_000_000n;
```

Value: **0.005 ETH = 5,000,000,000,000,000 wei**. `src/config.ts:733` uses
`MIN_SIGNER_ETH_DEFAULT` as the `MIN_SIGNER_ETH` default:

```text
src/config.ts:733
minSignerEthWei: parseEther(str('MIN_SIGNER_ETH', MIN_SIGNER_ETH_DEFAULT)),
```

`src/phone-command.ts:136-142` reads the same default with `signerFloorWei`.
The check imports `FINISH_TARGET_WEI` from `src/finish-plan.mjs`; it does not
copy the number.

## 3. Read-only check and red then green proof

New script: `scripts/queue-floor-check.mjs`. New npm script:
`npm run check:queue-floor`.

The script sends only one PostgREST GET to
`public.queue_rows?select=id,state,next_action&order=id.asc`. It extracts the
pass text after `Pass:` and compares every ETH amount near a gas, funding,
signer or floor word with `FINISH_TARGET_WEI`. It prints FAILED and exits 1 on
a missing key, a refused read, invalid JSON, a non-array response, an empty
result or a mismatch. It never writes, sends or prints a key value.

No Supabase key is present in this workspace, so the npm check could not make
an authenticated read of the live project here. The live reads, writes and
read-back used the connected Supabase tool. The npm check proof used a
read-only local mirror of the exact live rows plus the real live endpoint for
the refused-read case.

### Red proof before the live write

Live `select id, state, next_action` found three rows whose pass text says
`operator funded to ... ETH`: `q01-keeper-repoint`, `q01e-1` and `q31`.
Against a local mirror of those three live rows at 2026-12-20 09:07:04 PST:

```text
queue floor check: read-only GET public.queue_rows; no writes, no sends, no keys printed. Code floor FINISH_TARGET_WEI = 5000000000000000n (0.005 ETH), source src/finish-plan.mjs:22.
PASS  read              : 3 row(s) from public.queue_rows at http://127.0.0.1:47654; 3 row(s) with a pass floor, 3 floor amount(s) checked; read 2026-12-20 17:07:04 UTC
FAIL  row q01-keeper-repoint (next): pass text names 0.125 ETH, expected 0.005 ETH (5000000000000000 wei); floor does not match the code; pass text: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
FAIL  row q01e-1 (queued): pass text names 0.125 ETH, expected 0.005 ETH (5000000000000000 wei); floor does not match the code; pass text: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
FAIL  row q31 (queued): pass text names 0.125 ETH, expected 0.005 ETH (5000000000000000 wei); floor does not match the code; pass text: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
SUMMARY: PASS 0 FAIL 3 of 3 row(s); a queue pass text does not match the code floor
```

Exit code: **1**.

The live project read with a fake key was also refused and failed loudly:

```text
FAILED: queue_rows read refused: http 401: {"message":"Invalid API key","hint":"Double check your Supabase `anon` or `service_role` API key."}
```

Exit code: **1**.

An empty local mirror returned:

```text
FAILED: queue_rows returned 0 rows; refusing to pass on an empty result
```

Exit code: **1**.

### Green proof on the corrected rows

Against a local mirror with the two corrected rows at 2026-12-20 09:08:05 PST:

```text
PASS  read              : 2 row(s) from public.queue_rows at http://127.0.0.1:47655; 2 row(s) with a pass floor, 2 floor amount(s) checked; read 2026-12-20 17:08:05 UTC
SUMMARY: PASS 1 FAIL 0 of 2 row(s); all pass floors match the code
```

Exit code: **0**.

Against a local mirror with the two corrected rows plus `q31` still at
`0.125 ETH` at 2026-12-20 09:08:07 PST, the all-row check stayed red:

```text
FAIL  row q31 (queued): pass text names 0.125 ETH, expected 0.005 ETH (5000000000000000 wei); floor does not match the code; pass text: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
SUMMARY: PASS 0 FAIL 1 of 3 row(s); a queue pass text does not match the code floor
```

Exit code: **1**.

## 4. Write payload and live read-back

Only `next_action` and `state` were sent for each row. Both states were the
expected open states, so the write went ahead. Each update returned status 200
and one row.

### `q01-keeper-repoint`

Payload:

```json
{"next_action":"[B01] Finish phone signer/docs fix (m78); fund operator with 118118330014900160 wei; set OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; restart keeper; prove PASS 40/40 and live UP; do not send money or messages as Chenzo | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP","state":"next"}
```

After `next_action`:

```text
[B01] Finish phone signer/docs fix (m78); fund operator with 118118330014900160 wei; set OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; restart keeper; prove PASS 40/40 and live UP; do not send money or messages as Chenzo | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP
```

### `q01e-1`

Payload:

```json
{"next_action":"[B01] Pull main, install shim, restart keeper | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP","state":"queued"}
```

After `next_action`:

```text
[B01] Pull main, install shim, restart keeper | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.005 ETH; readiness 40/40 PASS; live UP
```

### Read-back from the live project

Fresh read-only `select *` at 2026-12-20 09:07:37 PST
(2026-12-20 17:07:37 UTC) returned:

- `q01-keeper-repoint`: state `next`, revision 5, row hash
  `2fcbe5ad597820072e629f7d50178bcd4358ff9cc20105c557a9b690ead857ea`,
  `next_action` equal to the after text above.
- `q01e-1`: state `queued`, revision 4, row hash
  `d87c7d5e1e9ef3e6902d3e4c2f54424958996ee0a6daf3f8eff7a385e5b9c242`,
  `next_action` equal to the after text above.

The read-back matched the write payload for both rows. `evidence` and all other
columns were unchanged.

## 5. Remaining mismatch outside the write limit

The live read found a third row with the same stale pass phrase:

```text
q31 (queued)
[B01] One packed line to blank or update old 0xB2B3 key lines | Pass: phone signer equals 0x7e0E; zero old 0xB2B3 key lines; operator funded to 0.125 ETH; readiness 40/40 PASS; live UP
```

m232 allowed writing only `q01-keeper-repoint` and `q01e-1`, so `q31` was not
changed. The all-row check therefore stays red on `q31`. A later write allowed
to change `q31` must replace `operator funded to 0.125 ETH` with
`operator funded to 0.005 ETH` and keep state `queued`.

## 6. Checks

- `npm run check:queue-floor` on the live project from this workspace with no
  Supabase key: exit 1, missing key named.
- `npm run check:queue-floor` with a fake key against the live project: exit 1,
  HTTP 401 refused read.
- `npm run check:queue-floor` against the corrected-pair mirror: exit 0.
- `npm run check:queue-floor` against the post-write three-row mirror: exit 1,
  mismatch only on `q31`.
- `npm run check:docs`: exit 0.
- `npm run check:index`: exit 0.
- `npm run typecheck`: exit 0.
- `npm run check:commands`: exit 0.
- `npm run check:criticality`: exit 0.
