# External assets — Supabase and Google Drive

PURPOSE: Record every asset found outside git in the Supabase project and Google Drive with its verdict, so nothing lost is forgotten and no secret is copied into a repository.

Read on 2026-12-31. No secret value is written in this file. File counts and names below come from the live reads of the connected Supabase project and Google Drive.

## Supabase project cgahfflzotplqsanetbb

| Asset | Count | What it holds | Verdict | Where it is tracked |
| --- | --- | --- | --- | --- |
| Storage bucket `releases` | 59 objects | `bootstrap/go.sh`, `bootstrap/device.cjs` and release archives `v2.9.22` through `v2.9.78` (`v<version>/chronos-console.tgz`) | duplicate: build artifacts made from the chronos-console source; the bucket serves installers and signed release downloads and is not source | external rows in `chronos-console/docs/FILE_PURPOSES.md` |
| Storage bucket `keeper-audit-archives` | 0 objects | empty | unused: empty bucket, no file to restore or move | nothing to track |
| Table `releases` | 57 rows | release metadata (version, sha256, size, path, notes, publisher) | active: read and written by `ingest/chronos-console/server/functions/release/index.ts` | deployment state, no source copy needed |
| Table `workspace_files` | 110 rows | buffy workspace files (path, sha256, bytes, body) | duplicate: 88 rows already match a local file at the same path; 22 paths were absent from `buffy-workspace`; 7 referenced files were restored to their original paths (`hc/README.md`, `jobs/account-predictions.json`, `plans/queues.md`, `scripts/queues.mjs`, `verify/honeycomb-r8.json`, `verify/selftest.json`, `scripts/wallets.mjs`); 15 dead files were restored into `archive/supabase-recovered/` | external rows in `buffy-workspace/docs/FILE_PURPOSES.md`; restored and archived files are listed there |

## Google Drive

The Drive read had two limits. The connected account `googledrive_hearse-clot` returned a permission error, so its files were not read. The other connected accounts read one shared drive, and the tool stopped after about 100 entries. The entries below are the ones seen before that stop.

| Asset or group | Seen in Drive | Verdict | Owner action |
| --- | --- | --- | --- |
| `aave-keeper-secrets.env` | SECRET file | missing: a secret file, never copied into git or printed | Chenzo: move the values to the secret store and rotate them; remove the Drive copy |
| Repository backup bundles (`*-2026-12-14.bundle*`, `*.bundle`) | repo backups | duplicate: GitHub is the source of truth; the bundles are cold backups | keep in Drive; no move |
| `buffy-core-2026-12-23.tar.gz`, `termux-home-backup.tar.gz` | device and workspace backups | orphaned: not source; restore only if Chenzo asks | Chenzo: decide whether to keep or delete |
| `DELETE - ...` files | marked for deletion by Chenzo | unused: deletion queue | Chenzo: decide each deletion; left untouched |
| Personal and legal PDFs | private documents | missing from any repo on purpose: private, not product source | keep private in Drive |
| Chronos docs, runbooks and spreadsheets | working copies | duplicate: canonical docs live in `chronos-docs` and this repository's `docs/` | keep or sync by hand; no secret seen |

To finish the Drive part, reconnect `googledrive_hearse-clot` and read again with a file listing that does not stop at 100 entries.
