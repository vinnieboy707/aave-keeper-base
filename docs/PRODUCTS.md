# Product status chart

Read date: 2026-12-26 PT. Sources: live GitHub API repository list for
`vinnieboy707` (public repositories, read 2026-12-26 20:12 UTC), live HTTP probes
for the two Cloudflare Worker hosts, this repository's gate results, and
`docs/CODEBASE-VALUATION-2026-12-20.md` read 2026-12-20 03:45 PT for the
repositories not visible to the current token.

Status meanings:

- **LIVE** — observed serving or deployed today.
- **WORKING** — code or bundle exists; no live service was observed.
- **PARTIAL** — build exists with known open items or an inert deployment.
- **ARCHIVED** — GitHub archived or the 2026-12-20 valuation marks it archived.
- **NOT VERIFIED** — private repository not re-read live; status is the
  2026-12-20 valuation only.

The live GitHub API returned 14 public repositories. The token did not expose the
10 private repositories from the 2026-12-20 valuation; those rows say NOT VERIFIED
and are never reported as live.

| Product | What it is | Status | Website | Evidence |
| --- | --- | --- | --- | --- |
| aave-keeper-base | Aave V3 liquidation keeper and its gates, docs and read-only site | PARTIAL | Local site only (`dist/site`); no public URL | Public repo, pushed 2026-12-26; mainnet and Base contracts are deployed, keeper is not live-trading, and `docs/SITE.md` says private Cloudflare hosting is not deployed |
| honeycomb | Shared Supabase ledger, council proposals and cells | PARTIAL | No public website recorded | Public repo, pushed 2026-12-19; Supabase project `cgahfflzotplqsanetbb` was read live 2026-12-26 (council tables have 3 proposals and 13 votes) |
| honeycomb-relay | Cloudflare Worker relay for keeper alerts | LIVE | https://honeycomb-relay.chronos707.workers.dev | Live probe 2026-12-26: `/keeper` answered HTTP 401 (up, token required) |
| honeycomb-cloud-brain | Cloudflare Worker for the Cloud Brain | PARTIAL | https://honeycomb-cloud-brain.chronos707.workers.dev | Live probe 2026-12-26: `/api/status` answered HTTP 404; source is in `cloud-brain/` |
| honeycomb-mcp-server | Honeycomb MCP server and router | WORKING | No public URL recorded; local tunnel URL is outside the repo | Public repo, pushed 2026-12-23; 2026-12-20 valuation scores 78/100 and records a tunnel URL in Chenzo's assistant folder, not in this repo |
| honeycomb-cells | Private Honeycomb cells repository | NOT VERIFIED | No public website recorded | Private; 2026-12-20 valuation score 72/100, active, no live read on 2026-12-26 |
| honeycomb-research | Read-only research loop | PARTIAL | No public website recorded | Public repo, pushed 2026-12-19; no live run or URL was read in this pass |
| chronos-console | Arbitrum One flash-loan arbitrage console | PARTIAL | One-page site file `site/index.html`, no public URL recorded in this repo | Public repo, pushed 2026-12-26; `docs-site/content/chronos/overview.md` read 2026-12-25: contract deployed but inert, no operator key, never audited |
| chronos-console-v2 | Private Chronos console version 2 | NOT VERIFIED | No public website recorded | Private; 2026-12-20 valuation score 67/100, active, no live read on 2026-12-26 |
| chronos-arb-contracts | Private Arbitrum arbitrage contracts | PARTIAL | No public website recorded | Private; 2026-12-20 valuation: 90 Forge tests passed; the 2026-12-26 audit records the legacy Arbitrum RouteExecutor deployment as not wired into the keeper and unverified |
| chronos-docs | Generated Chronos documentation and reports | WORKING | No public URL recorded | Public repo, pushed 2026-12-26; generated docs only, no source code |
| command-board | Command board for stack status and blockers | WORKING | No public URL recorded | Public repo, pushed 2026-12-19; 2026-12-20 valuation score 68/100 |
| buffy-workspace | Private Freebuff workspace repository | NOT VERIFIED | No public website recorded | Private; 2026-12-20 valuation score 67/100, active, no live read on 2026-12-26 |
| Hydra-termux | Termux tooling and old console history | PARTIAL | No public website recorded | Public repo, pushed 2026-12-18; 2026-12-20 valuation records unresolved leaked secret values in git history and `versions/` |
| fl-v2 | Public download bundle for FlashLiquidator v2 | WORKING | No public website recorded | Public repo, pushed 2026-12-10; zip download only, not audited or deployed by this repo |
| public-record | Public records collection | ARCHIVED | No public website recorded | GitHub archived; pushed 2026-11-26 |
| daugherty-INC | Artist consultation and information site | ARCHIVED | No public website recorded | GitHub archived; pushed 2026-12-07 |
| Vip-Registatiom | Registration app | ARCHIVED | No public website recorded | GitHub archived; pushed 2026-12-07 |
| Assets-in-control- | Multi-wallet management app | ARCHIVED | No public website recorded | GitHub archived; pushed 2026-12-07 |
| Hernandez_Advertisment | Advertising platform | ARCHIVED | No public website recorded | GitHub archived; pushed 2026-01-28 |
| arbibot-v0.0.7 | Private arbitrage bot | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 155 commits |
| arbibot-v0.0.7-main--16- | Private arbitrage bot branch snapshot | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 2 commits |
| FHA-Housing-Simplified- | Private housing app | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 23 commits |
| God-s-eye | Private monitoring app | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 34 commits |
| Life-hack | Private demo payment app | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 58 commits |
| bio-dynamic-customs | Private customs app | ARCHIVED | No public website recorded | Private; 2026-12-20 valuation marks archived with 7 commits |

## dYdX account

A dYdX account is not a product in this chart and its key is not needed to compile
anything here. dYdX appears in this repository as flash-lender provider id 10 in
`config/chains/*.json` and as a read-only Chronos v4 perp command
(`docs-site/content/chronos-commands.json`). The Solidity contract and the keeper
compile with Node, npm and Foundry only. Account keys are needed only to deploy or
send live; see `docs/KEYS.md` for the exact names.
