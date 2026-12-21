## 2026-12-21T23:05:01Z · agent: freebuff · device: freebuff-cloud · item: m252-settle-the-relay-keeper-token-name · branch: freebuff/ed86d4fb700b81eb6ce48f11

- did: Settled the relay keeper token name to RELAY_KEEPER_TOKEN: keeper primary env in src/webhook.ts, relay reference module deploy/relay/keeper-webhook.js and docs agree; old keeper KEEPER_WEBHOOK_TOKEN stays as tested fallback; old relay RELAY_TOKEN is no longer read with a 503 test; added scripts/webhook-token-name-check.mjs and npm run check:webhook-token in verify
- next: Chenzo confirms or sets the Cloudflare Worker secret RELAY_KEEPER_TOKEN and saves RELAY_KEEPER_TOKEN as a project secret; then rerun the live relay positive-token probe
- docs: docs/WEBHOOKS.md, docs/RUNBOOK.md, docs/TERMUX.md, docs/FREEBUFF-CLI.md, docs/PRICE-HOOK.md, docs/CHANGELOG.md, docs/INDEX.md, docs/audit/relay-auth-2026-12-21.md, docs/CRITICALITY.md, docs/NAMES.md
- verify: npm run check:webhook-token → exit 1 red on doc naming KEEPER_TOKEN, exit 0 green; npm run test:relay → 16 pass 0 fail; focused tests env-names/readiness-gates/webhook → 54 pass 0 fail; npm run typecheck exit 0; docs/index/criticality/layout/integrity/spec/status checks exit 0
- done: docs/WEBHOOKS.md, src/webhook.ts, deploy/relay/keeper-webhook.js and its test agree on RELAY_KEEPER_TOKEN; check:webhook-token runs in verify
- workspace: v0.3.0 · kit 1.2.1 · node v24.22.1 · python 3.12.3 · linux · hooks on · env none
