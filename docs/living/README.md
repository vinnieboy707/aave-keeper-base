<!-- living-doc: doc=README edition=89c68c7473b5 commit=78bf7e67 date=2026-12-31 -->
# Living documentation set

Purpose: One canonical place for the living docs, how to regenerate them and how the drift check fails on stale content.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 89c68c7473b5

## What this set is

**What this means:** This section records facts read from this build so a reader can check them without opening code.

This folder is the canonical living-docs set for aave-keeper-base. Every table and list is rendered from the code and config in this repository by `scripts/living-docs.ts`. A fact that moves in code moves here on the next `npm run living:gen`.

Every file opens with a version header: the git commit, the UTC date and an edition digest of the body. Each file also has one `Purpose:` line. `npm run living:check` fails when a doc is missing, its purpose line is missing, its edition digest is stale, its commit is not an ancestor of HEAD, or its body differs from the code.

## How to run the keeper

**What this means:** This section records facts read from this build so a reader can check them without opening code.

1. Install: `npm ci`.
2. Set `DRY_RUN=true` and the secrets in `~/.config/aave-keeper/secrets.env` or project `.env` (see `docs/living/env-secrets.md`).
3. Readiness: `npm run ready`.
4. One dry pass: `npm run once` (or `DRY_RUN=true npm run once`).
5. Tests and gate: `npm test` and `npm run verify`.

## How to regenerate and check these docs

**What this means:** This section records facts read from this build so a reader can check them without opening code.

Machine: BOTH (same command on either)

```bash
npm run living:gen
```

Machine: BOTH (same command on either)

```bash
npm run living:check
```

`npm run living:gen` rewrites every file in `docs/living/` and refreshes the commit, date and edition header. `npm run living:check` writes nothing and exits 1 on any drift. `check:living` is also part of `npm run verify`.

## Mirror the runbook into Supabase

**What this means:** Other projects read the same copy of the runbook from one shared table, and a drift check fails when the shared copy and this repository disagree.

The living runbook uses `public.shared_runbook` with project `aave-keeper-base` and version `living-v1`. It needs `SUPABASE_URL` and one Supabase write key (`SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY` or `SUPABASE_KEY`). Without a key the command prints `FAILED no-key` and exits 1; it never reports a failed write as synced.

Machine: BOTH (same command on either)

```bash
npm run runbook:sync -- --living
```

Machine: BOTH (same command on either)

```bash
npm run runbook:sync -- --check-living
```

`--living` writes all living docs as rows with hash and `docs/living/runbook.lock.json` California read time. `--check-living` reads the Supabase rows and fails with `FAILED DRIFT` when a section is missing, has a different hash or has an extra remote section.

## Living docs in this folder

**What this means:** This section records facts read from this build so a reader can check them without opening code.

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
| `resources.md` | Every external source cited in the runbook, with URL, support and California read time. |
| `lineage.md` | One row per file: purpose, source of purpose, what it does, where information comes from. |
| `runbook.md` | The official build-locked runbook with every named section and a build lock header. |
| `index.md` | One index page linking every runbook section and every living doc. |

## Counts at this edition

**What this means:** This section records facts read from this build so a reader can check them without opening code.

- Env names in canon: 221 (9 required, 212 optional).
- External API registry entries: 13 (3 working, 10 dead).
- Keeper loop, scheduled jobs, Worker crons and triggers: see `workflow.md`.
- Source authority for this set: `data/env-canon.json`, `src/api-routes.ts`, `db/*.sql`, `config/ops-schedule.json`, `cloud-brain/wrangler.toml`, `deploy/relay/*.js`, `deploy/systemd/*`, `.github/workflows/*`, `policy.json`, `controls.json`.
