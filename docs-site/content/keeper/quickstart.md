## What you need

- Node.js 20.6 or newer (`package.json` `engines`; read 2026-12-25 22:06 PST).
- The repository code and its dependencies: `npm ci`.
- A private secret file, never committed and never printed. Use `npm run env:init` to create the template files. (Source: `docs/GETTING-STARTED.md`, `docs/KEYS.md`, read 2026-12-25 22:06 PST.)

## Short path to a dry run

A dry run reads chain data and prints what it would do. It signs and sends nothing.

```bash
git clone https://github.com/vinnieboy707/aave-keeper-base.git
cd aave-keeper-base
npm ci
npm run env:init
```

Put your settings in `~/.config/aave-keeper/secrets.env` or the project `.env`. `DRY_RUN=true` is required at boot; a missing value stops the keeper and names it. Do not put the same setting in two places with different values: the keeper refuses to start and shows both copies. (Source: `README.md`, `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST.)

Then check and run one practice pass:

```bash
npm run ready
DRY_RUN=true npm run once
```

`npm run ready` runs the config check, key check and a read-only preflight. It sends no money and may send one test alert. `npm run once` reads the chain, prices borrowers and signs nothing. (Source: `README.md`, `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST.)

## The working commands

| Command | What it does | Source |
| --- | --- | --- |
| `npm run status` | Shows the current setup and what is missing | `README.md`, read 2026-12-25 22:06 PST |
| `npm run ready` | Checks whether everything is ready for real money | `README.md`, read 2026-12-25 22:06 PST |
| `npm run once` | One practice pass; sends nothing when `DRY_RUN=true` | `README.md`, read 2026-12-25 22:06 PST |
| `npm run keeper:alive` | Read-only liveness check: process, heartbeat time and age | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `npm run verify` | The full gate: types, contract build, tests and every check | `package.json`, `AGENTS.md`, read 2026-12-25 22:06 PST |

## A trap to know

Run every command from the project folder, not from your home folder on a phone. The home folder can hold another `package.json` and answer with `Missing script`. (Source: `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

No live send was made to write this page. Live readiness must be checked on the machine that will sign, because it depends on the key, the operator balance and the current chain state. (Source: `README.md`, `docs/READINESS.md`, read 2026-12-25 22:06 PST.)
