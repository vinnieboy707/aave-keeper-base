## The server side

Engines report to Supabase: heartbeats, opportunities, shadow runs, executions and verified balances. The portal is a static site that reads Supabase with your sign-in. (Source: `ingest/chronos-console/docs/API.md`, `ARCHITECTURE.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Routes and access

The server API page lists who may call what and the routes: function `ingest`, `decisions`, `release` and the project loop. Supabase row-level security makes every table owner-only. A device sends signed rows; the function checks the device key, approval and the 60-second window. (Source: `ingest/chronos-console/docs/API.md`, `SECURITY.md`, read 2026-12-25 22:06 PST.)

## The database

The database section of `docs/API.md` lists the tables, the project loop and income records. The loop event table `public.project_events` accepts signed events from projects. A device speaks for one project. Another program enrols a device and signs loop events with its own key. (Source: `ingest/chronos-console/docs/API.md`, read 2026-12-25 22:06 PST.)

## The project loop

The keeper in aave-keeper-base joins the Chronos hub as project `keeper`, signs calls with its own Ed25519 device key, and reads instructions. This console is the hub side of that path. (Source: `ingest/chronos-console/docs/API.md`; `docs/LOOP.md` in aave-keeper-base, read 2026-12-25 22:06 PST.)

## Checking it live

`chronos verify-real` checks the release service and its database grants among its real counterparts. `chronos connections` probes every connection and integration live and prints names only. (Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `chronos bundle-functions` | Builds one deployable file per edge function with `auth.ts` inlined | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos migrate` | Applies the tracked AI monitor migration, or prints it | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos handoff` | Files a handoff report, refused when it holds a secret | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos connections` | Probes every integration live, read-only | `COMMANDS.md`, read 2026-12-25 22:06 PST |

## What this page does not claim

This docs task did not call the Supabase project or deploy the server. The API page in the repository is the source of truth for routes and grants. (Source: `ingest/chronos-console/docs/API.md`, read 2026-12-25 22:06 PST.)
