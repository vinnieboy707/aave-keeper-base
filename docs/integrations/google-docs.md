# Google Docs integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.google.com/workspace/docs/api/reference/rest> at 2026-12-26 23:49:14 PST (America/Los_Angeles). HTTP 200, 158278 bytes.

SHA-256: not recorded in this pass (HTTP 200 body read).

FAILED page note: The guide URL `https://developers.google.com/workspace/docs/api/guides` returned HTTP 404 at 2026-12-26 23:49:05 PST; the reference page below returned HTTP 200 at 2026-12-26 23:49:14 PST.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of shared documents for requirements and archives.

## Money impact

None. Requirements come from Chenzo and the repo docs canon.

## Where implemented

Agent app only.

## What still needs Chenzo

Nothing for read-only use; a write stays Chenzo's decision.

## Facts from the official page

- Page title: Google Docs API | Google for Developers.
- The Docs API is a REST API under `https://docs.googleapis.com/v1/documents/{documentId}` and needs OAuth 2.0.
