## Four head triggers

The keeper wakes on four signals instead of a fixed timer:

1. **Socket head** from the websocket block feed.
2. **Multicall read** in the head block.
3. **Oracle `AnswerUpdated`** event.
4. **Rival `LiquidationCall`** event.

The triggers write to a hot list. When a socket flaps or a trigger fails, the keeper falls back to polling and names the failure. (Source: `docs/TRIGGERS-KEEPER.md`, read 2026-12-25 22:06 PST.)

## The push lane

One socket watches five Pool events. The lane has a heartbeat, backpressure handling and a blind rule: a missed window is reported, never treated as quiet. (Source: `AGENTS.md`, `docs/WEBHOOKS.md`, read 2026-12-25 22:06 PST.)

## Writing first on each chain

- **Ethereum mainnet:** writes go through Flashbots Protect Fast Mode.
- **Arbitrum One:** the write path caps the priority fee and uses PGA-aware bidding; the bidder chooses the highest tip worth paying with five refusals.
- **Rounds:** round awareness waits for the right round: 125 ms on Arbitrum and one block on Base.
- **Prepared routes:** calldata is prepared in advance and invalidated when prices move.
- **Latency:** send latency is measured per attempt.

(Source: `docs/FRONT-RUNNING.md`, read 2026-12-25 22:06 PST.)

## The tip shelf

The tip shelf comes from one `eth_feeHistory` read. The keeper gives up after two blocks if a send does not land. Net profit above zero after gas and swap cost is required. (Source: `docs/POLICY.md`, `src/tip-shelf.ts`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `npm run bid` | Priority-fee bid preview | `package.json`, read 2026-12-25 22:06 PST |
| `npm run latency` | Measures send latency | `package.json`, read 2026-12-25 22:06 PST |
| `npm run watch` | Live watch process | `package.json`, read 2026-12-25 22:06 PST |
| `npm run feed` | Event feed reader | `package.json`, read 2026-12-25 22:06 PST |
| `npm run paths` | Path scan | `package.json`, read 2026-12-25 22:06 PST |
| `npm run allow:paths` | Owner allowlist step, dry run by default | `docs/ALLOW-PATHS-MAINNET.md`, read 2026-12-25 22:06 PST |

## What this page does not claim

The bidder and the push lane are built and tested. No live bid was sent to write this page. (Source: `docs/FRONT-RUNNING.md`, read 2026-12-25 22:06 PST.)
