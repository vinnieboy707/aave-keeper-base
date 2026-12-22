## 2026-12-22T18:36:37Z · agent: freebuff · device: freebuff-cloud · item: m306-make-allow-paths-exit-1-on-any-path-failure · branch: freebuff/e28858df085837b27b42784e

- did: Added allow-paths tests: failing path exits 1 with every token failure printed, empty failures exits 0, failing path needs no key and sends no transaction, missing --confirm sends nothing.
- next: Make scripts/allow-paths.ts exit 1 when built.failures is not empty
- verify: focused test red exit 1 before fix: expected exit 1, got 0; clean-path mutation red exit 1: expected exit 0, got 1; focused green exit 0, 27 pass
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
