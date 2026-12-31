#!/usr/bin/env bash
# PURPOSE: Installs the `keeper` command on PATH for this checkout.
# Installs the `keeper` command on PATH for this checkout.
#
#   bash "$HOME/aave-keeper-base/deploy/termux/install.sh"
#
# On Termux PREFIX is /data/data/com.termux/files/usr, whose bin folder is
# already on PATH. The shim it writes is a tiny wrapper around
# deploy/termux/keeper-cli.sh in this checkout, so later `git pull` updates
# both the command and its code without a reinstall.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN_DIR="${PREFIX:+$PREFIX/bin}"
if [ -z "${BIN_DIR:-}" ]; then
  BIN_DIR="$HOME/.local/bin"
fi
BASH_BIN="$(command -v bash || true)"
if [ -z "$BASH_BIN" ]; then
  echo "keeper: bash was not found on PATH" >&2
  exit 1
fi

mkdir -p "$BIN_DIR"
SHIM="$BIN_DIR/keeper"
printf '%s\n' \
  "#!$BASH_BIN" \
  "exec \"$BASH_BIN\" \"$ROOT/deploy/termux/keeper-cli.sh\" \"\$@\"" \
  > "$SHIM"
chmod 700 "$SHIM"
echo "installed keeper at $SHIM"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "note: $BIN_DIR is not on PATH; add it to PATH before running keeper" ;;
esac
