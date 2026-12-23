# API clients and capability closure

This page records how each API capability in section A of the 2026-12-21
inventory is now used, or why it is marked FAILED. All network shapes were read
on 2026-12-21. No live paid call was made and no key value is printed.

## Used in the codebase

All clients are in `src/api-clients.ts`; each takes an injectable `fetch` so the
tests in `tests/api-clients.test.ts` never touch the network. That suite passes
11 of 11 cases.

| API | Capability | Code | Endpoint shape and source |
| --- | --- | --- | --- |
| 1inch API | Quote | `oneInchQuote` | `GET https://api.1inch.com/swap/v6.1/{chainId}/quote?src&dst&amount`, Bearer `ONEINCH_API_KEY`; source <https://business.1inch.com/portal/documentation/apis/swap> |
| 1inch API | Spot price | `oneInchSpotPrice` | `POST https://api.1inch.com/price/v1.1/{chainId}` with body `{tokens:[...]}`; source <https://business.1inch.com/portal/documentation/apis/spot-price> |
| 1inch API | Swap | `oneInchSwap` | `GET https://api.1inch.com/swap/v6.1/{chainId}/swap?src&dst&amount&from&slippage`; builds calldata only and never sends |
| Etherscan V2 | Source fetch | `etherscanSource` | `module=contract&action=getsourcecode`; source <https://docs.etherscan.io/etherscan-v2> |
| Etherscan V2 | Transaction lookup | `etherscanTxList` | `module=account&action=txlist` |
| Etherscan V2 | Log lookup | `etherscanLogs` | `module=logs&action=getLogs`; an empty "No records found" answer becomes `[]` |
| Chainlink | Price and staleness | `readChainlinkFeed`, `chainlinkGapBps` | `latestRoundData()` and `decimals()`; stale when `updatedAt` is zero or older than `maxAgeSeconds`; gap in bps to the Aave oracle price |
| Jupiter | Solana quote | `jupiterQuote` | `GET https://lite-api.jup.ag/swap/v1/quote?inputMint&outputMint&amount&slippageBps` with a raw integer amount; source <https://dev.jup.ag/docs/swap-api/get-quote> |
| Default RPC hosts | Fallback order | `src/config.ts`, `src/chains.ts` | Base defaults hold Blockmachine, dRPC, Tatum, Blockreq, Tenderly, PublicNode and Daybreak; mainnet holds Tenderly, dRPC, Flashbots, PublicNode and Blocktailor; `src/chain.ts` keeps rate pacing and cooldown |
| Alchemy / QuickNode | RPC endpoints | `src/config.ts` | `BASE_RPC_URL`, `RPC_URL` or `RPC_URLS` selects the endpoint; fallback and pacing are the same path as the public hosts |
| Cloudflare relay | Health and errors routes | `relayFetch` in `deploy/relay/keeper-webhook.js` | `GET /status` returns a read-only health JSON; `POST /keeper` keeps the report handler; `GET /errors` uses the read-only errors handler in `deploy/relay/errors-route.js`; any other route is a named 404 |
| Basescan pages | Links | `src/playbooks.ts`, Etherscan V2 client | Link templates and the Etherscan V2 reads use the same explorer family |

## Marked FAILED

| API | Capability | Reason |
| --- | --- | --- |
| NodeCloud API | NOT RECORDED | No NodeCloud document exists in the repo and no provider product with that exact name can be identified. No shape was guessed. |
| NodeCore API | NOT RECORDED | No NodeCore document exists in the repo and no provider product with that exact name can be identified. No shape was guessed. |
| Render API / hosting | Any capability | No Render service id and no `CLOUDFLARE_TOKEN` exist in the repo and deployment uses the phone and Cloudflare Workers. Public API docs: <https://api-docs.render.com/reference/introduction> (read 2026-12-21). No call was added without a service id. |
| Base explorer/status API | Status page and device report | `scripts/status.mjs` must stay deterministic offline for `check:status`, and no explorer key is present. The status page still reads repo files only. Needs `ETHERSCAN_API_KEY` (one Etherscan V2 key for chain 8453 and 42161) and a decision to allow network reads. |

The FAILED rows are also recorded in `src/api-clients.ts` as `UNWIRED_APIS` and in
`data/codebase-inventory-2026-12-21.json`.
