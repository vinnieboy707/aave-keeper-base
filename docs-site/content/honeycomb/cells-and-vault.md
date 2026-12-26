## The cell registry

The registry seeds 21 cells from the canon, each a row in SQLite with name, title, status, notes and a revision count. `register_honeycomb_cell` hot-swaps a row: the change survives a restart because it is a SQLite row, not a list in a string. (Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

Several cells are marked `declared` instead of being faked. The server README lists them and the missing piece for each: a funded RPC provider, a signing key and audited contracts for the ArbiBot cell; a storefront for apparel; a model key for the assistant and schematic cells; a billing credential for revenue; licensed data for underwriting; a PDF library for PDF canon. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The vault

`vault_store.db` is a SQLite file opened in WAL mode with a timeout. It has four tables: `chat_history`, `memory`, `plans` and `cells`. The server README records `PRAGMA integrity_check` returning `ok` and journal mode `wal` on its build machine. (Source: `honeycomb-mcp-server` `README.md`, `honeycomb/vault.py`, `docs/COUNCIL.md`, read 2026-12-25 22:06 PST.)

The vault is local to the server. It is not Supabase Vault. `docs/COUNCIL.md` keeps the two names apart on purpose. (Source: `honeycomb` `docs/COUNCIL.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## The manifest

`config/honeycomb_mcp_manifest.json` has 37 MCP server rows. It is a wiring list to copy. **The server starts none of those servers.** (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The terminal

`pickle_rick_terminal.py` is a small client for the running server: a prompt and a result view. `python3 pickle_rick_terminal.py audit` runs one command and exits. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## The head repo's log and governance tables

The head repository adds SQL for the shared ledger, the cell log, secrets, the council vote and the fee ledger door under `supabase/sql/`. The log table `public.cell_log` has a redactor that refuses a key-shaped or PEM block instead of writing it. The head `READINESS.md` reports `public.cell_log` had 0 rows on 2026-12-19. (Source: `honeycomb` `READINESS.md`, `supabase/sql/`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `python3 scripts/troubleshooting/repair_vault.py` | Integrity check, WAL checkpoint, VACUUM; never deletes rows | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/troubleshooting/check_environment.py` | Python, SQLite WAL, writable dirs, ports, git and systemd | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/troubleshooting/free_port.py 8080` | Finds the listener; `--kill` sends SIGTERM | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/run_chaos_suite.py` | Lock storm, port collision, rate-limit flood | `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST |
