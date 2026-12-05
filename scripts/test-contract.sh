#!/usr/bin/env bash
# Runs the Solidity suite. Forge is installed by foundryup, not npm.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

if ! command -v forge >/dev/null 2>&1; then
  echo "forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
  exit 1
fi

forge test "$@"
