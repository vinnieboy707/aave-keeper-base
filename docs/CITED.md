# Cited references (m326)

One entry per reference used. Each claim in `docs/audit/m326-findings.md` points
to an entry here by its id.

| Id | Source | Date and PT read time | Finding or claim supported |
| --- | --- | --- | --- |
| C1 | docs/research/chain-integrations-2026-12-23.md | 2026-12-23 01:23-01:27 PST | Live state of Ethereum, Base, Arbitrum, Solana; env presence; gaps |
| C2 | docs/research/chain-integrations-2026-12-23.md section 5 | 2026-12-23 01:51-01:56 PST | Consistent profit by chain; measured costs and nets |
| C3 | docs/CLOSE-APPROACH.md | 2026-12-23 (doc read) | Close-approach ladder, payload, Chenzo-only delivery, retry rules |
| C4 | src/webhook.ts | 2026-12-23 | Eleven keeper event kinds; webhook is report-only |
| C5 | src/chains.ts | 2026-12-23 | Chain entries, flashLiquidator addresses, zero placeholder for Arbitrum |
| C6 | config/chains/ethereum.json | 2026-12-23 | Ethereum contract 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, minProfitBps 10 |
| C7 | config/chains/base.json | 2026-12-23 | Base v4 contract is history; universal planned |
| C8 | config/chains/arbitrum.json | 2026-12-23 | Arbitrum old RouteExecutor; candidate addresses |
| C9 | config/solana/chain.json | 2026-12-22 02:30 PST | Solana genesis hash, no Aave market |
| C10 | docs/EXECUTOR-VERIFY.md | 2026-12-23 | Per-chain executor status table |
| C11 | data/webhook-routing.json | 2026-12-23 | Webhook routing table data |
| C12 | docs/WEBHOOK-ROUTING.md | 2026-12-23 | Webhook routing documentation |
| C13 | src/active-listening.ts | 2026-12-23 | Active-listening gate implementation |
| C14 | docs/ACTIVE-LISTENING.md | 2026-12-23 | Active-listening rule |
| C15 | AGENTS.md | 2026-12-23 | Root rule for active listening and profit floor removal |
| C16 | docs/STATUS.md | 2026-12-20 03:24 PST | Readiness 35/40, wrong signer |
| C17 | docs/READINESS-BLOCKERS.md | 2026-12-20 03:24 PST | Phone signer rows |
| C18 | docs/UNIVERSAL-CONTRACT.md | 2026-12-23 | Universal contract planned not deployed |
| C19 | docs/UNIVERSAL-DEPLOY-PLAN.md | 2026-12-23 | Deploy plan and owner setup |
| C20 | https://ethereum-rpc.publicnode.com | 2026-12-23 01:24 PST | Ethereum RPC live read |
| C21 | https://base-rpc.publicnode.com | 2026-12-23 01:24 PST | Base RPC live read |
| C22 | https://arbitrum-rpc.publicnode.com | 2026-12-23 01:24 PST | Arbitrum RPC live read |
| C23 | https://api.mainnet.solana.com | 2026-12-23 01:24 PST | Solana RPC live read |
| C24 | src/executor.ts | 2026-12-23 | Dry-run executor code path |
| C25 | data/executor-deployment.json | 2026-12-23 | Base v4 deployment record |
| C26 | docs/WEBHOOKS.md | 2026-12-23 | Webhook events and relay routes |
| C27 | deploy/relay/keeper-webhook.js | 2026-12-23 | Webhook receiver implementation |
| C28 | deploy/relay/errors-route.js | 2026-12-23 | Errors route receiver |
| C29 | src/heartbeat.ts | 2026-12-23 | Heartbeat implementation |
| C30 | src/self-repair.ts | 2026-12-23 | Auto-restart and self-repair rules |
EOF
echo done
