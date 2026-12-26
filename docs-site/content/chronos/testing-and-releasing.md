## The console test suite

`chronos test` runs the full suite. The test page describes the approach, browser tests, the suite and the stand-ins that stand in for real systems in tests. Counts are generated from the code, so they stay current. (Source: `ingest/chronos-console/docs/TESTING.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Stand-ins and their real counterparts

Every test stand-in has a real counterpart that `chronos verify-real` runs against live systems. It sends nothing on chain. `chronos verify-real` covers your RPC, Multicall3, Aave, venues, a real quote, the websocket feed, the deployed contract, contract v2 against real protocols, KMS, the release service and database grants, phone notification, webhook and AI agent. (Source: `ingest/chronos-console/docs/TESTING.md`, `COMMANDS.md`, read 2026-12-25 22:06 PST.)

## What no test can reach

`docs/TESTING.md` lists what no test here can reach. Read those as unproven. (Source: `ingest/chronos-console/docs/TESTING.md`, read 2026-12-25 22:06 PST.)

## Repository checks

| Command | What it checks | Source |
| --- | --- | --- |
| `npm run verify` | ESLint with zero warnings, strict TypeScript, strict checks and the full console suite | `README.md`, read 2026-12-25 22:06 PST |
| `node tooling/integrity.mjs` | Contradictions, seal, schema agreement, coverage and ratchet | `README.md`, read 2026-12-25 22:06 PST |
| `chronos strict` | Strict mode per file; exits 1 on any finding | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos t0` | The money tier file by file and the test that fails when it is cut | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos docs --check` | Fails when generated docs are stale | `docs/TESTING.md`, read 2026-12-25 22:06 PST |

## Release steps

A release follows `docs/RELEASING.md` in full:

1. Change the code.
2. Test it.
3. Bump the version.
4. Update the documents.
5. Run `chronos seal --yes`.
6. Run `chronos build`.
7. Run `chronos release-check --fresh`.
8. Run `chronos rehearse`.
9. Publish.
10. Tag `main` at the released tree.

(Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

`chronos release-check --fresh` runs every check and skips none. `chronos rehearse` installs the shipped archives on a fresh device and again after an upgrade. `chronos publish` refuses an archive that `rehearse` has not signed off on. (Source: `ingest/chronos-console/docs/RELEASING.md`, `COMMANDS.md`, read 2026-12-25 22:06 PST.)

## CI has never run a step

GitHub Actions creates the job but no runner takes it. Never read a green badge as a result. The local gate is the one that proves the tree. (Source: `ingest/chronos-console/docs/RELEASING.md`, `README.md`, read 2026-12-25 22:06 PST.)
