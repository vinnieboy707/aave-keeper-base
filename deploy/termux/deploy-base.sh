#!/usr/bin/env bash
# PURPOSE: The one-line phone Base deploy: contracts/FlashLiquidator.sol on chain 8453.
# The one-line phone Base deploy: contracts/FlashLiquidator.sol on chain 8453.
#
#   cd "$HOME/aave-keeper-base" && bash deploy/termux/deploy-base.sh
#
# The wrapper loads the operator key from the phone secret file
# ($XDG_CONFIG_HOME/aave-keeper/secrets.env, default ~/.config), pins chain 8453,
# the public Base RPC and the constructor addresses, writes
# state/deploy-gate-stage.json from the newest real public.completed_stages row,
# runs the offline prepare check, then runs npm run deploy:contract -- --confirm.
# --confirm makes scripts/deploy.ts run npm run deploy:gate first. Nothing is sent
# without --confirm, DRY_RUN=true still forces a dry run, and a stale or missing
# stage row, a short balance, a failed read or a cost above DEPLOY_MAX_USD
# refuses with the reason. No key value is printed.
set -euo pipefail

if [ -z "${TERMUX_VERSION:-}" ] && [ "${PREFIX:-}" = "${PREFIX#*com.termux}" ]; then
  echo "This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md." >&2
  exit 1
fi

if [ "$#" -gt 0 ]; then
  echo "deploy-base: no arguments. This wrapper always runs the Base deploy with --confirm." >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "deploy-base: node is not on PATH. Run: pkg install -y nodejs-lts" >&2
  exit 1
fi
if [ ! -d node_modules/tsx ]; then
  echo "deploy-base: dependencies are missing in $ROOT. Run: cd \"$ROOT\" && npm ci" >&2
  exit 1
fi

SECRETS="${XDG_CONFIG_HOME:-$HOME/.config}/aave-keeper/secrets.env"
if [ ! -f "$SECRETS" ]; then
  echo "deploy-base: no phone secret file at $SECRETS. The operator key must be in it as PRIVATE_KEY (or KEYSTORE_FILE with KEYSTORE_PASSWORD), with SUPABASE_URL and a Supabase key for the deploy gate. Nothing was built and nothing was signed." >&2
  exit 1
fi

export CHAIN_ID=8453
export BASE_RPC_URL="${BASE_RPC_URL:-https://base.drpc.org}"
export RPC_URL="${RPC_URL:-https://base.drpc.org}"
export DEPLOYER_ADDRESS="${DEPLOYER_ADDRESS:-0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f}"
export OWNER_ADDRESS="${OWNER_ADDRESS:-0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a}"
export OPERATOR_ADDRESS="${OPERATOR_ADDRESS:-0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f}"
export DEPLOY_MAX_USD="${DEPLOY_MAX_USD:-1.00}"
unset DEPLOY_KEY DEPLOY_KEYSTORE_FILE DEPLOY_KEYSTORE_PASSWORD DEPLOY_KEYSTORE_PASSWORD_FILE DEPLOY_GATE_STAGE_JSON

echo "deploy-base: chain 8453 Base from ${DEPLOYER_ADDRESS}; cost ceiling \$${DEPLOY_MAX_USD} (DEPLOY_MAX_USD); operator key and Supabase names come from the phone secret file only (no value printed)"
node --import tsx scripts/deploy-stage.ts --latest
npm run -s deploy:universal -- --chain base
exec npm run -s deploy:contract -- --confirm
