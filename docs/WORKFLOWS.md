# Workflows and definitions

This page is the procedure register for every process, schema and GitHub workflow
in this repository. It is normative. `docs/definitions-registry.json` maps each
workflow, SQL schema and GitHub workflow file to this page, a documentation
section and a guarding test. `npm run check:definitions` fails when any mapping is
missing, the doc section is gone or the named test is gone.

Read time: 2026-12-26 PT.

## Change workflow

Every change, by a person or an agent, follows this order.

1. Claim one item with the handoff tool and push the claim.
2. Read the relevant code, docs and tests before editing.
3. Make the change in existing files when that improves them.
4. If the change adds or changes a vocabulary word, follow the vocabulary
   definition workflow below.
5. If the change adds or changes a database schema, follow the schema workflow
   below.
6. If the change adds or changes a workflow or gate, follow the workflow and gate
   workflow below.
7. Add or update a test that fails before the change and passes after it. A test
   that cannot fail is a defect. Use a scratch fixture to prove the refusal path
   and the clean path.
8. Update the documents the change touches: `docs/INDEX.md`, `docs/CHANGELOG.md`,
   the policy register, this page and the product chart when status changes.
9. Run the narrowest check, then the gates that own the changed files.
10. Write the handoff note, commit with the required trailers, push, and run
    `node .agents/handoff.mjs wrapup --agent <you>` until it prints
    `ALL CHECKS PASS` or the gap is named in the next action.

A workflow is complete only when its procedure, its schema or data contract, its
documentation and its guarding test all exist. A missing one is a failure of this
workflow.

## Vocabulary definition workflow

Every vocabulary word has one meaning and one definition.

1. Core words live in `docs/VOCABULARY.md` with word, canonical form, definition
   and anchor. The anchor must be a real file, a real `npm run` script or a named
   code symbol.
2. Long definitions live in `docs/GLOSSARY.md`. The canon is
   `docs/canon/vocabulary-2026-12-23.md`; `npm run check:vocabulary` fails on an
   undefined term, an unused definition, a stale occurrence list, a blank core
   definition or a dead anchor.
3. `tests/vocabulary-canon.test.ts` proves failure and pass on a scratch tree:
   fake term with no definition, unused definition, stale occurrence, blank
   definition, dead anchor path and missing npm script anchor.
4. After adding a term, update `docs/VOCABULARY.md`, `docs/GLOSSARY.md` and the
   policy register, regenerate with `npx tsx scripts/vocabulary-canon-check.ts
   --write`, then run `npm run check:vocabulary`.
5. Every new or changed term needs a test that names the behaviour or refusal it
   defines. If the definition changes, the test changes first.

## Schema workflow

Every committed database schema has one source file, one documentation section
and one guarding test.

1. The SQL source is a file in `db/` and is idempotent when re-run.
2. `docs/SCHEMAS.md` has a section for every `db/*.sql` file and names every
   table, view and function that the file creates or replaces.
3. `docs/definitions-registry.json` maps the SQL file to that section and to a
   test. `npm run check:definitions` fails on a missing SQL file entry, a missing
   section, a missing object name or a missing guard test.
4. Apply the SQL in a scratch database test where possible (`tests/db-schema.test.ts`)
   and check the invariants: constraints, append-only rules, keys and views.
5. A schema change that writes live data needs a migration applied first in the
   Supabase SQL editor; never change a live table silently.

## Workflow and gate workflow

Every automated process has a command, a doc row and a guard test.

1. A command is an `npm run` script in `package.json` and is listed in the gate
   table in `AGENTS.md`.
2. A GitHub workflow file is in `.github/workflows/`, is linted by
   `npm run check:workflows`, is listed on this page and is in the definitions
   registry.
3. A process that needs a state file or a status value names its schema, its
   status values and its recovery path in the doc that owns it.
4. Adding a gate means adding its failure fixture test, its pass test, its doc row
   and its entry in `docs/definitions-registry.json` in the same change.

## GitHub workflow

GitHub Actions is configured, but on 2026-12-26 it still did not run a single step.
Live GitHub API reads at 20:08 UTC showed run `52001499940` (commit `223386c`)
concluded `failure` with a job named `verify`, zero steps and runner id 0. The
check-run annotation said: "The job was not started because your account is
locked due to a billing issue." The repository has zero registered runners and no
`CI_RUNNER` variable, so the workflow asked for `ubuntu-latest` as designed.

What this means:

- The YAML is valid: `npm run check:workflows` passes and proves the refusal
  paths in `tests/workflows-check.test.ts`.
- No code change can clear the account billing lock. Chenzo must update the
  payment method or spending limit in GitHub Settings, Billing and plans.
- The free alternative is a self-hosted runner; the exact steps are in
  [CI.md](CI.md). Set `CI_RUNNER=self-hosted` after the runner is online.
- Until a GitHub job runs a step, the local `npm run verify` result is the only
  evidence. Never report GitHub CI as passing from a workflow file alone.

### `verify.yml`

Runs `npm run verify` on push and pull request on Node 22 with Foundry and
actionlint installed at a pinned version. The job uses
`vars.CI_RUNNER || 'ubuntu-latest'`, has a 60-minute timeout and read-only
contents permission. Guard: `tests/workflows-check.test.ts`.

### `deploy.yml`

Manual dispatch only. `dry-run` signs nothing; `deploy` requires the
`ethereum-mainnet` environment, `DEPLOY_KEY`, `DEPLOYER_ADDRESS`,
`OWNER_ADDRESS`, `OPERATOR_ADDRESS`, a chain id and RPC. It runs the deploy gate
and the shared contract deploy script, then records the address in the run
summary. Guard: `tests/workflows-check.test.ts`.

### `self-heal.yml`

Manual dispatch only. Reproduces the named failing check, runs the fallback model
script, proves the fix, pushes a branch and uploads a report artifact. Guard:
`tests/workflows-check.test.ts`.

## Handoff and commit workflow

Every commit carries a handoff entry written before `git commit`. The commit
message has the required trailers (`Agent`, `Device`, `Work-Item`, `Handoff`).
The push is refused when a changed file does not parse or holds a conflict
marker. `node .agents/handoff.mjs wrapup --agent <you>` checks committed, pushed,
documented, changelog, strict audit and tests. Guard:
`tests/complete-check.test.ts`.

## Deploy and money workflow

No deploy, sign or send without the bank-level checks and a proven refusal path.
Mainnet deployment needs the deploy key, the funded deployer, the owner and
operator separation, multisig, timelock and an independent audit. A local test
never counts as a live send. Read [RUNBOOK.md](RUNBOOK.md), [KEYS.md](KEYS.md) and
the money skills before touching this path. Guard: `tests/executor.test.ts`.

## Product status workflow

`docs/PRODUCTS.md` is the chart of every repository and product: what it is,
whether it is finished, live or archived, whether it has a website and the
evidence behind each status. Update the row when a status changes; keep the
evidence date and source. The guard test
`tests/definitions-check.test.ts` checks the chart exists, has the required
columns and names every public repository returned by the GitHub API read at the
chart date or is marked out of scope.

## Product status chart

See [PRODUCTS.md](PRODUCTS.md).

## Shared rate budget workflow

Every external call asks the shared rate-budget controller before it sends. The
single host table is `config/rate-budget.json`: one row per host with its limit,
unit, vendor source URL and read time, allowed budget, headroom, live state and
fallback order. A missing numeric limit is FAILED and refused before send, never
guessed. `src/rate-budget.ts` counts each call, refuses when budget or headroom
would be crossed, moves to the next host before a limit is reached, backs off
and cuts the rate on a limit error, and marks a down host FAILED and skipped.
Every run writes `jobs/rate-budget/last.json`, `state/rate-budget.json` and one
`logs/telemetry.jsonl` line; site telemetry shows the live table. Run
`npm run rate:budget` to probe and write the record and `npm run check:rate-budget`
to validate offline. Guard: `tests/rate-budget.test.ts` and
`tests/site.test.ts`.

## Self-maintaining operations workflow

Every scheduled job has a home and a Freebuff cloud outside check. Each run
writes a report and a heartbeat row; a missing heartbeat alerts with the job,
the time since and the one step the system will try. A failed read or step
follows the fixed ladder: retry, change method or host, repair, then tell Chenzo
only when exhausted, and every rung logs its exit code. Known faults use named
reversible local fixes; money and contract decisions escalate. Maintenance runs
daily, weekly and monthly; a backup and one scratch restore drill run monthly.
`npm run ops:self-maintain -- --run` writes the daily report and status page;
`npm run check:self-maintain` validates job homes, scripts, docs and headings.
Guard: `tests/self-maintain.test.ts`.

