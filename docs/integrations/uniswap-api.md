# Uniswap API integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.uniswap.org/docs/api/overview> at 2026-12-26 23:49:26 PST (America/Los_Angeles). HTTP 200, 309356 bytes.

SHA-256: not recorded in this pass (HTTP 200 body read).

FAILED page note: The URL `https://docs.uniswap.org/contracts/v4/guides/trading-api` returned HTTP 404 at 2026-12-26 23:49:04 PST and `https://developers.uniswap.org/docs/api/trading-api` returned HTTP 404 at 2026-12-26 23:49:15 PST. The overview page below returned HTTP 200 at 2026-12-26 23:49:26 PST.

## Status

- Status: **CONNECTED_NEEDS_KEY**.
- Exact env names: `UNISWAP_API_KEY`.

## Capability

Read-only quote comparison and approval check.

## Money impact

Quote comparison only until a same-block quote beats the on-chain path; no execution code builds a swap from it.

## Where implemented

`cloud-brain/src/providers.ts` (`/api/quote/uniswap`); loud refusal in `src/integrations.ts`.

## What still needs Chenzo

Save `UNISWAP_API_KEY` in project Secrets, then compare a same-block quote against the on-chain Quoter.

## Facts from the official page

- Page title: Swapping via the Uniswap API | Uniswap Developers.
- The Trading API gateway is `https://trade-api.gateway.uniswap.org/v1` with `/quote` for a swap quote and `/check_approval` for an approval check.
- Keeper swaps use the on-chain Uniswap V3 Quoter and router, not this API; the Cloud Brain route `/api/quote/uniswap` is read-only.
