# Resolve an ENS Name to an Address

openapi/api-reference/endpoint/forwardresolve.json GET /v2/api
Resolves an ENS name or onchain subdomain, such as etherscan.eth or gm.etherscan.eth, to its address.

Ethereum

> [!WARNING]
>
> This endpoint is throttled to **1 call/second** on the Free API tier.

> [!NOTE]
>
> Results are cached for up to 5 minutes. Onchain name changes reflect automatically after this period.

> [!NOTE]
>
> Names that require offchain resolution (EIP-3668: CCIP Read and ENSIP-10: Wildcard Resolution), such as `jesse.base.eth`, are not supported.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `resolve_ens_name` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": "0xcefcc00a025d6bcc259d082c883144c36c17903f"
}
```
