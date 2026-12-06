# Strict mode

Strict mode is the answer to one question: **can this system fail without
telling anyone?** Here, no.

It is not an attitude. It is a file of numbers (`strictness.json`), a checker
(`npm run check:strict`), and the fatal path in `src/fatal.ts`, and it runs in
`npm run verify` on every push. A change that introduces a swallowed error fails
the build; it does not wait for an incident.

## The definition of "no silent error"

An error is one of exactly three things:

1. **Propagated** — the `catch` rethrows, or there is no `catch` and it reaches
   the process-level handler.
2. **Recorded** — the `catch` writes a log line, an audit event, a `check()`
   result, a row with a `note`, or another record a person can find later.
3. **Reviewed** — the `catch` carries `// strict: <reason>` in the file, saying
   what is deliberately degraded and why. Every one of those is counted in
   `strictness.json`, so adding a new one is a visible change to a reviewed file.

Anything else is a violation and fails `npm run verify`.

## The rules, and what each one catches

| Rule | Policy field | What it stops |
| --- | --- | --- |
| A catch records, rethrows, or states why | `catchesWithoutRecord: 0` | The one place an error disappears without trace |
| No suppression comments | `suppressions: 0` | `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `ts-nocheck` hiding a failure from the compiler |
| No TODO markers | `todoMarkers: 0` | Work promised in a comment instead of done or tracked |
| No `any` in the money path | `anyInSource: 0` | An untyped value reaching arithmetic or a contract call |
| No `as unknown as` in the money path | `unknownCastsInSource: 0` | A cast that asserts a shape nobody checked |
| No new `as unknown as` in tests | `testDoubles: 4` | Test doubles for viem types, counted so a fifth cannot appear quietly |
| Only the entry point ends the process | `processExitOutsideEntrypoint: 0` | A library killing the process before its caller can record the failure |
| Fatal handlers are installed | `requireFatalHandlers: true` | An uncaught crash that stops a keeper with no record |
| A fatal error is audited | `requireAuditOnFatal: true` | A crash nobody can prove happened |
| A fatal error halts | `requireHaltOnFatal: true` | A crash loop that restarts into a half-known state |
| A fatal error alerts | `requireAlertOnFatal: true` | A crash only visible to whoever reads the logs |
| The alert cannot hold the process open | `alertTimeoutMs: 5000` | A dead network keeping a crashed keeper alive |
| Reviewed degradations are counted | `reviewedDegradations: 37` | A new silent fallback arriving under cover of the existing ones |

Every field is read from `strictness.json` by `scripts/strict-check.mjs`, and the
checker compares it with the tree. The numbers are not documentation: change one
without changing the code (or the reverse) and the build fails.

## The fatal path

An uncaught exception or an unhandled rejection used to stop the process and
nothing else. Now, in order, and each step best-effort so a failure in one does
not skip the rest:

1. **log** the first line of the error;
2. **audit** `{event: "fatal", kind, error}` onto the hash chain;
3. **halt** the policy state with the reason, so the next start refuses to run
   blind and says why;
4. **alert** on the configured channel, bounded by `alertTimeoutMs`;
5. **exit 1**, always.

A *startup* refusal (bad config, wrong chain, unreadable state) takes the same
path but does **not** persist a halt: the operator fixes the cause and restarts,
instead of having to clear a halt that the failed start created.

A second failure while the first is being handled exits immediately — a crash
loop must not spend five seconds refusing to die.

## Fail closed at the edges

Strict mode is the general rule; the money edges already had specific ones, and
they are unchanged:

| Edge | Behaviour when it cannot be read |
| --- | --- |
| Gas price | The tick acts on **nothing**; logs and audits `gas_unavailable` and alerts. A zero fallback would pass every fee ceiling and inflate profit |
| Borrower index | Refuses to start when the first scan fails or returns empty — an empty index looks exactly like "no liquidations" |
| Payout | A send with no `Liquidated` event is a failed verification, not a success with missing metadata |
| Sanctions | Policy on with no list refuses to start; it never falls back to "nobody is sanctioned" |
| Funding | Below the floor, preflight and the keeper refuse; they never send with a thin balance |
| Deploy | Signs only if the signer is `OWNER_ADDRESS`, the chain is 8453, and the balance covers the buffered cost |

## What strict mode does not claim

It cannot make a market produce liquidations, an RPC stay up, or a wallet stay
funded. It claims something narrower and enforceable: **when any of those fails,
the failure is recorded, alerted and halting — never absorbed.**

That distinction is the whole policy. "No silent errors" is a property of this
code and is checked on every commit. "No errors" is not a property any system can
have, and a policy that promised it would be the first silent lie in the repo.

## Changing it

1. Change the code and the policy field together.
2. Run `npm run check:strict`.
3. Add an incident entry if the change came from a defect (`docs/INCIDENTS.md`).

The checker runs inside `npm run verify`, so a violation cannot be merged green.
