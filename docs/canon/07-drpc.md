# dRPC canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## D01 — https://drpc.org/docs/gettingstarted/firstrequest

- Requested URL: <https://drpc.org/docs/gettingstarted/firstrequest>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 65248 bytes, SHA-256 `f5c269454cb5c57f36a8a340fc7bcd7161ce9c1af940d7aeb4a84789a5ee20d6`
- Claims:
  - `D01-1` (STATED): dRPC endpoint format https://lb.drpc.live/{network}/{YOUR-DRPC-KEY}; authentication by URL dkey and network or by Drpc-Key HTTP header; standard JSON-RPC; no numeric rate limit on this page

## D02 — https://drpc.org/docs/howitworks/ratelimiting

- Requested URL: <https://drpc.org/docs/howitworks/ratelimiting>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 48384 bytes, SHA-256 `3af72fb6bd8ce2f5809d9d679cbc56b1bdbca2101555ed5e497b5a43eeb340b7`
- Claims:
  - `D02-1` (STATED): dRPC rate limits: Free tier 25 RPS under normal conditions; Pay as You Go 100 RPS for accounts created after October 19, 2026; Pro 300 RPS; Scale 600 RPS; Enterprise custom
  - `D02-2` (STATED): Free tier includes 50 million Compute Units (CU) per 30-day period resetting every 30 days from registration; minimum cost per call is 10 CU when rate limiting, while some methods cost 0 CU such as eth_chainId
  - `D02-3` (STATED): Maximum timeout is 2 seconds; log limit is 10,000 entries; batch requests are limited to 3 items; filter methods are disabled by default

## D03 — https://drpc.org/docs/pricing/plans

- Requested URL: <https://drpc.org/docs/pricing/plans>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 67658 bytes, SHA-256 `3cadb24ad1ba6b6c0c7bb2149a92dc8050880e2f023d7160015cabbace5dc240`
- Claims:
  - `D03-1` (STATED): dRPC plans: Free $0 (50M CU/month, 25 RPS, public nodes); Pay as You Go $6 per 1M requests (100 RPS); Pro $49/month (163M CU, 300 RPS); Scale $199/month (664M CU, 600 RPS); Enterprise custom
  - `D03-2` (STATED): Billing renews on the 1st of each month and the first month is prorated; batch calls count each request; Multi-Chain request costs 20 CU on Pay as You Go, 16 CU Pro, 14 CU Scale; Solana request 20 CU, 13 CU Pro, 13 CU Scale

## D04 — https://drpc.org/docs/howitworks/archive-nodes

- Requested URL: <https://drpc.org/docs/howitworks/archive-nodes>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 52866 bytes, SHA-256 `5d6807e35ebba86ceddfc9543a2f51210c93b457a44e428208c544e46a92c9b1`
- Claims:
  - `D04-1` (STATED): dRPC archive nodes page: full nodes store current state plus the most recent 128 blocks; archive nodes retain full blockchain history
