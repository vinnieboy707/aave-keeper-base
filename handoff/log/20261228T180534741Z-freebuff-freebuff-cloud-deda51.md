## 2026-12-28T18:05:34Z · agent: freebuff · device: freebuff-cloud · item: per-lender-runtime-lender-capacity · branch: freebuff/29209f5aad7a95c4f6245b81

- did: Updated docs/plan/m377-pregas-failures.md row 10 to describe per-lender runtime capacity reads (Aave-style aToken via getReserveData then balanceOf, other lenders via balanceOf(source.address), 30 s cache, fail-closed 0 with warning) instead of the old shared Balancer Vault read, and named the underfunded-lender rejection test.
- next: No open code step for this item; the remaining send-time race (capacity can change between quote and send, covered by preSendGuard simulation) is still recorded in docs/plan/m377-pregas-failures.md row 10.
- docs: docs/plan/m377-pregas-failures.md row 10; docs/canon/vocabulary-2026-12-23.md resynced after this note
- verify: check:docs, check:commands, check:canon, check:cited, check:index, check:doc-scripts exit 0; check:vocabulary resynced and rerun after this entry
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
