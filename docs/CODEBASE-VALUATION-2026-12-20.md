# Codebase and GitHub portfolio valuation — 2026-12-20

correct as of 2026-12-20 03:45 PT, checked by a second method.

This report values every repository under the GitHub account `vinnieboy707`.
It uses software due-diligence methods like those a bank or an acquirer uses:
evidence from code, git history and test runs, not README claims.

Status: study. Every number in this report is an estimate unless it names a
command that was run and a result that was seen. No secret value is printed
anywhere in this report. Secret findings name a file and a line only.

Evidence window: 2026-12-20, 09:30 to 10:10 UTC. Audit machine: Linux cloud VM,
Node v24.22.1, npm 11.19.1, Python 3.12.3, git 2.43.0, Foundry (forge) installed
for this audit. Disk at the start: 15 GB free of 16 GB.

## 1. Summary

- Repositories found live on the account: 24 (14 public, 10 private). All 24
  cloned and read. None was blocked. One is a single README file and one holds
  a 76-byte README plus a zip file (`dist/fl-v2.zip`).
- Total tracked files: 6,977. Total text code lines: 782,115 (JavaScript,
  TypeScript, Python, Solidity, Shell, SQL, HTML, CSS). This count includes
  archived copies, vendored folders and generated artifacts, so unique
  production code is much smaller.
- Total commits on all default branches: 2,842. First commit: 2025-07-16
  (`Life-hack`). Last commit: 2026-12-20 (`aave-keeper-base`).
- Active human contributors: 1 (Chenzo, `vinnieboy707`). Most commits are
  authored by AI agent identities: Freebuff, Codebuff, Claude, Copilot SWE
  agent, Buffy, gpt-engineer-app. Bus factor is 1.
- Best repository: `aave-keeper-base`, score 89 of 100. Its full gate,
  `npm run verify`, passed here: typecheck, 1,921 unit tests, 15 relay tests,
  two Forge runs (80 unique tests passed: 66 product plus 14 audit; 29 unique
  fork tests skipped), and 36 steps in the verify chain, all green.
- Best Solidity work: `chronos-arb-contracts`, score 83 of 100. 90 Forge tests
  passed here, including 6 live Arbitrum fork tests. 104 tool tests passed.
- Worst security finding: real-looking secret values from `Hydra-termux` in
  `.env.development` (lines 16, 17, 23 and 25, commit `9cfebe5`, 2026-01-26;
  removed from the tracked root file in `93c7186`) are still in the public git
  history and still present in the working tree under `versions/`. The values
  are not printed here. Chenzo must rotate those values.
- Overall valuation, estimate: **USD 60,000 to USD 250,000** (low to high),
  with a central estimate near USD 140,000. This is the value of the whole
  portfolio as it stands today: pre-revenue, unaudited by a third party, one
  maintainer, 22 of 24 repos without a LICENSE file. Three methods are shown
  in section 7; the adopted range comes from the risk-adjusted rebuild method,
  cross-checked against the low rebuild figure, with the income method as a
  lower bound.
- Three fixes with the best value per hour: rotate and scrub the leaked
  `Hydra-termux` values; add a licence and an IP ownership statement to the
  repos; buy one independent audit of the three money contracts (`FlashLiquidator`,
  `RouteExecutor`, `ChronosFlashArbV4`) and publish it (section 9).

### Score table (out of 100)

Weights: Security 20, Correctness and tests 25, Money safety 15,
Documentation 15, Maintainability and operability 15, Product and market 10.

| # | Repository | Visibility | Score |
| --- | --- | --- | --- |
| 1 | aave-keeper-base | public | 89 |
| 2 | chronos-arb-contracts | private | 83 |
| 3 | honeycomb-mcp-server | public | 78 |
| 4 | chronos-console | public | 75 |
| 5 | honeycomb | public | 74 |
| 6 | honeycomb-cells | private | 72 |
| 7 | honeycomb-research | public | 72 |
| 8 | command-board | public | 68 |
| 9 | chronos-console-v2 | private | 67 |
| 10 | buffy-workspace | private | 67 |
| 11 | public-record | public | 66 |
| 12 | chronos-docs | public | 62 |
| 13 | Hydra-termux | public | 62 |
| 14 | arbibot-v0.0.7 | private | 57 |
| 15 | daugherty-INC | public | 57 |
| 16 | arbibot-v0.0.7-main--16- | private | 54 |
| 17 | God-s-eye | private | 54 |
| 18 | FHA-Housing-Simplified- | private | 53 |
| 19 | Vip-Registatiom | public | 47 |
| 20 | Assets-in-control- | public | 46 |
| 21 | Life-hack | private | 45 |
| 22 | bio-dynamic-customs | private | 45 |
| 23 | fl-v2 | public | 42 |
| 24 | Hernandez_Advertisment | public | 39 |

Visibility above is the current state at audit time (2026-12-20). Some
descriptions on GitHub still say "the repo is private" while the repo is now
public. For example `honeycomb-mcp-server` and `chronos-console` are public now.
That mismatch matters because the docs still assume private.

## 2. Method and assumptions

### 2.1 Repository list

I listed the repositories live from the GitHub API with the connected token,
using the authenticated-user endpoint with affiliation owner, collaborator and
organization member. The result was 24 repositories. No repository failed to
clone. Every repository got a shallow clone first and then a full fetch, so
git history could be read for commit counts and secret scanning.

### 2.2 What was measured

- Size: tracked files and text lines counted by language from `git ls-files`.
  "Code lines" means JavaScript, TypeScript, Python, Solidity, Shell, SQL, HTML
  and CSS. JSON, YAML, Markdown and data files are counted apart.
- History: commit count, first and last commit date, author identities, tags,
  branches.
- Tests: exact command run, pass and fail counts. Node test runner output
  counts come from the runner summary lines; unittest counts come from
  `Ran N tests`.
- Build, typecheck, lint: from the repo scripts where they exist.
- Security: a pattern scan of the working tree and of every commit's added
  lines for 15 pattern families (cloud keys, GitHub tokens, PEM blocks, wallet
  private keys, literal secret assignments, API keys in URLs, payment keys,
  and more). Hits were inspected with values masked.
- Money risk: manual read of the two Solidity contracts and the signing,
  policy and payout code of the keeper.
- Dependencies: `npm audit` where a lockfile exists.
- Docs, licence, CI, deploy, bus factor: from the tree.

### 2.3 Scoring assumptions

- Scores are comparable across repos, but a docs-only repo scores low on
  "correctness and tests" because it has no tests to run.
- "Money safety" scores 15 of 15 when a repo has no money path and no key
  handling. A repo that touches money is judged on access control, allowances,
  signing and key separation.
- "Product and market read" scores how a buyer would see demand, traction and
  differentiation. No repo has verified paying customers or verified on-chain
  profit, so no repo scores high here.

### 2.4 Tools that were not available or not used

- No third-party audit was performed. This is a desk review.
- Live chain state was not read directly, except through the fork tests that
  the repos ran. Statements about deployed addresses come from repo docs.
- Slither and other static analysers were not run.
- `npm audit` reports for `Hydra-termux`, `chronos-arb-contracts`,
  `daugherty-INC` and `bio-dynamic-customs` returned no summary line in this
  environment. That is "not checked", not "clean".

## 3. Portfolio inventory

All counts are from the default branch at audit time. Code lines include
archives and vendored code where noted. "Authors" counts distinct git author
identities, including AI agents.

| Repository | Vis. | Arch. | Lang | Files | Code lines | Commits | First | Last | Authors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| aave-keeper-base | pub | no | TS/JS/Sol | 797 | 123,339 | 532 | 2026-12-04 | 2026-12-20 | 7 |
| chronos-console | pub | no | JS/Sol | 1,833 | 166,707 | 599 | 2026-11-27 | 2026-12-19 | 9 |
| chronos-console-v2 | priv | no | JS | 658 | 56,106 | 420 | 2026-11-27 | 2026-12-18 | 3 |
| chronos-arb-contracts | priv | no | Sol | 128 | 39,635 | 28 | 2026-12-07 | 2026-12-19 | 8 |
| Hydra-termux | pub | no | JS | 1,215 | 107,520 | 324 | 2025-12-28 | 2026-12-18 | 5 |
| honeycomb | pub | no | Py | 225 | 29,731 | 73 | 2026-12-07 | 2026-12-18 | 7 |
| honeycomb-cells | priv | no | Py | 51 | 6,739 | 28 | 2026-12-12 | 2026-12-18 | 5 |
| honeycomb-mcp-server | pub | no | Py/JS | 237 | 31,614 | 303 | 2026-12-07 | 2026-12-18 | 8 |
| honeycomb-research | pub | no | JS | 98 | 9,420 | 52 | 2026-12-09 | 2026-12-18 | 4 |
| buffy-workspace | priv | no | JS | 205 | 12,310 | 66 | 2026-12-16 | 2026-12-18 | 6 |
| command-board | pub | no | JS/HTML | 38 | 2,619 | 27 | 2026-12-13 | 2026-12-18 | 3 |
| chronos-docs | pub | no | HTML | 13 | 1,145 | 7 | 2026-12-06 | 2026-12-06 | 3 |
| public-record | pub | yes | Py | 26 | 4,465 | 12 | 2026-02-18 | 2026-11-26 | 3 |
| arbibot-v0.0.7 | priv | yes | TS | 690 | 72,035 | 155 | 2026-02-25 | 2026-12-07 | 3 |
| arbibot-v0.0.7-main--16- | priv | yes | TS | 164 | 52,538 | 2 | 2026-03-31 | 2026-03-31 | 1 |
| Assets-in-control- | pub | yes | JS | 66 | 9,105 | 29 | 2026-02-07 | 2026-12-07 | 4 |
| FHA-Housing-Simplified- | priv | yes | TS | 71 | 11,179 | 23 | 2026-01-21 | 2026-12-07 | 3 |
| God-s-eye | priv | yes | JS | 94 | 8,763 | 34 | 2026-01-03 | 2026-12-07 | 3 |
| Life-hack | priv | yes | JS | 69 | 7,896 | 58 | 2025-07-16 | 2026-12-07 | 3 |
| Vip-Registatiom | pub | yes | TS | 91 | 10,448 | 20 | 2026-01-19 | 2026-12-07 | 4 |
| daugherty-INC | pub | yes | JS | 101 | 10,717 | 40 | 2026-01-25 | 2026-12-07 | 4 |
| bio-dynamic-customs | priv | yes | TS | 104 | 8,084 | 7 | 2025-11-23 | 2025-11-24 | 1 |
| fl-v2 | pub | no | none | 2 | 0 | 2 | 2026-12-09 | 2026-12-09 | 1 |
| Hernandez_Advertisment | pub | yes | none | 1 | 0 | 1 | 2026-01-25 | 2026-01-25 | 1 |

Notes on the counts:

- `Hydra-termux` has a `versions/` folder with four archived builds. The
  current console is the old `chronos-console` package, version 2.9.19, inside
  that repo. `chronos-console` and `chronos-console-v2` carry a copy of the old
  `hydra-termux` tree under `history/` and `ingest/`. The same code appears in
  several repos. Unique code is roughly half of the raw totals.
- `aave-keeper-base` has 178,145 lines of JSON data at commit `7eb8f3a`
  (measured from `git ls-tree -r --name-only 7eb8f3a` for `*.json` files; the
  audit snapshot at `7038c08` had 178,127), mostly cache and evidence files.
  `chronos-console` has 200,709 lines of JSON/YAML data and 67,347 lines of
  Markdown.
- `arbibot-v0.0.7` includes an 11 MB zip in `attached_assets`, which accounts
  for a large part of the repo size.
- Active authors in the last 30 days are mostly agent names. Human authors:
  only `vinnieboy707`.

## 4. Repository findings

### 4.1 aave-keeper-base — score 89 (public, active, 532 commits)

What it does: an autonomous liquidation keeper for Aave V3. It watches
borrower health, checks policy limits, takes an Aave flash loan, liquidates,
swaps collateral, repays the loan and sends profit to a cold owner wallet. Docs
state the active path is Ethereum mainnet, chain 1, run on a phone with Termux.

The money contracts are in `contracts/FlashLiquidator.sol` (1,434 lines):
`FlashLiquidator` (lines 93 to 480) for the Aave liquidation path and
`RouteExecutor` (lines 688 to 1434) for the multi-provider route path. Neither
contract holds funds between transactions. Owner and operator are separate
roles: the owner is a constructor argument, the constructor refuses the same
address for owner and operator with `BadRoles()`, and the deploy script
refuses a keeper-key deployer that names itself as owner (`preDeployRoleFailures`
in `scripts/deploy.ts`). The operator can only start a liquidation, and profit
goes only to the owner. Every approval is reset to 0 after use
(`FlashLiquidator.sol` lines 343, 435, 967, 1182). `FlashLiquidator` has pause,
profit floor, path allowlist and swap-target allowlist; `RouteExecutor` adds
the per-asset trade caps (`setMaxLoan`, lines 916 to 918 and 1315).

Size and history: 797 files, 123,339 code lines, 532 commits in 16 days
(2026-12-04 to 2026-12-20). Authors: Freebuff 406, Buffy 46, vinnieboy707 39,
Freebuff (codebuff) 18, Claude 15, Buffy (codebuff) 7, Buffy (freebuff) 1.

Tests and checks run here (Node 24, fresh `npm ci`):

| Command | Result |
| --- | --- |
| `npm run typecheck` | pass, exit 0 |
| `npm test` | 1,921 tests, 1,921 pass, 0 fail, 247 suites, 164 s, exit 0 |
| `npm run test:relay` | 15 tests, 15 pass, exit 0 |
| `npm run verify` | exit 0, full gate green |
| Forge run 1 inside verify (`forge test`, 12 suites) | 66 passed, 0 failed, 29 skipped (95 total) |
| Forge run 2 inside verify (`FOUNDRY_TEST=tests-audit forge test`, 13 suites) | 80 passed, 0 failed, 29 skipped (109 total; repeats the 12 product suites and adds the 14-test audit suite) |
| `npm audit` (prod and full) | 0 vulnerabilities |

The 29 unique skipped fork tests need a fork RPC; they skip by design when
`FORK_RPC_URL` is not set. The two Forge runs count the same 29 fork tests
twice, so the table shows 58 skipped entries in total.

Security and money risk: the working tree holds no secret values. Hits from the
pattern scan are test fixtures that prove redaction works (`tests/redaction.test.ts`
line 19, `tests/logger.test.ts` lines 99 and 116, `tests/hub-ingest-fake.test.ts`
line 369, `tests/rpc-pool.test.ts` line 22, and others). `src/signer.ts` lines 79
and 82 are the names of the keystore file and its environment fields, not secret
values. No empty catch blocks in `src/`. Failed reads render as FAILED, and
tests prove it. Docs include a threat-to-control matrix with evidence per row,
an honest "not covered" list, a keys doc and a money-handling standard.
Remaining risk: no third-party audit; large surface (458 tracked code files at
commit `7eb8f3a` with code extensions: TS, JS, MJS, CJS, Solidity, Shell, SQL,
HTML and CSS) maintained by one person with agents; gate takes about ten minutes.

Docs, licence, CI, deploy: 137 files in `docs/`; bilingual README; SECURITY.md;
AGENTS.md with handoff protocol; CONTRIBUTING.md; RELEASING.md. Three CI
workflows: verify, deploy (manual, environment-gated, dry-run by default) and
self-heal. Deploy uses systemd units in `deploy/systemd` and a relay worker.
No LICENSE file. No licence field in package.json, and the package is private.

Score: Security 18, Correctness and tests 23, Money safety 14,
Documentation 15, Maintainability 12, Product and market 7 = 89.

### 4.2 chronos-arb-contracts — score 83 (private, active, 28 commits)

What it does: the flash-loan arbitrage executor for Arbitrum One. Canonical
contract is `src/ChronosFlashArbV4.sol` (1,051 lines). V1 to V3 are lineage;
V2 is live at `0x3183…D076` and inert per docs. V4 is not deployed.

Access control: owner and operator are constructor arguments, must differ, and
the deployer cannot be owner. `withdraw` has no recipient argument and always
pays the owner. Caps default to 0 at deploy, so every loan is refused until the
owner configures caps. Guardian pause exists. Reentrancy guard, allowlisted
routers and pools, slippage and profit-floor errors are in the source. Deploy
is two transactions with two keys (script `script/Deploy.s.sol`).

Tests run here with Foundry installed by this audit:

| Command | Result |
| --- | --- |
| `forge test` | 7 suites, 90 tests passed, 0 failed, 0 skipped, 11 s |
| live fork tests inside the above | 6 passed (Aave pool identity, config addresses, roles on fork, Dromos pool, Aave callback refusal, SwapRouter02 ABI) |
| `node --test tools/*.test.cjs` | 104 tests, 104 pass, 0 fail |

Security and money risk: the only pattern hits are in vendored `lib/forge-std`
(`StdChains.sol` line 204 uses a sample Infura URL). Working tree is clean of
secrets. Docs state honestly: no third-party audit, gas not measured on chain,
profit paths proven against mock semantics and live fork state, not live
liquidity. The executor signs EIP-1559 locally from `CHRONOS_OPERATOR_KEY` and
has a read-only sender with method allowlisting.

Docs, licence, CI, deploy: README (171 lines), `reports/AUDIT.md`,
`reports/ADDRESSES.md`, AGENTS.md. No LICENSE. No CI workflow in this repo;
tests are local commands. Deploy script and verify folder exist.

Score: Security 16, Correctness and tests 22, Money safety 14,
Documentation 13, Maintainability 12, Product and market 6 = 83.

### 4.3 chronos-console — score 75 (public, active, 599 commits)

What it does: read-only flash-loan opportunity console for Arbitrum One. It
scans 11 venues, quotes routes, has a terminal dashboard, a shadow test of the
exact contract call and a promotion rule. The repo also holds a one-page site,
a static Worker in `deploy/worker.js`, Supabase edge functions, `tooling/`
research scripts and a copy of old Hydra/Chronos history under `history/`.

Size and history: 1,833 files, 166,707 code lines (includes 202 test files and
archived copies), 599 commits. Authors: Codebuff 295, vinnieboy707 160,
Claude 95, Freebuff 19, Freebuff (codebuff) 15, chronos 10, Chronos 2, buffy 2.

Tests run here (in `ingest/chronos-console`, the sealed console package):

| Command | Result |
| --- | --- |
| `npm ci` then `npm audit --omit=dev` | 0 vulnerabilities |
| `sh vendor/trim-deps.sh node_modules` then `node bin/chronos.cjs verify` | exit 0; 274 code files + 7 libraries match the seal from 2026-12-19T17:19:27Z |
| `node bin/chronos.cjs test` | 1,440 tests, 1,420 pass, 1 fail, 19 skipped, 195 s, exit 1 |

The one failure is `test/openwork.test.cjs` line 19: the work ledger has open
items older than the staleness limit (29 to 37 hours with no progress note). It
is a time-based process check, not a code bug. Without the trim step, verify
fails on the first run because `node_modules` does not match the sealed copy.

Security and money risk: the seal verifies every release file against
`SEAL.json`. Pattern hits are redaction tests and those same tests copied into
the archived `ingest/chronos-console/test` tree, for example
`test/console.test.cjs` line 131 (a fake key built from `'a'.repeat(64)` plus a
test token) and `test/gcpguard.test.cjs` lines 63, 132, 134, 135. No live
secret was found in this repo's tree or history. The console can send live
transactions through the executor in live mode; docs say the live contract is
inert and no key is held by the console. The docs list blockers including an
operator key agent and an audit. 21 catch blocks carry an explicit "ignore"
comment, which is documented, not silent.

Docs, licence, CI, deploy: very large docs set (MAINNET-STATE, RUNBOOK,
POLICIES, HANDOFF, docs/ with 16 files plus `ingest/chronos-console/docs`).
Honest status line: deployed contract is inert, no receipts, grant applications
not submitted. CI workflow `gate.yml`: install, trim, prod audit, seal verify,
release-check. Deploy: static Cloudflare Worker plus Supabase. No LICENSE. No
root package.json; the real package sits under `ingest/chronos-console`.

Score: Security 15, Correctness and tests 19, Money safety 12,
Documentation 14, Maintainability 9, Product and market 6 = 75.

### 4.4 chronos-console-v2 — score 67 (private, active, 420 commits)

What it does: a fresh Chronos console repository with clean workflow
registrations. The sealed package inside it is dated 2026-12-10 and has 231
code files and 7 libraries, older than the v1 seal of 2026-12-19 with 274 files.
It shares its first commits with `chronos-console` (same 295 Codebuff commits).
Diff against v1 shows 265 differing files. This is a duplicate, older line.

Tests run here:

| Command | Result |
| --- | --- |
| `npm ci`, `npm audit --omit=dev` | 0 vulnerabilities |
| `sh vendor/trim-deps.sh node_modules` then `node bin/chronos.cjs verify` | exit 0, seal 2026-12-10T04:56:32Z, 231 code files |
| `node bin/chronos.cjs test` | 848 tests, 841 pass, 3 fail, 1 cancelled, 3 skipped |

Failures: `test/cycles.test.cjs` (suite-level failure), `test/providers.test.cjs`
(suite-level failure), `test/engine-service.test.cjs` line 95 (timed out waiting
for first scan), `test/v2engine.test.cjs` (cancel; the "engine end to end" test
timed out at 124 s). These are timeouts in this container and crashes in two
suites; cause was not traced further.

Security and money risk: same pattern as v1, including the same fake-key
fixtures copied from Hydra history. No live secret found. Ceiling is lower than
v1 because it is a superseded duplicate and the tests fail.

Docs, licence, CI, deploy: AGENTS.md, HANDOFF, POLICIES, MAINNET-STATE;
`gate.yml`; `deploy/worker.js`. No README in the usual sense (a short one),
no LICENSE.

Score: Security 14, Correctness and tests 16, Money safety 12,
Documentation 13, Maintainability 7, Product and market 5 = 67.

### 4.5 Hydra-termux — score 62 (public, active, 324 commits)

What it does: today this repo's README describes the Chronos console, version
2.9.19, an Arbitrum One flash-loan arbitrage system with a 24/7 engine, shadow
test, terminal dashboard, autopilot installer, phone alerts and a Google Cloud
KMS signing path. History shows it started as `hydra-termux`, a security
scanner and pentest-style toolkit; `versions/v2.0.0-2026-10-23-vault` contains
an `exploit_core` folder, and the history archive includes files like
`email_ip_pentest_quick.sh`. Four archived versions sit inside `versions/`.

Size and history: 1,215 files, 107,520 code lines (includes `versions/` archive),
324 commits, 2025-12-28 to 2026-12-18. Authors: copilot-swe-agent[bot] 231,
vinnieboy707 76, Claude Opus 4.8 8, dependabot[bot] 7, Claude 2.

Tests run here (fresh `npm ci`, 367 MB `node_modules`):

| Command | Result |
| --- | --- |
| `npm ci` | exit 0 |
| `npm test` | 87 tests, 84 pass, 2 fail, 1 skipped, exit 1 |

Failures: `test/autopilot.test.cjs` line 33 (the written config file did not
contain the expected `OPENROUTER_API_KEY=...` test line), and
`test/engine-service.test.cjs` line 95 (`timed out waiting for first scan and
its profit check`, 127 s). The first failure is a real assertion failure in this
environment; the second is a timeout in a long end-to-end test.

Security and money risk: **real secret leak in public history and the working
tree.** `.env.development` was committed in `9cfebe5` on 2026-01-26 and removed
from the tracked root file in `93c7186` on 2026-11-24. The leaked values are
still in the public git history at `.env.development` line 16 (`JWT_SECRET`,
33 chars, not a placeholder), line 17 (`SESSION_SECRET`, 37 chars), line 23
(`POSTGRES_PASSWORD`, 14 chars), line 25 (`DATABASE_URL`, 68 chars, includes
the password), and they are still present in the working tree under
`versions/`. No value is printed here. **Chenzo must rotate all four values.**
The working tree also has `test/alerts.test.cjs` line 41 and
`test/engine-service.test.cjs` line 60 (test fixtures),
`versions/v1.0.0…/deploy-docker.sh` line 170 (an echoed string),
`versions/v1.0.0…/exportManager.js` line 354 (a masked password field) and
`versions/v2.0.0…/API_REGISTRY.md` line 12 (an Alchemy-style URL); those other
strings are not the leaked values. Seven empty catch blocks exist in the
current code. The repo is public and carries an offensive-security lineage in
its archive; a bank or buyer will flag both.

Docs, licence, CI, deploy: 399-line README, 37 files in `docs/`, CHANGELOG,
`SEAL.json`, one CI workflow `ci.yml` (syntax check plus `npm test`). No
LICENSE. No SECURITY.md.

Score: Security 9, Correctness and tests 17, Money safety 10,
Documentation 13, Maintainability 7, Product and market 6 = 62.

### 4.6 honeycomb, honeycomb-cells, honeycomb-mcp-server, honeycomb-research

These four Python-first repos are the Honeycomb platform: a council and cell
architecture with governed rules, a stdlib-only MCP server with a Cloudflare
relay worker, a read-only research loop and shared agent handoff rules. All
use stdlib-only Python where stated. All have no README at root except
`honeycomb-mcp-server`, and none has a LICENSE file.

#### honeycomb — score 74 (public, 73 commits)

What it does: the Honeycomb core: council, cells, canon, governance scripts,
systemd units, handoff kit, SQLite/Supabase audit snapshots. Docs describe the
council architecture; status is "draft 1.0.0, structure only".

Size: 225 files, 29,731 code lines, 73 commits, 7 authors (Buffy 28, Claude 15,
vinnieboy707 15+4, Freebuff 5+4+2).

Tests: `python3 -X dev -W error -m unittest discover -s tests` ran 683 tests,
all OK, 25.7 s, exit 0. Node handoff test: `node --test .agents/test/handoff.test.mjs`
25 pass, 0 fail.

Security: no live secret. Hits are test fixtures: `tests/test_cell_log.py`
lines 37, 111, 211 and `tests/test_rule_contracts.py` line 87 write a fake PEM
header; `tests/test_readiness.py` line 28 sets a fake SECRET string. CI
`verify.yml` runs a secret scan and rule checks. No money path.

Docs: no README.md; 24 files in `docs/` including COUNCIL.md, CONTRACT.md,
VOCABULARY.md, system map. SECURITY.md and AGENTS.md present. CI `verify.yml`.
Dockerfile and systemd units exist. No LICENSE.

Score: Security 14, Correctness and tests 20, Money safety 13,
Documentation 11, Maintainability 11, Product and market 5 = 74.

#### honeycomb-cells — score 72 (private, 28 commits)

What it does: the cell-side Python code: rotation, council, candles, cell log.
Size: 51 files, 6,739 code lines, 28 commits, 5 authors.

Tests: `python3 -X dev -W error -m unittest discover -s tests` ran 39 tests,
all OK, 0.04 s, exit 0.

Security: no secret hits in tree or history. No money path.

Docs: no README; 14 files in `docs/`; AGENTS.md; systemd unit. CI `verify.yml`.
No LICENSE.

Score: Security 14, Correctness and tests 19, Money safety 13,
Documentation 10, Maintainability 11, Product and market 5 = 72.

#### honeycomb-mcp-server — score 78 (public, 303 commits)

What it does: a stdlib-only MCP server (stdio, HTTP, SSE), SQLite vault, HTTP
layer, web terminal, plus `relay-worker/` for Cloudflare Workers with KV, and
an agent handoff kit. README states version 22.0.0-real-execution.

Size: 237 files, 31,614 code lines, 303 commits, 8 authors (vinnieboy707 250,
Buffy 23+2+1, Claude 16, Freebuff 6+2+1).

Tests:

| Command | Result |
| --- | --- |
| `python3 -X dev -W error -m unittest discover -s tests` | 315 tests, all OK, 9.2 s, exit 0 |
| `node --test test/*.test.mjs` in `relay-worker/` | 14 tests, 14 pass, exit 0 |
| `node --test .agents/test/handoff.test.mjs` | 25 pass, exit 0 |

Security: no live secret. Hits are fake PEM and secret fixtures in
`tests/test_cell_log.py` lines 35, 109, 209 and `tests/test_envfile.py` line 31.
No dependency risks: requirements.txt is empty on purpose (stdlib only). The
relay worker contains intent gates and keeper-related tests, so its code is
near the money path; docs list trading policy in `relay-worker/TRADING.md`.

Docs: 423-line README, 32 files in `docs/`, SECURITY.md, AGENTS.md, Dockerfile,
docker-compose, systemd unit, wrangler config. CI `verify.yml` and `relay.yml`.
No LICENSE.

Score: Security 15, Correctness and tests 21, Money safety 12,
Documentation 13, Maintainability 11, Product and market 6 = 78.

#### honeycomb-research — score 72 (public, 52 commits)

What it does: a permanent read-only research loop for Honeycomb. It wakes
every 15 minutes, reads free public data, stores state in SQLite and turns docs
into plans. No transactions, no wallet keys, one optional hub key.

Size: 98 files, 9,420 code lines, 52 commits, 4 authors. Zero dependencies.

Tests: `npm test` ran 74 tests, 74 pass, 0 fail, exit 0. A stats gate
(`check:stats`) also exists.

Security: no secret hits. No money path. Docs: 226-line README, RIVALS.md,
SECURITY.md, AGENTS.md, 8 files in `docs/`, systemd unit. No LICENSE. No CI
workflow.

Score: Security 14, Correctness and tests 17, Money safety 13,
Documentation 12, Maintainability 11, Product and market 5 = 72.

### 4.7 Supporting active repos

#### command-board — score 68 (public, 27 commits)

What it does: two static pages with no build step and no dependencies. The
board shows project health (owner sign-in), uptime blockers, live Base reads,
audit gaps and decisions.

Size: 38 files, 2,619 code lines, 27 commits, 3 authors (Claude 14,
vinnieboy707 12, Freebuff 1).

Tests: `npm test` runs `node check.js && node test/loop-health.test.js` and
fails, exit 1, with 2 of 19 checks failed. The failures are self-referential:
`READINESS.md` line 44 documents the five secret patterns that `check.js`
scans for (`service_role`, `sb_secret_`, JWT, PEM, `sk_live_`) and the scan
then flags its own documentation. `node test/loop-health.test.js` alone prints
`PASS: 8 loop-health tests`. Handoff test: 25 pass. So the shipped tree does
not pass its own gate on main.

Security: zero dependencies; the only key a page may carry is a publishable
one, and the check proved that. Secret-scan hits are the doc false positive
above. No money path.

Docs: 37-line README, SECURITY.md, AGENTS.md, READINESS.md, OPEN-WORK.json. No
CI. No LICENSE.

Score: Security 14, Correctness and tests 15, Money safety 13,
Documentation 11, Maintainability 11, Product and market 4 = 68.

#### buffy-workspace — score 67 (private, 66 commits)

What it does: the private Buffy workspace: rules, policies, plans, scripts,
job data, ledger snapshots and site files. It is the operating memory of the
agent setup rather than a product.

Size: 205 files, 12,310 code lines, 22,574 lines of JSON data, 5,037 lines of
Markdown, 66 commits, 6 authors (vinnieboy707 45, Buffy 13+1+1,
Freebuff 4, Claude 2).

Tests: `node --test scripts/*.test.mjs` ran 84 tests, 84 pass, 0 fail, exit 0.
A nightly GitHub workflow, `method-report.yml`, tests and writes a report.

Security: no secret hits in tree or history. `jobs/wallets/last.json` holds
wallet names, 42-character addresses, balances and RPC host URLs only, no keys.
No signing code.

Docs: no README; INDEX.md, AGENTS.md, RULES.md, POLICIES.md,
DEFINITIONS.md, PROFILE.md and 7 files in `docs/`. No LICENSE.

Score: Security 14, Correctness and tests 16, Money safety 12,
Documentation 12, Maintainability 9, Product and market 4 = 67.

#### chronos-docs — score 62 (public, 7 commits)

What it does: generated documentation and reports for Chronos, published with
GitHub Pages because the console repo had to stay private on the Free plan.
Size: 13 files, 1,145 code lines (HTML/CSS/JS), one small zip, 7 commits.

Build, typecheck, lint, tests: no package.json, no scripts, no tests exist. No
command can run.

Security: static pages, no secrets, no source code. Money path: none.
Docs: 35-line README. No LICENSE, no CI.

Score: Security 17, Correctness and tests 5, Money safety 15,
Documentation 12, Maintainability 10, Product and market 3 = 62.

#### public-record — score 66 (public, archived, 12 commits)

What it does: a Python/Flask app that gathers public records in one place:
property records, business registration and similar APIs, with an env loader.
Size: 26 files, 4,465 code lines, 12 commits, 3 authors.

Tests: `python3 -m unittest discover -s tests` failed first on a missing
`dotenv` module. After installing `requirements.txt` into a temporary venv,
4 tests ran, 4 pass, OK, exit 0.

Security: `.env.example` only; no secret hits. Dependencies: requests,
python-dotenv, flask, flask-cors (unpinned upper versions). No money path.

Docs: 307-line README, API_SUMMARY, DEPLOYMENT; no LICENSE, no CI. Archived.

Score: Security 14, Correctness and tests 12, Money safety 14,
Documentation 10, Maintainability 11, Product and market 5 = 66.

### 4.8 Archived repositories

These repos are archived on GitHub. Most were built by GitHub Copilot SWE
agent and later by Claude. They are old prototypes. A bank review treats them
as legacy inventory with low value and some liability.

| Repository | Score | What it is | Evidence from this audit |
| --- | --- | --- | --- |
| arbibot-v0.0.7 | 57 | TypeScript arbitrage bot from Replit (155 commits, 152 by Replit identity): server, client, executor, flash-loan contract ABI, Drizzle DB | `npx vitest run`: 7 files, 46 tests, 44 pass, 2 fail (`should return null when ETH_RPC_URL is not set`, `should limit recent alerts to max 8`); 77 deps, no CI, no README, 11 MB zip in repo, no secret hits |
| arbibot-v0.0.7-main--16- | 54 | 2-commit snapshot of the same bot | Same package as above; not run separately; 164 files, private |
| daugherty-INC | 57 | Consultation and booking site for tattoo artist Nate Daugherty, with backend and frontend | `install:all` script exit 0; frontend Vite build exit 0; no test run; docs extensive; MIT in package.json, no LICENSE file; no secret hits |
| God-s-eye | 54 | Mapping app with satellite view, property lines, live feeds; 3 CI workflows | `npx jest` fails before tests: `jest-environment-jsdom` not installed; MIT LICENSE; no secret hits |
| FHA-Housing-Simplified- | 53 | Next.js app for FHA and USDA loan applications | `npm ci` exit 0; `next build` exit 0; no tests exist; `npm audit --omit=dev` reports high and moderate advisories; Unlicense text in LICENSE, ISC in package.json |
| Vip-Registatiom | 47 | TypeScript DMV vehicle registration platform with Supabase and Docker | `npm run build` (tsc) exit 0; `lint` exit 2 (eslint migration/config error); `test` script is a placeholder that prints "Tests will be added" and exits 0; `npm audit --omit=dev`: 12 advisories (2 low, 6 moderate, 3 high, 1 critical); `.env.supabase` in tree holds placeholder-like values only |
| Assets-in-control- | 46 | JavaScript wallet manager for staked crypto assets | `npm install` exit 0; `node server/loadEnv.test.js`, `node test-validation-chain.js`, `node test-recovery-system.js` all exit 0 (ad-hoc scripts, not a test framework); `npm audit --omit=dev`: 26 advisories (2 low, 10 moderate, 12 high, 2 critical) |
| Life-hack | 45 | Demo payment processing app (README carries a demo/education disclaimer) | `npm run lint` exit 0; client `react-scripts test` 1 test pass; `npm audit --omit=dev`: 9 advisories (3 moderate, 5 high, 1 critical); no LICENSE file |
| bio-dynamic-customs | 45 | Vite marketing site, generated by Lovable, with Supabase | `npm ci` exit 0; Vite build exit 0; `lint` exit 1 with 25 problems (13 errors); no tests; `.env` in tree has `VITE_SUPABASE_PROJECT_ID`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_SUPABASE_URL` on lines 1 to 3 (publishable key, client-side by design, private repo); README is Lovable boilerplate |
| fl-v2 | 42 | Public download page for a FlashLiquidator v2 phone bundle | 2 files: 76-byte README and `dist/fl-v2.zip` (76 KB); no code to scan; no tests; no LICENSE |
| Hernandez_Advertisment | 39 | One-file project idea: advertising platform tied to Secretary of State data | 1 file, `README.md`, 3 lines, 369 bytes; no code |

## 5. Security and secret findings (locations only)

No value is printed. Lines refer to the default branch at audit time unless a
commit is named.

| Severity | Repo | Location | Finding | Action |
| --- | --- | --- | --- | --- |
| High | Hydra-termux | `.env.development` lines 16, 17, 23, 25 in commit `9cfebe5` (2026-01-26), removed from the tracked root file in `93c7186`; also still present in the working tree under `versions/` | Real-looking `JWT_SECRET`, `SESSION_SECRET`, `POSTGRES_PASSWORD` and `DATABASE_URL` with password, still in public git history and still in the working tree under `versions/` | Chenzo must rotate all four now, remove them from the working tree under `versions/`, then rewrite history or make the repo private; assume the values are compromised |
| Low | Vip-Registatiom | `.env.supabase` lines 2, 3, 4, 10, 11, 17, 20 | Values match placeholder patterns (short, words like your/example) | None if truly placeholders; confirm once, then delete the file from the repo |
| Low | bio-dynamic-customs | `.env` lines 1 to 3 | Publishable Supabase key and URL in a private repo | Low risk because the key is client-side by design; remove the file anyway |
| Info | aave-keeper-base | `tests/redaction.test.ts` line 19; `tests/logger.test.ts` lines 99, 116; `tests/rpc-pool.test.ts` line 22; `tests/terminal-style.test.ts` line 119; `tests/hub-ingest-fake.test.ts` line 369; `tests/keeper-command.test.ts` lines 358, 366; `tests/gate-100.test.ts` line 160; `cloud-brain/test/07-watch-alerts-tick.test.ts` line 139; `src/signer.ts` lines 79, 82 | Deliberate test fixtures for redaction, and env-name constants in signer | No action; keep as fixtures |
| Info | chronos-console / chronos-console-v2 | `ingest/chronos-console/test/console.test.cjs` line 131; `test/gcpguard.test.cjs` lines 63, 132, 134, 135; `test/handoffreport.test.cjs` line 21; `test/alerts.test.cjs` line 41; `test/engine-service.test.cjs` lines 60 or 61 and 73 | Deliberate fake-key fixtures in redaction tests | No action |
| Info | honeycomb / honeycomb-mcp-server | `tests/test_cell_log.py` lines 35, 37, 109, 111, 209, 211; `tests/test_rule_contracts.py` line 87; `tests/test_readiness.py` line 28; `tests/test_envfile.py` line 31 | Fake PEM headers and fake secret strings in tests | No action |
| Info | Hydra-termux | `test/alerts.test.cjs` line 41; `test/engine-service.test.cjs` line 60; `versions/v1.0.0…/deploy-docker.sh` line 170; `versions/v1.0.0…/exportManager.js` line 354; `versions/v2.0.0…/API_REGISTRY.md` line 12 | Test fixtures, a masked field and a sample Alchemy URL; these are not the leaked values | Review once. The separate leaked values under `versions/` are covered by the High row and need rotation by Chenzo |
| Info | chronos-arb-contracts | `lib/forge-std/src/StdChains.sol` line 204; `lib/forge-std/test/StdChains.t.sol` line 43 | Upstream sample Infura URL inside vendored forge-std | No action |
| Info | command-board | `READINESS.md` line 44 | Documents the secret pattern names, so `check.js` flags the repo's own docs | Reword line 44 and keep the gate green |

Other security observations:

- Approvals and allowances: in `FlashLiquidator.sol` every approval is reset
to zero after use; in `ChronosFlashArbV4.sol` repayment uses exact allowances
through the documented lenders; none of the three money contracts holds funds
between transactions.
- Access control: all three money contracts split owner (cold) from operator
(hot). The owner receives profit. The operator cannot withdraw or change roles.
Caps on Chronos V4 start at zero.
- Signing: the aave keeper accepts a keystore file for the keeper role
(`PRIVATE_KEY` or `KEYSTORE_FILE`) and a separate one for the deploy role
(`DEPLOY_KEY` or `DEPLOY_KEYSTORE_FILE`), not the cold owner key; the owner key
never needs to exist on any host. It refuses two signing sources at once.
Chronos executor signs EIP-1559 locally with the operator key and has a
read-only sender.
- Silent failure: aave has 0 empty catch blocks; Chronos console has 21 catch
blocks with explicit ignore comments; Hydra has 7 empty catch blocks.
- Vulnerable dependencies found: Assets-in-control- 26 (2 critical),
Vip-Registatiom 12 (1 critical), Life-hack 9 (1 critical), FHA high and
moderate. All other audited runtime trees reported 0, except the four repos
listed in section 2.4 that gave no audit summary.

## 6. Score breakdown for every repository

Weights: Security 20, Correctness and tests 25, Money safety 15,
Documentation 15, Maintainability 15, Product and market 10.

| Repository | Sec | Tests | Money | Docs | Maint | Product | Total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| aave-keeper-base | 18 | 23 | 14 | 15 | 12 | 7 | 89 |
| chronos-arb-contracts | 16 | 22 | 14 | 13 | 12 | 6 | 83 |
| honeycomb-mcp-server | 15 | 21 | 12 | 13 | 11 | 6 | 78 |
| chronos-console | 15 | 19 | 12 | 14 | 9 | 6 | 75 |
| honeycomb | 14 | 20 | 13 | 11 | 11 | 5 | 74 |
| honeycomb-cells | 14 | 19 | 13 | 10 | 11 | 5 | 72 |
| honeycomb-research | 14 | 17 | 13 | 12 | 11 | 5 | 72 |
| command-board | 14 | 15 | 13 | 11 | 11 | 4 | 68 |
| chronos-console-v2 | 14 | 16 | 12 | 13 | 7 | 5 | 67 |
| buffy-workspace | 14 | 16 | 12 | 12 | 9 | 4 | 67 |
| public-record | 14 | 12 | 14 | 10 | 11 | 5 | 66 |
| chronos-docs | 17 | 5 | 15 | 12 | 10 | 3 | 62 |
| Hydra-termux | 9 | 17 | 10 | 13 | 7 | 6 | 62 |
| arbibot-v0.0.7 | 12 | 14 | 9 | 11 | 7 | 4 | 57 |
| daugherty-INC | 12 | 7 | 12 | 12 | 9 | 5 | 57 |
| arbibot-v0.0.7-main--16- | 12 | 13 | 9 | 11 | 5 | 4 | 54 |
| God-s-eye | 9 | 8 | 14 | 11 | 8 | 4 | 54 |
| FHA-Housing-Simplified- | 8 | 7 | 14 | 10 | 9 | 5 | 53 |
| Vip-Registatiom | 8 | 7 | 9 | 11 | 7 | 5 | 47 |
| Assets-in-control- | 8 | 11 | 6 | 11 | 6 | 4 | 46 |
| Life-hack | 8 | 12 | 5 | 10 | 7 | 3 | 45 |
| bio-dynamic-customs | 11 | 5 | 14 | 4 | 7 | 4 | 45 |
| fl-v2 | 16 | 5 | 12 | 2 | 3 | 4 | 42 |
| Hernandez_Advertisment | 18 | 0 | 15 | 2 | 2 | 2 | 39 |

## 7. Valuation (all figures are estimates)

### 7.1 Method 1: cost to rebuild

Hours are estimates of the effort a capable team needs to reproduce the same
artifacts: code, contract, tests, docs, CI and deploy scripts. The estimates
give credit for AI assistance, which is how most of this code was written. A
team without AI help would need more hours.

| Repository | Low h | Mid h | High h |
| --- | --- | --- | --- |
| aave-keeper-base | 1,200 | 2,000 | 3,500 |
| chronos-console | 1,000 | 1,800 | 3,000 |
| chronos-arb-contracts | 200 | 400 | 800 |
| Hydra-termux | 400 | 800 | 1,500 |
| honeycomb-mcp-server | 250 | 450 | 800 |
| honeycomb | 250 | 450 | 800 |
| honeycomb-research | 120 | 220 | 400 |
| chronos-console-v2 | 150 | 300 | 500 |
| honeycomb-cells | 80 | 150 | 280 |
| buffy-workspace | 100 | 180 | 320 |
| command-board | 40 | 70 | 120 |
| public-record | 80 | 150 | 280 |
| chronos-docs | 20 | 40 | 70 |
| arbibot-v0.0.7 | 300 | 550 | 1,000 |
| FHA-Housing-Simplified- | 120 | 220 | 380 |
| Vip-Registatiom | 120 | 220 | 380 |
| God-s-eye | 100 | 180 | 300 |
| Assets-in-control- | 100 | 180 | 300 |
| Life-hack | 80 | 150 | 260 |
| daugherty-INC | 100 | 180 | 300 |
| arbibot-v0.0.7-main--16- | 50 | 100 | 180 |
| bio-dynamic-customs | 40 | 80 | 150 |
| fl-v2 | 10 | 20 | 40 |
| Hernandez_Advertisment | 1 | 2 | 4 |
| **Total** | **4,911** | **8,892** | **15,664** |

Rate assumptions per hour (blended, including overhead):

- Low: USD 50 per hour, a mid-level contract team with AI tools.
- Mid: USD 100 per hour, a senior full-stack and smart-contract contractor.
- High: USD 175 per hour, a specialist on-chain team that includes review time.

Cost to rebuild:

| Scenario | Hours | Rate | Cost (estimate) |
| --- | --- | --- | --- |
| Low | 4,911 | USD 50 | about USD 245,000 |
| Mid | 8,892 | USD 100 | about USD 889,000 |
| High | 15,664 | USD 175 | about USD 2,741,000 |

So the raw replacement cost of the whole portfolio is an estimated
**USD 0.25M to USD 2.74M**, central about **USD 0.89M**.

### 7.2 Method 2: risk-adjusted replacement or market value

The cost-to-rebuild figure is what a buyer would pay for a clean, licensed,
tested, audited, revenue-producing version. This portfolio is not that. I
apply these discounts, each an estimate:

| Risk factor | Discount |
| --- | --- |
| Pre-revenue: no verified income or on-chain profit | 40 to 55 percent |
| No third-party audit of the three money contracts | 15 to 25 percent |
| Bus factor 1, one human author, agents do most commits | 10 to 20 percent |
| No LICENSE on most repos, and AI-generated provenance questions | 10 to 15 percent |
| Leaked secrets in public history and the working tree under `versions/` of Hydra-termux | 5 to 10 percent |
| Duplicated and superseded repos inflate the line count | 5 to 10 percent |

Combined, the reasonable discount is about 70 to 90 percent off the mid
rebuild cost:

- Optimistic: USD 889,000 times 25 percent, about **USD 222,000**.
- Pessimistic: USD 889,000 times 10 percent, about **USD 89,000**.
- Cross-check with the low rebuild figure: USD 245,000 times 25 to 40 percent,
  about **USD 61,000 to USD 98,000**.

### 7.3 Method 3: income approach

Verified income: USD 0. No repo, log or doc shows a paid invoice, a customer or
a verified on-chain profit receipt. `chronos-console` docs say the live
contract is inert, has no receipts, and that a screener enumerated 460 cycles
with 0 passing the profit screen at the time it ran. `aave-keeper-base` docs
say no owner send was made on mainnet. So an income-based valuation gives an
option value only: an estimated **USD 0 to USD 50,000** for the chance that the
keeper or arbitrage stack earns later.

### 7.4 Overall range

| Basis | Low (estimate) | High (estimate) |
| --- | --- | --- |
| Cost to rebuild (Method 1) | USD 245,000 | USD 2,741,000 |
| Risk-adjusted market value (Method 2) | USD 60,000 | USD 250,000 |
| Income and option value (Method 3) | USD 0 | USD 50,000 |
| **Adopted overall range** | **USD 60,000** | **USD 250,000** |

Central estimate: about USD 140,000. Every figure in this section is an
estimate. If the three money contracts get a clean third-party audit, a live
profitable track record, proper licences and a real team behind them, the
range would move toward USD 0.4M to USD 0.9M (estimate). If the leaked
Hydra-termux values were used for anything live, the range drops to near zero
for that repo and the accounts it protects.

## 8. Risks that cut value in a bank or buyer review

1. No verified revenue. No customer contracts, invoices or on-chain receipts.
2. No third-party audit on any of the three money contracts. The repos say so
   openly.
3. Bus factor 1. One human author; most commits are AI agents. No team, no
   on-call rotation.
4. Leaked real-looking secrets in the public git history and the working tree
   under `versions/` of `Hydra-termux`. Chenzo must rotate them.
5. 22 of 24 repos have no LICENSE file. Default copyright blocks buyers and
   open-source users. AI-generated provenance needs a clear IP statement.
6. IP ownership is not documented. No assignment, no contractor terms, no
   proof that no employer or client has a claim.
7. Duplicated code across `Hydra-termux`, `chronos-console`,
   `chronos-console-v2`, and archived snapshots. The raw line count overstates
   the unique asset.
8. The docs are usually excellent, but they also record open blockers. Some
   repositories now public still say "the repo is private" in their docs.
9. Failing gates on main: `command-board` check fails 2 of 19, Chronos console
   fails 1 of 1,440 tests, `Hydra-termux` fails 2 of 87, `chronos-console-v2`
   fails 3 of 848 plus 1 cancelled.
10. Archived prototypes ship known vulnerable dependencies (4 repos with
    critical advisories) and `Hydra-termux` carries an offensive-security
    archive (an `exploit_core` folder and pentest scripts).
11. Operational key risk: both money systems rely on cold owner keys and hot
    operator keys held by one person on phones. Loss of a device or key is not
    covered by insurance or a recoverable custody process.
12. Markets: liquidation and arbitrage are dominated by fast professional
    searchers. The repos' own docs say a small bankroll cannot compete on
    major pairs.

## 9. Three fixes that raise value most per hour

1. Rotate and scrub the leaked `Hydra-termux` values (about 1 to 3 hours).
   Chenzo must rotate the four values in `.env.development` lines 16, 17, 23
   and 25. Remove them from the working tree under `versions/` as well as the
   tracked root file, then remove the secret from public history (force rewrite
   or make the repo private). This removes the only high-severity security
   finding. Value effect: removes a direct reason for a buyer to walk away.
2. Add a LICENSE and an IP ownership statement to the 22 repos without one (2
   have a LICENSE file: `God-s-eye` and `FHA-Housing-Simplified-`), and add
   the same short provenance note everywhere (about 2 to 4 hours). State who
   wrote the code (Chenzo, with listed AI assistants), that Chenzo owns it, and
   that third-party code is limited to MIT-licensed dependencies such as
   forge-std and OpenZeppelin. Value effect: makes the asset sellable and
   licensable.
3. Get one independent third-party audit of `FlashLiquidator`, `RouteExecutor`
   and `ChronosFlashArbV4`, then publish the report and fix findings (estimated
   USD 8,000 to USD 30,000, 20 to 60 reviewer hours). Value effect: this is
   the largest single discount in section 7.2. It moves the contracts from
   "careful self-review" to audited, which is the normal bar for money code.

Smaller quick wins: fix `command-board`'s self-matching docs check (15 min),
make the Chronos test suite pass by refreshing the stale work ledger (30 min),
add README files to `honeycomb`, `honeycomb-cells` and `buffy-workspace` (1 h),
and rotate the leaked values and mark `Hydra-termux`'s archived versions under
`versions/` as an archive or move them out (1 h, after Chenzo rotates).

## 10. Skill sets needed to replicate the codebase

Hours are estimates. "Minimum people" is the smallest headcount that can hold
the skill safely; one person with several skills can cover more than one row,
but no person should hold both the cold owner key and the hot operator key.
"Rare" means hard to hire and expensive to replace.

| Area | Skills needed | Est. hours | Min. people | Rarity |
| --- | --- | --- | --- | --- |
| Smart contracts (Solidity) | Solidity 0.8.24+, Aave V3 flash loans and liquidation, Uniswap V3 and V4, Balancer, Morpho, Curve, foundry, EIP-1559, deployment scripts, access control, reentrancy and allowance safety | 500 to 900 | 2 (one writes, one reviews) | Rare: EVM security and DeFi protocol knowledge |
| On-chain backend (Node/TypeScript) | TypeScript strict, Node test runner, viem, policy engines, sizing and pricing math, signers and keystores, Postgres and pglite | 1,200 to 2,200 | 2 | Common language, rare domain |
| RPC and chain integrations | Ethereum, Base and Arbitrum RPC pools, failover, logs and receipts, Flashbots and bundle relays, Alchemy, dRPC, Etherscan, live fork testing | 300 to 600 | 1 to 2 | Rare: low-latency RPC operations and MEV relay knowledge |
| Python services | Python stdlib-only servers, SQLite, unittest strict mode, MCP protocol over stdio, HTTP and SSE, governance and rule scripts | 400 to 800 | 1 to 2 | Common |
| Database and Supabase design | Postgres schema, migrations, RLS, Supabase edge functions, ledger and mirror tables, retention, audit snapshots | 200 to 400 | 1 | Common to mid |
| Cloudflare Workers | Workers runtime, KV, wrangler, webhooks, intent gates, static assets | 80 to 160 | 1 | Mid; Workers plus trading logic is less common |
| Mobile and Termux operations | Android Termux, shell scripts, systemd user units, device pairing with Ed25519 keys, sha256-verified auto-update, phone alerts | 150 to 300 | 1 | Rare: few candidates run production keepers from phones |
| Security and key handling | Threat modelling, cold and hot key separation, keystores, KMS or HSM, secret redaction, leak scanning, incident response, audit preparation | 250 to 500 | 1 | Rare: this is the scarcest skill in the stack |
| Testing and CI | Node test runner, pytest-style unittest, Foundry tests, mutation and planted-bug checks, rule-to-test traceability, content-freeze seals, GitHub Actions | 300 to 500 | 1 | Mid |
| Frontend and product design | Static HTML and CSS dashboards, React and Vite, tailwind, UX for operator screens | 150 to 300 | 1 | Common |
| Technical writing as code | Plain-language guides, bilingual README, control matrices, indexed docs that pass lint gates | 200 to 400 | 1 | Mid; the documentation gates here are unusually strict |
| Multi-agent workflow tooling | Handoff protocol, git hooks, claim boards, agent rules files, audit scripts | 80 to 150 | 1 | Rare: few teams build this |

The smallest realistic team to reproduce the active core (keeper, contracts,
console, Honeycomb) is 3 to 4 people: one Solidity developer with audit
experience, one TypeScript and RPC engineer, one Python and infrastructure
engineer, and a part-time reviewer with key-custody and security depth. One
very strong full-stack person with DeFi security depth could rebuild a smaller
version alone in roughly 2,000 to 3,000 hours, but should not hold the money
keys alone.

Rare or hard-to-hire skills, in order: smart-contract security with live DeFi
protocol knowledge; key custody and operational security; RPC and MEV relay
operations; production Termux and device key management; and the multi-agent
governance tooling.

## 11. What I could not verify

- On-chain state. I did not read contract storage, ownership, balances or
  receipts directly. Deployed addresses, "inert" status and profit claims come
  from repo docs and from the fork tests the repos ran.
- Revenue. No ledger, invoice or on-chain receipt was found that proves income.
- IP ownership. No employment contract, client agreement or assignment was in
  the repos. I cannot tell whether any employer or client has a claim.
- Third-party audit status. Both money repos state they have none; I did not
  find an independent audit report.
- Failures not diagnosed to root cause: 2 failing tests in `Hydra-termux`
  (one env-write assertion, one timeout), 1 stale-ledger test in
  `chronos-console`, 3 failures plus 1 cancel in `chronos-console-v2`,
  2 failures in `arbibot-v0.0.7`, the `God-s-eye` Jest setup error, the
  `Vip-Registatiom` lint config error, and the `bio-dynamic-customs` lint
  errors. Some of these may pass on CI's Node 22; this audit ran Node 24.22.1.
- `npm audit` summaries missing for four repos (`Hydra-termux`,
  `chronos-arb-contracts`, `daugherty-INC`, `bio-dynamic-customs`). Not
  checked, not clean.
- Static analysis (Slither and similar) was not run.
- Python tests were run with the system Python 3.12.3; `public-record` needed
  a temporary virtualenv for its requirements.
- Fork tests in `aave-keeper-base` (29 unique tests, shown as 58 skipped
  entries across the two Forge runs) did not run here because no fork RPC was
  set. Fork tests in `chronos-arb-contracts` did run and passed.

## 12. Evidence and commands

Every repository was cloned with `git clone` and then `git fetch --unshallow`.
Commits, dates and authors came from `git log`, `git rev-list --count` and
`git shortlog -sne`. Code and secret scans came from a local Python script over
`git ls-files` and `git log -p --all --unified=0`.

Commands whose results are quoted in this report:

| Repo | Command | Result |
| --- | --- | --- |
| aave-keeper-base | `npm ci` then `npm run typecheck` | pass |
| aave-keeper-base | `npm test` | 1,921 pass, 0 fail |
| aave-keeper-base | `npm run test:relay` | 15 pass |
| aave-keeper-base | `npm run verify` | exit 0, all gates green |
| aave-keeper-base | `npm audit` | 0 vulnerabilities |
| chronos-arb-contracts | `forge test` | 90 pass, 0 fail |
| chronos-arb-contracts | `node --test tools/*.test.cjs` | 104 pass |
| chronos-console | `node bin/chronos.cjs verify` after trim | exit 0, seal matches |
| chronos-console | `node bin/chronos.cjs test` | 1,440 tests, 1,420 pass, 1 fail, 19 skipped |
| chronos-console-v2 | `node bin/chronos.cjs verify` after trim | exit 0, seal matches |
| chronos-console-v2 | `node bin/chronos.cjs test` | 848 tests, 841 pass, 3 fail, 1 cancelled |
| Hydra-termux | `npm ci` then `npm test` | 87 tests, 84 pass, 2 fail, 1 skipped |
| honeycomb | `python3 -X dev -W error -m unittest discover -s tests` | 683 tests OK |
| honeycomb-cells | same | 39 tests OK |
| honeycomb-mcp-server | same | 315 tests OK |
| honeycomb-mcp-server | `node --test test/*.test.mjs` in relay-worker | 14 pass |
| honeycomb-research | `npm test` | 74 pass |
| buffy-workspace | `node --test scripts/*.test.mjs` | 84 pass |
| command-board | `npm test` | exit 1, 2 of 19 checks fail (false positive on docs) |
| command-board | `node test/loop-health.test.js` | 8 pass |
| public-record | unittest in temp venv | 4 tests OK |
| arbibot-v0.0.7 | `npx vitest run` | 46 tests, 44 pass, 2 fail |
| FHA-Housing-Simplified- | `npm ci` then `next build` | build pass, no tests |
| Vip-Registatiom | `npm run build` | tsc pass; lint exit 2 |
| Assets-in-control- | `node server/loadEnv.test.js`; `node test-validation-chain.js`; `node test-recovery-system.js` | all exit 0 |
| Life-hack | eslint server; client react-scripts test | lint pass; 1 test pass |
| bio-dynamic-customs | Vite build; eslint | build pass; lint 25 problems |
| daugherty-INC | install all; frontend Vite build | both exit 0 |

Reliability note: these runs are from 2026-12-20 on one Linux VM with network
access. Timeouts in long end-to-end tests can differ on other machines.

