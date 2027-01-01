## 2027-01-01T22:01:21Z · agent: freebuff · device: freebuff-cloud · item: remove-the-worthless-termux-wake-lock · branch: freebuff/975d220d1141575ea3ec3751

- did: Removed every termux-wake-lock call and the wake-lock-only termux-api install from the Termux autostart and boot scripts, kept the Termux-only guards, banned wake lock in command-line-check and docs-check, updated tests and docs, and refreshed criticality and vocabulary canon
- next: none
- docs: docs/CHANGELOG.md, docs/TERMUX.md, docs/TERMINALS.md, docs/START-HERE.md, docs/REBUILD.md, docs/RUNBOOK.md, docs/ROLLBACK.md, docs/FILE_PURPOSES.md, docs/MAINNET-GO-NO-GO.md, docs/CRITICALITY.md, AGENTS.md
- verify: node scripts/command-line-check.mjs exit 1 with planted wake lock and exit 0 clean; node scripts/docs-check.mjs exit 1/0; tests/keeper-command.test.ts and tests/terminals.test.ts exit 1 with wake lock and exit 0 clean; npm run verify:strict exit 0
- done: npm run verify:strict exit 0: every test passed (3389/3389 unit plus relay, contract and audit suites), strict lint clean with 0 warnings, strict TypeScript clean, strict Python clean; red then green exit codes recorded; no money moved, no key read, no deploy
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
