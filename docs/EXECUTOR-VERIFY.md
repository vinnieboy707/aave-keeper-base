# Executor end-to-end verification (m326)

| Chain | Code path | Registration | Address from chain config | Permissions | Receipt and retry | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | src/executor.ts dry-run; keeper send path | chain entry present | 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa (old source) | operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | retry handling in src/keeper.ts | PASS code path; live send blocked by signer [C6][C16] |
| Base | src/executor.ts dry-run | chain entry present | 0xb157626af1AFC4438222895540Fad665D97C807d (history) | operator not wired for send | retry handling present | PASS code path; deploy needed [C7][C18] |
| Arbitrum One | src/executor.ts dry-run | chain entry present | zero placeholder; deploy refuses | not wired | retry handling present | PASS code path; deploy needed [C8] |
| Solana | no executor; read-only scan only | SOLANA_CHAIN entry present | none (non-EVM) | n/a | n/a | FAILED no executor exists [C9] |

Evidence: src/chains.ts chain entries; config/chains/*.json; data/executor-deployment.json. Read time 2026-12-23 PST.
