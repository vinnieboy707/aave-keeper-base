## 2026-12-30T12:01:32Z · agent: freebuff · device: freebuff-cloud · item: apply-the-11-audit-fixes-from-aave-keeper-base-m · branch: main

- did: Map unlisted websocket hosts to router-<chain>; map path-style hosts in hostIdFor; refuse non-http(s) RPC URLs case-insensitively; redact ws/wss URLs in logs; make feed/watch use socketUrlRefusal and fall back to polling. Model: Freebuff (Buffy).
- next: Finish deploy commits, run npm run verify and push main.
- docs: docs/CHANGELOG.md
- verify: focused tests rpc-scheme-fixes, script-socket-schemes, logger, ws-watch exit 0
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
