# m226 fee ledger write proof (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m226). Read-only on live money: no sends, no
money, no real keys, and no write or read to the live Supabase project. The
tests run the real writer against a throwaway in-memory PGlite store with a
fake HTTP client and a blocked global `fetch`.

All California times are America/Los_Angeles (PST, UTC-8 on this date). File
quotes and hashes were read at 2026-12-20 06:52-06:53 PST (14:52-14:53 UTC).

## 1. Finding: the writer and its columns

There was a writer for confirmed successful trades, but **no writer existed for
a below-floor or failed attempt**. That was missing. The existing path accepted
only `success` trades and had no floor test, no failure reason and no profitable
marker:

```text
src/fee-ledger.ts
   51  export async function writeSendFeeLedger(
   56    const rows = buildPublicFeeLedgerRowsForTrade(send, trade, options.chain);
   69      result = await writePublicFeeLedger(
   70        cfg,
   71        rows,

src/roll.ts
  336  export function buildFeeLedgerRow(send: RollSend, data: RollData): FeeLedgerRow | undefined {
  338    if (resolved.status !== 'success') return undefined;
  439  export function buildPublicFeeLedgerRowsForTrade(
  396  export function buildPublicFeeLedgerRows(data: RollData, chain = 'base'): PublicFeeLedgerRow[] {
  399      const fee = buildFeeLedgerRow(send, data);
  400      if (fee === undefined) continue;

src/supabase.ts
  202  const FEE_LEDGER_TABLE = 'fee_ledger';
  213  export async function writePublicFeeLedger(
  219    const result = await postRows({ ...cfg, profile: 'public' }, FEE_LEDGER_TABLE, rows, options);
  166          response = await doFetch(`${cfg.url}/rest/v1/${table}`, {
```

The existing trade writer filled these columns from `src/roll.ts:401-427`
(`detail` at lines 401-408, row object at lines 414-427):

| Column | Value filled by the existing trade writer |
| --- | --- |
| `project` | literal `block_recovery` |
| `chain` | configured chain name, default `base` |
| `kind` | `gas` or `flash_loan_fee` |
| `tx_hash` | `fee.tx_hash`, the send hash |
| `trade_hash` | same send hash |
| `native_amount` | gas or flash fee in 8-decimal USD text |
| `native_symbol` | literal `USD` |
| `usd_at_time` | same 8-decimal USD text |
| `price_source` | literal `audit_trade_record` |
| `deductible` | literal `true` |
| `detail` | `route`, `size_usd`, `gas_usd`, `flash_fee_usd`, `net_usd`, `usd_unit` (`1e-8 USD`) |
| `ts` | send timestamp |

### Added writer

m226 added the smallest attempt writer in the same pattern:

```text
src/fee-ledger.ts
   94  export async function writeAttemptFeeLedger(
   98    const row = buildPublicAttemptFeeLedgerRow(attempt, options.chain);
   99    if (row === undefined) {
  104        error: `fee ledger row not built for attempt ${attempt.id}: the attempt is below the profit floor and needs a reason`,
  111      result = await writePublicFeeLedger(
  112        cfg,
  113        [row],

src/roll.ts
  507  export function buildPublicAttemptFeeLedgerRow(
  513    const floorUsd = input.gasUsd + l1FeeUsd + marginUsd;
  514    const profitable = input.netUsd >= floorUsd;
  516    if (!profitable && reason === '') return undefined;
  519      project: 'block_recovery',
  521      kind: 'other',
  522      tx_hash: input.id,
  523      trade_hash: input.id,
  527      price_source: 'attempt_record',
  530        outcome: profitable ? 'SUCCESS' : 'FAILED',
  531        profitable,
  532        reason: profitable ? (reason === '' ? 'cleared the profit floor' : reason) : reason,
  533        route: input.route,
  534        size_usd: input.sizeUsd.toString(),
  535        gas_usd: input.gasUsd.toString(),
  536        l1_fee_usd: l1FeeUsd.toString(),
  537        flash_fee_usd: input.flashFeeUsd.toString(),
  538        net_usd: input.netUsd.toString(),
  539        floor_usd: floorUsd.toString(),
  540        usd_unit: '1e-8 USD',
  542      ts: input.ts,

src/supabase.ts
  205  export type FeeLedgerWriteRow = PublicFeeLedgerRow | AttemptFeeLedgerRow;
  213  export async function writePublicFeeLedger(
  215    rows: readonly FeeLedgerWriteRow[],
```

The floor is the repo rule `net >= gas + L1 + minProfitOverGasUsd` with the
default 0.01 USD from `src/profit-floor.ts:17` (`DEFAULT_MIN_PROFIT_OVER_GAS_USD`).
An attempt row fills the same columns with `kind: 'other'`, `price_source:
'attempt_record'`, `native_amount` equal to the net USD text, and `detail`
fields `outcome`, `profitable`, `reason`, `route`, `size_usd`, `gas_usd`,
`l1_fee_usd`, `flash_fee_usd`, `net_usd`, `floor_usd`, `usd_unit`. A below-floor
attempt with no reason is refused before any insert. `docs/SCHEMAS.md` records
the new row shape.

## 2. Tests against a throwaway local store

Both tests are in `tests/fee-ledger.test.ts` and call the real
`writeAttemptFeeLedger`, which calls the real `writePublicFeeLedger` and
`postRows`. The HTTP transport is a fake that inserts into an in-memory PGlite
database with the committed `db/public-notify-push.sql` and
`db/public-fee-ledger.sql` applied.

- Below-floor test, `tests/fee-ledger.test.ts:628`: attempt size $100, gas
  $2.00, L1 $0.50, flash fee $0.20, net $1.50, floor $2.51, route
  `<user>:0xdebt:0xcoll`, reason `net $1.50 is below the profit floor $2.51
  (gas $2.00 + L1 $0.50 + minProfitOverGasUsd $0.01)`, and UTC time. It asserts
  one row with `outcome: FAILED`, `profitable: false`, the reason, route, size,
  net, floor and time. It also asserts a below-floor attempt with no reason
  returns `ok: false` and inserts no row.
- Profitable test, `tests/fee-ledger.test.ts:701`: same costs with net $5.00
  clears the $2.51 floor. It asserts one row with `outcome: SUCCESS`,
  `profitable: true`, `reason: cleared the profit floor`, route, size, net,
  floor and time.

### Red proof: skip the insert

The writer was temporarily changed in place to return before
`writePublicFeeLedger`:

```text
  if (row.tx_hash !== '') return { ok: true, rows: 1, inserted: 1 };
```

The test run failed with exit 1 and its own messages:

```text
✔ the committed public.notify_push SQL matches the live function and fails loudly without net.http_post (1927.1989ms)
✔ the committed public.fee_ledger DDL matches the live catalog and fails loudly when public.notify_push is missing (1153.949083ms)
✔ the fee-ledger write path inserts one row per fee and fires the committed trigger and notify_push (1198.788963ms)
✔ the keeper send path writes the fee ledger automatically after a confirmed trade and reports a failed write (1088.449931ms)
✖ a below-floor attempt writes one public.fee_ledger row with its reason, route, size, net and time (1181.458681ms)
✖ an attempt that clears the profit floor writes one row marked profitable (1106.661784ms)
ℹ tests 6
ℹ suites 0
ℹ pass 4
ℹ fail 2
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 8143.095255

✖ failing tests:

test at tests/fee-ledger.test.ts:73:5614
✖ a below-floor attempt writes one public.fee_ledger row with its reason, route, size, net and time (1181.458681ms)
  AssertionError [ERR_ASSERTION]: the writer must post once to the local fake table only
  + actual - expected

  + []
  - [
  -   'https://example.supabase.co/rest/v1/fee_ledger'
  - ]

test at tests/fee-ledger.test.ts:73:8368
✖ an attempt that clears the profit floor writes one row marked profitable (1106.661784ms)
  AssertionError [ERR_ASSERTION]: a clearing attempt must leave exactly one fee_ledger row

  0 !== 1
```

### Green proof: writer restored

The original writer was restored from the backup and the same test file passed
with exit 0:

```text
✔ the committed public.notify_push SQL matches the live function and fails loudly without net.http_post (1977.13593ms)
✔ the committed public.fee_ledger DDL matches the live catalog and fails loudly when public.notify_push is missing (1106.954673ms)
✔ the fee-ledger write path inserts one row per fee and fires the committed trigger and notify_push (1088.335559ms)
✔ the keeper send path writes the fee ledger automatically after a confirmed trade and reports a failed write (1130.448415ms)
✔ a below-floor attempt writes one public.fee_ledger row with its reason, route, size, net and time (1098.128873ms)
✔ an attempt that clears the profit floor writes one row marked profitable (1100.813146ms)
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 8003.01793
```

## 3. Guard proving the test never touches the live project

- The fake client refuses any URL except the fake example host:
  `tests/fee-ledger.test.ts:181` sets
  `ATTEMPT_FAKE_URL = 'https://example.supabase.co/rest/v1/fee_ledger'` and
  `tests/fee-ledger.test.ts:203-210` throws
  `local fake client refused <url>: this test writes only to PGlite and never to the live Supabase project`
  when the URL differs.
- The store helper `withAttemptStore` at `tests/fee-ledger.test.ts:239-260`
  injects `{ url: 'https://example.supabase.co', key: 'test-key', profile:
  'keeper' }` at line 246 (fake key, not a real key). It replaces
  `globalThis.fetch` at lines 250-253 with a function that records the URL and
  throws `this test never touches the network or the live Supabase project`,
  and line 256 asserts the list of global fetch calls is empty.
- The real sender only uses the injected client:
  `src/supabase.ts:149` has `const doFetch = options.fetchImpl ?? defaultFetch;`
  and `src/supabase.ts:166` posts to `${cfg.url}/rest/v1/${table}`. With the
  injected fake client, `defaultFetch` and the live project URL are never used.
- No `.env` or Supabase key is read: the tests pass `config: () => cfg` and
  `fetchImpl: attemptLedgerFetch(db, posted)` at `tests/fee-ledger.test.ts:691`
  and `tests/fee-ledger.test.ts:719`.

## 4. Checks, files and limits

- `npm run typecheck`: exit 0 (2026-12-20 06:50 PST).
- `node --import tsx --test tests/fee-ledger.test.ts`: exit 0, 6 tests passed
  (green run above).
- `npm run check:strict` (the repo no-silent-error check): exit 0 at 06:52 PST:
  `strict OK: 214 files (src + scripts, .ts and .mjs) + 157 test files, 0 silent
  catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0
  suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 205
  reviewed degradations, fatal handlers installed`.
- File changes: `src/roll.ts`, `src/fee-ledger.ts`, `src/supabase.ts`,
  `tests/fee-ledger.test.ts`, `docs/SCHEMAS.md`, this file and its
  `docs/INDEX.md` row.
- SHA-256 at 06:53 PST: `src/roll.ts`
  `e745d2f6f3ea23b60248d3ddc605a4d51fcee5f214fd6987211933ca4dbb8b13`;
  `src/fee-ledger.ts`
  `0c084f2aa78e89f8fcd38e00f06f6c552aed69e982fdb65495f2cb2ea8b9be32`;
  `src/supabase.ts`
  `043e6e5493a51de5a6209fbbc4521787aa7edcabfad8c530c6a549f40a668115`;
  `tests/fee-ledger.test.ts`
  `3514c89ab4c2f3268a257626e513311cd2a3b698ff632cd11828f351610cc158`;
  `docs/SCHEMAS.md`
  `e8d3445de11f68cbccf0efd19bbc4d07fc6b6499e1adbf9d25562cc3535e4b4c`.
- Limit: the new writer is tested and ready, but no keeper send or refusal path
  calls `writeAttemptFeeLedger` yet. The keeper still calls only
  `writeSendFeeLedger` at `src/keeper.ts:796` for confirmed trades. Wiring the
  below-floor refusal and failed-attempt paths to this writer is a separate
  change.
- No live Supabase read or write was made. The only Supabase URL in the tests
  is the fake `https://example.supabase.co`; the fake key is `test-key`.
