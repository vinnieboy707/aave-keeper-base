# CI — what GitHub does, and how to run the gate without it

This page exists because a green-looking repository can hide a CI that never ran.
The local gate is the evidence today. CI is not.

## The facts as of today

| Fact | Value |
| --- | --- |
| Successful runs, ever | **0** |
| Latest run read 2026-12-27 05:10 UTC | id `52060963356` on `main` at commit `42349056`: conclusion `failure`, job `verify` had **zero steps**, runner id 0, one annotation: "The job was not started because your account is locked due to a billing issue." Repository runners: 0. `CI_RUNNER` variable: unset. |
| Earlier run read 2026-12-26 20:08 UTC | id `52001499940` on `main` at commit `223386c`: conclusion `failure`, job `verify` had **zero steps**, runner id 0, the same billing-lock annotation. |
| Earlier run read 2026-12-20 10:07 UTC | id `50611354203`: conclusion `failure`, job `verify` had **zero steps** because GitHub returned: "The job was not started because your account is locked due to a billing issue." |
| Runs for `8262c3e`, `75a541b`, `e311a79`, `e804529` | ids `48992735035`, `48992979481`, `48994533057`, `48994661253`: conclusion **`failure`**, the job was created, **no runner took it** (`runner_id: 0`, empty `steps`), and it failed **2–3 s** after it started |
| Runs for `1aa4905` and `3d7117a` | ids `48992088646` and `48894493676`, conclusion **`startup_failure`**, **0 jobs** |
| Repository visibility | **public** for both repositories; secret scanning and push protection **on** |

The account-level billing lock is the current cause. Fixing it needs the repository
owner to clear the GitHub billing setting; no code change or free key can do
that. The free workaround is to register a self-hosted runner on a machine you own
and set the repository variable `CI_RUNNER` to `self-hosted` (the steps are below).
Until a runner picks up the job, the local `npm run verify` gate is the evidence.

The visibility changed on 12 December 2026 and the run history did not: no run in
either repository has ever executed a step. A public repository does nothing about
the job a workflow asks for — a runner still has to pick it up. Until one does, the
local gate is the evidence, and this page stays the correction to any claim that CI
is green.

Read it in one sentence: the job is created, no runner picks it up, it fails in
about two seconds, and no run has ever succeeded. That is still true on 12 December
2026, with both repositories public and secret scanning on.

The job for `e311a79` lists `labels: ["ubuntu-latest"]`. That is the variable
expression falling back the way it should: `CI_RUNNER` is not set, so the job asks
for the hosted label. The workflow is not broken. No machine answers.

Neither failure is a red test and neither is a timeout. Earlier runs died before a
job existed at all. The newest runs get a job, and the job has zero steps because
no machine was given to it. So no step of the gate has ever run on GitHub.

The cause is not the code in any commit: the failure has had the same shape since
the first run. It is a runner or account setting. A read-only token cannot see
that setting, so this page states what it saw and names who can change it.

**CI is not green. CI is not evidence.** A green `npm run verify` on a checkout is
the evidence, and the rest of this page makes that provable on a machine you own.

## Every job names its runner through a variable

Every job in every workflow uses this line:

```yaml
runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}
```

`CI_RUNNER` is a repository variable. When it is not set, the expression is
`ubuntu-latest` and the behaviour is exactly what it was. When it is set to
`self-hosted`, the job goes to the box that runs the runner. No key, no secret and
no code path changes with it.

`npm run check:workflows` fails if any job hardcodes a runner label again, and
`tests/workflows-check.test.ts` proves that on a fixture: a workflow pinned to
`ubuntu-24.04` must fail the gate with its file and line.

## Start a self-hosted runner on a Linux box

Needs an x64 Linux machine and a shell as the user who will run the jobs. Paste one
line at a time, in one session, so `$V` and `$R` stay set.

1. Make the folder and enter it.

    ```bash
    mkdir -p "$HOME/actions-runner" && cd "$HOME/actions-runner"
    ```

2. Read the newest runner version into `V`.

    ```bash
    V=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | sed -nE 's/.*"tag_name": *"v([^"]+)".*/\1/p')
    ```

3. Download the runner archive.

    ```bash
    curl -fsSL -o runner.tar.gz "https://github.com/actions/runner/releases/download/v$V/actions-runner-linux-x64-$V.tar.gz"
    ```

4. Unpack it.

    ```bash
    tar xzf runner.tar.gz
    ```

5. Read a registration token into `R`. This uses the token you already have.

    ```bash
    R=$(curl -fsS -X POST -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json" https://api.github.com/repos/vinnieboy707/aave-keeper-base/actions/runners/registration-token | grep -o '"token": *"[^"]*"' | cut -d'"' -f4)
    ```

6. Register the runner with the labels the workflows expect.

    ```bash
    ./config.sh --url https://github.com/vinnieboy707/aave-keeper-base --token "$R" --labels self-hosted,linux,x64,keeper-gate --unattended --replace
    ```

7. Install the systemd unit, so the runner survives a reboot. `svc.sh` writes and
   enables the unit; its name is `actions.runner.vinnieboy707-aave-keeper-base.<name>`.

    ```bash
    sudo ./svc.sh install "$USER"
    ```

8. Start the unit.

    ```bash
    sudo ./svc.sh start
    ```

9. Check that it is up.

    ```bash
    sudo ./svc.sh status
    ```

10. Point the workflows at it.

    ```bash
    curl -fsS -X POST -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json" -H "Content-Type: application/json" https://api.github.com/repos/vinnieboy707/aave-keeper-base/actions/variables -d '{"name":"CI_RUNNER","value":"self-hosted"}'
    ```

Two steps used to print the whole JSON body instead of one value: `sed` without
`-n` and `/p` prints every line, and the token pattern expected compact JSON. Both
lines now take one value from either spacing. They were run on both a compact and
a pretty response before this page was committed.

If step 5 or step 10 answers `403`, the token can push but cannot administer
runners. Do step 6 and step 10 from the repository pages instead: Settings →
Actions → Runners for the token, and Settings → Secrets and variables → Actions →
Variables for `CI_RUNNER`. The label value must contain `self-hosted` for the
default registration to match.

To undo step 10, set `CI_RUNNER` to `ubuntu-latest`, or delete the variable, and
the workflows go back to the hosted default.

## Prove the gate with no GitHub at all

One command on a checkout, and it is the same gate `verify.yml` runs:

```bash
npm ci && npm run verify
```

No GitHub, no RPC key and no secret is needed. Node 20.6 or newer is needed; that
is the `engines` field in `package.json`, and it is the one version claim this page
makes.

`npm test` is self-sufficient. Its `pretest` hook
(`scripts/ensure-contract-artifact.mjs`) builds the contract artifact when
`contracts/build` is missing, and does nothing when it is there. Without that
step a fresh clone reported two failing test files for a file no test wrote: a
false red. When the build cannot produce the artifact, the hook exits 1 with one
line that names the file and `npm run compile:contract`. It never skips a test. The contract step needs `forge`; if it is missing, this one line installs it:

```bash
curl -L https://foundry.paradigm.xyz | bash && "$HOME/.foundry/bin/foundryup"
```

There is no second gate script, by design: `npm run verify` is the gate, and a copy
of it would drift. What CI adds when a runner exists is a second machine running
the same commands, not a different check.

## What to check, and by whom

1. Start the runner with the steps above. This needs the owner's shell and token.
2. Repository settings → Actions → General: confirm Actions are allowed and that no
   runner group is blocked. A job that no runner takes can also mean the account
   has no hosted runner and no self-hosted one is online.
3. Billing and spending limits for the account, if the repository runs as private.
4. Until a job runs a step, treat every claim of the form "CI passes" as false.

## The reports workflow, and why it is gone

One workflow ran two scripts, `reports:facts` and `reports:build`. Neither was a
script in `package.json`, and no report of that shape had an implementation: no PDF
tooling, no `docs/reports/` directory, and the delivery step reused a Telegram
channel that also carried alerts. The report that does exist is the roll in
[REPORTING.md](REPORTING.md), readable on demand with `npm run report`.

Removing the two steps would have left a weekly run of the gate, which `verify.yml`
already runs on every push. So the workflow was deleted rather than kept as a
weekly duplicate. A weekly pack with a defined format is a separate piece of work
with its own tests; it is not this one.
