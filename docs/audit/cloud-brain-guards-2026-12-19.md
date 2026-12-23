# Cloud Brain money and key guard audit — 2026-12-19

Audit read time: **2026-12-19 03:52 PST / 2026-12-19T11:52:27Z** (America/Los_Angeles).
Source: `vinnieboy707/aave-keeper-base` fresh `origin/main` at
`83905930d02005b63afbbe23e67328d48b209c08`, fetched and checked out locally on
2026-12-19 03:44 PST. All line numbers and results below come from that tree.

This was a read-only audit: no deploy, no database write, no transaction, no
key read or print. Tests and red proofs ran on the local tree and a scratch copy
(`.scratch-red-proof/cloud-brain`, removed after the proof). Fake sentinel
strings were used for the leak check; no real key was used.

## 1. Every database write and outside call in `cloud-brain/src/`

Source: `code_search` over `cloud-brain/src` at read time
2026-12-19 03:52 PST. There are 14 `fetch`/storage-write call sites in `src`.

### Database writes

| Where | What it writes | Trigger / guard | Read time |
| --- | --- | --- | --- |
| `src/memory.ts:147` `createSupabaseMemory().write` | POST `${SUPABASE_URL}/rest/v1/brain_memory?on_conflict=dedupe_key` | `assertWritableTable(MEMORY_TABLE)` runs first. `MEMORY_TABLE` is the only writable table. Missing `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_KEY` returns `FAILED` and makes no fetch. Called by `BrainEngine.mirrorMemory` (`src/brain.ts:64-68`) from `ingestSnapshot`, `tick`, `remember`, `recordFix`, `setRateLimit`. | 2026-12-19 03:52 PST |
| `src/memory.ts:103` `LocalMemory.write` | Durable Object storage key `memory:<kind>` | Local Cloudflare DO storage, not external. Called by `mirrorMemory`. | 2026-12-19 03:52 PST |
| `src/brain.ts:59` `BrainEngine.save` | Durable Object storage key `state` | Local Cloudflare DO storage, not external. Called on every state change. | 2026-12-19 03:52 PST |

No code path writes a money table. `queue_rows`, `chain_trade_intents`,
`fee_ledger`, and `council_proposals` (`src/memory.ts:18-23`) are read-only:
`readTable` issues only `GET` (`src/memory.ts:169`), used by
`readMoneyStatus` (`src/watch.ts:251`). No `DELETE`, `PATCH`, or second `POST`
target exists in `src/`.

### Outside service calls

| Service | Call | Where | Trigger | Credential in flight | Read time |
| --- | --- | --- | --- | --- | --- |
| Gemini | POST `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `src/gemini.ts:80-81` | `draft_patch` tool, `runSelfHeal` | `x-goog-api-key` header (not in URL) | 2026-12-19 03:52 PST |
| OpenRouter (optional 2nd fallback) | POST `https://openrouter.ai/api/v1/chat/completions` | `src/gemini.ts:103` | when `OPENROUTER_API_KEY` is set and Gemini fails or is unset | `Authorization: Bearer` header | 2026-12-19 03:52 PST |
| GitHub contents | GET `https://api.github.com/repos/{repo}/contents/{path}?ref={ref}` | `src/github.ts:37` | `read_repo_file` tool | `Authorization: Bearer` header | 2026-12-19 03:52 PST |
| GitHub Actions | POST `https://api.github.com/repos/{repo}/actions/workflows/{workflow}/dispatches` | `src/github.ts:62` | `self_heal` tool (`self-heal.yml`), `run_checks` tool (`verify.yml`) | `Authorization: Bearer` header | 2026-12-19 03:52 PST |
| Supabase REST read | GET `${SUPABASE_URL}/rest/v1/{table}?select=*&limit={limit}` | `src/memory.ts:169` via `src/watch.ts:251` | `read_money_status` tool and every `tick` | `apikey` and `Authorization: Bearer` headers | 2026-12-19 03:52 PST |
| Watch snapshot URL | GET `WATCH_SOURCE_URL` | `src/watch.ts:142` | `tick` / `foresight_tick` | none | 2026-12-19 03:52 PST |
| Ethereum JSON-RPC | POST `ETH_RPC_URL` (default `https://ethereum-rpc.publicnode.com`), `eth_call` to Aave V3 Pool mainnet | `src/watch.ts:192` | `tick` / `foresight_tick` when `WATCH_ACCOUNTS` is set | none | 2026-12-19 03:52 PST |
| ntfy | POST `${NTFY_URL}/{topic}` (default `https://ntfy.sh/<topic>`; old public value removed under R-SEC-5) | `src/alerts.ts:29-31` | `tick` failed read / missed profit, `send_alert` tool | none; topic is a public default in `wrangler.toml`, not a key | 2026-12-19 03:52 PST |

Entry points in `src/worker.ts`: `/mcp` (POST, bearer auth), `/fix-report`
(POST, bearer auth), `/status` and `/api/status` (GET, public by design),
`/_cron` (POST, **no auth** — see finding 4), and the 15-minute scheduled
handler (calls `/_cron` internally).

Outside `src/`: `scripts/deploy.ts` calls `api.cloudflare.com` and `wrangler`
(not run); `scripts/self-heal.ts` runs git, the check shell command, and the
model draft (not run).

## 2. Guard proof and scratch red proof

Baseline on fresh main `8390593` after `npm ci`:
`npm run brain:typecheck` exit 0; `npm run brain:test` 44 tests, 44 pass,
0 fail, 0 cancelled, 0 skipped (read at 2026-12-19 03:48 PST).

Scratch red proof: `node .scratch-red-proof/red-proof.mjs` exit 0, at
2026-12-19 03:50 PST. Each guard was broken in
`.scratch-red-proof/cloud-brain`, the named test file was run, then the file
was restored from backup. All 5 cases: test exit 1, the named test failed, and
the restored file sha256 equalled the original sha256. The real `cloud-brain/`
tree stayed clean (`git diff --stat -- cloud-brain` empty, final check at
2026-12-19 03:52 PST).

| Guard | Code and test that covers it | Red proof result (scratch copy) | Read time |
| --- | --- | --- | --- |
| Money table write refused with `MONEY_TABLE_WRITE_REFUSED` (403) | `assertWritableTable` `src/memory.ts:33-41`; `cloud-brain/test/05-memory.test.ts` → `money tables can never be written; only brain_memory is writable` (loops all 4 money tables) | Broke `if (MONEY_TABLES.has(table))` → `if (false)`; test file exit 1; named test failed; restored sha256 `18f136ef…` matched. PASS. | 2026-12-19 03:50 PST |
| Missing `GEMINI_API_KEY` → `GEMINI_API_KEY_MISSING` (503) | `draftPatch` `src/gemini.ts:65-74`; `cloud-brain/test/02-gemini.test.ts` → `missing GEMINI_API_KEY is a loud refusal and makes no network call` (also `MCP draft_patch with no key returns an isError result with GEMINI_API_KEY_MISSING`) | Broke `if (providers.length === 0)` → `if (false)`; test file exit 1; both named tests failed; restored sha256 `bb8c792b…` matched. PASS. | 2026-12-19 03:50 PST |
| Missing `BRAIN_TOKEN` → 503 `BRAIN_TOKEN_MISSING` | `authorize` `src/auth.ts:26-34`; `cloud-brain/test/01-auth-and-mcp.test.ts` → `missing BRAIN_TOKEN secret is a loud 503 refusal` | Broke `if (!expected || expected.trim() === '')` → `if (false)`; test file exit 1; named test failed; restored sha256 `b67ff293…` matched. PASS. | 2026-12-19 03:50 PST |
| Bad `BRAIN_TOKEN` → 401 `AUTH_INVALID` | `authorize` constant-time compare `src/auth.ts:47-53`; `cloud-brain/test/01-auth-and-mcp.test.ts` → `wrong bearer token is a loud 401 refusal` | Broke `if (!constantTimeEqual(supplied, expected))` → `if (false)`; test file exit 1; named test failed; restored sha256 `b67ff293…` matched. PASS. | 2026-12-19 03:50 PST |
| Missing `Authorization: Bearer` header → 401 `AUTH_REQUIRED` (extra) | `authorize` `src/auth.ts:35-43`; `cloud-brain/test/01-auth-and-mcp.test.ts` → `missing bearer header is a loud 401 refusal` | Broke `if (!header.startsWith('Bearer '))` → `if (false)`; test file exit 1; named test failed; restored sha256 `b67ff293…` matched. PASS. | 2026-12-19 03:50 PST |

Exact scope of `GEMINI_API_KEY_MISSING`: with `OPENROUTER_API_KEY` set and
`GEMINI_API_KEY` unset, `fallbackProviders` returns `['openrouter']`, so the
code tries OpenRouter and does not raise `GEMINI_API_KEY_MISSING`. The test
passes `{}` (both fallback keys absent). The README sentence "Missing
`GEMINI_API_KEY` gives 503" is true only when no other fallback key is set.

## 3. Secret value check: logs and ntfy

Source: code read and sentinel run at 2026-12-19 03:52 PST.

- `cloud-brain/src/` has no `console.*` calls and no `process.env` reads; env
  arrives as the Worker `env` argument. Confirmed by code search over
  `cloud-brain/src` at 2026-12-19 03:52 PST.
- Worker-generated ntfy calls are only `src/brain.ts:145` (watch read failed:
  error, source, readAt), `src/brain.ts:158` (missed profit: address, net USD,
  reason, health, source, readAt), and `src/tools.ts:173` (`send_alert` tool:
  caller-supplied title/message, requires `BRAIN_TOKEN` auth). None reads a
  secret env value.
- `scripts/deploy.ts` scrubs every printed line through `redactSecrets` for
  `CLOUDFLARE_TOKEN`, `CLOUDFLARE_API_TOKEN`, the four required Worker secrets,
  and `OPENROUTER_API_KEY`; secrets go to `wrangler secret bulk` over stdin,
  not disk. Test `cloud-brain/test/08-deploy-check.test.ts` →
  `account picker accepts only one account; redaction removes every secret value`
  passed in the 44-test baseline at 2026-12-19 03:48 PST.
- Sentinel check: `node --import tsx .scratch-red-proof/secret-leak-check.mjs`
  exit 0, at 2026-12-19 03:51 PST. Fake sentinel values for `BRAIN_TOKEN`,
  `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GITHUB_TOKEN`, and
  `SUPABASE_SERVICE_ROLE_KEY` were placed in env. Ran a failed-watch tick and a
  missed-profit tick. Result: **0 sentinel hits** in ntfy URL/headers/body,
  `/api/status` JSON, status HTML, tick result, stored DO state, and captured
  console lines (0 console lines captured). The missed-profit ntfy body did
  contain `missed $22.00`, so the alert path really ran.

### Open findings (reported loudly; not fixed in this read-only audit)

1. **`WATCH_SOURCE_URL` is echoed in full.** `src/watch.ts:140` sets
   `source = watch_url:${url}`. That string goes into the failed-watch ntfy
   message (`src/brain.ts:145`), `tick` result, `/status`, and `/api/status`.
   Proved with a sentinel token in the URL query: present in ntfy, status HTML,
   and status JSON (2026-12-19 03:51 PST). If the watch URL carries a token, the
   token reaches ntfy. Action: use the URL origin without query/userinfo in
   `source`, or keep tokens out of `WATCH_SOURCE_URL`.
2. **`ETH_RPC_URL` host is echoed in `source`.** `src/watch.ts:176-183` keeps
   `new URL(rpc).host`, which goes into the failed-watch ntfy message. A
   sentinel key in the hostname leaked into ntfy (lowercased host); a sentinel
   key in the path did not leak (2026-12-19 03:51 PST). Action: do not put keys
   in the RPC hostname, or redact the host before setting `source`.
3. **Upstream error bodies are not scrubbed in Worker error paths.** Gemini,
   OpenRouter, Supabase, GitHub, and watch RPC response snippets are put into
   error messages without `redactSecrets`. A fake Gemini 500 body echoing the
   `GEMINI_API_KEY` sentinel appeared in the MCP error text and `/api/status`
   JSON (`rateLimit.message`); it did not appear in ntfy, logs, or status HTML
   (2026-12-19 03:51 PST). Action: scrub named secret values from upstream error
   text before storing or returning it. `scripts/self-heal.ts` also prints raw
   error and clone output and has no redaction; do not pass a credentialed
   `--repo` URL.
4. **`POST /_cron` has no auth guard.** `src/worker.ts:56-59` routes `/_cron`
   straight to `engine.tick({ alert: true })` with no `authorize` call. Anyone
   who can reach the Worker URL can trigger watch reads, money-table GETs,
   `brain_memory` mirror writes, and ntfy alerts. It cannot write a money table.
   Action: require `BRAIN_TOKEN` (or make it reachable only by the scheduled
   handler) before deploy. Not tested against a live Worker; no deploy was run.

## Fix record (2026-12-19)

- Finding 1 — FIXED in `477990b`: `WATCH_SOURCE_URL` source is now `watch_url:<host only>` via `hostOnly` (`cloud-brain/src/redact.ts`), so userinfo, path, query and fragment never reach storage, return, ntfy or status; snapshot-supplied sources are sanitized too. Proof: `cloud-brain/test/07-watch-alerts-tick.test.ts` test `watch and RPC sources keep host only; token URLs never reach ntfy, state or status` failed in the scratch copy when `hostOnly(url, env)` was removed and passed in `npm run brain:verify` (57 tests, 19 rules, exit 0, 2026-12-19 05:18:38–05:18:47 PST).
- Finding 2 — FIXED in `477990b`: `ETH_RPC_URL` source is now `aave_v3_mainnet:<host only>` with token-like host labels masked, and RPC error text is redacted. Proof: the same `07-watch-alerts-tick` test failed in the scratch copy when `hostOnly(rpc, env)` was removed and passed in `npm run brain:verify` (57 tests, 19 rules, exit 0, 2026-12-19 05:18:38–05:18:47 PST).
- Finding 3 — FIXED in `477990b`: upstream error text is scrubbed through `redactText`/`redactValue` (`cloud-brain/src/redact.ts`) for Gemini, OpenRouter, Supabase, GitHub, watch RPC, ntfy, MCP, status output, DO state and shared-memory rows; `cloud-brain/scripts/self-heal.ts` redacts clone, check, error and report output and refuses a credentialed `--repo` URL. Proof: `02-gemini.test.ts`, `05-memory.test.ts`, `06-self-heal.test.ts` and `07-watch-alerts-tick.test.ts` redaction tests failed in the scratch copy when the redaction helper was made a no-op and when self-heal CLI output redaction was removed; all passed in `npm run brain:verify` (57 tests, 19 rules, exit 0, 2026-12-19 05:18:38–05:18:47 PST).
- Finding 4 — FIXED in `477990b`: `POST /_cron` uses the same `authorize(request, env.BRAIN_TOKEN)` check, returning 503 `BRAIN_TOKEN_MISSING` when the secret is missing and 401 `AUTH_REQUIRED`/`AUTH_INVALID` when the bearer is missing or wrong; the scheduled handler sends `Authorization: Bearer <BRAIN_TOKEN>` and throws loudly if it is missing. Proof: `cloud-brain/test/01-auth-and-mcp.test.ts` `/cron` tests failed in the scratch copy when the route auth was removed and passed in `npm run brain:verify` (57 tests, 19 rules, exit 0, 2026-12-19 05:18:38–05:18:47 PST).

Scratch proof record: `node .scratch-red-proof/red-proof.mjs` exit 0, 5/5 red proofs passed before 2026-12-19 05:18:38 PST; real mutated files kept their sha256 and the scratch tree was removed. Full `npm test` exit 0 at 2026-12-19 05:22:07–05:24:13 PST: 1834 tests, 1834 pass, 0 fail, 0 cancelled, 0 skipped. No deploy and no real secret were used.

## Summary

- Money-table write guard: **PASS**, red-proven and restored (2026-12-19 03:50 PST).
- Missing `GEMINI_API_KEY` guard: **PASS** for "no fallback key at all",
  red-proven and restored (2026-12-19 03:50 PST); OpenRouter fallback nuance
  is stated above.
- `BRAIN_TOKEN` missing 503 and bad/missing 401 guards: **PASS**, red-proven
  and restored (2026-12-19 03:50 PST).
- Named Worker secrets in logs/ntfy: **PASS** in the tested paths (0 sentinel
  hits, 2026-12-19 03:51 PST).
- Open hardening findings: findings 1-4 above. No code changed, no deploy,
  no key printed.
