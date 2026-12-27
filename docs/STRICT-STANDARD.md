# Strict standard (m339)

One standard, end to end: every environment name is known before the keeper
starts, every past fault has a ledger row and a test that guards it, every
attempt writes one complete profit row with an audit line for every loss, and
one command stops on the first regression. The root [AGENTS.md](../AGENTS.md)
names this page; `npm run verify:strict` runs it.

## Env canon and validation at boot

The canon in `data/env-canon.json` lists every environment name the repo reads
or documents. Each entry is marked required or optional. The 9 required names
(`DRY_RUN`, `MIN_SIGNER_ETH`, `OWNER_GAS_CEILING_USD`, `SWEEP_KEEP_ETH`,
`SANCTIONS_FILE`, `GAS_LIMIT`, `CLOSE_FACTOR_BPS`, `SLIPPAGE_BPS` and
`PRIORITY_FEE_GWEI`) are the money and mode settings that must be explicit: a
missing or empty required name stops the boot with its name, never a silent
default and never a zero.

`src/env-canon.ts` holds the validator and the source scanner. `src/index.ts`
calls `loadDotEnv()` then `validateBootEnv(process.env, loadEnvCanon())` before
`loadConfig()`. `npm run check:env-canon` fails when `.env.example` documents a
name the canon does not list, when a setting entry is neither in `.env.example`
nor in [docs/KEYS.md](KEYS.md), when a runtime entry is not read by any source
file, or when any `src/` or `scripts/` file reads an unknown env name.

## Known-error ledger

[docs/KNOWN-ERRORS.md](KNOWN-ERRORS.md) has one row per past fault in
[docs/TEST-RED-PROOFS.md](TEST-RED-PROOFS.md): the fault, the fix commit when
the proof records one, the guarding test as `file :: test name`, and the proof
row it comes from. `npm run check:known-errors` fails when a ledger row names a
test that does not exist (an orphan), when a proof row has no ledger row (a new
fault fixed with no ledger row), or when a source row is outside the proof
table. It prints the row count and every orphan.

## Profit tracking

`src/profit-track.ts` builds one profit ledger row per attempt: chain, route,
size, expected net, fees, gas, actual net, outcome and Pacific time. The one
attempt writer (`writeAttempt` in `src/attempts.ts`) writes the attempt row, the
profit row (`state/profit-track.jsonl`) and its audit line together. A failed
attempt (actual net zero or below) with no audit line that carries a cause and a
code or policy change is an error, at write time and again in the check.
`npm run check:profit-track` fails when an attempt row or profit row is
incomplete or a failed attempt has no audit line. `npm run profit:report` prints
attempts, wins, losses, net and break-even since the last consolidation marker;
a missing ledger prints zero attempts, never a failed read.

## Completeness (m353)

A thing is complete only when it is as complete as it can get. Nothing is left
that can be done to finish it. If anything can still be completed, it is not
complete. Before you write complete, done or finished, list every remaining item
and show for each one that it needs only Chenzo's key, money, signature,
decision or a live fact outside reach. Do every item that does not need those
first. `npm run check:complete` (`scripts/complete-check.ts`) enforces this on
`OPEN-WORK.json` done rows, handoff entries with a `done` line from
`2026-12-25T13:00:00Z`, `docs/CHANGELOG.md` sections and completion reports under
`docs/audit/`. A remaining item needs one of the five gate codes `chenzo-key`,
`chenzo-money`, `chenzo-signature`, `chenzo-decision` or `live-fact`, or it must
be done first. The check runs a canary on its own gate matcher every time; a
matcher that accepts doable work or misses a gate fails with `complete-check
weakened`. A handoff done entry whose item is marked done in `OPEN-WORK.json`
with a none-like next is treated as superseded history, so its old follow-up
text does not fail the check. The rule text lives in the root
[AGENTS.md](../AGENTS.md) and the handoff kit block.

## One command

`npm run verify:strict` runs, in order, lint, the strict type check,
`check:env-canon`, `check:known-errors`, `check:complete`, `check:profit-track`,
`npm test`, `npm run verify`, `check:stats`, `check:docs` and
`check:strict-standard`. A failure stops the chain with a non-zero exit on the
first regression.
`npm run check:strict-standard` fails when this standard, the root
[AGENTS.md](../AGENTS.md) or the `verify:strict` order drifts.

`scripts/profit-report.ts` is the report command. The source, the tests and the
red then green proofs are in [docs/audit/m339-strict-standard-2026-12-24.md](audit/m339-strict-standard-2026-12-24.md).
