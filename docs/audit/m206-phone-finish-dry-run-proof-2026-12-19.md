# m206 phone finish dry run proof

Proof record for task m206. All times are California time (America/Los_Angeles,
PST on 19 December 2026). This proof ran off-chain with no real key, sent no
transaction and wrote no database row.

## Base and sources

- Base main tip: `de3e9b01d9743e78964f342fa3c2aa4661885afe`.
- Source hashes at the green proof run (sha256):
  - `deploy/termux/finish-mainnet.sh`: `fb6de7b99f02e370c7e43c4a546ed091fca83667844556520530bf2fe6f9edac`
  - `scripts/finish-mainnet.ts`: `4d9d00d8647c52a2cd23544e56cb9bf6951c1eeaa3e8209f052609625175fb51`
  - `src/phone-finish.ts`: `a63e3006a2fd0802847e65544b526120553aee922535b649aefa074839197d24`
  - `scripts/keeper-alive.ts`: `faea7e5ca64e7e3bb9abc37c4da28e138b66d8cc746a92239744a4051b462121`
  - `scripts/keeper-command.ts`: `34866a364a2386d81516331522edef901d8b65a2665a2f06f99120608bb6d93e`

## Real keyless dry run on mainnet (stops at readiness)

Command run from the repository root with no key, password or token set and a
clean phone-like `HOME`, at 2026-12-19 16:47:35 to 16:47:39 PST. Source:
`/tmp/m206-real-dry-phonehome.log`. RPC source:
`https://ethereum-rpc.publicnode.com` (chain 1). Exit code: `1`. No keeper was
started and no file was written.

The run printed the mode line, chain and contract checks, the zero-send funding
plan, the four step plan lines, all 40 readiness rows, `READINESS: FAIL 35/40
(policy a9214d25a13e)`, and the refusal line:

```text
finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) (failed: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). The keeper was not started.
```

## Green off-chain dry end-to-end proof

The fixture used a temporary checkout with the real
`deploy/termux/finish-mainnet.sh`, the real `scripts/finish-mainnet.ts`, the
real `src/phone-finish.ts`, the real `scripts/keeper-command.ts` start and
stop, the real `scripts/keeper-alive.ts`, and the real `src/lock.ts` and
`src/heartbeat.ts` through a dry keeper stub. A local fake JSON-RPC server
answered chain reads and recorded any transaction send. The preflight stub
printed 40 `PASS` rows (built from the real keyless run with the five signer
rows corrected for the test operator) and the exact line `READINESS: PASS
40/40 (policy a9214d25a13e)`. No key was set. Source logs:
`/tmp/m206-dry-green.log` and `/tmp/m206-proof-meta.json`.

Run at 2026-12-19 16:51:39 to 16:51:46 PST. Exit code: `0`. Steps in order:

1. Strict readiness gate:

   ```text
   READINESS: PASS 40/40 (policy a9214d25a13e)
   finish: readiness gate — OK: READINESS: PASS 40/40 (policy a9214d25a13e)
   ```

2. Keeper start plan:

   ```text
   finish: keeper start plan — start the keeper in DRY RUN (DRY_RUN=true) with the baked mainnet env; no live mode and no signing.
   ```

3. Dry keeper start (real `keeper-command.ts start`):

   ```text
   keeper started in DRY RUN (DRY_RUN=true) (pid 27874).
   finish: keeper start — OK: DRY RUN (DRY_RUN=true), pid 27874.
   ```

4. Keeper liveness check (`npm run keeper:alive` run after the start; the finisher calls it with the script's quiet flag):

   ```text
   keeper process    : UP — pid 27874 — source state/keeper.lock read 2026-12-19 16:51:45 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 16:51:45 PST
   last heartbeat    : 2026-12-19 16:51:44 PST (at=1797727904745 ms) — source state/keeper-heartbeat.json read 2026-12-19 16:51:45 PST
   heartbeat age     : 697 ms (0.7 s) — source local clock 2026-12-19 16:51:45 PST minus heartbeat at 1797727904745; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
   heartbeat detail  : pid 27874, pass 0, mode DRY RUN — source state/keeper-heartbeat.json read 2026-12-19 16:51:45 PST
   result            : ALIVE — keeper process pid 27874 is up and the heartbeat is fresh (age 697 ms at or below threshold 120000 ms)
   finish: keeper liveness — ALIVE: pid 27874, heartbeat age 697 ms, mode DRY RUN.
   ```

5. Dry keeper stop (real `keeper-command.ts stop`):

   ```text
   sent SIGTERM to keeper pid 27874; waiting for the pass to finish and the lock to release (up to 2 minutes)...
   keeper stopped (pid 27874).
   finish: dry keeper stop — OK: dry keeper stopped and lock released.
   ```

6. Finish report:

   ```text
   finish: report — DRY RUN complete: readiness READINESS: PASS 40/40 (policy a9214d25a13e), keeper started in DRY RUN (pid 27874), liveness ALIVE (heartbeat age 697 ms), dry keeper stopped; no key was read, no secret file was written, no transaction was sent.
   ```

Side checks from the same run: fake RPC recorded `0` sends; the phone-like
home had no `secrets.env`; `state/keeper.lock` and the heartbeat file were
absent after the stop; no prompt was shown.

## Red then green proof of the dry readiness refusal

Focused test:
`tests/finish-mainnet.test.ts` test `stops the dry run at the strict readiness
gate on a FAIL row before starting the keeper or running liveness`.

- Red: at 2026-12-19 16:52:01 to 16:52:02 PST, changing the dry-mode guard
  `if (readinessFailure !== undefined)` in `src/phone-finish.ts` to
  `if (false)` made the focused test exit `1` with 1 test, 0 pass, 1 fail.
  The failure was `AssertionError [ERR_ASSERTION]: FAIL 35/40 must exit 1`
  (`0 !== 1`): the run went past the refusal instead of stopping. Broken
  sha256: `3ba7b09004a035d22e3fe24011145616c5417e7005558b6708bad6d20dc7049c`.
  Source: `/tmp/m206-red.log`.
- Restore: copied back the exact before file; sha256
  `a63e3006a2fd0802847e65544b526120553aee922535b649aefa074839197d24`
  matched.
- Green: at 2026-12-19 16:52:02 to 16:52:03 PST the same focused test exited
  `0` with 1 test, 1 pass, 0 fail. Source: `/tmp/m206-green.log`.

## Other failure paths pinned by tests

`tests/finish-mainnet.test.ts` also proves that dry mode refuses FAIL 35/40 and
a FAIL row beside a PASS row before starting the keeper, stops loudly without
liveness or a report when the dry keeper start fails, stops the dry keeper and
prints no report when `keeper:alive` fails, and stops loudly when live
`keeper:alive` fails after the live keeper starts.

## One-line command and docs

`docs/PHONE-COMPLETE-STEPS.md` names main tip
`de3e9b01d9743e78964f342fa3c2aa4661885afe` beside the single live paste line.
The line is one line with no backslash and no line break, and ends with
`&& npm run keeper:alive`:

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

`docs/phone-finish.html` and `docs/STATUS.md` were updated to match. No secret
was read or printed, no transaction was sent and no database row was written.
