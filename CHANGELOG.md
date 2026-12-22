# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The dated engineering record before this file, with the evidence for every entry
(commits, blocks, transactions, red proofs), is [docs/CHANGELOG.md](docs/CHANGELOG.md).
It stays the place for that detail; this file lists releases.

## [Unreleased]

### Fixed
- m270 removed `uniswap-v4` from the executable flash universe (`src/flash-universe.ts`, `scripts/universe.ts`): the V4 PoolManager is recorded as excluded/quote-only because the contract has no V4 flash provider id. Guarded by `tests/flash-universe.test.ts` (audit gaps `modules-0389`, `flash-lenders-0021` and `flash-lenders-0024`); with the 10 bps fee fallback, provider kinds match contract provider ids 1-11.
- m270 priced an unmeasured Balancer flash fee at `DEFAULT_MAX_FLASH_FEE_BPS` (10 bps) in `src/loan-source.ts` instead of 0 bps, guarded by `tests/loan-source.test.ts` (audit gap `modules-0416`).
- m270 linked ten more docs from `docs/INDEX.md` (`skills/`, `standards/`, `superpowers/specs/`, `verification/`), closing inventory gaps 64-73 (`documentation-0213` to `documentation-0222`), each guarded by a test in `tests/doc-constants.test.ts`; open gaps fall from 66 to 56 of 103. Detail in `docs/CHANGELOG.md`.
- m266 closed ten cheapest codebase-inventory gaps (`documentation-0203` to `documentation-0212`): ten docs under `docs/research/` and `docs/skills/` are now linked from `docs/INDEX.md`, each guarded by a test in `tests/doc-constants.test.ts`; open gaps fall from 76 to 66 of 103. Detail in `docs/CHANGELOG.md`.
- Kit 1.0.4: the pre-push hook checks only the commits a push brings, so merging main into a branch no longer blocks the push.

### Added

- m272 owner onboarding completeness: `docs/onboarding.html` now holds 24 cards covering every Chenzo-blocked row from `docs/audit/CODEBASE-INVENTORY-2026-12-21.md` (18 Chenzo-only open rows, 10 RouteExecutor cluster rows, 8 fork-test rows), plus `arbiscan-verify` and `keeper-webhook` cards. The header reads 52 of 103 gaps open, 36 blocked on Chenzo and 24 owner tasks from an embedded audit snapshot that the guard tests check against `data/codebase-inventory-2026-12-21.json`. Two new guards in `tests/phone-steps-fixes.test.ts` fail if a Chenzo-blocked row has no card, if the counts drift, or if a card names a secret the repo never reads. Detail in `docs/CHANGELOG.md`.
- m271 relay secret presence check: `docs/CLOUDFLARE.md` has a table of every relay, Supabase, Cloudflare and keeper name, whether it was set in the m271 workspace env, and the exact spelling found. None was present, so no alias change was made and no deploy ran. Read time: 2026-12-22 01:38 PST.
- m268 relay `/errors` readiness: confirmed the route is read-only and no aave sender posts to it; `src/webhook.ts` posts keeper events to `/keeper` with `Authorization: Bearer <KEEPER_WEBHOOK_TOKEN>` and fails loudly when `KEEPER_WEBHOOK_URL` or `KEEPER_WEBHOOK_TOKEN` is unset or half set. Deploy steps with exact secret names are in `vinnieboy707/honeycomb-mcp-server` `relay-worker/README.md`. No deploy was run.
- m269 owner onboarding: added `docs/onboarding.html`, an offline page with 22 cards for the tasks only Chenzo can do (secrets, contract and owner steps, deploys, decisions), with progress saved in `localStorage` and a copy button on every command. Six tests in `tests/phone-steps-fixes.test.ts` guard the page. Detail in `docs/CHANGELOG.md`.
- m256 relay token split: `/keeper*` routes read `KEEPER_TOKEN`; `/note` and the other core routes, plus `GET /errors`, read `RELAY_TOKEN`. The test and doc line with source and read time are in `docs/CHANGELOG.md`.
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

- `scripts/layout-check.mjs`: the root allowlist names the new root entries
  (`CHANGELOG.md`, `CONTRIBUTING.md`, `RELEASING.md`, `SECURITY.md`,
  `OPEN-WORK.json`, `handoff`), as the root-file rule in `AGENTS.md` requires.
