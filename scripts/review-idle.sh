#!/usr/bin/env bash
# The idle review loop: one read-only pass over the keeper's own records.
#
# It spawns no agent and calls no model. It runs the gates that already exist
# and prints what they said, so the supervisor owns the record: journald under
# systemd, `| tee -a logs/review.log` in a terminal, `>>` under cron.
#
# A failing check neither stops the pass nor the loop: a bad minute must not
# blind the next one. Exit status is 0 only when every check passed.
set -uo pipefail

usage() {
  cat <<'EOF'
npm run review:idle                    one pass every 300 s until SIGTERM
npm run review:idle -- --once          one pass, exit with its status
npm run review:idle -- --interval=60   seconds between passes (minimum 10)
EOF
}

INTERVAL=300
ONCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --once) ONCE=1 ;;
    --interval=*) INTERVAL="${1#--interval=}" ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "review:idle: unknown argument $1" >&2
      exit 2
      ;;
  esac
  shift
done
if ! [[ "$INTERVAL" =~ ^[0-9]+$ ]] || ((INTERVAL < 10)); then
  echo "review:idle: --interval takes whole seconds, minimum 10" >&2
  exit 2
fi

# Exit during the wait rather than after it, so `systemctl stop` is immediate.
trap 'exit 0' TERM INT

# run <label> <npm script> [args...]: one line when it passes, the whole
# output when it fails, because the failure text is the only actionable part.
run() {
  local label=$1 script=$2 out status
  shift 2
  if out=$(npm run --silent "$script" "$@" 2>&1); then
    echo "ok   $label"
  else
    status=$?
    printf 'FAIL %s (exit %s)\n%s\n' "$label" "$status" "$out"
    return 1
  fi
}

pass() {
  local worst=0
  echo "=== $(date -u +%FT%TZ) review pass"
  if [ -e STOP ]; then
    echo 'FINDING keeper_halted: STOP exists, so the keeper is not trading'
    worst=1
  fi
  run audit-chain audit:verify || worst=1
  run loops check:loops || worst=1
  run timeline timeline -- --check || worst=1
  run telemetry telemetry || worst=1
  echo "=== $([ "$worst" -eq 0 ] && echo clean || echo findings)"
  return "$worst"
}

while :; do
  pass
  status=$?
  ((ONCE)) && exit "$status"
  sleep "$INTERVAL" &
  wait $!
done
