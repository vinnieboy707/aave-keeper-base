#!/usr/bin/env bash
# Pins the facts build's exit contract: a measurement that failed must fail the
# run, and the failure text must be kept in docs/reports/facts.json rather than
# discarded.
#
#   npm run test:facts
#
# A stub `npm` stands in for `verify`, `test` and `preflight`, and the script
# runs in a temporary directory, so nothing here touches the real facts file,
# the network or the repository.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SCRIPT=$ROOT/scripts/reports-facts.ts
TSX=$ROOT/node_modules/.bin/tsx
fail=0

if [ ! -x "$TSX" ]; then
  echo "test:facts needs the dependencies: run npm ci" >&2
  exit 1
fi

check() { # check <what> <want> <got>
  if [ "$2" = "$3" ]; then
    printf 'ok   %s\n' "$1"
  else
    printf 'FAIL %s (want %q, got %q)\n' "$1" "$2" "$3"
    fail=1
  fi
}

contains() { # contains <what> <needle> <haystack>
  case "$3" in
    *"$2"*) printf 'ok   %s\n' "$1" ;;
    *)
      printf 'FAIL %s (missing %q)\n' "$1" "$2"
      fail=1
      ;;
  esac
}

lacks() { # lacks <what> <needle> <haystack>
  case "$3" in
    *"$2"*)
      printf 'FAIL %s (unexpected %q)\n' "$1" "$2"
      fail=1
      ;;
    *) printf 'ok   %s\n' "$1" ;;
  esac
}

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/work/tests"
FACTS=$tmp/work/docs/reports/facts.json

cat >"$tmp/bin/npm" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$STUB_LOG"
case "$*" in
  "run verify")
    if [ "${STUB_GATE:-ok}" = ok ]; then
      echo 'verify: every gate passed'
      exit 0
    fi
    echo 'organization violation: deploy/ is not allowlisted'
    exit 7
    ;;
  "test")
    if [ "${STUB_TESTS:-ok}" = ok ]; then
      printf 'pass 3\nfail 0\n'
      exit 0
    fi
    printf 'pass 2\nfail 1\n'
    exit 1
    ;;
  "run preflight")
    echo '25/29 checks passed'
    exit 1
    ;;
esac
echo "stub npm: unhandled arguments $*" >&2
exit 1
STUB
chmod +x "$tmp/bin/npm"
export PATH="$tmp/bin:$PATH"
export STUB_LOG="$tmp/calls"

build() { # build <args...>; sets status
  : >"$STUB_LOG"
  (cd "$tmp/work" && "$TSX" "$SCRIPT" "$@") >"$tmp/out" 2>"$tmp/err"
  status=$?
}

field() { # field <dotted.path> in the facts file the last build wrote
  FACTS="$FACTS" FIELD="$1" node -e '
    const fs = require("node:fs");
    const f = JSON.parse(fs.readFileSync(process.env.FACTS, "utf8"));
    const v = process.env.FIELD.split(".").reduce((o, k) => (o == null ? o : o[k]), f);
    process.stdout.write(String(v));
  '
}

# --- a green build ------------------------------------------------------------
build
check 'a green gate exits 0' 0 "$status"
contains 'the gate is run by default' 'run verify' "$(cat "$STUB_LOG")"
check 'gate.ok is recorded' true "$(field gate.ok)"
check 'the test count comes from the runner' 3 "$(field tests.pass)"
check 'preflight is recorded, not fatal' 25 "$(field preflight.pass)"
check 'an unmeasured balance is null, never zero' null "$(field balances.ownerEth)"
contains 'the balance says why it is unmeasured' 'no owner address' "$(field balances.detail)"

# --- a failed gate ------------------------------------------------------------
export STUB_GATE=fail
build
check 'a failed gate exits 1' 1 "$status"
check 'the failure is recorded, not hidden' false "$(field gate.ok)"
contains 'the recorded detail names the exit status' 'exited 7' "$(field gate.detail)"
contains 'the failing output is kept in the record' 'organization violation' "$(field gate.output)"
unset STUB_GATE

# --- a failed test run --------------------------------------------------------
export STUB_TESTS=fail
build
check 'a failing test run exits 1' 1 "$status"
check 'the failing count is recorded' 1 "$(field tests.fail)"
unset STUB_TESTS

# --- --no-gate ---------------------------------------------------------------
export STUB_GATE=fail
build --no-gate
check '--no-gate exits 0 when verify would fail' 0 "$status"
check '--no-gate records no gate result' null "$(field gate.ok)"
lacks '--no-gate does not run the gate' 'run verify' "$(cat "$STUB_LOG")"
unset STUB_GATE

if ((fail)); then
  echo 'reports:facts: FAILED'
  exit 1
fi
echo 'reports:facts: ok (gate and test status reach the exit code, and the record)'
