## 2026-12-29T14:55:01Z · agent: freebuff · device: freebuff-cloud · item: fix-reconcile-ws-rpc-url · branch: freebuff/e28858df085837b27b42784e

- did: Made scripts/reconcile.ts convert ws/wss RPC URLs to https before the HTTP JSON-RPC call via httpRpcUrl in src/reconcile.ts, keep http(s) URLs as given, and refuse a missing URL by name without printing the value; added 1 test with red exit 1 then green exit 0, updated stats, criticality, names, integrity map, red-proof and known-errors rows, changelog and money-handling doc; reran npm run reconcile (exit 1: converted endpoint returned HTTP 401 Invalid JWT token, FAILED read) and ran full npm run verify (exit 0)
- next: Chenzo supplies a valid Base HTTP RPC key or endpoint for BASE_RPC_URL; then npm run reconcile can read the chain, and opening state/ledger.jsonl closes the missing-from-books gaps
- docs: CHANGELOG.md, docs/MONEY-HANDLING-STANDARD.md, docs/TEST-RED-PROOFS.md, docs/KNOWN-ERRORS.md, docs/INDEX.md, docs/MAP.md, docs/NAMES.md
- verify: node --import tsx --test tests/reconcile.test.ts → red exit 1, green exit 0 (14 pass); npm run reconcile → exit 1 (HTTP 401 Invalid JWT token, FAILED read); npm run verify → exit 0
- done: httpRpcUrl converts ws:// and wss:// to https:// and keeps http(s):// as is; test feeds wss and https and checks missing value throws a named error; red exit 1 proven before code, green exit 0 after; full npm run verify exit 0; no money moved, no key read or changed
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
