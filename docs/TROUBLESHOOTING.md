# Advanced troubleshooting

[← docs map](INDEX.md)

The resolve loop in [AGENTS.md](../AGENTS.md) starts when a gate reports a
problem. This file starts when reality reports one and the gate is green: a unit
that only fails at stop, a measurement that goes quiet on a host, a loss line
with no explanation. That is advanced troubleshooting in the sense the aviation
syllabus uses — diagnosis beyond the published procedure, where there is no
decision tree, so the discipline replaces it.

The one sentence the rest of this page follows from: **a gate proves what it
asserts, not what it does not.**

## When this applies

- The behaviour is wrong and `npm run verify` exits 0.
- The failure exists only on the host: at boot, at stop, at 03:00, after a
  restart, under a signal.
- The evidence is a number that moved without an error: a missing sweep, a stale
  observation, a lead time, a mirror gap.
- A procedure in [RUNBOOK.md](RUNBOOK.md) did not produce the documented result.

If a gate is failing, use the resolve loop instead. Its first step — reproduce
the exact command and read the gate's own message — is faster than any of this.

## Phase 1 — Define the symptom as a measurement

"The keeper feels slow" is not a symptom. "Sweeps stopped at 344 and
`updatedAt` is 40 minutes old" is. Pick the instrument that can disagree with
you, run it once, and write the number, the command and the UTC time down before
touching anything.

| Question | Instrument | What "bad" looks like |
| --- | --- | --- |
| Is the measurement alive and honest? | `npm run status` | `updatedAt` far behind now, `finishedAt: null` on a finished window, skew over the policy bound, `readErrors` climbing |
| Is the keeper still writing its trail? | `npm run audit:verify -- --require` | MISSING or EMPTY, or a line that does not link; without `--require` an absent file passes vacuously |
| Is the process the one you think? | `systemctl is-active`, `journalctl -u keeper.service -n 50 --no-pager` | restarts you did not ask for, no start line, a `STOP` file you did not create |
| Is the money side intact? | `npm run balance` | signer below the `MIN_SIGNER_ETH` floor, a reserve the keeper holds that you cannot explain |
| Is the chain answering, and from where? | `npm run keys:check`, `npm run status` (`rpcHost`, `clockSkewMs`) | one endpoint down, all reads through one host, skew outside ±`TIMING.maxClockSkewMs` |
| Is the mirror current? | `npm run db:check` | a gap that grows between passes |
| Is the policy what you think? | `npm run policy:check` | a digest that does not match the one in the last start line |

Baselines are the point: the same command on a healthy day. A number with no
baseline is an anecdote.

## Phase 2 — Capture evidence before you disturb it

A restart destroys the only copy of the state that produced the failure. Copy
first, stop second, copy again.

```bash
incident="logs/incident-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$incident" && cp -a logs state "$incident"/
sha256sum logs/audit.jsonl logs/headstart-state.json 2>/dev/null | tee "$incident/DIGESTS"
touch STOP                  # graceful: the keeper checks it each tick
sleep 30                    # let the tick end and write its stop line
cp -a logs state "$incident/settled"/
```

Then, and only then, read. The settled copy is the one to reason from; the first
copy shows what was in flight.

Never: restart to "see whether it happens again" before copying; edit or delete
`logs/audit.jsonl` to make a check pass (`npm run audit:repair` seals a broken
chain whole and anchors it by SHA-256; `npm run audit:seal` is the sanctioned
way to retire a file, and it keeps the digest); or treat a `--require` pass on
an empty file as evidence that nothing happened.

## Phase 3 — Locate the layer before you name a cause

Seven layers, each with one instrument and one signature. Change one layer per
experiment; two changes at once and you have learned nothing when the symptom
moves.

| Layer | Instrument | Signature of a fault here |
| --- | --- | --- |
| Endpoint | `npm run keys:check`, `readErrors` in `npm run status` | every read fails, or one host answers for all of them |
| Process and host | `systemctl is-active`, `journalctl`, `ps` | unit restarting, no start line, lock file from a dead pid |
| Detection | `npm run telemetry`, `sweeps`/`watched` in `npm run status` | sweeps advance but `watched` is 0, or observations stop while reads succeed |
| Decision | the audit line for the decision, `npm run policy:check` | a deny or gate reason where you expected allow |
| Bid, sign, send | `src/gas-bid.ts` reasoning in the audit line, `src/execute.ts` outcomes | `sent` without an outcome, or a loss line every block |
| Measurement | `logs/headstart.jsonl` kinds and verdicts in `logs/headstart-summary.json` | events grading `missed` or `not-watched`, a long gap with no `resume` line |
| Dashboard | `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/` | 500, or 200 where you expected a redirect to login |

Rule: if two hypotheses predict the same next observation, the hypothesis is not
testable yet. Design the observation that separates them — a different signal, a
different layer, a different host — before changing the system.

## Phase 4 — Treat inside a blast radius

Read-only until the cause is a hypothesis worth changing the system for. Then
change a copy, never the thing that is still serving.

```bash
rm -rf /tmp/diag && mkdir -p /tmp/diag/state
cd /srv/keeper && cp -a package.json policy.json tsconfig.json tsconfig.scripts.json src scripts data /tmp/diag/
ln -s /srv/keeper/node_modules /tmp/diag/node_modules
cd /tmp/diag
DRY_RUN=true BASE_RPC_URL=https://base-rpc.publicnode.com SCAN_BLOCKS=20000 HEADSTART_CHUNK_MINUTES=240 node scripts/headstart-go.mjs
```

Each part is load-bearing: `policy.json` is required before any read, `data/`
carries the sanctions list, the `node_modules` symlink avoids a second install,
`SCAN_BLOCKS` keeps the first index quick, and a separate working directory gives
the copy its own `logs/` — the single-writer lock in `scripts/headstart.ts`
refuses a second chunk in the same directory, deliberately.

Fault injection is the part most procedures skip, and how the last real defect
in this tree was found. The signal is the experiment:

| Treatment | Simulates | What survives |
| --- | --- | --- |
| SIGTERM to the wrapper | `systemctl stop`, an orderly shutdown | the chunk pauses, saves the checkpoint, releases the lock |
| SIGKILL to wrapper and child | a host that dies, OOM, power loss | the checkpoint from the last save; the lock goes stale and the next start reclaims it |
| SIGTERM to the runner directly | starting the wrong entry point | nothing worth keeping: that path opens a new 72-hour window |

Never in the live directory: a second `headstart` (the lock is the guard, not a
suggestion), the keeper with a real key and `DRY_RUN=false`, `DASH_ALLOW_PUBLIC`,
or any command that deletes `logs/` or `state/`. Record what you changed, what
you observed, and how you restored it.

## Phase 5 — Close the failure gap and the detection gap

Finding the cause is half the job. The other half is why nothing told you.

1. **Failure gap:** a test that fails on the old behaviour. If it cannot be
   written, the cause is not understood yet.
2. **Detection gap:** if a program can check the rule, mechanise it —
   `controls.json` plus `npm run check:controls`, a pin in `criticality.json`, or
   a new assertion inside an existing gate. A rule that lives only in a doc is a
   rule that will be re-learned.
3. **Record:** money or security defects go in [INCIDENTS.md](INCIDENTS.md);
   procedure changes go in [RUNBOOK.md](RUNBOOK.md); the doc that described the
   old behaviour is corrected, not left for the next reader.
4. **Rerun the gate** with `npm run verify`, then commit what and why.

## Stop rules

- Two hypotheses contradicted by the same evidence: collect more, change nothing.
- Evidence contradicts the model: the model is wrong. The evidence does not owe
  you agreement.
- A fix without a failing-first test is a coincidence with good timing.
- Cannot reproduce it: say so, list what you tried, and do not call it fixed.
- A workaround that hides the symptom is a change to the gate, and this tree has
  exactly two honest exits (see [AGENTS.md](../AGENTS.md)).

## Worked example — the unit that passed every gate and would have failed at 03:00

`npm run verify` was green when `deploy/systemd/keeper-headstart.service` was
written. Nothing had failed; the failure was predicted by the contract.

- **Phase 1.** The symptom is a measurement that stops when the unit stops:
  `startedAt`, `finishedAt`, the lock, and the last sweep.
- **Phase 2.** Copy, `touch STOP`, copy again — on a disposable checkout, because
  the live measurement must not be touched.
- **Phase 3.** Layer: process and host. The unit's stop path, not the code's
  logic, was the suspect.
- **Phase 4.** SIGTERM to the wrapper, as systemd sends it. Result: the parent
  died, the chunk was orphaned, `logs/headstart.lock` stayed behind and would
  have raced the next start. SIGKILL had already been proven to resume correctly,
  which is exactly why only the orderly path could reveal this.
- **Phase 5.** `scripts/headstart-go.mjs` forwards SIGTERM as well as SIGINT,
  and `tests/deploy-units.test.ts` fails if that forwarding is removed. The
  fixed stop path was then re-run: paused line, child gone, lock removed,
  `startedAt` unchanged.

## What this method cannot do

- It cannot find a cause the code never recorded. If the branch has no log and
  no audit line, the first fix is the observation, not the guess.
- It cannot prove live protocol behaviour. That needs the fork suite:
  `FORK_RPC_URL=<endpoint> npm run test:fork`, which prints SKIPPED rather than
  PASS when the endpoint is absent.
- It cannot turn the build sandbox into a host. There is no systemd, no
  persistence and no uptime here; a unit's stop path can be driven, but its
  scheduling cannot.
