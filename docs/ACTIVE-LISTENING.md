# Active listening gate

One check, run in CI and in `npm run verify`, fails when any part of the
listening path is down or silent. It covers every chain's block and log watcher,
the webhook receiver, the queue poller and the health watch.

- Each part carries a proven heartbeat with a max age of 30000 ms.
- A stale or missing heartbeat fails loudly with the part name and the last
  seen PT time. It never passes quietly.
- Strict settings keep it listening all the time: auto-restart supervisors,
  5 retries with 250 ms backoff. Removing any of them fails the check.

Source: `src/active-listening.ts`. Check: `scripts/active-listening-check.mjs`.
Tests: `tests/active-listening.test.ts`.
