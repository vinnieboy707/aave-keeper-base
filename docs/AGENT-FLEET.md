# Agent fleet, open queues, logs and webhooks

Date: 2026-12-27. Source of truth: `config/agent-fleet.json`, rules in
`src/agent-fleet.ts`, CLI in `scripts/agent-fleet.ts`, gate in
`npm run check:agent-fleet`, tests in `tests/agent-fleet.test.ts`, receiver
contract in `deploy/relay/agent-webhook.js`.

This is the worker fleet beside the tiered decision boards in
[AGENT-BOARDS.md](AGENT-BOARDS.md). The boards decide approvals; the fleet does
the work, talks on shared queues and mirrors messages on report-only webhooks.

## Agents and jobs

| Agent | Job | Main commands | Document |
| --- | --- | --- | --- |
| Scout | Find liquidatable borrowers, venue targets and price pairs on every chain. | `scout:mainnet`, `scout:base`, `scout:arbitrum`, `eyes:scan`, `discover:venues` | [SCOUT-TARGETS.md](SCOUT-TARGETS.md) |
| Heartbeat | On every new block, probe all venues and pairs on all chains, compare prices, find two-leg and multihop candidates, prepare unsigned plans. | `arb:heartbeat`, `arb:scan` | [ARBITRAGE.md](ARBITRAGE.md) |
| Solomon | Read failures, write fix lessons and known issues, post exact questions to the boards. | `solomon`, `check:error-ladders` | [ERROR-LADDERS.md](ERROR-LADDERS.md) |
| Executor | Re-check a proven route and every guard, prepare the unsigned call, pass any live send only to the guarded signer path. | `executor`, `arb:heartbeat`, `check:contract-address` | [UNIVERSAL-EXECUTOR.md](UNIVERSAL-EXECUTOR.md) |
| Keeper | Watch blocks, oracle prices, account health and liquidations through the guarded keeper path. | `keeper`, `once`, `preflight` | [RUNBOOK.md](RUNBOOK.md) |
| Relay | Receive report-only webhooks, log them, route them to every named agent queue, fail loudly on a failed delivery. | `agent:fleet`, `test:relay`, `check:webhook-routing` | [WEBHOOK-ROUTING.md](WEBHOOK-ROUTING.md) |
| Accountant | Keep the ledger, profit record, break-even and reports tied to real receipts. | `profit:report`, `reconcile`, `daily:report` | [REPORTING.md](REPORTING.md) |
| Watchdog | Check listener heartbeats, unread queues, stale jobs and liveness; alert on silence. | `check:active-listening`, `check:self-maintain`, `check:agent-fleet` | [OPS-SELF-MAINTAIN.md](OPS-SELF-MAINTAIN.md) |

## Open queues

Every queue is open to all eight agents. A closed queue, a queue with an unknown
agent or a queue with `feedbackRequired` not `true` fails validation.

| Queue | Purpose |
| --- | --- |
| `work` | Tasks, claims, status, questions and answers. |
| `opportunities` | Price discrepancies, two-leg and multihop candidates, evidence and unsigned plans from scout or heartbeat to executor. |
| `alerts` | Listener failures, stale jobs, downtime and delivery failures. |
| `errors` | Errors, causes, fix lessons and known issues for Solomon and watchdog. |
| `decisions` | Approvals, refusals, owner decisions and written feedback. |
| `heartbeat` | One record per block-triggered all-chain sweep: heads, all prices, comparisons, routes, plans, failures and compute time. |

## Messages, feedback and log

A message carries: `id`, `queue`, `from`, `to`, `kind`, `body`, optional
`subject` and `task`, UTC time and the same moment in America/Los_Angeles.
Kinds are `task`, `status`, `question`, `answer`, `opportunity`, `alert`,
`error`, `lesson`, `heartbeat`, `decision`, `feedback`.

A message is **open** until every recipient acknowledges it with written
feedback of at least 8 characters. A read without feedback is still unread.
An empty or stale queue is reported as `FAILED` by `npm run check:agent-fleet`
when an open message is older than 15 minutes. Messages and acknowledgements are
append-only in `state/agent-fleet/events.jsonl` and the queue store is
`state/agent-fleet/queues.json`.

Every message is report-only. Action-shaped fields (`action`, `send`, `sign`,
`privateKey`, `seed`, `mnemonic`, `calldata`, `tx`, `transaction`, `approve`,
`transfer`, `allowance`, `broadcast`) are refused before a message or
acknowledgement is written. A webhook envelope carries no action field and never
signs or sends.

## Commands

```bash
npm run agent:fleet -- agents
npm run agent:fleet -- queues
npm run agent:fleet -- post --from heartbeat --to all --queue opportunities --kind opportunity --subject "Base WETH/USDC" --body "unsigned plan ready for review"
npm run agent:fleet -- list --queue opportunities
npm run agent:fleet -- inbox --agent executor --unread
npm run agent:fleet -- ack --message-id msg-000001 --agent executor --feedback "I rechecked the route guards and will prepare the plan" --adjustment "use the pinned block"
npm run agent:fleet -- pending
npm run check:agent-fleet
```

`post` and `ack` are the only writers. `agents`, `queues`, `list`, `inbox`,
`pending` and `check` read only. `check` exits 1 on an invalid config, missing
command, document, test or receiver, a malformed store or a stale open message;
it exits 0 with a clear `OK` line when the fleet is sound.

## Webhook map

Webhook definitions live in `config/agent-fleet.json`. Receiver contract:
`deploy/relay/agent-webhook.js`, route `POST /agent`, bearer
`RELAY_KEEPER_TOKEN`. It validates the event, refuses action fields, returns
`accepted: true` with `written: false` and the recipients; the local queue writer
is the one writer of the log.

| Event | Sender | Recipients |
| --- | --- | --- |
| `agent.message` | relay | all eight agents |
| `block.heartbeat` | heartbeat | scout, heartbeat, executor, keeper, watchdog |
| `arb.opportunity` | heartbeat | heartbeat, executor, keeper, accountant |
| `arb.failure` | heartbeat | heartbeat, solomon, watchdog |
| `queue.unread` | watchdog | relay, watchdog |
| `error.recorded` | solomon | solomon, watchdog |

Every agent is the recipient of at least one event, and every event, sender and
recipient is validated against the agent list.

## Honest limits

- The relay receiver is a tested reference module. This tree does not deploy the
  Cloudflare Worker and has no live relay token here, so live delivery of
  `/agent` is **not verified**. The local queue store and log are the proven
  source of truth.
- Queue writes require a host process to run `post` or `ack`; no background
  dispatcher is deployed in this workspace.
- The queue never signs, sends or moves money by design.
