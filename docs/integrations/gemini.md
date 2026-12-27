# Gemini integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://ai.google.dev/gemini-api/docs> at 2026-12-26 23:49:01 PST (America/Los_Angeles). HTTP 200, 77037 bytes.

SHA-256: `fbcba65141e955e1d6281a94396803f525219940851596e98086847d9d30b68d`.

## Status

- Status: **CONNECTED_NEEDS_KEY**.
- Exact env names: `GEMINI_API_KEY`.

## Capability

Optional model fallback text and draft.

## Money impact

None for liquidation decisions. Read-only text only; never picks size, destination or send.

## Where implemented

`src/model-fallback.ts`, `src/api-routes.ts`, `cloud-brain/src/gemini.ts`; loud refusal helper in `src/integrations.ts`.

## What still needs Chenzo

Save `GEMINI_API_KEY` in project Secrets if he wants the provider ON.

## Facts from the official page

- Page title: Docs - Gemini API | Google AI Studio.
- REST calls go to `https://generativelanguage.googleapis.com` with the key in the `x-goog-api-key` header.
- `GEMINI_API_KEY` is the third provider in `src/model-fallback.ts` and the Cloud Brain draft path; the 2026-12-23 live test said the Google key is refused.
