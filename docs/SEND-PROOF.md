# The send proof record — executors that can prove value

[← docs map](INDEX.md)

Every send must write one proof record to the shared ledger
`state/send-proofs.jsonl`. This page defines that record and the read-only
writer and validator built in m277. Nothing here signs or sends, and the writer
is **not wired into any signing code**. Wiring needs Chenzo's yes.

- Module: `src/send-proof.ts`
- Rule tests: `tests/send-proof.test.ts` (8 tests)
- Ledger path: `state/send-proofs.jsonl` (append-only JSON Lines)

## 1. The record

| Field | Rule |
| --- | --- |
| `version` | Must be the schema version (`1`) |
| `id` | Non-empty unique record id |
| `chain` | Non-empty chain name |
| `route` | Non-empty route description |
| `outcome` | `sent`, `reverted` or `refused` |
| `txHash` | Required for `sent` and `reverted` (32-byte hex); must be `null` for `refused` |
| `gasPaid` | Money read: measured value, USD, source; or a named failure |
| `flashFeePaid` | Money read: measured value, USD, source; or a named failure |
| `swapFeesPaid` | Money read: measured value, USD, source; or a named failure |
| `balances` | One or more token entries, each with `before` and `after` chain balance reads |
| `netUsd` | Net in USD; must be below zero for `refused` and `reverted` |
| `reason` | Required for `refused` and `reverted`: the real reason |
| `readAtUtc`, `readAtLosAngeles` | Record read time, UTC and America/Los_Angeles |

A **measured** money read has `ok: true`, a non-empty value, a finite USD
number and a source. Its USD value may be a measured zero only when `ok` is
true and the source names why it is zero. A **failed** read has `ok: false` and
a non-empty reason, and carries no value, no USD and no number.

A **chain balance read** has `ok: true`, the block or slot number as a string,
the amount as a string and a source; or `ok: false`, the block or slot, and a
non-empty reason. Each token entry must have both `before` and `after`, and
both must name a block or slot.

## 2. Rules the validator enforces

A send record is refused when:

1. any required field is missing or empty;
2. a balance entry lacks `before` or `after`, has no block or slot, has no
   token, or `balances` is empty;
3. a field holds `ok: true` without its value, USD or source, or a chain read
   without its amount and source, or a failure without a reason;
4. any numeric field (`amount`, `value`, `usd`) holds zero where the read
   failed (`ok: false`) — a failed read never becomes a zero or a guess;
5. `outcome` is `refused` or `reverted` (a refused or reverted send) and
   `reason` is missing, or `netUsd` is not below zero;
6. `outcome` is `refused` and `txHash` is not `null`, or `outcome` is `sent`
   or `reverted` and `txHash` is not a transaction hash;
7. a JSON line in the ledger is not valid JSON or fails the rules above.

## 3. Writer, reader and verifier

- `validateSendProof(raw)` returns `{ ok: true, record }` or
  `{ ok: false, errors }` and never repairs a record.
- `writeSendProof(record, path?)` validates before writing, then appends one
  JSON line to the ledger (default `state/send-proofs.jsonl`). An invalid record
  throws and writes nothing; the ledger file is not created.
- `readSendProofs(path?)` reads every line and throws on a corrupt or invalid
  line with its line number. A missing ledger file is an empty list.
- `verifySendProofLedger(path?)` returns `{ ok, records, errors }` over the
  whole file without throwing, so a caller can report every bad line.

## 4. Send paths must be able to write the proof

`SEND_PATHS` registers each send path with a `writeProof` function. In this
task it lists `liquidation-send` and `arbitrage-replay-send`. Both point at
`writeSendProof` here; neither is called from signing code in this task.

`checkSendPathsWriteProof(paths)` returns one error for every send path that
cannot write the proof. `defineSendPath` throws when `writeProof` is missing.
A test breaks a path by removing `writeProof` and proves the check fails.

## 5. Rule tests and red then green proof

`tests/send-proof.test.ts` covers each rule offline. Each rule was broken one
at a time, the focused test run to see exit 1, the source restored and the test
run again to see exit 0.

All 8 tests were green at 2026-12-22 04:22 PST after the restores, and each
broken copy was compared with `cmp` before the green run.

| Rule | Test | Proof (red -> green) |
| --- | --- | --- |
| A complete sent record writes and the ledger verifies (writer changed netUsd to 0) | `writes a complete sent proof` | exit 1 -> exit 0 |
| A record without before and after balance reads fails (both reads skipped) | `fails a send record with no before or after balance read` | exit 1 -> exit 0 |
| A zero where a read failed fails; a named failure passes (zero check skipped) | `fails a record that writes zero where a read failed` | exit 1 -> exit 0 |
| Refused and reverted sends need the real reason and net below zero (check skipped) | `refused and reverted sends carry the real reason` | exit 1 -> exit 0 |
| The writer refuses an invalid record and writes nothing (validation skipped) | `writeSendProof refuses an invalid record` | exit 1 -> exit 0 |
| A send path that cannot write the proof fails the check (writer check skipped) | `a send path that cannot write the proof` | exit 1 -> exit 0 |
| Corrupt and invalid ledger lines are reported loudly (JSON error line dropped) | `readSendProofs and verifySendProofLedger report` | exit 1 -> exit 0 |
| Docs and changelog name the record rules (index link broken) | `send proof docs and changelog name the record rules` | exit 1 -> exit 0 |

## 6. Not done in this task

- The writer is not wired into any signing or sending code. That wiring needs
  Chenzo's yes.
- The reader that fills `balances.before` and `balances.after` from chain at
  the blocks before and after a send belongs to that wiring task.
- The send proof ledger is separate from `src/ledger.ts`; no existing ledger
  table was changed.
