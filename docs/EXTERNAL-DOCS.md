# External docs read and provider status

Read date: 2026-12-21 PT. Only these pages were read; no live API call was made
in this pass. No pending upload files were present in this workspace (no
`uploads/` or `pending/` folder, no uploaded documents in the session).

## Etherscan V2

| Source URL | Read date and time PT | Fact used |
| --- | --- | --- |
| https://docs.etherscan.io/llms.txt | 2026-12-21 PT | Start page and index. One Etherscan API key works across 50+ chains. |
| https://docs.etherscan.io/endpoint-overview | 2026-12-21 PT | One key works across chains; Account, Contracts and Transactions endpoints. Contract ABI and source are listed. |
| https://docs.etherscan.io/supported-chains | 2026-12-21 PT | 55 chains. Ethereum 1 free tier, Arbitrum One 42161 free tier, Base 8453 paid tier only. Source code and ABI endpoints work on all chains for every plan, including Free. Pass the chain ID as `chainid`. |
| https://docs.etherscan.io/rate-limits | 2026-12-21 PT | Free tier: 3 calls/second, up to 100,000 calls/day. Requests are blocked at the daily limit until it resets. |

Result: one `ETHERSCAN_API_KEY` covers Base (`chainid=8453`) and Arbitrum
(`chainid=42161`). Never ask Chenzo for a Basescan API key. On a free key, Base
verification (`verifysourcecode`) is paid-tier only; source and ABI reads work.

## Provider status

Docs for these providers have not arrived. Their status stays **FAILED** until
the docs arrive and are read. Do not wire or claim live status before then.

| Provider | Status | Reason | What is needed |
| --- | --- | --- | --- |
| NodeCloud | FAILED | No docs in the repo or workspace | Provider docs, endpoint, auth name, limit and read date |
| NodeCore | FAILED | No docs in the repo or workspace | Provider docs, endpoint, auth name, limit and read date |
| Render | FAILED | No docs in the repo or workspace | Provider docs, endpoint, auth name, limit and read date |
| Base | FAILED | No Base-specific status docs in this pass; Base 8453 verify is paid-tier only on Etherscan | Base status page/docs and a live read |
