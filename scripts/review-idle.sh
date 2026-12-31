#!/usr/bin/env bash
# PURPOSE: Operator script that runs review idle for aave-keeper-base.
# The idle review loop: one read-only pass over the keeper's own records.
#
# It spawns no agent and calls no model. It runs the gates that already exist
# and prints what they said, so the supervisor owns the record: journald under
# systemd, `| tee -a logs/review.log` in a terminal, `>>` under cron.
#
# A failing check neither stops the pass nor the loop: a bad minute must not
# blind the next one. Exit status is 0 only when every check passed.
set -uo pipefail

MIN_INTERVAL=10
# An intact chain proves what was written, not that the keeper is still writing.
# 12 h is the same threshold as the `audit_silent` finding in src/ops.ts, so a
# journal grep and the monitor agree on what silence means.
AUDIT_SILENT_SECONDS=$((12 * 3600))

usage() {
  cat <<'EOF'
npm run review:idle                    one pass every 300 s until SIGTERM
npm run review:idle -- --once          one pass; non-zero if a gate failed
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
# Decimal, not arithmetic's octal: `--interval=010` is ten seconds.
if ! [[ "$INTERVAL" =~ ^[0-9]+$ ]]; then
  echo "review:idle: --interval takes whole seconds, minimum $MIN_INTERVAL" >&2
  exit 2
fi
INTERVAL=$((10#$INTERVAL))
if ((INTERVAL < MIN_INTERVAL)); then
  echo "review:idle: --interval takes whole seconds, minimum $MIN_INTERVAL" >&2
  exit 2
fi

# A stop between passes is clean; a stop during one is not. systemd's
# TimeoutStartSec sends TERM, and a gate killed before it printed has not
# passed, so `systemctl stop` mid-pass must not look like a clean one.
WAITING=0
on_stop() {
  ((WAITING)) && exit 0
  exit "$1"
}
trap 'on_stop 143' TERM
trap 'on_stop 130' INT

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

# report <label> <npm script> [args...]: stream the output, because the output
# is the report; only the status feeds the pass.
report() {
  local label=$1 script=$2 status
  shift 2
  if npm run --silent "$script" "$@"; then
    echo "ok   $label"
  else
    status=$?
    echo "FAIL $label (exit $status)"
    return 1
  fi
}

# audit_silence: the chain verified, but is its newest line recent? The keeper
# appends on start, on every decision and on stop, so a day of silence with the
# chain intact is a keeper that is not running, not a quiet market.
# A missing log returns 0 and leaves the finding to audit:verify.
audit_silence() {
  local file=${AUDIT_LOG:-logs/audit.jsonl} age
  [ -f "$file" ] || return 0
  age=$(node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const lines = readFileSync(process.argv[1], "utf8").split("\n").filter((line) => line.trim() !== "");
    const last = lines.at(-1);
    if (last === undefined) { console.log("none"); process.exit(0); }
    const at = Date.parse(JSON.parse(last).ts ?? "");
    console.log(Number.isFinite(at) ? Math.floor((Date.now() - at) / 1000) : "unknown");
  ' "$file" 2>/dev/null)
  if [ "$age" = none ]; then
    printf 'FINDING audit_silent: %s holds no audit line; the keeper has not recorded a run\n' "$file"
    return 1
  fi
  if [ "$age" = unknown ] || ! [[ "$age" =~ ^-?[0-9]+$ ]]; then
    printf 'FINDING audit_silent_unknown: cannot read the last timestamp in %s\n' "$file"
    return 1
  fi
  if ((age > AUDIT_SILENT_SECONDS)); then
    printf 'FINDING audit_silent: the last audit line is %ss old (limit %ss) — the keeper may have stopped\n' "$age" "$AUDIT_SILENT_SECONDS"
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
  # --require: on this host the trail should already exist, so a log that is
  # gone is a finding, not an empty chain that verifies vacuously.
  if run audit-chain audit:verify -- --require; then
    audit_silence || worst=1
  else
    worst=1
  fi
  run loops check:loops || worst=1
  run timeline timeline -- --check || worst=1
  report telemetry telemetry || worst=1
  if ((worst)); then echo '=== findings'; else echo '=== clean'; fi
  return "$worst"
}

while :; do
  pass
  status=$?
  ((ONCE)) && exit "$status"
  WAITING=1
  sleep "$INTERVAL" &
  wait $!
  WAITING=0
done
