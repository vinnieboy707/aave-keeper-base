## Read-only dRPC clients

The MCP server holds one read-only client for each dRPC dashboard API token. Tokens come from the environment only. They are never written to a file, the vault, a log or a response. (Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

| Client | Header | Token env name |
| --- | --- | --- |
| Statistics API | `Authorization: Bearer …` | `DRPC_STATISTICS_TOKEN` |
| Statistics API (Prometheus) | `Authorization: Bearer …` | `DRPC_STATISTICS_TOKEN` |
| Keys API | `Authorization: Bearer …` | `DRPC_KEYS_TOKEN` |
| NodeCore API | `X-Api-Token: …` | `DRPC_NODECORE_TOKEN` |
| NodeCore API (keys) | `X-Api-Token: …` | `DRPC_NODECORE_TOKEN` |

The NodeCore owner id comes from `DRPC_NODECORE_OWNER_ID`. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

The three endpoints allow 10 requests per minute. The clients do not retry and do not loop. They are read-only: no key is created, nothing is spent, nothing is uploaded. Every `api_key` or `client_key` value in a response is masked to `****` plus its last four characters. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

MCP tools in this group: `drpc_status`, `drpc_statistics`, `drpc_keys`, `drpc_nodecore`, `drpc_overview`, `drpc_prometheus`, `honeycomb_env`. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The env file

The server reads one env file at startup. `install.sh` writes it at mode 0600. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

Search order, first file that exists wins:

1. `--env-file PATH`
2. `$HONEYCOMB_ENV_FILE`
3. `<repo>/.env`
4. `~/.config/honeycomb/honeycomb.env`

A variable already in the environment is kept, not overwritten. An empty value is reported as empty and is not set. A `#` starts a comment only at the start of a line, so a token containing `#` is safe. A group- or world-readable file is a warning. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

`--check-env` prints the file, the names found, the mode and which dRPC credential is present. It never prints a value. Exit 0 only when all four names are set. `GET /health` shows `credentials.env_file` and `credentials.drpc` as booleans. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The honest limit

The README states the dRPC clients were tested against a local stub server only, not a live dRPC endpoint. Read that as unproven live. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `python3 honeycomb_mcp_server.py --check-env` | Prints env file state, names only | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 honeycomb_mcp_server.py --write-env-file ~/.config/honeycomb/honeycomb.env` | Creates the env file template | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 -m honeycomb.envfile` | Inspects the env file, names only | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/troubleshooting/check_drpc_tokens.py` | Which of the four names are set, names only | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
