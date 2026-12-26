## Open items, stated plainly

| Item | State | What is needed |
| --- | --- | --- |
| On-chain operator key | The console holds no key for operator `0xf98C…6362` | The operator key or a new deploy with the owner key |
| Bytecode mismatch | Live contract is an older build than the sealed artifact | Owner decision: deploy the sealed artifact to a new address |
| Contract audit and source | Never audited; source not verified on Arbiscan | An audit and an owner verification step |
| Last scan result | 0 routes cleared the profit floor at block 528,862,023 | A route that pays after all fees, or a decision to change a limit |
| Deployment receipt | `data/deployments.jsonl` was never written | A recorded deployment settlement when the owner deploys again |
| Grants | Both applications drafted and not submitted | The owner submits them |
| GitHub Actions | Job created, no runner takes it | A runner or a local gate result; never read a badge as a pass |
| Services without keys | Bykaranteli, alternate RPCs, KMS, Drive, Gemini, OpenRouter, Anthropic are not yet enabled | The owner sets the keys |
| Documentation site | The repository holds a separate one-page site | This site is separate from that site and did not deploy it |

(Source: `README.md` at commit `9d41edd`, `MAINNET-STATE.md`, `docs/RELEASING.md`, read 2026-12-25 22:06 PST.)

## What the code and docs say plainly

- Chronos runs on Arbitrum One only. Base and OP Mainnet are known to `chronos chains` but view-only.
- The console sends only from the engine in LIVE mode, `chronos deploy` and `chronos payout`.
- A quote or a simulation is not profit; profit comes from receipts of your contract, net of gas.
- The repository is public. Secrets stay in `.env` at mode 600 or in the HSM.

(Source: `README.md`, `ingest/chronos-console/docs/SECURITY.md`, read 2026-12-25 22:06 PST.)

## Rules that stay

No contract edit, no transaction and no deploy is done by these docs. Items that need the owner's key, money, signature or decision stay open. (Source: `README.md`, read 2026-12-25 22:06 PST.)
