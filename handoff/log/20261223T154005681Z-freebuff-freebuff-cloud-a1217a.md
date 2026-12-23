## 2026-12-23T15:40:05Z · agent: freebuff · device: freebuff-cloud · item: offline-guard-relay-errors-5xx-names-failing-ste · branch: freebuff/e28858df085837b27b42784e

- did: Claim m297: add an offline guard test for the relay /errors route so a silent Supabase failure never answers 200 and every 5xx names the failing step.
- next: Write the guard test, prove red then green, run lint, npm test, verify and gate:100, commit and push.
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
