## Items that need the owner

The head `READINESS.md` (2026-12-19) names the owner on the items that need a key, money, a setting or a decision. Each one stays open until he acts.

| Item | What it needs from the owner | Source |
| --- | --- | --- |
| R-SEC-7 / Q-008 | Set the first real secret value by hand as the service role | `honeycomb` `READINESS.md`, `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| R-SEC-8 / Q-036 | Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` on the machine that runs the chain | `honeycomb` `READINESS.md`, `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| R-SEC-9 | Turn on private vulnerability reporting and secret-scanning push protection | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-10 | Rotate keys named in the cloud resources file, when the system makes money | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-MAIN-5 / Q-017 | Name one Solana program and one opportunity type | `honeycomb` `READINESS.md`, `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| R-MAIN-6 | Approve the cutover order and sign the letter for the mainnet-class step | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| Q-045 | Clear the failed GitHub payment or spending limit so a CI job can start | `honeycomb` `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-044 | Set branch protection once CI can run | `honeycomb` `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-030 | Save a read-only GitHub token as a project secret for the checkout path | `honeycomb` `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Relay deploy | Owner token and deploy decision for the Cloudflare relay | `honeycomb-mcp-server` `docs/INDEX.md`, read 2026-12-25 22:06 PST |

## Items that can be built without the owner

| Item | What is missing | Source |
| --- | --- | --- |
| R-SEC-1 to R-SEC-5 | Code and tests for auth, CORS, rate-limit key, path limits and signing allowlist | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-COR-1 to R-COR-11 | More tests, a hermetic suite, encoding fixes, lint and strict type cleanup, mutation strength | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-COR-4 / R-COR-5 | Recompute votes in `may_execute` and refuse non-finite numbers | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| Q-014 | A systemd unit for the maintenance check loop | `honeycomb` `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-034 | A signed handoff from dispatch to the keeper executor | `honeycomb` `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| R-MAIN-2 | Prove the executor gas and balance refusal from this tree | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-MAIN-3 / R-MAIN-4 | Replay one Base candidate at a recorded block; repeat the shape on Arbitrum | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |

## What this docs task did not do

It did not change the Honeycomb repositories, did not run their Python suites, did not call the Supabase project or the relay, did not read a secret and did not deploy anything. Every state above comes from the two repositories read on 2026-12-25 22:06 PST. (Source: `vinnieboy707/honeycomb` at commit `03765d7`; `vinnieboy707/honeycomb-mcp-server` at commit `ef84796`, read 2026-12-25 22:06 PST.)
