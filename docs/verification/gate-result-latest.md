# Gate result — aave-keeper-base — clean clone — 2026-12-19

[← docs map](../INDEX.md)

Tested commit: `45b25dbf0772cf4ab5061974071a86dc7d89068b` on `main` (source: `git rev-parse HEAD` in the fresh clone, read 2026-12-19 03:03:12 PST / 11:03:12 UTC).

This run was read-only: no transaction was signed or sent, no money moved, and no private key or secret was read or printed. Wallet and service key variables were unset for every command. The one failing gate line comes from the clean clone having no signer configured; it is not a non-money code bug, so no code was changed.

## Result

| Step | Exit code | Exact result | Run window (UTC) | Run window (California) |
| --- | ---: | --- | --- | --- |
| `npm ci` | 0 | 43 packages added, 44 packages audited, 0 vulnerabilities; 1 npm warning about an install script | finished 2026-12-19 11:03:23 UTC | finished 2026-12-19 03:03:23 PST |
| `npm run verify` | 0 | Full gate passed; no line starts with `FAIL`, and there is no `npm error` or `ERR!` line | 2026-12-19 11:04:08 UTC to 11:06:57 UTC | 2026-12-19 03:04:08 PST to 03:06:57 PST |
| `npm run gate:100` | 1 | `SUMMARY: PASS 11 FAIL 1 of 12 lines`; the gate printed one `FAIL` line | 2026-12-19 11:07:13 UTC to 11:09:53 UTC | 2026-12-19 03:07:13 PST to 03:09:53 PST |

## Every FAIL line

`npm run verify` printed no `FAIL` line. `npm error` and `ERR!` did not appear. Source: `npm run verify` output, read 2026-12-19 03:06:57 PST.

`npm run gate:100` printed one `FAIL` line:

```text
FAIL  readiness 40-check   : FAIL 35/40 — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper — source https://ethereum-rpc.publicnode.com via scripts/preflight.ts — read 2026-12-19 11:07:14 UTC
```

The California read time for that line is 2026-12-19 03:07:14 PST. Source: `npm run gate:100` output, captured at 2026-12-19 03:09:53 PST.

## What the failing row means

The gate's `readiness 40-check` line runs `scripts/preflight.ts` with the mainnet phone environment from `mainnetPreflightEnv` in `src/finish-plan.mjs`. A read-only repeat with the same mainnet environment exited 1 at 2026-12-19 03:11:48 to 03:11:49 PST (source: `scripts/preflight.ts` against `https://ethereum-rpc.publicnode.com`) and printed these exact `FAIL` lines:

```text
FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
FAIL  keeper funded                               cannot check without a signer
FAIL  signer is the contract operator             no signer
FAIL  keeper authorised                           no signer
FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
```

The same repeat printed `READINESS: FAIL 35/40 (policy a9214d25a13e)` at 2026-12-19 03:11:49 PST. Source: `scripts/preflight.ts` output, read 2026-12-19 03:11:49 PST.

Cause: a fresh clone has no keeper signer configured (`KEYSTORE_FILE` and `PRIVATE_KEY` are unset). `signer key` fails for that reason. `keeper funded` fails because it cannot read a balance without a signer. `signer is the contract operator`, `keeper authorised` and `owner separated from keeper` fail because there is no signer address. These rows need the phone's operator signer secret and are not a non-money code bug. No code fix was made.

## `npm run gate:100` lines

All 12 lines below are from the `npm run gate:100` output read at 2026-12-19 03:09:53 PST. Each line names its own source and UTC read time; California time is UTC minus 8 hours on this date.

| Status and label | Value | Source | UTC read | California read |
| --- | --- | --- | --- | --- |
| PASS chain id | `1` (Ethereum mainnet) | `https://ethereum-rpc.publicnode.com` | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| PASS contract code | `7678` bytes at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `https://ethereum-rpc.publicnode.com` | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| PASS owner address | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` matches expected | `https://ethereum-rpc.publicnode.com owner()` | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| PASS operator address | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` matches expected | `https://ethereum-rpc.publicnode.com operator()` | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| PASS signer check | `NOT LOADED (SIGNER_ADDRESS and OPERATOR_ADDRESS are unset)` | process env | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| PASS operator balance | `6881669985099840` wei is at or above `5000000000000000` wei (`0.005` ETH target); shortfall `0` wei | `https://ethereum-rpc.publicnode.com eth_getBalance` | 2026-12-19 11:07:13 UTC | 2026-12-19 03:07:13 PST |
| FAIL readiness 40-check | `FAIL 35/40` — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper | `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts` | 2026-12-19 11:07:14 UTC | 2026-12-19 03:07:14 PST |
| PASS full verify | exit code `0` | `npm run verify` | 2026-12-19 11:09:52 UTC | 2026-12-19 03:09:52 PST |
| PASS strict problems | `0` problems (`strict OK`; exit code `0`) | `scripts/strict-check.mjs` | 2026-12-19 11:09:53 UTC | 2026-12-19 03:09:53 PST |
| PASS proof count | `165` header, `165` rows; index says `165` | `docs/TEST-RED-PROOFS.md` and `docs/INDEX.md` | 2026-12-19 11:09:53 UTC | 2026-12-19 03:09:53 PST |
| PASS webhook env pair | `NOT LOADED (KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN are unset)` | process env | 2026-12-19 11:09:53 UTC | 2026-12-19 03:09:53 PST |
| PASS rollback section | present (`docs/MAINNET-DEPLOY.md ## Rollback` and `docs/POLICY.md Rollback:` lines) | `docs/MAINNET-DEPLOY.md` and `docs/POLICY.md` | 2026-12-19 11:09:53 UTC | 2026-12-19 03:09:53 PST |

## `npm run verify` detail

Source for this section: the clean-clone `npm run verify` output, read 2026-12-19 03:06:57 PST.

- Node unit suite: `1829` tests, `1829` pass, `0` fail, `0` cancelled, `0` skipped.
- Relay suite: `15` tests, `15` pass, `0` fail, `0` cancelled, `0` skipped.
- Balance suite: `16` tests, `16` pass, `0` fail, `0` cancelled, `0` skipped.
- Forge `contracts/test` run: `12` suites, `66` passed, `0` failed, `29` skipped (`95` total tests).
- Forge `tests-audit` run: `13` suites, `80` passed, `0` failed, `29` skipped (`109` total tests). The skipped tests in both Forge runs are fork tests that skip when `FORK_RPC_URL` is unset (source: clean-clone test output and `contracts/test/*.fork.t.sol`, read 2026-12-19 03:06:57 PST).
- Strict check: `0` problems (`strict OK`, exit `0`).
- Workflow check: `2` files, built-in rules only, `actionlint` not installed (source: clean-clone output and local `command -v actionlint`, read 2026-12-19 03:06:57 PST).
- Fleet check: `PASS 8 FAIL 0 of 8 lines`, read 2026-12-19 11:06:54 UTC (03:06:54 PST), source `scripts/fleet-check.mjs` output.
- `npm ci` warning: `1` package, `esbuild@0.28.2`, has an install script not covered by `allowScripts` (source: `npm ci` output, read 2026-12-19 03:03:23 PST). Exit code was `0`.

## Tool versions

Source: local binaries run in the clean clone; read 2026-12-19 03:13:02 PST (11:13:02 UTC).

| Tool | Version |
| --- | --- |
| Node | `v24.22.1` |
| npm | `11.19.1` |
| Forge | `1.10.1` (commit `7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378`) |
| solcjs | `0.8.26+commit.8a97fa7a.Emscripten.clang` |
| TypeScript (`tsc`) | `5.9.3` |
| tsx | `4.23.15` |
| git | `2.43.0` |
| Kernel | `Linux 7.0.0-38-generic` |
| actionlint | not installed |

## Change status

The failure is the missing operator signer configuration in a clean clone. The task rule says to report a failure that is not a clear non-money bug and change nothing. No code was changed. This result file and its changelog entry are the only documentation changes.
