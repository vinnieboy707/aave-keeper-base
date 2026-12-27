# Webhook routing table

Every webhook and alert, its event, its sender, the exact agent it must notify, the
route it hits and the receiver file. Per-account health and dive webhooks go to the
executor, not Chenzo's phone. Money moved or executor failure still goes to
Chenzo. Close-approach keeps its existing Chenzo phone path.

| Event | Sender | Agent to notify | Route | Receiver file |
| --- | --- | --- | --- | --- |
| liquidation_found | keeper | executor | /keeper | deploy/relay/keeper-webhook.js |
| optimal_range | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| health_warning | keeper | executor | /keeper | deploy/relay/keeper-webhook.js |
| liquidation_sent | executor | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| send_refused | executor | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| revert | executor | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| gas_problem | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| balance_problem | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| health_read_failed | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| keeper_down | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| keeper_restart | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| close_approach | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| status | relay | chenzo | /status | deploy/relay/keeper-webhook.js |
| errors | relay | chenzo | /errors | deploy/relay/errors-route.js |

The code in `src/webhook.ts` and `deploy/relay/` must match this table.
`data/webhook-routing.json` holds the same rows as data for the check.

## Agent fleet webhooks

The worker agents use the separate report-only map in `config/agent-fleet.json`
and receiver `deploy/relay/agent-webhook.js` at `POST /agent` (bearer
`RELAY_KEEPER_TOKEN`). `agent.message` goes to all eight agents; `block.heartbeat`
goes to scout, heartbeat, executor, keeper and watchdog; `arb.opportunity` goes to
heartbeat, executor, keeper and accountant; `arb.failure` goes to heartbeat,
solomon and watchdog; `queue.unread` goes to relay and watchdog; `error.recorded`
goes to solomon and watchdog. The receiver validates the event, refuses action
fields and returns `accepted: true, written: false` with the recipients; it never
signs, sends or moves money. See [AGENT-FLEET.md](AGENT-FLEET.md).
