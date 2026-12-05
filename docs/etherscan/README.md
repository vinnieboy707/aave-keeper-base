# Etherscan API docs (ingested)

A local copy of the Etherscan API documentation, so questions about the API are
answered from the source rather than from memory, and so the answer can be
checked without a network call.

| Path | What it is |
| --- | --- |
| `llms.txt` | The documentation index Etherscan publishes for agents (`docs.etherscan.io/llms.txt`). |
| `llms-full.txt` | The complete corpus in one file (`docs.etherscan.io/llms-full.txt`, ~266 KB, 143 pages). |
| `pages/*.md` | One file per page, split on its `# Title` + `Source:` header. |
| `INDEX.md` | Generated index: title, source URL and local file for every page, grouped by section. |

Regenerate everything with:

```
npm run docs:etherscan
```

The script refuses to write an empty corpus, so a failed download cannot wipe
the local copy.

## What this copy is for in *this* project

The keeper's only Etherscan dependency is contract verification after deploy.
That is a measured fact, not an inference — on Base (8453) with a free key,
`contract/getabi`, `contract/getsourcecode` and `contract/verifysourcecode`
work, and the `account`, `logs`, `proxy`, `stats` and `nametag` modules answer
`NOTOK` ("Free API access is not supported for this chain" or "Access not
allowed"). The probe results live in [`../KEYS.md`](../KEYS.md); the keeper uses
`RPC_URL` for balances, logs and borrower discovery.

Treat these files as reference data: documentation can be wrong or change, and
nothing in `src/` depends on them at runtime.
