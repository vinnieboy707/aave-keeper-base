# CI — what GitHub actually did

This page exists because a green-looking repository can hide a CI that never ran.
The local gate is the evidence today. CI is not.

## The facts

| Fact | Value |
| --- | --- |
| Successful workflow runs in this repository, ever | **0** (GitHub reports `total_count: 0` for `status=success`) |
| Run for `8262c3e` | id `48992735035`, workflow `verify`, conclusion **`failure`**; job `verify` created on `ubuntu-latest` and **never acquired** (`runner_id: 0`, empty `steps`), failed 2 s after it started |
| Run for `1aa4905` | id `48992088646`, conclusion **`startup_failure`**, **0 jobs** |
| Run for `3d7117a` (the commit before it) | id `48894493676`, conclusion **`startup_failure`**, **0 jobs** |

Two different failures, and the difference matters.

`startup_failure` with zero jobs means GitHub rejected the run before it reached a
runner, so no job existed at all. The run for `8262c3e` is different: the workflow
file was accepted, a job was created, and no runner took it. The job has zero
steps, so no test ran in either case. Neither failure is a red test and neither is
a timeout.

No run in the history has succeeded, and the failure has been the same shape for
every commit so far, so the cause is not the code in any one of them. This page
was read with a read-only token: the repository's Actions settings, the job's
annotation and the account's runner allocation are not visible from here.

## What this means

- **CI is not evidence of anything yet.** A green local `npm run verify` is the
  evidence, and it is the only evidence.
- **A red-looking history is not a regression.** Every run so far failed before a
  step ran, so none of them says anything about the code in its commit.
- **The workflow files are still worth guarding.** They are YAML that nothing local
  executes, which is how two scripts that never existed sat in one of them.

## What the gate does about it

`npm run check:workflows` runs inside the verify chain and now fails when a
workflow runs `npm run <script>` and `package.json` has no such script. The rule
is proven both ways in `tests/workflows-check.test.ts`: a fixture that names a
missing script must fail with its file and line, and this repository must pass.

## What to check, and by whom

1. Repository settings → Actions → General: confirm Actions are allowed, that no
   workflow or runner group is blocked, and that a hosted runner can be allocated.
   The last run failed with a job that no runner took, which is a runner or account
   setting, not a YAML problem. This needs the owner.
2. Billing and spending limits for the account, if the repository runs as private.
3. Re-run `48992735035` from the Actions page once a runner can take it. The first
   job that lists any steps is the first real CI result this repository would have.
4. Until a job runs a step, treat every claim of the form "CI passes" as false.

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
