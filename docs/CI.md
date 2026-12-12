# CI — what GitHub actually did

This page exists because a green-looking repository can hide a CI that never ran.
The local gate is the evidence today. CI is not.

## The facts

| Fact | Value |
| --- | --- |
| Successful workflow runs in this repository, ever | **0** (GitHub reports `total_count: 0` for `status=success`) |
| Run for `1aa4905` | id `48992088646`, conclusion **`startup_failure`**, **0 jobs** |
| Run for `3d7117a` (the commit before it) | id `48894493676`, conclusion **`startup_failure`**, **0 jobs** |

`startup_failure` with zero jobs means GitHub rejected the run before it reached a
runner. No job started, so no test ran, so no result exists. The failure is not a
red test and not a timeout.

The commit before it failed the same way, and no run in the history has succeeded,
so the cause is not this commit. This page was read with a read-only token: the
repository's Actions settings and the check-suite annotation are not visible from
here.

## What this means

- **CI is not evidence of anything yet.** A green local `npm run verify` is the
  evidence, and it is the only evidence.
- **A red-looking history is not a regression.** Both runs failed the same way, so
  neither says anything about the code in its commit.
- **The workflow files are still worth guarding.** They are YAML that nothing local
  executes, which is how two scripts that never existed sat in one of them.

## What the gate does about it

`npm run check:workflows` runs inside the verify chain and now fails when a
workflow runs `npm run <script>` and `package.json` has no such script. The rule
is proven both ways in `tests/workflows-check.test.ts`: a fixture that names a
missing script must fail with its file and line, and this repository must pass.

## What to check, and by whom

1. Repository settings → Actions → General: confirm Actions are allowed for this
   repository and that no workflow permission blocks them. This needs the owner.
2. Re-run `48992088646` from the Actions page, or push again: a started job is the
   first real CI result this repository would have.
3. Until a job starts, treat every claim of the form "CI passes" as false.

## The reports workflow, and why it is gone

One workflow ran two scripts, `reports:facts` and `reports:build`. Neither was a
script in `package.json`, and no report of that shape had an implementation: no
PDF tooling,
no `docs/reports/` directory, and the delivery step reused a Telegram channel that
also carried alerts. The report that does exist is the roll in
[REPORTING.md](REPORTING.md), readable on demand with `npm run report`.

Removing the two steps would have left a weekly run of the gate, which
`verify.yml` already runs on every push. So the workflow was deleted rather than
kept as a weekly duplicate. A weekly pack with a defined format is a separate
piece of work with its own tests; it is not this one.
