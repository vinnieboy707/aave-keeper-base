#!/usr/bin/env bash
# PURPOSE: Keeps the keeper alive: check state/keeper.lock and restart when the keeper.
# Keeps the keeper alive: check state/keeper.lock and restart when the keeper
# pid is absent. The state/keeper-mode marker keeps a live keeper live.
#
# Death-loop breaker: a restart storm (more than KEEPER_SUPERVISOR_MAX_RESTARTS
# starts inside KEEPER_SUPERVISOR_RESTART_WINDOW_SECONDS) is not a keeper that
# needs another start. The supervisor stops, writes a loud report and alerts
# Chenzo, and stays stopped until a person clears the history file.
set -uo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

SCRIPT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT="${KEEPER_ROOT:-$SCRIPT_ROOT}"
cd "$ROOT" || exit 1
LOCK_FILE="${KEEPER_LOCK_FILE:-$ROOT/state/keeper.lock}"
MODE_FILE="${KEEPER_MODE_FILE:-$ROOT/state/keeper-mode}"
KEEPER_CLI="${KEEPER_CLI:-$ROOT/deploy/termux/keeper-cli.sh}"
SLEEP_SECONDS="${KEEPER_SUPERVISOR_SLEEP_SECONDS:-10}"
ONCE="${KEEPER_SUPERVISOR_ONCE:-0}"
MAX_RESTARTS="${KEEPER_SUPERVISOR_MAX_RESTARTS:-3}"
RESTART_WINDOW_SECONDS="${KEEPER_SUPERVISOR_RESTART_WINDOW_SECONDS:-3600}"
HISTORY_FILE="${KEEPER_SUPERVISOR_HISTORY_FILE:-$ROOT/state/keeper-supervisor-restarts}"
REPORT_FILE="${KEEPER_SUPERVISOR_REPORT_FILE:-$ROOT/state/keeper-supervisor-death-loop.txt}"

case "$MAX_RESTARTS" in
  ''|*[!0-9]*) echo "keeper supervisor: FAILED: KEEPER_SUPERVISOR_MAX_RESTARTS is not a positive integer" >&2; exit 1 ;;
esac
case "$RESTART_WINDOW_SECONDS" in
  ''|*[!0-9]*) echo "keeper supervisor: FAILED: KEEPER_SUPERVISOR_RESTART_WINDOW_SECONDS is not a positive integer" >&2; exit 1 ;;
esac
if [ "$MAX_RESTARTS" -lt 1 ] || [ "$RESTART_WINDOW_SECONDS" -lt 1 ]; then
  echo "keeper supervisor: FAILED: restart limit and window must be at least 1" >&2
  exit 1
fi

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

alert_restart() {
  local outcome="$1"
  if ! command -v node >/dev/null 2>&1; then
    echo "keeper supervisor: alert FAILED: node is not on PATH" >&2
    return 1
  fi
  (
    cd "$SCRIPT_ROOT" || exit 1
    node --import tsx --input-type=module -e "import { alertConfigFromEnv, sendAlert } from './src/alerts.ts'; import { loadEnvLayers } from './src/secrets.ts'; import { MAINNET_KEEPER_ENV } from './src/phone-command.ts'; loadEnvLayers(); const env = { ...process.env }; if (!env.ALERT_NTFY_URL) env.ALERT_NTFY_URL = MAINNET_KEEPER_ENV.ALERT_NTFY_URL; if (!env.ALERT_NTFY_TOPIC) env.ALERT_NTFY_TOPIC = MAINNET_KEEPER_ENV.ALERT_NTFY_TOPIC; await sendAlert(alertConfigFromEnv(env), { level: 'warn', message: 'keeper supervisor: keeper was down; ' + (process.argv[1] ?? 'restart attempted'), meta: { source: 'keeper-supervisor' } });" "$outcome"
  )
}

# Append this start attempt to the history, drop entries outside the window,
# and print the number of attempts inside the window.
record_restart_attempt() {
  local now cutoff
  now="$(date +%s)"
  cutoff=$((now - RESTART_WINDOW_SECONDS))
  local dir
  dir="$(dirname "$HISTORY_FILE")"
  mkdir -p "$dir" || return 1
  local tmp="${HISTORY_FILE}.tmp.$$"
  {
    if [ -f "$HISTORY_FILE" ]; then
      local ts
      while IFS= read -r ts; do
        case "$ts" in
          ''|*[!0-9]*) continue ;;
        esac
        if [ "$ts" -ge "$cutoff" ]; then printf '%s\n' "$ts"; fi
      done < "$HISTORY_FILE"
    fi
    printf '%s\n' "$now"
  } > "$tmp" || return 1
  mv "$tmp" "$HISTORY_FILE" || return 1
  wc -l < "$HISTORY_FILE" | tr -d ' '
}

write_death_loop_report() {
  local count="$1" now
  now="$(date +%s)"
  local dir
  dir="$(dirname "$REPORT_FILE")"
  mkdir -p "$dir" || true
  {
    echo "DEATH LOOP: keeper supervisor stopped restarting the keeper"
    echo "at=$(date -u +%Y-%m-%dT%H:%M:%SZ) epoch=$now"
    echo "restarts=$count max=$MAX_RESTARTS windowSeconds=$RESTART_WINDOW_SECONDS"
    echo "history=$HISTORY_FILE"
    echo "action=stopped; no further start until a person clears the history file"
    echo "No transaction was sent and no funds moved."
  } > "$REPORT_FILE"
}

start_keeper() {
  local count status
  count="$(record_restart_attempt)" || {
    echo "keeper supervisor: FAILED: could not record the restart attempt in $HISTORY_FILE" >&2
    return 1
  }
  if [ "$count" -gt "$MAX_RESTARTS" ]; then
    write_death_loop_report "$count"
    echo "keeper supervisor: DEATH LOOP: $count restarts in ${RESTART_WINDOW_SECONDS}s (max $MAX_RESTARTS); stopped. Report: $REPORT_FILE" >&2
    alert_restart "DEATH LOOP: $count restarts in ${RESTART_WINDOW_SECONDS}s (max $MAX_RESTARTS); stopped until a person clears $HISTORY_FILE" || echo "keeper supervisor: alert FAILED" >&2
    return 2
  fi
  if [ ! -f "$KEEPER_CLI" ]; then
    echo "keeper supervisor: missing $KEEPER_CLI" >&2
    alert_restart "start failed: missing keeper command" || true
    return 1
  fi
  local command="start"
  if [ -f "$MODE_FILE" ]; then
    local mode=""
    IFS= read -r mode < "$MODE_FILE" || true
    if [ "${mode:-}" = "live" ]; then command="live"; fi
  fi
  echo "keeper supervisor: keeper is down; starting it ($command)"
  status=0
  bash "$KEEPER_CLI" "$command" || status=$?
  if [ "$status" -eq 0 ]; then
    alert_restart "restarted keeper ($command)" || echo "keeper supervisor: alert FAILED" >&2
  else
    alert_restart "keeper $command failed with status $status" || echo "keeper supervisor: alert FAILED" >&2
  fi
  return "$status"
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
  status=0
  run_once || status=$?
  if [ "$status" -eq 2 ]; then
    exit 2
  fi
  sleep "$SLEEP_SECONDS"
done
