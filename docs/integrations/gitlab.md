# GitLab integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://docs.gitlab.com/api/> at 2026-12-26 23:49:02 PST (America/Los_Angeles). HTTP 200, 26661 bytes.

SHA-256: `3ec146fd16e7d873368f5e51c3916dca66b47c72c203c83a144d85a90dac7cc0`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of projects, issues and pipelines through the connected app.

## Money impact

None. Not on the money path.

## Where implemented

Agent app only; listed in `src/integrations.ts` and `docs/INTEGRATIONS.md`.

## What still needs Chenzo

A decision to add a GitLab key and name a repository to watch before code is written.

## Facts from the official page

- Page title: Extend with GitLab | GitLab Docs.
- GitLab exposes a REST API under `/api/v4` on a GitLab host and a GraphQL API.
- No GitLab key name exists in the keeper env canon or project Secrets.
