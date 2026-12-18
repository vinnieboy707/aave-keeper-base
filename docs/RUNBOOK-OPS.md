# Operations runbook — the 72-hour head-start measurement

Symptom first, then what it means, then the one command that confirms it, then
the one command that fixes it. Every command below is copy-pasteable on the host
as `jeffrey`.

```text
host       vdizzle                      user   jeffrey
repo       /home/jeffrey/aave-keeper-base
unit       keeper-headstart.service     (systemd USER unit; linger enabled; no sleep)
runs       node scripts/headstart-go.mjs  → 4-hour chunks → scripts/headstart.ts --resume
state      logs/headstart-state.json    journal   logs/headstart.jsonl
summary    logs/headstart-summary.json   lock      logs/headstart.lock
window     ends 2026-12-09T01:08Z        DRY_RUN=true (the runner refuses anything else)
```

This page installs the same unit file as a **user** unit. The file in
`deploy/systemd/` reads `EnvironmentFile=/etc/keeper/keeper.env`, which is mode 600
and root-owned, so that is the **system** install in [RUNBOOK.md](RUNBOOK.md). For
the user-unit route, point the unit at a file that `jeffrey` owns, or the unit
starts and cannot read a single variable.

**The checkpoint is the run of record.** `endsAt` in `logs/headstart-summary.json`
is `startedAt + durationMs` from `logs/headstart-state.json`. If a note in a
ticket and that file disagree, the file is right — and if two checkpoints exist
anywhere, you are looking at the wrong host.

## 0. Deploying from this host: what cannot be fixed later

This host is the only host. The deployment is signed here by the keeper key, and
the owner is a cold wallet on a phone — a constructor argument, not the signer. That
is what makes a stolen keeper key survivable: the key on this host ends up as
`operator`, which can liquidate and can never move a cent. `owner` has no setter, so
the two rules below are the ones a later transaction cannot repair.

**Rule 1. `OWNER_ADDRESS` is the phone wallet, and its key never comes here.** The
address is a string in this host's environment; the key that controls it stays on
the phone. If a private key for `OWNER_ADDRESS` ever lands in this environment, in a
file here, or in this host's shell history, the split is gone and the contract
cannot be repointed. `scripts/deploy.ts` refuses a deploy where keeper key material
is named as the owner, for exactly this reason — a deploy that fails with that
message is the rule working, not a broken script.

**Rule 2. Assert all three on chain before funding anything.** Two reads and the
deploy key's address:

```bash
cast call $FLASH_LIQUIDATOR 'owner()(address)'    --rpc-url $RPC_URL   # must be $OWNER_ADDRESS
cast call $FLASH_LIQUIDATOR 'operator()(address)' --rpc-url $RPC_URL   # must be $OPERATOR_ADDRESS
cast wallet address --private-key $PRIVATE_KEY                         # must not be $OWNER_ADDRESS
```

And the one line that fails loudly if any of the three is wrong:

```bash
O=$(cast call $FLASH_LIQUIDATOR 'owner()(address)' --rpc-url $RPC_URL); P=$(cast call $FLASH_LIQUIDATOR 'operator()(address)' --rpc-url $RPC_URL); K=$(cast wallet address --private-key $PRIVATE_KEY); [ "${O,,}" = "${OWNER_ADDRESS,,}" ] && [ "${P,,}" = "${OPERATOR_ADDRESS,,}" ] && case "${K,,}" in "${O,,}") echo "bad: deploy key equals owner $O"; false;; *) echo "ok: owner $O, operator $P, deploy key $K";; esac
```

On this host the deploy key is the operator by design — that is what "the keeper
key signed it and got nothing for it" means. The clause that matters is the last
one: the key that lives here must not be the owner. A check demanding the deploy key
be *neither* role would fail on the only host there is, and a check that always
fails is a check nobody runs.

If the line prints nothing, do not fund the contract and do not start the keeper.
The only repair is a new deployment; the existing one cannot be repointed.
`scripts/deploy.ts` performs the same reads itself and throws rather than reporting
success, but a script's own assertion is not evidence about the chain — run the
check yourself and paste the line into the deploy record.

## 1. Healthy state

A healthy chunk is three lines repeating, and nothing else in the journal:

```text
[headstart:go] chunk 7: resuming — up to 4.00 h this chunk
INFO  sweep 870: 0 liquidatable of 200 watched {"blockStart":67094615,"block":67094625,"ms":2106,"ageMs":573,"stale":false}
INFO  headstart paused on SIGTERM: 64.1 h left; continue with --resume
```

| What | Healthy | Why |
| --- | --- | --- |
| A new `sweep N:` line | every **15 s** (`SWEEP_MS=15000`), measured 15–17 s including the ~2 s sweep | the only proof the measurement loop is alive |
| `ageMs` on the sweep | under **4 000** | above it the block is too old to date an observation (`maxObservationLagMs`), and reads count as `staleObservations` instead of evidence |
| `backlogBlocks`, and `cursor` vs the last sweep's `block` | backlog under **2 000 blocks** (Base seals every 200 ms, so ≈ 6.7 min) and **falling** | the cursor is the next block to read `Liquidated` logs from. The runner reads in windows of at most 2 000 blocks and never moves the cursor past a block it did not read, so a lag is always closable — it only has to be closing |
| `readErrors` | growing, while `backlogBlocks` falls | a public endpoint drops log queries; the runner halves a window it refuses and retries it. The count is noise while the backlog shrinks, and a problem only when it does not |
| `unreadBlocks` | `0` | blocks the backfill could not read at *any* width. Non-zero means the cursor is parked **at** that block, to be retried next sweep; a value that does not clear means a blind window |
| `finishedAt` | `null` until the window ends | a timestamp means the 72 h are over |

One command that shows all of it:

```bash
cd /home/jeffrey/aave-keeper-base && systemctl --user is-active keeper-headstart.service && node -e '
const fs = require("fs");
const s = JSON.parse(fs.readFileSync("logs/headstart-state.json", "utf8"));
const m = JSON.parse(fs.readFileSync("logs/headstart-summary.json", "utf8"));
const rows = fs.readFileSync("logs/headstart.jsonl", "utf8").trim().split("\n").filter((l) => l.includes("\"kind\":\"sweep\""));
const last = rows.length ? JSON.parse(rows[rows.length - 1]) : undefined;
console.log("sweeps", s.counters.sweeps, "watched", s.counters.watched, "readErrors", s.counters.readErrors);
console.log("coverage", m.coverage || "?", "backlog", s.counters.backlogBlocks ?? "?", "worst", s.counters.maxBacklogBlocks ?? "?", "unread", s.counters.unreadBlocks ?? 0);
console.log("last sweep", last ? Math.round((Date.now() - Date.parse(last.t)) / 1000) + " s ago" : "NEVER");
console.log("cursor", s.cursor, "head", last ? last.block : "?", "lag", last ? last.block - Number(s.cursor) : "?", "blocks");
console.log("events", m.events, "small", m.smallEvents, JSON.stringify(m.byVerdictSmall));
console.log("endsAt", m.endsAt, "remaining", m.remainingMinutes, "min", "finishedAt", s.finishedAt);
'
```

## 2. Symptoms

| Symptom (what you notice) | What it means | Confirm | Fix | Cost of doing nothing |
| --- | --- | --- | --- | --- |
| No `sweep N:` line for more than **5 minutes** | the chunk is dead, wedged on a hung RPC call, or the unit stopped; sweeps are every 15 s | `journalctl --user -u keeper-headstart -n 20 --no-pager` | `systemctl --user restart keeper-headstart.service` | the window keeps burning: each silent hour is 240 missed sweeps, and every liquidation in it grades `missed`/`not-watched` |
| `backlogBlocks` **larger than ~2 000 and not falling** across two checks | the event feed is behind and the backfill is not closing it: the endpoint is refusing even the halved window | the glance command twice, 5 min apart; then `grep '"kind":"window"' logs/headstart.jsonl \| tail -3` for the width the endpoint did serve | the runner halves a refused window down to one block and parks the cursor on a block it still cannot read — it will not skip it. If the backlog is not falling, move `BASE_RPC_URL` and `systemctl --user restart keeper-headstart.service`; the cursor keeps its place either way | the window ends with `coverage: blind`; `events` understates and the verdicts describe only the part that was read |
| Repeated `log query failed` | expected on a public endpoint (`base-rpc.publicnode.com`): the old code asked for `cursor → head` in one call and could never close a gap (3 674 failures and a 103 350-block hole). It now asks in ≤2 000-block windows and splits what is refused | `unreadBlocks` is 0 and `backlogBlocks` is falling | nothing, while the backlog falls | none — until the backlog stops falling, then see the row above |
| `coverage: blind` in the summary, or a `kind:"behind"` line in the journal | the measurement knows it is missing blocks: either the feed is still catching up, or a block was read at no width | `node -e 'const m=require("./logs/headstart-summary.json");console.log(m.coverage,m.coverageNote)'` | §3, *Closing a blind event feed* | every number from that window is a partial count, and `events: 0` means "unread", not "nothing happened" |
| A **dangerous** failure rate | failures outrunning progress: `readErrors` climbs by more than ~60 per minute for 10 minutes **and** `sweeps` is still climbing while `cursor` is not | the glance command, twice, 5 min apart | treat as cursor lag: an endpoint that cannot serve the range | you are collecting sweeps with no events, which is a measurement of nothing |
| `429`, `rate limit`, or `quota` in the journal | the endpoint is refusing you, not the chain | `journalctl --user -u keeper-headstart --since "-10 min" --no-pager \| grep -iE "429\|rate\|quota"` | restart the unit once the window has cleared; if it recurs within the hour, move `BASE_RPC_URL` to another endpoint and restart | sweeps start failing too, then `readErrors` grows with no progress |
| `saved state is unusable (…)` in the journal | the checkpoint failed `parseState` and the runner started a **clean 72-hour window** — new `startedAt`, counters at zero, same journal | `journalctl --user -u keeper-headstart --since "-1 h" --no-pager \| grep "saved state is unusable"` | restore `logs/headstart-state.json` from your copy and restart; if there is no copy, accept the new window, say so in the incident note, and do not report the old window's numbers | you publish a 72-hour result that is really a 4-hour result with 68 hours of unknown in front of it |
| `logs/headstart.lock` left behind, unit not running | a chunk was killed with `SIGKILL`, or the host went away without a signal; the pid in the lock no longer exists | `cat logs/headstart.lock && ps -p "$(cat logs/headstart.lock)"` | `systemctl --user start keeper-headstart.service` — the runner checks the pid and removes a stale lock itself. Only if `ps` shows an unrelated process reusing that pid: `rm logs/headstart.lock` first | no chunk can start; the window expires while nothing runs |
| `[headstart:go] the 72-hour window is complete` and `finishedAt` set | the measurement ended normally; the unit exits 0 and `Restart=on-failure` correctly does not restart it | the glance command: `finishedAt` is a timestamp, `remaining` is 0 | go to §5 | none — this is the intended end |
| Unit inactive after a reboot, `finishedAt` still `null` | the user unit did not come back: linger off, unit not enabled, or the boot beat the network | `loginctl show-user jeffrey -p Linger` and `systemctl --user is-enabled keeper-headstart.service` | `sudo loginctl enable-linger jeffrey` and `systemctl --user enable --now keeper-headstart.service` | the window ends with the host's downtime as a hole, and nobody notices until the numbers look thin |
| Reboot mid-window | the clock did **not** restart: `startedAt` is in the checkpoint; the wrapper resumes with `--resume` and appends `kind:"resume"` with `gapMinutes` | `grep '"kind":"resume"' logs/headstart.jsonl \| tail -3` | nothing to fix; make sure the unit is enabled so it starts again. Record the gap | events during the gap can only grade `missed`/`not-watched`; a long gap flatters the wrong conclusion |
| Disk filling with journald | the wrapper inherits stdio, so every log line lands in the user journal; `logs/headstart.jsonl` adds ~350 KB/day | `journalctl --user --disk-usage` and `du -sh /home/jeffrey/aave-keeper-base/logs` | `journalctl --user --vacuum-size=200M` | a full disk fails the atomic checkpoint write: counters freeze, then the chunk dies and cannot save |

## 3. Pause and resume

```bash
# pause — SIGTERM to the wrapper, forwarded to the chunk, which saves and releases the lock
systemctl --user stop keeper-headstart.service

# resume — the wrapper reads the checkpoint and continues the same clock
systemctl --user start keeper-headstart.service
```

| Action | What happens to the clock |
| --- | --- |
| `stop` | **nothing.** The end is `startedAt + durationMs`, fixed in the checkpoint. Paused time is spent, not banked: 64.1 h left before a pause is 60.1 h left after a 4 h pause |
| `start` | resumes with `--resume`; the journal gets a `resume` line whose `gapMinutes` is the pause |
| `restart` | stop then start; safe, because the lock admits exactly one writer |
| `Ctrl-C` in a foreground `npm run headstart:go` | pauses the current chunk, does not start another; re-running continues |
| `kill -9` | **not safe.** No save, no lock release. You lose at most one sweep (the state is written every sweep) but you leave the lock, which the next start clears after checking the pid |

A chunk boundary is a pause: `headstart-go.mjs` sends `SIGTERM` at four hours,
the chunk saves and exits 0, and the wrapper starts the next one. Nothing to do.

### Closing a blind event feed

The runner reads `Liquidated` logs in fixed windows of at most **2 000 blocks**,
halves a window the endpoint refuses, and never advances the cursor past a block
it did not read. A backlog therefore closes on its own once the unit runs this
code — 52 windows for the 103 350-block hole below, seconds of wall time. Run:

```bash
# 1. stop: the chunk saves and releases the lock
systemctl --user stop keeper-headstart.service

# 2. the fix — no new dependencies, so no install step (package-lock.json is unchanged)
cd /home/jeffrey/aave-keeper-base && git pull --ff-only && git log --oneline -1

# 3. start: the wrapper resumes the same clock; the first sweep starts the backfill
systemctl --user start keeper-headstart.service
```

Watch the backlog close — one line every 5 s, `Ctrl-C` to stop:

```bash
cd /home/jeffrey/aave-keeper-base && while true; do node -e '
const fs = require("fs");
const s = JSON.parse(fs.readFileSync("logs/headstart-state.json", "utf8"));
const c = s.counters;
console.log(new Date().toISOString(), "backlog", c.backlogBlocks, "unread", c.unreadBlocks, "readErrors", c.readErrors, "cursor", s.cursor);
'; sleep 5; done
```

Right after the start the summary reads `unknown` — the old checkpoint never
counted its feed — then `catching-up` once the first pass has measured it. Neither
is a fault; only `blind` is.

**Closed** means `backlog` under 2 000 and still falling, `unread` 0, and the
summary saying so:

```bash
cd /home/jeffrey/aave-keeper-base && node -e 'const m=require("./logs/headstart-summary.json");console.log(m.coverage, "-", m.coverageNote)'
# current - the event feed is 41 blocks behind head; the window is still being read
```

If `backlog` does not fall within ten minutes, the endpoint is not serving even
the halved width. The journal says what it did serve, and how far behind the
window still is:

```bash
grep -E '"kind":"(window|behind)"' logs/headstart.jsonl | tail -5
```

A `window` line with `blocks: 1` and a `behind` line that repeats every five
minutes means single-block queries are refused too: move `BASE_RPC_URL`, restart,
and record the blind span in the incident log. Do not delete the checkpoint to
make the warning go away — that starts a new 72-hour window and throws away every
observation already recorded.

## 4. Never, while the window is live

Each of these destroys the result rather than delaying it.

- **`rm logs/headstart-state.json`.** The next start is a *new* 72-hour window
  from that moment: `startedAt` resets, counters reset, and the summary becomes a
  fresh count wearing the old journal's history. There is no way to recover the
  elapsed window afterwards.
- **Starting a second writer.** Two chunks advance the same `cursor` and write
  the same counters: events double-count or vanish, and the checkpoint becomes
  whichever process saved last. The lock exists for this (`A chunk is already
  running (pid …)`); do not delete it while that pid is alive.
- **Editing `logs/headstart.jsonl` by hand.** It is append-only evidence *and*
  the dedupe source (`seenLiquidations` keys on `tx:user`). Remove a line and its
  liquidation is counted again on replay; add one and an event that never
  happened is graded. The journal is the only record that the observation
  existed at that block.
- **Changing the watched set by hand.** `rank()` re-selects the 200 closest
  positions every 15 minutes — that churn is by design. Hand-editing
  `state.watchlist` or seeding borrowers mid-window changes the denominator:
  positions added late can only grade `not-watched` before their addition and
  inflate `early` after it, so the verdicts stop being comparable across the
  window.
- **Changing what "small" means.** `smallEvents` is decided per event by
  `policy.maxDebtToCoverUsd`. Editing `policy.json` mid-window silently redefines
  the numerator the kill criterion is measured on.
- **`--hours` on a hand-run resume.** `npm run headstart -- --hours 72 --resume`
  re-anchors the *end* to now + 72 h for that chunk and rewrites `durationMs`.
  The unit always passes `--hours 72` with `--resume`, which keeps the saved
  duration; a hand-run with a different number does not.

## 5. The decision point

At `finishedAt`, read the file the run exists to produce:

```bash
cd /home/jeffrey/aave-keeper-base && cat logs/headstart-summary.json
```

| Field | What it decides |
| --- | --- |
| `byVerdictSmall.early` | **the number that matters.** Small (≤ `$2,500`) liquidations where a sweep priced the position as liquidatable at a block strictly before the winning transaction |
| `byVerdictSmall["same-block"]` | tied: priced at the same block, so latency neither won nor lost |
| `byVerdictSmall.missed` | the position was watching, but first seen after the liquidation — too slow |
| `byVerdictSmall["not-watched"]` | never in the measured 200 — a coverage miss, not a speed miss |
| `leadMs` | median/best millisecond head start over the `early` events; `null` means none |
| `events` / `smallEvents` | whether the window contained enough liquidations to judge at all |
| `coverage` / `coverageNote` | whether the window is evidence at all: `complete`, `current`, `catching-up`, `blind`, or `unknown` (a checkpoint from before the windowed reader, whose zeros are unmeasured, not current) |
| `blindAtFinish`, `unreadBlocks`, `maxBacklogBlocks` | the size of the hole, in blocks — multiply by 200 ms for chain time |
| `readErrors`, and any `resume` gaps | how much of the window was blind |

**Read `coverage` first.** If it is not `complete` or `current`, nothing below
applies: the window is a partial measurement and must be reported with its blind
span. A finished 72 hours with `events: 0` and `coverage: blind` says the feed was
dark — not that there were no opportunities.

**Kill criterion, written before the run** (`docs/PROFIT-OPTIONS.md`): *if the
keeper is first on **none** of the small (`$2,500`-capped) events in 72 hours,
stop. Do not buy a websocket endpoint, do not deploy, keep the $10.*

| Outcome | Do |
| --- | --- |
| `byVerdictSmall.early > 0` | the latency question is answered *yes*. Next step in order: a subscription RPC, then a re-cut hot path — not more capital. `leadMs` says how much head start the fast path actually buys |
| `early == 0`, `missed > 0` | the positions were seen but too late: the problem is sweep latency, not coverage. Do not spend |
| `early == 0`, `not-watched` dominates | coverage, not speed: the measured set missed the events. Rerunning with a wider watchlist is a different measurement, not a fix |
| `smallEvents` is a handful | nothing is decided either way. Say so; a 72-hour window with three small liquidations cannot separate speed from luck |
| `events == 0`, `coverage` `complete`/`current` | the window was read and measured nothing: no small liquidation happened in 72 hours. Check the `resume` gaps before believing it |
| `events == 0`, `coverage` `blind`/`catching-up` | **not a result.** Some of the window was never read; `events: 0` counts only what was. Close the backlog (§3) or report the hole with its span — never as "no opportunities" |

Either way the answer goes into `docs/PROFIT-AUDIT-REAL.md` or the incident log
with the window's dates, and the summary is copied off the host before the next
run overwrites it.

## 6. Alerts worth a phone

Only these six. Everything else is a dashboard line.

| Alert | Threshold | Level |
| --- | --- | --- |
| No sweep | no `sweep` line in `logs/headstart.jsonl` for 10 min while `finishedAt` is null | page |
| Cursor frozen | `cursor` unchanged across two checks 15 min apart **and** `backlogBlocks` unchanged | page |
| Unit down with time left | `systemctl --user is-active` != `active` and `finishedAt` null and `remainingMinutes > 0` | page |
| Disk | the volume holding `/home/jeffrey` above 85 % | page |
| Endpoint refusing | > 60 `log query failed` in 10 min **and** `cursor` unchanged | warn |
| Window complete | `finishedAt` set | one-shot info |

Not worth a phone: `readErrors` on its own, `ageMs` spikes, `unhealthy: 0` (that
is the normal case), chunk boundaries, and anything the journal already says on
the next tick.

## 7. The live keeper shares this host

This runbook is the measurement's; the keeper itself is in
[RUNBOOK.md](RUNBOOK.md). Four facts cross over, and each one refuses rather than
warns.

| Fact | What it means here | What to do |
| --- | --- | --- |
| Live mode needs an alert channel | `DRY_RUN=false` with no `ALERT_WEBHOOK_URL` and no Telegram pair exits 1 before it watches anything | Set the channel where the keeper reads its environment. The measurement's alerts and the keeper's land in the same place, which is the point |
| One keeper per host | the keeper holds `state/keeper.lock`; a second process is refused by pid | `cat state/keeper.lock` names the holder. A SIGTERM stop closes the WebSocket RPC socket and the process exits when the current pass ends, which releases the lock; wait until `pgrep` shows the old process is gone before starting the next keeper. A lock left by a SIGKILL is taken over on the next start, so a crash never needs a file deleted by hand |
| The contract's profit floor is read, not configured | the keeper reads `minProfitBps()` at start and on every discovery refresh; when `PROFIT_FLOOR_BPS` is unset it adopts the chain value (preflight uses the same rule), and when it is set live refuses to start on a mismatch (repo default 1 bps) | `keeper starting` logs `profitFloorBps`, `contractProfitFloorBps` and `keeperProfitFloorBps`. The unit is a share of the debt repaid: at 1 bps a 5% bonus clears, and v1's 500 bps of seized value was a different unit |
| A six-hourly alive alert | the keeper tells the channel the pass count, watchlist size and repaid-today | Silence for six hours while `systemctl --user is-active` says `active` is a symptom, not a quiet market: read the journal before trusting the status |

The measurement and the keeper share `state/` and `logs/` but not a lock:
`logs/headstart.lock` and `state/keeper.lock` are separate, so starting or
pausing one never pauses the other. Both write their own state file, and neither
reads the other's.

## 8. Replay and direction, on this host

A liquidation only partly closes a position, so the borrower we just liquidated
is often still liquidatable in the next block. **Replay** exists to take that
second slice without waiting for a sweep: a confirmed win keeps its route hot for
five minutes, and every tick re-reads that one account, rebuilds the bid from a
fresh base fee and re-checks both caps. Nothing is cached and nothing is
re-signed from the old quote.

It stops the moment the trade stops paying, and the stop is a log line too:

| Stop | What you see | What it means |
| --- | --- | --- |
| Net under the policy floor | `replay stopped (floor)` | The bonus no longer covers gas and slippage; the route is dropped |
| Cap hit | `replay stopped (cap)`, rule `maxGasUsd` or `maxDailyGasUsd` | The signed worst case would breach a limit. The day's budget wins |
| One revert | `replay stopped (backoff)`, then a retry after 2 s | Ten Base blocks for the state to change. The route is kept |
| Two reverts | route removed; the second is `revertedTwice` | No third attempt: each one is a signed transaction that burns gas |
| Quote moved against us | `replay stopped (quoteMoved)` | The re-quote is more than 5 % worse than the win. That is a different trade |
| Route expires | route removed after `REPLAY_TTL_MS` (5 min) | A hot route is a claim about the next few blocks, not the position |

The hot list holds at most eight routes. It lives in the keeper process, not in
a file, so replay cannot become a second writer spending the same daily budget —
the keeper already holds `state/keeper.lock`.

**Direction.** A position can be liquidated either way round, and the two are not
symmetric. Every pair is now priced by net after costs and ranked, and the outcome
of each send is recorded per direction in `state/directions.json`:

| Field | Meaning |
| --- | --- |
| `wins`, `misses` | Confirmed liquidations, and sends that reverted or lost the race |
| `netSamples` | The last twenty winning nets, for a median that follows the market |

A direction with three misses and no win stops being tried; one win reopens it.
The file is pruned on every write: entries older than seven days are dropped, the
book is capped at 200 directions, and each entry keeps only its last twenty nets.
It is runtime state, like the daily budget — never committed, and safe to delete
(it is relearned).

What replay does **not** do is lift a limit. Since 7 December 2026 the caps are
15 gwei of tip, $60 of gas per trade and $300 a day, and the keeper bids the
observed shelf rather than a constant. A replay therefore reaches the contested
slice when the shelf is inside those ceilings and the route's own net still clears
the floor after worst-case gas; on a thin route the same shelf is clamped to about
4 gwei and the replay loses. The caps were raised; the floor was not.

## 9. The Supabase mirror over endpoints

The Postgres mirror (`npm run db:migrate`, `npm run db:sync`) needs a database
connection. The same mirror also runs over Supabase's own endpoints, for a host
that can reach 443 and nothing else:

| Command | What it does |
| --- | --- |
| `npm run supabase:check` | Read-only: verifies the chain and prints what it would send |
| `npm run supabase:sync` | Inserts the audit lines, executions, fee-ledger rows, cursor and a policy snapshot |
| `npm run supabase:sync -- --archive` | Also uploads the audit file to the `keeper-audit-archives` bucket |

It needs `SUPABASE_URL` (the https origin) and one of `SUPABASE_SERVICE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_KEY` in the secret store. The keeper's
shared log row (`src/loop.ts`) uses `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL`,
with one of `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_KEY`.
`SUPABASE_KEEPER_SCHEMA` optionally names the PostgREST schema (default
`keeper`). The key is never printed, and a response that echoes it is redacted
before it reaches a log.

What the project side provides, applied once as a tracked migration:

- `keeper` is added to the exposed schemas alongside `public, storage,
  graphql_public`, so PostgREST serves it. Every request names the schema with
  `Content-Profile`/`Accept-Profile: keeper`; without that header the write
  resolves to `public`.
- `keeper.executions` and `keeper.audit_lines` are in the `supabase_realtime`
  publication, so a dashboard can subscribe to new liquidations as they land.
- `keeper-audit-archives` is a private bucket: the archive object is uploaded
  once per digest and never overwritten (`x-upsert: false`), so a second upload
  of the same name is a conflict, not a silent replacement.
- `service_role` is granted usage on the schema and select/insert/update on its
  tables. `anon` and `authenticated` stay revoked, and RLS stays on.

The rules are the ones in `src/db.ts`, and they are the same functions: the whole
chain verifies before anything is sent, a mirror cursor the local file no longer
contains is a refusal, and inserts use `resolution=ignore-duplicates` so a
re-run cannot rewrite history. The sync also writes each complete successful
trade's `gas` and `flash_loan_fee` rows to `public.fee_ledger`; a failed write
throws and exits non-zero before the cursor moves.

The keeper also writes those fee-ledger rows automatically after each confirmed
successful trade through `writeSendFeeLedger` in `src/fee-ledger.ts`. A failed
write is logged and alerted and never throws into the send path or stops a
liquidation; `npm run supabase:sync` is the idempotent retry and backfill for a
missed row. The live trigger on insert calls `public.tg_notify_fee()`
(`db/public-fee-ledger.sql`), which calls `public.notify_push(text, text, text)`
(`db/public-notify-push.sql`). Apply `db/public-notify-push.sql` before
`db/public-fee-ledger.sql`; the fee-ledger DDL fails loudly when the notify
function is missing. The mirror tables are still written only by the manual
sync, so a Supabase mirror outage cannot stop a liquidation.

## The three that will bite this week

1. **A blind event feed that looks like a quiet one.** One `eth_getLogs` call
   used to cover `cursor → head`; the endpoint refuses wide ranges, so the feed
   went dark and every retry reused the same `from` block. The checkpoint this
   runbook was written against sat at `66 991 275` while head reached
   `67 094 625` — 103 350 blocks, 5.7 hours of chain, 3 674 `log query failed`,
   and `events: 0`. That range is now read in ≤2 000-block windows, the cursor
   cannot pass an unread block, and a lag closes instead of festering. The
   residual risk is an endpoint refusing even the halved width: watch
   `unreadBlocks` and the `window` journal line.
2. **A four-hour chunk boundary or a reboot leaves the unit down**, because
   `Restart=on-failure` covers crashes and not reboots, and boot on a non-lingering
   user manager does not start it at all. Confirm with
   `systemctl --user is-enabled keeper-headstart.service` and
   `loginctl show-user jeffrey -p Linger`.
3. **The window ends with `events: 0`** — the checkpoint at hand shows zero
   after 876 sweeps — and a zero is ambiguous between "no small liquidations
   happened" and "the event feed was blind". Confirm which with `coverage` in
   the summary, then `lag` and the `resume` gaps, before recording a result.

Every morning, the one command:

```bash
cd /home/jeffrey/aave-keeper-base && systemctl --user is-active keeper-headstart.service && node -e '
const fs = require("fs");
const s = JSON.parse(fs.readFileSync("logs/headstart-state.json", "utf8"));
const m = JSON.parse(fs.readFileSync("logs/headstart-summary.json", "utf8"));
const rows = fs.readFileSync("logs/headstart.jsonl", "utf8").trim().split("\n").filter((l) => l.includes("\"kind\":\"sweep\""));
const last = rows.length ? JSON.parse(rows[rows.length - 1]) : undefined;
console.log("sweeps", s.counters.sweeps, "watched", s.counters.watched, "readErrors", s.counters.readErrors);
console.log("coverage", m.coverage || "?", "backlog", s.counters.backlogBlocks ?? "?", "worst", s.counters.maxBacklogBlocks ?? "?", "unread", s.counters.unreadBlocks ?? 0);
console.log("last sweep", last ? Math.round((Date.now() - Date.parse(last.t)) / 1000) + " s ago" : "NEVER");
console.log("cursor", s.cursor, "head", last ? last.block : "?", "lag", last ? last.block - Number(s.cursor) : "?", "blocks");
console.log("events", m.events, "small", m.smallEvents, JSON.stringify(m.byVerdictSmall));
console.log("endsAt", m.endsAt, "remaining", m.remainingMinutes, "min", "finishedAt", s.finishedAt);
'
```

Read it in one order: **`coverage` `current`/`complete`, `lag` small, `last sweep` under 15 s, `finishedAt` null.**
Anything else, go to §2.
