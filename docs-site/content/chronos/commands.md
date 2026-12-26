## How to read this page

This is every `chronos` command in the console's generated command reference. The table is copied into this site from `ingest/chronos-console/docs/COMMANDS.md` at repository commit `9d41edd` (read 2026-12-25 22:06 PST). Each description is the repository's own text. (Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Finished |
| 1 | Stopped safely (cancelled, nothing to do, or a check failed); nothing was sent unless the output says so |
| 2 | Needs setup first (no `.env`, missing settings, integrity check failed) |
| 75 | The engine asked its service manager to restart it |
| 78 | Setup blocked: a raw signing key in the environment, a bad seal or bad settings. Service managers must not restart on 78 |

(Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)

## Every chronos command

The table below is generated from the saved command snapshot at build time. (Source: `ingest/chronos-console/docs/COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)
