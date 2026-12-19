## 2026-12-19T04:50:57Z · agent: claude · device: claude-cloud · item: ready-r-cor-9-fix-the-minprofitbps-comments-that · branch: claude/ready-fixes-1

- did: fix: minProfitBps comments say basis points of the debt covered, as _profitFloor computes; test pins comment and formula
- next: Chenzo decides whether the unused oracle immutable and the never-thrown BadPrice/BadDecimals stay at the next deployment; run forge test on a host with Foundry
- docs: READINESS.md, CHANGELOG.md
- verify: node --import tsx --test --test-name-pattern='minProfitBps comments' tests/min-profit-bps.test.ts → 3 fail on main, 5 pass after
- workspace: v0.3.0 · kit 1.2.1 · node v22.24.0 · python 3.13.18 · linux · hooks on · env none
