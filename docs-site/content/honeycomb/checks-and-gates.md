## The head repo gate

The gate for the head repo is:

```bash
python3 scripts/merge_gate.py
```

It runs every check, tests and a clean merge. GitHub Actions cannot gate this account because no runner starts, so the local run is the one that proves the tree. (Source: `vinnieboy707/honeycomb` `AGENTS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

| Command | What it checks | Source |
| --- | --- | --- |
| `python3 scripts/check_agent_rules.py` | Rule ids, pointers and facts agree with the tree | `AGENTS.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_governance.py` | Banned words, sessions with gates and the component matrix | `scripts/check_governance.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_queue.py` | Queue states, next count, evidence and blocked owners | `scripts/check_queue.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_checkpoints.py` | One checkpoint per cell; a cell with no working checkpoint does not vote | `scripts/check_checkpoints.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_rules.py` | Every rule names the test that holds it | `scripts/check_rules.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/scan_secrets.py` | Fails when a secret value is in the tree | `scripts/scan_secrets.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/mutation_proof.py` | Breaks 19 enforcement values in a scratch copy and proves the named test failed | `docs/QUEUE.md` Q-041, read 2026-12-25 22:06 PST |
| `python3 scripts/readiness.py` | Prints one readiness line per promise from a real check | `docs/QUEUE.md` Q-041, read 2026-12-25 22:06 PST |

## The MCP server gate

The MCP server README records:

- 309 tests passing with `python3 -m unittest discover -s tests -v`.
- `tests/test_mcp_tools.py` calls all 23 advertised tools and checks every argument schema.
- `python3 scripts/run_chaos_suite.py` passed 3 of 3 scenarios in 2.44 seconds on the build machine: lock storm, port collision and rate-limit flood.
- `scripts/troubleshooting/` has checks for the environment, the vault, a port, the manifest packages and the dRPC token names.

(Source: `vinnieboy707/honeycomb-mcp-server` `README.md` at commit `ef84796`, read 2026-12-25 22:06 PST.)

## Counts that are checked

A count written in the MCP server README or in `docs/COMPONENTS.md` is checked against the code, so a doc cannot promise a number the server does not have. (Source: `honeycomb-mcp-server` `README.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

This docs task did not run the Python test suites. The counts above come from the repository README and `READINESS.md`, each with its own date. Re-run the gates on the target machine before trusting a count. (Source: `honeycomb-mcp-server` `README.md`, `honeycomb` `READINESS.md`, read 2026-12-25 22:06 PST.)
