#!/usr/bin/env bash
# PURPOSE: Writes ~/.termux/boot/start-keeper.sh so Termux:Boot starts the keeper on boot.
# Writes ~/.termux/boot/start-keeper.sh so Termux:Boot starts the keeper on boot.
# This bite only writes the boot script; it does not start the keeper.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

HOME_DIR="${HOME:-/data/data/com.termux/files/home}"
BOOT_DIR="$HOME_DIR/.termux/boot"
BOOT_SCRIPT="$BOOT_DIR/start-keeper.sh"

mkdir -p "$BOOT_DIR"
chmod 700 "$HOME_DIR/.termux" "$BOOT_DIR" 2>/dev/null || true

printf '%s\n' \
  '#!/data/data/com.termux/files/usr/bin/bash' \
  'export HOME="${HOME:-/data/data/com.termux/files/home}"' \
  'export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"' \
  'export PATH="$PREFIX/bin:$PATH"' \
  'ROOT=""' \
  'for candidate in "$HOME/akk" "$HOME/aave-keeper-base" "$HOME/akb-main"; do' \
  '  if [ -f "$candidate/deploy/termux/keeper-cli.sh" ]; then ROOT="$candidate"; break; fi' \
  'done' \
  'if [ -z "$ROOT" ]; then echo "aave-keeper: checkout not found under $HOME" >&2; exit 1; fi' \
  'cd "$ROOT" || exit 1' \
  'if command -v termux-wake-lock >/dev/null 2>&1; then' \
  '  termux-wake-lock >/dev/null 2>&1 || true' \
  'fi' \
  'mkdir -p "$ROOT/logs"' \
  'if command -v pm2 >/dev/null 2>&1; then' \
  '  pm2 resurrect >> "$ROOT/logs/keeper-supervisor.log" 2>&1 || true' \
  '  if ! pm2 describe aave-keeper-supervisor >/dev/null 2>&1; then' \
  '    pm2 start "$ROOT/deploy/termux/keeper-supervisor.sh" --name aave-keeper-supervisor --interpreter bash --restart-delay 5000 >> "$ROOT/logs/keeper-supervisor.log" 2>&1 || true' \
  '    pm2 save >> "$ROOT/logs/keeper-supervisor.log" 2>&1 || true' \
  '  fi' \
  'else' \
  '  nohup bash "$ROOT/deploy/termux/keeper-supervisor.sh" >> "$ROOT/logs/keeper-supervisor.log" 2>&1 &' \
  'fi' \
  > "$BOOT_SCRIPT"
chmod 700 "$BOOT_SCRIPT"
echo "wrote $BOOT_SCRIPT"
