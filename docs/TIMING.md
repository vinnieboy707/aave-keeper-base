# Timing and location

The measurement answers one question in block and millisecond terms: when a
liquidation landed, had this keeper already priced that position as liquidatable,
and by how many blocks and milliseconds? Three clocks meet in that sentence and
they are not interchangeable. This document is the policy that keeps them apart,
the parameters that enforce it, and the audit that closed each defect.

Policy module: [`src/timing.ts`](../src/timing.ts). Applied in
[`scripts/headstart.ts`](../scripts/headstart.ts); the rules it feeds are in
[`src/headstart.ts`](../src/headstart.ts).

## The three clocks

| Clock | Source | Used for | Never used for |
| --- | --- | --- | --- |
| Wall clock | `Date.now()` | ISO labels on journal lines, the checkpoint's `startedAt`/`updatedAt`/`finishedAt`, the saved window end | measuring a duration, scheduling a sweep, dating an observation |
| Monotonic clock | `performance.now()` | sweep duration, sweep/rank/index intervals, the in-process window end | anything that must survive a restart |
| Chain time | a block's `timestamp` | locating evidence: the observation block, the event block, the millisecond head start | wall-clock labels |

A restart is the only place wall clock and chain time meet: `--resume` anchors
the window to the saved `startedAt`, and the first block read after that records
the skew between the local clock and the chain.

## Parameters (the policy)

| Parameter | Value | Enforced by | What it prevents |
| --- | --- | --- | --- |
| `maxClockSkewMs` | 2 500 ms | `clockSkewMs()`, warned once per chunk and stored in the checkpoint and summary | wall-clock labels drifting from the chain without anyone noticing |
| `maxObservationLagMs` | 4 000 ms | `observationStaleness()` | a block too old at read time being dated as "known then" |
| `eventPollMs` | 1 000 ms | the runner's loop | a liquidation sitting unread for long after its block |
| `blockTimeMs` | 200 ms | documentation and sanity checks | confusing Base's 200 ms seals with Ethereum's 12 s |
| `sampleCap` | 5 000 | `src/headstart.ts` `samples()` | unbounded checkpoint growth from head-start samples |

These are constants, not environment variables, because a measurement whose
tolerance the operator can silently widen is not a measurement. Changing one is a
code change. The two thresholds that decide a verdict — `maxObservationLagMs` and
`maxClockSkewMs` — are pinned by [`tests/timing.test.ts`](../tests/timing.test.ts);
the rest are read at their use site.

## What "location" means here

1. **Block location.** An observation is pinned to the block that was head when
   the sweep's reads *finished* (`blockEnd`), not the one that was head when they
   started. A sweep spans some blocks; dating the result to its first block would
   claim knowledge the keeper did not have yet. The conservative anchor can only
   understate a head start, never overstate it.
2. **Chain-time location.** That block's `timestamp` is stored with the
   observation (`blockTs`). A liquidation stores its own block's timestamp. The
   head start in milliseconds is `eventBlockTs − observationBlockTs`, reported as
   `headStartMs` on the journal line and as `leadMs` (n, min, median, max) in the
   summary. A negative difference is reported as `null`, never as a head start.
3. **Endpoint location.** The endpoint host (host only, never the key-bearing
   URL) is stored as `rpcHost`, and the clock skew is sampled against that host's
   head block. Latency and skew are properties of a location, so the window
   records which one it was measured from.
4. **Event location.** A liquidation's timestamp comes from its block, cached per
   block, not from the moment the polling loop happened to read the log. The
   journal line carries `block`, `blockTs` and `headStartMs` alongside `t`.

## The audit: every timing and location defect, and its resolution

| # | Defect found | Effect | Resolution |
| --- | --- | --- | --- |
| T-01 | Sweep duration used `Date.now()`, and so did sweep/rank/index scheduling | An NTP step could make the loop skip a sweep or run one early; a duration could be negative | Durations and scheduling now use `monotonicNowMs()`; wall clock only labels lines |
| T-02 | Observations were dated to the block read *before* the reads | Up to a full sweep (~9 blocks) of head start claimed that the keeper did not have | Observation is dated to `blockEnd`, read after the sweep, and both `blockStart` and `block` are on the journal line |
| T-03 | No check that the observed block was still current | A lagging endpoint could date a stale read as a fresh observation and manufacture `early` verdicts | `observationStaleness()`; anything beyond `maxObservationLagMs` is counted in `staleObservations` and not graded |
| T-04 | No clock-skew sample; a wrong VM clock was invisible | Millisecond labels and the window could be wrong with no trace | `clockSkewMs` sampled at chunk start against the head block, warned when outside ±`maxClockSkewMs`, stored in state and summary, printed by `npm run status` |
| T-05 | Head start was only in blocks | A 3-block lead on Base is 600 ms, not 36 s; the number could not be compared with gas or oracle timing | `headStartMs` per event from block timestamps, with `leadMs` statistics in the summary |
| T-06 | Liquidation `t` was the read time, not the event time | Ordering looked like the loop's latency rather than the chain's | `blockTs` on every liquidation line; `t` remains the read label, not the event time |
| T-07 | The in-process window end was compared with `Date.now()` each iteration | A backward clock step could extend the 72-hour window | The end is pinned once at process start on the monotonic clock (`windowEndMono`) |
| T-08 | The endpoint's location was not recorded | A latency or skew change could not be attributed to a host | `rpcHost` (host only) in the checkpoint and summary; `status` prints it |
| T-09 | The checkpoint schema had no room for timing evidence | Upgrading would have forced a new measurement | Fields are optional on read with explicit defaults; a pre-timing checkpoint still resumes, and malformed values are still rejected |

## Resolution, stated plainly

A block's `timestamp` is whole seconds, so `headStartMs` is a multiple of
1 000 ms even though Base seals a block roughly every 200 ms. Two consequences:

- `headStartBlocks` is the finer measure of position (one block ≈ 200 ms);
  `headStartMs` is the coarser, chain-anchored one. Neither is sub-second.
- A skew of a few hundred milliseconds against a block seal time is inside the
  timestamp's own rounding, which is why the policy tolerance is 2 500 ms rather
  than a few hundred.

Sub-second precision would need flashblock or sequencer timestamps from a
provider that exposes them; this measurement does not claim it.

## What the numbers mean when you read them

- `sweep.ms` is monotonic duration of the reads, not including the event poll.
- `sweep.ageMs` is how old the end block already was when the sweep finished.
  Near zero to a few hundred ms is healthy on a public endpoint; seconds mean
  the endpoint is lagging and observations will be counted stale.
- `obs.ageMs` is the same age for the observation's block.
- `liq.headStartMs` is the only millisecond figure that describes an advantage:
  event seal time minus observation seal time. `0` is same-block; a negative
  value is suppressed to `null`; a missing timestamp (RPC failure) is `null`.
- `staleObservations > 0` means liquidatable positions were seen but could not
  be honestly dated. They are not counted as `early` or `missed`.

## Invariants

1. A duration never comes from the wall clock.
2. An observation is never dated earlier than the moment its reads finished.
3. A stale block never becomes an observation.
4. A head start in milliseconds is never negative.
5. An event's location is its block and that block's timestamp.
6. The endpoint host is recorded; the key-bearing URL is not.
