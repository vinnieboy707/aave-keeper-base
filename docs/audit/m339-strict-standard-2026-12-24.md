# m339 strict standard end to end — 2026-12-24

One strict standard after rebasing onto `d491a21` (branch
`freebuff/e28858df085837b27b42784e`): env validation at boot, a known-error
ledger with a check, profit tracking with an audit rule and a report command,
and one `npm run verify:strict` command. No money movement, key, contract or
deploy gate changed.

## What was built

| Part | Files | Behaviour |
| --- | --- | --- |
| Env canon at boot | `data/env-canon.json`, `src/env-canon.ts`, `src/index.ts`, `scripts/env-canon-check.ts` | 206 names (139 documented settings, 67 runtime names), 9 required (`DRY_RUN`, `MIN_SIGNER_ETH`, `OWNER_GAS_CEILING_USD`, `SWEEP_KEEP_ETH`, `SANCTIONS_FILE`, `GAS_LIMIT`, `CLOSE_FACTOR_BPS`, `SLIPPAGE_BPS`, `PRIORITY_FEE_GWEI`). `src/index.ts` runs `loadDotEnv()` then `validateBootEnv(process.env, loadEnvCanon())` before `loadConfig()`. A missing, empty or placeholder required name throws `BootEnvError` naming every missing name. `npm run check:env-canon` fails on an unknown env name read in `src/` or `scripts/`, on an `.env.example` name not in the canon, and on a runtime entry no source reads. |
| Known-error ledger | `docs/KNOWN-ERRORS.md`, `scripts/known-errors-check.ts` | One row per past fault row in `docs/TEST-RED-PROOFS.md` (294 rows after the four m339 proof rows were added): fault, fix commit (or `not recorded in TEST-RED-PROOFS row N` when the proof names none), guarding test `file :: test name`, source row. `npm run check:known-errors` fails on an orphan row (test file or title missing), a proof row with no ledger row, or a source outside the proof table; it prints the row count and every orphan. |
| Profit tracking | `src/profit-track.ts`, `src/attempts.ts`, `scripts/profit-track-check.ts`, `scripts/profit-report.ts` | One profit row per attempt with chain, route, size, expected net, fees, gas, actual net, outcome and PT time. `writeAttempt` computes `expectedNetUsd` (exit minus entry minus swap, flash, gas and L1) and writes the profit row beside the attempt row and audit line. A loss (actual net zero or below) with no audit line (cause and code or policy change) is refused at write time and fails `npm run check:profit-track`, which also fails on an incomplete attempt or profit row. `npm run profit:report` prints attempts, wins, losses, net USD, break-even since the last consolidation marker and the PT read time; a missing ledger prints zero attempts. |
| One strict command | `package.json`, `AGENTS.md`, `docs/STRICT-STANDARD.md`, `scripts/strict-standard-check.ts`, `tests/m339-strict-standard.test.ts` | `npm run verify:strict` runs `npm run lint`, `npm run typecheck`, `npm run check:env-canon`, `npm run check:known-errors`, `npm run check:profit-track`, `npm test`, `npm run verify`, `npm run check:stats`, `npm run check:docs` and `npm run check:strict-standard`, in that order. `check:strict-standard` fails when the docs or the `verify:strict` order drifts. The three new checks and `check:strict-standard` also run at the end of `verify`. |

## Red then green proofs

All times are PST, 2026-12-24. Each in-place mutation was restored byte-identical
(`cmp` 0) and rerun green. The scratch profit fixture changed no tracked file.

| Guard | Red command and output | Red exit | Restore | Green |
| --- | --- | --- | --- | --- |
| Unknown env name read (`check:env-canon`) | appended `const __m339Probe = process.env.M339_UNKNOWN_PROBE;` to `src/attempts.ts`; `check:env-canon` at 08:02:29: `env-canon FAILED: 1 problem(s), 1 unknown name read(s)` / `unknown env name read M339_UNKNOWN_PROBE in src/attempts.ts` | 1 | `cmp` 0, SHA-256 `9d513e38c4317b9eade5d538cd6d29a46d99a3e68c6c141e2e717ef85f3d8167` | exit 0 at 08:02:29: `env-canon OK: 206 entries (9 required, 197 optional), 139 documented in .env.example, 327 source files scanned, 0 unknown names read` |
| Boot skips validation (`src/index.ts`) | replaced the `validateBootEnv(...)` call with `void`; focused test at 08:02:29: `AssertionError: validateBootEnv runs before loadConfig at boot` | 1 | `cmp` 0, SHA-256 `376969942cb5bf4584acfab999eb0e604b52966f32a909df2671b49eb3145006` | exit 0 at 08:02:30: 1 pass, 0 fail |
| Missing required name accepted (`src/env-canon.ts`) | disabled the throw (`if (false && missing.length > 0)`); focused test at 08:02:31: `Missing expected exception: a missing required name fails the boot and names DRY_RUN` | 1 | `cmp` 0, SHA-256 `c51210f84b7e803801a5a3b68613da15b8e5f20fa7867dc16547fa829ef7bad4` | exit 0 at 08:02:31: 1 pass, 0 fail |
| New fault row with no ledger row (`check:known-errors`) | appended a fake fault row to `docs/TEST-RED-PROOFS.md`; at 08:02:32: `TEST-RED-PROOFS row 291 is a fixed fault with no ledger row in docs/KNOWN-ERRORS.md (new fault with no ledger row)`; `ledger rows: 290, TEST-RED-PROOFS rows: 291` | 1 | `cmp` 0, SHA-256 `c9860f0f4f7fe64c6b54230492627fc283649a8dd35fb8501b81aef2e06a5045` | exit 0 at 08:02:32: `known-errors OK: 290 ledger row(s), 290 past fault row(s) covered, 0 orphan(s)` |
| Ledger row with no existing test (`check:known-errors`) | replaced KE-001 guarding test title with a non-existent title; at 08:02:33: `known-errors FAILED: 1 problem(s), 1 orphan row(s)` / `KE-001: guarding test "no such guarding test zq" not found in tests/m339-strict-standard.test.ts` | 1 | `cmp` 0, SHA-256 `17e44da97c98ef9c1c7dc77c56f90a9fb1a6a0dddd87bbf8b7a5df033bd95978` | exit 0 at 08:02:33: 290 rows, 0 orphans (294 rows after adding the m339 proofs) |
| Failed attempt with no audit line (`check:profit-track`) | scratch fixture `/tmp/m339-profit-red` attempt net -0.67 USD, no audit; at 08:02:33: `attempt fail-1: failed attempt (actual net -0.67 USD, zero or below) has no audit line with a cause and change in /tmp/m339-profit-red/logs/audit.jsonl` | 1 | no tracked file touched | after adding the audit line: exit 0 at 08:02:33: `profit-track OK: 1 attempt row(s), 0 profit row(s), 0 incomplete, every failed attempt has an audit line` |
| Incomplete attempt row (`check:profit-track`) | scratch fixture row `{"id":"bad","chain":1}`; at 08:02:33: `profit-track FAILED: 11 problem(s)` / `attempt row bad: missing route` | 1 | no tracked file touched | focused test exit 0 (9 pass, 0 fail) |
| Missing `check:env-canon` in `verify:strict` (`check:strict-standard`) | removed the step from `package.json`; at 08:02:33: `strict-standard FAILED: 1 problem(s)` / `verify:strict does not run "npm run check:env-canon"` | 1 | `cmp` 0, SHA-256 `8248973a66c1e8181c2b9d3ed9a6f6f44289e13d30b0947ba5583d26356144d0` | exit 0 at 08:02:33: `strict-standard OK: AGENTS.md and docs/STRICT-STANDARD.md name the standard, verify:strict runs 10 steps in order, the four new checks are wired into verify, and docs/KNOWN-ERRORS.md carries rows` |

The proof rows are recorded in [docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md).

## Checks

Recorded after the final edits; see the CHANGELOG entry for the same times.

| Check | Exit | Result |
| --- | --- | --- |
| `npm run check:env-canon` | 0 | 206 entries (9 required, 197 optional), 139 documented, 327 files scanned, 0 unknown |
| `npm run check:known-errors` | 0 | 294 ledger rows, 294 past fault rows covered, 0 orphans |
| `npm run check:profit-track` | 0 | 0 attempt rows and 0 profit rows in this workspace (no ledger yet), 0 incomplete |
| `npm run profit:report` | 0 | attempts 0, wins 0, losses 0, net USD 0.000000, no attempts recorded yet; read at 2026-12-24 08:04 AM PST |
| `npm run check:strict-standard` | 0 | standard, docs and `verify:strict` order agree |
| `npm run lint` | 0 | eslint, typecheck, config, strict, docs |
| `npm test` | 0 | 2,758 tests, 2,758 pass, 0 fail, 320 suites, 246 unit files, 287,119.92 ms |
| `npm run verify` | 0 | full gate plus the four new checks (second 2,758-test run, 310,122.79 ms) |
| `npm run check:stats` | 0 | 2,758==2,758 unit tests, 246==246 files, 5 rules 0 failed |
| `npm run check:docs` | 0 | 114 documents, links, anchors, fences, headings, npm script names |
| `npm run verify:strict` | 0 | the one strict command, 10 steps in order, run 2026-12-24 08:22:05-08:34:29 PST, exit 0 |

## What needs Chenzo

1. Run `npm run verify:strict` on the machine that holds the live environment
   (the free cloud workspace has no keys and no live attempt ledger).
2. Set the 9 required env names in the keeper's `.env` or secret store before a
   live start: `DRY_RUN`, `MIN_SIGNER_ETH`, `OWNER_GAS_CEILING_USD`,
   `SWEEP_KEEP_ETH`, `SANCTIONS_FILE`, `GAS_LIMIT`, `CLOSE_FACTOR_BPS`,
   `SLIPPAGE_BPS`, `PRIORITY_FEE_GWEI`. The boot now stops on a missing or empty
   one instead of using a default.
3. After the first live or dry attempts, run `npm run profit:report` and
   `npm run check:profit-track` on the host that writes `state/attempts.jsonl`
   and `logs/audit.jsonl`; this workspace holds neither file, so both report
   zero rows here.
4. No money movement, key change, contract change or deploy was made.
