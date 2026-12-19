# Post-merge Cloud Brain gate proof — 2026-12-19

[← docs map](../INDEX.md)

Tested head: `bd5d2fd558810d5d643a8a3747a46ed0f1b3ce92` on `main`
(source: `git rev-parse HEAD`, read 2026-12-19 11:25:30 UTC / 03:25:30 PST).
The Cloud Brain merge commits `411efa0` (Merge Cloud Brain Worker history into
main) and `4c12d0b` (Fix Cloud Brain README blockers and record verification
output) are in this history. This run was read-only: no transaction was signed
or sent, no money moved, and no private key or secret was read or printed.
Wallet and service key variables were unset for every command.

## Result

| Step | Exit code | Exact result | Run window (UTC) | Run window (California) |
| --- | ---: | --- | --- | --- |
| `npm ci` | 0 | 43 packages added, 44 packages audited, 0 vulnerabilities; 1 npm warning about an install script (`esbuild@0.28.2`) | finished before 2026-12-19 11:26:09 UTC | finished before 2026-12-19 03:26:09 PST |
| `npm run brain:verify` | 0 | Typecheck clean; 44 tests, 44 pass, 0 fail; 14 rules, every one caught by its test | 2026-12-19 11:26:09 UTC to 11:26:21 UTC | 2026-12-19 03:26:09 PST to 03:26:21 PST |
| `npm run verify` (first run, before fixes) | 1 | Two failing tests: docs gate (5 problems) and workflow gate (2 violations) | 2026-12-19 11:26:29 UTC to 11:30:09 UTC | 2026-12-19 03:26:29 PST to 03:30:09 PST |
| `npm run verify` (second run, after fixes) | 0 | Full gate passed; no line starts with `FAIL`, and no `npm error` or `ERR!` line | 2026-12-19 11:31:48 UTC to 11:36:07 UTC | 2026-12-19 03:31:48 PST to 03:36:07 PST |
| `npm run build` | 0 | `tsc -p tsconfig.json` emitted `dist/` | 2026-12-19 11:31:50 UTC to 11:32:03 UTC | 2026-12-19 03:31:50 PST to 03:32:03 PST |
| `npm run gate:100` | 1 | `SUMMARY: PASS 11 FAIL 1 of 12 lines`; the gate printed one `FAIL` line | 2026-12-19 11:36:39 UTC to 11:40:16 UTC | 2026-12-19 03:36:39 PST to 03:40:16 PST |

## Every FAIL line and its reason

Source for the first `npm run verify` output: captured at 2026-12-19 11:30:09 UTC
/ 03:30:09 PST.

`npm run verify` printed no `FAIL` line of its own. Two tests failed and stopped
the chain:

1. `tests/doc-constants.test.ts`, test `this repository passes its own docs gate`:
   `AssertionError: docs lint failed: 5 problem(s)` with `docs/RUNBOOK.md:1`
   naming none of the five scripts `brain:deploy`, `brain:mutation`,
   `brain:test`, `brain:typecheck` and `brain:verify`. Reason: the merged Cloud
   Brain added five package scripts and `docs/RUNBOOK.md` did not name them, so
   the docs gate treats the runbook as stale.
2. `tests/workflows-check.test.ts`, test `this repository passes its own workflow gate`:
   `2 workflow violation(s)`: `.github/workflows/self-heal.yml` job `self-heal`
   has no `timeout-minutes`, and line 29 hardcodes `runs-on "ubuntu-latest"`
   instead of naming the runner through `vars.CI_RUNNER`. Reason: the merged
   self-heal workflow breaks the repository workflow gate (bounded jobs, no
   hardcoded runner label).

The second `npm run verify` printed no `FAIL` line. `npm error` and `ERR!` did
not appear.

`npm run gate:100` printed one `FAIL` line (source: `npm run gate:100` output,
captured at 2026-12-19 11:40:16 UTC / 03:40:16 PST):

```text
FAIL  readiness 40-check   : FAIL 35/40 — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper — source https://ethereum-rpc.publicnode.com via scripts/preflight.ts — read 2026-12-19 11:36:42 UTC
```

The California read time for that line is 2026-12-19 03:36:42 PST. Reason: this
workspace has no keeper signer configured. A read-only repeat of
`scripts/preflight.ts` with the gate's `mainnetPreflightEnv` exited 1 at
2026-12-19 11:41:45 to 11:41:47 UTC (03:41:45 to 03:41:47 PST), source
`https://ethereum-rpc.publicnode.com`, and printed:

```text
FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
FAIL  keeper funded                               cannot check without a signer
FAIL  signer is the contract operator             no signer
FAIL  keeper authorised                           no signer
FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

All five rows need the phone's operator signer secret. `keeper funded` cannot
read a balance without a signer. This is expected in a clean workspace and is
not a non-money code bug, so no code was changed for it. The `full verify` line
inside the same `gate:100` run passed with exit code `0` at
2026-12-19 11:40:15 UTC (03:40:15 PST).

## Fixes and red-then-green proofs

Red proof before the fixes, source output read at 2026-12-19 11:30:58 UTC /
03:30:58 PST (window 11:30:56 to 11:30:58 UTC, 03:30:56 to 03:30:58 PST):

| Test that failed before the fix | Exit | Red output |
| --- | ---: | --- |
| `tests/workflows-check.test.ts` | 1 | `2 workflow violation(s)`: missing `timeout-minutes` and hardcoded `runs-on "ubuntu-latest"` on `.github/workflows/self-heal.yml` |
| `tests/doc-constants.test.ts` | 1 | `5 problem(s)`: `docs/RUNBOOK.md:1` does not name `brain:deploy`, `brain:mutation`, `brain:test`, `brain:typecheck`, `brain:verify` |

Fixes:

- `.github/workflows/self-heal.yml` job `self-heal` now uses
  `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}` and `timeout-minutes: 20`.
- `docs/RUNBOOK.md` adds a `Cloud Brain checks` section that names all five
  `brain:*` scripts and links `cloud-brain/README.md`.
- `criticality.json` adds `.github/workflows/self-heal.yml` at tier 3
  (`kind: tooling`). The gate also reported `untiered file:
  .github/workflows/self-heal.yml` from `npm run check:criticality` (exit 1,
  captured 2026-12-19 11:31 UTC / 03:31 PST); `criticality:sync` refreshed
  `docs/CRITICALITY.md` and `layout:sync` refreshed `README.md`.

Green rerun after the fixes, source targeted test output read at 2026-12-19
11:41:34 UTC / 03:41:34 PST (window 11:41:31 to 11:41:34 UTC, 03:41:31 to
03:41:34 PST):

| Check | Exit | Result |
| --- | ---: | --- |
| `tests/workflows-check.test.ts` | 0 | 6 tests, 6 pass, 0 fail |
| `tests/doc-constants.test.ts` | 0 | 20 tests, 20 pass, 0 fail |
| `npm run check:criticality` | 0 | 444 entries, 214 src edges; inventory complete, evidence two-way, dependency law holds, doc fresh |

The existing repository tests for the docs gate and workflow gate failed on
the merged tree and passed after the fixes; no test assertion was weakened.

## `npm run brain:verify` detail

Source: `npm run brain:verify` output, read 2026-12-19 03:26:21 PST
(11:26:21 UTC).

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 44 tests, 44 pass, 0 fail, 0 cancelled, 0 skipped.
- `brain:mutation`: 14 rules, every one caught by its test
  (`cloud-brain mutation check OK: 14 rules, every one caught by its test`).

## `npm run verify` detail

Source: second `npm run verify` output, read 2026-12-19 03:36:07 PST
(11:36:07 UTC).

- Node unit suite: 1829 tests, 1829 pass, 0 fail, 0 cancelled, 0 skipped.
- Relay suite: 15 tests, 15 pass, 0 fail, 0 cancelled, 0 skipped.
- Balance suite: 16 tests, 16 pass, 0 fail, 0 cancelled, 0 skipped.
- Forge `contracts/test` run: 12 suites, 66 passed, 0 failed, 29 skipped
  (95 total tests).
- Forge `tests-audit` run: 13 suites, 80 passed, 0 failed, 29 skipped
  (109 total tests). The skipped tests in both Forge runs are fork tests that
  skip when `FORK_RPC_URL` is unset.
- Strict check: 207 files (src + scripts) + 148 test files, 0 silent catches,
  0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results,
  0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles,
  185 reviewed degradations, fatal handlers installed.
- Security check: 7 warnings, each a caret-range dependency range; exit 0.
- Workflow check: 3 files, built-in rules only, `actionlint` not installed.
- Fleet check: `PASS 8 FAIL 0 of 8 lines`, read 2026-12-19 11:36:02 UTC
  (03:36:02 PST).
- Liquidation check: 36 requirements (35 met, 1 open), 7 lender groups,
  11 provider ids, 1 open item.
- Spec check: ABI matches the artifact (46 entries), 19 functions, 19 errors,
  5 deployments, 12 doc claims, 11 providers, 35 executor errors, 3 recorded
  claims, changelog at spec-version 35.

## `npm run gate:100` lines

All 12 lines below are from `npm run gate:100` output read at 2026-12-19
03:40:16 PST (11:40:16 UTC). California time is UTC minus 8 hours on this date.

| Status and label | Value | Source | UTC read | California read |
| --- | --- | --- | --- | --- |
| PASS chain id | `1` (Ethereum mainnet) | `https://ethereum-rpc.publicnode.com` | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| PASS contract code | `7678` bytes at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `https://ethereum-rpc.publicnode.com` | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| PASS owner address | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` matches expected | `https://ethereum-rpc.publicnode.com owner()` | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| PASS operator address | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` matches expected | `https://ethereum-rpc.publicnode.com operator()` | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| PASS signer check | `NOT LOADED (SIGNER_ADDRESS and OPERATOR_ADDRESS are unset)` | process env | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| PASS operator balance | `6881669985099840` wei is at or above `5000000000000000` wei (`0.005` ETH target); shortfall `0` wei | `https://ethereum-rpc.publicnode.com eth_getBalance` | 2026-12-19 11:36:40 UTC | 2026-12-19 03:36:40 PST |
| FAIL readiness 40-check | `FAIL 35/40` — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper | `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts` | 2026-12-19 11:36:42 UTC | 2026-12-19 03:36:42 PST |
| PASS full verify | exit code `0` | `npm run verify` | 2026-12-19 11:40:15 UTC | 2026-12-19 03:40:15 PST |
| PASS strict problems | `0` problems (`strict OK`; exit code `0`) | `scripts/strict-check.mjs` | 2026-12-19 11:40:16 UTC | 2026-12-19 03:40:16 PST |
| PASS proof count | `165` header, `165` rows; index says `165` | `docs/TEST-RED-PROOFS.md` and `docs/INDEX.md` | 2026-12-19 11:40:16 UTC | 2026-12-19 03:40:16 PST |
| PASS webhook env pair | `NOT LOADED (KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN are unset)` | process env | 2026-12-19 11:40:16 UTC | 2026-12-19 03:40:16 PST |
| PASS rollback section | present (`docs/MAINNET-DEPLOY.md ## Rollback` and `docs/POLICY.md Rollback:` lines) | `docs/MAINNET-DEPLOY.md` and `docs/POLICY.md` | 2026-12-19 11:40:16 UTC | 2026-12-19 03:40:16 PST |

## Tool versions

Source: local binaries run in the workspace; read 2026-12-19 11:32:03 UTC /
03:32:03 PST unless noted.

| Tool | Version |
| --- | --- |
| Node | `v24.22.1` |
| npm | `11.19.1` |
| Forge | `1.10.1` (commit `7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378`) |
| git | `2.43.0` |
| actionlint | not installed |

## Change status

The Cloud Brain merge introduced three real non-money defects that the
repository gates caught: a self-heal workflow without a timeout and with a
hardcoded runner label, a runbook that did not name the five new npm scripts,
and a criticality ledger entry missing for the new workflow file. All three are
fixed and proven red then green. The keeper app still typechecks, builds to
`dist/` and passes its own unit, relay, balance, contract and audit suites with
the `cloud-brain/` files present. The one remaining `gate:100` failure is the
missing keeper signer configuration in this workspace, not a code defect.
