# Close-approach health webhook ladder

A phone alert to Chenzo when a watched mainnet Aave V3 account gets close to
health factor `1.00`. The feature is report-only: it holds no key, signs
nothing, sends no transaction and never asks the executor to act.

The code is `src/close-approach.ts`, wired in `src/keeper.ts` (`warnHealth`). The
tests are `tests/close-approach.test.ts`.

## Watched accounts and exact input

The ladder applies to the `97` accounts in
`data/liquidation-scout/watchlist.json` (`chain.id` `1`, Aave V3 Pool
`0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`). The keeper registers those
accounts only when the watchlist chain matches the keeper chain. On any other
chain the guard has no accounts and fires nothing.

- **Health.** The input is the raw `uint256` `healthFactor` word returned by
  `getUserAccountData` (`getUserAccountData(address)`), scaled by `1e18`. Every
  comparison is bigint arithmetic on that raw word. No float, `Number()`,
  `parseFloat()`, `Math.round()` or `toFixed()` touches health or a health
  string.
- **Debt.** `totalDebtBase` is the raw `uint256` base-currency word scaled by
  `1e8` (Aave base currency USD). The payload carries both the raw word and the
  exact 8-decimal USD string.
- **Read block and time.** The payload carries the block of the
  `getUserAccountData` read and the read time in `America/Los_Angeles`, plus the
  same instant in UTC.

## The exact threshold ladder

`CLOSE_APPROACH_THRESHOLDS` in `src/close-approach.ts` holds these `16` exact
values, highest first. The first six are the hand-picked steps; after `1.0001`
the ladder steps by `0.00001` down to `1.0000`:

`1.01`, `1.005`, `1.002`, `1.001`, `1.0005`, `1.0001`, `1.00009`, `1.00008`,
`1.00007`, `1.00006`, `1.00005`, `1.00004`, `1.00003`, `1.00002`, `1.00001`,
`1.0000`.

The bigint words at 18 decimals are built with `scaleThreshold` and kept in
`CLOSE_APPROACH_THRESHOLD_RAWS`:

| Threshold | Raw 18-decimal word |
| --- | --- |
| `1.01` | `1010000000000000000` |
| `1.005` | `1005000000000000000` |
| `1.002` | `1002000000000000000` |
| `1.001` | `1001000000000000000` |
| `1.0005` | `1000500000000000000` |
| `1.0001` | `1000100000000000000` |
| `1.00009` | `1000090000000000000` |
| `1.00008` | `1000080000000000000` |
| `1.00007` | `1000070000000000000` |
| `1.00006` | `1000060000000000000` |
| `1.00005` | `1000050000000000000` |
| `1.00004` | `1000040000000000000` |
| `1.00003` | `1000030000000000000` |
| `1.00002` | `1000020000000000000` |
| `1.00001` | `1000010000000000000` |
| `1.0000` | `1000000000000000000` |

## Crossing and reset rules

`CloseApproachGuard` keeps one fired flag for each watched account and each
threshold. A new account starts with every step armed.

- A step fires when the account's raw health is at or below the step's raw word
  while the step is armed: `healthFactorRaw <= thresholdRaw`.
- A fast drop fires **every** step it crossed, in descending threshold order,
  one event per step. No crossed step is skipped. Baselines and unregistered
  accounts fire nothing.
- Once fired, a step stays silent. It re-arms only when a later read is
  strictly above the step by the set margin `CLOSE_APPROACH_RESET_MARGIN`
  (`0.0001`, raw `100000000000000`): `healthFactorRaw > thresholdRaw + 100000000000000`.
  A bounce above the threshold that does not clear the margin does not re-arm
  it.
- A zero-debt reading (`totalDebtBase == 0`) re-arms the account's steps and
  fires nothing. A failed or missing read never reaches the guard and never
  becomes a zero reading.

An example: from `1.02`, a drop to raw `1.00003` fires `1.01`, `1.005`, `1.002`,
`1.001`, `1.0005`, `1.0001`, `1.00009`, `1.00008`, `1.00007`, `1.00006`,
`1.00005`, `1.00004` and `1.00003`, in that order.

## Payload

Each alert is one `health_warning` webhook body. The exact fields sit at the top
level of the JSON body, followed by the relay fields `event`, `text`, `key` and
`ts`:

| Field | Value |
| --- | --- |
| `event` | `health_warning` |
| `receiver` | `chenzo` (never `executor`) |
| `alertKind` | `close_approach` |
| `schema` | `close-approach/v1` |
| `account` | Watched account address, lower case |
| `chainId` | `1` |
| `pool` | Aave V3 Ethereum Pool, lower case |
| `healthFactor` | Exact health with all 18 decimals, for example `1.000100000000000000` |
| `healthFactorRaw` | The raw uint256 `healthFactor` word as a decimal string |
| `healthDecimals` | `18` |
| `debtBase` | Raw `totalDebtBase` word as a decimal string |
| `debtUsd` | Exact debt in USD with all 8 base-currency decimals |
| `debtDecimals` | `8` |
| `threshold` | The exact threshold crossed, one of the 16 values above |
| `thresholdRaw` | The threshold's raw 18-decimal word |
| `resetMargin` | `0.0001` |
| `resetMarginRaw` | `100000000000000` |
| `blockNumber` | Block of the `getUserAccountData` read |
| `readAt` | Read time in California, `America/Los_Angeles` (for example `2026-12-23 01:00:00 PST`) |
| `readAtUtc` | The same instant in UTC ISO form |
| `time` | Same California time as `readAt` |
| `timeZone` | `America/Los_Angeles` |

## Delivery: Chenzo, not the executor

Delivery uses Chenzo's keeper phone webhook pair through the relay `/keeper`
route: `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` (or its alias
`RELAY_KEEPER_TOKEN`), read by `webhookConfigFromEnv` through
`closeApproachWebhookConfigFromEnv`. It never reads `EXECUTOR_WEBHOOK_URL`,
`EXECUTOR_WEBHOOK_TOKEN` or any executor route, and the payload says
`receiver: chenzo`.

A failed send is loud and retried:

- Every failed attempt is logged at `error` level with the account, threshold,
  block, attempt number and relay reason.
- `deliverCloseApproachAlerts` retries up to `3` attempts
  (`CLOSE_APPROACH_MAX_ATTEMPTS`) with a `250 ms` delay
  (`CLOSE_APPROACH_RETRY_DELAY_MS`) between tries.
- A payload that still fails after the last attempt is counted in `failed`,
  logged again in a final `close-approach webhook FAILED` error line, and returned
  with `sent: false` and its code. It is never reported as sent and never
  swallowed.
- The keeper calls `deliverCloseApproachAlerts` without blocking the trade path
  and logs any delivery defect in `.catch` at `error` level.

## Tests and proof

`tests/close-approach.test.ts` pins:

| Guard | Fails if |
| --- | --- |
| exact ladder and docs | a threshold value, raw word, or the reset margin drifts in code or in this page |
| raw 18-decimal precision | a rounded float or shortened health fires `1.0001` at raw `1.000100000000000001`, or a label loses its 18 decimals |
| once per crossing and reset margin | the same reading fires `1.0005` twice, or a bounce below the `0.0001` margin re-arms it |
| fast drop | a drop from `1.02` to `1.00003` skips any of the 13 crossed steps or prints them out of order |
| Chenzo-only payload | the receiver is not `chenzo`, any required payload field is missing, or the module reads executor variables |
| loud retry | a failed send is not retried, not logged at error level, or is counted as sent |

The four required failure modes were proven red then green in a scratch copy of
the tree; the commands, exit codes and messages are in the m307 handoff entry
and `docs/TEST-RED-PROOFS.md`. The m310 audit found the ladder thresholds, raw
words and this page in agreement; `tests/audit-m307-m309.test.ts` now pins the
ladder together with the three m309 table comments.

[← docs map](INDEX.md)
