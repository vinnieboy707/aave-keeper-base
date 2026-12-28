## 2026-12-28T05:56:53Z · agent: freebuff · device: freebuff-cloud · item: per-lender-runtime-lender-capacity · branch: freebuff/29209f5aad7a95c4f6245b81

- did: Resynced docs/canon/vocabulary-2026-12-23.md after the handoff entry and OPEN-WORK note changed scanned occurrence lines, so check:vocabulary passes on the committed tree.
- next: No open code step for this item; the remaining send-time race (capacity can change between quote and send, covered by preSendGuard simulation) stays in docs/plan/m377-pregas-failures.md row 10.
- docs: docs/canon/vocabulary-2026-12-23.md only; code and behavior unchanged.
- verify: check:vocabulary after write; full npm run verify earlier exit 0 with 3233 unit tests pass; this commit only fixes the vocabulary occurrence index after the handoff note.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
