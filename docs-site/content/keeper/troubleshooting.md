## Start with the gate message

Every gate names the file, line and rule it applied. Read the first error line, not the last. Fix the cause, not the gate. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)

## Quick checks

| Symptom | What to do | Source |
| --- | --- | --- |
| Setup is unclear | `npm run status`, then `keeper status` on a phone | `README.md`, `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| Live mode is refused | Run `npm run ready` and read the first `FAIL` row. The operator key, operator balance and webhook pair are common causes | `README.md`, `docs/PHONE-COMPLETE-STEPS.md`, read 2026-12-25 22:06 PST |
| Keeper seems down | `npm run keeper:alive`; a stale or missing heartbeat prints `FAILED:` | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| A send failed | Read `docs/TROUBLESHOOTING.md` and `docs/ERRORS.md`; a failed read is reported as a failure | `docs/TROUBLESHOOTING.md`, read 2026-12-25 22:06 PST |
| The same setting exists twice | Delete every copy but one. The keeper refuses to guess between two values | `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST |
| Phone command says `Missing script` | You are in the wrong folder. `cd` to the project folder first | `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST |
| A route has no liquidity | The live liquidity guard refuses it and names the pool and block | `AGENTS.md`, read 2026-12-25 22:06 PST |

## The five-phase method

When a gate is green and the behaviour is still wrong, use `docs/TROUBLESHOOTING.md`: define the symptom as a measurement, capture evidence before changing it, find the layer, fix inside a small area, then close both the failure gap and the detection gap. (Source: `docs/TROUBLESHOOTING.md`, read 2026-12-25 22:06 PST.)

## Where the records are

- `docs/INCIDENTS.md` for real defects and their guards.
- `docs/KNOWN-ERRORS.md` for the known-error ledger.
- `docs/TEST-RED-PROOFS.md` for guard proofs.
- `docs/STATUS.md` for the generated plain status page.

(Source: `docs/INDEX.md`, read 2026-12-25 22:06 PST.)
