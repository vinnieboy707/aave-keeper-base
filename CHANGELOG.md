# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The dated engineering record before this file, with the evidence for every entry
(commits, blocks, transactions, red proofs), is [docs/CHANGELOG.md](docs/CHANGELOG.md).
It stays the place for that detail; this file lists releases.

## [Unreleased]

### Added
- m273: Solana read-only stage beside Base and Arbitrum: official-doc claims with URL and California read time in `docs/solana/README.md`, `SOLANA_CHAIN`/`NON_EVM_CHAINS` in `src/chains.ts` and `config/solana/chain.json` with genesis-hash chain id, SOL native token, exact `SOL_RPC` env name and Jupiter host `api.jup.ag`, read-only `src/solana.ts` and `npm run sol:scan` (keyless Jupiter Swap V2 quote, Solana RPC health/genesis/slot/priority fees, network fee upper bound, net, shared gas + $0.01 floor, `CLEARS`/`DOES NOT CLEAR`), 11 tests in `tests/solana.test.ts` red exit 1 then green exit 0 with each rule broken red exit 1 and restored green exit 0; EVM chain entries unchanged; no key requested, no send, no money moved; `strictness.json` `reviewedDegradations` 227 to 230 for the three reviewed `// strict:` fallbacks; see `docs/SOLANA.md`.
- m267: a Tier 3 main VP close (`act --status done` or `close-refusal`) now writes a `done` row on Tier 1 and Tier 2 for the same task id; the lower rows carry a `closedByTier3` pointer to the Tier 3 close and do not copy its reason; `open --tier 1` hides closed tasks by latest row; the live m263 task got cascade rows; gate fails when a Tier 3 done row has no cascaded lower row; `tests/agent-boards.test.ts` red exit 1 then green exit 0 (9 pass), unrelated task stays open; see `docs/AGENT-BOARDS.md`.
- m263: ran the first live round on the tiered agent boards (`data/agent-boards.json`): agent-a posted and accepted Tier 1 row `m263-live-round-read-only-check`, marked `needs_help` with an exact question, escalated with a written reason, `tier-2-reviewer` approved with a written reason, and `main-vp` handed it to Tier 3 and closed it `done`; `npm run check:agent-boards` exit 0 after the close, CLI skip-approval attempt exit 1, injected unapproved Tier 3 row exit 1, missing tier links exit 1, restored live store exit 0; no flow hole found; see `docs/AGENT-BOARDS.md`.
- m264: arbitrage as a second opportunity source beside liquidations, read-only (`src/arbitrage.ts`, `npm run arb:scan`): live two-venue quotes with source and California read time, net = gap minus both swap fees, flash fee, gas, L1 fee and slippage, gas + $0.01 floor, shared caps, stop after 2 reverts, fresh-quote replay, DRY_RUN by default and `--confirm` required; live Base net -2.35022737 USD at block 73,600,709 and Arbitrum net -2.85247020 USD at block 535,551,733 (read 2026-12-21 07:35 PM PST); F1-F8 with guard tests; see `docs/ARBITRAGE.md`.

### Fixed
- m263: fixed `tests/error-ladders.test.ts` counting every Tier 2 `needs_approval` row from a copy of the live board; the live round added one Tier 2 row and the test failed (2 !== 1), so it now counts only tasks that start with `solomon:`; see `docs/AGENT-BOARDS.md`.
- m258: audited `check:stats` on a clean clone at `f399681` and fixed five faults: stale test counts (unit 1133/178 vs tree 204 files and 2268 declared) let deleted tests and lowered stored counts pass, so `checkTests` now requires the stored declared and file counts to equal the tree count; the counter missed every indented `test(` and `it(` declaration (1107 `it(` cases and 1 indented `test(`, plus 2 brain cases), so it now counts `test(` and `it(` at any indentation; Solidity suites were untracked, so `contracts` (16 files, 181 functions) and `audit` (1, 18) are now stored; m264 live arbitrage nets were not tracked, so `data/arbitrage-quotes-2026-12-21.json` and four figures were added (figures 8 -> 12); and the `## Stats gate` section of `docs/RUNBOOK.md` lost in merge `6237ac8` was restored. Each fix has a guard test in `tests/check-stats.test.ts`, proven red exit 1 then green exit 0; see `docs/audit/m258-check-stats-audit-2026-12-22.md`.
- m261: closed the last 8 UNTESTED rows from the m251 audit (B19-B22, M42-M44, M48) with `tests/m261-audit-closure.test.ts`, each proven red (exit 1) with the change reverted and green (exit 0) restored; the audit is now 80 TESTED and 0 UNTESTED; see docs/audit/untested-diff-2026-12-21.md.
- m257: closed 10 more UNTESTED rows from the m251 audit (M2, M3, M20, M24, M30, M34, M37, M38, M40, M41) with `tests/m257-audit-closure.test.ts`, each proven red (exit 1) with the change reverted and green (exit 0) restored; audit is now 72 TESTED and 8 UNTESTED; see docs/audit/untested-diff-2026-12-21.md.
- m253: closed 10 UNTESTED rows from the m251 audit (B2, B3, B12, B15-B18, B24, M14, M45) with tests proven red (exit 1) with the change reverted and green (exit 0) restored; merged origin/main into the chat branch so both audited lines coexist; npm run verify now runs npm run brain:test; see docs/audit/untested-diff-2026-12-21.md.
- m248 closure of the four m245b open items: F1/F2 owner instructions marked operator assumptions dated 2026-12-17 22:29 PT with no source URL invented; Base deploy floor labelled per-chain with a gate check and test; Arbitrum deploy floor kept as an explicit PLACEHOLDER listing what is needed; cbBTC/WETH 1% Ethereum pool liquidity re-read at block 26,814,743 on `eth.drpc.org` (still 0, pool unusable); see `docs/audit/floor-and-fee-fixes-2026-12-21.md`.
- m245b floor and fee sources: bundle measured gas bound 9,229,457 (max 7,691,214 + 20%) and floor 650,000 from the stored mainnet receipt scan; Base gas/tips scan (gas median 823,671, tip median 0.217605928 gwei); `GAS_LIMIT` 2,500,000 labelled a policy ceiling with cited medians 1,140,000 and 823,671; slippage 30 bps labelled an operator assumption dated 2026-12-21; Base/Ethereum/Arbitrum minProfitBps sources corrected (Arbitrum copied and unread); PancakeSwap V2 25 bps citation corrected; deploy floor coverage stated as about 55x (at least 50x); read-only Ethereum and Arbitrum per-pool `fee()` scans stored; 1inch client stated read-only with no fee in code; new `tests/floor-fee-sources.test.ts` with 16 red proofs and 12 green tests; see `docs/audit/floor-and-fee-fixes-2026-12-21.md`.
- Refusal guards from the m244 audit (F1-F18): zero profit floor or zero dollar margin is a hard refusal in policy load, env override, keeper startup and refresh, and setProfitFloor; live sends with no signer key throw; armed rejections write an audit and refused attempt row; every pre-send guard keeps the operator gas reserve and MIN_SIGNER_ETH 0 is refused; bundle caps and floor inputs are checked on the full bundle spend; owner scripts require --confirm, honour DRY_RUN=true, write a refusal audit row, follow CHAIN_ID and refuse a zero sweep reserve; executor, route planner, encoder, fork and rehearsal refuse missing caps, zero gas price and zero values. New DERIVED `OWNER_GAS_CEILING_USD` (default 1.00 USD) caps each owner call; see `docs/audit/refusal-guards-fixes-2026-12-21.md`.
- Kit 1.0.4: the pre-push hook checks only the commits a push brings, so merging main into a branch no longer blocks the push.
- Fixed the nine baseline keeper test failures and closed the 17 untiered criticality entries and the `docs/WATCH-NEAR.md` link gap.

### Added

- m254: added the real check:stats gate (`scripts/check-stats.mjs`, `data/stats.json`) that verifies eight stored figures keep n, window, source and bound and match their source file, unit, brain and relay test counts and files did not fall, and the stored Base contract address keeps its chain read and matches `data/executor-deployment.json` and `src/config.ts`; wired into `npm run verify`; new `tests/check-stats.test.ts` fails when `check:stats` is missing from `package.json` (red exit 1, 6 pass 1 fail; restored sha256 matched; green exit 0, 7 pass); first verify run exit 1 on stale `data/api-map.json`, fixed with `npm run integrity:sync`, then `npm run verify` exit 0 with 2124 unit tests, 135 brain tests and 15 relay tests passing; see `docs/audit/m254-check-stats-gate-2026-12-22.md`.
- 24/7 hardening: the keeper posts an off-host heartbeat to Cloud Brain (`src/brain-heartbeat.ts`, `BRAIN_TOKEN`, throttled to `BRAIN_HEARTBEAT_MS`), Cloud Brain checks it every 5 minutes and alerts by ntfy within 10 minutes of the last beat, and `keeper.service` no longer stops restarting after repeated crashes (`StartLimitIntervalSec=0`). `BRAIN_TOKEN` is in `scripts/import-secrets.mjs`, `.env.example`, `docs/KEYS.md` and `docs/ENV-NAMES-2026-12-21.md`; no live Cloud Brain deploy or host install ran in this workspace.
- 1inch Business docs ingest (30 pages, 0 FAILED, 60 claims) under `docs/research/`, the exact env name `ONEINCH_API` in the import mapping, `.env.example`, `docs/ENV-NAMES-2026-12-21.md`, `docs/KEYS.md` and the generated `docs/NAMES.md`, and a read-only 1inch client (`src/oneinch.ts`) for Classic Swap quotes and Spot Price reads on chains 1, 8453 and 42161, paced at 1 request per second, with loud named failures and a missing-key refusal.
- Cloudflare API refresh: Cloud Brain now reads the new secret names (`ONEINCH_API` first), adds read-only paced provider routes for 1inch, Uniswap, Arbitrum dRPC and Solana dRPC, renames the Cloudflare and relay env names in code and docs, and adds a drift test plus `docs/CLOUDFLARE.md`.
- Handoff kit 1.1.0: Claude's final pass (tools can break, tests can fail, files do what they say) gates every
- Handoff kit 1.1.1: the Python canary lands after a module docstring (it was inside it, so those test files looked unable to fail), mutants are planted only in code (never in comments, strings or docstrings), the mutant sample stays the same while the code is unchanged, long runs print progress, and docs may name `FINAL.md` and release-time files.
- Handoff kit 1.2.0: the final pass also checks every public function: it says what it does (comment, docstring or NatSpec), a test calls it, and every function the docs name exists (`final-pass <version> --only functions`).
- Handoff kit 1.2.1: the function check treats a script with no exports (a browser page, a CLI) as all public, and counts Solidity errors, events and modifiers, interface functions and SQL functions as defined when the docs name them.
  release; Freebuff pushes straight to main and the push must parse.
- Shared Claude + Freebuff handoff protocol (kit 1.0.0): `.agents/handoff.mjs`
  with its tests, git hooks in `.githooks/` (pre-commit, commit-msg, pre-push),
  the work ledger `OPEN-WORK.json`, per-commit handoff entries under
  `handoff/log/`, device profiles under `handoff/devices/`, the workspace
  baseline `handoff/baseline.json`, and `.claude/settings.json`, which refuses
  `--no-verify` in Claude Code.
- `.agents/config.json`: this repository's test command and release gates
  (`npm ci`, the three type checks, `npm run lint`, `npm run build`, `npm test`,
  `npm audit --audit-level=high`, `npm run check:strict`, `npm run verify`).
- `CONTRIBUTING.md`, `RELEASING.md`, `SECURITY.md` and this `CHANGELOG.md` at the
  repository root, and section 0 of `AGENTS.md` (the shared handoff rules).

### Changed

- Strict codebase pass: ESLint strict preset with zero warnings and no empty catch, swallowed promise or floating promise; explicit `strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`, `noUnusedLocals` and `noUnusedParameters`; and `npm run verify` runs strict lint first. The verify gate test proves one lint warning stops verify at lint.
- `scripts/layout-check.mjs`: the root allowlist names the new root entries
  (`CHANGELOG.md`, `CONTRIBUTING.md`, `RELEASING.md`, `SECURITY.md`,
  `OPEN-WORK.json`, `handoff`), as the root-file rule in `AGENTS.md` requires.
