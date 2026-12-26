## What this is

Honeycomb is the head of a group of connected projects. It reads state, scores it, holds the council, the ledger and the queue, and refuses or dispatches work. It is written in Python with the standard library. (Source: `vinnieboy707/honeycomb` `AGENTS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

There are two related repositories:

- **honeycomb** (commit `03765d7`): the head. It holds the council rules, the project contract, the execution queue, sessions, SQL for the ledger and the check scripts.
- **honeycomb-mcp-server** (commit `ef84796`): the runnable server. It serves MCP over HTTP and stdio, the `/chat` prompt router, the `/ui` terminal, the SQLite vault, the chaos suite and the Cloudflare relay worker.

(Source: `vinnieboy707/honeycomb` `AGENTS.md`, `vinnieboy707/honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The one rule that matters

Honeycomb reads state, scores it, holds votes and refuses or dispatches. **The cell that decides is never the cell that signs.** Only the money-path contract writes on-chain, and only after a passing vote. (Source: `docs/skills/R2-honeycomb-ops.md`, `docs/COUNCIL.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## What is true now

| Fact | State | Source and read time |
| --- | --- | --- |
| Server version | `22.0.0-real-execution` (version string carried from canon) | `honeycomb/__init__.py`, read 2026-12-25 22:06 PST |
| MCP server tests | The MCP server README records 309 tests passing on its build machine | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| Head readiness | The head repo's own `READINESS.md` scored 36/100 on 2026-12-19 and listed open defects | `READINESS.md` at commit `03765d7`, read 2026-12-25 22:06 PST |
| Live ledger secrets | No secret value exists yet; every secret read refuses `not_active` | `docs/QUEUE.md` Q-008, read 2026-12-25 22:06 PST |
| CI | GitHub Actions creates the job and no runner takes it (billing lock) | `AGENTS.md`, `docs/QUEUE.md` Q-045, read 2026-12-25 22:06 PST |
| Base contract | The Base contract `0xb157626af1AFC4438222895540Fad665D97C807d` is read only from here; this repo never signs for it | `AGENTS.md`, read 2026-12-25 22:06 PST |

Read the open items page before you trust any surface as live. The repository says what is unproven.

## What to read next

- **Start here:** run the server locally and see every command.
- **Governance and ledger:** the council, the project contract, the queue, the fee ledger and dispatch.
- **Server and surfaces:** MCP, HTTP routes, the vault, the relay and dRPC clients.
- **Checks and safety:** the gates, the known security limits and the open items.
