## The one gate

`npm run verify` runs the whole gate in order: types for `src`, `scripts` and `tests`, the contract build, the unit suite, the contract suites, the report tests, the red and empty checks, then config, criticality, strictness, controls, caps, security, ledger, audit-chain, loop, timeline, layout, docs, constants, liquidation, spec and workflow checks. A failure stops the chain with a non-zero exit. (Source: `AGENTS.md`, `package.json`, read 2026-12-25 22:06 PST.)

## Fast checks

| Command | What it checks | Source |
| --- | --- | --- |
| `npm run lint` | The fast subset: types, config, strictness and docs | `AGENTS.md`, read 2026-12-25 22:06 PST |
| `npm run typecheck` | Strict types for `src`, `scripts` and `tests` | `package.json`, read 2026-12-25 22:06 PST |
| `npm run build` | Proves the keeper still emits to `dist/` | `AGENTS.md`, read 2026-12-25 22:06 PST |
| `npm run check:docs` | Docs lint: one H1, no skipped heading, links resolve, commands exist | `scripts/docs-check.mjs`, read 2026-12-25 22:06 PST |
| `npm run check:layout` | Root allowlist, scripts reachable, docs linked, generated maps fresh | `scripts/layout-check.mjs`, read 2026-12-25 22:06 PST |
| `npm run check:stats` | Stored counts, address provenance and test baselines | `scripts/check-stats.mjs`, read 2026-12-25 22:06 PST |
| `npm run check:complete` | Done rows list only items that need the owner, money, a signature, a decision or a live fact | `scripts/complete-check.ts`, read 2026-12-25 22:06 PST |
| `npm run check:site` | Builds and checks this docs site | `scripts/docs-site-check.mjs`, read 2026-12-25 22:06 PST |

## Guard proofs

Every new guard is proven red and then green. `docs/TEST-RED-PROOFS.md` records each break, the red line, the restore and the green rerun. `docs/KNOWN-ERRORS.md` has one row per past fault with the fix commit and the guarding test. (Source: `docs/TEST-RED-PROOFS.md`, `docs/KNOWN-ERRORS.md`, read 2026-12-25 22:06 PST.)

## Strict rules for code

- No `any`, `@ts-ignore`, `@ts-nocheck` or cast to silence a type error.
- No empty `catch`; record, rethrow or write `// strict: <reason>`.
- No secret in a file, a command, a log or a reply.
- No weakening `strict` or the extra flags.
- A generated block is never hand-edited.

(Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

The full suite has a known pre-existing failure recorded in the task handoff, and this docs task did not run `npm run verify`. The docs site check is the check for this site. (Source: task handoff `m361`/`m362`, read 2026-12-25 22:06 PST.)
