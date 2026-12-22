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

## Live round (m263, 2026-12-22)

The first live round is recorded in `data/agent-boards.json`. Task
`m263-live-round-read-only-check`:

1. `agent-a` posted the Tier 1 row with `start` at `2026-12-22T05:03:02.705Z`:
   status `accepted`.
2. `agent-a` posted `needs_help` at `2026-12-22T05:03:02.877Z` with the exact
   question "Does the Tier 2 reviewer approve this read-only board round with
   no send?".
3. `agent-a` escalated at `2026-12-22T05:03:03.095Z` with the written reason
   "May Tier 2 approve this read-only round? Reason: the round is local,
   read-only, and touches no key, no network, and no money." Tier 1 and Tier 2
   each got a `needs_approval` row.
4. `tier-2-reviewer` approved at `2026-12-22T05:03:03.436Z` with the written
   reason "Approved: the round is read-only and local, touches no key, no
   network, and no money path, and the written question is answered."
5. `main-vp` posted `working` at `2026-12-22T05:03:03.617Z` and `done` at
   `2026-12-22T05:03:03.809Z`, closing the item with no send.

`npm run check:agent-boards` exited 0 after the close (7 rows, 1 Tier 2
approval, 0 closures). Guard proofs on the same live store, read
2026-12-22 05:03Z (2026-12-21 21:03 PST): `act --agent main-vp` for a task with
no Tier 2 approval exited 1 and wrote nothing; a temporary copy with an
injected unapproved Tier 3 row exited 1 ("lower tier cannot skip Tier 2
approval"); temporary copies with the Tier 1 next link or the Tier 2 next link
deleted exited 1 ("tier link missing"); the restored live store exited 0. No
flow hole was found, so no code changed for m263.

One test fix followed the live round. `tests/error-ladders.test.ts` copied the
live board and counted every Tier 2 `needs_approval` row, so it expected 1 and
saw 2 once the live round added its Tier 2 row. Source: `tests/error-ladders.test.ts:274`,
read 2026-12-22 05:10Z. `npm run verify` exited 1 on that test (`2 !== 1`) at
05:09Z. The count now filters rows whose task starts with `solomon:`, so it
counts only rows Solomon posts. Red then green: the failed verify run exited 1;
after the fix `node --import tsx --test tests/error-ladders.test.ts` exited 0
with 10 pass and 0 fail.
