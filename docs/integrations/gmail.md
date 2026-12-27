# Gmail integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.google.com/workspace/gmail/api/guides> at 2026-12-26 23:49:07 PST (America/Los_Angeles). HTTP 200, 177708 bytes.

SHA-256: `c9756a50373b6afc36ca5ed10bf822703a053f68f839d9cf6fff36356aefd523`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of keeper, alert and exchange mail.

## Money impact

None directly. A missed alert can cost a missed attempt.

## Where implemented

Agent app only; alerts in `src/alerts.ts`.

## What still needs Chenzo

A decision to route alerts through Gmail and an OAuth client id and secret before code is written.

## Facts from the official page

- Page title: Gmail API overview | Google for Developers.
- The Gmail API is a REST API under `https://gmail.googleapis.com` and needs an OAuth 2.0 client and user consent.
- Keeper alerts use `src/alerts.ts` (ntfy, Telegram or webhook), not Gmail.
