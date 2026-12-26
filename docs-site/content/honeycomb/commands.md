## How to read this page

This page lists every command recorded from the two Honeycomb repositories: the head repo's Python scripts and module commands, and the MCP server's start, test, chaos and troubleshooting commands. The table is built from the saved command snapshot at build time. Sources: `vinnieboy707/honeycomb` at commit `03765d7` and `vinnieboy707/honeycomb-mcp-server` at commit `ef84796`, read 2026-12-25 22:06 PST.

## The first commands to know

| Task | Command | Source |
| --- | --- | --- |
| Start the local server | `python3 honeycomb_mcp_server.py --hybrid 8080` | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| Serve stdio only | `python3 honeycomb_mcp_server.py --stdio` | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| Check env names | `python3 honeycomb_mcp_server.py --check-env` | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| Run the head gate | `python3 scripts/merge_gate.py` | `honeycomb` `AGENTS.md`, read 2026-12-25 22:06 PST |
| Run the server tests | `python3 -m unittest discover -s tests -v` | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| Run the chaos suite | `python3 scripts/run_chaos_suite.py` | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |

## Every Honeycomb command

The table below is generated from the saved command snapshot at build time. (Source: `vinnieboy707/honeycomb` at commit `03765d7`; `vinnieboy707/honeycomb-mcp-server` at commit `ef84796`, read 2026-12-25 22:06 PST.)
