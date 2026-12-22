# Runbook: connections on one Supabase ledger

Project: `cgahfflzotplqsanetbb`. Source inventory `connections` has 39 rows.
Projects: aave-keeper-base, Honeycomb, chronos-console, chronos-arb-contracts,
property leads, honeycomb-research, cloud-brain and the relay.
Bus: `public.project_events` with `source_project`, `kind`, `payload`, `ts`.
Shared memory: `public.brain_memory`. Shared runbook: `public.shared_runbook`.
Rules: Honeycomb decides and dispatches; the keeper executes. Every win or loss
writes cause and lesson. An aggregator updates shared rules and indicators. Every
project reads them before acting and cites them. A check fails when a write is
never read or a read was never written. Map: `docs/SHARED-LEDGER.md`.
