## Marked unproven or open

| Item | State | What is needed |
| --- | --- | --- |
| Kamino instruction account layout | `UNVERIFIED_S02_HTTP_410` | A live IDL or account read; the docs page returned HTTP 410 |
| marginfi program address | Unconfirmed | A confirmed program address from the owner |
| Save program address | Unconfirmed | A confirmed program address from the owner |
| DODO flash fee | Variable preview fee | A fixed bps cannot be recorded because the fee depends on pool state |
| Equalizer and dYdX fee rows | NOT STATED | A vendor page or live fee read that states a number |
| Live readiness on the signing phone | Not checked by this docs task | The owner runs `keeper status` / `npm run ready` on the phone |
| Live send and owner calls | Not done by this docs task | The owner's key and explicit approval |
| Arbitrum, Base and Solana deployments | Not done by this docs task | The owner's decision, key and funds |

(Source: `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, `config/solana/liquidation.json`, `AGENTS.md`, read 2026-12-25 22:06 PST.)

## What the code and docs say plainly

- The mainnet contract was deployed from commit `d50f872`; the 2026-12-21 source is not the deployed build. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
- `data/executor-deployment.json` and `spec/keeper.spec.json` still record the Base v4 contract; `README.md` names it as superseded. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
- Some docs contain older dated snapshots. Each current live fact on this site uses the newer source and says its read time. (Source: `README.md`, `AGENTS.md`, read 2026-12-25 22:06 PST.)

## Rules that stay

No contract edit, no transaction and no deploy is done by these docs. Anything that needs the owner's key, money, signature or decision is listed above and left open. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
