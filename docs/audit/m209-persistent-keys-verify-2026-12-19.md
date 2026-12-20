# m209 persistent keys second-method verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m209). This is an independent black-box check
of the m208 saved finish keys and DEPLOY_KEY cleanup. No real private key,
relay token or DEPLOY_KEY value was read, printed or committed. Only synthetic
fake keys and fake tokens were used. No transaction was sent and no database
row was written. No live phone run was performed. All work ran in scratch
copies under `/tmp/m209`; the repository files changed by m208 were not
modified.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
value names its source and read time. A failed read is named FAILED.

**Closure update, 2026-12-19 19:31 PST:** both verifier findings recorded below
are now CLOSED by commit `22b8b36390ab29cf2b7348eae818b820fd160f1f`
(`fix: report saved finish values and strip exported DEPLOY_KEY (m213)`). The
original findings are kept as written in sections 3 and 6 for the record; the
closure details, test names, red then green proof and verification counts are
in section 7.

## 1. Scope, commit and hashes

- Verified tree: `18dabb658618cf44bab66ca24d447885f7253ead` on `main`
  (`fix: admit freebuff CLI config test to script gate loop (m208 rebase)`),
  read 2026-12-19 18:32 PST. The m208 feature change is
  `eb96957b8feb545e0a5b015deb55dcd1c38a3ff1`
  (`feat: reuse saved finish keys and clean DEPLOY_KEY files (m208)`), and
  `18dabb658` is its rebase fix. Both commits are in scope. The m209 commit
  was rebased onto m212 `4ba91ef0de0cd4a851a1738a60acb29679103c05`, which does
  not touch the m208 finish code.
- Source hashes at read time (`sha256sum` in the workspace, read 2026-12-19
  18:49 PST):

| File | SHA-256 |
| --- | --- |
| `src/phone-finish.ts` | `f6bb5c29c6c92fe3be3f090be3736958667ebf2c1ac64a00546680da19d24d21` |
| `scripts/finish-mainnet.ts` | `c7f6121bfa415341c614d81c698ed45907b3cee99a09bb737bad5fc4fed3e2bf` |
| `deploy/termux/finish-mainnet.sh` | `4e88e230d69fbe2f1691d6f1f8a07cff95efb8e921aea9cdf56bd727d7409974` |
| `tests/finish-mainnet.test.ts` | `e21d431d16bd1b6313c81531d83ab5def4f5b143aa05d2df244e83706447e084` |
| `docs/PHONE-COMPLETE-STEPS.md` | `133e41214a39ad9fec39b4c62cf527f36fb437272007876c19fd61df5b4a9902` |
| `.gitignore` | `759b7cfce23fef439e9caf0b674b061b2addc6a7ae14235499f97826501395b9` |
| `src/finish-plan.mjs` | `7209bbc2615851e85d5d49e49700f17e0fae3db7d29e799dd2d4c3e4d09365a4` |

- Scratch copies, made with `git archive 18dabb658` plus a symlink to the
  workspace `node_modules` only:
  - `/tmp/m209/current`: the tree under test.
  - `/tmp/m209/pre`: the pre-m208 baseline. `src/phone-finish.ts`,
    `scripts/finish-mainnet.ts` and `deploy/termux/finish-mainnet.sh` were
    replaced by `git show 0c6bec7:<file>`. Hashes: `src/phone-finish.ts`
    `a63e3006a2fd0802847e65544b526120553aee922535b649aefa074839197d24`,
    `scripts/finish-mainnet.ts`
    `4d9d00d8647c52a2cd23544e56cb9bf6951c1eeaa3e8209f052609625175fb51`,
    `deploy/termux/finish-mainnet.sh`
    `fb6de7b99f02e370c7e43c4a546ed091fca83667844556520530bf2fe6f9edac`.
  - `/tmp/m209/mut`: a copy of `current`. Each red proof broke one guard in
    place, restored the exact original file, and checked the SHA-256 matched
    `f6bb5c29c6c92fe3be3f090be3736958667ebf2c1ac64a00546680da19d24d21`.
- Second method, not the repository tests: a standalone black-box harness,
  `/tmp/m209/verify.test.mjs`, SHA-256
  `a32d6eb150a1d690bc6ea5a1c5d4bf7303b9bf7907f173eb36c5354b2ee86cf0`. It runs
  the real `deploy/termux/finish-mainnet.sh` and `scripts/finish-mainnet.ts`
  from the chosen copy with:
  - a local fake JSON-RPC server (chain 1, contract code, owner
    `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, funded operator, gas price;
    no send);
  - a stub `src/hidden-input.ts` that records prompt labels only (never
    values) and feeds fake values from an env list;
  - a stub `scripts/preflight.ts` that prints `PASS  signer key <PRIVATE_KEY>`
    and `READINESS: PASS 40/40 (policy a9214d25a13e)`, or
    `READINESS: FAIL 39/40 (policy a9214d25a13e) (failed: cold deploy key removed)`
    when `DEPLOY_KEY` is in its environment;
  - stubs for `scripts/keeper-command.ts` and `scripts/keeper-alive.ts` that
    record `live` and `status` calls and print the required lines.
- Synthetic values: fake operator key `0xbb` repeated 32 times (address
  `0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f`), fake wrong key `0xcc` repeated
  32 times (address `0xe8acf143AFbF8B1371A20ea934D334180190Eac1`), fake tokens
  `saved-relay-token-0099` and `prompted-relay-token-7788`, fake DEPLOY_KEY
  strings `fake-repo-deploy-value-111`, `fake-user-deploy-value-222` and
  `fake-process-deploy-value-333`.
- Because the real operator key is not read, 12 harness tests patch
  `FINISH_OPERATOR` only inside the scratch fixture copy to the synthetic
  address `0x88f9...6e7f`. The test `c-real-operator` leaves
  `FINISH_OPERATOR` at the real `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
  to check the exact case (c) address. The patch touches only temporary
  fixtures, never the repository.
- Red-proof driver `/tmp/m209/redproof.mjs`, SHA-256
  `935335285ca6bf7225c6b30cafbe0c2c20021d264b7b80e59e8552353c6e6939`.
  Node is v24.22.1.
- Run windows (PST, 2026-12-19):
  - Current tree, full harness: 13 tests, 13 pass, 0 fail, exit 0, harness
    duration 26,692 ms; log `/tmp/m209/green.log` written 18:48:38 PST, SHA-256
    `ed2384d5ba9c07578daa9e4fd0c2367859bd4d43b2adedb1f2543f8088d8f651`.
  - Pre-m208 tree, full harness: 13 tests, 0 pass, 13 fail, exit 1, harness
    duration 14,068 ms; log `/tmp/m209/red-pre.log` written 18:48:52 PST,
    SHA-256
    `c81e02d26a24c1243ccd6fb2e1d2500137ac949fbd6ee36cfbdfbca1c05eae86`.
    Every one of the 13 tests fails before the m208 change, so no test passes
    before the change.
  - Per-guard red then green driver: 18:48:52 to 18:49:32 PST; raw summary
    `/tmp/m209/redproof.json`, SHA-256
    `a2a40432642a5d551435e1d1adc0efe4670aec7c93ee07aeee4e4525466849a5`.

## 2. Code map: saved reads, prompts and refusals

| Step | File and line | What the code does |
| --- | --- | --- |
| Read saved file | `scripts/finish-mainnet.ts:111-115` | `readSavedSecrets()` returns `''` or the text of `userSecretsPath()` (`~/.config/aave-keeper/secrets.env`), refusing nothing, never logging it |
| Parse saved values | `src/phone-finish.ts:122-131` | `readSavedFinishSecrets` returns `operatorKeyRaw` from `PRIVATE_KEY`, `token` from `KEEPER_WEBHOOK_TOKEN`, `url` from `KEEPER_WEBHOOK_URL` |
| Live saved read | `src/phone-finish.ts:529-530` | `finishResetKeys(deps.env)` and `readSavedFinishSecrets(deps.readSavedSecrets())` run before either live prompt |
| Reset flag | `src/phone-finish.ts:111-113`, `deploy/termux/finish-mainnet.sh:15-21`, `scripts/finish-mainnet.ts:328-333` | `RESET_KEYS=1` or `true`, or the wrapper or Node `--reset-keys` flag, sets reset and skips both saved paths |
| Saved operator key | `src/phone-finish.ts:537-566` | Missing, invalid or wrong-address saved key logs a refusal and leaves `operatorKey` undefined; a valid key for `FINISH_OPERATOR` is reused at line 554 and reported at line 556 |
| Saved key in redaction list | `src/phone-finish.ts:551` | The parsed saved key is added to `secrets` before any later log line so it is redacted |
| Operator prompt | `src/phone-finish.ts:567-578`, final address check `:580-586` | Hidden prompt runs only when `operatorKey` is still undefined; the typed key must control `FINISH_OPERATOR` |
| Saved relay token | `src/phone-finish.ts:588-600` | Reuses the saved token only when reset is off, token and URL are non-empty, and the token has no whitespace (line 590); otherwise logs missing or invalid and prompts at line 602 |
| Writes | `src/phone-finish.ts:652-667` | Writes `PRIVATE_KEY`, and writes the fixed `FINISH_WEBHOOK_URL` with the token, through `updateSecretText` at mode 600 |
| Process env DEPLOY_KEY refusal | `src/phone-finish.ts:137-145`, call at `:405-406` | Non-empty `env.DEPLOY_KEY` refuses before chain identity read, prompt, send or write; message says `(source: the parent shell)` |
| File DEPLOY_KEY cleanup | `scripts/finish-mainnet.ts:124-171`, call at `src/phone-finish.ts:670` | Checks repo `.env`, `~/.config/aave-keeper/secrets.env` and legacy `~/.config/aave-keeper/.env` (line 127); active lines are moved to `<file>.deploy-key.bak` (line 152) and stripped (lines 163-164) through the mode 600 writer (`:63-91`) |
| Line extraction | `src/phone-finish.ts:150-171` | Matches active lines whose trimmed key is exactly `DEPLOY_KEY` (line 164); comments and other keys stay |

Dry mode returns at `src/phone-finish.ts:444-509` before the saved read, so dry
mode prompts for no key and cleans no file. All eight cases below are live
mode (`LIVE=1`).

## 3. Claim check against the build report

| Build report claim | Verdict | Evidence |
| --- | --- | --- |
| Reuses a saved operator `PRIVATE_KEY` and prompts only when missing or wrong | VERIFIED | `src/phone-finish.ts:537-566`; cases (a), (b-key-missing), (c) and (c-real-operator) pass. An unparsable saved key is also refused and prompts at line 549 (outside the four cases, same path) |
| Reuses a saved `KEEPER_WEBHOOK_URL` + `KEEPER_WEBHOOK_TOKEN` and prompts only for a missing or wrong value | HALF TRUE | `src/phone-finish.ts:588-600` requires the saved URL to be non-empty but never uses or validates its value; `src/phone-finish.ts:662` always writes the fixed `FINISH_WEBHOOK_URL`. Extra tests `note-url-missing` and `note-url-wrong` show: saved valid token with missing URL prompts for the token, and a wrong non-empty saved URL is silently replaced by the fixed URL with no prompt. The claim is accurate for the token and key; the URL itself is not reused or prompted. The written URL is still the correct fixed relay URL, so this is a wording and edge-case gap, not a wrong URL written |
| `RESET_KEYS=1` or `--reset-keys` forces fresh prompts | VERIFIED | `src/phone-finish.ts:111-113`, wrapper `deploy/termux/finish-mainnet.sh:15-21`, Node flag `scripts/finish-mainnet.ts:333`; cases (d) and (d-flag) prompt twice with both saved values valid. `RESET_KEYS=true` is also accepted by `isTrue` |
| `DEPLOY_KEY` is backed up as `.deploy-key.bak` (mode 600, never deleted) and stripped from repo `.env` and `~/.config/aave-keeper/secrets.env` | VERIFIED | `scripts/finish-mainnet.ts:124-171`; cases (e) and (f) confirm backup mode 600, exact backup content, stripped active line, kept unrelated lines, and the backup kept unchanged on a second run. Boundary: only active `KEY=VALUE` lines with the exact key `DEPLOY_KEY` move (`src/phone-finish.ts:164`); a comment or an `export DEPLOY_KEY=...` line is not matched. The legacy `~/.config/aave-keeper/.env` is also cleaned (line 127) |
| `DEPLOY_KEY` in the process environment is refused and the refusal names its source | VERIFIED | `src/phone-finish.ts:137-145`; case (g) exits 1 before any RPC call, prompt, backup, send or keeper start and prints the full refusal naming the parent shell. Any exported `DEPLOY_KEY` is attributed to `the parent shell` |
| `docs/PHONE-COMPLETE-STEPS.md` has a new one-line command | VERIFIED | `docs/PHONE-COMPLETE-STEPS.md:140` is the one-line reset command with `RESET_KEYS=1`; line 119 is the one-line live command. Both are single lines with no backslash or heredoc; `npm run check:commands` passes |
| A saved run prints the two saved lines and never prints a key value | VERIFIED | `src/phone-finish.ts:556,593`; case (h) confirms exactly `finish: using saved operator key for 0x88f9...6e7f` and `finish: using saved relay token`, a redacted preflight row, no key or token in stdout, stderr, or any file under the fixture checkout |

## 4. Per-case results (8 cases)

Each case lists the exact harness test name, the single-guard break, the red
run output excerpt, the restore hash check, the green rerun, and the verdict.
All red runs exited 1; all green runs exited 0.

### Case (a): both values saved and valid, no prompt at all

- Test: `a both saved values valid: zero prompts, saved lines printed, secrets rewritten, keeper live`
- Break: `src/phone-finish.ts` `if (savedAddress.toLowerCase() === FINISH_OPERATOR.toLowerCase()) {` changed to `if (false) {`; broken SHA-256 starts `411c3a8c`.
- Red, 18:48:52 to 18:48:54 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ a both saved values valid: zero prompts, saved lines printed, secrets rewritten, keeper live
AssertionError [ERR_ASSERTION]: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
finish: saved operator key refused: it controls 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f, not the operator 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f; prompting for the operator key.
finish: no operator key was typed. Nothing was sent and nothing was written.
1 !== 0
```

- Restore: `f6bb5c29...` matched. Green, 18:48:54 to 18:48:56 PST: 1 test, 1 pass, 0 fail, exit 0.
- Verdict: VERIFIED. Zero prompts, both saved lines printed, keeper `live` then `status`, no send, mode 600 secrets kept.

### Case (b): one value missing, exactly that one prompt

- Test 1: `b-key-missing missing operator key prompts only for the operator key and reuses the saved relay token`
  - Break: token reuse condition at `src/phone-finish.ts:590` changed to `if (false) {`; broken SHA-256 starts `d08966bf`.
  - Red, 18:48:56 to 18:48:57 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ b-key-missing missing operator key prompts only for the operator key and reuses the saved relay token
AssertionError [ERR_ASSERTION]: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
finish: saved relay token is invalid; prompting for the relay token.
finish: no relay keeper token was typed. Nothing was sent and nothing was written.
1 !== 0
```

  - Restore: `f6bb5c29...` matched. Green, 18:48:57 to 18:49:00 PST: 1 test, 1 pass, 0 fail, exit 0.
  - Verdict: VERIFIED. With only `PRIVATE_KEY` missing, the single prompt is `Operator private key (hidden; paste or type, then Enter): ` and the saved token is reused.
- Test 2: `b-token-missing missing relay token prompts only for the relay token and reuses the saved operator key`
  - Break: saved operator key acceptance `src/phone-finish.ts:553` changed to `if (false) {`; broken SHA-256 starts `411c3a8c`.
  - Red, 18:49:00 to 18:49:01 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ b-token-missing missing relay token prompts only for the relay token and reuses the saved operator key
finish: saved operator key refused: it controls 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f, not the operator 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f; prompting for the operator key.
finish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.
1 !== 0
```

  - Restore: `f6bb5c29...` matched. Green, 18:49:01 to 18:49:03 PST: 1 test, 1 pass, 0 fail, exit 0.
  - Verdict: VERIFIED for the key and token credentials. With only the token missing, the single prompt is `Relay keeper token (hidden; paste or type, then Enter): ` and the saved key is reused. Caveat from the extra tests: if `KEEPER_WEBHOOK_URL` is missing while the token is saved, the token is prompted (`note-url-missing`), and a wrong saved URL is replaced without a prompt (`note-url-wrong`), so the build report wording about the saved URL is only half true (`src/phone-finish.ts:590,598,662`).

### Case (c): saved key wrong for the operator, prompt and no silent use

- Test 1: `c wrong saved operator key: prompt for the operator key, no silent use, refusal names the wrong address`
  - Break: saved operator acceptance `src/phone-finish.ts:553` changed to `if (true) {`; broken SHA-256 starts `e91dad75`.
  - Red, 18:49:03 to 18:49:05 PST, 2 tests, 0 pass, 2 fail, exit 1. First test excerpt:

```text
✖ c wrong saved operator key: prompt for the operator key, no silent use, refusal names the wrong address
finish: using saved operator key for 0x88f9...6e7f
finish: that key controls 0xe8acf143AFbF8B1371A20ea934D334180190Eac1, not the operator 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f. Nothing was sent and nothing was written.
1 !== 0
```

  - Restore: `f6bb5c29...` matched. Green, 18:49:05 to 18:49:09 PST: 2 tests, 2 pass, 0 fail, exit 0.
  - Verdict: VERIFIED. The wrong saved key is refused, the operator prompt runs once, the prompted key is written, the wrong key does not remain in the file, and the wrong key is never printed.
- Test 2: `c-real-operator wrong saved key for the real operator 0x7e0E... prompts and refuses, no silent use`
  - This test uses the unmodified real `FINISH_OPERATOR` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` with the synthetic wrong saved key and a synthetic typed key, so no real key exists or is read.
  - Same break as above. Red excerpt from the same run:

```text
✖ c-real-operator wrong saved key for the real operator 0x7e0E... prompts and refuses, no silent use
AssertionError [ERR_ASSERTION]: the wrong saved key for the real operator must prompt for the operator key
actual: []
expected: [ 'Operator private key (hidden; paste or type, then Enter): ' ]
```

  - Green, 18:49:05 to 18:49:09 PST, with the other case (c) test: 2 pass, 0 fail. The green run prints
    `finish: saved operator key refused: it controls 0xe8acf143AFbF8B1371A20ea934D334180190Eac1, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; prompting for the operator key.`,
    then prompts once, then refuses the synthetic typed key with
    `finish: that key controls 0x88f9B82462f6C4bf4a0Fb15e5c3971559a316e7f, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Nothing was sent and nothing was written.`,
    exits 1, sends nothing, starts no keeper, and leaves the saved file unchanged.
  - Verdict: VERIFIED. No silent use of a wrong saved key for the real operator address.

### Case (d): `RESET_KEYS=1` or `--reset-keys` forces prompts with both values saved

- Tests: `d RESET_KEYS=1 forces both prompts even when both saved values are valid` and `d-flag --reset-keys forces both prompts through the shell wrapper`
- Break: `finishResetKeys` body `return isTrue(env.RESET_KEYS);` changed to `return false;` (`src/phone-finish.ts:111-113`); broken SHA-256 starts `e460e2d9`.
- Red, 18:49:09 to 18:49:13 PST, 2 tests, 0 pass, 2 fail, exit 1:

```text
✖ d RESET_KEYS=1 forces both prompts even when both saved values are valid
AssertionError [ERR_ASSERTION]: RESET_KEYS=1 must force both prompts
actual: []
expected: [ 'Operator private key (hidden; paste or type, then Enter): ', 'Relay keeper token (hidden; paste or type, then Enter): ' ]
✖ d-flag --reset-keys forces both prompts through the shell wrapper
AssertionError [ERR_ASSERTION]: --reset-keys must force both prompts
actual: []
expected: [ 'Operator private key (hidden; paste or type, then Enter): ', 'Relay keeper token (hidden; paste or type, then Enter): ' ]
```

- Restore: `f6bb5c29...` matched. Green, 18:49:13 to 18:49:17 PST: 2 tests, 2 pass, 0 fail, exit 0.
- Verdict: VERIFIED. Both `RESET_KEYS=1` and the wrapper `--reset-keys` flag prompt for both values, print `finish: RESET_KEYS is set; prompting for the operator key and relay token again.`, print no saved lines, and write the freshly typed token.

### Case (e): `DEPLOY_KEY` in repo `.env`

- Test: `e DEPLOY_KEY in repo .env: backed up to .deploy-key.bak mode 600, line stripped, backup stays on disk`
- Break: `extractDeployKeyLines` match `if (key === 'DEPLOY_KEY') {` changed to `if (false) {` (`src/phone-finish.ts:164`); broken SHA-256 starts `b0245ec9`.
- Red, 18:49:17 to 18:49:18 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ e DEPLOY_KEY in repo .env: backed up to .deploy-key.bak mode 600, line stripped, backup stays on disk
AssertionError [ERR_ASSERTION]: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
finish: readiness check refused: readiness is FAIL 39/40 (policy a9214d25a13e) (failed: cold deploy key removed). The keeper was not started.
1 !== 0
```

- Restore: `f6bb5c29...` matched. Green, 18:49:18 to 18:49:21 PST: 1 test, 1 pass, 0 fail, exit 0.
- Verdict: VERIFIED. The active `DEPLOY_KEY` line leaves repo `.env`, unrelated lines and comments stay, `.env` stays mode 600, `.env.deploy-key.bak` exists at mode 600 with exactly `DEPLOY_KEY=<fake value>`, the value is not printed, a second run keeps the backup unchanged, preflight sees no `DEPLOY_KEY`, and `*.deploy-key.bak` is in `.gitignore`. A pre-existing secret written to a tracked file was not found: the fixture checkout contains no operator key or token after the saved run.

### Case (f): `DEPLOY_KEY` in `secrets.env`

- Test: `f DEPLOY_KEY in secrets.env: backed up to secrets.env.deploy-key.bak mode 600, line stripped, backup stays on disk`
- Break: same `extractDeployKeyLines` match changed to `if (false) {`; broken SHA-256 starts `b0245ec9`.
- Red, 18:49:21 to 18:49:23 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ f DEPLOY_KEY in secrets.env: backed up to secrets.env.deploy-key.bak mode 600, line stripped, backup stays on disk
AssertionError [ERR_ASSERTION]: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
finish: readiness check refused: readiness is FAIL 39/40 (policy a9214d25a13e) (failed: cold deploy key removed). The keeper was not started.
1 !== 0
```

- Restore: `f6bb5c29...` matched. Green, 18:49:23 to 18:49:25 PST: 1 test, 1 pass, 0 fail, exit 0.
- Verdict: VERIFIED. `secrets.env` loses the active `DEPLOY_KEY` line and keeps `PRIVATE_KEY`, webhook URL, token and unrelated settings at mode 600; `secrets.env.deploy-key.bak` exists at mode 600 with exactly `DEPLOY_KEY=<fake value>`; the value is not printed; keeper starts live and status runs.

### Case (g): `DEPLOY_KEY` exported in the process environment

- Test: `g DEPLOY_KEY in process env: refused before chain read or writes, message names the parent shell`
- Break: `deployKeyProcessRefusal` empty check changed to `if (true) return undefined;` (`src/phone-finish.ts:138`); broken SHA-256 starts `b990aa01`.
- Red, 18:49:25 to 18:49:27 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ g DEPLOY_KEY in process env: refused before chain read or writes, message names the parent shell
AssertionError [ERR_ASSERTION]: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
keeper started in LIVE mode (DRY_RUN=false) (pid 1234).
actual: 0
expected: 1
```

- Restore: `f6bb5c29...` matched. Green, 18:49:27 to 18:49:28 PST: 1 test, 1 pass, 0 fail, exit 0.
- Verdict: VERIFIED. The run exits 1 and prints `finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.`; the fake value is not printed; no RPC call (0), no prompt, no send, no keeper marker, no backup, and `secrets.env` is unchanged.

### Case (h): two saved lines printed, never a key value

- Test: `h saved run prints the two saved lines and never prints a key or token value`
- Break: removed the redaction list entry `secrets.push(parsedSaved);` at `src/phone-finish.ts:551`; broken SHA-256 starts `615cc16e`.
- Red, 18:49:28 to 18:49:30 PST, 1 test, 0 pass, 1 fail, exit 1:

```text
✖ h saved run prints the two saved lines and never prints a key or token value
AssertionError [ERR_ASSERTION]: preflight output must be redacted:
PASS  signer key 0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
actual: false
expected: true
```

- Restore: `f6bb5c29...` matched. Green, 18:49:30 to 18:49:32 PST: 1 test, 1 pass, 0 fail, exit 0.
- Verdict: VERIFIED. The green run prints exactly the two saved lines, prints `PASS  signer key [redacted]`, and contains the synthetic key or token in neither stdout, stderr, nor any file under the fixture checkout. The fake key in the red output is the synthetic `0xbb` value, not a real secret.

## 5. Full test suite and secret scan

- `npm test` in the repository ran from 2026-12-19 18:43:51 to 18:46:13 PST
  (source `/tmp/m209-npmtest.log`), exit 0: tests 1900, suites 247, pass 1900,
  fail 0, cancelled 0, skipped 0. No repository test failed after m208.
- After rebasing on m212 `4ba91ef`, `npm test` ran again from 2026-12-19
  18:53:47 to 18:55:55 PST (source `/tmp/m209-npmtest-rebased.log`), exit 0:
  tests 1901, suites 247, pass 1901, fail 0, cancelled 0, skipped 0.
- Secret scan of the m208 change (`git diff 0c6bec7 18dabb6`, both m208
  commits, read 2026-12-19 18:49 PST): added lines contain no
  `0x` followed by 64 hex characters and no long base64-like token; added
  `PRIVATE_KEY=`, `KEEPER_WEBHOOK_TOKEN=` and `DEPLOY_KEY=` lines use only
  test placeholders such as `${FAKE_OPERATOR_KEY}` and `test-*-deploy-value`.
  Tracked-file `git grep` for `0x[0-9a-fA-F]{64}` finds only existing
  transaction hashes, pool hashes and the like, not keys. The harness run for
  case (h) also scanned every file under the scratch checkout and found no
  synthetic key or token outside the user secrets file in the temporary home.
- No real secret value was read or printed by this verification. No
  transaction was sent and no database row was written.

## 6. Limits and what Chenzo needs to do

- No live phone run was performed and no real phone secret file was read. The
  code paths, file modes, backups, prompts, redaction and refusals are proven
  against synthetic keys with the real scripts in scratch fixtures.
- Chenzo can confirm the real phone files by running the one-line reset or
  normal live command from `docs/PHONE-COMPLETE-STEPS.md:119` or `:140`. If the
  parent shell still exports `DEPLOY_KEY`, the finisher refuses and names the
  parent shell; run it with `env -u DEPLOY_KEY` or remove that export in the
  shell. The finisher does not edit `~/.bashrc` or `~/.profile`.
- The build report wording about reusing a saved `KEEPER_WEBHOOK_URL` should be
  read as requiring the saved URL to be non-empty; the URL written is always
  the fixed relay URL (`src/phone-finish.ts:590,662`).

## 7. m213 closure of the two findings (2026-12-19)

Both findings in section 3 and the section 6 wording limit are closed by commit
`22b8b36390ab29cf2b7348eae818b820fd160f1f` on `main`. This section is appended;
the verifier findings above are not deleted or rewritten. Line numbers in
sections 1 to 6 describe the earlier verified tree `18dabb658`.

| Verifier finding | Status | Closing change | Tests |
| --- | --- | --- | --- |
| Saved `PRIVATE_KEY` wrong or missing printed repeated prompt text; a non-empty wrong saved `KEEPER_WEBHOOK_URL` was silently replaced, so the saved-line message was wrong | CLOSED | `src/phone-finish.ts` now names each saved value as used, missing, or not valid with the reason; a valid saved key, token, or http or https URL is reused (and a valid saved URL is written back to `secrets.env`); a non-empty invalid saved URL is reported as not valid and replaced with a prompt; a missing saved URL uses the fixed relay URL with a message; a wrong saved key names its wrong address. The old `prompting for the operator key.` line is gone. | `tests/finish-mainnet.test.ts`: `uses saved operator key, relay token and webhook URL without prompting and names each saved value`; `prompts only for a missing operator key and reuses the saved relay token and webhook URL`; `prompts only for a missing relay token and reuses the saved operator key and webhook URL`; `refuses a wrong saved operator key as not valid and replaces it with a prompt only for the operator key`; `reports a malformed saved operator key as not valid and replaces it with one prompt`; `reports a saved webhook URL that is not a valid URL as not valid and replaces it with a prompt`; `reports a missing saved webhook URL and replaces it with the fixed relay webhook URL without a URL prompt`; `reports a saved relay token with whitespace as not valid and replaces it with a prompt` |
| Only exact active `DEPLOY_KEY=...` lines matched; `export DEPLOY_KEY=...` survived in repo `.env` and `~/.config/aave-keeper/secrets.env` | CLOSED | `extractDeployKeyLines` now matches active `DEPLOY_KEY=...` and `export DEPLOY_KEY=...` lines, including spaces around the key and `=`. `scripts/finish-mainnet.ts` keeps each moved line verbatim in `<file>.deploy-key.bak` at mode 600 and a second run never deletes the backup and keeps it mode 600. Process-env `DEPLOY_KEY` still refuses before any prompt or write and names the parent shell. | `tests/finish-mainnet.test.ts`: `extracts active DEPLOY_KEY lines and preserves comments and other settings`; `backs up and strips exported DEPLOY_KEY lines from repo .env and secrets.env and keeps the mode 600 backup`; `refuses DEPLOY_KEY from the process environment and names the parent shell source` (still passing) |

Black-box harness, rebuilt in `/tmp/m213/verify.test.mjs` like the m209
harness with the real `deploy/termux/finish-mainnet.sh`, a local fake RPC and
stubs for hidden input, preflight, keeper command and keeper alive:

- `gap1 saved key missing or not valid reports exact state and replaces it with one prompt`
- `gap1 saved webhook URL is reused when valid and not valid URLs are reported and replaced with a prompt`
- `gap2 export DEPLOY_KEY lines are backed up at mode 600 and stripped from repo .env and secrets.env; backup stays; process env still refuses`

Red then green proof, 2026-12-19 PST, using synthetic keys, tokens, URLs and
`DEPLOY_KEY` values only:

- Before the fix, `node --import tsx --test tests/finish-mainnet.test.ts` at
  19:08:41 PST exited 1: 44 tests, 34 pass, 10 fail. The failing output
  included `AssertionError [ERR_ASSERTION]: /tmp/finish-export-deploy-.../.env
  must have no active DEPLOY_KEY line` with `true !== false`, and
  `AssertionError [ERR_ASSERTION]: only the invalid saved webhook URL may be
  prompted` with `0 !== 1`. Source `/tmp/m213-red-repo.log`.
- Before the fix, the black-box harness at 19:10:40 PST exited 1: 3 tests, 0
  pass, 3 fail. The failing output included `missing must report exact state`
  beside the old line `finish: saved operator key is missing; prompting for the
  operator key.` and `.env must have no active DEPLOY_KEY line`. Source
  `/tmp/m213/red.log`.
- After the fix, the same repository test file at 19:14:50 PST exited 0: 44
  tests, 44 pass, 0 fail. Source `/tmp/m213-green2-repo.log`.
- After the fix, the black-box harness at 19:15:06 PST exited 0: 3 tests, 3
  pass, 0 fail. Source `/tmp/m213/green2.log`.

Final checks on the fixed tree:

- `npm test` exited 0 from 19:25:07 to 19:28:57 PST: 1906 tests, 247 suites,
  1906 pass, 0 fail, 0 cancelled, 0 skipped. Source `/tmp/m213-npmtest2.log`.
- `npm run check:docs` exit 0 (72 documents); `npm run check:index` exit 0 (107
  entries, 34 audit/profit documents); `npm run check:commands` exit 0 (154
  command blocks in 126 documents); `npm run check:strict` exit 0 (205
  reviewed degradations); `npm run check:status` exit 0 (166 lines);
  `npm run check:spec` exit 0 (spec-version 36); `npm run typecheck` exit 0;
  `npm run integrity` exit 0 (0 contradictions, 0 drift, 0 untested).
- No real secret was read or printed, no transaction was sent and no database
  row was written. No real phone run was performed.
