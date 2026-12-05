#!/usr/bin/env bash
# The idle review loop.
#
#   npm run review:idle                    pass every 300 s until SIGTERM
#   npm run review:idle -- --once          one pass, exit with its status
#   npm run review:idle -- --interval=60   seconds between passes (min 10)
#
# This is the only shape an "always running reviewer" takes here: a host
# process on a timer, not an agent. It spawns nothing, calls no model, edits no
# file, and appends what it saw to logs/review.log (logs/ is not committed).
#
# Every pass runs the read-only checks that catch the failures this project has
# actually had: a broken audit chain, a gate that no longer closes, a ramp step
# taken out of order, a keeper that has gone quiet. A failing check is logged
# with its exit status and the loop continues, so one bad pass cannot blind the
# next one.
set -uo pipefail

INTERVAL=300
ONCE=0
for arg in "$@"; do
  case "$arg" in
    --once) ONCE=1 ;;
    --interval=*) INTERVAL="${arg#--interval=}" ;;
    -h | --help)
      sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "review:idle: unknown argument $arg" >&2
      exit 2
      ;;
  esac
done

case "$INTERVAL" in
  '' | *[!0-9]*)
    echo "review:idle: --interval takes whole seconds" >&2
    exit 2
    ;;
esac
if [ "$INTERVAL" -lt 10 ]; then
  echo "review:idle: minimum interval is 10 s" >&2
  exit 2
fi

LOG=logs/review.log
mkdir -p logs

pass() {
  local worst=0
  local status=0
  local out=''
  echo "=== $(date -u +%FT%TZ) review pass ==="
  if [ -e STOP ]; then
    echo 'FINDING keeper_halted: STOP exists, so the keeper is not trading.'
    worst=1
  fi
  for check in audit:verify check:loops 'timeline -- --check' telemetry; do
    # The argument is a command line, split on purpose.
    # shellcheck disable=SC2086
    if out=$(npm run --silent $check 2>&1); then
      printf '%s\n' "$out"
    else
      status=$?
      printf 'CHECK FAILED npm run %s (exit %s)\n%s\n' "$check" "$status" "$out"
      worst=1
    fi
  done
  echo "=== pass done: $([ "$worst" -eq 0 ] && echo clean || echo findings) ==="
  return "$worst"
}

while :; do
  tmp=$(mktemp)
  pass >"$tmp" 2>&1
  status=$?
  cat "$tmp"
  cat "$tmp" >>"$LOG"
  rm -f "$tmp"
  if [ "$ONCE" -eq 1 ]; then
    exit "$status"
  fi
  sleep "$INTERVAL" &
  wait $!
done
