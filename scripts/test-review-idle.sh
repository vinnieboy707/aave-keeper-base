#!/usr/bin/env bash
# PURPOSE: Operator script that runs test review idle for aave-keeper-base.
# Pins the review loop's contract: its arguments, the gates it runs, and the
# status a timer depends on.
#
#   npm run test:review
#
# A stub `npm` goes first on PATH, so no gate runs and nothing is read from
# `logs/`: what is under test is review-idle.sh, not the four gates. The stub
# records each script it is asked for, and can be told to fail one or to hang.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
LOOP=$ROOT/scripts/review-idle.sh
GATES='audit:verify check:loops timeline telemetry'
fail=0

check() { # check <what> <want> <got>
  if [ "$2" = "$3" ]; then
    printf 'ok   %s\n' "$1"
  else
    printf 'FAIL %s (want %q, got %q)\n' "$1" "$2" "$3"
    fail=1
  fi
}

contains() { # contains <what> <needle> <haystack>
  case "$3" in
    *"$2"*) printf 'ok   %s\n' "$1" ;;
    *)
      printf 'FAIL %s (missing %q)\n' "$1" "$2"
      fail=1
      ;;
  esac
}

lacks() { # lacks <what> <needle> <haystack>
  case "$3" in
    *"$2"*)
      printf 'FAIL %s (unexpected %q)\n' "$1" "$2"
      fail=1
      ;;
    *) printf 'ok   %s\n' "$1" ;;
  esac
}

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/work"

cat >"$tmp/bin/npm" <<'STUB'
#!/usr/bin/env bash
# Called as: npm run --silent <script> [args...]
script=$3
printf '%s\n' "$script" >> "$STUB_LOG"
shift 3
[ -n "${STUB_ARGS_LOG:-}" ] && printf '%s %s\n' "$script" "$*" >> "$STUB_ARGS_LOG"
if [ "${STUB_FAIL:-}" = "$script" ]; then
  echo "stub $script failed"
  exit 7
fi
if [ "${STUB_SLOW:-}" = "$script" ]; then sleep 2; fi
echo "stub $script output"
exit 0
STUB
chmod +x "$tmp/bin/npm"
export PATH="$tmp/bin:$PATH"
export STUB_LOG="$tmp/calls"
export STUB_ARGS_LOG="$tmp/args"

run_loop() { # run_loop <args...>; sets status, out and err
  : >"$STUB_LOG"
  : >"$STUB_ARGS_LOG"
  (cd "$tmp/work" && bash "$LOOP" "$@") >"$tmp/out" 2>"$tmp/err"
  status=$?
  out=$(cat "$tmp/out")
  err=$(cat "$tmp/err")
}

gates_run() { tr '\n' ' ' <"$STUB_LOG" | sed 's/ $//'; }

# --- arguments ----------------------------------------------------------------
run_loop --help
check 'help exits 0' 0 "$status"
contains 'help prints the usage' 'npm run review:idle -- --once' "$out"
check 'help runs no gate' '' "$(gates_run)"

run_loop --bogus
check 'an unknown argument exits 2' 2 "$status"
contains 'the unknown argument is named' 'unknown argument --bogus' "$err"
check 'an unknown argument runs no gate' '' "$(gates_run)"

for bad in 5 9 abc '' -1; do
  run_loop "--interval=$bad" --once
  check "--interval=$bad exits 2" 2 "$status"
  check "--interval=$bad runs no gate" '' "$(gates_run)"
done

run_loop --interval=010 --once
check '--interval=010 is ten seconds, not octal eight' 0 "$status"
run_loop --interval=10 --once
check '--interval=10, the minimum, is accepted' 0 "$status"

# --- one pass -----------------------------------------------------------------
run_loop --once
check 'a clean pass exits 0' 0 "$status"
check 'the pass runs every gate once, in order' "$GATES" "$(gates_run)"
check 'a clean pass reports four gates' 4 "$(grep -c '^ok   ' "$tmp/out")"
contains 'a clean pass says clean' '=== clean' "$out"
contains 'the telemetry board is streamed, not swallowed' 'stub telemetry output' "$out"
contains 'the audit gate demands a trail, not an empty chain' 'audit:verify -- --require' "$(cat "$tmp/args")"
check 'a passing gate keeps its output off the record' 0 "$(grep -c 'stub audit:verify output' "$tmp/out")"

export STUB_FAIL=audit:verify
run_loop --once
check 'a missing trail fails the pass' 1 "$status"
contains 'the audit gate is named with its status' 'FAIL audit-chain (exit 7)' "$out"
unset STUB_FAIL

run_loop --once
check 'the same pass is clean once the trail is back' 0 "$status"

export STUB_FAIL=check:loops
run_loop --once
check 'a failing gate exits 1' 1 "$status"
contains 'the failing gate is named with its status' 'FAIL loops (exit 7)' "$out"
contains 'a failed pass says findings' '=== findings' "$out"
check 'the gates after a failure still run' "$GATES" "$(gates_run)"
unset STUB_FAIL

# Every gate is a component of the pass: a failing one must never leave the pass
# reporting healthy or clean.
for gate in $GATES; do
  export STUB_FAIL=$gate
  run_loop --once
  check "a failing $gate component exits 1" 1 "$status"
  contains "a failing $gate component says findings" '=== findings' "$out"
  lacks "a failing $gate component is never called clean" '=== clean' "$out"
  unset STUB_FAIL
done

: >"$tmp/work/STOP"
run_loop --once
check 'STOP exits 1' 1 "$status"
contains 'STOP is reported as a finding' 'keeper_halted' "$out"
check 'the gates still run with STOP present' "$GATES" "$(gates_run)"
rm -f "$tmp/work/STOP"

# --- a chain that verified but stopped being written --------------------------
write_audit() { # write_audit <iso-timestamp>
  mkdir -p "$tmp/work/logs"
  printf '{"seq":1,"ts":"%s","prev":"%s","event":"t","hash":"x"}\n' "$1" "$(printf '0%.0s' {1..64})" \
    >"$tmp/work/logs/audit.jsonl"
}

write_audit "$(date -u +%FT%TZ)"
run_loop --once
check 'a recent audit line keeps the pass clean' 0 "$status"
lacks 'a recent audit line is not a silence finding' 'audit_silent' "$out"

write_audit "$(date -u -d '13 hours ago' +%FT%TZ)"
run_loop --once
check 'an audit line older than twelve hours is a finding' 1 "$status"
contains 'the silence is named as the monitor names it' 'FINDING audit_silent' "$out"
contains 'a stale pass says findings' '=== findings' "$out"
check 'the gates after the silence finding still run' "$GATES" "$(gates_run)"

write_audit "$(date -u -d '11 hours ago' +%FT%TZ)"
run_loop --once
check 'eleven hours of quiet is still clean; the threshold is twelve' 0 "$status"

: >"$tmp/work/logs/audit.jsonl"
run_loop --once
check 'an empty audit log is a finding, not a clean pass' 1 "$status"
contains 'the empty log is named' 'holds no audit line' "$out"

write_audit 'not-a-date'
run_loop --once
check 'a timestamp that cannot be read is a finding' 1 "$status"
contains 'the unreadable timestamp is named' 'audit_silent_unknown' "$out"
rm -rf "$tmp/work/logs"

# --- signals ------------------------------------------------------------------
# systemd sends TERM on TimeoutStartSec and on stop. Mid-pass that is a failed
# pass, not a clean one; between passes it is a clean stop.
export STUB_SLOW=audit:verify
: >"$STUB_LOG"
(cd "$tmp/work" && exec bash "$LOOP" --once) >"$tmp/out" 2>&1 &
pid=$!
sleep 1
kill -TERM "$pid" 2>/dev/null
wait "$pid"
check 'TERM during a pass exits 143' 143 "$?"
lacks 'a killed pass is not reported clean' '=== clean' "$(cat "$tmp/out")"
unset STUB_SLOW

: >"$STUB_LOG"
(cd "$tmp/work" && exec bash "$LOOP" --interval=10) >"$tmp/out" 2>&1 &
pid=$!
sleep 1
kill -TERM "$pid" 2>/dev/null
wait "$pid"
check 'TERM between passes exits 0' 0 "$?"

if ((fail)); then
  echo 'review-idle: FAILED'
  exit 1
fi
echo 'review-idle: ok (arguments, gate set, exit codes, signals)'
