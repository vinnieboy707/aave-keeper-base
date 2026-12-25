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
| C6 | config/chains/ethereum.json | 2026-12-25 | Ethereum contract 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, minProfitBps 1 (m355 live read 2026-12-25 11:54 PST at block 26,709,586) |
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
| C31 | S1 live mainnet reads (publicnode + tenderly), block 26,697,065: Pool reserves, watchlist accounts, reserve holdings, Chainlink feed statuses, gas, ETH price | 2026-12-23 17:50:49-17:57:26 PST | docs/research/indicators-2026-12-23.md sections 1, 4, 6, 8, 9, 10 |
| C32 | S2 live focus-25 holdings, DataProvider config check, flash-loan premium, block 26,697,065 | 2026-12-23 18:00:32-18:01:45 PST | indicators sections 1, 3, 10 |
| C33 | S3 live Uniswap V3 pools, slot0 mids, QuoterV2 quotes, Balancer Vault balances, block 26,697,065 | 2026-12-23 18:03:11-18:08:53 PST | indicators sections 2, 3, 6 |
| C34 | S4 Chainlink feeds-mainnet.json reference directory, 305 feeds, HTTP 200 | 2026-12-23 18:04:07 PST | indicators section 6 |
| C35 | S5 Chainlink 30-day round history, ETH/BTC/LINK/AAVE/UNI/XAU feeds | 2026-12-23 18:05:22-18:06:47 PST | indicators sections 4, 5, 9 |
| C36 | S6 PoolConfigurator governance log scan, blocks 26,690,000-26,697,065 | 2026-12-23 18:19:50 PST | indicators section 7 |
| C37 | docs/profit/first-liquidation-net-2026-12-19.md (m207) | 2026-12-19 16:56:10-17:00:04 PST | indicators sections 2, 3, 8 |
| C38 | docs/audit/price-shock-2026-12-20.md | 2026-12-20 17:28:34 PST | indicators section 8 |
| C39 | docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md (m286) | 2026-12-22 06:14:39 PST | indicators sections 4, 8, 10 |
| C40 | docs/aave/CROSSING-RATE-2026-12-22.md | 2026-12-22 06:56:46 PST | indicators corrections and activity context |
| C41 | docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md (m283) | 2026-12-22 05:25:07-05:38:35 PST | indicators sections 3, 10, 11 |
| C42 | docs/COMPETITION-MAINNET.md | window ends 2026-12-13 14:22:47 PST; doc read 2026-12-23 18:11 PST; generation time not stated | indicators section 11 |
| C43 | docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md | 2026-12-21 02:16:07 and 02:26:14 PST | indicators sections 8, 9, 10, 11 |
| C44 | docs/audit/aave-history-scan-2026-12-23.md | 2026-12-23 13:01:23-13:18:35 PST | indicators corrections, section 8 |
| C45 | docs/audit/crossing-eta-2026-12-20.md | 2026-12-20 16:07:17-16:43:47 PST | indicators sections 4, 8, 11 |
| C46 | docs/canon/claims.md, docs/canon/01-aave-v3.md, docs/canon/02-chainlink.md (m332) | 2026-12-23 15:35:56-15:36:28 PST | indicators sections 1, 6, 10 |
| C47 | src/mainnet-oracle.mjs (m331) | code at head 57087ba; feed statuses read 2026-12-23 17:57:26 PST | indicators section 6 |
| C48 | AGENTS.md | 2026-12-23 18:11 PST | indicators sections 3 and limits |
| C49 | data/liquidation-scout/watchlist.json | 2026-12-16 14:17:41 PST; count confirmed by S1 | indicators corrections |
