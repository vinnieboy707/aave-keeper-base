# Keeper terminal logs and help design

Date: 2026-12-18
Owner: buffy
Status: accepted design for a small change (Chenzo said "just dive in" at 02:15 PT)

## Intent and why

The phone keeper is operated through one command, `keeper`. The current
`keeper logs` prints a fixed 30-line snapshot with a one-line file name. It
does not say how old the file is, how big it is, or whether the keeper is still
running. When the keeper stops or a long pass runs, the operator has to run
`keeper logs` again and guess whether new lines exist.

`keeper help` prints one flat list. It shows command forms, but not exit codes,
option limits, or one worked example per command. On a phone screen this makes
the safe path harder to see.

This design makes logs trustworthy at a glance and makes help specific on
demand. It adds no new subcommand and no network call.

## Goals

- `keeper logs` shows which file was chosen, how fresh it is, and whether the
  keeper process is up.
- `keeper logs --follow` prints the last 30 lines, then streams new lines until
  the keeper stops or the operator presses Ctrl+C.
- `keeper logs --lines N` selects 1 to 500 lines instead of the fixed 30.
- `keeper help` stays short and lists every command, as today.
- `keeper help <command>` shows the exact form, options, exit codes, one
  example, and the safety note for that command.
- Missing files and bad options fail with plain words and exit code 1.
- No key, password, token, or secret environment value can appear in log headers
  or help output.

## Non-goals

- No log upload, relay push, or remote follow.
- No log rotation policy change and no change to the log file paths
  `logs/keeper-dry.log` and `logs/keeper-live.log`.

## Anti-goals

- A missing log must never look like a successful empty log.
- `keeper help` and `keeper logs` must not read the chain, open a socket, or
  require environment secrets.
- Following a live keeper must not hide that the keeper stopped.

## Constraints

- Phone target is Termux with Node 20 and a narrow terminal.
- Logs are written with mode 600 by `launchKeeper`; this design only reads them.
- Existing parser rules refuse unknown arguments. New flags keep that rule.
- Existing tests require `keeper help` to name every subcommand and require
  `keeper logs` to use the shared `lastLines` helper.
- No new dependency.

## Approaches

1. **Extend the existing command (chosen).** `keeper logs` keeps its optional
   `dry|live` argument and gains `--lines N` and `--follow`. `keeper help` gains
   an optional command name. Tradeoff: the parser and tests must cover more
   options, but the phone command surface stays one list and one log command.
2. **Add `keeper tail`.** Keep `logs` as a snapshot and add a separate follow
   command. Tradeoff: two commands overlap, help grows, and operators must learn
   which one to run.
3. **Push logs to ntfy or the relay.** The operator could read logs from another
   device. Tradeoff: it moves operational text off the phone, adds secret and
   retention risk, and breaks the local-only read promise. Rejected.

## Design

**How it gets made:** TypeScript in the existing `scripts/keeper-command.ts`
and `src/phone-command.ts`, using Node built-in file and stat calls only.

### Command forms

```text
keeper help
keeper help <command>
keeper logs
keeper logs dry
keeper logs live
keeper logs --lines 100
keeper logs live --follow
```

### Parser

`parseKeeperCommand` accepts for `logs`: at most one of `dry` or `live`, at
most one `--lines N`, and at most one `--follow` or `-f`. `N` is a whole number
from 1 to 500. Unknown options, repeated options, missing values, `0`, negative
numbers, and values above 500 are refused with an error that names the bad
value and the accepted range.

`help` accepts zero or one known command name. An unknown name fails with the
list of valid names. Every other subcommand keeps its current argument rules.

### Log snapshot

The log command chooses the file in this order: the named `dry` or `live` file;
with no name, the newest existing log by modification time. With no existing
log, it keeps the current plain error and exit code 1.

The header has one line:

```text
--- logs/keeper-live.log | 18.4 KB | last write 2026-12-18T10:34:10Z | keeper UP pid 1234 | last 30 lines ---
```

The header uses file size, file modification time in UTC, and the existing lock
file check. If the lock is stale it says `keeper DOWN (stale lock pid N)`, and
if there is no lock it says `keeper DOWN`. File contents print after the header
using the shared `lastLines` helper. An empty file prints `(the log is empty)`.

### Follow mode

`--follow` prints the header and the last 30 lines (or `--lines N`), then polls
the file every 500 ms. When the file grows, it prints only the new bytes. A
UTF-8 decoder carries partial characters across reads so a split character is
not corrupted. If the file shrinks, it resets its offset to the start.

When the keeper process is down and the file size is unchanged for two
consecutive polls, it prints `keeper stopped; log tail ended.` and exits 0.
Ctrl+C exits with 130. `--follow` on a missing log fails before waiting.

The command reads no environment secrets. It prints only file metadata, lock
state, and log lines already on disk.

### Help output

`keeper help` keeps the current short list, with one added line showing
`keeper help <command>`. `keeper help <command>` prints a small block with
usage, accepted options, exit codes, one example, and one safety line. For
owner steps, the safety line says that the key or keystore password is never
printed or passed in argv. Exit code is 0 for a known command and 1 for an
unknown command.

### Exit codes

| Code | When |
| --- | --- |
| 0 | Help shown, log snapshot shown, or follow ended because the keeper stopped |
| 1 | Missing log, bad option, unknown command, or unreadable file |
| 130 | Operator pressed Ctrl+C during follow |

### Files a builder will touch

- `src/phone-command.ts`: parse `--lines`, `--follow`, and `help <command>`.
- `scripts/keeper-command.ts`: metadata header, follow loop, per-command help.
- `tests/keeper-command.test.ts`: parser refusals, header fields, follow append
  and stop, empty and missing logs, help text and secret sentinel checks.
- `docs/TERMUX.md` and `docs/RUNBOOK.md`: document new flags and exit codes.

## Decisions and what is left to the builder

- Chosen approach: extend the existing `keeper logs` and `keeper help` commands.
- Follow uses 500 ms polling, not file-system watch events, because polling is
  predictable under Termux.
- Follow stops on a dead keeper after one quiet second, so a crashed keeper is
  not mistaken for a live stream.
- The builder chooses exact helper names and test fixtures. The builder must
  keep existing strict argument refusal, keep all current help command names,
  and prove with a test that a sentinel secret in the environment never appears
  in help or log header output.
