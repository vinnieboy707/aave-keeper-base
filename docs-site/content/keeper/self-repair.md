## What self-repair does

The keeper watches its own health with five rules. Each rule has a trigger, an action and an off switch. Repair actions are logged to the shared event log as `self_repair` rows. (Source: `docs/SELF-REPAIR.md`, `docs/LOOP.md`, read 2026-12-25 22:06 PST.)

## Run it

| Command | What it does | Source |
| --- | --- | --- |
| `npm run repair` | Reports what the repair rules see | `package.json`, read 2026-12-25 22:06 PST |
| `npm run repair -- --execute` | Runs the permitted repair actions and records evidence | `docs/LOOP.md`, read 2026-12-25 22:06 PST |
| `npm run keeper:alive` | Read-only liveness check | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |

## Death loops

A repeated failure must not loop forever. The code has death-loop breakers, a swap pause and loud past-auto-heal reports. A past-auto-heal draft is written under `reports/` and is never sent automatically. (Source: `AGENTS.md`, `docs/SELF-REPAIR.md`, `src/past-auto-heal.ts`, read 2026-12-25 22:06 PST.)

## What it will not do

- It does not sign, send or move money.
- It does not hide a failure as zero.
- It does not fix a problem that needs an owner key or a new contract.
- Some repairs stay blocked and are listed as blocked in `docs/SELF-REPAIR.md`.

(Source: `docs/SELF-REPAIR.md`, read 2026-12-25 22:06 PST.)

## The state files

Repair state lives in runtime files, not in the repository. The keeper reads those files at start and writes them on each pass. Removing a state file resets that rule's memory, not the chain state. (Source: `docs/SELF-REPAIR.md`, read 2026-12-25 22:06 PST.)
