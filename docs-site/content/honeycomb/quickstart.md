## Run the MCP server locally

The server needs no third-party Python package. One process can serve stdio, HTTP/SSE and the browser terminal. (Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

```bash
cd ~/honeycomb_mcp_server
python3 honeycomb_mcp_server.py --hybrid 8080
```

Then open `/ui` on the local machine. The same command serves `/health`, `/chat`, `/mcp` and `/sse`. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

For an MCP client only:

```bash
python3 honeycomb_mcp_server.py --stdio
```

(Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Check the environment file

```bash
python3 honeycomb_mcp_server.py --check-env
```

It prints the env file path, the variable names found, the file mode and which dRPC credentials are present. It never prints a value. Exit code is 0 only when all four dRPC names are set. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

The search order is `--env-file PATH`, `$HONEYCOMB_ENV_FILE`, `<repo>/.env`, then `~/.config/honeycomb/honeycomb.env`. A variable already in the environment is kept, not overwritten. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Run the head repo checks

From the `honeycomb` repository root, the local gate is `python3 scripts/merge_gate.py`. It runs every check and the merge test. GitHub Actions cannot gate this account because no runner starts. (Source: `vinnieboy707/honeycomb` `AGENTS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

Useful individual checks:

| Command | What it checks | Source |
| --- | --- | --- |
| `python3 scripts/check_agent_rules.py` | Rule ids, pointers and facts agree with the tree | `AGENTS.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_governance.py` | Words, sessions and the component matrix | `scripts/check_governance.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_queue.py` | `docs/QUEUE.md` against its own rules | `scripts/check_queue.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/readiness.py` | One command, one row for every promise | `scripts/readiness.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/mutation_proof.py` | Proves each enforcement test fails on drift | `scripts/mutation_proof.py`, read 2026-12-25 22:06 PST |

## Docker

```bash
./deploy_production.sh
./deploy_production.sh --logs
./deploy_production.sh --down
```

The image runs read-only with all capabilities dropped and `no-new-privileges`. The MCP server README marks Docker and compose as not built on its build host; check them on your machine. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Safety before you start

The server binds `0.0.0.0` by default so a phone on the same network can reach it. There is **no authentication layer**. Keep it on a local network or bind `--host 127.0.0.1` with a proxy in front. Do not forward it to the internet. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)
