#!/usr/bin/env bash
# PURPOSE: Operator script that runs test audit verify for aave-keeper-base.
# Pins audit-verify's exit contract: a missing log is empty by default, a
# failure when the caller says a trail should be there, and a broken chain never
# exits 0.
#
#   npm run test:audit
#
# The real script runs against temporary files (AUDIT_LOG), so what is under
# test is the status an unattended caller sees, not the chain itself:
# tests/audit-chain.test.ts attacks the chain.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SCRIPT=$ROOT/scripts/audit-verify.ts
TSX=$ROOT/node_modules/.bin/tsx
fail=0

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

verify() { # verify <file> [args...]; sets status, out and err
  local file=$1
  shift
  AUDIT_LOG=$file "$TSX" "$SCRIPT" "$@" >"$tmp/out" 2>"$tmp/err"
  status=$?
  out=$(cat "$tmp/out")
  err=$(cat "$tmp/err")
}

# --- a log that is not there --------------------------------------------------
verify "$tmp/absent.jsonl"
check 'a missing log exits 0 by default' 0 "$status"
contains 'the missing log is reported as empty' 'no log yet' "$out"
lacks 'a missing log is never called hash-linked' 'hash-linked' "$out"

verify "$tmp/absent.jsonl" --require
check '--require turns a missing log into a failure' 1 "$status"
contains 'the missing log is named' 'MISSING' "$err"
lacks 'a required-but-missing log is not reported as verified' 'hash-linked' "$out"
if [ -e "$tmp/absent.jsonl" ]; then
  printf 'FAIL %s\n' 'a missing log leaves no file behind'
  fail=1
else
  printf 'ok   %s\n' 'a missing log leaves no file behind'
fi

# --- a file with no line is not a verified chain ------------------------------
: >"$tmp/empty.jsonl"
verify "$tmp/empty.jsonl"
check 'an empty log passes without --require, for a fresh checkout' 0 "$status"
contains 'an empty log is verified, not reported missing' '0 line(s), hash-linked' "$out"

verify "$tmp/empty.jsonl" --require
check '--require fails a log with no line at all' 1 "$status"
contains 'the empty required log is named' 'EMPTY' "$err"
lacks 'an empty required log is not reported as verified' 'hash-linked' "$out"

# --- a chain that links -------------------------------------------------------
AUDIT_LOG=$tmp/audit.jsonl node --import tsx --input-type=module \
  -e "import { appendAudit } from '$ROOT/src/policy.ts'; appendAudit({ event: 'test' });" ||
  {
    echo 'FAIL could not write a test chain' >&2
    fail=1
  }
verify "$tmp/audit.jsonl" --require
check 'a valid chain exits 0' 0 "$status"
contains 'a valid chain reports its line count' '1 line(s), hash-linked' "$out"

# --- a chain that does not ----------------------------------------------------
printf 'not json\n' >"$tmp/audit.jsonl"
verify "$tmp/audit.jsonl" --require
check 'a broken chain exits 1' 1 "$status"
contains 'the break is reported' 'BROKEN' "$err"
contains 'the reason is kept' 'not JSON' "$err"

# --- arguments ----------------------------------------------------------------
verify "$tmp/audit.jsonl" --bogus
check 'an unknown argument exits 2' 2 "$status"
contains 'the unknown argument is named' 'unknown argument --bogus' "$err"

if ((fail)); then
  echo 'audit:verify: FAILED'
  exit 1
fi
echo 'audit:verify: ok (a missing log is never silently a verified one)'
