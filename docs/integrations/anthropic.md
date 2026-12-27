# Anthropic Administrator integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://docs.anthropic.com/en/api/administration-api> at 2026-12-26 23:49:02 PST (America/Los_Angeles). HTTP 200, 1624735 bytes.

SHA-256: `f57d08f07464e686d6ba1bfd2b37ffda94b46d2bc5273ea0bec1986b5e798893`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side admin API for organization members, keys and usage.

## Money impact

None. Never used in a money decision.

## Where implemented

Agent app only; listed in `src/integrations.ts` and `docs/INTEGRATIONS.md`.

## What still needs Chenzo

A decision to add an Anthropic admin key; none is needed for keeper work.

## Facts from the official page

- Page title: Admin API - Claude Platform Docs.
- Admin calls go to `https://api.anthropic.com` with `x-api-key` (for example `GET /v1/organizations/me` and `/v1/organizations/users`).
- No Anthropic runtime env name or keeper code exists.
