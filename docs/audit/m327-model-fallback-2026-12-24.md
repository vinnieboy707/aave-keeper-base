# m327 free model fallback router (2026-12-24)

[Back to docs map](../INDEX.md)

Task m327 adds one model client for the free providers over their
OpenAI-compatible endpoints, in the fixed fallback order OpenRouter, Groq,
Google Gemini, Cloudflare Workers AI and the keyless Pollinations Classic API.
It also adds a status script, an offline check, tests, the red then green proof
and wires the Cloud Brain fallback writer to the shared client. It touches no
money path, no contract, no key file and no deploy gate.

## Fixed order and endpoints

| Order | Provider | Exact env names | Endpoint | Default model |
| --- | --- | --- | --- | --- |
| 1 | OpenRouter | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1/chat/completions` | `openrouter/free` |
| 2 | Groq | `GROQ_API_KEY` | `https://api.groq.com/openai/v1/chat/completions` | `llama-3.3-70b-versatile` |
| 3 | Google Gemini | `GEMINI_API_KEY` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | `gemini-2.0-flash` |
| 4 | Cloudflare Workers AI | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions` | `@cf/meta/llama-3.1-8b-instruct` |
| 5 | Pollinations Classic API (KEYLESS) | none | `https://text.pollinations.ai/openai` | `openai-fast` |

OpenRouter accepts only models ending `:free` plus the `openrouter/free` router;
any other model is refused loudly before a request. All four keyed providers
send the key in the `Authorization: Bearer` header only, never in the URL. The
Cloudflare account id is part of the required endpoint path and is scrubbed from
every row, log line and table.

`src/model-fallback.ts` is pure: built-ins only, no Node import, no ambient
`process.env`. Keys come only from the env object passed in, by exact name.
Wrong spellings and aliases are ignored. Every env value, keyed URL parameter
and Authorization header is scrubbed with `scrubModelValues`.

## Fallback, backoff, loud failures and the keyless last resort

- A missing key marks that provider `OFF` with the missing env name and makes
  no request. Cloudflare is `OFF` with the env name that is missing when either
  of its two names is unset.
- A 429 or 5xx backs off once (250 ms, or `Retry-After` in seconds clamped to
  2,000 ms) and moves to the next provider. No provider is retried; each
  provider is called at most once per `callModel`.
- A 401 or other 4xx does not back off; it is recorded `FAILED` and the next
  provider is tried. A thrown fetch, timeout, unreadable body, non-JSON body and
  empty reply are all `FAILED` with a reason, never an empty success.
- Every failure is logged loudly with provider, model, status and PT time:
  `MODEL PROVIDER FAILED: provider=<id> model=<model> status=<HTTP n|model refused|timeout|network error> at <YYYY-MM-DD HH:MM:SS PST|PDT> PT: <detail>`.
  The same line is stored on the attempt and on a `FAILED` status row.
- Pollinations is `KEYLESS`: no key at all, marked `KEYLESS` in the status
  table, and only the anonymous model `openai-fast` (Nemotron 3.5 Lightning),
  tools allowed. It runs only when `task` is `small-text`; `code-edit` and
  `money-decision` skip it with a named `SKIPPED` attempt and never send a
  request. Its HTTP 404 for another model name is logged like any other
  failure. Recorded live reads at 2026-12-23 14:17 PT
  (`2026-12-23 02:17 PM PST`): `GET https://text.pollinations.ai/models`
  returned the one anonymous model `openai-fast`; `POST` with model `openai`
  returned HTTP 200 and the answer ok; `POST` with model `openai-large`
  returned HTTP 404.

## Cloud Brain wiring

`cloud-brain/src/gemini.ts` `draftPatch` now calls `callModel` with
`task: 'code-edit'` over the shared client. `fallbackProviders` lists the keyed
providers in order (OpenRouter, Groq, Gemini, Cloudflare). The missing-key
refusal stays loud with code `GEMINI_API_KEY_MISSING` and carries no key value.
The protected money-path list, the MCP refusal path and the deploy gate are
unchanged (`REQUIRED_WORKER_SECRETS` stays `BRAIN_TOKEN`, `GEMINI_API_KEY`,
`GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`).

## Status script and offline check

`npm run model:status` (`scripts/model-providers.ts`) loads env layers, reads
the five names through the shared client, probes each provider once and prints
READY, OFF (key missing), FAILED or KEYLESS with its last PT read time, or JSON
with `--json`. It never prints a key value and exits 1 only when a provider is
`FAILED`.

`npm run check:model-fallback` (`scripts/model-fallback-check.ts`, in
`npm run verify`) runs offline with sentinel env values and a stub fetch. It
covers the registry, endpoints, exact env names, wrong spellings, healthy
selection, missing-key OFF, 429/5xx backoff once then next, 401 without
backoff, thrown fetch and empty reply, OpenRouter non-free refusal, Pollinations
KEYLESS small-text-only with tools and loud 404, status rows and table, the
self-tests that fail on a swallowed error or a missing key reported READY, and
static wiring checks. `tests/model-fallback.test.ts` adds 12 focused tests. After the rebase onto m337 the unit tree holds 2,699 registered tests in 241 files.

## Real status of the providers here

`npm run model:status` live output is recorded in the Checks table below. The
four keyed providers are `OFF` in this workspace because the keys are not set
here; Pollinations is probed without a key. No key value was printed.

## Red then green proof

Three in-place breaks of `src/model-fallback.ts` at 2026-12-24
05:50:35-05:50:37 PST, restored byte-identical after each (`cmp` 0, SHA-256
`e4f489cc7de951f86e6f8e1ae92a038ca2f5980b57a6b79b2d4f63a1313eb26f`):

| Break | Red run and exit | Green rerun |
| --- | --- | --- |
| Missing key reported READY: `status: 'OFF'` to `'READY'` in `probeModelProvider` | `npm run check:model-fallback` exit 1 at 05:50:35 PST: `17 problem(s)` including `provider openrouter is READY without its key; expected OFF`; focused test exit 1 (11 pass, 1 fail) | Restored (`cmp` 0); check exit 0 at 05:50:35 PST; focused test exit 0 (12 pass, 0 fail) |
| Swallowed failure log: removed `logError(line);` from `failAttempt` | `npm run check:model-fallback` exit 1 at 05:50:35 PST: `10 problem(s)` including `429 and 503 must log two loud failure lines; got 0` and `OpenRouter 429 was not logged with provider and HTTP status`; focused test exit 1 (8 pass, 4 fail) | Restored (`cmp` 0); check exit 0 at 05:50:36 PST; focused test exit 0 (12 pass, 0 fail) |
| Swapped fallback order: first two entries of `MODEL_PROVIDER_ORDER` exchanged | `npm run check:model-fallback` exit 1 at 05:50:36 PST: `11 problem(s)` including `MODEL_PROVIDER_ORDER [\"groq\",\"openrouter\",...] differs from registry order [...]`; focused test exit 1 (7 pass, 5 fail) | Restored (`cmp` 0); check exit 0 at 05:50:37 PST; focused test exit 0 (12 pass, 0 fail) |

Row added to [docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md) (275 guard
proofs).

## Checks

PT times are America/Los_Angeles. Filled after each command ran.

| Check | Exit | Result |
| --- | --- | --- |
| `npm run model:status` | 0 | PASS at 2026-12-24 05:52:20-05:52:22 PST: `Model providers at 2026-12-24 05:52:20 PST — READY 0, OFF 4, FAILED 0, KEYLESS 1`; OpenRouter, Groq, Gemini and Cloudflare `OFF` (key missing), Pollinations `KEYLESS` live probe replied READY at 05:52:22 PST; no key value printed. Re-run after the wording fix at 2026-12-24 06:03:42-06:03:43 PST: same `READY 0, OFF 4, FAILED 0, KEYLESS 1`, Pollinations live probe KEYLESS READY, no key value printed. |
| `npm run check:model-fallback` | 0 | PASS at 2026-12-24 05:50:37 PST and after the RUNBOOK and docs edits: `model fallback check OK: 5 providers in fixed order OpenRouter -> Groq -> Gemini -> Cloudflare -> Pollinations KEYLESS, exact env names, OFF on missing key, one backoff then next on 429/5xx, loud failure logs with PT time, no retry loop, no key value printed, Cloud Brain wired` |
| `npm run lint` | 0 | PASS at 2026-12-24 05:51:38-05:52:15 PST and again on the rebased tree at 06:26:01 PST: eslint 0 warnings, three tsc projects 0 errors, config-keys OK (53 fields, 237 files), strict OK (37 counted test doubles, 273 reviewed degradations), docs OK (112 documents) |
| `npm test` | 0 | Pre-rebase PASS at 2026-12-24 06:09:27-06:14:10 PST: 2664 tests, 320 suites, 2664 pass, 0 fail. On the rebased tree with m337, `npm test` inside `npm run verify` passed 2699/2699 (0 fail); the standalone rerun at 2026-12-24 06:34:19-06:38:33 PST exited 0: `ℹ tests 2699`, `ℹ suites 320`, `ℹ pass 2699`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`, `ℹ todo 0`, duration 253,546.83 ms. Earlier full run exit 1 at 05:54-06:00 PST exposed two stale-doc guards (RUNBOOK literal Cloudflare account id name and our own check requiring it); fixed and pinned. |
| `npm run verify` | 0 | Pre-rebase PASS at 2026-12-24 06:16:16-06:22:01 PST. Rebased-tree PASS at 2026-12-24 06:26:44-06:32:34 PST (14:26:44-14:32:34 UTC): full chain, including compile:contract, check:contracts, check:contract-address, `npm test` (2699 pass, 0 fail), relay, contracts, brain:test (142 pass, 0 fail), all static gates, integrity (0 dead exports, 0 contradictions) and `check:model-fallback`; tail pass. A first `brain:verify` run before the rebase exited 1 at 06:17 PST on three `cloud-brain/test/06-self-heal.test.ts` cases because its stub still returned the old Gemini native shape; the stub was updated to the OpenAI-compatible shape and `npm run brain:test` then passed 142/142, 0 fail. |
| `npm run check:stats` | 0 | PASS at 2026-12-24 05:52 PST and inside `npm run verify`: 5 rules, 0 failed; unit 2699==2699 declared, 241==241 files; brain 134/16, relay 15/1, contracts 183/16, audit 18/1; criticality declares the same unit count. Re-run on the rebased tree at 2026-12-24 06:26 PST: exit 0, 5 rules, 0 failed |
| `npm run brain:verify` | 0 | PASS at 2026-12-24 06:19:28 PST (pre-rebase) and again on the rebased tree at 06:27:07 PST (14:27:07 UTC): `brain:typecheck`, `brain:test` (142 tests, 142 pass, 0 fail) and `brain:mutation` (`cloud-brain mutation check OK: 34 rules, every one caught by its test`). Earlier run exit 1 at 06:17 PST due to the stale stub in `cloud-brain/test/06-self-heal.test.ts`; fixed and proven by this rerun. |

## Limits and what needs Chenzo

- `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`,
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are not set in this
  workspace. The four keyed providers show `OFF` (key missing) here. Chenzo
  must save the missing keys as project secrets on the host where the model
  chain runs and run `npm run model:status` there for a live READY with PT
  time. Never paste a key in chat.
- No real keyed model call was made here. The READY path is proven with a
  stub fetch and fake env values. Pollinations is probed live without a key.
- The Cloud Brain deploy gate is unchanged and was not run. The Cloud Brain
  keeps its canonical `CLOUDFLARE_ACC_ID`; the model client reads
  `CLOUDFLARE_ACCOUNT_ID` as m327 requires. No deploy ran in this workspace.
- No money path, contract, owner script or key file was changed.
