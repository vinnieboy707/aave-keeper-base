## The phone command

On a phone, the terminal app is Termux. The `keeper` command wraps the common steps, bakes the mainnet settings and prints plain words. `keeper start` always starts in dry run. `keeper live` is the only command that starts a live run. (Source: `docs/TERMUX.md`, read 2026-12-25 22:06 PST.)

| Command | What it does | Source |
| --- | --- | --- |
| `keeper help` | Lists every command and a hint for each situation | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper guide` | Opens the interactive menu; lists all choices in a pipe | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper status` | Shows keeper up or down, chain and block, commit, operator and why live is blocked. Read-only | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper start` | Starts the mainnet dry run in the background | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper stop` | Stops the running keeper | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper live` | Runs readiness and the operator balance check, then starts with `DRY_RUN=false` | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper rotate-operator` | Dry run by default; `--confirm` sends the operator change | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper allow-paths` | Dry run by default; `--confirm` sends the owner allowlist step | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper save-owner-keystore` | Saves the owner key as an encrypted keystore at mode 600 | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `keeper logs` | Shows the last 30 lines of the newest log; `keeper logs dry` or `keeper logs live` selects one | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |

`keeper` also has an `npm run keeper:command` script that invokes the same phone command wrapper from the project folder. (Source: `package.json`, `docs/TERMUX.md`, read 2026-12-25 22:06 PST.)

## What `keeper live` refuses

`keeper live` runs the readiness check with the baked environment. It refuses unless there is no `FAIL` row, the readiness line is exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)`, and the operator holds at least the signer floor (default 0.005 ETH). It then starts with `DRY_RUN=false`. Do not set `DRY_RUN=false` in a secret file or start live with `npm start`. (Source: `docs/TERMUX.md`, read 2026-12-25 22:06 PST.)

## Phone setup

1. Install the two packages and the keeper environment.
2. Get the code and stay in the exact project folder.
3. Run `npm ci` and write the secret file at mode 600.
4. Run `keeper help`, then `keeper status`.
5. Keep it running with the Termux boot scripts when needed.

Full steps and common errors are in `docs/TERMUX.md` and `docs/PHONE-COMPLETE-STEPS.md` (read 2026-12-25 22:06 PST).

## What this page does not claim

The sample output and readiness line in the repository are dated. Check `keeper status` on the phone for the live state; a value from this page is not a live readiness result. (Source: `docs/TERMUX.md`, `docs/READINESS.md`, read 2026-12-25 22:06 PST.)
