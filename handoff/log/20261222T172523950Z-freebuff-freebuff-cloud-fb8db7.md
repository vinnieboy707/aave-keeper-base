## 2026-12-22T17:25:23Z · agent: freebuff · device: freebuff-cloud · item: m303-schedule-crossing-watch-hourly-and-guard-th · branch: freebuff/e28858df085837b27b42784e

- did: Wired crossing:watch into the repo systemd schedule runner: added deploy/systemd/aave-keeper-crossing-watch.service and .timer (OnCalendar=hourly, Persistent=true, ExecStart npm run crossing:watch -- --append-history), documented the exact one-line command and enable step in docs/SCHEDULING.md and docs/aave/CROSSING-RATE-2026-12-22.md, added rollback rows and deploy-unit lists, and added the offline schedule/doc guard test.
- next: Add the append-hourly history function to src/crossing-watch.ts, wire --append-history in scripts/crossing-watch.ts, and add the history growth guard test.
- docs: docs/SCHEDULING.md, docs/aave/CROSSING-RATE-2026-12-22.md, docs/ROLLBACK.md, docs/INDEX.md, CHANGELOG.md
- verify: focused tests/crossing-watch.test.ts + deploy-units + rollback-lines exit 0 (25 pass); check:docs exit 0; check:stats exit 0; red1a exit 1 (missing OnCalendar); red1b exit 1 (changed documented command)
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
