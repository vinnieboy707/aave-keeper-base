## The rules that protect money

- **Dry run is the default.** Live mode needs `keeper live` and a passing readiness line.
- **Owner and operator are separate.** The operator pays gas and starts a liquidation. Profit goes only to the cold owner.
- **Policy is a gate.** `policy.json` caps size, daily repay, daily gas, gas price, priority fee, slippage, flash fee and tip share.
- **Net must be above zero.** After gas and swap cost, zero or below is refused.
- **A failed read is a failure.** It is never reported as zero or "none found".
- **Payout is verified.** `requirePayoutVerification` is true.
- **Sanctions are screened.** `blockSanctionedBorrowers` is true.
- **The contract checks itself.** It enforces pause, keeper-only entry, gas cap, loan cap and `minProfitBps`.

(Source: `AGENTS.md`, `policy.json`, `docs/POLICY.md`, `README.md`, read 2026-12-25 22:06 PST.)

## Keys and secrets

Secrets live in the user `secrets.env` outside the repository or in the project `.env`. Never commit or print them. A value already in the environment wins over both files. When two copies of the same setting disagree, the keeper refuses to start and shows both copies. (Source: `AGENTS.md`, `docs/KEYS.md`, `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST.)

| Name | What it is for | Source |
| --- | --- | --- |
| `DRY_RUN` | Required boot setting; true sends nothing | `.env.example`, `src/config.ts`, read 2026-12-25 22:06 PST |
| `FLASH_LIQUIDATOR` | Contract address the keeper calls | `docs/GETTING-STARTED.md`, read 2026-12-25 22:06 PST |
| `CHAIN_ID` | 1 or 8453 | `AGENTS.md`, read 2026-12-25 22:06 PST |
| Operator signing key | Held on the phone; never leaves it | `README.md`, `docs/KEYS.md`, read 2026-12-25 22:06 PST |
| Owner key | Cold storage or encrypted keystore; only for owner calls | `README.md`, `docs/TERMUX.md`, read 2026-12-25 22:06 PST |

The full name list is in `.env.example` and `docs/ENV-NAMES-2026-12-21.md`. Never write a key value in a file, a command, a log or a reply. (Source: `docs/KEYS.md`, read 2026-12-25 22:06 PST.)

## Owner-call ceiling and rescue

An owner call above `OWNER_GAS_CEILING_USD` (default 1.00 USD) is refused, and so is a call with no ETH price. `npm run rescue:tokens` is the owner-only ERC-20 rescue. The current contract cannot rescue ETH; that gap is recorded in `docs/RESCUE.md`. (Source: `AGENTS.md`, `docs/RESCUE.md`, read 2026-12-25 22:06 PST.)

## Operator floor

A new operator needs at least 0.005 ETH. `keeper live` refuses below the signer floor (default 0.005 ETH). (Source: `AGENTS.md`, `docs/TERMUX.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

No key was read, no transaction was signed and no contract was called to write this page. Live readiness must be read on the signing device. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
