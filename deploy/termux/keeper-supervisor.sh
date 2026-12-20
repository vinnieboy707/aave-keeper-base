#!/usr/bin/env bash
# Keeps the keeper alive: check state/keeper.lock and restart when the keeper
# pid is absent. The state/keeper-mode marker keeps a live keeper live.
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

start_keeper() {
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
  local status=0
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
  run_once || true
  sleep "$SLEEP_SECONDS"
done
