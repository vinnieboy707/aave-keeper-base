# Google Calendar integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://developers.google.com/workspace/calendar/api/guides/overview> at 2026-12-26 23:49:03 PST (America/Los_Angeles). HTTP 200, 158301 bytes.

SHA-256: `95f357234fc9c127fc53367075cbecf13101a2ef0ccf9db3c0e5964e7981e30f`.

## Status

- Status: **CONNECTED_AGENT_ONLY**.
- Exact env names: none.

## Capability

Agent-side read of events and deadlines.

## Money impact

None. Scheduling already runs from repo files.

## Where implemented

Agent app only; schedules in `schedules/`.

## What still needs Chenzo

A decision to add OAuth credentials and sync schedules before code is written.

## Facts from the official page

- Page title: Google Calendar API overview | Google for Developers.
- The Calendar API is a REST API under `https://www.googleapis.com/calendar/v3` and needs OAuth 2.0.
- Keeper schedules live in `schedules/2027-schedule.md` and local job definitions.
