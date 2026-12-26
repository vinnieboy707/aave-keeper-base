## Start with doctor and assist

| Command | What it does | Source |
| --- | --- | --- |
| `chronos doctor` | Checks settings, policies, nodes and services | `ingest/chronos-console/docs/COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST |
| `chronos assist [Q]` | Finds every problem, says what is fixed automatically and what needs you; answers a question. `--fix` runs safe fixes, each verified | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos logs [n]` | Every device log in one view; exit 1 when a tail holds an error | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos watch-logs` | One review of logs and portal: incidents, heartbeat, stuck queue, errors, stale narration | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos cadence` | Real gap between scans and waits for a long gap | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos beat` | Newest heartbeat row and its age; exit 1 when older than `--stale-min` (default 5) | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos verify` | Code against its integrity seal | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos session` | Every-session hygiene: seal, docs, env names and tree | `COMMANDS.md`, read 2026-12-25 22:06 PST |

## Automatic resolution

`docs/OPERATIONS.md` describes the automatic resolution path: incidents from detected problems and error lines, researched fixes tried in order and never repeated, an AI agent limited to allowlisted actions, escalation with steps and crash-loop safe mode. `chronos assist` gives the same knowledge on the command line. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)

## Common causes

- **`chronos beat` exits 1:** the engine is not running, or it cannot reach the Supabase project. Start it with `chronos phone` and check again.
- **HTTP 401 from Supabase:** the key is wrong for that header. Use the `sb_secret_` key.
- **Exit 2:** setup is incomplete. Run `chronos doctor` and `chronos setup`.
- **Exit 78:** setup is blocked by a raw signing key in the environment, a bad seal or bad settings.

(Source: `ingest/chronos-console/docs/OPERATIONS.md`, `COMMANDS.md`, read 2026-12-25 22:06 PST.)

## Rollback and incident response

The steps are in `docs/OPERATIONS.md` sections Rollback and Incident response. Contract changes are never automatic. (Source: `ingest/chronos-console/docs/OPERATIONS.md`, read 2026-12-25 22:06 PST.)
