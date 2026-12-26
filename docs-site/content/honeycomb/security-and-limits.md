## The security posture that is claimed

- Runs as a plain user under `systemctl --user`, with no root and no capabilities.
- dRPC tokens live in the env file at mode 0600, not in the unit file and not in the vault. The unit file holds no secret.
- The container runs read-only with all capabilities dropped and `no-new-privileges`.
- `scan` and `audit` read the path you give them; they do not delete or modify code.
- AI-shaped output is labelled `UNVERIFIED EXECUTABLE CONTENT` in every `/chat` telemetry block.

(Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

## Known defects that stay open

The head repo's `READINESS.md` (2026-12-19) lists these as open. The MCP server README repeats the bind and auth limit. Read them as current until a fix and a red-proof test exist.

| Item | Finding | Source |
| --- | --- | --- |
| R-SEC-1 | No bearer token on routes other than `/health`; default bind host is `0.0.0.0` | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-2 | `Access-Control-Allow-Origin: *` on every response | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-3 | Rate-limit key trusts `X-Forwarded-For`; the limiter evicts old keys, which can reset a limited key | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-4 | `scan_directory` and `audit_code` accept any path; `perform_system_update` can `git pull` a caller-named checkout | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-5 | The client-side signing lock is a three-prefix list, not an allowlist of names | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-SEC-7 | No secret value exists; every secret read refuses `not_active` | `honeycomb` `READINESS.md`, Q-008, read 2026-12-25 22:06 PST |
| R-SEC-8 | `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are not set on the machine that runs the chain | `honeycomb` `READINESS.md`, Q-036, read 2026-12-25 22:06 PST |
| R-COR-4 | `may_execute` trusted stored state; a forged passed state with 0 votes was allowed | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-COR-5 | NaN and infinity pass fee validation and the fee gate | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| R-COR-6 | The unit suite reached public RPC hosts; it is not self-contained | `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST |
| CI | GitHub Actions job created, no runner starts (billing lock) | `honeycomb` `AGENTS.md`, Q-045, read 2026-12-25 22:06 PST |
| Branch protection | Not set on the head repo | `honeycomb` `docs/QUEUE.md` Q-044, read 2026-12-25 22:06 PST |

## The local server has no auth

Keep the MCP server on a local network or bind `--host 127.0.0.1` and put a proxy in front. Do not port-forward it to the internet. Any web page a local user opens can reach `/mcp` and `/chat` because CORS allows every origin. (Source: `honeycomb-mcp-server` `README.md`, `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST.)

## Secrets rule

Never write a token, key or secret URL into a file, a commit, a log or a report. The known secret store is Supabase project `cgahfflzotplqsanetbb`, table `public.cell_secret_cells`, through one door `cell_secret_get()`. Names and decisions go in a log; values never do. (Source: `honeycomb` `AGENTS.md`, `docs/skills/R2-honeycomb-ops.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

This docs task made no live call, wrote no database row and read no secret. (Source: `honeycomb` `AGENTS.md`, read 2026-12-25 22:06 PST.)
