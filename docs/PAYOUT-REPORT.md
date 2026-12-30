# Payout report and owner-wallet proof

[Back to docs map](INDEX.md)

Read time: 2026-12-26 23:52 PST. Updated 2026-12-30 12:03 AM PST. Added by task
m377. The keeper confirm path now appends one row per flash receipt. No money
moved and no live receipt exists.

## What it does

`src/payout-report.ts` builds one payout ledger row from a decoded `Liquidated`
event, the owner wallet balance before the send and the owner wallet balance
after the receipt, then prints a report. The proof rule is strict: profit counts
only when both balance reads succeeded and `verifyPayout` in `src/payout.ts`
passes every check (event present, debt covered, not over requested, flash fee
within the cap, profit at or above the floor, owner increase covers the event
profit, and the payee matches the configured expected owner when one is known).

- A failed balance read is `FAILED: <reason>` in the row, `proof` is `FAILED`, `provenProfit` is `null` and never zero.
- A receipt with no `Liquidated` event is `FAILED` with no asset, no fee and no profit.
- An `ownerWallet` different from `expectedOwner` fails `ownerIsExpected` and is `FAILED`.
- `src/keeper.ts` `confirm` builds and appends the row to `state/payout-ledger.jsonl` after the receipt. A failed write logs an error, writes a `payout_row_failed` audit line and alerts.
- A malformed tx hash or owner wallet address is refused with a thrown error before any row is built.
- The ledger is append-only JSONL at `state/payout-ledger.jsonl`. A bad line throws with its line number and reason.

## Row fields

| Field | Meaning |
| --- | --- |
| `version` | Row schema version, 1 |
| `id` | Row id |
| `txHash` | 32-byte transaction hash |
| `ownerWallet` | Owner wallet address that received the profit |
| `asset` | Debt asset address from the event, or `FAILED: no Liquidated event` |
| `fee` | Flash fee in asset base units from the event, or FAILED text |
| `balanceBefore` | Owner balance before the send in asset base units, or FAILED text |
| `balanceAfter` | Owner balance after the receipt in asset base units, or FAILED text |
| `proof` | `PROVEN` or `FAILED` |
| `provenProfit` | Profit base units that the balance reads proved arrived; `null` on FAILED |
| `reason` | Failure reason on FAILED rows only |
| `readAtLosAngeles` | California read time |

## Commands

- `npm run payout:report` prints the report from `state/payout-ledger.jsonl`. Read-only, writes nothing.
- `npm run payout:report -- --json` prints the same rows as JSON.
- `npm run payout:report -- --ledger <path>` reads another ledger file.
- A missing ledger prints zero rows and never a proven profit. A bad line exits 1 with the reason.

## Tests and proof

`tests/payout-report.test.ts` covers: PROVEN row from a decoded event and balance
reads; unpaid owner balance is FAILED; owner mismatch is FAILED; failed before or
after read is FAILED and never zero; missing event is FAILED; malformed tx hash
or wallet refused; row
validation refuses a counted FAILED row; ledger append, read, report formatting
and bad-line refusal. Red then green proof is in
[docs/TEST-RED-PROOFS.md](TEST-RED-PROOFS.md) and
[docs/INTEGRATIONS.md](INTEGRATIONS.md).

## What still needs Chenzo

A real live send, a receipt with a `Liquidated` event and two owner wallet
balance reads. Until then `payout:report` prints `rows 0 (no payout proven yet)`.
