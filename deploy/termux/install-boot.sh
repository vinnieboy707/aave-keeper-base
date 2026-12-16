#!/usr/bin/env bash
# Writes ~/.termux/boot/start-keeper.sh so Termux:Boot starts the keeper on boot.
# This bite only writes the boot script; it does not start the keeper.
set -euo pipefail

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
  'for candidate in "$HOME/aave-keeper-base" "$HOME/akb-main"; do' \
  '  if [ -f "$candidate/deploy/termux/keeper-cli.sh" ]; then ROOT="$candidate"; break; fi' \
  'done' \
  'if [ -z "$ROOT" ]; then echo "aave-keeper: checkout not found under $HOME" >&2; exit 1; fi' \
  'cd "$ROOT" || exit 1' \
  'if command -v termux-wake-lock >/dev/null 2>&1; then' \
  '  termux-wake-lock >/dev/null 2>&1 || true' \
  'fi' \
  'mkdir -p "$ROOT/logs"' \
  'nohup bash "$ROOT/deploy/termux/keeper-supervisor.sh" >> "$ROOT/logs/keeper-supervisor.log" 2>&1 &' \
  > "$BOOT_SCRIPT"
chmod 700 "$BOOT_SCRIPT"
echo "wrote $BOOT_SCRIPT"
