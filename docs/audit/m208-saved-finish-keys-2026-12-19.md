# m208 saved finish keys and DEPLOY_KEY cleanup proof

Date: 2026-12-19 California time (America/Los_Angeles). All times in this
record are PST. No real operator key, relay token or DEPLOY_KEY was read or
printed. Tests use fake keys and tokens only. No transaction was sent and no
database row was written. No live phone run was performed.

## What changed

- `src/phone-finish.ts` reads the saved secrets text before the live prompts.
  A saved `PRIVATE_KEY` must parse and its address must equal the operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. A saved
  `KEEPER_WEBHOOK_TOKEN` and `KEEPER_WEBHOOK_URL` must both be non-empty and the
  token must have no whitespace. When both are valid, the finisher skips the two
  hidden prompts, writes the same values through the existing mode 600 writer,
  and prints one plain line per reused value, never the value:
  `finish: using saved operator key for 0x7e0E...350f` and
  `finish: using saved relay token`.
- A missing or invalid saved value prompts only for that value. A saved key
  that parses but controls another address is refused as a saved value and
  prompts only for the operator key. `RESET_KEYS=1` or `--reset-keys` forces
  both prompts. The operator address check, mode 600 write and no-secret-print
  rule remain in force.
- `deploy/termux/finish-mainnet.sh` accepts no argument or exactly
  `--reset-keys` (which exports `RESET_KEYS=1`) and exits 2 with
  `finish: unknown argument. Run it with no arguments or only --reset-keys.`
  for any other argument.
- `scripts/finish-mainnet.ts` reads the saved user secrets file and cleans
  `DEPLOY_KEY` from keeper env files after the key and token writes, before
  loading secrets into the process. The checked files are the repo `.env`, the
  user secrets file `~/.config/aave-keeper/secrets.env` and the legacy
  `~/.config/aave-keeper/.env`. Each active `DEPLOY_KEY` line is appended to
  `<file>.deploy-key.bak` at mode 600, then stripped from the live file; the
  value is never deleted or printed. The run prints one note naming the source
  file and backup and continues. `*.deploy-key.bak` is in `.gitignore`.
- A `DEPLOY_KEY` set in the parent process environment refuses before any
  prompt, write or send and names the exact source:
  `finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.`
  The finisher never edits `~/.bashrc` or `~/.profile`.

## Source hashes at the final verify

| File | SHA-256 |
| --- | --- |
| `src/phone-finish.ts` | `f6bb5c29c6c92fe3be3f090be3736958667ebf2c1ac64a00546680da19d24d21` |
| `scripts/finish-mainnet.ts` | `c7f6121bfa415341c614d81c698ed45907b3cee99a09bb737bad5fc4fed3e2bf` |
| `deploy/termux/finish-mainnet.sh` | `4e88e230d69fbe2f1691d6f1f8a07cff95efb8e921aea9cdf56bd727d7409974` |
| `tests/finish-mainnet.test.ts` | `e21d431d16bd1b6313c81531d83ab5def4f5b143aa05d2df244e83706447e084` |
| `tests/doc-constants.test.ts` | `16012039bc3bd895e1e1c661ebf9e1ee2aa6e11df54f440442404c44be4c6a37` |
| `scripts/status.mjs` | `c601f8167f21384bcc76a57a65412ee32627cafd03055959e2964cf02255793a` |
| `docs/PHONE-COMPLETE-STEPS.md` | `133e41214a39ad9fec39b4c62cf527f36fb437272007876c19fd61df5b4a9902` |
| `docs/phone-finish.html` | `726fc6b095b68775d86d5560917fe5d7c33936061a5090cad35e120231b96a08` |
| `.gitignore` | `759b7cfce23fef439e9caf0b674b061b2addc6a7ae14235499f97826501395b9` |
| `strictness.json` | `d2a67f99d228b0d0515c7ad51f1705a7baadd8178fb91a0480547c936656bd21` |

The red proof ran before the three `// strict:` reason comments were added to
`src/phone-finish.ts` and `scripts/finish-mainnet.ts`. The proof-time hashes
recorded in the rows below were `39c3244b...` for `src/phone-finish.ts` and
`d03e5eda...` for `scripts/finish-mainnet.ts`; the restore hashes matched at
that time. The comments do not change any guard. The final hashes above were
used by the final `npm run verify` run.

## Test results

Focused `tests/finish-mainnet.test.ts` and `tests/doc-constants.test.ts` ran 66
tests, 66 pass, 0 fail, exit 0 from 17:54:50 to 17:55:21 PST on 2026-12-19
(source `/tmp/m208-final-focused.log`: 39 finish tests and 27 doc tests). The 8
new branch tests are:

1. `uses a saved operator key and saved relay token without prompting and prints one line for each`
2. `prompts only for a missing operator key and reuses the saved relay token`
3. `prompts only for a missing relay token and reuses the saved operator key`
4. `refuses a wrong saved operator key as a saved value and prompts only for the operator key`
5. `RESET_KEYS forces both prompts even when valid saved keys exist`
6. `backs up and strips DEPLOY_KEY from repo .env and keeper env files when saved keys are used`
7. `refuses DEPLOY_KEY from the process environment and names the parent shell source`
8. `accepts --reset-keys in the shell wrapper and refuses any other argument`

Four direct helper tests also cover `readSavedFinishSecrets`,
`deployKeyProcessRefusal`, `extractDeployKeyLines` and `finishResetKeys` so the
integrity check reports 0 untested functions.

Full `npm run verify` ran from 17:44:06 to 17:48:10 PST on 2026-12-19, exit 0
(source `/tmp/m208-verify4.log`): 1,896 unit tests pass, 0 fail; relay 15 pass,
0 fail; balance 16 pass, 0 fail; strict 212 files plus 154 test files, 0 silent
catches, 0 silent fallbacks, 31 test doubles, 204 reviewed degradations; docs 71
documents; index 105 entries and 33 audit/profit docs; status page 163 lines;
constants 16 claims; criticality 457 entries; spec version 36; layout OK;
integrity 0 contradictions, 0 dead exports, 0 drift, 0 untested. The live
catalog was not asked because `SUPABASE_URL` and `SUPABASE_SECRET_KEY` were not
both set.

## Red then green guard proofs

The proof script broke each guard alone in place, ran only the matching focused
test, restored the exact original file, checked the SHA-256 matched, and ran
the same test again. Log: `/tmp/m208-redproof-output.log` and
`/tmp/m208-redproof.json`. All 8 red runs exited 1 and all 8 green runs exited
0.

| Guard | Red run (PST) | Red result | Restore SHA-256 | Green rerun (PST) | Green result |
| --- | --- | --- | --- | --- | --- |
| Saved operator key skips prompt | 17:24:14 to 17:24:15 | 1 test, 0 pass, 1 fail; `valid saved keys and token must skip both hidden prompts` (`1 !== 0`) | `39c3244b...` matched | 17:24:15 to 17:24:16 | 1 pass, 0 fail, exit 0 |
| Missing operator key reuses saved token | 17:24:16 to 17:24:17 | 1 test, 0 pass, 1 fail; `only the missing operator key may be prompted` (`2 !== 1`) | `39c3244b...` matched | 17:24:17 to 17:24:18 | 1 pass, 0 fail, exit 0 |
| Missing relay token reuses saved key | 17:24:18 to 17:24:19 | 1 test, 0 pass, 1 fail; `only the missing relay token may be prompted` (`2 !== 1`) | `39c3244b...` matched | 17:24:19 to 17:24:20 | 1 pass, 0 fail, exit 0 |
| Wrong saved key refused | 17:24:20 to 17:24:21 | 1 test, 0 pass, 1 fail | `39c3244b...` matched | 17:24:21 to 17:24:22 | 1 pass, 0 fail, exit 0 |
| RESET_KEYS forces prompts | 17:24:22 to 17:24:23 | 1 test, 0 pass, 1 fail | `39c3244b...` matched | 17:24:23 to 17:24:24 | 1 pass, 0 fail, exit 0 |
| DEPLOY_KEY files backed up and stripped | 17:24:24 to 17:24:27 | 1 test, 0 pass, 1 fail | `d03e5eda...` matched | 17:24:27 to 17:24:30 | 1 pass, 0 fail, exit 0 |
| Process env DEPLOY_KEY refuses | 17:24:30 to 17:24:33 | 1 test, 0 pass, 1 fail | `39c3244b...` matched | 17:24:33 to 17:24:35 | 1 pass, 0 fail, exit 0 |
| Wrapper argument guard | 17:24:35 to 17:24:38 | 1 test, 0 pass, 1 fail | `4e88e230...` matched | 17:24:38 to 17:24:40 | 1 pass, 0 fail, exit 0 |

Full rows with the exact break and red line are in
[docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md).

## One-line command for Chenzo

Run the normal live line to reuse the saved operator key and relay token:

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

To force both prompts again (for example after rotating a key or token):

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && RESET_KEYS=1 LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

## Other verified changes

- `strictness.json` `reviewedDegradations` moved from 201 to 204 to account for
the three `// strict:` catch reason comments. `npm run check:strict` exited 0
with the final count 204.
- Read-only `npm run watch:mainnet` ran from 17:35:34 to 17:35:35 PST on
2026-12-19 against the two hosts named in `scripts/liquidation-watch.mjs` and
wrote `jobs/watch-mainnet/last.json` at block 26668335: 95 checked, 22 at or
under 1.02, 0 failed, 0 below 1.00 (source `/tmp/m208-watch.log`). This replaced
the older block 26667857 snapshot that failed the watch freshness test against
the m207 report at block 26668138. `npm run status:page` rebuilt
`docs/STATUS.md` at 163 lines.
- `npm run integrity:sync`, `npm run criticality:sync` and `npm run layout:sync`
updated `data/api-map.json`, `docs/MAP.md`, `docs/CRITICALITY.md` and
`docs/NAMES.md`. All checks were green on the final tree.

## Rebase on m210 and final verify

After rebasing on m210 commit `13f2678caae6123e5f053c7804506e5a29914648`,
`tests/freebuff-cli.test.ts` (added by m210) failed `check:loops` because it
tests repository config and docs and imports no `src` module. It was added to
`SCRIPT_GATES` in `scripts/loops-check.ts`, and `npm run integrity:sync`
refreshed `data/api-map.json` and `docs/MAP.md`. Final `npm run verify` exited 0
on the rebased tree from 18:11:56 to 18:16:25 PST on 2026-12-19 (source
`/tmp/m208-verify-rebased2.log`): 1,900 unit tests pass, 0 fail; relay 15 pass,
0 fail; balance 16 pass, 0 fail; strict 212 files plus 155 test files, 0 silent
catches, 0 silent fallbacks, 31 test doubles, 204 reviewed degradations; loops
OK; docs 72 documents; index 106 entries and 33 audit/profit docs; status page
163 lines; constants 16 claims; criticality 458 entries; spec version 36; layout
OK; integrity 0 contradictions, 0 dead exports, 0 drift, 0 untested; security
hygiene 7 warnings. The live catalog was not run because `SUPABASE_URL` and
`SUPABASE_SECRET_KEY` were not both set.

## Limits and next check

No real phone run and no real secret file read happened here. Chenzo should
run the live one-line command on the phone to confirm the saved lines appear
with his real saved files and that the readiness row `cold deploy key removed`
passes. If DEPLOY_KEY is in his parent shell, the finisher names that source
and he should run with `env -u DEPLOY_KEY` or remove it from the shell himself;
the finisher does not edit `~/.bashrc` or `~/.profile`.
