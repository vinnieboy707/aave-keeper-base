# Google Analytics integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.google.com/analytics/devguides/reporting/data/v1> at 2026-12-26 23:49:06 PST (America/Los_Angeles). HTTP 200, 144744 bytes.

SHA-256: `f26234ff6b363cff6d234383e2a206e5f3c7ee9f49d4f5b00463ceda6ae168d0`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of docs-site and status page traffic.

## Money impact

None. Traffic does not price a trade.

## Where implemented

Agent app only.

## What still needs Chenzo

A GA property id and key decision before code is written.

## Facts from the official page

- Page title: Google Analytics Data API overview | Google for Developers.
- The Data API runs a report with `POST https://analyticsdata.googleapis.com/v1beta/properties/{propertyId}:runReport`.
