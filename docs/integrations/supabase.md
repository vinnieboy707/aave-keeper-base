# Supabase integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://supabase.com/docs/guides/api> at 2026-12-26 23:49:05 PST (America/Los_Angeles). HTTP 200, 144089 bytes.

SHA-256: `1b0889cb5bc8e527b848807af79a3c280d51a99784a534f7f16241f846278f4e`.

FAILED page note: The 2026-12-23 2:23 PM PST live test and the 2026-12-26 23:19 PST workspace read found the Supabase names missing; the connected app handle is ref cgahfflzotplqsanetbb and no key value is stored in the repo.

## Status

- Status: **CONNECTED_NEEDS_KEY**.
- Exact env names: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

## Capability

Shared PostgREST ledger, memory and council trade approval rows.

## Money impact

The live council approval gate reads a Supabase trade row; missing config refuses every live send with S3_COUNCIL_CONFIG.

## Where implemented

`src/supabase.ts` (loud refusal in `supabaseConfig`); `src/integrations.ts` (`requireEnvName`); `cloud-brain` memory.

## What still needs Chenzo

Save `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in project Secrets and pass a council trade proposal. No write without his word.

## Facts from the official page

- Page title: Data REST API | Supabase Docs.
- The PostgREST base is `https://<project_ref>.supabase.co/rest/v1/`.
- The keeper schema is selected with `Content-Profile: keeper` for writes and `Accept-Profile: keeper` for reads (`src/supabase.ts`).
