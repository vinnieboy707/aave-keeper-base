## 2026-12-22T16:56:41Z · agent: freebuff · device: freebuff-cloud · item: m301-no-silent-failures-in-scripts · branch: freebuff/e28858df085837b27b42784e

- did: Added tests/helpers/script-run.ts and a fixture test that fails a script printing FAILED while exiting 0 (red exit 1: m301 fixture exited 0 but printed 1 failure line(s): FAILED: fixture read failed).
- next: Add the safe-script exit-0 tests and the skipped list.
- verify: node --import tsx --input-type=module -e ... helper on FAILED fixture -> exit 1, Error: m301 fixture exited 0 but printed 1 failure line(s)
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
