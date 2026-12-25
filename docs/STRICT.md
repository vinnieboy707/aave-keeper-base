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
   what is deliberately degraded and why. The marker counts only when it is
   attached to the handler: inside it, on the line where it ends, or directly
   above it. Every one of those is counted in `strictness.json`, so adding a new
   one is a visible change to a reviewed file.

A `// strict:` marker counts only when it excuses a handler or promise call that does not
record its own failure. A marker on a handler that already records is a redundant marker and
fails the gate, the marker itself is not evidence of recording, and every marker line must sit
on one counted degradation (the marker line count must equal `reviewedDegradations`). Recognized
records include failure-list pushes (`errors`, `failures`, `problems`, `readFailures` and the
like), named failure-state fields (`lastError`, `preflightError`, `configError`, `deployError`,
`keeperSignerError`, `readError`, `failure`, `readFailures` and the like), failure counters,
`noteFailure(`, `lost(`, and explicit `reason:` / `refusal:` result fields. A push into an
unrelated list does not count.

Anything else is a violation and fails `npm run verify`.

## The rules, and what each one catches

| Rule | Policy field | What it stops |
| --- | --- | --- |
| A catch handler records, rethrows, or states why | `catchesWithoutRecord: 0` | The one place an error disappears without trace; the test is the handler text only (the brace-balanced `catch` block or the `.catch(...)` callback body), plus a `// strict:` comment attached to it |
| A catch handler does not return a silent fallback | `silentFallbacks: 0` | A failed read turned into `0`, `0n`, `''`, `undefined` or `false` with no record or marker |
| An un-awaited promise records its failure | `unawaitedPromises: 0` | A `void`-ed promise call or a bare promise call statement (such as `replayPass();`) whose rejection disappears with no `await`, `.catch` record or marker |
| An emit result is checked or recorded | `droppedEmitResults: 0` | A shared-log `emit` result thrown away or assigned to a variable whose `ok` is never checked, without writing a marker |
| No suppression comments | `suppressions: 0` | `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `ts-nocheck` hiding a failure from the compiler |
| No TODO markers | `todoMarkers: 0` | Work promised in a comment instead of done or tracked |
| No `any` in the money path | `anyInSource: 0` | An untyped value reaching arithmetic or a contract call |
| No `as unknown as` in the money path | `unknownCastsInSource: 0` | A cast that asserts a shape nobody checked |
| No new `as unknown as` in tests | `testDoubles: 0` | Test doubles for viem types are gone: tests use the real client and wallet from `src/chain.ts` with typed overrides, and a new unchecked cast fails the gate |
| Only the entry point ends the process | `processExitOutsideEntrypoint: 0` | A library killing the process before its caller can record the failure |
| Fatal handlers are installed | `requireFatalHandlers: true` | An uncaught crash that stops a keeper with no record |
| A fatal error is audited | `requireAuditOnFatal: true` | A crash nobody can prove happened |
| A fatal error halts | `requireHaltOnFatal: true` | A crash loop that restarts into a half-known state |
| A fatal error alerts | `requireAlertOnFatal: true` | A crash only visible to whoever reads the logs |
| The alert cannot hold the process open | `alertTimeoutMs: 5000` | A dead network keeping a crashed keeper alive |
| Reviewed degradations are counted | `reviewedDegradations: 97` | A `// strict: <reason>` marker that does not sit on a counted degradation fails, and the count must equal the markers found |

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

`tests/fatal.test.ts` proves the installed handlers in real child processes: an unhandled
rejection and an uncaught exception must each exit 1 and write exactly one `event: "fatal"`
audit row, a halt reason and a log line. The same suite checks that a removed listener or a
removed audit call fails, that every sink throwing still exits 1, and that the real
`src/index.ts` sink wires `appendAudit`, `halted: true, haltReason` and `process.exit(code)`.
`scripts/strict-check.mjs` separately fails when either listener, the audit/halt/alert call,
the non-zero exit is removed, or `sink.exit(0)` is added.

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

## Two strict modes, not one

JavaScript strict mode and TypeScript's `strict` flag share a word and nothing
else: the first is runtime semantics, the second is compile-time analysis that is
erased from the output.

| Mode | What it enforces | Where it is on |
| --- | --- | --- |
| JavaScript strict mode | assignment to an undeclared name throws, `this` is `undefined` in a plain call, duplicate parameters are a syntax error, `delete` on a binding throws | **Every file, implicitly.** `package.json` sets `"type": "module"` and the compiler emits NodeNext ESM; an ES module is strict by default, so no file carries a `'use strict'` directive and adding one would only be a comment on a guarantee that already holds |
| TypeScript `strict` | `strictNullChecks`, `noImplicitAny`, `strictFunctionTypes`, `strictPropertyInitialization`, `useUnknownInCatchVariables`, and the rest of the family | `tsconfig.json`, inherited by both secondary configs |

Flag beyond `strict: true`, all enforced by `npm run typecheck`:

| Flag | What it caught here |
| --- | --- |
| `noImplicitOverride` | a subclass method silently shadowing its base |
| `noFallthroughCasesInSwitch` | a `case` that ran into the next one |
| `noUncheckedIndexedAccess` | 21 reads where an array or record index could be `undefined`; each now has a real guard or default instead of trusting the index |
| `noImplicitReturns` | nothing today; it keeps a code path from falling off the end |
| `noUnusedLocals` | four dead imports and one unused block read |

### Every config is checked

`npm run typecheck` runs three projects, not one:

| Config | Inputs |
| --- | --- |
| `tsconfig.json` | `src/**` |
| `tsconfig.scripts.json` | `src/**`, `scripts/**` |
| `tsconfig.tests.json` | `src/**`, `tests/**` |

The tests config exists because the suite runs through `tsx`, which transpiles
and never type-checks: a test could reference a property that no longer exists
and still pass at runtime. It now compiles with the same strictness as the code
it exercises.

### Declined, with the reason

| Flag | Errors at decision time | Why not |
| --- | --- | --- |
| `exactOptionalPropertyTypes` | 17 | viem's optional request fields are legitimately `T \| undefined`, and this repo passes `undefined` for "unset" at those boundaries; enabling it would force sentinel objects at every call site for no runtime gain |
| `noPropertyAccessFromIndexSignature` | 178 | a style rule about `env.FOO` versus `env['FOO']`, not a safety rule |
| removing `skipLibCheck` | dependency-only | it suppresses checks inside `node_modules/*.d.ts`; every file this repo owns is checked in full |

References: [TypeScript `strict`](https://www.typescriptlang.org/tsconfig/strict.html),
[Sentry: `use strict`](https://sentry.io/answers/javascript-use-strict/),
[Coder's Block: JavaScript Strict Mode](https://codersblock.com/blog/javascript-strict-mode/),
and Microsoft's [typescript-strict skill](https://github.com/microsoft/typescript-skills/blob/main/plugins/typescript/skills/typescript-strict/SKILL.md).

## Changing it

1. Change the code and the policy field together.
2. Run `npm run check:strict`.
3. Add an incident entry if the change came from a defect (`docs/INCIDENTS.md`).

The checker runs inside `npm run verify`, so a violation cannot be merged green.
