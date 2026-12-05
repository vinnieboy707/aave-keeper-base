# Get Native Balance for an Address

openapi/api-reference/endpoint/balance.json GET /v2/api
Retrieves the native token balance held by a specific address.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_native_balance` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
   "status":"1",
   "message":"OK",
   "result":"172774397764084972158218"
}
```
