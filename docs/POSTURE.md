# Posture drift monitor and swallowed-error check

Read date: 2026-12-21 PT.

## Posture monitor

`src/posture.ts` holds the pure rules and `scripts/posture.mjs` runs them.

- `npm run check:posture` runs every gate: typecheck, docs, index, policy
  register, vocabulary, header claims, accountability, outcome logs, AI register
  and the swallowed-error check. Run it on a schedule and after each change.
- The score is the number of passed gates. The peak is stored in
  `state/posture.json` (gitignored runtime state).
- Posture can only rise: a score at or above the peak sets a new peak. A score
  below the peak never lowers it.
- A drop records `lastDrop` with the cause, prints `POSTURE DROP: ...` and the
  failed gate ids, and prints the ordered self-repair ladder: stop, inspect,
  restore and prove, recheck, escalate to Chenzo. The command exits 1.
- A merge or deploy that would lower the peak is refused:
  `node scripts/posture.mjs --refuse-lower <projectedScore> --action merge|deploy`
  exits 1 with `REFUSED <action>` when the score is below the peak. The pure
  rule is `refuseIfLower` in `src/posture.ts`.
- A missing or malformed state file is `POSTURE STATE FAILED`, never a silent
  reset to zero.

## Swallowed-error check

`npm run check:swallowed-errors` scans `src/`, `cloud-brain/src/`, `scripts/`
and `deploy/`. It fails on an empty catch, a catch whose body only returns a
silent fallback (`return`, `return undefined/null/false`, `continue`, `break`)
or an empty `.catch(() => {})`. A catch is allowed only when it performs an
action (throw, log, return `FAILED`, alert, record, refuse, exit) or carries an
explicit `strict:` justification in the catch or the three lines before it.

`tests/posture.test.ts` proves the peak rise, the drop alert and ladder, the
merge/deploy refusal, and the swallowed-error detector on red and green
snippets.
