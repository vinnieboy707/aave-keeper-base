# m205 keeper alive second-method audit (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (audit agent, m205). Read-only check in a scratch copy. No
secret, token or key was read or printed. No transaction was sent and no
database row was written. The test runs did not touch the repository runtime
state or any live phone file.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
value names its source and read time. A failed read is named FAILED, never zero
or none.

## 1. Scope and method

- Audited commit: `eb2268da3c73859a1d74e8a19fade5697695c4af`
  (`feat: add keeper alive check with heartbeat age and loud failures (m199)`),
  read 2026-12-19 15:35 to 15:37 PST. It is the only commit that has touched
  `scripts/keeper-alive.ts` (`git log --oneline -- scripts/keeper-alive.ts`).
- File hashes at read time, source `sha256sum` in the workspace at commit
  `add8617` (m205 claim) on main, read 2026-12-19 15:35 PST:
  - `scripts/keeper-alive.ts`:
    `faea7e5ca64e7e3bb9abc37c4da28e138b66d8cc746a92239744a4051b462121`.
    This equals the hash in the m199 handoff proof.
  - `tests/keeper-alive.test.ts`:
    `4f5f1e440490f49233eb3fb90a99856081dd7959b6150ec15176fec7a98ff5bf`.
- Scratch copy: `git archive eb2268d` extracted to `/tmp/m205-scratch`, with a
  symlink to the workspace `node_modules`. The scratch copy has only tracked
  files: its only env file is the tracked `.env.example` and it has no `state`
  directory. `scripts/keeper-alive.ts` in the scratch copy has the same SHA-256
  `faea7e5c...`; `package.json` SHA-256
  `c28a58da70f21f38e613073c224a9d994ce4b459c1301edd63bc70d00dab2b50`.
- Second method, different from the m199 test file: a standalone Node harness
  `/tmp/m205-harness.mjs` (SHA-256
  `a79262ba1e8f4e6c43e38b05358dbc9384dfd1bd73f79546177d06d1a4330f8a`)
  ran the exact command `npm run keeper:alive` in the scratch copy with a
  minimal environment (`PATH`, `HOME`, `TMPDIR`, npm update notice off, color
  off) and two synthetic paths:
  `KEEPER_LOCK_FILE=/tmp/m205-audit/state/keeper.lock` and
  `KEEPER_HEARTBEAT_FILE=/tmp/m205-audit/state/keeper-heartbeat.json`.
- Independent setup checks:
  - Live pid: a real child `sleep 300` with pid 21623, checked on the side with
    `process.kill(pid, 0)` and `/proc/21623` present.
  - Dead pid: a reaped child `sleep 0.2` with pid 21657, checked on the side as
    `kill(pid, 0)` returning `ESRCH` and `/proc/21657` absent.
  - Unreadable file: `chmod 000` on the file, checked on the side as
    `readFileSync` returning `EACCES`. The host user is uid 33999048, not root
    (`id`, read 2026-12-19 15:37 PST). Node is v24.22.1.
- Harness run: 2026-12-19 15:35:58 to 15:36:09 PST, one run per case. Raw
  results `/tmp/m205-audit/results.json` SHA-256
  `753ce8c0990ea23772db988ec31210208c1231dcd6c7213d6ab6aae08370c763`,
  console log `/tmp/m205-audit/run.log` SHA-256
  `382238bbeb542edbed34db2bd7471d042daeb3097e64811b75d2efcf37f979d2`
  (`sha256sum`, read 2026-12-19 15:36 PST).
- The six requested cases are run as cases 1, 2, 3, 4, 5 and 6. Case 5 has an
  extra malformed-JSON subcase 5b. Case 6, "unreadable state file", is split
  into 6a for the lock file and 6b for the heartbeat file, so both state files
  are covered. That gives eight runs in total.

## 2. Code lines checked

Read 2026-12-19 15:36 to 15:37 PST in the scratch copy at `eb2268d`:

- `scripts/keeper-alive.ts:82-102`: lock read. `ENOENT` gives `file is
  missing`; any other read error gives `could not be read: <first line>`;
  contents that are not a positive integer pid give a failed read.
- `scripts/keeper-alive.ts:104-111` and `113-131`: heartbeat read. A read
  error gives a failed read; a parse or shape failure gives `is not valid
  JSON` or `is not a valid heartbeat`.
- `scripts/keeper-alive.ts:144-161`: a failed lock is `keeper process :
  FAILED` and pushes `keeper process state is UNKNOWN`; a live pid prints
  `keeper process : UP`; a dead pid prints `keeper process : FAILED` and pushes
  `keeper process is dead`.
- `scripts/keeper-alive.ts:163-190`: a failed heartbeat is `last heartbeat :
  FAILED` and pushes `heartbeat is UNKNOWN`; the `heartbeat age` line is
  printed only inside the readable-heartbeat branch. Staleness is `ageMs >
  thresholdMs`.
- `scripts/keeper-alive.ts:192-200`: `result : ALIVE` is printed only when
  `failures` is empty and the lock read, the heartbeat read, the beat and the
  age are all defined. Otherwise every failure is printed as a `FAILED: ...`
  line and the result is `result : FAILED`.
- `scripts/keeper-alive.ts:212-216`: exit code is 1 when status is not `ALIVE`.
- `src/self-repair.ts:100`: `restartAfterMs: 120_000`, the threshold source
  named on the age line.
- `src/heartbeat.ts:47-69`: `readHeartbeat` returns `undefined` on a read
  error, bad JSON or missing or invalid fields. `src/heartbeat.ts:72-74`:
  age is clamped at 0. `src/lock.ts:35-44`: liveness is signal 0, and `EPERM`
  counts as alive.

## 3. Case summary

| Case | Setup | Exit code | Process line | Heartbeat age line | Loud reason line | Verdict |
| --- | --- | ---: | --- | --- | --- | --- |
| 1 live pid | lock pid 21623 alive; heartbeat pid 21623 at now minus 1200 ms | 0 | `UP` | yes, 4939 ms | no failure | **PASS** |
| 2 dead pid | lock pid 21657 reaped; heartbeat pid 21657 at now minus 500 ms | 1 | `FAILED` dead pid | yes, 1477 ms (heartbeat is readable) | yes | **PASS** |
| 3 missing lock | lock absent; heartbeat pid 21623 at now minus 700 ms | 1 | `FAILED` lock missing | yes, 1756 ms (heartbeat is readable) | yes | **PASS** |
| 4 stale heartbeat | lock pid 21623 alive; heartbeat pid 21623 at now minus 180000 ms | 1 | `UP` | yes, 181089 ms above 120000 ms | yes | **PASS** |
| 5 corrupt heartbeat | lock alive; heartbeat file text `not json` | 1 | `UP` | no age line | yes | **PASS** |
| 5b malformed heartbeat | lock alive; heartbeat file JSON `{"pid":123}` | 1 | `UP` | no age line | yes | **PASS** |
| 6a unreadable lock | lock mode 000; heartbeat pid 21623 fresh | 1 | `FAILED` lock EACCES | yes, 1773 ms (heartbeat is readable) | yes | **PASS** |
| 6b unreadable heartbeat | lock pid 21623 alive; heartbeat mode 000 | 1 | `UP` | no age line | yes | **PASS** |

The age line appears in cases 2, 3 and 6a only because the heartbeat file was
readable in those cases. The heartbeat time and age in those cases come from
the readable heartbeat file, not from the dead pid or the unreadable lock.

## 4. Exact output and exit code per case

Every run used `npm run keeper:alive` in `/tmp/m205-scratch`. npm prints two
banner lines on stdout (`> aave-keeper-base@0.3.0 keeper:alive` and `> node
--import tsx scripts/keeper-alive.ts`) before the output shown below. stderr
was empty in all eight runs. Times inside the output are printed by the script
itself in PST with its read time.

### Case 1: live pid 21623 (required: live pid)

- Run: 2026-12-19 15:35:58 to 15:36:02 PST.
- Setup: live child `sleep 300` pid 21623; lock `21623`; heartbeat pid 21623,
  at now minus 1200 ms, pass 7, dryRun false.
- Exit code: **0**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : UP — pid 21623 — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:02 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:02 PST
last heartbeat    : 2026-12-19 15:35:57 PST (at=1797723357325 ms) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:02 PST
heartbeat age     : 4939 ms (4.9 s) — source local clock 2026-12-19 15:36:02 PST minus heartbeat at 1797723357325; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
heartbeat detail  : pid 21623, pass 7, mode LIVE — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:02 PST
result            : ALIVE — keeper process pid 21623 is up and the heartbeat is fresh (age 4939 ms at or below threshold 120000 ms)
```

### Case 2: dead pid 21657 (required: dead pid)

- Run: 2026-12-19 15:36:02 to 15:36:03 PST.
- Setup: reaped child `sleep 0.2` pid 21657, independent check `kill(pid, 0)`
  `ESRCH` and `/proc/21657` absent; lock `21657`; heartbeat pid 21657, at now
  minus 500 ms, pass 7, dryRun false.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : FAILED — pid 21657 from /tmp/m205-audit/state/keeper.lock is not alive — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:03 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:03 PST
last heartbeat    : 2026-12-19 15:36:02 PST (at=1797723362085 ms) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:03 PST
heartbeat age     : 1477 ms (1.5 s) — source local clock 2026-12-19 15:36:03 PST minus heartbeat at 1797723362085; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
heartbeat detail  : pid 21657, pass 7, mode LIVE — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:03 PST
FAILED: keeper process is dead — pid 21657 from /tmp/m205-audit/state/keeper.lock is not alive (signal 0)
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 3: missing lock file (required: missing lock file)

- Run: 2026-12-19 15:36:03 to 15:36:04 PST.
- Setup: lock file absent (`lockExists` false); heartbeat file present for
  live pid 21623, at now minus 700 ms, pass 7, dryRun false.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : FAILED — /tmp/m205-audit/state/keeper.lock cannot be read: file is missing — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:04 PST; liveness check not run
last heartbeat    : 2026-12-19 15:36:02 PST (at=1797723362919 ms) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:04 PST
heartbeat age     : 1756 ms (1.8 s) — source local clock 2026-12-19 15:36:04 PST minus heartbeat at 1797723362919; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
heartbeat detail  : pid 21623, pass 7, mode LIVE — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:04 PST
FAILED: keeper process state is UNKNOWN — /tmp/m205-audit/state/keeper.lock cannot be read: file is missing
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 4: stale heartbeat (required: stale heartbeat)

- Run: 2026-12-19 15:36:04 to 15:36:05 PST.
- Setup: live pid 21623; lock `21623`; heartbeat pid 21623, at 1797723184761 ms
  (2026-12-19 15:33:04 PST, 180000 ms before setup), pass 7, dryRun false.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : UP — pid 21623 — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:05 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:05 PST
last heartbeat    : 2026-12-19 15:33:04 PST (at=1797723184761 ms) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:05 PST
heartbeat age     : 181089 ms (181.1 s) — source local clock 2026-12-19 15:36:05 PST minus heartbeat at 1797723184761; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
heartbeat detail  : pid 21623, pass 7, mode LIVE — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:05 PST
FAILED: heartbeat is stale — age 181089 ms is above threshold 120000 ms (heartbeat source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:05 PST; age source local clock 2026-12-19 15:36:05 PST minus heartbeat at 1797723184761)
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 5: corrupt heartbeat, invalid JSON (required: corrupt heartbeat file)

- Run: 2026-12-19 15:36:05 to 15:36:06 PST.
- Setup: live pid 21623; lock `21623`; heartbeat file content `not json\n`.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : UP — pid 21623 — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:06 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:06 PST
last heartbeat    : FAILED — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: is not valid JSON: Unexpected token 'o', "not json — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:06 PST
FAILED: heartbeat is UNKNOWN — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: is not valid JSON: Unexpected token 'o', "not json
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 5b: corrupt heartbeat, valid JSON with missing fields (extra subcase)

- Run: 2026-12-19 15:36:06 to 15:36:07 PST.
- Setup: live pid 21623; lock `21623`; heartbeat file content `{"pid":123}\n`.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : UP — pid 21623 — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:07 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:07 PST
last heartbeat    : FAILED — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: is not a valid heartbeat (needs a positive integer pid, a finite at, a numeric pass and a boolean dryRun) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:07 PST
FAILED: heartbeat is UNKNOWN — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: is not a valid heartbeat (needs a positive integer pid, a finite at, a numeric pass and a boolean dryRun)
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 6a: unreadable state file, lock mode 000 (required: unreadable state file)

- Run: 2026-12-19 15:36:07 to 15:36:08 PST.
- Setup: live pid 21623; lock file mode 000, independent `readFileSync`
  result `EACCES`; heartbeat file readable, at now minus 900 ms, pass 7, dryRun
  false.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : FAILED — /tmp/m205-audit/state/keeper.lock cannot be read: could not be read: EACCES: permission denied, open '/tmp/m205-audit/state/keeper.lock' — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:08 PST; liveness check not run
last heartbeat    : 2026-12-19 15:36:06 PST (at=1797723366935 ms) — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:08 PST
heartbeat age     : 1773 ms (1.8 s) — source local clock 2026-12-19 15:36:08 PST minus heartbeat at 1797723366935; threshold 120000 ms from src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs
heartbeat detail  : pid 21623, pass 7, mode LIVE — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:08 PST
FAILED: keeper process state is UNKNOWN — /tmp/m205-audit/state/keeper.lock cannot be read: could not be read: EACCES: permission denied, open '/tmp/m205-audit/state/keeper.lock'
result            : FAILED — the keeper is not confirmed alive and beating
```

### Case 6b: unreadable state file, heartbeat mode 000 (required: unreadable state file)

- Run: 2026-12-19 15:36:08 to 15:36:09 PST.
- Setup: live pid 21623; lock `21623`; heartbeat file mode 000, independent
  `readFileSync` result `EACCES`.
- Exit code: **1**.

```text
keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.
keeper process    : UP — pid 21623 — source /tmp/m205-audit/state/keeper.lock read 2026-12-19 15:36:09 PST; liveness src/lock.ts isProcessAlive (signal 0 on this host) checked 2026-12-19 15:36:09 PST
last heartbeat    : FAILED — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: could not be read: EACCES: permission denied, open '/tmp/m205-audit/state/keeper-heartbeat.json' — source /tmp/m205-audit/state/keeper-heartbeat.json read 2026-12-19 15:36:09 PST
FAILED: heartbeat is UNKNOWN — /tmp/m205-audit/state/keeper-heartbeat.json cannot be read: could not be read: EACCES: permission denied, open '/tmp/m205-audit/state/keeper-heartbeat.json'
result            : FAILED — the keeper is not confirmed alive and beating
```

## 5. Required guarantees

| Guarantee | Evidence from the eight runs | Verdict |
| --- | --- | --- |
| Never prints a heartbeat age when the heartbeat source cannot be read or parsed | Cases 5, 5b and 6b have no `heartbeat age :` line. Harness flags `hasAgeLine: false` in all three. Each exits 1 with a `FAILED: heartbeat is UNKNOWN ...` line. | **PASS** |
| Never claims `alive` when it cannot read a source | Cases 3 and 6a (unreadable lock) print `keeper process : FAILED` and no `result : ALIVE`. Cases 5, 5b and 6b (unreadable or corrupt heartbeat) print `last heartbeat : FAILED` and no `result : ALIVE`. Case 2 (dead pid) prints no `UP` and no `result : ALIVE`. Harness flag `resultIsAlive: false` in all seven failure cases. | **PASS** |
| A failed read always exits non-zero with a loud reason line | All seven failure cases exit exactly 1 (no signal), stderr empty, each prints a `FAILED: ...` reason line and `result : FAILED`. No output prints `none`, and no missing read is shown as zero. | **PASS** |
| A live keeper still reports UP, heartbeat time, age and sources | Case 1 exits 0, prints process `UP`, last heartbeat 2026-12-19 15:35:57 PST, age 4939 ms against threshold 120000 ms, `result : ALIVE`, with source and PST read time on each value. | **PASS** |

Note on the word "alive": the fixed first line `keeper alive check: ...` contains
the word, and the failure text says `is not alive` (dead pid) or `not confirmed
alive and beating`. These are not liveness claims. The only positive tokens are
`keeper process : UP` and `result : ALIVE`. Both appear only in case 1.

## 6. Findings and limits

- No requirement failure found. All six requested cases pass, and the extra
  cases 5b, 6a and 6b also pass.
- Display note 1, not a requirement failure: in case 5 the Node `JSON.parse`
  message embeds the raw token `"not json` with no closing quote.
  `scripts/keeper-alive.ts:104-110` keeps the first line of the message and
  `:127` appends it to the reason. The result is the open quote shown in the
  case 5 output, and the `last heartbeat` line places its source suffix right
  after the open quote. The reason line is still loud, it starts `FAILED:`,
  it names `is not valid JSON` and the file, and the exit code is 1. Quoting
  or truncating the parser message would make the line cleaner.
- Display note 2, not a requirement failure: the unreadable file lines in cases
  6a and 6b say `cannot be read: could not be read: EACCES`. The duplicate
  phrase comes from `scripts/keeper-alive.ts:88` and `:119` together with
  `:147` and `:166`. The reason and the exit code are still correct and clear.
- Limit 1: this audit checks `scripts/keeper-alive.ts` at `eb2268d` on this
  Linux host. It does not run on the phone, does not run against a live keeper
  heartbeat and did not start or stop a keeper.
- Limit 2: liveness is signal 0 only (`src/lock.ts:35-44`). A zombie process or
  a pid reused by another process would read as alive. The m199 criticality
  entry already names this limit. This audit uses a live child and a reaped
  child, so it does not test those two cases.
- Limit 3: the `chmod 000` refusal needs a non-root user. These runs used uid
  33999048, not root, and confirmed `EACCES` on the side. A run as root would
  read through mode 000 and would not exercise the refused-read path.
- Limit 4: corrupt heartbeat was tested as invalid JSON and as valid JSON with
  missing fields. Other malformed shapes were not enumerated here; the type
  checks are in `src/heartbeat.ts:62-68`.

## 7. Checks run for this report

Run in the workspace on 2026-12-19 15:38 to 15:39 PST after the report and
INDEX row were written:

- `npm run check:docs` exit 0: `docs OK: 71 documents, links, anchors, fences,
  headings, phone commands, deploy rollbacks and npm scripts agree`.
- `npm run check:index` exit 0: `docs index OK: 100 entry(ies) resolve, 28
  audit/profit doc(s) listed`.
- `npm run check:commands` exit 0: `phone commands OK: 140 command block(s) in
  119 document(s); every line is single-line with no heredoc or !`.
- `node --import tsx --test tests/keeper-alive.test.ts` exit 0: tests 5, pass
  5, fail 0.
- `git diff --check` exit 0.
- A read of the report outside fenced code blocks found 0 em dash or en dash
  lines in the prose. Exact command output inside the fenced blocks keeps the
  em dash that the script prints.
