# Service documentation (ingested)

Local copies of the docs for every external service this keeper calls, fetched
with `npm run docs:api`. Each directory holds `llms.txt` (the published index),
`pages/` (one Markdown file per page) and `INDEX.md` (title → source URL → file).

| Service | Used here for | Docs | Pages | Credential |
| --- | --- | --- | --- | --- |
| Aave V3 | Positions, health factors, `liquidateCall`, close factor, reserve list | [`aave/`](aave/INDEX.md) | 105 | none (RPC only) |
| Balancer V2 | Vault flash loans that fund each liquidation | [`balancer/`](balancer/INDEX.md) | 157 | none (RPC only) |
| Uniswap V3 | `SwapRouter02.exactInput`, converting seized collateral to the debt asset | [`uniswap/`](uniswap/INDEX.md) | 335 | none (RPC only) |

### Known gaps in the copies

- **Uniswap's v3 contract reference is not published in its `llms.txt`.** The
  335 pages cover the current developer docs; `SwapRouter02` does not appear in
  the index, and the old `docs.uniswap.org/contracts/v3/...` URLs now redirect
  to the new site's overview page (an SPA, not Markdown). The router interface
  this project actually calls is defined in `src/abi.ts`, which is what the
  keeper compiles against.
- **32 pages are vendor stubs** — a title and nothing else, mostly address
  tables that the site renders client-side (Aave `reference/addresses`,
  Balancer authorizer pages). They are kept so the page list matches the
  vendor index, but they carry no usable content.
| Base | Chain config, JSON-RPC behaviour, gas market, block timing | [`base/`](base/INDEX.md) | 246 | `RPC_URL` |
| Etherscan | Contract verification after deploy; ABI and source reads | [`../etherscan/`](../etherscan/README.md) | 143 | `BASESCAN_API_KEY` |
| Discord | Alert webhook for sends, faults and halts | not ingested | — | `ALERT_WEBHOOK_URL` |
| Telegram | Alternative alert channel | not ingested | — | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |

Refresh everything with:

```
npm run docs:api         # Aave, Balancer, Uniswap, Base
npm run docs:etherscan   # Etherscan
```

Both scripts refuse to write an empty corpus, and each source is written
independently, so a failed fetch cannot wipe another service's copy or leave a
half-written one.

## Not in the repo

There is no Honeycomb, Mindstate, or other observability/analytics integration
in this project — nothing imports it, no key for it is read, and no endpoint is
called. If you want one of those, say which and I'll add it as a real
integration with its docs ingested alongside these.

## How to use this copy

These files are reference data: nothing in `src/` reads them at runtime, and
vendor docs can be wrong or change. When a claim about Aave, Balancer, Uniswap
or Base matters for behaviour, cite the page here and check it against what the
chain says — the keeper's own reads (reserve list, close factor, gas) stay the
source of truth.
