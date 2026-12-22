# Tiered agent boards

One board store, `data/agent-boards.json`, lets agents hand work to each other
and get approvals. `npm run agent:board` (`scripts/agent-board.mjs`) is the only
writer, and `npm run check:agent-boards` (`scripts/check-agent-boards.mjs`) is
the gate inside `npm run verify`.

## The store

Each board has a tier, an id, a name, an overseer and tier links. Each row has
`agent`, `task`, `status`, `message` and `at`; a `needs_help` row also carries
`question` with the exact question. The allowed statuses are `accepted`,
`working`, `needs_help`, `needs_approval`, `done` and `refused`.

| Board | Tier | Overseer | Links |
| --- | --- | --- | --- |
| `tier-1` | 1 | Tier 1 overseer (`tier-1-overseer`) | next: `tier-2` |
| `tier-2` | 2 | Tier 2 reviewer (`tier-2-reviewer`) | previous: `tier-1`, next: `tier-3`, `approvalRequired` |
| `tier-3` | 3 | main VP (`main-vp`) | previous: `tier-2`, sees: `tier-1`, `tier-2`, `tier-3`, `closesRefusals` |

The store also holds Tier 2 `decisions` (`task`, `tier`, `by`, `outcome`,
`reason`, `at`) and Tier 3 `closures` (`task`, `tier`, `by`, `message`, `at`).

## Roles in root AGENTS.md

- **Tier 1 overseer** watches acceptances and blocked items on the Tier 1 board.
- **Tier 2 reviewer** approves or refuses each escalated item with a written reason.
- **main VP** is the Tier 3 overseer: sees every board, every escalation and every refusal, and is the only one that can close a Tier 2 refusal.

## Commands

- `npm run agent:board -- open --tier 1` reads the open items at the start of a task. `--tier 3` shows every board, every Tier 2 decision, every refusal and every closure.
- `npm run agent:board -- start --tier 1 --agent <id> --task <task> --message "<text>"` posts `accepted` on start.
- `npm run agent:board -- needs-help --tier 1 --agent <id> --task <task> --question "<exact question>" --message "<text>"` posts `needs_help` with the exact question.
- `npm run agent:board -- escalate --tier 1 --agent <id> --task <task> --question "<exact question>"` posts `needs_approval` on Tier 1 and the linked Tier 2 escalation row.
- `npm run agent:board -- decide --agent tier-2-reviewer --task <task> --outcome approved|refused --reason "<written reason>"` records the Tier 2 decision. A reason is required.
- `npm run agent:board -- act --agent main-vp --task <task> --status <status> --message "<text>"` posts a Tier 3 action only after an approved Tier 2 decision with a written reason.
- `npm run agent:board -- close-refusal --agent main-vp --task <task> --message "<text>"` closes a Tier 2 refusal. Only the main VP can run it.

A write is validated against the gate rules before it lands. A refused write
prints `FAILED` and exits 1 without changing the store. The store path can be
overridden with `AGENT_BOARDS_FILE` for tests; the default is
`data/agent-boards.json`.

## What the gate fails on

- a tier link is missing: Tier 1 next, Tier 2 previous and next, Tier 3 previous, or Tier 3 `sees` missing a board;
- a tier has no overseer in the store or no overseer role in root `AGENTS.md`;
- a lower tier can skip a Tier 2 approval: a Tier 3 row without an approved Tier 2 decision with a written reason, or a Tier 1 `done`/`refused` row after `needs_approval` without one;
- a Tier 2 decision has no written reason or is made by anyone other than the Tier 2 reviewer;
- a Tier 2 refusal is closed by anyone other than the main VP, or with no Tier 2 refusal first;
- a row lacks `agent`, `task`, `status`, `message` or `at`, or a `needs_help` row has no exact question.

The gate reads only: no key, no network, no money path and no write. The board
store is local and committed; no live Supabase row is written by this feature.
