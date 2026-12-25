# Self-repair — five rules, and what they will not do

The keeper watches the chain. This piece watches the keeper: it measures its own
health, decides whether a named failure needs a named action, and — only when
told to — performs it. The rules live in `src/self-repair.ts`; the command is
`npm run repair`, which is a dry run unless `--execute` is given.

It is read-only toward the chain. It holds no key, it cannot sign, it cannot
broadcast and it cannot change a contract value. Money stays out of it: no rule
touches a trade, a cap, a recipient or a calldata field.

## The five rules

| Rule | Trigger (measured) | Action | Off switch | Test: fires | Test: refuses |
| --- | --- | --- | --- | --- | --- |
| `restart_keeper` | the heartbeat is older than `REPAIR_RESTART_AFTER_MS` **and** the recorded pid is gone | `keeper live` when `state/keeper-mode` says `live`, otherwise `keeper start` | `REPAIR_OFF=restart_keeper` | `restart fires on a stale heartbeat and a dead pid`, `restart names a PM2 app on a phone`, `repair restarts a keeper in the mode saved in state/keeper-mode` | `restart refuses a live pid with a stale heartbeat`, `restart refuses while a money event is inside the quiet window`, `restart refuses without a supervisor unit` |
| `switch_rpc` | the current host failed `REPAIR_RPC_FAILURES` probes in a row | record the next host first in `state/rpc-preference.json`; the next probe uses it | `REPAIR_OFF=switch_rpc` | `switch fires after the measured failure streak` | `switch refuses below the failure threshold`, `switch refuses a next host that is measured down` |
| `pause_swaps` | `REPAIR_SWAP_FAILURES` route failures inside `REPAIR_SWAP_WINDOW_MS`, newest still in the window | write `state/swap-pause.json`; the keeper stops selecting routes while it exists | `REPAIR_OFF=pause_swaps` | `pause fires on a route failure streak inside the window` | `pause refuses when swaps are already paused`, `pause refuses evidence older than the window` |
| `resend_alert` | a configured channel failed `REPAIR_ALERT_FAILURES` health checks, past the backoff | send one alert on that channel again | `REPAIR_OFF=resend_alert` | `resend fires on a dead validated channel` | `resend refuses a healthy channel`, `resend refuses a channel no check can validate`, `resend refuses inside the resend backoff` |
| `prune_logs` | a plain log file is larger than `REPAIR_LOG_CAP_BYTES` | keep the newest `REPAIR_LOG_KEEP_BYTES` from a line boundary | `REPAIR_OFF=prune_logs` | `prune fires on a plain log over the cap` | `prune refuses the hash-chained audit file`, `prune refuses a log inside the cap and a keep size above it` |

The alert channel is ntfy: `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC`. A channel is
healthy only when one published test message answered 200, so `channel_unvalidated`
now has a real pass path for ntfy and only a generic webhook is still refused as
unprovable. That check publishes one message per pass; run the command on a timer
of minutes, not seconds.

The master switch is `REPAIR_ENABLED=false`, which refuses all five with
`repair_off`. `--off <rule>[,<rule>]` switches a rule off for one run. A misspelled
name is a configuration problem and the command exits non-zero: an off switch that
silently does nothing is worse than none.

## What each rule refuses, and why

A refusal is a decision too. Every one has a named code and the numbers behind it.

| Code | Rule | The reason |
| --- | --- | --- |
| `no_measurement` | restart, switch, pause | the evidence is absent, so acting would be a guess |
| `heartbeat_fresh` | restart | nothing is wrong |
| `keeper_alive` | restart | a slow or hung keeper needs a person: a second process on one key is two nonce streams and two daily budgets |
| `money_in_flight` | restart, switch, pause | a money event is inside `REPAIR_RESTART_QUIET_MS`; one send must not be split across two processes or two transports |
| `no_supervisor` | restart | neither `KEEPER_UNIT` nor `PM2_APP_NAME` is set, so this host cannot start the keeper again. Setting both is a configuration problem and the run exits non-zero |
| `restart_cooldown`, `switch_cooldown`, `pause_cooldown`, `prune_cooldown`, `resend_backoff` | all | the same action fired recently; a repair loop is not a spin loop |
| `failures_below_threshold` | switch, pause, resend | one blip is not evidence |
| `next_host_down` | switch | the next host is measured down, so switching to it would be a guess |
| `no_next_host` | switch | the current host is the last one |
| `already_paused` | pause | the flag is already set |
| `evidence_stale` | pause | the newest failure is older than the window |
| `channel_ok`, `channel_unconfigured`, `channel_unvalidated` | resend | healthy; no credential; or a channel a check cannot validate without sending (a generic webhook only) |
| `audit_chain_protected` | prune | the file is the hash-chained audit log: truncating it breaks every gate that verifies the chain |
| `log_within_cap`, `cap_below_keep`, `no_log` | prune | nothing to do, or a cap that cannot be reached |
| `rule_off` | all five | `REPAIR_ENABLED=false`, or the rule is named in `REPAIR_OFF` / `--off` |
| `no_channel` | resend | no alert channel is configured, so there is nothing to resend to |
| `death_loop` | restart, switch | `src/death-loop.ts` detected N restarts inside the window, or the same failure signature repeating with no state change; the loop stops and is reported instead of retried |
| `fallback_bounce` | switch | the RPC host fallback bounced back to a host that already failed; the pool is held and the bounce is reported |

## Running it

```bash
npm run repair                      # measure, decide, print. Nothing is performed.
npm run repair -- --execute         # perform what fired
npm run repair -- --off restart_keeper,prune_logs
```

The dry run prints `WOULD <rule> <code>` and the evidence line under it. The
executing run prints `DID` or `FAILED`, and writes one audit line and one
`self_repair` row to the shared log per action, so an action that happened is not
only in a terminal. One summary alert goes out when anything fired.

## Where the measurements come from

| Measurement | Source |
| --- | --- |
| heartbeat age and pid | `state/keeper-heartbeat.json`, written by the keeper every 5 s (`src/heartbeat.ts`) |
| whether the pid is alive | signal 0 on the recorded pid (`src/lock.ts`) |
| the last money event | the audit chain's tail: `sent`, `payout`, `confirmed`, `armed`, `prepared` |
| route failures | the audit chain's tail: `failure` events with outcome `fault` inside the window |
| RPC failures | one read-only `eth_blockNumber` probe per pass, counted in `state/repair-rpc.json` |
| alert channel health | `validateAlerts`: ntfy by publishing one test message and requiring 200, Telegram `getMe`, Discord's read-only metadata request |
| log sizes | `logs/*.jsonl` and `logs/*.log`, with the audit file and every sealed copy marked as a chain |

## State files

All of these are runtime output under `state/` and are never committed.

| File | Written by | Read by |
| --- | --- | --- |
| `state/keeper-heartbeat.json` | the keeper, every pass (at most once per 5 s) | `npm run repair` |
| `state/repair-state.json` | `npm run repair` | the next `npm run repair` (cooldowns and failure counters) |
| `state/rpc-preference.json` | `npm run repair -- --execute` on a switch | the next probe, as `RpcPool`'s first host |
| `state/swap-pause.json` | `npm run repair -- --execute` on a pause | the keeper's swap gate (`src/swap-pause.ts`), and `npm run repair` so it does not pause twice |

## The swap pause in the keeper

The pause file is read by `src/swap-pause.ts`, and the keeper consults it at the
top of the only function that selects a route and sends (`actOn`), and before it
signs an armed payload (`armNext`). Four laws hold there:

| Law | Test |
| --- | --- |
| With the file present, no route is selected and no loan is taken | `the pause file stops route selection and takes no loan` |
| With no file, the keeper runs as before | `no pause file means the keeper runs` |
| A damaged file refuses closed: it stays paused | `a malformed pause file refuses closed` |
| Nothing in the module can write, remove or unpause the brake | `nothing in the module can write, remove or unpause the brake` |

To end a pause, a person reads the reason in the file and removes it. The keeper
never removes it, and no rule here can.

## Death loops and loud reports

Every auto-healing path checks for a death loop before it acts again. The shared
detector in `src/death-loop.ts` (`detectActionLoop`) flags a restart storm (more
than `restartMaxInWindow` actions inside `restartWindowMs`), the same action key
repeating the same failure signature with no state change, and a fallback that
bounces between two hosts (`switchMaxBounces` inside `switchWindowMs`).
`scripts/repair.ts` persists the action history in `state/repair-history.json`
and passes it to self-repair, so a loop across runs is caught. `RpcHostRouter`
and `WsHostPool` in `src/chain.ts` hold their own history and stop with
`RpcDeathLoopError` or `loopStopped`; the phone supervisor
(`deploy/termux/keeper-supervisor.sh`) keeps a restart-history file, stops with
exit 2 and writes a `DEATH LOOP` report when the storm threshold is crossed.

When a fault is past auto-healing, `src/past-auto-heal.ts` emits a loud named
report to Chenzo: one redacted line in `state/auto-heal-reports.jsonl`, one
priority-5 error alert on the configured ntfy channel, and — when the fault is a
lender, venue or chain fault — a ready-to-send draft under `reports/lenders/`
marked `DRAFT — NOT SENT`. The code never sends to a lender; Chenzo's yes is
required before any draft leaves the machine.

## Blocked, and stated plainly

1. **The restart needs a supervisor name.** `KEEPER_UNIT` for systemd, or
   `PM2_APP_NAME` for PM2 on the phone. Naming both is a configuration problem and
   the run exits non-zero. With neither, `restart_keeper` refuses with
   `no_supervisor`. Nothing here starts a process by itself, and nothing here can
   invent a name.
2. **A generic webhook is still unprovable.** Only ntfy (a 200 on one published
   test message), Telegram (`getMe`) and Discord (a read-only metadata request)
   can be checked without sending a message to a person.
3. **The on-chain pause is the owner's.** `setPaused` needs the cold owner key.
   No rule here can call it, and none should: a hot host that can pause the
   contract is a hot host that can be made to pause it.
4. **The alert pair lives in the secret store.** `ALERT_NTFY_URL` and
   `ALERT_NTFY_TOPIC` are set as environment variables, never in a tracked file.
   A half-set pair is refused at startup, like Telegram's.

## What it cannot do

- It cannot prove the keeper is trading well, only that it is alive, funded by the
  same measurements the keeper writes, and reachable on one host.
- It cannot see an in-flight send that the keeper has not yet audited: the quiet
  window starts at the audit line, not at the broadcast.
- It reports one process. Two keepers on one key are refused by `state/keeper.lock`
  before this tool ever runs.
