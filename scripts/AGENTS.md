# AGENTS.md — the operator scripts, `scripts/`

Read this before you run or edit `scripts/deploy.ts`, `scripts/preflight.ts`,
`scripts/keys-check.ts`, `scripts/secrets.ts`, `scripts/sweep.ts`,
`scripts/ops-monitor.ts`, `scripts/status.ts`, `scripts/balance.ts` or
`scripts/db-sync.ts`.

These scripts sign, send, read a key or report health. None of them is safe to
run from memory.

## R1 money-safe-coding

- No code that signs a transaction or moves funds ships without the bank-level
  checks: chain id, checksummed address, amount, destination, sender balance,
  gas, nonce, and a proven refusal path. Prove the refusal with a test, not with
  a comment.
- Never take a private key, seed or API secret in chat. Secrets live on the
  operator's device or in Supabase `public.cell_secret_cells`. Keys are never
  printed, never committed.
- Every terminal command for Chenzo is ONE line, copy-paste ready. No heredocs,
  no backslash continuations, no `!`. Termux garbles multi-line pastes.
- Phone Termux is the main device. If a paste is garbled, give the vdizzle
  (Linux) form.
- Stop conditions that must refuse instead of continue: chain id mismatch,
  unknown token mapping, missing allowance for the flash loan, stale quote, gas
  above the ceiling, balance below the amount plus gas, vote not passed.
- Money moves, contract changes, cap raises and floor cuts wait for Chenzo. The
  one exception is a trade that passed its vote, has good numbers, and has gas
  plus a fresh quote.

## R3 keeper-health-and-repair

- The live Base contract per the deployment record is
  `0xb157626af1AFC4438222895540Fad665D97C807d`. The phone operator is
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. The owner is read from the
  chain's `owner()` and from `OWNER_ADDRESS`, never from memory.
- A failed read is a failed read, never zero activity.
- Health news only: a new log on the contract, the operator nonce rising, or the
  operator balance dropping more than 0.0002 ETH.
- No send without gas in the operator wallet and a fresh quote.
- Self-repair order: restart PM2, switch RPC, pause swaps, resend ntfy
  (the host's `ALERT_NTFY_TOPIC`), prune logs. Then prove one heartbeat, one RPC
  answer, one alert.

Long form: `docs/skills/R1-money-safe-coding.md`,
`docs/skills/R3-keeper-health-and-repair.md`.
