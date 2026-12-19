# m183 clean-clone full verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m183). Read-only check in a fresh clone. No
secret, token or key was read or printed. No transaction was sent and no
database row was written. The verification commands changed no tracked file.

All California times are America/Los_Angeles (PST, UTC-8 on this date).
Every time below carries its UTC value too.

## 1. Clean clone and setup

- Repository: `vinnieboy707/aave-keeper-base`, branch `main`.
- Clone path: `/tmp/m183-clean2`, made by
  `git clone --no-hardlinks https://github.com/vinnieboy707/aave-keeper-base.git /tmp/m183-clean2`,
  then `git fetch origin main` and `git checkout -q origin/main`.
- Commit under test: `1ced8b4e77a92b2509e6c58700c81177ee7c0c0c`.
  Source: `git rev-parse HEAD` and `git rev-parse origin/main` in the clone,
  both read before the first command at 2026-12-19 11:05:55 PST
  (19:05:55 UTC). `git status --short` was empty.
- Clean state before install: `node_modules` absent, `contracts/build`
  absent, `state` absent. Source: file tests run in the clone before
  `npm ci`, read 2026-12-19 11:05 PST (19:05 UTC).
- Tool versions: Node `v24.22.1`, npm `11.19.1`, git `2.43.0`, forge
  `1.10.1` (Commit SHA `7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378`).
  Source: `node --version`, `npm --version`, `git --version` and
  `forge --version` in this workspace, read 2026-12-19 11:10:18 PST
  (19:10:18 UTC). The `npm ci` install finished before the first command;
  the new cache directory `/tmp/m183-npm-cache` has timestamp
  11:05:46 PST (19:05:46 UTC).
- Fresh dependency cache: `npm ci --cache /tmp/m183-npm-cache` with
  `/tmp/m183-npm-cache` removed first. Exit 0. It added 43 packages.
- Source logs for the three commands:
  - `/tmp/m183b-verify.log`, SHA-256
    `34891a0725fed252b7495971f5cc1c4b3aadecec3d2aa101ada7f139e632358b`
  - `/tmp/m183b-brain-verify.log`, SHA-256
    `72d9374d6fd7e3c287097c76fd0d1a52040694374b2cc8cb0bb1ed499fae33cd`
  - `/tmp/m183b-check-index.log`, SHA-256
    `0f19680e717c43bf0890df1eebe6f7ca65ac9ca388513c164fced9fa3dd7cc61`
  Log hashes and file reads: 2026-12-19 11:09:41 PST (19:09:41 UTC).
  Result files `/tmp/m183b-*.result` hold the start and end times recorded
  by `/tmp/m183-run2.sh`, read 2026-12-19 11:09:41 PST (19:09:41 UTC).

## 2. Command results

Each command was run in `/tmp/m183-clean2` with its output sent to the
named log file. Start and end times came from `date -u` and from
`TZ=America/Los_Angeles date`, recorded immediately before and after each
command.

| Command | Start (PST) | End (PST) | Start (UTC) | End (UTC) | Exit code | Verdict |
| --- | --- | --- | --- | --- | ---: | --- |
| `npm run verify` | 2026-12-19 11:05:55 | 2026-12-19 11:08:45 | 2026-12-19T19:05:55Z | 2026-12-19T19:08:45Z | 0 | PASS |
| `npm run brain:verify` | 2026-12-19 11:08:45 | 2026-12-19 11:08:57 | 2026-12-19T19:08:45Z | 2026-12-19T19:08:57Z | 0 | PASS |
| `npm run check:index` | 2026-12-19 11:08:57 | 2026-12-19 11:08:57 | 2026-12-19T19:08:57Z | 2026-12-19T19:08:57Z | 0 | PASS |

## 3. Actual output

### 3.1 `npm run verify`

Exit code 0. Source: `/tmp/m183b-verify.log`, read 2026-12-19 11:09:41 PST.

Unit suite `tests/*.test.ts` summary:

```text
ℹ tests 1859
ℹ suites 245
ℹ pass 1859
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

Relay suite `test:relay` summary:

```text
ℹ tests 15
ℹ pass 15
ℹ fail 0
```

Balance suite `test:balance` summary:

```text
ℹ tests 16
ℹ pass 16
ℹ fail 0
```

Solidity suites `test:contract` summary. `scripts/test-contract.sh` runs
`forge test` and `FOUNDRY_TEST=tests-audit forge test`:

```text
Ran 13 test suites in 15.20ms (24.52ms CPU time): 80 tests passed, 0 failed, 29 skipped (109 total tests)
Ran 12 test suites in 9.29ms (12.48ms CPU time): 66 tests passed, 0 failed, 29 skipped (95 total tests)
```

The skipped tests are fork tests that skip when `FORK_RPC_URL` is unset.
Other checks in the chain printed their passing lines, including:

```text
contracts OK: canonical contracts/FlashLiquidator.sol, 11 test double(s), 2 quarantined piece(s), 1 audit suite file(s)
review-idle: ok (arguments, gate set, exit codes, signals)
audit:verify: ok (a missing log is never silently a verified one)
red check OK: deliberately broken test reported as failing (exit 1, 1 failed)
empty check OK: no zero-byte files
config-keys OK: 51 fields, 182 files, no unknown reads
criticality OK: inventory complete, evidence two-way, dependency law holds, doc fresh
strict OK: 210 files (src + scripts, .ts and .mjs) + 153 test files, 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 201 reviewed degradations, fatal handlers installed
phone commands OK: 133 command block(s) in 106 document(s); every line is single-line with no heredoc or !
docs OK: 70 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree
docs index OK: 87 entry(ies) resolve, 16 audit/profit doc(s) listed
constants OK: 16 claims in 4 documents agree with policy.json and the files they name
liquidation OK: 36 requirements (35 met, 1 open), 7 lender groups, 11 provider ids, 1 open items, every anchor, test and link present
spec OK: ABI matches the artifact (46 entries), 19 functions and 19 errors documented, 5 deployments, 12 doc claims, 11 providers (7 on Base, 4 not), 35 executor errors, 3 recorded claims, changelog at spec-version 35
workflows OK: 3 files, built-in rules only (actionlint not installed)
SUMMARY: PASS 8 FAIL 0 of 8 lines
```

`integrity` printed modules 182, functions 641, calls mapped 2863,
contradictions 0, dead exports 0, drift 0, untested 0. Its live catalog
row reads `not run (SUPABASE_URL and SUPABASE_SECRET_KEY are not both set,
so the live catalog was not asked)`.

### 3.2 `npm run brain:verify`

Exit code 0. Source: `/tmp/m183b-brain-verify.log`, read
2026-12-19 11:09:41 PST.

`brain:typecheck` printed no errors. `brain:test` summary:

```text
ℹ tests 94
ℹ pass 94
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

`brain:mutation` summary:

```text
cloud-brain mutation check OK: 27 rules, every one caught by its test
```

### 3.3 `npm run check:index`

Exit code 0. Source: `/tmp/m183b-check-index.log`, read 2026-12-19
11:09:41 PST.

```text
docs index OK: 87 entry(ies) resolve, 16 audit/profit doc(s) listed
```

## 4. Failures and warnings

No test failed and no command exited non-zero. There is no failing test
file or line to name.

Warnings and non-fatal lines that were printed and not hidden:

- `npm ci` exited 0 and printed npm warnings about an uncovered install
  script: `npm warn install-scripts 1 package has install scripts not yet
  covered by allowScripts: esbuild@0.28.2 (postinstall: node install.js)`,
  plus a notice that npm `11.19.1` is older than `12.2.3`.
- `test:contract` exited 0 and printed compiler warnings in each of its
  two forge runs:

```text
Compiler run successful with warnings:
Warning (2072): Unused local variable.
   --> contracts/test/CloseFactor.fork.t.sol:163:33:
Warning (2018): Function state mutability can be restricted to view
   --> contracts/test/PairQuotes.fork.t.sol:117:5:
```

- `/tmp/m183b-verify.log` contains 45 application `WARN` log lines from
  tests that exercise failure and fallback paths. Examples: `using
  BASE_RPC_URL as the HTTP RPC endpoint` (12 lines), `cannot read the
  Balancer Vault balance of USDC` (12 lines), `cannot read the Balancer
  Vault balance of WETH` (3 lines), `KEEPER_WEBHOOK_URL or
  KEEPER_WEBHOOK_TOKEN is missing` (3 lines), and `oracle multicall3
  FAILED ... HTTP request failed: 503` (2 lines). All of these lines come
  from test execution; the unit suite still reported 1859 pass, 0 fail.

## 5. Post-proof index check

After this proof and its `docs/INDEX.md` row were added in the working
clone, `npm run check:index` was run again at 2026-12-19 11:10:53 PST
(19:10:53 UTC). It exited 0 and printed:

```text
docs index OK: 88 entry(ies) resolve, 17 audit/profit doc(s) listed
```

`npm run check:docs` exited 0 and printed `docs OK: 70 documents, links,
anchors, fences, headings, phone commands, deploy rollbacks and npm
scripts agree`. `npm run check:strict` exited 0 and printed the strict OK
line with 210 files, 153 test files and 0 silent catches. Source: the
commands run in `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave`,
read 2026-12-19 11:10:53 PST (19:10:53 UTC).

## Limits

- This run used Node `v24.22.1` and the local forge `1.10.1`; no other
  Node version or RPC fork environment was tested. Fork tests skipped
  because `FORK_RPC_URL` was not set, as the output states.
- The `check:fleet` and `integrity` checks are read-only and some checks
  read state files that did not exist in the clean clone. Their passing
  output is as printed above.
