# Webhook routing table

Every webhook and alert, its event, its sender, the exact agent it must notify, the
route it hits and the receiver file. Alerts about money moved or executor failure
go to the executor agent. All others go to Chenzo.

| Event | Sender | Agent to notify | Route | Receiver file |
| --- | --- | --- | --- | --- |
| liquidation_found | keeper | executor | /keeper | deploy/relay/keeper-webhook.js |
| optimal_range | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| health_warning | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| liquidation_sent | executor | executor | /keeper | deploy/relay/keeper-webhook.js |
| send_refused | executor | executor | /keeper | deploy/relay/keeper-webhook.js |
| revert | executor | executor | /keeper | deploy/relay/keeper-webhook.js |
| gas_problem | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| balance_problem | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| health_read_failed | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| keeper_down | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| keeper_restart | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| close_approach | keeper | chenzo | /keeper | deploy/relay/keeper-webhook.js |
| status | relay | chenzo | /status | deploy/relay/keeper-webhook.js |
| errors | relay | executor | /errors | deploy/relay/errors-route.js |

The code in `src/webhook.ts` and `deploy/relay/` must match this table.
`data/webhook-routing.json` holds the same rows as data for the check.
