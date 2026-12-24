# Etherscan V2 canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## E01 — https://docs.etherscan.io/llms.txt

- Requested URL: <https://docs.etherscan.io/llms.txt>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:59 PST (America/Los_Angeles)
- Raw response: 26232 bytes, SHA-256 `f3b132429764203f2c6b0adb79f53c1a90d6ce4bfbe2a31ddffd1a3ec35ee568`
- Claims:
  - `E01-1` (NOT STATED): Etherscan API llms.txt index lists key setup, first call, rate limits and endpoints; no numeric rate or fee on the index itself

## E02 — https://docs.etherscan.io/etherscan-v2

- Requested URL: <https://docs.etherscan.io/etherscan-v2>
- Final URL after redirect: <https://docs.etherscan.io/introduction>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 125089 bytes, SHA-256 `922235a1304f1df7dadd716ff9c69ea2c2c53a73433d46177bbb98308524523a`
- Claims:
  - `E02-1` (STATED): Etherscan API covers 50+ EVM chains under one key; set chainid to choose one; the same free API key works on every supported chain and some chains need a paid plan

## E03 — https://docs.etherscan.io/endpoint-overview

- Requested URL: <https://docs.etherscan.io/endpoint-overview>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 209461 bytes, SHA-256 `acce1cf4a13f5aa8e5221b8e517bd4dad88a5e61df915b42c63f39006c1823f2`
- Claims:
  - `E03-1` (STATED): Endpoint Overview lists all Etherscan API endpoints grouped by module; one key works across 50+ supported chains; no rate-limit number on this page

## E04 — https://docs.etherscan.io/supported-chains

- Requested URL: <https://docs.etherscan.io/supported-chains>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 144500 bytes, SHA-256 `2f7cc90ef8ef82f6a5a227df4e02ae45bc34230f6175349164a64c0dc4329558`
- Claims:
  - `E04-1` (STATED): Supported chains include Ethereum 1 and Arbitrum One 42161 with free tier available; Base 8453, BNB Smart Chain 56, OP Mainnet 10, Avalanche C-Chain 43114 and Gnosis 100 are paid tier only in the table

## E05 — https://docs.etherscan.io/rate-limits

- Requested URL: <https://docs.etherscan.io/rate-limits>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:58 PST (America/Los_Angeles)
- Raw response: 116994 bytes, SHA-256 `513d0ca0f72d1a61bb7058c8cac391d9be0eb145a04164c371cb6917814b7889`
- Claims:
  - `E05-1` (STATED): Etherscan API limits: Free 3 calls/second up to 100,000 calls/day selected chains only; Lite 5/s 100,000/day; Standard 10/s 200,000/day; Advanced 20/s 500,000/day; Professional 30/s 1,000,000/day; Pro Plus 30/s 1,500,000/day; PRO endpoints are unavailable on Free and Lite and available from Standard up
  - `E05-2` (STATED): Overage is $0.00003 per call ($3 per 100,000 calls); effective November 3, 2026 requests are blocked at the daily limit unless overage is on; overage is off by default on paid plans
