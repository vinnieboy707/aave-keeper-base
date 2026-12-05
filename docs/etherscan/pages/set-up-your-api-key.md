# Set Up Your API Key

Register an Etherscan account and create a free API key that works across all supported chains.

Every request to the Etherscan API needs an API key.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves 17 read-only tools, including balances, transactions, token transfers, contract source and ABI, logs, and gas prices. It does not serve PRO tools. Create an API key for PRO data, higher limits, or direct API calls. See [Etherscan MCP](/build-with-ai/mcp) for the tool list and limits.

**1. Register an Etherscan account**

Sign up for a free account at [etherscan.io/register](https://etherscan.io/register).

**2. Create your API key**

Open your [API dashboard](https://etherscan.io/apidashboard), select **Add** to create a new API key, then copy the key and store it somewhere safe. This key can be used to access 50+ [supported chains](/supported-chains).

![Etherscan API keys](https://mintcdn.com/etherscan/PrmCI8xWhLgr8YZ-/images/apikeys.png?fit=max\&auto=format\&n=PrmCI8xWhLgr8YZ-\&q=85\&s=4b49c580309cc3fe32eb03a4c903e8b4)

**3. Make your first call**

Now that you have an API key, learn how to make requests across 50+ supported chains:

> [card] [Make Your First Call](/make-your-first-call)
>
> Run your first request, read the response, and switch chains.

## Free API plan and limits

A free API plan allows 3 calls per second and up to 100,000 calls per day on most chains, cumulative across all the keys you have created. [Paid plans](https://etherscan.io/api/pricing) raise the rate limits, unlock access to all chains, and the Standard plan and above add PRO endpoints. See [Rate limits](/rate-limits) for the full breakdown.
