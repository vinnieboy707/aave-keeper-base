#!/usr/bin/env bash
# Runs the Solidity suite. Forge is installed by foundryup, not npm.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

if ! command -v forge >/dev/null 2>&1; then
  echo "forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
  exit 1
fi

# Fork suites need a live RPC and a pinned block; they run only through
# `npm run test:fork`, which reports a suite that could not run as FAILED rather
# than passing over it. Without this the mainnet suite would run against a local
# chain id and fail the offline build.
forge test --no-match-path 'contracts/test/*fork*.sol' "$@"
