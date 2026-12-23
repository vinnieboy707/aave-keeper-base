# R3 — keeper-health-and-repair

Read this before you read keeper health, gas, nonce or alerts, or repair the keeper.

## When this rule applies

- Code or a command reads the operator wallet, its gas, its nonce or its balance.
- Code reads a keeper log, a heartbeat, a swap-pause flag or an ntfy alert.
- A reply says the keeper is alive, dead, idle or out of gas.
- A repair step runs: PM2 restart, RPC switch, swap pause, ntfy resend, log prune.

## The facts

- Live Base contract `0xb157626af1AFC4438222895540Fad665D97C807d`.
- Owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`.
- Phone operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
- The dRPC paid key is rejected right now. Use `https://base-rpc.publicnode.com` first.

## The rules

- A failed read is a failed read, never zero activity.
- Health news only: a new log on the contract, the operator nonce rising, or the operator balance dropping more than 0.0002 ETH.
- No send without gas in the operator wallet and a fresh quote.
- Self-repair order: restart PM2, switch RPC, pause swaps, resend ntfy (the host's `ALERT_NTFY_TOPIC`), prune logs. Then prove one heartbeat, one RPC answer, one alert.

## Never

- "Quiet, so idle." Say the read failed and name what failed.
- A repair that skips the proof step. Three proofs or the repair is not done.
- A key in a command, a log or a reply.

## Where this rule lives

- Long form for the keeper repos. The root `AGENTS.md` carries the addresses this repo uses.
