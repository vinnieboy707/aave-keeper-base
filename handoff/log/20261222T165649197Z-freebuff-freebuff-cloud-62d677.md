## 2026-12-22T16:56:49Z · agent: freebuff · device: freebuff-cloud · item: m301-no-silent-failures-in-scripts · branch: freebuff/e28858df085837b27b42784e

- did: Ran 39 safe read-only/dry-run scripts in tests, each asserting exit 0 with no FAILED/error/failure(s) line, and listed 97 skipped scripts with reasons; the list covers every file in scripts/.
- next: Fix the read-only scanners that print FAILED and exit 0, and add their guard.
- verify: node --import tsx --test tests/script-failure-gate.test.ts -> 41 pass, 0 fail
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
