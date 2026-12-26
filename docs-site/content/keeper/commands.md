## How to read this page

Every script in `package.json` is listed below in one table. The first column is the exact command. The second column is what the script runs. The third column says whether the script runs inside `npm run verify` (the main gate) or is run by hand. (Source: `package.json`, `AGENTS.md`, read 2026-12-25 22:06 PST.)

## The main commands first

| Task | Command | Where to read more |
| --- | --- | --- |
| Check setup | `npm run status` | `docs/RUNBOOK.md` |
| Check readiness | `npm run ready` | `README.md` |
| One dry pass | `DRY_RUN=true npm run once` | `README.md` |
| Full gate | `npm run verify` | `AGENTS.md` |
| Phone wrapper | `keeper help` | Phone page in this site |
| Contract compile | `npm run compile:contract` | Contract page in this site |
| Phone liveness | `npm run keeper:alive` | `docs/TERMUX.md` |

(Source: `README.md`, `docs/TERMUX.md`, `AGENTS.md`, read 2026-12-25 22:06 PST.)

## Every package.json script

The table below is generated from `package.json` at build time. A long command is clipped with `…`; the full value is in `package.json`. The `verify` row shows the full gate chain. (Source: `package.json`, read 2026-12-25 22:06 PST.)
