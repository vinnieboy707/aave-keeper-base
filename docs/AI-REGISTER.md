# AI components register

Read date: 2026-12-21 PT. Source: `data/codebase-inventory-2026-12-21.json` group
`AI components` (28 rows), plus the implementation files under `cloud-brain/src`,
`.agents/` and `docs/skills/`. No live Cloud Brain or provider call was made.

Every row is set to strict mode: no silent fallback, a failed read is reported
`FAILED`, no answer is invented, and every output carries its source and a
Pacific read time. A missing key or dependency is a loud refusal.

| ID | Piece | Implementation (file, function) | Knows (data sources) | Can do (tools) | Status |
| --- | --- | --- | --- | --- | --- |
| `ai-components-0538` | `docs/skills/CLOUD-RESOURCES.md` | `docs/skills/CLOUD-RESOURCES.md`, document only, no function | Cloud resource map in the document | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0539` | `docs/skills/R1-money-safe-coding.md` | `docs/skills/R1-money-safe-coding.md`, document only | Safety rules in the document | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0540` | `docs/skills/R2-honeycomb-ops.md` | `docs/skills/R2-honeycomb-ops.md`, document only | Honeycomb operations rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0541` | `docs/skills/R3-keeper-health-and-repair.md` | `docs/skills/R3-keeper-health-and-repair.md`, document only | Keeper health and repair rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0542` | `docs/skills/R4-measured-edge.md` | `docs/skills/R4-measured-edge.md`, document only | Measured edge rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0543` | `docs/skills/R7-profit-and-positions.md` | `docs/skills/R7-profit-and-positions.md`, document only | Profit and position rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0544` | `docs/skills/R8-accuracy-and-persistence.md` | `docs/skills/R8-accuracy-and-persistence.md`, document only | Accuracy and persistence rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0545` | `docs/skills/STRICT-MODE.md` | `docs/skills/STRICT-MODE.md`, document only | Strict-mode rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0546` | `docs/skills/TRIGGERS.md` | `docs/skills/TRIGGERS.md`, document only | Trigger rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0547` | `docs/skills/doc-to-policy.md` | `docs/skills/doc-to-policy.md`, document only | Doc-to-policy rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0548` | `docs/skills/profit-and-positions.md` | `docs/skills/profit-and-positions.md`, document only | Profit and position rules | None; prompt reference only | NEEDS UPGRADE |
| `ai-components-0549` | `.agents/handoff.mjs` | `.agents/handoff.mjs`, CLI `start`, `note`, `add`, `status` | `handoff/log/` files and git state | Writes handoff notes and staged log files | READY |
| `ai-components-0550` | `.agents/config.json` | `.agents/config.json`, config only | Agent and device settings | None | READY |
| `ai-components-0551` | `.agents/mcp.json` | `.agents/mcp.json`, config only | MCP server list | Declares MCP servers; live route not verified | MISCONFIGURED |
| `ai-components-0552` | `.claude/settings.json` | `.claude/settings.json`, config only | Local agent settings | None | READY |
| `ai-components-0553` | Git hooks | `.githooks/commit-msg`, `.githooks/pre-commit`, `.githooks/pre-push` | Staged files, commit message, handoff log | Refuses a commit or push that breaks a guard | READY |
| `ai-components-0554` | Cloud Brain MCP core | `cloud-brain/src/mcp.ts` `handleMcp`; `auth.ts` `authorize`; `tools.ts` `callTool`, `listTools` | MCP request, `BrainEngine` state, configured sources | `tools/list`, `tools/call`; bearer auth | READY |
| `ai-components-0555` | Cloud Brain fallback writer | `cloud-brain/src/gemini.ts` `draftPatch`; uses `OPENROUTER_ENDPOINT` and Gemini endpoint | Prompt, repo file context, `GEMINI_API_KEY` or OpenRouter key | Drafts a patch through Gemini or OpenRouter | MISCONFIGURED |
| `ai-components-0556` | Cloud Brain foresight | `cloud-brain/src/foresight.ts` `applyForesight`, `predictionStats` | Two watch reads, account health rate of change | Stores and scores health-crossing predictions | READY |
| `ai-components-0557` | Cloud Brain shadow ledger | `cloud-brain/src/shadow.ts` read by `brain.ts` `BrainEngine` | Accounts below 1.05 health, bonus, gas, flip cost | Logs missed profit; missing input is FAILED | READY |
| `ai-components-0558` | Cloud Brain shared memory | `cloud-brain/src/memory.ts` `LocalMemory`, `dedupeKey`, `checkBrainMemoryTable` | Supabase `brain_memory`, ref `cgahfflzotplqsanetbb` | Reads and writes memory rows; money tables refused | READY |
| `ai-components-0559` | Cloud Brain self-heal | `cloud-brain/src/self-heal.ts` `runSelfHeal` | Red check output, repo files, draft patch | Reproduce, patch, prove red-to-green, commit | NEEDS UPGRADE |
| `ai-components-0560` | Durable Object, heartbeat and cron | `cloud-brain/src/send-lock.ts` `acquireSendLock`, `releaseSendLock`, `releaseStaleOnAlarm`; `heartbeat.ts`; `cron.ts` `runCronTasks`; `worker.ts` | Durable Object storage, Worker KV, cron expression, heartbeat source | One send lock, 15-minute and hourly cron, heartbeat and relay checks | READY |
| `ai-components-0561` | Deploy check and preflight | `cloud-brain/src/deploy-check.ts`; `preflight.ts` `runPreflight` | Worker env names, `brain_memory` one-row read, watch source | Read-only preflight; names missing variables without values | READY |
| `ai-components-0562` | Ops monitor AI proposal | External ops monitor prompt; no implementation file in this repo | `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` endpoint and monitor inputs | Produces a proposal; this repo does not execute it | READY |
| `ai-components-0563` | Council and votes | Not in this repo; no file or function | None in this repo | None | MISSING |
| `ai-components-0564` | Honeycomb MCP mindstate server | External server; no implementation file in this repo | External mindstate store | External MCP tools | MISSING |
| `ai-components-0565` | Prompt documents and rules | Root `AGENTS.md` and `docs/skills/*` prompt documents | Repo rules and safety curriculum | None; prompt context only | READY |

## Strict-mode checklist for every AI piece

1. No silent fallback: a missing key, source or dependency returns a named
   refusal (`FAILED` in the reason), not an empty draft or a guess.
2. A failed read is `FAILED`. It is never zero, empty or OK.
3. No invented answers: unknown addresses, values and timestamps stay unknown.
4. Every output carries `source` and a Pacific read time (`readAt` / `read_at_pt`).
5. No secret value is printed; redaction is in `cloud-brain/src/redact.ts`.

`tests/ai-register.test.ts` checks every inventory AI id is in this register
and every row has all five columns and a strict-mode statement.
