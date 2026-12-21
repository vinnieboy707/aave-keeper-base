# m250 clean-clone test run at the newest remote head (2026-12-21)

[← docs map](../INDEX.md)

Verifier: Freebuff (m250). Read-only proof of the newest remote head and one
fresh clone test run. No repository source file was changed. No secret or key
value was printed; the clean clone holds only `.env.example`, no `.env` file.
No transaction was sent and no database row was written.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Each
California time also carries its UTC value.

## 1. Remote heads at the read time

The workspace ran `git fetch origin` only; it pushed nothing in this step.
Right after that fetch, at 2026-12-21 14:16:47 PST (2026-12-21 22:16:47 UTC),
it read both heads with `git rev-parse`:

| Ref | Commit hash | Commit time (UTC) | Commit time (PST) | Read time (PST / UTC) |
| --- | --- | --- | --- | --- |
| Chat branch `freebuff/e28858df085837b27b42784e` | `0a9926f27d74b08bd65220e14fb7ea51c08c7a38` | 2026-12-21T21:56:30Z | 13:56:30 | 14:16:47 / 22:16:47 |
| `origin/main` | `92214c5ae0142e2d8a07877d7fb4b4bd07768c91` | 2026-12-21T11:32:20Z | 03:32:20 | 14:16:47 / 22:16:47 |

The chat branch head is the newer of the two: 21:56:30 UTC against 11:32:20
UTC. The clean clone below tested that head, `0a9926f`. `origin/main` was not
cloned and not tested here.

The two heads have diverged. `git merge-base origin/main
origin/freebuff/e28858df085837b27b42784e` printed
`7b1ad127199cfb201b82d0accecce1fc8f809942`. `git rev-list --left-right --count
origin/main...origin/freebuff/e28858df085837b27b42784e` printed `5 44`: 5
commits on main are not on the chat branch, and 44 commits on the chat branch
are not on main. Both reads ran at 14:16:47 PST (22:16:47 UTC). A green run at
`0a9926f` therefore does not prove `origin/main` `92214c5`.

The local branch was at `09b428e` before this task. It was fast-forwarded to
`0a9926f` after the clean-clone run so that this report could be committed on
top of the tested head.

## 2. Clean clone and dependency install

- Repository: `https://github.com/vinnieboy707/aave-keeper-base.git`.
- Clone command: `git clone --no-hardlinks https://github.com/vinnieboy707/aave-keeper-base.git /tmp/m250-clean`,
  started 2026-12-21 14:17:54 PST (22:17:54 UTC), exit 0.
- Checkout command: `git checkout -q 0a9926f27d74b08bd65220e14fb7ea51c08c7a38` in
  `/tmp/m250-clean`, exit 0. `git rev-parse HEAD` printed
  `0a9926f27d74b08bd65220e14fb7ea51c08c7a38`; `git status --short` printed
  nothing.
- State before install: `node_modules` absent, `contracts/build` absent,
  `state` absent. Only `.env.example` is present; no `.env` file is in the
  clone.
- Install command: `npm ci --cache /tmp/m250-npm-cache`, with the cache folder
  removed first. `package.json` has no `packageManager` field, its `engines`
  field says `node >=20.6`, and `package-lock.json` is tracked, so `npm ci`
  installed the locked versions. Start 14:17:58 PST (22:17:58 UTC), end
  14:18:11 PST (22:18:11 UTC), exit 0. The log printed `added 142 packages,
  and audited 143 packages in 13s` and `found 0 vulnerabilities`.
- Tool versions: Node `v24.22.1` and npm `11.19.1`, read in the clone at
  14:18:11 PST (22:18:11 UTC). The workspace had the same versions at
  22:16:47 UTC.
- Logs are in `/tmp` and are not tracked. `/tmp/m250-test.log` has 2,784 lines
  and SHA-256
  `360f581b2929359785009a222dcfb87138a7410ca2c65ac54795ee74eebe2f45`.
  `/tmp/m250-check-stats.log` has 10 lines and SHA-256
  `86a353e2245b9a1c9b2bd9c93b3874972dd25bc9c89085f9c5243fdfd9e1b996`.
  `/tmp/m250-npm-ci.log` has 22 lines and SHA-256
  `c5a5b58e1bd546e8ee2e0d9ac21b4d1391e335a6ed790f0f4fcf1b68bf08bd6a`.

## 3. Command results

Both commands ran in `/tmp/m250-clean` at HEAD
`0a9926f27d74b08bd65220e14fb7ea51c08c7a38`. Start and end times came from
`TZ=America/Los_Angeles date` and `date -u`, read just before and just after
each command.

| Command | Start (PST) | End (PST) | Start (UTC) | End (UTC) | Exit code | Verdict |
| --- | --- | --- | --- | --- | ---: | --- |
| `npm test` | 2026-12-21 14:18:20 | 2026-12-21 14:23:00 | 2026-12-21T22:18:20Z | 2026-12-21T22:23:00Z | 0 | PASS |
| `npm run check:stats` | 2026-12-21 14:23:08 | 2026-12-21 14:23:08 | 2026-12-21T22:23:08Z | 2026-12-21T22:23:08Z | 1 | FAIL (missing script) |

### 3.1 `npm test`

Exit code 0. Source: `/tmp/m250-test.log`. The `pretest` hook built the
missing contract artifact first, as it does on a fresh clone:

```text
> node scripts/ensure-contract-artifact.mjs
pretest: built the contract artifact with `npm run compile:contract` (it was missing, which is normal in a fresh clone)
```

Unit suite summary:

```text
ℹ tests 2105
ℹ suites 260
ℹ pass 2105
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 273132.189944
```

`git status --short` in the clone after the test run printed nothing.
`contracts/build` and `node_modules` are present and untracked (ignored).

### 3.2 `npm run check:stats`

Exit code 1. Source: `/tmp/m250-check-stats.log`. Full output:

```text
npm error Missing script: "check:stats"
npm error
npm error Did you mean one of these?
npm error   npm run check:secrets # run the "check:secrets" package script
npm error   npm run check:docs # run the "check:docs" package script
npm error   npm run check:status # run the "check:status" package script
npm error
npm error To see a list of scripts, run:
npm error   npm run
npm error A complete log of this run can be found in: /workspace/homes/e28858df085837b27b42784e/.npm/_logs/2026-12-21T22_23_08_535Z-debug-0.log
```

The command stopped before any script ran. It printed no rule count, pass
count or fail count, and none is reported here.

## 4. Failure detail

- Command: `npm run check:stats` in `/tmp/m250-clean` at HEAD `0a9926f`.
- Failing file: `package.json`. Its `scripts` object at this head has no
  `check:stats` key.
- First error line: `npm error Missing script: "check:stats"`.
- Exit code: 1.
- Same read at both recorded heads, at 14:16:47 PST (22:16:47 UTC):
  `git show origin/main:package.json | grep -c 'check:stats'` printed `0`, and
  the same command on `origin/freebuff/e28858df085837b27b42784e` printed `0`.
  A read of `package.json` at every remote branch tip found no script name
  containing `stats`.
- History read, at 14:16:47 PST: `git log --all --oneline -S 'check:stats' --
  package.json` printed no lines.
- Tracked files read, at 14:18:11 PST: `git ls-tree -r --name-only HEAD |
  grep -i stats` printed no lines. No tracked path at HEAD contains `stats`,
  so there is no `scripts/check-stats.*` and no `data/stats.json` there.
- The only tree mention is `docs/CODEBASE-VALUATION-2026-12-20.md:508`:
  "A stats gate (`check:stats`) also exists." That paragraph is about the
  repository `honeycomb-research`, not `aave-keeper-base`.

No test failed in `npm test`. The failing check is the missing npm script. No
source file was changed here to add it.

## 5. Workspace doc checks

After this report and its `docs/INDEX.md` row were added in the workspace at
`0a9926f` (not in the clean clone), the docs checks were run there. The first
`npm run check:docs` at 2026-12-21 14:27:02 PST (22:27:02 UTC) exited 1 with
one problem:

```text
docs/INDEX.md:170: npm run check:stats is not a script in package.json
```

The INDEX row was then reworded to name the requested npm script `check:stats`
without the `npm run` prefix, because the docs lint rule requires every such
prefix in a top-level doc to name a real script. The exact command and its
failure stay recorded in this audit report. After the wording change, at
14:27:44 PST (22:27:44 UTC):

- `npm run check:docs` exited 0 and printed `docs OK: 84 documents, links,
  anchors, fences, headings, phone commands, deploy rollbacks and npm scripts
  agree`.
- `npm run check:index` exited 0 and printed `docs index OK: 160 entry(ies)
  resolve, 72 audit/profit doc(s) listed`.

## 6. Limits

- One head was tested: chat branch head `0a9926f`. `origin/main` `92214c5` was
  read but not cloned and not tested. Its `package.json` also has no
  `check:stats` script.
- One toolchain was tested: Node `v24.22.1` and npm `11.19.1`. No other Node
  or npm version was tried.
- Only `npm ci`, `npm test` and `npm run check:stats` were run in the clean
  clone. The full `npm run verify` gate was not requested and not run there.
  `FORK_RPC_URL` was not set, so no fork tests ran.
- The clean clone and logs are under `/tmp` and are not tracked. The exit
  codes and test counts above come from those logs.
- This task changed no repository source. The missing `check:stats` script is
  reported, not fixed.
