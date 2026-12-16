#!/usr/bin/env bash
# Keeps the keeper alive: check state/keeper.lock and run keeper start when the
# keeper pid is absent. Run it in a loop from the boot script or cron.
set -uo pipefail

ROOT="${KEEPER_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$ROOT" || exit 1
LOCK_FILE="${KEEPER_LOCK_FILE:-$ROOT/state/keeper.lock}"
KEEPER_CLI="${KEEPER_CLI:-$ROOT/deploy/termux/keeper-cli.sh}"
SLEEP_SECONDS="${KEEPER_SUPERVISOR_SLEEP_SECONDS:-10}"
ONCE="${KEEPER_SUPERVISOR_ONCE:-0}"

keeper_running() {
  [ -f "$LOCK_FILE" ] || return 1
  local pid=""
  IFS= read -r pid _ < "$LOCK_FILE" || true
  case "${pid:-}" in
    ''|*[!0-9]*) return 1 ;;
  esac
  kill -0 "$pid" 2>/dev/null || return 1
  if [ -r "/proc/$pid/cmdline" ]; then
    local cmdline
    cmdline="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)"
    case "$cmdline" in
      *"src/index.ts"*|*"dist/index.js"*) ;;
      *) return 1 ;;
    esac
  fi
  return 0
}

start_keeper() {
  if [ ! -f "$KEEPER_CLI" ]; then
    echo "keeper supervisor: missing $KEEPER_CLI" >&2
    return 1
  fi
  echo "keeper supervisor: keeper is down; starting it"
  bash "$KEEPER_CLI" start
}

run_once() {
  if keeper_running; then
    echo "keeper supervisor: keeper is running"
    return 0
  fi
  start_keeper
}

if [ "$ONCE" = "1" ]; then
  run_once
  exit $?
fi

while true; do
  run_once || true
  sleep "$SLEEP_SECONDS"
done
