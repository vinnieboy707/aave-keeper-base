# The timeline, and the laws that keep it in order

Timing in this system is not a schedule, it is a dependency graph with two
clocks. The **project clock** runs in minutes to weeks: a green tree becoming a
funded, deployed, observed keeper. The **contest clock** runs in milliseconds:
one liquidation, from the tick that notices it to the transaction that takes it.
Everything in between is a rule about what may run before what.

Both clocks are data, not prose: `src/activation.ts` owns the ramp,
`src/competition.ts` owns the latency budget, and `src/timeline.ts` holds the
laws that relate them. `npm run timeline` prints both clocks against the
configured values; `npm run timeline -- --check` fails the build when anything
would fire out of order.

## The six ordering laws

| Law | What it prevents | Enforced by |
| --- | --- | --- |
| A step may only require steps that run before it | A step waiting on something later in the plan | `checkTimeline()` |
| The six phases appear once each, in order | A fund step after a deploy step, or a phase that silently empties | `checkTimeline()` |
| Step ids are unique | State from a run attributed to two steps | `checkTimeline()` |
| Every failure code names a playbook that exists | A step failing into no written answer | `checkTimeline()` |
| Every step has a command, a trigger and a proof sentence | A step that cannot be run or cannot be checked | `checkTimeline()` |
| The send path covers every budgeted stage once, in order | A read after the signature, or a broadcast that skips the bid | `checkTimeline()` |

Two more laws live in the loop gate, because they are about references rather
than about order: every step is described in `docs/ACTIVATION.md`, and every
playbook is named by a step or by a document (`npm run check:loops`).

## The project clock

Measured from the plan itself, not from a guess about how long people take. The
estimate column is the plan's own per-step estimate; the wall clock is what the
burn-in adds on top.

| Phase | Plan time | Steps | What proves the phase is done |
| --- | --- | --- | --- |
| Prove the tree | 7 min | `gates`, `policy` | `npm run verify` exits 0; the policy digest prints |
| Readiness | 3 min | `config`, `preflight` | `.env.example` and the code agree; every check in `scripts/preflight.ts` runs, each with its own name |
| Fund | 30 min | `fund` | both addresses above their floors, read from Base |
| Deploy and verify | 27 min | `deploy`, `source`, `operator` | address, owner, operator, verified bytecode, wiring read back |
| Observe, mirror, alert | 33 min | `alerts`, `mirror`, `sync`, `monitor`, `dryrun` | one alert channel, the seven tables in `db/schema.sql`, a mirrored chain, findings, a real dry pass |
| Live, then trusted | 8.0 d | `burnin24`, `live`, `burnin7` | 24 h dry, then 7 days with no unrecorded failure |

About **1 hour 40 of work** plus **8 days of burn-in**. The burn-in is not
slack: it is the only evidence that a keeper behaves when nothing is happening,
and it cannot be compressed by writing more code.

### What must be true before each phase starts

- **Prove** starts at `git status` clean. A dirty tree is not a baseline.
- **Readiness** starts only after the gates pass: a readiness check on an
  unproven tree reports on the wrong binary.
- **Fund** starts only when the preflight names a shortfall. Funding before the
  preflight is capital committed to an unverified configuration.
- **Deploy** starts only when the owner is funded. Deploying from an empty key
  spends gas to fail.
- **Observe** starts only when the contract is wired and the operator is
  authorised: an alert channel with nothing to alert about is decoration.
- **Live** starts only after 24 hours of dry passes, the operator authorised and
  the channel proven. Any one of those missing keeps it a dry run — which is the
  honest state to be in.

## The contest clock

One liquidation, in the order it must run. The budget is a **target per stage**,
set by policy, not a measurement: `src/competition.ts` holds the numbers and
`npm run timeline -- --check` compares them against `POLL_MS` and `ARM_TTL_MS`.

| Cumulative | Stage | Target | Owner | What proves it ran |
| --- | --- | --- | --- | --- |
| 200 ms | detect | 200 ms | `src/keeper.ts` | a hot-tick read of a watchlisted account |
| 290 ms | account | 90 ms | `src/market.ts` | `accountData` returns a health factor below 1 |
| 460 ms | assess | 170 ms | `src/market.ts` | one Multicall3 scan prices the repay and the seize |
| 465 ms | decide | 5 ms | `src/policy.ts` | `evaluate()` returns allow with a rule-by-rule trace |
| 595 ms | bid | 130 ms | `src/gas-bid.ts` | a bid that clears the profit floor at its worst case |
| 715 ms | sign | 120 ms | `src/prepared.ts` | a signed transaction whose digest is fixed at signing |
| 805 ms | broadcast | 90 ms | `src/execute.ts` | a transaction hash, before any receipt is awaited |

**805 ms against a 2,000 ms Base block**, leaving 1,195 ms of headroom. A send
that lands inside that window competes in the block where the position became
liquidatable; one that does not waits a block and loses to anyone who did.

Three things are deliberately *off* this path, because they cost more than they
win there:

- **Confirmation.** The receipt arrives in `keeper.confirm`, after the tick has
  moved on. Waiting for it would stall the watchlist for a block or more.
- **The swap route.** `swapPathFor` caches for five minutes and is read at arm
  time. On the fast path it is already inside the signed calldata.
- **The simulation.** An armed payload skips it; the contract's owner-set,
  oracle-priced profit floor is what protects the trade instead.

## The ordering audit

Run against the code as committed. These are the checks, not the claims:

```text
npm run timeline -- --check   ordering laws + latency budget
npm run check:loops           every step documented, every playbook reachable
npm run activate -- --plan    the ramp, with the next step named
```

Result at this commit: **six laws hold, budget OK at 805/2000 ms, no open
loops**. Two ordering defects were found and fixed while writing the checks:

1. **The chase stop was global.** A race-loss streak raised the tip correctly,
   but a stop driven by that streak would have abandoned every position after
   two losses anywhere. The stop is now per position (`chase` in
   `src/keeper.ts`), and the ladder stays global.
2. **The armed payload was not checked against the read that triggered it.**
   `armedStillValid` now runs against the same assessment that decided to act,
   so an expired payload, a recovered position or a shrunken debt drops the
   payload instead of sending it.

## Playbooks, mapped to the ramp

Every step names the playbook that handles its failure. Three codes are raised
outside the ramp because they happen at startup rather than at a step:

| Step | Failure code |
| --- | --- |
| `gates` | `gate_failed` |
| `policy` | `policy_refusal` |
| `config` | `secret_missing` |
| `preflight` | `insufficient_gas` |
| `fund` | `insufficient_gas` |
| `deploy` | `contract_missing` |
| `source` | `contract_missing` |
| `operator` | `operator_not_authorised` |
| `alerts` | `alert_channel_missing` |
| `mirror` | `db_unreachable` |
| `sync` | `db_unreachable` |
| `monitor` | `db_unreachable` |
| `dryrun` | `rpc_unreachable` |
| `burnin24` | `audit_chain_broken` |
| `live` | `policy_refusal` |
| `burnin7` | `audit_chain_broken` |

Raised before any step, by startup or the signer: `secret_rejected` (a provider
refused the key), `wrong_chain` (the RPC is not Base 8453), `keystore_locked`
(the signer file would not decrypt). Each has a playbook in `src/playbooks.ts`
and is printed by `npm run telemetry` when it fires.

## Why this cannot go stale

A timeline document drifts the moment someone edits the plan. This one cannot:
the numbers are read from the modules that execute, the laws are checked by the
gate, and `npm run check:loops` fails when a new step, playbook or page is not
connected to the rest. Adding a step without documenting it, or a document
without linking it, fails `npm run verify` — which is the only kind of
"everything stays in the loop" that survives contact with a Tuesday.
