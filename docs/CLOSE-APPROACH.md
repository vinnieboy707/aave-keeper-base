# Close-approach health webhook ladder

A phone alert to Chenzo when a watched mainnet Aave V3 account gets close to
health factor `1.00`. The feature is report-only: it holds no key, signs
nothing, sends no transaction and never asks the executor to act.

The code is `src/close-approach.ts`, wired in `src/keeper.ts` (`warnHealth`). The
tests are `tests/close-approach.test.ts`.

## Watched accounts and exact input

The ladder applies to the `97` accounts in
`data/liquidation-scout/watchlist.json` (`chain.id` `1`, Aave V3 Pool
`0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`). The file held `95` accounts
before two accounts found by the 2026-12-20 mainnet discovery scan were added
(`docs/audit/discovery-aave-mainnet-2026-12-20.md`). The keeper registers those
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
- A registered account reading must carry a non-negative bigint health word and
  debt word, a block number of at least `1`, and a valid read time. A missing
  or invalid health, debt, block or time throws before any step is marked
  fired: no payload is built and the armed state is unchanged. Block `0` is
  refused because it is not a real read block.

An example: from `1.02`, a drop to raw `1.00003` fires `1.01`, `1.005`, `1.002`,
`1.001`, `1.0005`, `1.0001`, `1.00009`, `1.00008`, `1.00007`, `1.00006`,
`1.00005`, `1.00004` and `1.00003`, in that order.

## Duplicate, incomplete and failed-read guards

Three guarantees sit beside the ladder and are pinned by `tests/close-approach.test.ts`:

- **One alert per account and step.** `CloseApproachGuard` keeps one fired flag
  for each watched account and each threshold. The account key is normalized to
  lower case, so registering the same account twice or in mixed case shares one
  state. A fired step stays silent through any bounce at or below
  `threshold + 0.0001`; it fires again only after a read strictly above
  `threshold + 0.0001` (raw `thresholdRaw + 100000000000000`), or after the
  documented zero-debt reset. A deterministic 4,000-reading stress test across
  the whole ladder fails if a second alert appears for the same account and
  threshold without that recovery.
- **No alert with a missing health, debt, block or time.**
  `closeApproachPayloadFaults` checks every payload before delivery: the
  18-decimal health must equal its raw word, the 8-decimal debt must equal its
  raw word, the block must be a positive integer, the threshold must be one of
  the 16 steps, and `time` and `readAt` must be non-empty California
  (`America/Los_Angeles`) times that match, with a valid UTC instant.
  `deliverCloseApproachAlerts` refuses a payload with any fault before the
  webhook is called: it logs `close-approach webhook REFUSED ...` at `error`
  level, records `code: invalid_payload` with `attempts: 0`, counts it as
  failed and never calls `webhook.send`.
- **No alert from a failed chain read.** `closeApproachReadingFromRead` turns a
  raw pool read into a guard reading only when the health word and debt word
  are non-negative bigints, the block is a positive integer and the read time
  is valid. A failed or incomplete read returns `undefined`, so it never
  becomes a reading, a zero or an alert. `src/keeper.ts` builds the
  close-approach reading through that helper, refuses a read block below `1`
  before either exact ladder runs, and returns before any alert when the exact
  words are missing; a failed batch read throws before `warnHealth` is called.

## Live read at block 26693234

A read-only run of the ladder against the watchlist at one fresh Ethereum
mainnet block, recorded in `data/address-provenance.json` as measurement
`ethereum-close-approach-ladder-2026-12-23`:

| Item | Value |
| --- | --- |
| Host | `https://ethereum-rpc.publicnode.com` |
| Block | `26693234` |
| Block hash | `0xfdd3a86839a576153b901587db841240f66e9494e639563ecb825db7eb9c3a39` |
| Block time (UTC) | `2026-12-23T12:57:23.000Z` |
| Read time (PT) | `2026-12-23 04:57:27 PST` |
| Read time (UTC) | `2026-12-23T12:57:27.397Z` |
| Watchlist | `data/liquidation-scout/watchlist.json`; `97` accounts (it held `95` before two accounts were added on 2026-12-20) |
| Reads | `97` read, `0` failed; `85` with debt, `12` with zero debt |
| Fresh guard | `15` accounts at or below `1.01` fire on the first read |
| Closest account | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` (watched Aave borrower; not our address) |
| Its health factor | `1.000828872894627867` (raw `1000828872894627867`) |
| Its debt | `3372533.02887535` USD (raw `337253302887535`) |
| Steps at or above its health | `1.01`, `1.005`, `1.002`, `1.001` |
| Next threshold | `1.0005` (raw `1000500000000000000`), fires when health is at or below `1.0005`; gap `0.000328872894627867` (raw `328872894627867`) |

With a fresh guard the four steps at or above the current health fire on the
first observation. With the ladder armed from above, those four steps are the
ones already crossed; the next threshold it fires at is `1.0005`. The run was
read-only: no key, no send, no database write.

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
| duplicate alerts | a second alert fires for one account and threshold without a recovery strictly above the reset margin, or case variants or re-registration re-arm a step, or two accounts share a flag |
| alert completeness | the guard accepts a missing health, debt, block or time, or delivery sends a payload missing any of those fields or a mismatched health string, or a refused payload is not logged at error level |
| failed-read refusal | a failed or incomplete read becomes a reading or an alert, consumes a step, or the keeper wiring skips the validating helper or accepts block 0 |

The four required failure modes were proven red then green in a scratch copy of
the tree; the commands, exit codes and messages are in the m307 handoff entry
and `docs/TEST-RED-PROOFS.md`. The duplicate, completeness and failed-read
guards were proven red then green on 2026-12-23: each focused test ran at exit 1
and then exit 0 after a sha256-identical restore, recorded in
`docs/TEST-RED-PROOFS.md`. The m310 audit found the ladder thresholds, raw
words and this page in agreement; `tests/audit-m307-m309.test.ts` now pins the
ladder together with the three m309 table comments.

[← docs map](INDEX.md)
