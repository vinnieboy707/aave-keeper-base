## Keys and custody

- The executor key lives in Google Cloud KMS (an HSM) and is never exported. The engine holds only the key resource name.
- The owner key signs only `chronos deploy` and `chronos payout`, after you type `YES`. It can be kept encrypted on the device.
- A raw signing key in the environment (`WALLET_PRIVATE_KEY`, `MNEMONIC`, `SEED_PHRASE`, `SEED`) blocks setup with exit code 78.

(Source: `ingest/chronos-console/docs/SECURITY.md`, `COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Devices and releases

Each device has an Ed25519 key and must be approved by the owner. A signed request is accepted for 60 seconds. Releases go only to approved devices, and the archive sha256 is checked before install. (Source: `ingest/chronos-console/docs/SECURITY.md`, `ARCHITECTURE.md`, read 2026-12-25 22:06 PST.)

## Data leaving a device

Engine rows go to your own Supabase project with row-level security. URLs and keys are never logged. The portal reads Supabase with your sign-in. (Source: `ingest/chronos-console/docs/SECURITY.md`, read 2026-12-25 22:06 PST.)

## Code integrity

The code tree is sealed. `chronos verify` checks code against the seal, and `chronos docs --check` fails when docs are stale. `chronos unlock` makes code editable for a deliberate change; `chronos seal` records the new tree as trusted and locks it again. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `SECURITY.md`, read 2026-12-25 22:06 PST.)

## The repository is public

The repository is public, with secret scanning and push protection on. Never write a key, token or `.env` value in a file, a commit, a log or a chat. (Source: `ingest/chronos-console/docs/SECURITY.md`, `README.md`, read 2026-12-25 22:06 PST.)

## Known limits

The security page lists what is not yet verified. The README states the contract is **never audited** and its source is not verified on Arbiscan. The console holds no key for the on-chain operator. Read those items as open. (Source: `ingest/chronos-console/docs/SECURITY.md`, `README.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

No key was read, no transaction signed and no deployment made to write this page. (Source: `README.md`, read 2026-12-25 22:06 PST.)
