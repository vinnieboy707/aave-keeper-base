## Status and health

| Command or file | What it shows | Source |
| --- | --- | --- |
| `npm run status` | Setup, missing values and the current state | `README.md`, read 2026-12-25 22:06 PST |
| `npm run keeper:alive` | Keeper process, last heartbeat time, age and detail. A stale or missing read prints `FAILED:` and exits non-zero | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `npm run status:mainnet` | Read-only mainnet contract state | `package.json`, `scripts/mainnet-status.mjs`, read 2026-12-25 22:06 PST |
| `keeper status` | Phone view of up or down, chain, block, commit, operator and why live is blocked | `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| `state/` and `jobs/watch-mainnet/last.json` | Runtime output; never committed | `AGENTS.md`, read 2026-12-25 22:06 PST |

## Alerts

The keeper can send phone alerts through ntfy or a chat app. The report-only webhook sends events to the Cloudflare relay. It has 11 event kinds:

`liquidation_found`, `optimal_range`, `health_warning`, `liquidation_sent`, `send_refused`, `revert`, `gas_problem`, `balance_problem`, `health_read_failed`, `keeper_down`, `keeper_restart`. (Source: `docs/WEBHOOKS.md`, read 2026-12-25 22:06 PST.)

The relay applies a token check, de-duplication and a flood limit. It never signs. A request without the token is refused. (Source: `docs/WEBHOOKS.md`, `deploy/relay/keeper-webhook.js`, read 2026-12-25 22:06 PST.)

## The dashboard

`npm run serve` runs a read-only web page over the files the keeper already writes. It has no write route. It requires a token of at least 32 characters per device and binds only to a private address by default. (Source: `docs/SERVER.md`, read 2026-12-25 22:06 PST.)

The page uses a dark-by-default terminal console layout with our own Keeper mark, a command bar, monospace data and a mobile bottom bar. It shows profit since consolidation, daily spend room, the vault account, market watch, the head-start measurement, recent activity, the policy limits, and a refresh banner when a read fails. (Source: `docs/SERVER.md`, `src/dashboard.ts`, read 2026-12-26.)

## The roll and reports

`npm run report` builds one report per 100 executions. A window contains what ran, what it cost and what it earned. USD values are exact because they come from recorded values, not estimates. (Source: `docs/REPORTING.md`, read 2026-12-25 22:06 PST.)

## Off-host heartbeat

`src/brain-heartbeat.ts` sends a keeper heartbeat to the Honeycomb Cloud Brain Worker. A missing heartbeat is how an off-host check knows the keeper stopped. (Source: `src/brain-heartbeat.ts`, `cloud-brain/README.md`, read 2026-12-25 22:06 PST.)
