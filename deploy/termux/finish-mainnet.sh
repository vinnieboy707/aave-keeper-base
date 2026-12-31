#!/usr/bin/env bash
# PURPOSE: One-line phone command: check the mainnet keeper and finish its four steps.
# One-line phone command: check the mainnet keeper and finish its four steps.
#
#   DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
#   LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
#   LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh --reset-keys
#
# The script finds this checkout from its own path. It never puts a key, a
# password or a token on the command line; the Node finisher reads those with
# echo off. DRY_RUN=1 prompts for no key, writes no secret and sends nothing;
# it runs the readiness gate, starts a dry keeper, checks liveness and stops it.
# Without LIVE=1 the run stays in dry mode.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--reset-keys" ]; }; then
  echo "finish: unknown argument. Run it with no arguments or only --reset-keys." >&2
  exit 2
fi
if [ "$#" -eq 1 ]; then
  export RESET_KEYS=1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "finish: node is not on PATH. Run: pkg install -y nodejs-lts" >&2
  exit 1
fi
if [ ! -d node_modules/tsx ]; then
  echo "finish: dependencies are missing in $ROOT. Run: cd \"$ROOT\" && npm ci" >&2
  exit 1
fi

# Stop any old keeper (pm2, socket pid file, stale lock, raw pid) before LIVE.
# A stale keeper is the exact 02:38 blocker: keeper live refuses while one runs.
if [ "${LIVE:-}" = "1" ] && [ "${DRY_RUN:-}" != "1" ] && [ "${DRY_RUN:-}" != "true" ] && [ "${DRY_RUN:-}" != "TRUE" ]; then
  node scripts/stop-old-keeper.mjs
  if [ "${FINISH_STOP_ONLY:-}" = "1" ]; then exit 0; fi
fi

exec node --import tsx scripts/finish-mainnet.ts
