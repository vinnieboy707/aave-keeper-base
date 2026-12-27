# Etherscan V2 integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://docs.etherscan.io/etherscan-v2> at 2026-12-26 23:49:07 PST (America/Los_Angeles). HTTP 200, 125089 bytes.

SHA-256: `22f60326c076ce2f9402671b668e12e10a3d9583cd762e41d04349f52d61311b`.

## Status

- Status: **CONNECTED_AND_USED**.
- Exact env names: `ETHERSCAN_API_KEY`.

## Capability

Source verification, transaction and log lookup, history scan fallback.

## Money impact

Read-only proof of transactions, source and logs; never gates a live send.

## Where implemented

`src/api-clients.ts` (`etherscanV2`, `etherscanSource`, `etherscanTxList`, `etherscanLogs`); `scripts/verify-contract.ts`; registry in `src/integrations.ts`.

## What still needs Chenzo

Nothing for reads on the free tier; a paid plan only if Base source verification is wanted.

## Facts from the official page

- Page title: Welcome to the Etherscan API - Etherscan.
- One Etherscan V2 key works across supported chains with the base `https://api.etherscan.io/v2/api` and a `chainid` parameter.
- Free-tier limits and chain coverage are recorded in `docs/canon/06-etherscan.md` and `docs/EXTERNAL-DOCS.md`; Base 8453 source verification is paid-tier only.
