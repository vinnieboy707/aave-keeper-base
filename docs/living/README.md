<!-- living-doc: doc=README edition=5b68d9b19bc3 commit=597f84d0 date=2026-12-31 -->
# Living documentation set

Purpose: One canonical place for the living docs, how to regenerate them and how the drift check fails on stale content.

Edition: commit 597f84d0 | date 2026-12-31 | edition 5b68d9b19bc3

## What this set is

This folder is the canonical living-docs set for aave-keeper-base. Every table and list is rendered from the code and config in this repository by `scripts/living-docs.ts`. A fact that moves in code moves here on the next `npm run living:gen`.

Every file opens with a version header: the git commit, the UTC date and an edition digest of the body. Each file also has one `Purpose:` line. `npm run living:check` fails when a doc is missing, its purpose line is missing, its edition digest is stale, its commit is not an ancestor of HEAD, or its body differs from the code.

## How to run the keeper

1. Install: `npm ci`.
2. Set `DRY_RUN=true` and the secrets in `~/.config/aave-keeper/secrets.env` or project `.env` (see `docs/living/env-secrets.md`).
3. Readiness: `npm run ready`.
4. One dry pass: `npm run once` (or `DRY_RUN=true npm run once`).
5. Tests and gate: `npm test` and `npm run verify`.

## How to regenerate and check these docs

Machine: BOTH (same command on either)

```bash
npm run living:gen
```

Machine: BOTH (same command on either)

```bash
npm run living:check
```

`npm run living:gen` rewrites every file in `docs/living/` and refreshes the commit, date and edition header. `npm run living:check` writes nothing and exits 1 on any drift. `check:living` is also part of `npm run verify`.

## Living docs in this folder

| File | Purpose |
| --- | --- |
| `README.md` | This page: purpose, how to run, gen and check commands. |
| `schema.md` | Tables, columns, triggers, views, migrations and schema version. |
| `workflow.md` | Every job, schedule, trigger and its order. |
| `user-journey.md` | Owner, operator, buyer and developer paths end to end. |
| `endpoints.md` | HTTP routes, methods, auth and response shapes. |
| `webhooks.md` | Each sender, receiver, event, payload and who it alerts. |
| `api-routes.md` | Every internal and external API route with caller file location. |
| `env-variables.md` | Each env name, required or optional, default and where read. |
| `env-secrets.md` | Secret names only, never values, and which store holds each. |
| `maps.md` | System map, file map and data flow map. |
| `changelog.md` | Changelog summary from `docs/CHANGELOG.md`. |
| `glossary.md` | Vocabulary terms from `docs/GLOSSARY.md`. |
| `policies.md` | Every policy key and control from `policy.json` and `controls.json`. |
| `known-faults.md` | Known faults from `docs/KNOWN-ERRORS.md` and runbook index from `docs/RUNBOOK.md`. |

## Counts at this edition

- Env names in canon: 221 (9 required, 212 optional).
- External API registry entries: 13 (3 working, 10 dead).
- Keeper loop, scheduled jobs, Worker crons and triggers: see `workflow.md`.
- Source authority for this set: `data/env-canon.json`, `src/api-routes.ts`, `db/*.sql`, `config/ops-schedule.json`, `cloud-brain/wrangler.toml`, `deploy/relay/*.js`, `deploy/systemd/*`, `.github/workflows/*`, `policy.json`, `controls.json`.
