# Security

## Reporting a problem

Do not open a public issue for a security problem. Write to the owner privately through GitHub
(`Security` tab → `Report a vulnerability`, if private reporting is on) or the contact on the owner's GitHub profile.
Expect a first answer within 14 days.

## Rules every agent follows

- No key, token, seed or secret value in a file, commit, log, chat or report. Name where it lives, never what it is.
- Workspace profiles (`handoff/devices/`) record environment variable **names** only.
- `node .agents/handoff.mjs release-check` scans every tracked file for key patterns before a release.
- Deploys, sends, payouts and anything that signs stay with the owner.

## This repository

The keeper's own security record — threat model, controls, dependency advisories and the reason each open one is
accepted — is [docs/SECURITY.md](docs/SECURITY.md). Keys and where they live are in [docs/KEYS.md](docs/KEYS.md).
`npm run check:security` and `npm run check:secrets` run inside `npm run verify`.
