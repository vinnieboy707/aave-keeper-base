#!/usr/bin/env bash
# PURPOSE: The phone keeper command runner. Invoked by the keeper shim on PATH.
# The phone keeper command runner. Invoked by the keeper shim on PATH.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "keeper: node is not on PATH. Run: pkg install -y nodejs-lts" >&2
  exit 1
fi
if [ ! -d node_modules/tsx ]; then
  echo "keeper: dependencies are missing in $ROOT. Run: cd \"$ROOT\" && npm ci" >&2
  exit 1
fi

exec node --import tsx scripts/keeper-command.ts "$@"
