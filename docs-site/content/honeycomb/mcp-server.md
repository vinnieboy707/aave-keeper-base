## One process, several doors

The Honeycomb MCP server serves both the Model Context Protocol and a real prompt router from one helper process. (Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/chat` | Real-execution router. Body `{"prompt": "scan my directories"}`. 200 on success, 422 on refusal, 429 when limited |
| `POST` | `/mcp` | MCP JSON-RPC 2.0. 202 for notifications |
| `GET` | `/sse` | SSE transport; emits `event: endpoint` with `/messages?sessionId=…` |
| `POST` | `/messages?sessionId=…` | SSE message sink |
| `GET` | `/ui` | The browser terminal |
| `GET` | `/health` | Live telemetry (pid, port, cells, vault, limiter) and credential presence as booleans |
| `GET` | `/manifest` | The 37-row config manifest as JSON |

(Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Tools and intents

The MCP server README states there are **23 advertised tools** and that `tests/test_mcp_tools.py` calls every one, checks each argument against its schema and refuses a broken type, enum or minimum. A refusal is not an empty result. The head repo's `docs/COUNCIL.md` draft 1.0.0 (dated 2026-12-12) lists the 13 tools that existed then. Read the server README and `honeycomb/mcp.py` for the current list. (Source: `honeycomb-mcp-server` `README.md`; `honeycomb` `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

`POST /chat` accepts only known intents. Anything else gets `422 NOT IMPLEMENTED` and runs nothing. Examples from the server README:

| Say | Executes |
| --- | --- |
| `scan my directories` or `scan /var/log` | Real directory counts and paths |
| `audit` or `audit ./src` | Real AST findings and a risk score |
| `update` | Real `git fetch` and fast-forward, only in a clean checkout with an upstream |
| `cells` | The registry rows |
| `register cell CELL SIGMA` | Hot-swap or register a cell |
| `remove cell CELL SIGMA` | Retire a cell |
| `remember project = honeycomb` / `recall project` | Vault memory |
| `plan 10 steps ahead` | Saves a ten-step plan grounded in live state |
| `geodesic 40.7128 -74.0060 51.5074 -0.1278` | WGS84 Vincenty distance and bearings |
| `history` | Recent executions from SQLite |
| `manifest` | Summary of the 37-row manifest; starts nothing |
| `status` | Live server telemetry |
| anything else | `422 NOT IMPLEMENTED`; nothing runs |

(Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Runtime behaviour

- **Port failover:** if 8080 is in use, the server binds 8081 and logs the switch.
- **Rate limit:** a sliding window per client IP, `429` with `Retry-After` and `X-RateLimit-*` headers.
- **sse:** `GET /sse` emits `event: endpoint`; `POST /messages?sessionId=…` answers 202 and the JSON-RPC answer arrives as `event: message`.
- **CORS:** `Access-Control-Allow-Origin: *` is sent on the surface.
- **Version:** `22.0.0-real-execution`.

(Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## No authentication layer

The server binds `0.0.0.0` by default and has no auth layer. Anyone who can reach the port can call the tools, including directory scans and `git pull`. Keep it on a local network or bind loopback behind a proxy. (Source: `honeycomb-mcp-server` `README.md`; `honeycomb` `READINESS.md` R-SEC-1 and R-SEC-4, read 2026-12-25 22:06 PST.)

## What was proven and what was not

The server README marks most local behaviour as executed and observed on its build machine. It marks these as not proven there: a real systemd user session, `gh`-authenticated cloning, Docker and compose, the browser UI on a phone, live dRPC calls (tested against a local stub) and a real systemd timer run. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)
