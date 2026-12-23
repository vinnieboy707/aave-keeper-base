## 2026-12-23T20:14:40Z · agent: freebuff · device: freebuff-cloud · item: m324-remove-replay-profit-floor-above-zero · branch: freebuff/e28858df085837b27b42784e

- did: Removed the 30 bps replay floor and confirmed no other engine floor above zero remains; replay now stops only at net <=0, caps, or two reverts.
- next: None
- docs: src/replay.ts, src/replay-loop.ts, tests/replay.test.ts, tests/replay-loop.test.ts
- verify: lint exit 0; npm test exit 0 (2535 pass); verify exit 0; check:stats exit 0
- done: m324 complete
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
