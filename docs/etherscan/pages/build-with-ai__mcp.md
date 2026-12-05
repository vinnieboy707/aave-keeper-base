# Etherscan MCP

Connect AI agents to live Etherscan API data through the Model Context Protocol, with or without an API key.

The Etherscan MCP server connects AI agents to live onchain data across 50+ [supported chains](/supported-chains), over [MCP](https://modelcontextprotocol.io). Connect it to a client like Claude Desktop, Claude Code, or Codex, then ask in plain language and get answers grounded in real Etherscan API responses.

![The Etherscan MCP](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/mcp.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=fdb039d30d49a743ca0eae4bd7f5d72b)

> [!TIP]
>
> One connection covers every chain, just pass the `chainid`. Ask about Arbitrum and the agent uses `chainid=42161`. See [Supported chains](/supported-chains) for the full list.

> [!WARNING]
>
> Etherscan runs two official MCP servers: `https://mcp.etherscan.io/mcp` and `https://mcp-keyless.etherscan.io/mcp`. Listings on MCP marketplaces or directories that call themselves "Etherscan MCP" are unofficial and unaffiliated with Etherscan. Do not paste your API key into them.

## Connection details

Etherscan runs two servers, both over the Streamable HTTP transport. The authenticated server uses your API key and has every tool. The keyless server needs no API key and has limited tools and rate limits.

| | Authenticated server | Keyless server |
| - | - | - |
| **URL** | `https://mcp.etherscan.io/mcp` | `https://mcp-keyless.etherscan.io/mcp` |
| **Authentication** | `Authorization: Bearer <your API key>` | None |
| **Tools** | All 22 | 17 of 22, no PRO tools (see [Tools](#tools)) |
| **Usage** | Counts toward your [API plan](/rate-limits) | Rate limited, separate from API plans |

## Get started

The steps below connect the authenticated server. First, [create a free API key](/set-up-your-api-key) if you do not have one. Then pick your client below and follow it end to end.

Or use the keyless server without an API key, with limited tools and rate limits: use `https://mcp-keyless.etherscan.io/mcp` as the URL and leave out the API key.

Agents without an Etherscan API key can connect to the keyless server directly. Use transport Streamable HTTP, URL `https://mcp-keyless.etherscan.io/mcp`, and no `Authorization` header. In the client setups below, use the keyless URL and leave out every API key step (the header, the `AUTH_TOKEN` env value, or the bearer token variable). It serves the 17 tools marked ✓ in the Keyless column of [Tools](#tools), takes the same `chainid` parameter as the authenticated server, and is rate limited separately from API plans. Switch to the authenticated server for PRO tools or higher limits.

> [tab] Claude Desktop
>
> [Claude Desktop](https://claude.ai/download) is Anthropic's desktop chat app.
>
> **1. Add Etherscan to your config**
>
> In Claude Desktop, open **Settings > Developer > Edit Config** to open the `claude_desktop_config.json` file.
>
> ![Claude Desktop Settings > Developer, showing the Edit Config button](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/claude-desktop-config.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=97b14a68ffd5123bd9077e3070f83268)
>
> In the file that opens, add the `etherscan` server (replace `YourApiKey` with your key):
>
> ```json claude_desktop_config.json theme={null}
> {
>   "mcpServers": {
>     "etherscan": {
>       "command": "npx",
>       "args": [
>         "-y",
>         "mcp-remote",
>         "https://mcp.etherscan.io/mcp",
>         "--header",
>         "Authorization:${AUTH_TOKEN}"
>       ],
>       "env": {
>         "AUTH_TOKEN": "Bearer YourApiKey"
>       }
>     }
>   }
> }
> ```
>
> Requires [Node.js](https://nodejs.org).
>
> **2. Confirm it's connected**
>
> Save, then fully quit Claude Desktop and reopen it. Then open **Settings > Developer** and look for `etherscan` under Local MCP servers with a **running** badge.
>
> ![Claude Desktop Settings > Developer showing the Etherscan MCP server with a running badge](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/claude-desktop-connected.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=b4abd4448a6acd9a42c18e3f01312d82)
>
> **3. Ask your first question**
>
> Ask in plain language and approve the tool calls when prompted:
>
> ```text theme={null}
> Give me a one-liner summary for this transaction: 0xa44757750f25d11d8d22434a68c39c6962a55ddf369ce202624950ada3080acf
> ```
>
> In this example, it calls two tools:
>
> * `get_transaction_by_hash` for the sender, recipient, amount, and input data
> * `get_transaction_receipt` to confirm the transaction succeeded
>
> It then answers with a one-line summary. Both tools work on the free API plan.
>
> ![Claude Desktop giving a one-line summary of a USDT transfer via the Etherscan MCP, then adding Etherscan name tags: Bitstamp 61 sent 269,618.78 USDT to a Bitget deposit address](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/claude-desktop-ask.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=b3bb94c6eac251e12952e236eb39fb9a)
>
> To label the addresses involved with their Etherscan name tags, follow up with:
>
> ```text theme={null}
> Add the Etherscan name tags and labels for the sender and recipient
> ```
>
> This uses `get_address_labels`, a PRO+ tool available on the [Pro Plus plan](https://etherscan.io/api/pricing).

> [tab] Claude Code CLI
>
> [Claude Code](https://code.claude.com/docs/en/quickstart#step-1-install-claude-code) is Anthropic's coding assistant that runs in your terminal.
>
> **1. Add the server**
>
> Run this in your terminal, replacing `YourApiKey` with your key:
>
> ```bash theme={null}
> claude mcp add --transport http etherscan \
>   https://mcp.etherscan.io/mcp \
>   --header "Authorization: Bearer YourApiKey"
> ```
>
> **2. Confirm it's connected**
>
> Check the server's status and look for `Status: ✔ Connected`:
>
> ```bash theme={null}
> claude mcp get etherscan
> ```
>
> **3. Ask your first question**
>
> Start a Claude Code session by running `claude`, then ask in plain language and let the agent pick the tools:
>
> ```text theme={null}
> Give me a one-liner summary for this transaction: 0xa44757750f25d11d8d22434a68c39c6962a55ddf369ce202624950ada3080acf
> ```
>
> In this example, it calls the tool `get_transaction_by_hash` for the sender, recipient, amount, and input data. It then answers with a one-line summary. This tool works on the free API plan.
>
> ![Claude Code giving a one-line summary of a USDT transfer via the Etherscan MCP](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/mcp-example.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=e3b2693e89d4397ffb3aabd20b5c6709)
>
> To label the addresses involved with their Etherscan name tags, follow up with:
>
> ```text theme={null}
> Add the Etherscan name tags and labels for the sender and recipient
> ```
>
> This uses `get_address_labels`, a PRO+ tool available on the [Pro Plus plan](https://etherscan.io/api/pricing).

> [tab] Codex Desktop
>
> Codex Desktop is the ChatGPT desktop app running OpenAI's [Codex](https://developers.openai.com/codex) agent, which can connect to MCP servers.
>
> **1. Add the server**
>
> In Codex Desktop, open **Settings > Plugins > Add > Add MCP Server**.
>
> ![Codex Desktop Settings > Plugins showing the MCP servers list and the Add server button](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/codex-desktop-mcp.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=3d13f2a575bafa0649756ab4ef7667ce)
>
> Enter the following server details (replace `YourApiKey` with your key):
>
> * **Name:** Etherscan MCP
> * **Type:** Streamable HTTP
> * **URL:** `https://mcp.etherscan.io/mcp`
> * **Headers:** `Key=AUTHORIZATION`, `Value=Bearer YourApiKey`
>
> **2. Confirm it's connected**
>
> Save, then fully quit Codex Desktop and reopen it. Then run `/mcp` and confirm that `etherscan` is listed as an enabled server.
>
> ![Codex Desktop showing the Etherscan MCP server enabled under Servers](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/codex-desktop-connected.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=d5d567ae329636b01e28abc6afdac391)
>
> **3. Ask your first question**
>
> Ask in plain language:
>
> ```text theme={null}
> Give me a one-liner summary for this transaction: 0xa44757750f25d11d8d22434a68c39c6962a55ddf369ce202624950ada3080acf. use mcp
> ```
>
> In this example, it calls two tools:
>
> * `get_transaction_by_hash` for the sender, recipient, amount, and input data
> * `get_transaction_receipt` to confirm the transaction succeeded
>
> It then answers with a one-line summary. Both tools work on the free API plan.
>
> ![Codex Desktop giving a one-line summary of a USDT transfer via the Etherscan MCP](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/codex-desktop-ask.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=028cf5bfd93f2c54167c4b86aee67faa)
>
> To label the addresses involved with their Etherscan name tags, follow up with:
>
> ```text theme={null}
> Add the Etherscan name tags and labels for the sender and recipient
> ```
>
> This uses `get_address_labels`, a PRO+ tool available on the [Pro Plus plan](https://etherscan.io/api/pricing).

> [tab] Codex CLI
>
> [Codex CLI](https://learn.chatgpt.com/docs/codex/cli#getting-started) is OpenAI's coding agent in your terminal.
>
> **1. Set your API key as an environment variable**
>
> Run this in your terminal (replace `YourApiKey` with your key):
>
> ```bash theme={null}
> export ETHERSCAN_API_KEY=YourApiKey
> ```
>
> **2. Add the server**
>
> Run this in your terminal:
>
> ```bash theme={null}
> codex mcp add etherscan \
>   --url https://mcp.etherscan.io/mcp \
>   --bearer-token-env-var ETHERSCAN_API_KEY
> ```
>
> **3. Confirm it's connected**
>
> Check the server and look for `enabled: true`:
>
> ```bash theme={null}
> codex mcp get etherscan
> ```
>
> **4. Ask your first question**
>
> Start a Codex session by running `codex`, then ask in plain language and let the agent pick the tools:
>
> ```text theme={null}
> Give me a one-liner summary for this transaction: 0xa44757750f25d11d8d22434a68c39c6962a55ddf369ce202624950ada3080acf. use mcp
> ```
>
> In this example, it calls two tools:
>
> * `get_transaction_by_hash` for the sender, recipient, amount, and input data
> * `get_transaction_receipt` to confirm the transaction succeeded
>
> It then answers with a one-line summary. Both tools work on the free API plan.
>
> ![Codex CLI giving a one-line summary of a USDT transfer via the Etherscan MCP](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/codex-cli-ask.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=cff3b26e226548a430f5563d9a2b1853)
>
> To label the addresses involved with their Etherscan name tags, follow up with:
>
> ```text theme={null}
> Add the Etherscan name tags and labels for the sender and recipient
> ```
>
> This uses `get_address_labels`, a PRO+ tool available on the [Pro Plus plan](https://etherscan.io/api/pricing).

## Example prompts

Ask in plain language and let the agent pick the tools. Copy one to try it:

```text theme={null}
Build a wallet snapshot for 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 on Ethereum and Arbitrum: native balance, top token holdings, and the 10 most recent transactions.
```

```text theme={null}
Is 0xdAC17F958D2ee523a2206206994597C13D831ec7 verified? Summarize what the contract does and who deployed it.
```

```text theme={null}
Who are the top 10 holders of USDT (0xdAC17F958D2ee523a2206206994597C13D831ec7), and what share does each hold?
```

```text theme={null}
Trace transaction 0x<hash>: show its internal transfers and whether it succeeded.
```

```text theme={null}
List the 20 most recent ERC-20 token transfers for 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 on Arbitrum.
```

## Tools

The authenticated server exposes 22 tools. The keyless server exposes 17 of them, leaving out the five PRO tools, which require a paid plan. The agent selects and calls them for you; you rarely name a tool yourself.

| Category | Tool | Returns | Keyless |
| - | - | - | - |
| Balances | `get_native_balance` | Native coin balance for an address | ✓ |
| | `get_token_balances` | ERC-20 token holdings for an address, with USD values | ✗ |
| Transactions | `get_transactions` | Normal (external) transactions an address signed | ✓ |
| | `get_internal_transactions` | Contract-triggered internal transfers for an address | ✓ |
| | `get_transaction_by_hash` | Full transaction details for a hash: sender, recipient, value, input, gas | ✓ |
| | `get_transaction_receipt` | Receipt for a transaction: status, gas used, logs, and any created contract | ✓ |
| | `get_transaction_status` | Contract execution status for a transaction | ✓ |
| | `get_transaction_receipt_status` | Receipt status (success or fail) for a transaction | ✓ |
| Transfers | `get_token_transfers` | Token transfers for an address or contract: ERC-20, ERC-721, or ERC-1155 | ✓ |
| Tokens | `get_token_info` | Project and metadata for a token contract | ✗ |
| | `get_token_top_holders` | Largest holders of a token | ✗ |
| Contracts | `get_contract_source` | Verified source code for a contract | ✓ |
| | `get_contract_abi` | ABI for a verified contract | ✓ |
| | `get_contract_creation` | Deployer address and creation transaction for a contract | ✓ |
| Logs | `get_logs` | Event logs filtered by contract address and topics over a block range | ✓ |
| Address intelligence | `get_address_labels` | Etherscan name tag, labels, and attributes for an address | ✗ |
| | `get_funded_by` | The address and transaction that first funded an address | ✗ |
| ENS | `resolve_ens_name` | The Ethereum address for an ENS name or onchain subdomain (Ethereum Mainnet only) | ✓ |
| Network | `get_supported_chains` | Supported chains and their chain IDs | ✓ |
| | `get_gas_oracle` | Current gas price recommendations | ✓ |
| | `get_block_by_timestamp` | The block number at a given timestamp | ✓ |
| Display | `render_etherscan_widget` | An explorer-style card showing results from the other tools | ✓ |

## Good to know

* **Read-only.** Every tool reads public onchain data. Nothing signs or sends a transaction.
* **On the authenticated server, every tool call uses your API quota.** Each MCP tool call makes one or more Etherscan API requests, and every request counts toward your API plan's rate limits, exactly like calling the API directly. See [Rate limits](/rate-limits).
* **The keyless server is rate limited.** Its limits are separate from API plans. For higher limits and PRO tools, use the authenticated server.
* **Guard against prompt injection.** Enable your client's human-confirmation prompts, and be cautious when combining Etherscan with other MCP servers in the same session.
