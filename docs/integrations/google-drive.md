# Google Drive integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.google.com/workspace/drive/api/guides/about-sdk> at 2026-12-26 23:49:03 PST (America/Los_Angeles). HTTP 200, 178746 bytes.

SHA-256: `ff80d1f49da7bb60ae7d06a1acb43460da59e533adc0731e6a854dac0b627a77`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of the shared document archive.

## Money impact

None. Documents are requirements and records, not money inputs.

## Where implemented

Agent app only.

## What still needs Chenzo

Owner reconnect if the working account changes; no runtime key is planned.

## Facts from the official page

- Page title: Google Drive API overview | Google for Developers.
- The Drive API is a REST API under `https://www.googleapis.com/drive/v3` and needs OAuth 2.0.
- The working account is googledrive_monont-penner; its handle is not a secret and no credential is stored in the repo.
