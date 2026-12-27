# GitHub integration

[← integrations scan](../INTEGRATIONS.md)

Official documentation read: <https://docs.github.com/en/rest> at 2026-12-26 23:49:00 PST (America/Los_Angeles). HTTP 200, 425739 bytes.

SHA-256: `94b70869c917cc5c9df1669e063bc1ac4052771bc61894cdbbed20f4b39500ea`.

## Status

- Status: **CONNECTED_NEW_CLIENT**.
- Exact env names: `GITHUB_TOKEN`.

## Capability

Read repository files and commit content for docs checks and audit trails.

## Money impact

None directly. Keeps docs and code facts fresh.

## Where implemented

`src/integrations.ts` (`githubReadFile`); `tests/integrations.test.ts`; `scripts/integrations-status.ts`.

## What still needs Chenzo

Nothing for read-only use. A push, write or workflow change stays Chenzo's decision.

## Facts from the official page

- Page title: GitHub REST API documentation - GitHub Docs.
- The REST API base is `https://api.github.com`; the contents endpoint reads one repository file at `/repos/{owner}/{repo}/contents/{path}`.
- The client sends `Authorization: Bearer <GITHUB_TOKEN>`, `Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`.
- The file payload is base64 under `content` with its blob `sha`; a directory or non-file path returns no base64 content and is FAILED.
