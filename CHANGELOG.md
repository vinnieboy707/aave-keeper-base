# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The dated engineering record before this file, with the evidence for every entry
(commits, blocks, transactions, red proofs), is [docs/CHANGELOG.md](docs/CHANGELOG.md).
It stays the place for that detail; this file lists releases.

## [Unreleased]

### Fixed
- R-SEC-5 (2026-12-19): the mainnet phone path (`keeper start`/`keeper live`, `status:mainnet`, `gate:100`) no longer bakes a public ntfy topic. It reads `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` and the new optional `ALERT_NTFY_TOKEN` (sent as `Authorization: Bearer`) from each host, refuses a half-set channel by name, and prints only a masked topic in channel checks. **Set the names on each host before merging** (R-SEC-6).
- R-COR-9 (2026-12-19): the `minProfitBps` comments in `contracts/FlashLiquidator.sol` now say what `_profitFloor` computes (basis points of the debt covered, no oracle read). Comments only: the compiled ABI and runtime code are unchanged, only the metadata hash differs.
- R-COR-1 (2026-12-19): the relay webhook reads its KV binding as `env.RELAY` after the one env check, and six new relay tests pin a missing environment, a missing or half KV binding, a non-string token, the default clock and fetch, and `pushPhone` itself, so the kit's relay mutant sample is caught 3 of 3.
- Kit 1.0.4: the pre-push hook checks only the commits a push brings, so merging main into a branch no longer blocks the push.

### Added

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
