# Near-Line Watch

Read-only crossing watch for the near-line Aave V3 Ethereum account set. It holds no key, signs nothing and sends nothing. It does not change `data/liquidation-scout/watchlist.json` or Supabase.

## Input

`data/liquidation-scout/watch-near.json` is built from the committed [targets-below-1 audit](audit/targets-below-1-2026-12-20.md): every Table 2 partly liquidated survivor (`164` accounts) and every Table 3 never-liquidated account at or below HF 1.05 not on the watchlist (`2,429` accounts). Each account carries its address, full-precision health factor, exact debt USD, source block and source read time. Total: `2,593` unique accounts.

## Run

```bash
npm run watch:near
```

The script reads every account's health and debt with Multicall3 at one pinned head block in batches of `400` calls, with at most `2` requests in flight. A host limit answer triggers a backoff and a named switch to the next host. It writes `state/watch-near/last.json` on a clean pass and exits non-zero if any read fails.

It prints every account now strictly below `1.00` with debt of at least `$10,000`, with address, full-precision health, debt and nominal `5%` bonus. A failed read is printed as `FAILED` with its host and error; it is never shown as a zero and no clean output is written.

## Source and time

The current watch state is in `state/watch-near/last.json` (gitignored), with the pinned block, block hash, UTC read time and `America/Los_Angeles` read time. The input file keeps the source block `26674736` and source read time `2026-12-20 16:07:17 PST` from the full-history discovery JSON in commit `c3f8894`.

## Executor webhook alerts

Every one of the `2,593` accounts in `data/liquidation-scout/watch-near.json` has an alert entry with the same exact ladder. The ladder is built in bigint by `buildHealthLadder` and `NEAR_HEALTH_LADDER` in `src/health-exact.ts`, reusing `scaleThreshold`, `formatScaled` and the Los Angeles time helper from the per-account webhook work in commit `e863b78`; there is no second ladder builder or float formatter.

### The ladder

The ladder has `51` exact steps of `0.002`, descending from `1.10` to the exact `1.00` line:

`1.10`, `1.098`, `1.096`, ..., `1.004`, `1.002`, `1.00`.

All comparisons are bigint at 18 decimals. A step fires when the previous successful read was strictly above the step and the current successful read is at or below it (`previousHealthRaw > thresholdRaw && healthRaw <= thresholdRaw`). A step fires once per downward crossing, never on every block. It stays in `firedSteps` while health is at or below the step and is re-armed only after health rises above it. The first read is a baseline and fires no ladder alert. For an account at `1.0168`, the steps that fire next, in order, are `1.016`, `1.014`, `1.012`, `1.010`, `1.008`, `1.006`, `1.004`, `1.002`, and the exact `1.00` line. The `1.018` step is already above the account and in `firedSteps`.

### Speed and dive alerts

The alert pass reads the current clean read from `state/watch-near/last.json` and the persisted per-account state from `state/watch-near/alerts-state.json`. It works the speed from the previous state read and the current read (`state/watch-near/` holds both ends of the last two reads) in exact bigint arithmetic:

- speed per hour = `(healthRaw - previousHealthRaw) * 3,600,000 / elapsedMs`;
- speed per minute = `(healthRaw - previousHealthRaw) * 60,000 / elapsedMs`.

Both values are full 18-decimal fixed-point strings, truncated toward zero, never floats and never rounded. A falling account gets a `speed` alert carrying `healthChangePerHour` and `healthChangePerMinute`. An account that was flat (not falling) and starts falling gets `dive_start`. An account already falling whose speed per hour becomes more negative than its previous speed gets `faster_dive`, which carries `previousSpeedPerHour` beside the new speed fields. A failed or malformed read never becomes zero: it changes no account state and fires no alert.

### Measured noise dive

The per-account dive rule comes from measured data, not a guessed health threshold. The state keeps the last `8` good health samples. Each pair of consecutive samples gives an exact bigint per-hour slope. The largest absolute earlier slope is that account's own noise. With at least `4` good samples (`3` earlier slopes), a `noise_dive` alert fires once when the latest downward slope is strictly greater than `3` times the account's own noise. It carries `diveDropRawPerHour`, `diveNoiseRawPerHour` and `diveThresholdRawPerHour`. A noisy account that wobbles by `0.006`/h does not fire on another `0.006`/h drop; a quiet account with the same drop does. The alert is held until the account stops diving, and it uses the same `health_warning` executor webhook.

### State

`state/watch-near/alerts-state.json` (`schema: watch-near-alerts/v1`, gitignored under `state/`) keeps per-account `healthRaw`, `healthFactor`, `debtUsd`, `block`, `readAt`, `speedPerHour`, `speedPerHourRaw`, `speedPerMinute`, `speedPerMinuteRaw`, `diving` and `firedSteps`. The state is written before delivery, so a restart neither repeats old alerts nor misses the next crossing.

### Run the alert pass

```bash
npm run watch:near
npm run watch:near:alerts
```

`watch:near` stays the read-only crossing watch. `watch:near:alerts` computes the new alerts and delivers only those to the executor relay route. When `EXECUTOR_WEBHOOK_TOKEN` (or the existing `KEEPER_WEBHOOK_TOKEN`) is unset it writes state and sends nothing.

### Payload fields

The body keeps the relay's existing keeper shape: the exact health fields at the top level plus `event`, `text`, `key` and `ts`. `event` is the existing `health_warning` name accepted by the relay `/keeper` route. The additional fields are:

| Field | Meaning |
| --- | --- |
| `receiver` | `executor` |
| `alertKind` | `ladder`, `speed`, `dive_start`, `faster_dive` or `noise_dive` |
| `account` | Account address, lower case |
| `chainId` | `1` |
| `pool` | Aave V3 Ethereum pool |
| `healthFactor` | Current health factor with all 18 decimals |
| `healthFactorRaw` | Current health factor as an 18-decimal bigint string |
| `healthDecimals` | `18` (the full precision of the watch-near health factor) |
| `debtUsd` | Debt in USD from the read |
| `previousHealthFactor`, `previousHealthFactorRaw` | Previous successful read when one exists |
| `threshold`, `thresholdRaw` | Ladder step that fired, and its exact 18-decimal bigint |
| `healthChangePerHour`, `healthChangePerMinute` | Exact bigint speed fields on speed, dive-start and faster-dive alerts |
| `previousSpeedPerHour` | Prior speed on a faster-dive alert |
| `diveDropRawPerHour`, `diveNoiseRawPerHour`, `diveThresholdRawPerHour` | Exact bigint measured drop, own noise and 3x threshold on a `noise_dive` alert |
| `blockNumber`, `previousBlockNumber` | Current and previous read blocks |
| `readAt`, `time`, `timeZone` | Read time in `America/Los_Angeles` (for example `2026-12-20 17:00:00 PST`) and the zone name |
| `text` | One-line keeper message |
| `key` | Relay dedupe key |
| `ts` | UTC send time |

### Receiver used

Delivery goes to the executor, never to Chenzo's phone. It posts to the relay's existing keeper route `https://honeycomb-relay.chronos707.workers.dev/keeper` (overridable with `EXECUTOR_WEBHOOK_URL` only when it is an `https` URL whose path is exactly `/keeper`). The sender rejects `ntfy.sh`, Telegram and Discord phone/chat destinations and never reads `ALERT_WEBHOOK_URL`, `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` or `NTFY_TOPIC`. **The executor receiver is the next piece:** no separate executor receiver exists yet, so alerts are sent to the relay's existing `/keeper` route with `receiver: executor` in the payload until that receiver is built to consume them.

## Tests

`tests/watch-near.test.ts` keeps the committed account set, duplicate refusal, exact alert threshold and failed-read handling pinned.

`tests/watch-near-alerts.test.ts` pins the exact 51-step bigint ladder, all `2,593` accounts, one-unit bigint boundaries at `1.002`, once-per-crossing dedupe and re-arm, exact per-hour and per-minute speed, dive-start and faster-dive, failed reads never becoming zero, restart persistence, full payload fields, executor-only delivery and phone-destination refusal.
