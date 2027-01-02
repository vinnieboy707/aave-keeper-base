#!/usr/bin/env bash
# PURPOSE: Installs the boot script, keeper supervisor and PM2 save/resurrect.
# Installs the boot script, keeper supervisor and PM2 save/resurrect.
# The paste-ready one-line caller is in docs/TERMUX.md.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_NAME="aave-keeper-supervisor"
SUPERVISOR="$ROOT/deploy/termux/keeper-supervisor.sh"

if [ ! -f "$SUPERVISOR" ]; then
  echo "keeper autostart: supervisor script is missing: $SUPERVISOR" >&2
  exit 1
fi

bash "$ROOT/deploy/termux/install.sh"

bash "$ROOT/deploy/termux/install-boot.sh"

if ! command -v pm2 >/dev/null 2>&1; then
  if command -v npm >/dev/null 2>&1; then
    npm install -g pm2
  else
    echo "keeper autostart: pm2 is missing and npm is missing; install nodejs-lts then rerun" >&2
    exit 1
  fi
fi
mkdir -p "$ROOT/logs"

if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  pm2 delete "$APP_NAME" >/dev/null 2>&1 || true
fi
pm2 start "$SUPERVISOR" --name "$APP_NAME" --interpreter bash --restart-delay 5000 --cwd "$ROOT"
ORACLE_NAME="aave-keeper-liquidation-oracle"
if pm2 describe "$ORACLE_NAME" >/dev/null 2>&1; then
  pm2 delete "$ORACLE_NAME" >/dev/null 2>&1 || true
fi
pm2 start npm --name "$ORACLE_NAME" --run liquidations:oracle --restart-delay 10000 --cwd "$ROOT" -- --loop
pm2 save

echo "installed boot script, supervisor, liquidation oracle and PM2 save/resurrect"
