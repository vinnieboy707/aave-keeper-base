# AGENTS.md — the root curriculum

<!-- handoff-protocol:start (kit 1.2.1) — keep this block first in AGENTS.md; every agent reads it before anything else -->
## 0. Shared handoff — every agent, every session (Claude sessions, Freebuff, Chenzo)

This repository is worked by more than one agent. These rules stop two agents doing the same task twice. The git
hooks enforce them; `--no-verify` is forbidden and is caught again at push and at release.

**Start of session (once per clone):**
`node .agents/handoff.mjs start --agent <claude|freebuff|chenzo> --device <name>`
installs the hooks and prints the board: which items are claimed, which are free, the last handoff entries, and any
commit made without the hooks. Device is a plain name for the machine (`vdizzle`, `H8S8`, `EJCZ`, `oracle-vm`,
`claude-cloud`, `freebuff-cloud`); on a Chronos device use its pairing code from `chronos device`. Never an IP or a place.

**Before work:** take one item and only one.
`node .agents/handoff.mjs claim <item> --agent <you>` — refused if another agent holds it. Commit and push the claim at
once so the others see it. No item for the work? `node .agents/handoff.mjs add "<title>" --next "<next>" --agent <you>`.
If you also work from another queue (Freebuff's `queue_rows`, a Claude channel task), the claim here is the one that
counts for this repository.

**Every commit:** one handoff entry, written before `git commit`:
`node .agents/handoff.mjs note --agent <you> --item <id|none> --did "<what changed>" --next "<exact next action>" [--docs "<docs updated>"] [--verify "<command → result>"] [--done "<proof>"]`
The hook refuses a commit with no entry, an entry for an item someone else holds, or code under item `none` that is
not a chore. It adds `Agent:`, `Device:`, `Work-Item:` and `Handoff:` trailers to the commit message.

**End of session:** `node .agents/handoff.mjs wrapup --agent <you>` must print `ALL CHECKS PASS`: committed, pushed
(read from the remote), an entry for every claim, docs and CHANGELOG updated for code and feat/fix commits, the strict
audit clean on changed files (no syntax error, conflict marker or silent catch), tests green. If it fails, the
session is not finished: fix it, or write the gap as the `next` of your entry and say so.

**Who pushes where:** Freebuff is the agent that is around the most, so it pushes its work straight to `main` (the
push check refuses files that do not parse or hold conflict markers). Claude sessions work on `claude/<item>` branches
and open pull requests. Both write the same handoff note on every commit.

**Version releases:** follow `RELEASING.md`. Claude makes the final pass first:
`node .agents/handoff.mjs final-pass <version> --agent claude` proves every tool can break, every test can fail and
every file does what it says. `release-check <version>` refuses a version without that passing record, and a version
replaces the current one only if it passes every gate the last release passed. Freebuff can see where a version stands
with `final-pass <version> --agent freebuff --dry`.

**The `final` branch** is shared work: its gaps are ledger items named `final-…`, claimed like any other item.

The full process is in `CONTRIBUTING.md`; the format is in `handoff/README.md`; the target is the `final` branch
(`FINAL.md` there).
<!-- handoff-protocol:end -->

Every change to this repository, by a person or an agent, follows this file. It
is the contract between the code, the gates that judge it, and whoever is
holding the keyboard at the time.

## Chenzo safety rules

This repo holds a money path and keeper code. The long form of each rule is in
`docs/skills/`. Read the set, not the summary.

- **R1 money-safe-coding** applies to every change here. No sign, no send and no
  key read without the bank-level checks and a proven refusal.
- **R3 keeper-health-and-repair** applies because this repo is the keeper. A
  failed read is a failed read, never zero activity.
- **R2 honeycomb-ops** applies because the keeper mirrors the ledger. Only a
  fill counts, and the tables are named, not guessed.
- **R4 measured-edge** applies to a route, a probe size or a fee line.
- **R7 profit-and-positions** applies to a profit, a PnL total or a break-even.
- **The profit floor above zero is removed (m321, Chenzo, 2026-12-23).**
  Chenzo: "he does not want a profit floor, and he wants the bonus as high as
  possible". Reason: the extra dollar floor above zero refused trades that
  already cleared every cost, and his rule is that an attempt with net zero or
  below is a failed attempt. `minProfitOverGasUsd` in `policy.json` must be `0`
  (env override `MIN_PROFIT_OVER_GAS_USD` only `0` or unset; a positive value is
  refused at policy load and by `minProfitUnits`). `src/profit-floor.ts` is the
  one formula used by policy, sizing, fee bid, tip share, bundle, payout and
  replay: net after gas and swap cost must be above zero; zero or below is
  refused with rule `minProfitOverGasUsd`. Every cap, gas check, allowance check
  and safety gate stays. This supersedes the earlier m122 instruction (m122, Chenzo, 2026-12-17 22:29 PT): "Sety floor as low as possible just to cover gas and make 1 cent". That earlier rule was an Operator
  assumption dated 2026-12-17 22:29 PT; no source URL or stored message exists. The contract floor target is `setMinProfitBps(1)` (1 bps),
  the lowest non-zero value; 0 disables the on-chain positive-profit check. The
  owner-only script is `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm`; it
  refuses any sender that is not the cold owner, requires chain 1, checks the
  contract checksum and prints the plan first. No owner send has been made.
- **Owner-call spend ceiling (m244b, Chenzo, 2026-12-21).** `OWNER_GAS_CEILING_USD`,
  default `1.00` USD (DERIVED), is the one named spend ceiling for each owner
  call; a call whose estimated gas cost in USD is above it is refused, and a
  missing ETH price is refused too. **Chenzo can change this value** in the env.

| If you are about to | Read this first |
| --- | --- |
| sign, send, set an allowance, deploy or call the contract | `src/AGENTS.md`, `contracts/AGENTS.md` |
| read keeper health, gas, nonce or an alert, or repair the keeper | `src/AGENTS.md`, `scripts/AGENTS.md` |
| write the ledger mirror or a Supabase row | `src/AGENTS.md` |
| change a route, a probe size or a fee line | `src/AGENTS.md` |
| book a profit, a PnL total or a break-even | `scripts/AGENTS.md` |

### Four facts never to get wrong

| Fact | Value |
| --- | --- |
| Chain | The active mainnet path is Ethereum mainnet, chain id **1**. `CHAIN_ID` accepts 1 or 8453 (Base, the default); any other id refuses. |
| Contract | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` on chain 1, from the chain entry in `src/chains.ts`. The older Base v4 contract `0xb157626af1AFC4438222895540Fad665D97C807d` is the record in `data/executor-deployment.json` and is superseded for the mainnet path. |
| RPC | Mainnet phone path: `https://eth.drpc.org` first, then `https://rpc.flashbots.net`; the head socket is `wss://eth.drpc.org`. Chain 1 defaults in `src/chains.ts` list dRPC first, then Flashbots, Tenderly, publicnode and Blocktailor — all serve `eth_getLogs`; with no explicit `WS_RPC_URL`, the first entry derives the head socket. The Base default in `src/config.ts` lists dRPC, Tenderly, publicnode, Tatum, Daybreak and Blockmachine. The Arbitrum entry lists arb1.arbitrum.io, then arbitrum-one-rpc.publicnode.com, then arbitrum-rpc.publicnode.com. |
| Secrets | The user `secrets.env` outside this tree, or the project `.env`. Never committed, never printed. |

The live mainnet contract is `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, deployed
2026-12-13 at block 26,624,213 from the source in this tree at commit `d50f872`
(the 2026-12-21 source is not deployed), owned by the cold
owner (`0xbdf5…407a`), with operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
7,678 bytes, unpaused and `minProfitBps` 10. The owner floor target from m122 is
1 bps via `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm`; it waits on the
cold owner key and has not been sent. `src/chains.ts`, `docs/MAINNET-DEPLOY.md`
and `docs/READINESS.md` name it; `data/executor-deployment.json`, `spec/keeper.spec.json`
and `README.md` still record the Base v4 contract. Before a send, read `eth_getCode`
and `operator()` at the configured address, and refuse on a mismatch.

The short version: **`npm run verify` exits 0, or the change does not land.** Not
"mostly passes", not "the failure is unrelated", not "green after skipping one
check". One command, one exit code, no exceptions.

## Tiered agent boards

Agents hand work to each other on one board store, `data/agent-boards.json`, written only through `npm run agent:board` (`scripts/agent-board.mjs`). `npm run check:agent-boards` fails when a tier link is missing, when a tier has no overseer, or when a lower tier can skip an approval.

- **Tier 1 board (`tier-1`) — Tier 1 overseer (`tier-1-overseer`).** Watches acceptances and blocked items. Every agent reads open items at the start of a task (`open --tier 1`), posts `accepted` on start (`start`), and posts `needs_help` with the exact question when blocked (`needs-help`). An item that needs approval escalates to Tier 2 (`escalate`).
- **Tier 2 board (`tier-2`) — Tier 2 reviewer (`tier-2-reviewer`).** Holds every escalated item. The reviewer approves or refuses each item with a written reason before the next tier acts (`decide --outcome approved|refused --reason "<reason>"`). A lower tier must not skip Tier 2 approval.
- **Tier 3 board (`tier-3`) — main VP (`main-vp`).** Sees every board, every escalation and every refusal (`open --tier 3`). Only the main VP closes a Tier 2 refusal (`close-refusal`).

## Root standards

The root working policies and agreed definitions are copied here byte-for-byte:

- [docs/standards/POLICIES.md](docs/standards/POLICIES.md) — how the agent works for Chenzo.
- [docs/standards/DEFINITIONS.md](docs/standards/DEFINITIONS.md) — the agreed meanings.

`tests/standards-hash.test.ts` fails when either copy's SHA-256 differs from the hash recorded in the test.

## The gate

```bash
npm run verify
```

It runs, in order: types for `src`, `scripts` and `tests`; the contract build;
the unit suite; the contract suites; the balance-report, review and audit tests;
the red and empty checks; then config, criticality, strictness, controls, caps,
security, ledger, audit-chain, loop, timeline, layout, docs, constants, liquidation,
spec and workflow checks. A failure stops the chain with a non-zero exit. No number
of tests is written here: `npm test` prints it, and a number in prose drifts.

Rules for running it:

- Never pipe it through `head`/`tail` without `set -o pipefail`, or the pipeline
  will report the last command's status instead of the gate's.
- Never append `|| true`, `; exit 0`, or a skip flag.
- `npm test` makes its own artifact. The `pretest` hook
  (`scripts/ensure-contract-artifact.mjs`) builds `contracts/build` only when it
  is missing, so one command is true on a clean clone and a warm clone pays no
  compile. When the build cannot produce the file, the hook exits 1 with one line
  that names it and the command that makes it: a missing artifact is never
  reported as a test failure and never skipped.
- Read the **first** error, not the last line.
- A clean local run is the evidence; "it should pass" is not.

`npm run lint` is the fast subset (types, config, strictness, docs). `npm run
build` proves the keeper still emits to `dist/`. Neither replaces `verify`.

## Non-negotiables

| Rule | Why it exists |
| --- | --- |
| No `any`, `@ts-ignore`, `@ts-nocheck`, or a cast to silence a diagnostic | A silenced type error is a runtime bug with better PR |
| No weakening `strict` or the extra flags, no new `exclude`, no relaxed test config | The compiler is a gate, not a suggestion |
| No empty `catch`; record, rethrow, or write `// strict: <reason>` | Silence is how failures become incidents |
| No secret in a file, a command, a log or a reply | Keys live in the secret store, never the tree |
| Every terminal command names its machine | Write `Machine: PHONE (Termux)`, `Machine: LAPTOP (Ubuntu Terminal)` or `Machine: BOTH (same command on either)` beside the command. A Termux-only command (`pkg`, `termux-api`, `termux-wake-lock`) never appears without the PHONE tag. | A phone command fails on the laptop and hides which machine it is for |
| Every command pushed through the terminal pickup box names its device, and a secret is never sent through the box | A pickup command row names `laptop` or `phone-termux`, and no command row, note, output or refusal log holds a private key, token or service key. | Each machine runs only its own commands, and a key never lands in the command table |
| `DRY_RUN` stays the default; no signed transaction without explicit authorization | This is a money system |
| Money limits change in `policy.json` plus a test, never in prose | The policy digest is printed by every gate |
| Generated blocks are never hand-edited | `npm run criticality:sync`, `controls:sync`, `layout:sync` own them |
| Evidence before claim | "Fixed" means a command's exit code and output, not an intention |

## The resolve loop

When any gate, audit or integration reports a problem, do these eight steps in
order. Skipping step 3 is how a gate becomes decorative.

1. **Reproduce it exactly.** Same command, same working directory. Capture the
   command, the exit code and the first error line.
2. **Read the gate's own message.** Every gate names the file, line and rule it
   applied; that message is the specification.
3. **Fix the cause, not the gate.** Do not widen a threshold, add an exclusion,
   delete an assertion, add a suppression comment, or change a test to match a
   bug. If the gate itself is wrong, fix the gate and add a fixture that proves
   it fails on the bad input before it passes on the good one.
4. **Update the register, not the generated file.** If behaviour changed on
   purpose, change the ledger or generator (`criticality.json`, `controls.json`,
   `strictness.json`) and re-sync.
5. **Add the regression test that would have caught it.** It must fail before
   the fix. A bug fixed without a test is a bug scheduled to return.
6. **Rerun the narrowest check, then the whole gate.** Earlier passing runs do
   not cover later edits.
7. **Record it if it was live.** Security or money defects go in
   `docs/INCIDENTS.md`; if the rule can be mechanised, add the control.
8. **Commit what and why.** No secrets, no unrelated files, no "fixes".

The loop starts from a report. When the gate is green and the behaviour is still
wrong — a unit that only fails at stop, a measurement that goes quiet on a host,
a number that moved without an error — start from
[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) instead: define the symptom
as a measurement, capture evidence before disturbing it, locate the layer, treat
inside a blast radius, then close the failure gap and the detection gap. A gate
proves what it asserts, not what it does not.

## Integration registry

Every feature added recently has an owner, a gate and a document. A feature
without a row here is not integrated.

| Feature | Owner files | Gate that proves it | Document |
| --- | --- | --- | --- |
| TypeScript strictness (3 configs) | `tsconfig.json`, `tsconfig.scripts.json`, `tsconfig.tests.json` | `npm run typecheck` inside verify | [docs/STRICT.md](docs/STRICT.md) |
| JavaScript strict mode | ESM everywhere (`"type": "module"`); no directive needed | typecheck + tests | [docs/STRICT.md](docs/STRICT.md) |
| Measurement timing and location | `src/timing.ts`, `scripts/headstart.ts` | `tests/timing.test.ts`, `check:strict` | [docs/TIMING.md](docs/TIMING.md) |
| Device-only dashboard | `src/access.ts`, `src/dashboard.ts`, `scripts/serve.ts` | `tests/access.test.ts`, `tests/dashboard.test.ts` | [docs/SERVER.md](docs/SERVER.md) |
| Documentation lint | `scripts/docs-check.mjs`, `scripts/command-line-check.mjs` | `npm run check:commands` and `npm run check:docs` inside verify | this file |
| Advanced troubleshooting (five phases) | `docs/TROUBLESHOOTING.md` | `npm run check:docs`; the worked example is pinned by `tests/deploy-units.test.ts` | [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) |
| Layered secrets (env → user file → `.env` → defaults) | `src/secrets.ts`, `scripts/secrets.ts` | `tests/secrets.test.ts`, `npm run check:secrets` | [docs/KEYS.md](docs/KEYS.md) |
| RPC failover and endpoint fitness | `src/config.ts`, `src/chain.ts` | `check:config`, `npm run status` | [docs/KEYS.md](docs/KEYS.md) |
| RPC endpoint check: chain id plus a real log read on every default | `src/config.ts`, `src/chains.ts`, `scripts/rpc-check.ts` | `tests/rpc-endpoints.test.ts`, `npm run rpc:check` | [docs/KEYS.md](docs/KEYS.md) |
| Contract artifact for the unit suite | `scripts/ensure-contract-artifact.mjs` | `npm run pretest` inside `npm test`, `tests/contract-artifact.test.ts` | this file |
| Mainnet money-path rehearsal on a fork | `scripts/fork-mainnet.ts`, `scripts/test-fork.mjs` | `tests/fork-mainnet.test.ts`, `npm run fork:mainnet` | [docs/BUNDLE-SEND.md](docs/BUNDLE-SEND.md#the-fork-rehearsal) |
| One batched oracle price read, with a loud fallback | `src/oracle-batch.ts`, `src/market.ts` | `tests/oracle-batch.test.ts`, `tests/market.test.ts` | [docs/KEYS.md](docs/KEYS.md#rpc-calls-per-hour) |
| The tip shelf from one `eth_feeHistory` | `src/tip-shelf.ts`, `src/keeper.ts` | `tests/tip-shelf.test.ts` | [docs/KEYS.md](docs/KEYS.md#rpc-calls-per-hour) |
| Head-start measurement and checkpoint | `src/headstart.ts`, `scripts/headstart.ts` | `tests/headstart-state.test.ts` | [docs/PROFIT-OPTIONS.md](docs/PROFIT-OPTIONS.md) |
| Windowed event-feed backfill and blind-window reporting | `src/headstart.ts`, `scripts/headstart.ts`, `scripts/status.ts` | `tests/headstart-catchup.test.ts` | [docs/RUNBOOK-OPS.md](docs/RUNBOOK-OPS.md) |
| Money policy and limits | `policy.json`, `src/policy.ts` | `policy:check`, policy tests | [docs/POLICY.md](docs/POLICY.md) |
| Tip shelf and two-block landing | `src/tip-shelf.ts`, `src/landing.ts`, `src/keeper.ts` | `tests/tip-shelf.test.ts`, `tests/landing.test.ts`, `tests/limits.test.ts` | [docs/POLICY.md](docs/POLICY.md#the-tip-shelf-and-giving-up-after-two-blocks) |
| Audit chain | `src/policy.ts`, `scripts/audit-verify.ts` | `audit:verify` | [docs/INCIDENTS.md](docs/INCIDENTS.md) |
| The roll: a report every 100 executions | `src/roll.ts`, `scripts/report.ts`, `src/keeper.ts` | `tests/roll.test.ts`, `npm run report` | [docs/REPORTING.md](docs/REPORTING.md) |
| Read-only 1inch client: classic quotes and spot prices on chains 1, 8453 and 42161, paced at 1 request per second, loud failures, exact env name `ONEINCH_API` | `src/oneinch.ts`, `scripts/oneinch.ts`, `scripts/import-secrets.mjs`, `.env.example` | `tests/oneinch.test.ts`, `tests/import-secrets.test.ts` | [docs/research/1inch-business-docs-2026-12-21.md](docs/research/1inch-business-docs-2026-12-21.md) |
| Money handling: double-entry ledger, caps at the signing boundary, reconcile | `src/ledger.ts`, `src/caps.ts`, `src/reconcile.ts`, `src/prepared.ts` | `check:caps`, `ledger:verify`, `tests/ledger.test.ts` | [docs/MONEY-HANDLING-STANDARD.md](docs/MONEY-HANDLING-STANDARD.md) |
| Criticality and dependency law | `criticality.json` | `check:criticality` | [docs/CRITICALITY.md](docs/CRITICALITY.md) |
| Deeper weETH/WETH 0.05% selector behind the off-by-default `WEETH_DEEPER_POOL` flag | `src/flash.ts`, `src/market.ts`, `src/config.ts`, `spec/keeper.spec.json` | `tests/flash.test.ts`, `tests/market.test.ts`, `tests/config-alias.test.ts` | [docs/profit/weeth-pool-selector-2026-12-19.md](docs/profit/weeth-pool-selector-2026-12-19.md) |
| Shared event log and instruction feed | `src/loop.ts`, `scripts/loop.ts` | `tests/loop.test.ts` | [docs/LOOP.md](docs/LOOP.md) |
| The project loop on the Chronos hub: signed events, heartbeat, halt and tune | `src/hub-loop.ts`, `src/hub-instructions.ts`, `scripts/hub.ts` | `tests/hub-loop.test.ts`, `tests/hub-ingest-fake.test.ts` | [docs/LOOP.md](docs/LOOP.md#the-hub) |
| Dry-run executor: one plan, eight refusals | `src/executor.ts`, `data/executor-deployment.json` | `tests/executor.test.ts` | [docs/ERRORS.md](docs/ERRORS.md) |
| RPC pool and live watch | `src/rpc-pool.ts`, `src/ws-watch.ts`, `scripts/watch.ts` | `tests/rpc-pool.test.ts`, `tests/ws-watch.test.ts` | [docs/KEYS.md](docs/KEYS.md) |
| Self-repair: five rules, each with an off switch | `src/self-repair.ts`, `scripts/repair.ts`, `src/heartbeat.ts`, `src/swap-pause.ts` | `tests/self-repair.test.ts`, `tests/swap-pause.test.ts` | [docs/SELF-REPAIR.md](docs/SELF-REPAIR.md) |
| Workflow gate: scripts exist, no hardcoded runner | `scripts/workflows-check.mjs` | `tests/workflows-check.test.ts`, `check:workflows` | [docs/CI.md](docs/CI.md) |
| Doc constant vs code constant | `data/doc-claims.json`, `scripts/doc-constants-check.mjs` | `tests/doc-constants.test.ts`, `check:constants` | [docs/AUDIT-CLAIMS.md](docs/AUDIT-CLAIMS.md) |
| Priority-fee bidding: the highest tip worth paying | `src/bidder.ts`, `scripts/bidder.ts` | `tests/bidder.test.ts`, `npm run bid` | [docs/FRONT-RUNNING.md](docs/FRONT-RUNNING.md) |
| Round awareness: 125 ms on Arbitrum, one block on Base | `src/rounds.ts` | `tests/rounds.test.ts` | [docs/FRONT-RUNNING.md](docs/FRONT-RUNNING.md) |
| Keeper webhook: eleven report-only events, dedupe, flood limit, no signing | `src/webhook.ts`, `deploy/relay/keeper-webhook.js` | `tests/webhook.test.ts`, `npm run test:relay` | [docs/WEBHOOKS.md](docs/WEBHOOKS.md) |
| Price hook: optimal-range alert and automatic send path trigger on a price tick | `src/price-hook.ts`, `src/keeper.ts` | `tests/price-hook.test.ts` | [docs/PRICE-HOOK.md](docs/PRICE-HOOK.md) |
| Push lane: one socket, five Pool events, heartbeat, backpressure, blind rule | `src/push-lane.ts`, `src/triggers.ts`, `src/keeper.ts` | `tests/push-lane.test.ts`, `check:criticality` | [docs/WEBHOOKS.md](docs/WEBHOOKS.md#push-not-poll) |
| Send latency, measured per attempt | `src/latency.ts`, `scripts/latency.ts` | `tests/latency.test.ts`, `npm run latency` | [docs/FRONT-RUNNING.md](docs/FRONT-RUNNING.md) |
| Prepared calldata and its invalidations | `src/prepared-routes.ts` | `tests/prepared-routes.test.ts` | [docs/FRONT-RUNNING.md](docs/FRONT-RUNNING.md) |
| Phone `keeper` command: installer, status, start/stop, live gate, owner steps, keystore, logs | `scripts/keeper-command.ts`, `src/phone-command.ts`, `src/hidden-input.ts`, `deploy/termux/install.sh`, `deploy/termux/keeper-cli.sh` | `tests/keeper-command.test.ts`, `check:criticality` | [docs/TERMUX.md](docs/TERMUX.md) |
| Phone one-paste finish command: checks, 0.005 ETH (MIN_SIGNER_ETH floor) funding target, owner pays only the actual send plus gas, key and webhook write, readiness rows, live start | `deploy/termux/finish-mainnet.sh`, `scripts/finish-mainnet.ts`, `src/phone-finish.ts` | `tests/finish-mainnet.test.ts`, `check:criticality` | [docs/PHONE-COMPLETE-STEPS.md](docs/PHONE-COMPLETE-STEPS.md) |
| Machine tags, device report and Termux-only guards | `docs/TERMINALS.md`, `scripts/device-report.mjs`, `scripts/command-line-check.mjs`, `deploy/termux/*.sh` | `tests/terminals.test.ts`, `npm run check:commands` and `npm run check:docs` inside verify | [docs/TERMINALS.md](docs/TERMINALS.md) |
| Terminal pickup box: one queued command per device, deny list, output rows and heartbeats | `scripts/terminal-pickup.mjs`, `db/terminal_pickup_v1.sql` | `tests/terminal-pickup.test.ts`, `check:criticality` | [docs/TERMINAL-PICKUP.md](docs/TERMINAL-PICKUP.md) |
| Tiered agent boards: one linked store, three overseer roles, Tier 2 approval with a written reason, main VP closes refusals | `data/agent-boards.json`, `src/agent-boards.mjs`, `scripts/agent-board.mjs`, `scripts/check-agent-boards.mjs` | `tests/agent-boards.test.ts`, `npm run check:agent-boards` | [docs/AGENT-BOARDS.md](docs/AGENT-BOARDS.md) |
| One error path and severity ladders: `public.error_log` (fallback `public.cell_log`), Solomon fix lessons and board posts, relay `GET /errors`, four ladders from `info` to `solomon_review` ending in `shared_lessons` and `known_issues` | `db/error_log_v1.sql`, `src/error-log.mjs`, `src/ladders.mjs`, `src/solomon.mjs`, `deploy/relay/errors-route.js`, `scripts/solomon.mjs`, `scripts/check-error-ladders.mjs` | `tests/error-ladders.test.ts`, `tests/errors-route.test.ts`, `npm run check:error-ladders` | [docs/ERROR-LADDERS.md](docs/ERROR-LADDERS.md) |
| Reliquidation focus tracker: top 25 partly-liquidated Aave V3 accounts by debt USD x distance to health 1.00 already covered, second-method health check, below-gas rows not targets | `src/reliquidation-focus.ts`, `scripts/reliquidation-focus.ts` | `tests/reliquidation-focus.test.ts`, `npm run focus:reliquidation` | [docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md](docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md) |
| Crossing watch: 30-day 1-hour fall rate (0.005 threshold) for the m286 focus 25, short list, NEAR LINE (health below 1.02, two agreeing reads only) stdout alert | `src/crossing-watch.ts`, `scripts/crossing-watch.ts` | `tests/crossing-watch.test.ts`, `npm run crossing:watch` | [docs/aave/CROSSING-RATE-2026-12-22.md](docs/aave/CROSSING-RATE-2026-12-22.md) |

## Floor and fee source register (m245b, 2026-12-21)

Every value changed or newly cited by m245b, with its source, block or window, and read time in California time. No profit floor or profit target was changed.

| Value | Source | Block / window | Read time (California) |
| --- | --- | --- | --- |
| Bundle measured gas bound `9,229,457` gas = `ceil(7,691,214 * 1.20)`; `BUNDLE_GAS_BOUND` default `9,229,457` | `data/bundle-gas-mainnet-2026-12-21.json`, host `mainnet.gateway.tenderly.co`: 20 events, 14 unique winning transactions, max 7,691,214, median per unique tx 622,971, median per event 1,198,285, min 284,202 | Window blocks 26,408,300-26,624,300; observed event blocks 26,596,580-26,623,823 | 2026-12-21 11:24:47 PST (19:24:47Z) |
| `BUNDLE_GAS_FLOOR = 650,000` gas: unique-tx median 622,971 rounded up to the next 50,000 | `data/bundle-gas-mainnet-2026-12-21.json` | Window blocks 26,408,300-26,624,300 | 2026-12-21 11:24:47 PST (19:24:47Z) |
| `BUNDLE_PAYMENT_GAS = 21,000` gas | Ethereum Yellow Paper intrinsic gas for a plain value transfer (no calldata); protocol rule | No block (protocol rule) | 2026-12-21 (rule read; no clock time recorded) |
| Base gas window: median 823,671 gas, min 539,528, max 1,365,342; priority fee min 0.002, max 1.085510207, median 0.217605928 gwei; `PRIORITY_FEE_GWEI` default stays 0.3 gwei | `data/base-gas-tips-2026-12-21.json`, host `base-rpc.publicnode.com`: 9 events, 9 unique transactions, pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | Window blocks 66,176,414-66,176,501 (88 blocks), 2026-12-04 23:07:38Z to 23:07:55Z | 2026-12-21 11:24:46 PST (19:24:46Z) |
| Base receipts gas median `1,140,000` gas | `docs/PROFIT-AUDIT-REAL.md:117`: 4,081 receipts, window blocks 54,050,000-67,079,583 | Blocks 54,050,000-67,079,583 | 2026-12-07 (time not recorded in source) |
| `GAS_LIMIT` default `2,500,000` gas is a policy ceiling; readiness threshold `2,500,000` | `src/config.ts`, `src/readiness.ts`; measured medians above (1,140,000 and 823,671) | No block (policy value); measured blocks as listed above | 2026-12-21 (policy value set in this change; no clock time) |
| `SLIPPAGE_BPS` default 30 bps is an operator assumption | `src/config.ts`, `docs/GLOSSARY.md`, `docs/PROFIT-OPTIONS.md`, `docs/profit/weeth-pool-selector-2026-12-19.md`, `.env.example`; not a measurement | No block (assumption) | 2026-12-21 (assumption dated; no clock time) |
| Ethereum allowed-path venue fees: 14 hop rows, 13 unique pools, every `fee()` matches the label (500/100/3000/10000); USDbC/WETH dropped because USDbC is not an Aave reserve; cbBTC/WETH 1% pool liquidity is 0 at both reads, so that allowed path is unusable | `data/ethereum-venue-fees-2026-12-21.json`, host `ethereum-rpc.publicnode.com` (first read) and `eth.drpc.org` (second read, `liquidity_recheck`); cited in `config/chains/ethereum.json` and `src/flash.ts` | Block 26,680,818 (first read); block 26,681,474 (second read, block hash in the stored scan file) | 2026-12-21 11:21:53 PST (19:21:53Z); second read 2026-12-21 13:33:20 PST (21:33:20Z); round-trip recheck 2026-12-23 03:51:46 PST (11:51:46Z) on `mainnet.gateway.tenderly.co` at block 26,692,909 and 2026-12-23 03:52:28 PST (11:52:28Z) on `eth-mainnet.public.blastapi.io` at block 26,692,913: liquidity 0, $100 quote FAILED with revert `Unexpected error`, net FAILED (not above zero), best-case fee-only gap at least $2.04 before gas. Marked blocked (not deleted): `src/pool-liquidity.ts` live `liquidity()` guard refuses the route before ranking, planning and send with the pool and block named; pool returns when a fresh read is above 0 |
| Arbitrum allowed-path venue fees: 5 hop rows, 4 unique pools, every `fee()` matches the label (500/100/3000); 10 hops dropped because cbETH, USDbC, cbBTC, EURC and tBTC/cbBTC are not Aave reserves | `data/arbitrum-venue-fees-2026-12-21.json`, host `arb1.arbitrum.io`; cited in `config/chains/arbitrum.json` and `src/flash.ts` | Block 535,448,941 (block hash in the stored scan file) | 2026-12-21 11:21:54 PST (19:21:54Z) |
| Base `minProfitBps = 10` | Live Base v4 FlashLiquidator `0xb157626af1AFC4438222895540Fad665D97C807d` `minProfitBps()`; config/chains/base.json; owner target 1 bps | Block 73,298,514 | 2026-12-21 02:47:58 PST (10:47:58Z) |
| Arbitrum `minProfitBps = 10` copied and UNREAD until universal deploy | Live Arbitrum RouteExecutor has no `minProfitBps()` getter (address in `config/chains/arbitrum.json:41,284`); copied from chain 1/spec; owner target 1 bps | Block 535,337,098 (getter read returned no data) | 2026-12-21 02:48:02 PST (10:48:02Z) |
| Base and Ethereum per-chain deploy floor `0.005` ETH (each chain entry carries its own floor value); coverage about 55x (at least 50x) a measured deploy cost of 0.000091537146 ETH | Per-chain floor values on the Base and Ethereum entries; the value follows the owner-approved chain-1 decision of 2026-12-13 and is applied per chain, not as a shared floor; `docs/MAINNET-DEPLOY.md` and `docs/CONTROLS.md`; measured deploy gas 1,176,570 at 0.0778 gwei | Block 26,623,749 (chain 1); no separate Base deploy measurement | 2026-12-13 (time not recorded in source) |
| Arbitrum deploy floor `0.005` ETH is an explicit PLACEHOLDER (not measured) | Copied from Ethereum mainnet's owner-approved floor; no Arbitrum deploy measured. To fill: read an Arbitrum One deploy transaction gasUsed and its L1 data fee at a named block and host, record the value with the California read time, and get owner approval before replacing the value | No block (placeholder; no Arbitrum deploy) | Not read (placeholder) |
| PancakeSwap V2 default `25` bps citation corrected (value unchanged) | `https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade`: fixed 0.25% V2 trading fee; cited in `docs/LIQUIDATION.md` PAN-01 and `docs/PROVIDER-AUDIT.md` | No block (web page) | 2026-12-21 (web page read; no clock time recorded) |

## Root-file rules

- New root files must be added to the allowlist in `scripts/layout-check.mjs`;
  an unlisted root file fails `check:layout`.
- Every `docs/*.md` must be linked from `README.md` or `docs/INDEX.md`.
- Root Markdown is linted too: one H1 first, closed fences with a language,
  relative links and anchors that resolve, https-only external links, and every
  `npm run` reference naming a real script.
- `package.json` scripts are the only entry points; a script that is not
  reachable from `package.json` fails the layout check.
- Runtime output (`logs/`, `state/`, `dist/`) is never committed.

## Strict standard (m339)

One standard, end to end. The long form is
[docs/STRICT-STANDARD.md](docs/STRICT-STANDARD.md).

- **Env canon.** `data/env-canon.json` lists every env name and marks it
  required or optional. A missing or empty required name stops the boot with its
  name, never a silent default or a zero. `npm run check:env-canon` fails when an
  unknown env name is read or a required name is absent from `.env.example`.
- **Known-error ledger.** [docs/KNOWN-ERRORS.md](docs/KNOWN-ERRORS.md) has one
  row for every past fault, with the fault, its fix commit and the guarding
  test. `npm run check:known-errors` fails on an orphan row and on a new fault
  with no ledger row.
- **Profit tracking.** One profit row per attempt: chain, route, size, expected
  net, fees, gas, actual net and PT time. A failed attempt (net not above zero)
  with no audit line is an error. `npm run check:profit-track` fails on an
  incomplete row or a loss with no audit. `scripts/profit-report.ts`
  (`npm run profit:report`) prints attempts, wins, losses, net and break-even
  since consolidation.
- **One command.** `npm run verify:strict` runs lint, the strict type check,
  the three checks, `npm test`, `npm run verify`, `check:stats`, `check:docs`
  and `check:strict-standard`, and stops on the first regression. No
  suppression, no skipped check and no lowered count can pass it.

## Definition of done

- [ ] The behaviour asked for exists and is exercised by a test.
- [ ] `npm run verify` exits 0 on the final tree.
- [ ] New files have a tier in `criticality.json` and a doc link if they are
      operator-facing.
- [ ] Docs touched describe the code as it is, not as it was.
- [ ] No suppression, exclusion, skipped test or widened threshold was added.
- [ ] The commit message states why, and no secret appears in the diff.

## When it cannot be made green

Two honest exits, and no third:

1. **The gate is wrong.** Fix the gate, prove the fix with a fixture that fails
   on the bad input, then fix the code. Never bypass.
2. **A dependency advisory cannot be fixed safely.** It goes in
   [docs/SECURITY.md](docs/SECURITY.md) with the reason, the reachability
   analysis and the trigger that makes it revisitable. `npm audit fix --force`
   is never the answer; a forced major bump of a compiler or signing library is
   a behavioural change wearing a green checkmark.

Everything else is a bug, and bugs get fixed.

## Cloud resources (free tier)

The workspace, the chain reads, the database and the relay are shared by every repo.
Each resource, what it is for and its limit, is in `docs/skills/CLOUD-RESOURCES.md`.
Read that limit before you plan work around a service. Never write a token, a key or a
secret URL into a file, a commit or a report; say where it lives.

## Active listening (m326)

The keeper must stay in active listening mode at all times. The gate
`npm run check:active-listening` fails when any listener part is down or silent:
every chain's block and log watcher, the webhook receiver, the queue poller and
the health watch. Each part needs a proven heartbeat with a max age of 30000 ms.
A stale or missing heartbeat fails loudly with the part name and the last seen
PT time. Auto-restart supervisors, retries with backoff (5 retries, 250 ms) and
the check itself must stay in place; removing one fails the gate.

