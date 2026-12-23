# Gap watch — read-only monitor for a clearing eyes gap

[← docs map](INDEX.md)

`npm run gap:watch` measures the eyes scan rows on a fixed interval for
Ethereum mainnet and Base. It writes every sample row to
`jobs/gap-watch/samples.jsonl` and the latest state to
`jobs/gap-watch/last.json`. The moment any row clears its floor it prints a
`GAP CLEARS` line and exits 0. It never signs, sends or reads a key.

- Rules: `src/gap-watch.ts`
- Monitor: `scripts/gap-watch.ts` (`npm run gap:watch`)
- Rule tests: `tests/gap-watch.test.ts` (6 tests)
- Shared quote path: `createEvmQuoteFn` and `runEyesScan` (no second quote
  engine)

## 1. Run it

```bash
npm run gap:watch
npm run gap:watch -- --chains ethereum,base --max-samples 10
npm run gap:watch -- --interval-seconds 60 --size-usd 500 --slippage-bps 30
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--chains` | `ethereum,base` | Comma list of `ethereum` and `base` (`--chain` is an alias) |
| `--interval-seconds` | `60` | Fixed interval between cycles; the default is 60 seconds |
| `--max-samples` | `0` (run forever) | Stop after this many samples per chain |
| `--size-usd` | `500` | Eyes probe size in USD |
| `--slippage-bps` | `30` | Eyes slippage allowance in basis points |
| `--out-dir` | `jobs/gap-watch` | Directory for `samples.jsonl` and `last.json` |
| `--send`, `--live` | refused | Exit 1 with a read-only refusal; nothing is signed or sent |

A sample is one read of every eyes pair on one chain at one pinned block on one
host. With `--max-samples 10` on two chains it takes 10 samples per chain, so
last.json reports `samplesTaken: { "ethereum": 10, "base": 10 }`.

## 2. What is written

### `jobs/gap-watch/samples.jsonl`

One JSON line per eyes row per sample. Fields:

- `sample` (1-based per chain), `chain`, `pair`, `direction`, `size` (for
  example `$500`), `sizeUsd`
- `status`: `OK`, `FAILED` or `SKIPPED`
- `verdict`: `CLEARS`, `DOES NOT CLEAR`, `FAILED` or `SKIPPED`
- `netUsd`, `gasUsd`, `floorUsd`
- `block`, `host`, `readAt` (California time), `readAtUtc`
- `reason` on a `FAILED` or `SKIPPED` row

A `FAILED` row has `netUsd: null`, `gasUsd: null` and `floorUsd: null`, plus
the host and the real reason. It is never written as zero. A `SKIPPED` row is a
single-venue eyes row (`needs two venues`): it has null numbers, is not a loss,
is not a failure and is never a clear.

### `jobs/gap-watch/last.json`

Rewritten after every sample (written to a temporary file and renamed):

- `readOnly: true`, `updatedAt`, `updatedAtUtc`
- `samplesTaken` per chain
- `bestNetPerChain`: the best measured `OK` row per chain (net USD, pair,
  direction, size, floor, block, host, read time, verdict) or `null`; FAILED
  and SKIPPED rows are never candidates
- `anyRowClears`: true when any collected row clears its floor
- `clearCount`, `failedCount`, `skippedCount`, `clearLines`

## 3. Clear alert and exit code

A row is a clear only when it is `OK`, has `verdict: CLEARS`, was read at a
non-empty block, has finite `netUsd` and `floorUsd`, and `netUsd` is strictly
above `floorUsd`. The one comparison is the named function
`gapWatchNetClearsFloor` (`src/gap-watch.ts:164-166`, `return netUsd > floorUsd;`
at line 165), and `gapWatchIsClear` (`src/gap-watch.ts:169-181`, call at line
179) uses it. The rule is strict because at equal net, after any slippage, the
trade earns nothing. A `FAILED` or `SKIPPED` row can never be a clear, even if a
broken input gives it numbers. Rule text checked against the source at
`2026-12-23 07:47 AM PST`.

On any clear row the monitor prints one line on stdout that starts with
`GAP CLEARS`:

```text
GAP CLEARS chain=<chain> pair=<pair> direction=<direction> size=$<size> netUsd=<net> block=<block> floorUsd=<floor> host=<host> readAt=<California time>
```

It writes the sample and `last.json` first, then exits with code 0. Rules:

- clear row present: exit 0
- no clear and any `FAILED` row: exit 1
- no clear, no `FAILED` row: exit 0
- no rows: exit 1

## 4. Pacing and host rotation

- Each chain has two recorded public hosts. Ethereum mainnet:
  `ethereum-rpc.publicnode.com` and `eth.drpc.org`. Base:
  `base-rpc.publicnode.com` and `base.drpc.org`. No generic `RPC_URL` fallback
  and no key are used.
- Hosts rotate between samples per chain. The scheduler will not start a sample
  on a host until at least 60 seconds have passed since the last sample start on
  that host. With the default 60-second interval and two rotating hosts, each
  host is used about every 120 seconds.
- The first error that looks like HTTP 429, "too many requests", rate limit,
  request limit or compute units puts that host in a 300-second (5-minute)
  backoff. The next samples use the other host; if both hosts are unavailable
  the scheduler waits instead of hitting either host early.
- Quote calls keep the shared 250 ms pace from `createEvmQuoteFn`.
- Failed reads are recorded as `FAILED` with the host and reason; a failed
  sample is not retried on a second host inside the same sample.
- Host selection, 60-second spacing and 300-second backoff live in
  `createGapWatchHostScheduler` in `src/gap-watch.ts`. The monitor passes only
  the host pools and keeps the live defaults `GAP_WATCH_HOST_SPACING_MS`
  (`60_000`) and `GAP_WATCH_RATE_LIMIT_BACKOFF_MS` (`300_000`) unchanged. The
  scheduler accepts injected `now`, `sleep` and `log` functions, so tests run
  offline with a fake clock and make no real request to any host.

## 5. Tests and red then green proof

`tests/gap-watch.test.ts` has six tests:

1. `a FAILED read is never counted as a clear`
   A FAILED eyes row (even with numbers and a `CLEARS` verdict) converts to
   `status: FAILED`, `netUsd: null`, `gasUsd: null`, `floorUsd: null`, keeps
   host and reason, gives no alert line, is not the best net, and the exit code
   is 1. The rate-limit matcher recognises 429 and does not match a plain revert.
2. `a clear row prints the alert line and exits 0`
   An OK eyes row above its floor produces one `GAP CLEARS` line naming chain,
   pair, direction, size, net USD and block; `last.json` state has
   `anyRowClears: true`, `clearCount: 1` and that row as best net; the exit code
   is 0. It also pins that `scripts/gap-watch.ts` reuses `createEvmQuoteFn` and
   `runEyesScan`, carries no send or sign words, and that `npm run gap:watch`
   exists.

3. `a 429 or rate-limit error backs off that host for 300 seconds`
   Uses `createGapWatchHostScheduler` with a fake clock and fake sleep. A plain
   revert does not start a backoff. An HTTP 429 on the host starts the backoff:
   after 60 seconds of normal spacing the next pick still waits the remaining
   240 seconds and returns at 300 seconds after the 429, logs the wait line, and
   the live defaults stay 60 seconds spacing and 300 seconds backoff. It also
   pins that `scripts/gap-watch.ts` uses this scheduler.
4. `a second request to the same host inside 60 seconds is delayed`
   Uses the same offline scheduler with one host. The first pick is immediate.
   A second pick 30 seconds later waits the remaining 30 seconds and returns at
   60 seconds after the first, logs the wait line, and a pick after the window
   returns with no extra wait.
5. `the GAP CLEARS alert fires only when net is strictly above the floor`
   Pins all three cases on an OK row whose verdict says `CLEARS`. Net below
   `floorUsd` is silent. Net exactly equal to `floorUsd` is silent: the raw
   verdict still says `CLEARS`, but `gapWatchIsClear` is false, the alert line
   is null, no `GAP CLEARS` line prints, `last.json` state has
   `anyRowClears: false`, `clearCount: 0` and empty `clearLines`, and the scan
   exit code is 0. Net strictly above `floorUsd` alerts: `gapWatchIsClear` is
   true, one `GAP CLEARS` line prints, the exit code is 0 and `last.json` state
   has `anyRowClears: true`, `clearCount: 1` and that row as best net. It is
   offline and makes no network request.
6. `the GAP-WATCH doc sentence matches the strict greater-than clear code`
   Reads `src/gap-watch.ts` and `docs/GAP-WATCH.md` offline and fails when the
   two disagree. It pins the named helper line and the strict return line
   (`return netUsd > floorUsd;`), the `gapWatchIsClear` line range and its call
   line, and the exact line numbers and helper string the doc cites. It pins
   the rule sentence `netUsd` is strictly above `floorUsd`, rejects `at or
   above` and `>=` inside the clear rule, and requires a California (PST) read
   time for the rule text.

Proofs at `2026-12-22 06:40 AM PST` for tests 1 and 2, `07:36 AM PST` for the
backoff test, `07:41 AM PST` for the spacing test, `08:18 AM PST` for the m299
net-floor alert test, `10:17 AM PST` for the strict net-floor test (red against
the old `>=` code, green at `10:18 AM PST`) and `01:08 AM PST` on 2026-12-23
for the doc versus code guard test. Focused test command:
`node --import tsx --test --test-name-pattern "<test name>" tests/gap-watch.test.ts`.

| Rule | Mutation for red copy | Red exit | Restore | Green exit |
| --- | --- | ---: | --- | ---: |
| FAILED is never a clear | FAILED conversion forced to `OK`, `CLEARS`, `netUsd: 1` | 1 | copied source back, `cmp` 0 | 0 |
| Clear alert and exit 0 | clear exit changed from `0` to `1` | 1 | copied source back, `cmp` 0 | 0 |
| 429 backoff | `readyAt` changed to ignore `backedOffUntil` (backoff wait dropped, constant still 300,000) | 1 | copied source back, `cmp` 0 | 0 |
| 60 s per-host spacing | `readyAt` changed to `backedOffUntil` (spacing dropped) | 1 | copied source back, `cmp` 0 | 0 |
| GAP CLEARS alert net floor | `row.netUsd >= row.floorUsd` in `gapWatchIsClear` replaced with `true` (floor check bypassed) | 1 | copied source back, `cmp` 0 | 0 |
| GAP CLEARS strict net floor | the fifth test run against the old `>=` code before the fix (`return netUsd > floorUsd;` in `gapWatchNetClearsFloor` changed to `return netUsd >= floorUsd;`) | 1 | source changed to strict `>` (no restore needed) | 0 |
| GAP-WATCH doc vs strict code | doc rule changed from "strictly above" to "at or above" (red 1), then code return changed from `>` to `>=` (red 2) | 1 | copied doc and source back, `cmp` 0 | 0 |

The focused test names were the exact names above. The first two red runs failed
at the `FAILED` status assertion and at the clear exit-code assertion. The
backoff red run failed with `AssertionError [ERR_ASSERTION]: the same host must
not be requested again before 300 seconds have passed since the 429` (actual
`2060000`, expected `2300000`). The spacing red run failed with `AssertionError
[ERR_ASSERTION]: a second request to the same host inside 60 seconds must be
delayed until 60 seconds after the first` (actual `5030000`, expected `5060000`).
The net-floor alert red run failed with `AssertionError [ERR_ASSERTION]: net
below the floor must not be a clear` (`true !== false`). The strict net-floor
red run against the old `>=` code failed at `2026-12-22 10:17 AM PST` with
`AssertionError [ERR_ASSERTION]: net equal to the floor must stay silent: at
equal, after any slippage the trade earns nothing` (`true !== false`); after
the strict comparison change the same focused test exited 0 at
`2026-12-22 10:18 AM PST`. The doc versus code red runs on `2026-12-23` at
`01:08 AM PST` failed with `AssertionError [ERR_ASSERTION]:
docs/GAP-WATCH.md must state net strictly above floor` when the doc said "at or
above", and with `AssertionError [ERR_ASSERTION]: src/gap-watch.ts must not use
>= for the clear rule` when the code return used `>=`; both were restored
(`cmp` 0) and the focused test exited 0. Re-verified on head `93e94c6` at
`2026-12-23 07:47 AM PST`: the doc rule changed to "at or above" gave focused
test exit 1 (`AssertionError [ERR_ASSERTION]: docs/GAP-WATCH.md must state net
strictly above floor`), then `return netUsd > floorUsd;` changed to
`return netUsd >= floorUsd;` gave exit 1 (`AssertionError [ERR_ASSERTION]:
src/gap-watch.ts must not use >= for the clear rule`); both were restored
(`cmp` 0) and the focused test exited 0.

## 6. Live run: 10 samples per chain on mainnet and Base

Command: `npm run gap:watch -- --chains ethereum,base --max-samples 10`.
Started `2026-12-22 06:41:36 AM PST`; the last sample was read at
`2026-12-22 06:50 AM PST` and `last.json` was written at
`2026-12-22 06:50:46 AM PST` (`2026-12-22T14:50:46.048Z`). Run exit code: `1`
(no clear; 22 FAILED rows, see below).

Summary from `jobs/gap-watch/last.json` and the stdout summary line:

- **Samples taken:** `ethereum=10`, `base=10` (20 samples, 160 lines in
  `jobs/gap-watch/samples.jsonl`: 140 ethereum rows and 20 base rows).
- **Cleared rows:** `0`. No `GAP CLEARS` line printed.
- **Best net per chain:**
  - Ethereum mainnet: `-4.31224108 USD`, pair `ethereum:cbETH/WETH 0.01%-0.05%`,
    direction `eth-uniswap-v3-cbeth-weth-100->eth-uniswap-v3-cbeth-weth-500`,
    size `$500`, floor `0.15225095 USD`, verdict `DOES NOT CLEAR`, block
    `26686650`, host `eth.drpc.org`, read `2026-12-22 06:50 AM PST`.
  - Base: `-2.24386786 USD`, pair `base:WETH/USDC`, direction
    `base-aerodrome-slipstream-weth-usdc-ts100->base-uniswap-v3-weth-usdc-500`,
    size `$500`, floor `0.01263295 USD`, verdict `DOES NOT CLEAR`, block
    `73802750`, host `base.drpc.org`, read `2026-12-22 06:48 AM PST`.
- **FAILED rows:** `22` total, all written as `status: FAILED` with the host and
  reason and `netUsd`, `gasUsd` and `floorUsd` null, never zero:
  - `20` on Ethereum mainnet: both directions of `ethereum:cbBTC/WETH
    0.05%-1%` on each of the 10 samples (the recorded 1% pool quote reverts:
    `leg 1/leg 2 eth-uniswap-v3-cbbtc-weth-10000 FAILED: ... Details: execution
    reverted: Unexpected error`).
  - `2` on Base sample 10: both directions of `base:WETH/USDC` on host
    `base.drpc.org`, with reason `RPC Request failed.` and no block. Base best
    net stays at the sample 8 read above.
- **SKIPPED rows:** `60` (the six single-venue Ethereum eyes rows on each of the
  10 samples), with null numbers, never failed and never a clear.
- **Hosts and pacing:** each chain used both recorded hosts 5 times each;
  `ethereum-rpc.publicnode.com` for samples 1, 3, 5, 7, 9 and `eth.drpc.org`
  for 2, 4, 6, 8, 10; `base-rpc.publicnode.com` for 1, 3, 5, 7, 9 and
  `base.drpc.org` for 2, 4, 6, 8, 10. The smallest observed gap between two
  samples on the same host was `118.9` seconds (Base publicnode), above the
  60-second minimum; the other hosts were about 120 seconds apart. No 429 or
  rate-limit error was reported on the run.
- **Blocks:** Ethereum mainnet OK rows read blocks `26686605` to `26686650`;
  Base OK rows read blocks `73800654` to `73803054`; read window
  `2026-12-22 06:41 AM PST` to `2026-12-22 06:50 AM PST`.

## 7. Not covered

- `jobs/gap-watch/` is runtime output. A stopped monitor leaves `last.json`
  stale; the read time in `last.json` and every sample row names the last read.
- The monitor reads only recorded eyes venues. It does not discover new pools.
- A quote that reverts on both directions is recorded as `FAILED` on every
  sample, so mainnet has the known two failed rows of the 1% cbBTC/WETH pool per
  sample; those rows are not clears.
- The monitor never signs, sends, approves or moves money.
