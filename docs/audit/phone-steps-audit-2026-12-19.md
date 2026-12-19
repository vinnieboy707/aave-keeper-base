# Phone keeper instructions audit — 2026-12-19

Audited commit: `c259b6404ad1ff0ae571c6ad449cec5673259553` (`origin/main`, source
`git rev-parse origin/main` in this checkout, read 2026-12-19 04:31:45 PST). The
audit claim commit is `b50adf91ca39be3175cf5fa03a1a046ae78241a1` (pushed to
`origin/main`, source `git ls-remote origin refs/heads/main`, read 2026-12-19
04:42:26 PST). No transaction was signed or sent, and `keeper live` was not run.
No private key or secret value is printed or stored in this document.

## Missing requested file

`scratch/phone/PHONE-COMPLETE-STEPS.md` does not exist in this checkout or in
the repository history. A workspace-wide `find` searched from the chat folder at
2026-12-19 04:31 PST and returned only `docs/PHONE-COMPLETE-STEPS.md` and the
untracked copy `repo/docs/PHONE-COMPLETE-STEPS.md`. This audit uses the tracked
`docs/PHONE-COMPLETE-STEPS.md` at commit `c259b64` and `docs/RUNBOOK.md` as the
documents under test. Exact fix: create the requested `scratch/phone/` copy as
a pointer or copy of `docs/PHONE-COMPLETE-STEPS.md`, or point the audit task at
`docs/PHONE-COMPLETE-STEPS.md`.

## Command checks

Unless another read time is stated, local code and document references below
were read between 2026-12-19 04:30 and 04:43 PST from commit `c259b64`.

| Documented command and location | What was checked | Result and exact fix |
| --- | --- | --- |
| `keeper status` (`docs/PHONE-COMPLETE-STEPS.md:190`, `:223`; `docs/RUNBOOK.md:208`) | `command -v keeper` checked at 2026-12-19 04:32:37 PST; same code path ran through `node --import tsx scripts/keeper-command.ts status` at 2026-12-19 04:42:23–04:42:25 PST, exit `0`, block `26664477` | **Fails in this checkout as written:** `keeper` is not installed on `PATH` (`command -v keeper` printed nothing at 04:32:37 PST). Install it with `bash deploy/termux/install.sh`, or use `npm run keeper:command -- status`. The underlying code path prints `keeper process : DOWN — no keeper process`, operator balance `0.00688166998509984 ETH` at `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at or above the `0.005 ETH` floor, and `live mode : BLOCKED — readiness is FAIL 35/40` because the loaded signer is the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` (address from the command output, read 04:42:25 PST; no key value was printed). The documented note about the old operator key replacing `owner separated from keeper` with `roles configured` is correct. |
| `keeper live` (`docs/PHONE-COMPLETE-STEPS.md:248`; `docs/RUNBOOK.md:51`, `:86`, `:211`) | Not run, as instructed. Inspected `scripts/keeper-command.ts` (`liveCommand`) and `src/phone-command.ts` (`liveRefusal`) | No code/doc mismatch found. The code runs `npm run ready`, requires `READINESS: PASS 40/40` with `0` skipped, checks operator balance against the floor, and launches with `DRY_RUN=false`. The `keeper` shim prerequisite above applies. No command change needed. |
| `keeper logs live` (`docs/PHONE-COMPLETE-STEPS.md:257`) | Not run because no live log exists. Inspected `scripts/keeper-command.ts` and `src/keeper.ts:623-625` | No mismatch found. The startup log is `keeper starting` with `mode` `LIVE` for a live run, serialized as `"mode":"LIVE"`; the documented proof string matches. The `keeper` shim prerequisite above applies. |
| `DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh` (`docs/PHONE-COMPLETE-STEPS.md:34`) | Ran 2026-12-19 04:39:21–04:39:22 PST, exit `0` | **Passes.** Output matches the documented sample: contract `7678` bytes, owner balance `182879385719561` wei (`0.000182879385719561 ETH`), operator balance `6881669985099840` wei (`0.00688166998509984 ETH`), owner needs `0` wei, send `0` wei against target `5000000000000000` wei, and no key read, file write or transaction. No change needed. |
| `LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh` (`docs/PHONE-COMPLETE-STEPS.md:73`) | Not run, because it prompts for keys and can send or write secrets. Inspected `src/phone-finish.ts` and `scripts/finish-mainnet.ts` | No mismatch found in the described order and guards. The balance check happens before any prompt or write; the send is capped at the target and skips the owner key when the operator already holds the target; writes use mode `600`; readiness must be `PASS 40/40` before `keeper live` is spawned. No change needed. |
| `npm run finish:mainnet` (`docs/RUNBOOK.md:198`, inline command) | Inspected `src/phone-finish.ts:106-109`, `:270` | **Fails as written without `RPC_URL`:** it prints `finish: RPC_URL is not set. Set RPC_URL=https://ethereum-rpc.publicnode.com and run again. Nothing was done.` and exits `1`. Exact fix: show the full command `RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=1 npm run finish:mainnet` or `RPC_URL=https://ethereum-rpc.publicnode.com LIVE=1 npm run finish:mainnet`, or make the doc say `RPC_URL` is required. |
| `RPC_URL=https://ethereum-rpc.publicnode.com npm run gate:100` (`docs/PHONE-COMPLETE-STEPS.md:148-154`; `docs/RUNBOOK.md:198`) | Ran 2026-12-19 04:39:40–04:40:19 PST, exit `1` | **Exit 1 with 10 PASS and 2 FAIL of 12 lines** (source: gate output, read 04:40:19 PST). Readiness was `FAIL 35/40` (old signer loaded). `full verify` reported only `exit code 1` at 04:40:17 PST. The documented claim "reads no key and writes no file" is false; see findings 3 and 4. |
| `MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run rehearse:first-send` (`docs/RUNBOOK.md:245`) | Ran 2026-12-19 04:35:00 PST, exit `1` | **Fails on this checkout as written** with `REFUSED: READINESS_REFUSED — readiness is FAIL 35/40 (policy a9214d25a13e) ... no liquidation was simulated.` (source: command output, read 04:35:00 PST). The script started a local anvil fork and refused at readiness because the loaded signer is the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` (address from output). Exact fix for the doc: state that it must run on the phone after Step 1 with the operator key loaded and `READINESS: PASS 40/40`, and that Foundry (`anvil`) is required. No mainnet transaction was sent and no liquidation was simulated. |
| `RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet` (`docs/PHONE-COMPLETE-STEPS.md:112`) | Ran 2026-12-19 04:35:07–04:35:09 PST, exit `0` | **Passes.** Chain `1`, block `26664441`, owner balance `182879385719561` wei, operator balance `6881669985099840` wei, operator nonce `2`, owner funding target `0` wei, readiness `FAIL 35/40` (same old signer). Values match the live reads below. No change needed. |

## Findings and exact fixes

1. **Requested scratch guide is missing.** `scratch/phone/PHONE-COMPLETE-STEPS.md`
   is absent from the workspace and git history (source: `find` from the chat
   folder, read 2026-12-19 04:31 PST). Exact fix: add the file or change the
   task path to `docs/PHONE-COMPLETE-STEPS.md`.

2. **The `keeper` shim is a hidden prerequisite in the phone guide.**
   `docs/PHONE-COMPLETE-STEPS.md` calls `keeper status`, `keeper live` and
   `keeper logs live` without saying that `deploy/termux/install.sh` must have
   installed the `keeper` command. On a fresh clone the shell prints
   `keeper: command not found`; `command -v keeper` returned nothing at
   2026-12-19 04:32:37 PST. Exact fix: add `bash deploy/termux/install.sh`
   before the first `keeper` command, or replace them with
   `npm run keeper:command -- status`, `npm run keeper:command -- live` and
   `npm run keeper:command -- logs live`.

3. **`gate:100` is not "read-only", "no key reads" and "no file writes" as
   documented.** `docs/PHONE-COMPLETE-STEPS.md:148-151` says the gate "reads
   only ... reads no key and writes no file", and `docs/RUNBOOK.md:198` calls it
   the "read-only 100/100 gate". In code, `scripts/gate-100.mjs:246` runs
   `npm run -s verify`. The `verify` script starts with
   `npm run compile:contract` (`package.json:28`, `:21`), which rewrites the
   Solidity build files under `contracts/build`; the direct verify run at
   2026-12-19 04:40:40–04:41:11 PST produced build files with mtime
   2026-12-19 12:41 UTC (04:41 PST). The gate also spawns
   `scripts/preflight.ts` inside `runPreflight`, and that child read the loaded
   signer: the gate readiness line reported `roles configured` and
   `signer key` resolving to `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` at
   2026-12-19 04:39:41 PST (key value not printed). Exact fix: change the doc to
   say the gate sends nothing on chain but runs the full verify suite (which
   writes build and test artifacts) and runs preflight (which may read the
   loaded signer in memory). If a truly read-only gate is required, split the
   verify check into a separate command or pass an environment with no signer.

4. **`gate:100` hides the reason when `full verify` fails.** On the run at
   2026-12-19 04:39:40–04:40:19 PST the gate printed
   `FAIL  full verify : exit code 1 — source npm run verify — read 2026-12-19 12:40:17 UTC`
   and discarded the verify output. The direct verify run at
   2026-12-19 04:40:40–04:41:11 PST exited `1` at `check:contracts` with
   `39 contract organization violation(s)`, the first naming
   `buffy-workspace/honeycomb/drive/ChronosFlashArb.sol` (source: verify output
   read 04:41:11 PST). Those files are in untracked directories already present
   before this audit (`buffy-workspace/`, `chronos-console/`,
   `honeycomb-mcp-server/`, `repo/`; source `git status --short`, read
   2026-12-19 04:42:26 PST), so this verify failure is environmental, not a
   tracked-main defect. Exact fix: include the first verify error line (or the
   log path) in the `full verify` FAIL value; run the gate from the phone
   checkout that has no unrelated untracked directories.

5. **`gate:100` needs Foundry, and the phone guide does not say so.**
   `verify` calls `npm run test:contract` (`package.json:28`, `:88`), which runs
   `forge test` twice (`scripts/test-contract.sh`). On a host without Foundry it
   exits `1` with `forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup`.
   Exact fix: add that prerequisite to the phone guide and RUNBOOK before
   `gate:100`, or exclude the contract suite from this gate on a phone without
   Foundry. (In this workspace Foundry is present under `~/.foundry/bin`; the
   gate failure above was the untracked-directory issue, not a missing forge.)

6. **The RUNBOOK's inline `npm run finish:mainnet` command lacks `RPC_URL`.**
   `docs/RUNBOOK.md:198` says it runs the same finisher without the shell
   wrapper, but running it without `RPC_URL` prints
   `finish: RPC_URL is not set. Set RPC_URL=https://ethereum-rpc.publicnode.com and run again. Nothing was done.`
   and exits `1` (`src/phone-finish.ts:106-109`, `:270`). Exact fix: print the
   full command with `RPC_URL` and the chosen `DRY_RUN=1` or `LIVE=1` mode, or
   state that `RPC_URL` is required.

7. **The RUNBOOK says "Nothing has run on chain 1 yet." that is wrong.**
   `docs/RUNBOOK.md:75` says this under Ethereum mainnet. The contract is
   deployed at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` with `7678` bytes of
   code on chain `1` at block `26664429` (source
   `https://ethereum-rpc.publicnode.com` `eth_getCode`, read 2026-12-19
   04:32:37 PST), the operator nonce is `2`, and read-only status and dry-run
   commands have run on chain 1. Exact fix: say "The keeper has not sent a
   liquidation transaction on chain 1 yet."

8. **The RUNBOOK phone file count is wrong.** `docs/RUNBOOK.md:185` says "Three
   files in `deploy/termux/` keep the phone keeper running without a terminal"
   and then lists four rows (`install-autostart.sh`, `install-boot.sh`,
   `keeper-supervisor.sh`, `finish-mainnet.sh`, lines 189–192). Exact fix: say
   "Four files" or separate the three always-on files from the finisher.

9. **The RUNBOOK misdescribes the supervisor restart mode.**
   `docs/RUNBOOK.md:191` says `keeper-supervisor.sh` "runs `keeper start` when
   the keeper pid is dead." In the code, `deploy/termux/keeper-supervisor.sh:53-56`
   reads `state/keeper-mode`, and runs `keeper live` when that file says `live`;
   it only runs `keeper start` otherwise. Exact fix: "runs `keeper live` when
   `state/keeper-mode` is `live`, otherwise `keeper start`."

10. **The RUNBOOK's rehearsal command omits the required signer and Foundry
    prerequisites in its own section.** The command at
    `docs/RUNBOOK.md:245` failed at 2026-12-19 04:35:00 PST with
    `READINESS_REFUSED` and `FAIL 35/40` because the loaded signer is the old
    operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` (source: command
    output; the address is public, no key printed). The script found
    `~/.foundry/bin/anvil` and started a local fork, so the failure was
    readiness, not anvil. Exact fix: in the RUNBOOK section, state that the
    command runs on the phone after Step 1 with the operator key loaded and
    readiness `PASS 40/40`, and that `anvil` from Foundry must be installed.
    `docs/verification/first-send-rehearsal.md` already lists these
    preconditions.

## Target and operator balance check

| Value | Claimed in phone docs | Live or code value | Source and California read time | Verdict |
| --- | --- | --- | --- | --- |
| Finish target | `5000000000000000` wei = `0.005` ETH (`docs/PHONE-COMPLETE-STEPS.md:10-14`, `README.md:153-154`) | `FINISH_TARGET_WEI = 5_000_000_000_000_000n`; `FINISH_MAX_SEND_WEI` equals it; `MIN_SIGNER_ETH_DEFAULT = '0.005'`; `signerFloorWei(undefined)` and `config.minSignerEthWei` use that default | `src/finish-plan.mjs:20-23`, `src/phone-command.ts:135-139`, `src/config.ts:723`; read 2026-12-19 04:39:22 PST; also gate `operator balance` line read 2026-12-19 04:39:40 PST | **Matches.** No target drift. |
| Operator balance | `6881669985099840` wei = `0.00688166998509984` ETH | `6881669985099840` wei = `0.00688166998509984` ETH at `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `https://ethereum-rpc.publicnode.com` `eth_getBalance`, read 2026-12-19 04:32:37 PST at block `26664429`; confirmed by `status:mainnet` read 2026-12-19 04:35:07 PST at block `26664445` and gate line read 2026-12-19 04:39:40 PST | **Matches the docs exactly.** Above target by `1881669985099840` wei (`0.00188166998509984` ETH); shortfall to target is `0` wei. |
| Owner balance | `182879385719561` wei = `0.000182879385719561` ETH (`docs/PHONE-COMPLETE-STEPS.md:52`, `:137`) | `182879385719561` wei = `0.000182879385719561` ETH at `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `https://ethereum-rpc.publicnode.com` `eth_getBalance`, read 2026-12-19 04:32:37 PST at block `26664429`; confirmed 04:35:07 PST | **Matches.** |
| Contract and roles | `7678` bytes; owner `0xbdf5…407a`; operator `0x7e0E…350f` | `7678` bytes of code; `owner()` `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; `operator()` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; nonce `2` | `https://ethereum-rpc.publicnode.com` `eth_getCode` and `eth_call`, read 2026-12-19 04:32:37 PST at block `26664429` | **Matches.** |
| Owner funding required today | `0` wei send, `0` wei gas (`docs/PHONE-COMPLETE-STEPS.md:41-44`, `:54`) | `0` wei send and `0` wei gas because operator balance is at or above the target | Finish dry run observed 2026-12-19 04:39:21–04:39:22 PST; `planFunding` in `src/finish-plan.mjs:61` | **Matches.** No funding transaction is needed. |

The calculations above use the exact wei values from the named RPC read at
2026-12-19 04:32:37 PST: `6881669985099840 - 5000000000000000 = 1881669985099840`
wei; `6881669985099840 / 10^18 = 0.00688166998509984` ETH;
`5000000000000000 / 10^18 = 0.005` ETH; `182879385719561 / 10^18 = 0.000182879385719561`
ETH.

## Limits and what was not run

`keeper live` was not run, as instructed. `finish-mainnet.sh` was run only in
`DRY_RUN=1` mode; the `LIVE=1` path was inspected in code only. No transaction
was signed or sent on mainnet, and the rehearsal refusal happened before any
liquidation simulation on the local fork. The old-operator signer already loaded
in this audit environment was never printed, read into this document, or used
to sign. The gate's `full verify` failure is from the pre-existing untracked
directories in this shared workspace, not from the tracked changes at
`c259b64`.

## Related target drift outside the two phone docs

`OPEN-WORK.json` item `ready-chenzo-r-main-1-fund-the-operator-to-cover` still
mentions a `0.118` ETH send against a `0.125` ETH target (source:
`OPEN-WORK.json`, read 2026-12-19 04:31:45 PST), while the current tracked code,
`docs/PHONE-COMPLETE-STEPS.md`, `docs/RUNBOOK.md` and `docs/READINESS.md` use the
`0.005` ETH (`5000000000000000` wei) target. Exact fix: update that work item to
the `0.005` ETH target or mark it closed because the operator already holds
`6881669985099840` wei, above the target as of 2026-12-19 04:32:37 PST.

## Fix record (2026-12-19)

All findings were fixed in the build task m160. The code and doc edits were read
between 2026-12-19 05:47 and 06:05 PST (13:47 and 14:05 UTC). No key was read or
printed, no transaction was sent and no money moved.

- Finding 1 — FIXED: the tracked phone guide is `docs/PHONE-COMPLETE-STEPS.md`;
  `docs/PHONE-COMPLETE-STEPS.md`, `docs/phone-finish.html`, `docs/TERMUX.md`,
  `docs/MAINNET-DEPLOY.md` and `docs/RUNBOOK.md` now point at it, so no scratch
  copy is needed. Proof: `tests/phone-steps-fixes.test.ts` test `phone docs point
  at the tracked docs/PHONE-COMPLETE-STEPS.md so no file is missing` failed in the
  scratch copy when the link in `docs/MAINNET-DEPLOY.md` was changed and passed
  after restore (2026-12-19 05:59–06:00 PST).
- Finding 2 — FIXED: every phone doc now shows
  `cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh` before any
  `keeper` command. Proof: test `every phone doc runs bash deploy/termux/install.sh
  before any keeper command` failed in the scratch copy when the command was
  renamed in `docs/PHONE-COMPLETE-STEPS.md` and passed after restore
  (2026-12-19 05:59–06:00 PST).
- Finding 3 — FIXED: the `gate:100` banner and docs in
  `docs/PHONE-COMPLETE-STEPS.md` and `docs/RUNBOOK.md` now say the gate sends
  nothing on chain, runs the full verify suite (which writes build and test
  artifacts) and runs `scripts/preflight.ts` (which may read a loaded signer in
  memory); the false "reads no key and writes no file" claim is removed.
- Finding 4 — FIXED: `scripts/gate-100.mjs` now prints the exit code and the
  first error line from the verify output on the `full verify` line, using
  `verifyFailureReason` in `src/gate-100-core.mjs`. Proof: test `extracts the
  first real error line from failed verify output and never returns empty` and
  test `prints the first error line and an honest banner when npm run verify
  fails` failed in the scratch copy and passed after restore (2026-12-19
  05:59–06:00 PST).
- Finding 5 — FIXED: `docs/PHONE-COMPLETE-STEPS.md` and `docs/RUNBOOK.md` now
  name the Foundry (`forge`) prerequisite before `gate:100`.
- Finding 6 — FIXED: `docs/RUNBOOK.md` now gives the full `finish:mainnet`
  commands with `RPC_URL`
  (`RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=1 npm run finish:mainnet`
  and `LIVE=1`) and says `RPC_URL` is required.
- Finding 7 — FIXED: `docs/RUNBOOK.md` now says `The keeper has not sent a
  liquidation transaction on chain 1 yet.` and that the contract is deployed.
- Finding 8 — FIXED: `docs/RUNBOOK.md` now says `Four files in deploy/termux/`.
- Finding 9 — FIXED: the supervisor row in `docs/RUNBOOK.md` now says it runs
  `keeper live` when `state/keeper-mode` is `live`, otherwise `keeper start`.
- Finding 10 — FIXED: the rehearsal section in `docs/RUNBOOK.md` now says it
  runs on the phone after Step 1 with the operator key loaded and readiness
  `PASS 40/40`, and that Foundry `anvil` must be installed.
- Target drift — FIXED: the `OPEN-WORK.json` item
  `ready-chenzo-r-main-1-fund-the-operator-to-cover` now names the `0.005` ETH
  (`5000000000000000` wei) target and states the operator already holds
  `6881669985099840` wei, so no funding send is needed.

Scratch proof record: `node /tmp/phone-steps-red.mjs` ran seven break, red,
restore and green proofs in `/tmp/phone-steps-redproof` at 2026-12-19
05:59–06:00 PST (13:59–14:00 UTC); every restored file sha256 matched, the
scratch tree was removed, and the combined focused test files passed 17 tests,
0 fail, exit 0 (source `/tmp/phone-steps-green.log`, read time
2026-12-19 06:00:04 PST / 14:00:04 UTC).
