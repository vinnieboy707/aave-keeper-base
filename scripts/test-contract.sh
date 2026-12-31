#!/usr/bin/env bash
# PURPOSE: Operator script that runs test contract for aave-keeper-base.
# Runs the Solidity suites. Forge is installed by foundryup, not npm.
#
# Two suites, two runs:
#
#   1. contracts/test       the product suite, built by foundry's own config;
#   2. tests-audit          the adversarial suite, kept outside contracts/ so it
#                           is never part of the canonical build or deploy path.
#
# The second run is not optional: a failing exploit test fails `npm run verify`.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

if ! command -v forge >/dev/null 2>&1; then
  echo "forge is not installed. Install it with: curl -L https://foundry.paradigm.xyz | bash && foundryup" >&2
  exit 1
fi

forge test "$@"
FOUNDRY_TEST=tests-audit forge test "$@"
