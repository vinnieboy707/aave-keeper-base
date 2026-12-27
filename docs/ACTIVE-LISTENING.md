# Active listening and always-on gate

One check, run in CI and in `npm run verify`, fails when any part of the
listening path is down or silent. It covers every chain's block and log watcher,
the webhook receiver, the queue poller and the health watch.

- Each part carries a proven heartbeat with a max age of 30000 ms.
- A stale or missing heartbeat fails loudly with the part name and the last
  seen PT time. It never passes quietly.
- Strict settings keep it listening all the time: auto-restart supervisors,
  5 retries with 250 ms backoff. Removing any of them fails the check.

Source: `src/active-listening.ts`. Check: `scripts/active-listening-check.mjs`.
Tests: `tests/active-listening.test.ts`.

## Always-on 24/7

The keeper must stay up without a terminal, resume after a restart, and stop
safely when the wallet cannot pay for one more attempt.

- systemd `keeper.service` uses `Restart=always`, `RestartSec=10`, no start-rate
  limit, the compiled keeper entry point and one root-owned environment file.
- Termux autostart installs boot start and the supervisor under PM2; the
  supervisor restarts a down keeper and stops with a loud death-loop report and
  alert after `KEEPER_SUPERVISOR_MAX_RESTARTS`.
- `scripts/continuous-runner.ts` holds one lock at `state/runner/runner.lock`
  and refuses a second live runner. It saves health, counters, backoffs and
  cooldowns in `state/runner/state.json` and restores them on restart.
- The runner defaults to `DRY_RUN`. Submit needs `DRY_RUN=false`, two fresh
  quotes from different blocks within 4000 ms and 100 bps, both fresh nets above
  the profit bar, an exact dry run, an allowed route/lender with ingested docs
  and a passed fork dry run, Chenzo's yes, and a real sender. Receipt repayment
  and owner credit must verify.
- The ten fire guardrails (wallet floor, gas caps, loss streak, size discipline,
  price freshness, allowlist, Chenzo money gate, kill switch, alive/hurting/dead
  and loud failure records) are in [FIRE-GUARDRAILS.md](FIRE-GUARDRAILS.md).
- A dead wallet reports to Chenzo once and exits 3. A restart with the same dead
  wallet keeps the last report; a real top-up makes it alive again.
- Every negative result follows `docs/REVERT-TAXONOMY.md`; UNKNOWN flash fees
  stay refused. The 18-lender evidence is in `docs/FLASH-LENDER-CHARTS.md`.

Removing a lock, state restore, dry-run guard, dead stop, supervisor restart or
boot file fails `npm run check:active-listening`.

## Current external findings

- GitHub Actions cannot start jobs while the account billing lock is open; the
  run fails with zero steps. The local `npm run verify` is the evidence until
  the owner clears the lock or runs a self-hosted runner. See
  [CI.md](CI.md).
- `forge` is not installed in the cloud workspace, so the Foundry fork dry run
  has not run. It needs `forge` and `FORK_RPC_URL`; it needs no owner funds.
- Alert topics are private host settings. The repository bakes no topic or
  token; each host sets `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` and, when used,
  `ALERT_NTFY_TOKEN`.
