## Where settings live

Settings live in `ingest/chronos-console/.env` at mode 600. It is git-ignored and not in the repository. `chronos setup` enters them one tested value at a time. `chronos env` groups every variable by what it buys, what is missing and the order to set it. (Source: `ingest/chronos-console/docs/CONFIGURATION.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## The four groups

`docs/CONFIGURATION.md` generates its reference sections from the code:

- **Scanner:** pools, legs, intervals and block feed settings.
- **Measurement:** how a run is timed and what GO or NO-GO means.
- **Execution policy:** the promotion rules that allow LIVE and the drop back to SHADOW.
- **Deploy policy:** owner, operator, router allowlist, caps and pause.

(Source: `ingest/chronos-console/docs/CONFIGURATION.md`, read 2026-12-25 22:06 PST.)

## Keys and secrets

Keys are entered with `chronos set KEY`, which hides secrets, or imported with `chronos keys inject` or `chronos setup`. Values are tested and never shown. `chronos keys export` seals settings and the owner keystore into one encrypted file for another device; `chronos keys import` restores it. (Source: `ingest/chronos-console/docs/CONFIGURATION.md`, `COMMANDS.md`, read 2026-12-25 22:06 PST.)

`chronos owner save` keeps the owner private key encrypted on this device so deploy and payout ask only its passphrase. The executor key stays in Google Cloud KMS. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `SECURITY.md`, read 2026-12-25 22:06 PST.)

## Changing one value

`chronos set KEY` checks the value before it saves it. `chronos upgrade-notes` prints each setting whose meaning changed since the version you upgraded from. (Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)

## Environment names

The environment-name list is generated from `lib/envkeys.cjs`. The README counts 71 environment names in the tree. Do not paste a value into a file, a chat or a log. (Source: `README.md`, `ingest/chronos-console/docs/CONFIGURATION.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

This page does not repeat key names with values. The generated Configuration page in the repository lists each exact variable with its default and bound. (Source: `ingest/chronos-console/docs/CONFIGURATION.md`, read 2026-12-25 22:06 PST.)
