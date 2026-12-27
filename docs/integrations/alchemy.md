# Alchemy integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://www.alchemy.com/docs> at 2026-12-26 23:49:00 PST (America/Los_Angeles). HTTP 200, 209640 bytes.

SHA-256: `5d4de248984d62de6b92c3f76a31e92f05b5273aba30b1ed7be5734136961502`.

## Status

- Status: **DEAD_REFUSED**.
- Exact env names: `ALCHEMY_API_KEY`.

## Capability

RPC endpoint and enhanced API fallback.

## Money impact

None while refused. RPC failover already uses public hosts.

## Where implemented

`src/api-routes.ts` (dead row); `src/chains.ts` public RPC hosts; registry in `src/integrations.ts`.

## What still needs Chenzo

A fresh live test of a new Alchemy key before the dead flag can change.

## Facts from the official page

- Page title: Alchemy Documentation - Build anything onchain.
- Alchemy offers JSON-RPC endpoints and enhanced APIs; the repo already reads public RPC hosts with no key.
- The Alchemy key was refused in Chenzo's live test at 2026-12-23 2:23 PM PST; `src/api-routes.ts` keeps Alchemy as a dead row with that reason.
