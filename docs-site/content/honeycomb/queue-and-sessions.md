## The execution queue

`docs/QUEUE.md` is built from `config/queue/`. A row moves only with evidence: a commit sha, a test count or a fact read from the database. A memory of doing it does not count. No row is deleted. (Source: `vinnieboy707/honeycomb` `docs/QUEUE.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## Rule that keeps it true

1. Nothing runs by itself. No background worker or 24/7 loop exists yet (Q-014).
2. A row moves only with evidence.
3. No row is deleted.
4. At most one row is next.
5. A blocked row names the person and the question.
6. `python3 scripts/check_queue.py` checks all of the above and fails on a broken state word, a missing or doubled next row, a done row with no evidence or a blocked row that does not name the owner.

(Source: `docs/QUEUE.md`, read 2026-12-25 22:06 PST.)

## Open rows that matter

| ID | State | What it needs | Source |
| --- | --- | --- | --- |
| Q-008 | Blocked | The owner sets the first real secret value by hand as the service role | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-014 | Queued | Run `python3 -m honeycomb.maintenance check` on a systemd timer; the command exists, the unit does not | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-034 | Open | A signed handoff from dispatch to the keeper and an executor, so a passed vote can become an execution | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-036 | Blocked | The owner sets `SUPABASE_URL` and `SUPABASE_SECRET_KEY` on the machine that runs the chain | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| Q-045 | Blocked | The owner clears the failed GitHub payment or spending limit so a job can start | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |

## Sessions

A session is not a chat turn. A session ends when its exit gate is true: every gate item is checked against evidence, and a false item keeps the session open. (Source: `docs/SESSIONS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

The sessions run in order S-00 to S-14: vocabulary, CELL VP, Supabase, GitHub, component watch, components in CI, vote gate, rules, strict loop, first secret, Base hunter and simulator, Arbitrum, Solana, cutover, and keeping the loop honest. A session may start only when the row above is complete or VP records a written reason it does not apply. (Source: `docs/SESSIONS.md`, read 2026-12-25 22:06 PST.)

## Checks

| Command | What it checks | Source |
| --- | --- | --- |
| `python3 scripts/check_queue.py` | Queue states, next count, evidence and blocked owners | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
| `python3 scripts/check_governance.py` | Banned words, sessions with gates and the component matrix | `docs/SESSIONS.md`, `scripts/check_governance.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/render_docs.py render` | Regenerates rendered docs from `config/queue/` | `docs/QUEUE.md`, read 2026-12-25 22:06 PST |
