## Three projects, one ledger

Projects share one Supabase project. Honeycomb decides and dispatches council work. aave-keeper-base executes liquidations and proves the payout. chronos-console is the operator console and status view. (Source: `docs/SHARED-LEDGER.md`, read 2026-12-25 22:06 PST.)

| Project | Role | Status in the ledger map |
| --- | --- | --- |
| aave-keeper-base | Executes liquidations and proves payout | PARTIAL |
| Honeycomb | Decides and dispatches council work | PARTIAL |
| chronos-console | Operator console and status | NOT BUILT |
| chronos-arb-contracts | Arbitrage contracts | NOT BUILT |
| property leads | Property lead intake | NOT BUILT |
| honeycomb-research | Research and evidence | NOT BUILT |
| cloud-brain | AI brain, MCP and cron checks | PARTIAL |
| relay | Keeper webhook and status relay | PARTIAL |

(Source: `docs/SHARED-LEDGER.md`, read 2026-12-25 22:06 PST.)

## Shared tables

- Bus: `public.project_events` with `source_project`, `kind`, `payload`, `ts`.
- Memory: `public.brain_memory`.
- Runbook: `public.shared_runbook` through `npm run runbook:sync`.
- Learning: `public.shared_lessons`, `public.shared_rules`, `public.shared_indicators`, `public.shared_rule_citations`.
- Registry: `public.shared_project_registry`.

(Source: `docs/SHARED-LEDGER.md`, read 2026-12-25 22:06 PST.)

## Learn together

A lesson requires project, outcome win or loss, cause, lesson, source and Pacific read time. A blank cause or lesson is refused. An aggregator updates one shared rule per project, outcome and cause. A project that tries to act with no shared rule read gets `FAILED` from the citation call. `checkLedgerContract` fails when a write is never read or a read was never written. (Source: `docs/SHARED-LEDGER.md`, read 2026-12-25 22:06 PST.)

## The keeper event log and instructions

The keeper writes `heartbeat`, `fill`, `revert`, `stopped` and `self_repair` rows to `public.project_events`. It reads open instructions from `public.project_instructions`. `npm run loop` prints them; nothing acts on an instruction on this table path. (Source: `docs/LOOP.md`, read 2026-12-25 22:06 PST.)

## The Chronos hub path

The keeper can also join the Chronos hub loop as project `keeper`. It signs each call with its own Ed25519 device key. The hub files rows under the device's project. Two instructions may act: `halt` writes the STOP kill switch; `tune` with a knob and value checks the allowlist and its bound, then writes the tuning file. A money parameter is not in the allowlist. (Source: `docs/LOOP.md`, read 2026-12-25 22:06 PST.)

| Command | What it does | Source |
| --- | --- | --- |
| `npm run loop` | Reads and prints open instructions | `docs/LOOP.md`, read 2026-12-25 22:06 PST |
| `npm run loop -- --write` | Writes one real heartbeat and test rows, then reads them back; without a key it writes nothing | `docs/LOOP.md`, read 2026-12-25 22:06 PST |
| `npm run hub:enroll` | Makes the device key and prints the pairing code | `docs/LOOP.md`, read 2026-12-25 22:06 PST |
| `npm run hub:check` | Writes one signed mock row and reads instructions | `docs/LOOP.md`, read 2026-12-25 22:06 PST |
| `npm run runbook:sync` | Writes the shared runbook | `docs/SHARED-LEDGER.md`, read 2026-12-25 22:06 PST |

## Honest state

Seven of the eight shared tables from `db/shared_ledger_v1.sql` and `db/shared_runbook_v1.sql` are already live in Supabase project `cgahfflzotplqsanetbb`: `public.project_events` (31,154 rows), `public.shared_runbook` (9 rows), plus empty `shared_project_registry`, `shared_lessons`, `shared_rules`, `shared_indicators`, and `shared_rule_citations`. `public.brain_memory` is still missing until the owner applies `cloud-brain/schema/brain_memory.sql`, and `public.loop_projects` monitors `keeper` (0 rows in `project_events`) while the keeper writes `project_events` under `block_recovery`. `reconcileLedgerAndRelay` in `src/shared-ledger.ts` checks these mismatches offline against live snapshots. (Source: `docs/SHARED-LEDGER.md`, live Supabase read 2026-12-30 17:46-17:53 PST.)
